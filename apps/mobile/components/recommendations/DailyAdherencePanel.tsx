import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, TextInput, Modal, ScrollView, AppState } from 'react-native';
import { useAuth } from '../../features/authentication';
import { useHealthStore } from '../../store/healthStore';
import { resolveRecommendationPathway } from '../../services/recommendationService';
import { adherenceService, ActualActivity, AdherenceRecord, AdherenceStatus, DailyAdherence, PlanItem, localDate } from '../../services/adherenceService';
import { useFocusEffect } from 'expo-router';

// Idempotency token only, never an identity/authorization credential.
function mutationId() { return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.floor(Math.random() * 16); return (c === 'x' ? r : (r & 3) | 8).toString(16); }); }
const box = { backgroundColor: '#FFFFFF', padding: 16, borderRadius: 16, marginBottom: 12, borderWidth: 1, borderColor: '#CBD5E1' } as const;
const button = { padding: 12, minHeight: 44, backgroundColor: '#FCE7F3', borderRadius: 10, marginVertical: 4 } as const;
const inputStyle = { borderWidth: 1, borderColor: '#94A3B8', padding: 12, borderRadius: 8, marginVertical: 5, color: '#0F172A' } as const;

export function DailyAdherencePanel({ kind }: { kind?: PlanItem['kind'] }) {
  const { user } = useAuth();
  const { loadNutritionData, loadMovementData } = useHealthStore();
  const pathway = resolveRecommendationPathway(user);
  const [day, setDay] = useState(localDate());
  const owner = `${user?.id}:${pathway}:${day}`;
  const currentOwner = useRef(owner);
  currentOwner.current = owner;
  const sequence = useRef(0);
  const [state, setState] = useState<{ owner: string; data: DailyAdherence | null; error: string | null; loading: boolean }>({ owner, data: null, error: null, loading: true });
  const [editor, setEditor] = useState<{ owner: string; item: PlanItem; record?: AdherenceRecord; mutation: string } | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const submitted = useRef<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const load = useCallback(async (force = false) => {
    const run = ++sequence.current;
    setState({ owner, data: null, error: null, loading: true });
    if (!user?.id || !pathway) { setState({ owner, data: null, error: 'Confirm your profile pathway before tracking.', loading: false }); return; }
    const result = await adherenceService.daily(user.id, pathway, day, force);
    if (sequence.current === run) setState({ owner, data: result.data, error: result.error, loading: false });
  }, [owner, user?.id, pathway, day]);
  useFocusEffect(useCallback(() => { void load(); return () => { sequence.current++; }; }, [load]));
  useEffect(() => { const listener = AppState.addEventListener('change', s => { if (s === 'active') { const today = localDate(); if (day === today) void load(true); else setDay(today); } }); return () => listener.remove(); }, [load, day]);
  useEffect(() => { setEditor(null); setSaveError(null); }, [owner]);
  const data = state.owner === owner ? state.data : null;
  function open(item: PlanItem, historicalRecord?: AdherenceRecord) {
    submitted.current = null;
    const record = historicalRecord ?? data?.records.find(r => r.item_id === item.id);
    // Canonical logs override saved metadata after edits made from another diary.
    const actual = { ...record?.actual, ...record?.food, ...record?.workout };
    setFields(Object.fromEntries(Object.entries(actual).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])));
    setSaveError(null); setEditor({ owner, item, record, mutation: mutationId() });
  }
  async function save(status: AdherenceStatus, remove = false) {
    if (!editor || editor.owner !== owner || !user?.id || saving.current) return;
    let actual: ActualActivity = {};
    if (!remove && status !== 'skipped') {
      actual = Object.fromEntries(Object.entries(fields).filter(([, v]) => v.trim()).map(([k, v]) => [k, ['consumed_percent','calories','protein_g','carbs_g','fat_g','duration_minutes','sleep_hours'].includes(k) ? Number(v) : v.trim()]));
      if (Object.values(actual).some(v => typeof v === 'number' && !Number.isFinite(v))) { setSaveError('Enter valid numbers.'); return; }
      if (editor.item.kind === 'meal' && (!actual.food_name || !actual.portion_description || !actual.consumed_percent)) { setSaveError('Enter actual food, portion and percent consumed.'); return; }
      if (editor.item.kind === 'workout' && (!Number.isInteger(actual.duration_minutes) || !actual.duration_minutes)) { setSaveError('Enter the actual whole minutes performed.'); return; }
      if (editor.item.kind === 'habit' && !actual.notes) { setSaveError('Describe what you actually did.'); return; }
    }
    const input = { item_id: editor.item.id, scheduled_date: day, mutation_id: editor.mutation,
      expected_revision: editor.record?.revision ?? 0, status, actual };
    const signature = JSON.stringify({ input, remove });
    if (submitted.current && submitted.current !== signature) { setSaveError('Cancel and reload before changing an uncertain submission.'); return; }
    submitted.current = signature;
    saving.current = true; setBusy(true); setSaveError(null);
    try {
      const result = await adherenceService.save(user.id, input, remove);
      if (editor.owner !== currentOwner.current) return;
      if (result.error) { setSaveError(result.error); return; }
      setEditor(null);
      await Promise.all([load(true), loadNutritionData(), loadMovementData()]);
    } catch { if (editor.owner === currentOwner.current) setSaveError('The result is uncertain. Retry unchanged or cancel and reload.'); }
    finally { saving.current = false; if (editor.owner === currentOwner.current) setBusy(false); }
  }
  const field = (name: string, label: string, numeric = false) => <View key={name}><Text>{label}</Text><TextInput accessibilityLabel={label} placeholder={label} keyboardType={numeric ? 'decimal-pad' : 'default'} editable={!busy} value={fields[name] ?? ''} onChangeText={v => setFields(f => ({ ...f, [name]: v }))} style={inputStyle} /></View>;
  return <View style={box}>
    <Text accessibilityRole="header" style={{ fontSize: 18, fontWeight: '700' }}>Daily recommendation progress</Text>
    <Text>Scheduled date (YYYY-MM-DD, your local calendar)</Text>
    <Text accessibilityLabel="Adherence date">{day}</Text>
    <View style={{ flexDirection: 'row', gap: 8 }}>{[-1, 1].map(delta => <Pressable key={delta} accessibilityRole="button" style={button} onPress={() => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + delta); setDay(localDate(d)); }}><Text>{delta < 0 ? 'Previous day' : 'Next day'}</Text></Pressable>)}</View>
    <Pressable accessibilityRole="button" style={button} disabled={busy} onPress={() => load(true)}><Text>Reload activity progress</Text></Pressable>
    {(state.loading || state.owner !== owner) && <Text accessibilityState={{ busy: true }}>Loading persisted progress…</Text>}
    {state.owner === owner && state.error && <Text accessibilityRole="alert">{state.error}</Text>}
    {data && <>
      <Text accessibilityLabel="Persisted daily progress">{data.progress.completed}/{data.progress.total} completed · {data.progress.partially_completed} partial · {data.progress.skipped} skipped · {data.progress.pending} pending ({data.progress.completion_percent}%)</Text>
      <Text>Completion is self-reported. Planned activities are never logged automatically. Progress covers this rule-based plan; manual diary entries remain separate.</Text>
      {data.previous_plan_records.filter(r => r.status !== 'deleted').length > 0 && <Text>Earlier plan entries are retained for this date and excluded from the current plan total.</Text>}
      {data.items.filter(i => !kind || i.kind === kind).map(item => {
        const r = data.records.find(r => r.item_id === item.id);
        return <View key={item.id} style={{ marginTop: 14 }}><Text style={{ fontWeight: '700' }}>{item.title}</Text>
          <Text>{item.kind} · {r && r.status !== 'deleted' ? r.status.replace(/_/g, ' ') : 'pending'}</Text>
          {r?.workout && <Text>Actual: {r.workout.duration_minutes} min</Text>}
          {r?.food && <Text>Actual: {r.food.food_name}, {r.food.portion_description}{r.food.calories != null ? `, ${r.food.calories} kcal` : ''}</Text>}
          {item.kind === 'habit' && r?.status !== 'deleted' && <Text>{r?.actual.notes}{r?.actual.duration_minutes != null ? ` · ${r.actual.duration_minutes} min` : ''}{r?.actual.sleep_hours != null ? ` · ${r.actual.sleep_hours} hours slept` : ''}</Text>}
          <Pressable accessibilityRole="button" accessibilityLabel={`Log or edit ${item.title}`} style={button} onPress={() => open(item)}><Text>Log / edit actual activity</Text></Pressable></View>;
      })}
      {!data.items.some(i => !kind || i.kind === kind) && <Text>No activities of this type scheduled for this date.</Text>}
      {data.previous_plan_records.filter(r => r.status !== 'deleted' && r.item && (!kind || r.item.kind === kind)).map(r => <View key={r.id} style={{ marginTop: 12 }}>
        <Text>Earlier plan entry: {r.item!.title} · {r.status.replace(/_/g, ' ')}</Text>
        <Text>Historical activity only; follow the current safety guidance above.</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`Edit earlier entry ${r.item!.title}`} style={button} onPress={() => open(r.item!, r)}><Text>Edit / delete earlier entry</Text></Pressable>
      </View>)}
      <Text>{data.disclaimer}</Text>
    </>}
    <Modal visible={!!editor && editor.owner === owner} transparent animationType="slide" onRequestClose={() => { if (!busy) setEditor(null); }}>
      <View style={{ flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: 16 }}><ScrollView style={{ backgroundColor: 'white', borderRadius: 16, padding: 16 }} contentContainerStyle={{ paddingBottom: 40 }}>
        <Text accessibilityRole="header" style={{ fontSize: 20 }}>{editor?.item.title}</Text><Text>{day} · Enter what actually happened. Do not copy planned amounts unless performed.</Text>
        {editor?.item.kind === 'habit' && <Text>{String(editor.item.details.action_item)} · {String(editor.item.details.timing)}</Text>}
        {editor?.item.kind === 'workout' && <Text>Planned: {String(editor.item.details.duration_mins)} min · {String(editor.item.details.intensity)}. {String(editor.item.details.coaching_cue)}</Text>}
        {editor?.item.kind === 'meal' && <>{field('food_name', 'Actual food consumed')}{field('portion_description', 'Actual portion consumed')}{field('consumed_percent', 'Percent of recommendation consumed (1–100)', true)}{field('calories', 'Actual calories (optional)', true)}{field('protein_g', 'Actual protein grams (optional)', true)}{field('carbs_g', 'Actual carbohydrate grams (optional)', true)}{field('fat_g', 'Actual fat grams (optional)', true)}</>}
        {editor?.item.kind === 'workout' && <>{field('activity_name', 'Actual activity name (optional)')}{field('duration_minutes', 'Actual workout minutes', true)}</>}
        {editor?.item.kind === 'habit' && <>{field('duration_minutes', 'Actual habit / breathing minutes (optional)', true)}{String(editor.item.details.category).toLowerCase() === 'sleep' && field('sleep_hours', 'Actual hours slept (optional)', true)}</>}
        {field('notes', 'What you actually did / notes')}
        {saveError && <Text accessibilityRole="alert">{saveError} If the result is uncertain, retry unchanged or cancel and reload before editing.</Text>}
        {(['completed', 'partially_completed', 'skipped'] as const).map(s => <Pressable key={s} accessibilityRole="button" disabled={busy} style={button} onPress={() => save(s)}><Text>{busy ? 'Saving…' : `Save ${s.replace(/_/g, ' ')}`}</Text></Pressable>)}
        {editor?.record && editor.record.status !== 'deleted' && <Pressable accessibilityRole="button" disabled={busy} style={button} onPress={() => save('skipped', true)}><Text>Delete entry and linked log</Text></Pressable>}
        <Pressable accessibilityRole="button" disabled={busy} style={button} onPress={() => setEditor(null)}><Text>Cancel / close</Text></Pressable>
      </ScrollView></View>
    </Modal>
  </View>;
}
