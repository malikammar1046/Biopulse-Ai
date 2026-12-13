import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { LifestyleRecommendations, WorkoutSession } from '../../services/recommendationService';
import { useRecommendations } from '../../hooks/useRecommendations';
import { DailyAdherencePanel } from './DailyAdherencePanel';

export function RecommendationHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 }}>
    <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} hitSlop={8} style={{ width: 44, height: 44, justifyContent: 'center' }}><Text style={{ fontSize: 32, color: '#0F172A' }}>{'\u2039'}</Text></Pressable>
    <View style={{ flex: 1 }}><Text accessibilityRole="header" style={styles.title}>{title}</Text><Text style={styles.text}>Guidance based on your health profile and available assessment.</Text></View>
  </View>;
}
export function GuidanceCard({ title, lines }: { title: string; lines: (string | null | undefined)[] }) {
  return <View style={styles.card}><Text accessibilityRole="header" style={styles.title}>{title}</Text>{lines.filter(Boolean).map((line, i) => <Text key={i} style={styles.text}>{line}</Text>)}</View>;
}
export function RecommendationState({ loading, error, retry }: { loading: boolean; error: string | null; retry: () => void }) {
  if (loading) return <View accessibilityLabel="Loading personalized recommendations" accessibilityState={{ busy: true }}>{[0, 1, 2].map(i => <View key={i} style={[styles.card, { height: 95, backgroundColor: '#E2E8F0' }]} />)}</View>;
  if (error) return <><GuidanceCard title="Recommendations unavailable" lines={[error]} /><Pressable accessibilityRole="button" onPress={retry} style={styles.button}><Text>Retry</Text></Pressable></>;
  return null;
}
export function SafetyNotices({ data }: { data: LifestyleRecommendations }) {
  return <GuidanceCard title={`Safety: ${data.safety_status.replace(/_/g, ' ')}`} lines={[...data.safety_notices, typeof data.clinician_review?.reason === 'string' ? data.clinician_review.reason : null, ...data.recommendations.filter(r => r.clinician_review).map(r => r.clinician_review_reason), data.missing_data.length ? `Missing information: ${data.missing_data.join(', ')}` : null, !data.has_assessment ? 'Profile-based guidance; no active assessment is available.' : null, data.disclaimer]} />;
}
export function PillarContent({ data, category, onLogWorkout }: { data: LifestyleRecommendations; category: string; onLogWorkout?: (session: WorkoutSession) => void }) {
  const n = data.nutrition, f = data.fitness, l = data.lifestyle;
  const t = n.daily_targets;
  return <>
    {category === 'Nutrition' && <>
      <GuidanceCard title={n.strategy_title} lines={[n.strategy_summary, ...n.key_guidelines]} />
      <GuidanceCard title="Daily nutritional targets" lines={[t.guidance_note, t.daily_calories_kcal != null ? `${t.daily_calories_kcal} kcal/day` : 'Calorie target unavailable', ...[t.protein, t.carbohydrates, t.fats].map(m => `${m.name}: ${m.grams != null ? `${m.grams} g` : 'not calculated'}. ${m.guidance}`), t.fiber_grams != null ? `Fiber: ${t.fiber_grams} g` : null, t.hydration_liters != null ? `Hydration: ${t.hydration_liters} L` : null]} />
      {n.targeted_swaps.map((s, i) => <GuidanceCard key={i} title={s.swap_title} lines={[`Limit / replace: ${s.replace_food}`, `Emphasize: ${s.recommended_alternative}`, s.clinical_mechanism]} />)}
    </>}
    {category === 'Movement' && <>
      <GuidanceCard title={f.protocol_name} lines={[f.overview, f.weekly_frequency, `Aerobic target: ${f.aerobic_target_minutes}`, `Resistance sessions: ${f.resistance_target_sessions}`, f.pathway_clinical_benefit]} />
      {f.weekly_schedule.map((s, i) => <View key={i}><GuidanceCard title={`${s.day_name}: ${s.focus}`} lines={[`${s.duration_mins} min | ${s.intensity} | ${s.modality}`, ...s.key_movements, s.coaching_cue]} />
        {onLogWorkout && <Pressable accessibilityRole="button" accessibilityLabel={`Enter activity log details for ${s.focus}`} onPress={() => onLogWorkout(s)} style={styles.button}><Text>Enter activity log details</Text></Pressable>}
      </View>)}
      <GuidanceCard title="Rest and recovery" lines={[f.recovery_guidance]} />
    </>}
    {category === 'Lifestyle' && <>
      <GuidanceCard title={l.circadian_headline} lines={[`Sleep target: ${l.sleep_target_hours}`, l.stress_management_protocol]} />
      {l.recommended_habits.map((h, i) => <GuidanceCard key={i} title={`${h.category}: ${h.title}`} lines={[h.action_item, h.timing, h.rationale]} />)}
    </>}
    {data.recommendations.filter(r => r.category === ({ Nutrition: 'nutrition', Movement: 'fitness', Lifestyle: 'lifestyle', 'Follow-up': 'clinical' } as Record<string, string>)[category]).map(r => <GuidanceCard key={r.id} title={r.title} lines={[r.action_summary, `Why: ${r.why_this_is_recommended}`, ...r.based_on_patient_data, r.clinician_review_reason, `Safety: ${r.safety_status}`]} />)}
    {category === 'Follow-up' && !data.recommendations.some(r => r.category === 'clinical') && <GuidanceCard title="No additional follow-up items returned" lines={[]} />}
  </>;
}
export function MovementRecommendations({ onLogWorkout }: { onLogWorkout?: (session: WorkoutSession) => void } = {}) {
  const state = useRecommendations();
  return <View><RecommendationState {...state} retry={state.reload} /><Pressable accessibilityRole="button" accessibilityLabel="Refresh movement recommendations" onPress={state.refresh} disabled={state.loading} style={styles.button}><Text>Refresh recommendations</Text></Pressable>{state.data && <><SafetyNotices data={state.data} /><DailyAdherencePanel kind="workout" /><PillarContent data={state.data} category="Movement" onLogWorkout={onLogWorkout} /></>}{!state.loading && !state.error && !state.data && <GuidanceCard title="No movement recommendations available" lines={[]} />}</View>;
}
export const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', padding: 16, borderRadius: 18, marginBottom: 12, borderWidth: 1, borderColor: '#E2E8F0' },
  title: { fontSize: 16, fontWeight: '700', color: '#0F172A', marginBottom: 8 },
  text: { fontSize: 14, lineHeight: 21, color: '#475569', marginBottom: 6 },
  button: { minHeight: 44, padding: 12, borderRadius: 12, backgroundColor: '#FCE7F3', alignItems: 'center', marginBottom: 12 },
});
