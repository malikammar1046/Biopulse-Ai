import React from 'react';
import { Text, Pressable, ScrollView, RefreshControl } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BioPulseBackground } from '../../components/common/BioPulseBackground';
import { useRecommendations } from '../../hooks/useRecommendations';
import { DailyAdherencePanel } from '../../components/recommendations/DailyAdherencePanel';
import { GuidanceCard, RecommendationHeader, RecommendationState, SafetyNotices, PillarContent, styles } from '../../components/recommendations/RecommendationContent';

export default function MealPlanScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const state = useRecommendations(true);
  return <BioPulseBackground style={{ flex: 1, paddingTop: insets.top }}>
    <RecommendationHeader title="Personalized meal plan" onBack={() => router.back()} />
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 32, maxWidth: 760, width: '100%', alignSelf: 'center' }} refreshControl={<RefreshControl refreshing={state.loading} onRefresh={state.refresh} />}>
      <Pressable accessibilityRole="button" onPress={() => router.push('/(app)/nutrition')} style={styles.button}><Text>Manually logged meals ? Open food diary / log a meal</Text></Pressable>
      <RecommendationState {...state} retry={state.reload} />
      {!state.loading && !state.error && !state.data && <GuidanceCard title="No personalized nutrition results available" lines={['Complete your profile and retry.']} />}
      {state.data && <><SafetyNotices data={state.data} /><PillarContent data={state.data} category="Nutrition" />
        <Text accessibilityRole="header" style={styles.title}>Rule-based meal concepts</Text>
        <DailyAdherencePanel kind="meal" />
        {state.data.nutrition.meal_concepts.length === 0 && <GuidanceCard title="No meal concepts returned" lines={[]} />}
        {state.data.nutrition.meal_concepts.map((m, i) => <GuidanceCard key={i} title={`${m.meal_type}: ${m.title}`} lines={[m.description, `Ingredients: ${m.key_ingredients.join(', ')}`, m.est_calories != null ? `Approximate calories: ${m.est_calories} kcal` : 'Meal calories unavailable', m.hormonal_benefit]} />)}
        <Text accessibilityRole="header" style={styles.title}>Saved optional 7-day plan</Text>
        {state.planLoading ? <RecommendationState loading={true} error={null} retry={state.reload} /> : state.planError ? <GuidanceCard title="Saved plan unavailable" lines={[state.planError]} /> : !state.plan ? <GuidanceCard title="No current saved plan loaded" lines={['Only a saved, current safety-filtered plan is shown here. AI enrichment is optional; the backend may use a deterministic plan. Opening this screen does not generate one.']} /> : <>
          <GuidanceCard title={state.plan.engine_type} lines={[state.plan.summary, ...state.plan.safety_notices, state.plan.disclaimer]} />
          {state.plan.nutrition.daily_meals.map(d => <React.Fragment key={d.day}><Text style={styles.title}>{d.day_name}</Text>{(['breakfast', 'lunch', 'dinner', 'snack'] as const).map(slot => <GuidanceCard key={slot} title={`${slot}: ${d[slot].name}`} lines={[d[slot].description, d[slot].why]} />)}</React.Fragment>)}
        </>}
      </>}
    </ScrollView>
  </BioPulseBackground>;
}
