import React, { useState } from 'react';
import { View, Text, ScrollView, Pressable, RefreshControl } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BioPulseBackground } from '../../components/common/BioPulseBackground';
import { useRecommendations } from '../../hooks/useRecommendations';
import { DailyAdherencePanel } from '../../components/recommendations/DailyAdherencePanel';
import { GuidanceCard, RecommendationHeader, RecommendationState, SafetyNotices, PillarContent, styles } from '../../components/recommendations/RecommendationContent';

export default function RecommendationsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ category?: string }>();
  const categories = ['Nutrition', 'Movement', 'Lifestyle', 'Follow-up'];
  const [category, setCategory] = useState(categories.includes(params.category ?? '') ? params.category! : 'Nutrition');
  const state = useRecommendations();
  return <BioPulseBackground style={{ flex: 1, paddingTop: insets.top }}>
    <RecommendationHeader title="Recommendations" onBack={() => router.back()} />
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 32, maxWidth: 760, width: '100%', alignSelf: 'center' }} refreshControl={<RefreshControl refreshing={state.loading} onRefresh={state.refresh} />}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{categories.map(c => <Pressable key={c} accessibilityRole="tab" accessibilityState={{ selected: category === c }} onPress={() => setCategory(c)} style={[styles.button, category === c && { backgroundColor: '#FDA4AF' }]}><Text>{c}</Text></Pressable>)}</View>
      <RecommendationState {...state} retry={state.reload} />
      {state.data && category !== 'Follow-up' && <DailyAdherencePanel kind={category === 'Nutrition' ? 'meal' : category === 'Movement' ? 'workout' : 'habit'} />}
      {state.data && <><Text style={styles.text}>Pathway: {state.data.pathway.replace(/_/g, ' ')} | Generated: {new Date(state.data.generated_at).toLocaleString()}</Text><SafetyNotices data={state.data} /><PillarContent data={state.data} category={category} />
        {category === 'Nutrition' && <Pressable accessibilityRole="button" onPress={() => router.push('/(app)/meal-plan')} style={styles.button}><Text>View meal concepts and saved plan</Text></Pressable>}
        {category === 'Movement' && <Pressable accessibilityRole="button" onPress={() => router.push('/(app)/movement')} style={styles.button}><Text>Open movement tracking</Text></Pressable>}
      </>}
      {!state.loading && !state.error && !state.data && <GuidanceCard title="No recommendations available" lines={['Complete your health profile and retry.']} />}
    </ScrollView>
  </BioPulseBackground>;
}
