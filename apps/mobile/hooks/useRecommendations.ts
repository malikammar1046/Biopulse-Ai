import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../features/authentication';
import { LifestyleRecommendations, SavedAIPlan, recommendationService, resolveRecommendationPathway } from '../services/recommendationService';

export function useRecommendations(withSavedPlan = false) {
  const { user } = useAuth();
  const pathway = resolveRecommendationPathway(user);
  const key = `${user?.id ?? ''}:${pathway ?? ''}`;
  const sequence = useRef(0);
  const [state, setState] = useState<{ key: string; data: LifestyleRecommendations | null; plan: SavedAIPlan | null; error: string | null; planError: string | null; loading: boolean; planLoading: boolean }>({ key, data: null, plan: null, error: null, planError: null, loading: true, planLoading: false });
  const load = useCallback(async (refresh = false) => {
    const run = ++sequence.current;
    if (!user?.id || !pathway) {
      setState({ key, data: null, plan: null, error: 'Confirm your profile pathway and gender before viewing personalized guidance.', planError: null, loading: false, planLoading: false });
      return;
    }
    setState({ key, data: null, plan: null, error: null, planError: null, loading: true, planLoading: false });
    const result = await recommendationService.getCurrent(user.id, pathway, refresh);
    if (run !== sequence.current) return;
    setState({ key, data: result.data, plan: null, error: result.error, planError: null, loading: false, planLoading: withSavedPlan && !!result.data });
    if (withSavedPlan && result.data) {
      const saved = await recommendationService.getSavedAIPlan(user.id, pathway, refresh);
      if (run === sequence.current) setState(s => ({ ...s, plan: saved.data?.plan ?? null, planError: saved.error, planLoading: false }));
    }
  }, [user?.id, pathway, key, withSavedPlan]);
  useEffect(() => { void load(); return () => { sequence.current++; }; }, [load, user?.accessToken]);
  const visible = state.key === key ? state : { key, data: null, plan: null, error: null, planError: null, loading: true, planLoading: false };
  return { ...visible, reload: () => load(false), refresh: () => load(true) };
}
