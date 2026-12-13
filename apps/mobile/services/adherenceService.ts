import { ApiResponse, safeRequest, getDjangoBaseUrl, getDjangoHeaders } from './api';
import { mobileSupabaseAuth, subscribeToAuthChanges } from '../lib/supabase';
import { RecommendationPathway } from './recommendationService';

export type AdherenceStatus = 'completed' | 'partially_completed' | 'skipped';
export interface ActualActivity {
  food_name?: string; portion_description?: string; consumed_percent?: number;
  calories?: number; protein_g?: number; carbs_g?: number; fat_g?: number;
  activity_name?: string; duration_minutes?: number; sleep_hours?: number; notes?: string;
}
export interface PlanItem {
  id: string; user_id: string; pathway: RecommendationPathway; plan_version: string;
  kind: 'meal' | 'workout' | 'habit'; title: string; weekday: number | null;
  details: Record<string, string | number | string[]>;
}
export interface AdherenceRecord {
  id: string; item_id: string; user_id: string; scheduled_date: string;
  status: AdherenceStatus | 'deleted'; actual: ActualActivity; revision: number;
  item?: PlanItem;
  food_log_id: string | null; fitness_log_id: string | null;
  food: { food_name: string; portion_description: string; calories: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null } | null;
  workout: { activity_name: string; duration_minutes: number } | null;
}
export type AdherenceWriteRecord = Omit<AdherenceRecord, 'food' | 'workout' | 'item'>;
export interface DailyAdherence {
  user_id: string; pathway: RecommendationPathway; plan_version: string; scheduled_date: string;
  items: PlanItem[]; records: AdherenceRecord[]; previous_plan_records: AdherenceRecord[];
  progress: { total: number; pending: number; completed: number; partially_completed: number; skipped: number; completion_percent: number };
  disclaimer: string;
}
export function localDate(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
let epoch = 0;
let readGeneration = 0;
const pending = new Map<string, Promise<ApiResponse<DailyAdherence>>>();
const cache = new Map<string, { at: number; response: ApiResponse<DailyAdherence> }>();
subscribeToAuthChanges(() => { epoch++; readGeneration++; pending.clear(); cache.clear(); });
export function invalidateAdherenceProgress() { readGeneration++; pending.clear(); cache.clear(); }

async function call<T>(userId: string, suffix: string, method = 'GET', body?: unknown): Promise<ApiResponse<T>> {
  const session = mobileSupabaseAuth.getSession();
  if (!session || session.user.id !== userId) return { data: null, error: 'Sign in to track activities.', status: 401 };
  const started = epoch;
  const result = await safeRequest<T>(`${getDjangoBaseUrl()}/v1/intelligence/recommendation-adherence/${suffix}`, {
    method, headers: getDjangoHeaders(session.access_token), ...(body ? { body: JSON.stringify(body) } : {}),
  }, 60000);
  if (started !== epoch || mobileSupabaseAuth.getSession()?.user.id !== userId) return { data: null, error: 'Account changed. Reload activities.', status: 409 };
  return result;
}
function validDaily(d: DailyAdherence, userId: string, pathway: string, day: string): boolean {
  return d.user_id === userId && d.pathway === pathway && d.scheduled_date === day
    && Array.isArray(d.items) && Array.isArray(d.records) && Array.isArray(d.previous_plan_records)
    && d.items.every(i => !!i && i.user_id === userId && i.pathway === pathway && i.plan_version === d.plan_version
      && typeof i.id === 'string' && typeof i.title === 'string' && ['meal', 'workout', 'habit'].includes(i.kind) && !!i.details)
    && [...d.records, ...d.previous_plan_records].every(r => !!r && r.user_id === userId && r.scheduled_date === day
      && (!r.item || (r.item.user_id === userId && r.item.pathway === pathway))
      && ['completed', 'partially_completed', 'skipped', 'deleted'].includes(r.status) && Number.isInteger(r.revision))
    && !!d.progress && ['total', 'pending', 'completed', 'partially_completed', 'skipped', 'completion_percent'].every(k =>
      Number.isFinite(d.progress[k as keyof typeof d.progress]) && d.progress[k as keyof typeof d.progress] >= 0) && d.progress.completion_percent <= 100 && d.progress.total === d.progress.pending + d.progress.completed + d.progress.partially_completed + d.progress.skipped && typeof d.disclaimer === 'string';
}
export const adherenceService = {
  async daily(userId: string, pathway: RecommendationPathway, day: string, force = false): Promise<ApiResponse<DailyAdherence>> {
    if (mobileSupabaseAuth.getSession()?.user.id !== userId) return { data: null, error: 'Sign in to track activities.', status: 401 };
    const key = `${userId}:${pathway}:${day}`;
    const cached = cache.get(key);
    if (!force && cached && Date.now() - cached.at < 15000) return cached.response;
    if (pending.has(key)) return pending.get(key)!;
    const started = epoch;
    const generation = readGeneration;
    const task = call<DailyAdherence>(userId, `?module=${pathway}&date=${day}`).then(result => {
      if (generation !== readGeneration) return { data: null, error: 'Activity changed. Reload progress.', status: 409 };
      if (result.data && !validDaily(result.data, userId, pathway, day)) return { data: null, error: 'Invalid activity response. Reload before tracking.', status: 422 };
      if (result.data && epoch === started) cache.set(key, { at: Date.now(), response: result });
      return result;
    }).finally(() => { if (pending.get(key) === task) pending.delete(key); });
    pending.set(key, task);
    return task;
  },
  async save(userId: string, input: { item_id: string; scheduled_date: string; mutation_id: string; expected_revision: number; status: AdherenceStatus; actual: ActualActivity }, remove = false) {
    // Invalidate in-flight reads as well as cached progress after mutations.
    invalidateAdherenceProgress();
    const result = await call<{ record: AdherenceWriteRecord | null }>(userId, '', remove ? 'DELETE' : 'POST', input);
    invalidateAdherenceProgress();
    return result;
  },
};
