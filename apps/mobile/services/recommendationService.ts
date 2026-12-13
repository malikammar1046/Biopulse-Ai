import { ApiResponse, safeRequest, getDjangoBaseUrl, getDjangoHeaders } from './api';
import { mobileSupabaseAuth, subscribeToAuthChanges } from '../lib/supabase';

export type RecommendationPathway = 'female_pcos' | 'male_hypogonadism';
export interface MacroTarget { name: string; grams: number | null; calories_kcal: number | null; percent_of_energy: number | null; guidance: string }
export interface DailyTargets {
  daily_calories_kcal: number | null; calorie_range_min: number | null; calorie_range_max: number | null;
  protein: MacroTarget; carbohydrates: MacroTarget; fats: MacroTarget;
  fiber_grams: number | null; hydration_liters: number | null; target_status: string; guidance_note: string;
}
export interface MealConcept { meal_type: string; title: string; description: string; key_ingredients: string[]; hormonal_benefit: string; est_calories: number | null }
export interface WorkoutSession { day_name: string; focus: string; duration_mins: number; intensity: string; modality: string; key_movements: string[]; coaching_cue: string }
export interface RecommendationItem {
  id: string; category: 'nutrition' | 'fitness' | 'lifestyle' | 'clinical'; title: string; action_summary: string;
  priority: string; status: string; why_this_is_recommended: string; based_on_patient_data: string[];
  longitudinal_basis: string; shap_priority_basis: string | null; safety_status: string;
  clinician_review: boolean; clinician_review_reason: string | null;
}
export interface LifestyleRecommendations {
  user_id: string; pathway: RecommendationPathway; generated_at: string; context_version: string;
  safety_status: string; safety_notices: string[]; disclaimer: string; missing_data: string[];
  has_assessment: boolean; personalization_level: string; clinician_review: Record<string, unknown>;
  recommendations: RecommendationItem[];
  nutrition: { strategy_title: string; strategy_summary: string; key_guidelines: string[]; daily_targets: DailyTargets;
    targeted_swaps: { trigger_factor: string; swap_title: string; replace_food: string; recommended_alternative: string; clinical_mechanism: string; impact_level: string }[]; meal_concepts: MealConcept[] };
  fitness: { protocol_name: string; weekly_frequency: string; overview: string; aerobic_target_minutes: string; resistance_target_sessions: string; pathway_clinical_benefit: string; weekly_schedule: WorkoutSession[]; recovery_guidance: string };
  lifestyle: { circadian_headline: string; sleep_target_hours: string; stress_management_protocol: string;
    recommended_habits: { category: string; title: string; action_item: string; timing: string; rationale: string }[] };
}
export interface AIMeal { name: string; description: string; why: string; dish_id?: string | null; local_name?: string | null }
export interface SavedAIPlan {
  pathway: RecommendationPathway; context_version: string; generated_at: string; summary: string; engine_type: string;
  nutrition: { goals: string[]; daily_meals: { day: number; day_name: string; breakfast: AIMeal; lunch: AIMeal; dinner: AIMeal; snack: AIMeal }[] };
  safety_notices: string[]; disclaimer: string;
}
export function resolveRecommendationPathway(profile: { pathway?: string | null; gender?: string } | null): RecommendationPathway | null {
  const p = profile?.pathway;
  const pathway = p === 'female' || p === 'female_pcos' ? 'female_pcos' : p === 'male' || p === 'male_hypogonadism' ? 'male_hypogonadism' : null;
  const gender = profile?.gender?.toLowerCase();
  if (!pathway || (gender === 'male' && pathway !== 'male_hypogonadism') || (gender === 'female' && pathway !== 'female_pcos')) return null;
  return pathway;
}
// Validate the nested structures consumed by the UI before accepting server data.
function object(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }
function strings(value: unknown): value is string[] { return Array.isArray(value) && value.every(v => typeof v === 'string'); }
function rows(value: unknown, valid: (row: Record<string, unknown>) => boolean): boolean { return Array.isArray(value) && value.every(row => object(row) && valid(row)); }
function textFields(row: Record<string, unknown>, fields: string[]): boolean { return fields.every(key => typeof row[key] === 'string'); }
function validRules(value: Record<string, unknown>): boolean {
  const n = value.nutrition, f = value.fitness, l = value.lifestyle;
  if (!object(n) || !object(f) || !object(l) || !object(n.daily_targets)) return false;
  const targets = n.daily_targets;
  return textFields(value, ['safety_status', 'disclaimer']) && strings(value.safety_notices) && strings(value.missing_data)
    && rows(value.recommendations, r => textFields(r, ['id', 'category', 'title', 'action_summary', 'why_this_is_recommended', 'safety_status']) && strings(r.based_on_patient_data))
    && textFields(n, ['strategy_title', 'strategy_summary']) && strings(n.key_guidelines)
    && ['protein', 'carbohydrates', 'fats'].every(k => object(targets[k]) && textFields(targets[k], ['name', 'guidance']))
    && rows(n.targeted_swaps, r => textFields(r, ['swap_title', 'replace_food', 'recommended_alternative', 'clinical_mechanism']))
    && rows(n.meal_concepts, r => textFields(r, ['meal_type', 'title', 'description', 'hormonal_benefit']) && strings(r.key_ingredients))
    && textFields(f, ['protocol_name', 'weekly_frequency', 'overview', 'aerobic_target_minutes', 'resistance_target_sessions', 'pathway_clinical_benefit', 'recovery_guidance'])
    && rows(f.weekly_schedule, r => textFields(r, ['day_name', 'focus', 'intensity', 'modality', 'coaching_cue']) && typeof r.duration_mins === 'number' && strings(r.key_movements))
    && textFields(l, ['circadian_headline', 'sleep_target_hours', 'stress_management_protocol'])
    && rows(l.recommended_habits, r => textFields(r, ['category', 'title', 'action_item', 'timing', 'rationale']));
}
function validSaved(value: Record<string, unknown>): boolean {
  return textFields(value, ['summary', 'engine_type', 'disclaimer', 'context_version']) && strings(value.safety_notices)
    && object(value.nutrition) && rows(value.nutrition.daily_meals, day => typeof day.day === 'number' && typeof day.day_name === 'string'
      && ['breakfast', 'lunch', 'dinner', 'snack'].every(slot => object(day[slot]) && textFields(day[slot], ['name', 'description', 'why'])));
}
let epoch = 0;
const cache = new Map<string, { at: number; value: unknown }>();
const pending = new Map<string, Promise<ApiResponse<unknown>>>();
const generations = new Map<string, number>();
export function clearRecommendationCache() { epoch++; cache.clear(); pending.clear(); generations.clear(); }
subscribeToAuthChanges(() => clearRecommendationCache());

async function request<T>(userId: string, pathway: RecommendationPathway, endpoint: string, refresh = false): Promise<ApiResponse<T>> {
  const session = mobileSupabaseAuth.getSession();
  if (!session?.access_token || session.user.id !== userId) return { data: null, error: 'Please sign in to view recommendations.', status: 401 };
  const key = `${userId}:${pathway}:${endpoint}`;
  if (refresh) { generations.set(key, (generations.get(key) ?? 0) + 1); cache.delete(key); pending.delete(key); }
  const keyGeneration = generations.get(key) ?? 0;
  const current = cache.get(key);
  if (!refresh && current && Date.now() - current.at < 60000) return { data: current.value as T, error: null, status: 200 };
  if (pending.has(key)) return pending.get(key)! as Promise<ApiResponse<T>>;
  const generation = epoch;
  const work = (async (): Promise<ApiResponse<T>> => {
    const result = await safeRequest<T>(`${getDjangoBaseUrl()}/v1/intelligence/${endpoint}/?module=${pathway}${endpoint === 'lifestyle-ai-plan' ? '&saved_only=true' : refresh ? '&refresh=true' : ''}`, { headers: getDjangoHeaders(session.access_token) }, 30000);
    if (generation !== epoch || keyGeneration !== (generations.get(key) ?? 0) || mobileSupabaseAuth.getSession()?.user.id !== userId) return { data: null, error: 'Account changed. Reload recommendations.', status: 409 };
    if (result.data) {
      const payload = result.data as unknown as Record<string, unknown>;
      const value = endpoint === 'lifestyle-ai-plan' ? payload.plan : payload;
      if (value !== null && (!object(value) || value.pathway !== pathway || (endpoint === 'lifestyle-ai-plan' ? !validSaved(value) : value.user_id !== userId || !validRules(value)))) {
        return { data: null, error: 'Recommendation response does not match your account or pathway.', status: 422 };
      }
      cache.set(key, { at: Date.now(), value: result.data });
    }
    return result;
  })();
  pending.set(key, work as Promise<ApiResponse<unknown>>);
  try { return await work; } finally { if (pending.get(key) === work) pending.delete(key); }
}
export const recommendationService = {
  getCurrent: (userId: string, pathway: RecommendationPathway, refresh = false) => request<LifestyleRecommendations>(userId, pathway, 'lifestyle-recommendations', refresh),
  getSavedAIPlan: (userId: string, pathway: RecommendationPathway, refresh = false) => request<{ plan: SavedAIPlan | null }>(userId, pathway, 'lifestyle-ai-plan', refresh),
};
