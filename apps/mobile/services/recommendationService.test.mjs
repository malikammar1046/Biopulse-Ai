import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const read = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
function compile(source, imports) {
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText;
  const exports = {};
  vm.runInNewContext(output, { exports, require: name => { if (!(name in imports)) throw Error(name); return imports[name]; }, Map, Set, Date });
  return exports;
}
function harness() {
  let session = { user: { id: 'alice' }, access_token: 'jwt-alice' };
  let listener;
  const calls = [];
  let respond = async () => ({ data: fixture('female_pcos'), error: null, status: 200 });
  const service = compile(read('./recommendationService.ts'), {
    './api': { getDjangoBaseUrl: () => 'https://test/api', getDjangoHeaders: token => ({ Authorization: `Bearer ${token}` }), safeRequest: async (...args) => { calls.push(args); return respond(...args); } },
    '../lib/supabase': { mobileSupabaseAuth: { getSession: () => session }, subscribeToAuthChanges: fn => { listener = fn; } },
  });
  return { ...service, calls, respond: fn => { respond = fn; }, session: s => { session = s; listener(s); } };
}
function fixture(pathway, id = 'alice') {
  return { user_id: id, pathway, safety_status: 'MODIFY', safety_notices: ['Avoid peanuts', 'Joint protection'], disclaimer: `${pathway} educational disclaimer`, missing_data: [], has_assessment: true,
    recommendations: [{ id: 'clinical', category: 'clinical', title: 'Clinician review', action_summary: 'Arrange follow-up', why_this_is_recommended: 'Review labs', based_on_patient_data: [], safety_status: 'CLINICIAN_REVIEW', clinician_review: true, clinician_review_reason: 'Review hormonal markers' }],
    nutrition: { strategy_title: pathway === 'female_pcos' ? 'PCOS nutrition' : 'Male metabolic nutrition', strategy_summary: 'Personalized dietary strategy', key_guidelines: ['Emphasize legumes'], daily_targets: { daily_calories_kcal: 1800, protein: { name: 'Protein', grams: 90, guidance: 'Distribute daily' }, carbohydrates: { name: 'Carbohydrates', grams: null, guidance: 'Use balanced meals' }, fats: { name: 'Fat', grams: 60, guidance: 'Include healthy fats' } }, targeted_swaps: [{ swap_title: 'Food swap', replace_food: 'Refined grains', recommended_alternative: 'Whole grains', clinical_mechanism: 'Fiber' }], meal_concepts: [] },
    fitness: { protocol_name: `${pathway} protocol`, weekly_frequency: '3 sessions', overview: 'Personalized exercise', aerobic_target_minutes: '150', resistance_target_sessions: '2', pathway_clinical_benefit: pathway === 'female_pcos' ? 'PCOS insulin support' : 'Male hormonal health support', weekly_schedule: [{ day_name: 'Monday', focus: 'Walking', duration_mins: 20, intensity: 'low', modality: 'aerobic', key_movements: ['Easy walking'], coaching_cue: 'Comfortable pace' }], recovery_guidance: 'Rest between sessions' },
    lifestyle: { circadian_headline: 'Morning light', sleep_target_hours: '7-9', stress_management_protocol: 'Slow breathing', recommended_habits: [{ category: 'Sleep', title: 'Consistent bedtime', action_item: 'Dim lights', timing: 'Evening', rationale: 'Recovery' }] } };
}
for (const pathway of ['female_pcos', 'male_hypogonadism']) {
  test(`${pathway}: authenticated retrieval, shared cache, explicit rule refresh`, async () => {
    const h = harness(); h.respond(async () => ({ data: fixture(pathway), error: null, status: 200 }));
    const [a, b] = await Promise.all([h.recommendationService.getCurrent('alice', pathway), h.recommendationService.getCurrent('alice', pathway)]);
    assert.equal(a.data.pathway, pathway); assert.equal(b.data.pathway, pathway); assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0][1].headers.Authorization, 'Bearer jwt-alice'); assert.match(h.calls[0][0], new RegExp(`module=${pathway}`));
    await h.recommendationService.getCurrent('alice', pathway); assert.equal(h.calls.length, 1);
    await h.recommendationService.getCurrent('alice', pathway, true); assert.equal(h.calls.length, 2); assert.match(h.calls[1][0], /refresh=true/);
    assert.ok(h.calls.every(([url]) => !url.includes('ai-plan')));
  });
}
test('logout, account switch, in-flight responses and ownership validation', async () => {
  const h = harness(); let release;
  h.respond(() => new Promise(resolve => { release = resolve; }));
  const pending = h.recommendationService.getCurrent('alice', 'female_pcos');
  h.session({ user: { id: 'bob' }, access_token: 'jwt-bob' });
  release({ data: fixture('female_pcos'), error: null, status: 200 });
  assert.equal((await pending).data, null);
  h.respond(async () => ({ data: fixture('female_pcos'), error: null, status: 200 }));
  assert.equal((await h.recommendationService.getCurrent('bob', 'female_pcos')).status, 422);
  h.session(null); assert.equal((await h.recommendationService.getCurrent('bob', 'female_pcos')).status, 401);
});
test('failures retry without caching fabricated data; wrong pathway rejected', async () => {
  const h = harness(); h.respond(async () => ({ data: null, error: 'Network unavailable', status: 0 }));
  assert.equal((await h.recommendationService.getCurrent('alice', 'female_pcos')).error, 'Network unavailable');
  h.respond(async () => ({ data: fixture('male_hypogonadism'), error: null, status: 200 }));
  assert.equal((await h.recommendationService.getCurrent('alice', 'female_pcos')).status, 422);
  h.respond(async () => ({ data: fixture('female_pcos'), error: null, status: 200 }));
  assert.ok((await h.recommendationService.getCurrent('alice', 'female_pcos')).data); assert.equal(h.calls.length, 3);
});
test('saved plan retrieval uses GET saved_only, supports empty result', async () => {
  const h = harness(); h.respond(async () => ({ data: { plan: null }, error: null, status: 200 }));
  assert.equal((await h.recommendationService.getSavedAIPlan('alice', 'female_pcos')).data.plan, null);
  assert.match(h.calls[0][0], /saved_only=true/); assert.equal(h.calls[0][1].method, undefined);
});
test('missing and conflicting profile information never defaults to female', () => {
  const h = harness(); assert.equal(h.resolveRecommendationPathway(null), null);
  assert.equal(h.resolveRecommendationPathway({ pathway: 'female', gender: 'male' }), null);
  assert.equal(h.resolveRecommendationPathway({ pathway: 'male', gender: 'male' }), 'male_hypogonadism');
});
// Render actual presentation functions with a small host renderer; no native device required.
function renderHarness() {
  const React = { createElement: (type, props, ...children) => typeof type === 'function' ? type({ ...props, children }) : ({ type, props, children }) };
  return compile(read('../components/recommendations/RecommendationContent.tsx'), { react: { default: React }, 'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable', StyleSheet: { create: x => x } }, '../../hooks/useRecommendations': { useRecommendations: () => ({}) }, './DailyAdherencePanel': { DailyAdherencePanel: () => null } });
}
for (const pathway of ['female_pcos', 'male_hypogonadism']) {
  test(`${pathway}: actual pillar renderer includes nutrition, exercise, sleep, stress and safety`, () => {
    const ui = renderHarness(), data = fixture(pathway);
    const nutrition = JSON.stringify(ui.PillarContent({ data, category: 'Nutrition' }));
    assert.match(nutrition, /1800 kcal/); assert.match(nutrition, /90 g/); assert.match(nutrition, /Whole grains/);
    const fitness = JSON.stringify(ui.PillarContent({ data, category: 'Movement' })); assert.match(fitness, /Monday: Walking/); assert.match(fitness, /20 min/); assert.match(fitness, /Rest between sessions/);
    const lifestyle = JSON.stringify(ui.PillarContent({ data, category: 'Lifestyle' })); assert.match(lifestyle, /Slow breathing/); assert.match(lifestyle, /Dim lights/); assert.match(lifestyle, /7-9/);
    const safety = JSON.stringify(ui.SafetyNotices({ data })); assert.match(safety, /Avoid peanuts/); assert.match(safety, /Review hormonal markers/);
    if (pathway === 'male_hypogonadism') assert.doesNotMatch(nutrition + fitness + lifestyle + safety, /PCOS|ovarian/);
  });
}
test('actual state renderer shows loading skeleton, errors, retry and empty follow-up', () => {
  const ui = renderHarness(); const loading = ui.RecommendationState({ loading: true, error: null, retry() {} });
  assert.equal(loading.props.accessibilityState.busy, true);
  let retried = false; const error = ui.RecommendationState({ loading: false, error: 'Offline', retry() { retried = true; } });
  assert.match(JSON.stringify(error), /Offline/); error.children[1].props.onPress(); assert.ok(retried);
  const data = fixture('female_pcos'); data.recommendations = [];
  assert.match(JSON.stringify(ui.PillarContent({ data, category: 'Follow-up' })), /No additional follow-up/);
});

function screenHarness(state, selectedCategory = 'Nutrition') {
  const navigations = [];
  const React = { createElement: (type, props, ...children) => typeof type === 'function' ? type({ ...props, children }) : ({ type, props, children }) };
  const react = { default: React, useState: initial => [initial, () => {}] };
  const native = { View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView', RefreshControl: 'RefreshControl', StyleSheet: { create: x => x } };
  const ui = compile(read('../components/recommendations/RecommendationContent.tsx'), { react, 'react-native': native, '../../hooks/useRecommendations': { useRecommendations: () => state }, './DailyAdherencePanel': { DailyAdherencePanel: () => null } });
  const imports = { react, 'react-native': native, 'expo-router': { useRouter: () => ({ back() {}, push: path => navigations.push(path) }), useLocalSearchParams: () => ({ category: selectedCategory }) }, 'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }, '../../components/common/BioPulseBackground': { BioPulseBackground: 'Background' }, '../../hooks/useRecommendations': { useRecommendations: () => state }, '../../components/recommendations/RecommendationContent': ui };
  imports['../../components/recommendations/DailyAdherencePanel'] = { DailyAdherencePanel: () => null };
  return { render: name => compile(read(`../app/(app)/${name}.tsx`), imports).default(), navigations };
}
function nodes(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap(child => nodes(child, predicate));
  if (!tree || typeof tree !== 'object') return [];
  return [...(predicate(tree) ? [tree] : []), ...nodes(tree.children, predicate)];
}
for (const pathway of ['female_pcos', 'male_hypogonadism']) {
  test(`${pathway}: actual recommendation and meal screens render backend output and keep diary navigation`, () => {
    const data = fixture(pathway); data.generated_at = '2026-10-22T10:00:00Z';
    data.nutrition.meal_concepts = [{ meal_type: 'Breakfast', title: 'Safety-filtered meal', description: 'Backend meal description', key_ingredients: ['Lentils'], hormonal_benefit: 'Backend explanation', est_calories: null }];
    const meal = { name: 'Saved meal', description: 'Saved description', why: 'Saved explanation' };
    const plan = { engine_type: 'Hybrid engine', summary: 'Saved plan', nutrition: { daily_meals: [{ day: 1, day_name: 'Monday', breakfast: meal, lunch: meal, dinner: meal, snack: meal }] }, safety_notices: ['Saved safety notice'], disclaimer: 'Saved disclaimer' };
    const h = screenHarness({ data, plan, loading: false, error: null, reload() {}, refresh() {} });
    const rec = JSON.stringify(h.render('recommendations')); assert.match(rec, /1800 kcal/); assert.match(rec, /Avoid peanuts/);
    const screen = h.render('meal-plan'), rendered = JSON.stringify(screen);
    assert.match(rendered, /Safety-filtered meal/); assert.match(rendered, /Meal calories unavailable/); assert.match(rendered, /Lentils/); assert.match(rendered, /Monday/); assert.match(rendered, /Saved meal/); assert.match(rendered, /Manually logged meals/);
    const diary = nodes(screen, n => n.type === 'Pressable' && JSON.stringify(n.children).includes('Open food diary'))[0];
    diary.props.onPress(); assert.deepEqual(h.navigations, ['/(app)/nutrition']);
    if (pathway === 'male_hypogonadism') assert.doesNotMatch(rec + rendered, /PCOS|ovarian/);
  });
}
test('malformed nested responses are rejected before rendering', async () => {
  const h = harness(); const data = fixture('female_pcos'); data.fitness.weekly_schedule = null;
  h.respond(async () => ({ data, error: null, status: 200 }));
  assert.equal((await h.recommendationService.getCurrent('alice', 'female_pcos')).status, 422);
});
test('valid saved plan response is preserved without generation', async () => {
  const h = harness(); const meal = { name: 'Saved', description: 'Description', why: 'Reason' };
  const plan = { pathway: 'female_pcos', context_version: 'current', summary: 'Saved summary', engine_type: 'Hybrid', disclaimer: 'Educational', safety_notices: [], nutrition: { daily_meals: [{ day: 1, day_name: 'Monday', breakfast: meal, lunch: meal, dinner: meal, snack: meal }] } };
  h.respond(async () => ({ data: { plan }, error: null, status: 200 }));
  assert.equal((await h.recommendationService.getSavedAIPlan('alice', 'female_pcos')).data.plan, plan);
});

test('workout schedule opens editable log details without recording completion', () => {
  const ui = renderHarness(), data = fixture('male_hypogonadism'); let selected;
  const tree = ui.PillarContent({ data, category: 'Movement', onLogWorkout: session => { selected = session; } });
  assert.equal(selected, undefined);
  const button = nodes(tree, n => n.type === 'Pressable' && n.props.accessibilityLabel?.includes('Enter activity log details'))[0];
  button.props.onPress(); assert.equal(selected, data.fitness.weekly_schedule[0]);
  assert.doesNotMatch(JSON.stringify(tree), /completed|Activity Saved/);
});

test('actual hook masks previous account data before effects and ignores late responses', async () => {
  const slots = []; let cursor = 0; const effects = []; let profile = { id: 'alice', pathway: 'female_pcos', accessToken: 'alice-jwt' };
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => v === b[i]);
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }]; },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useCallback(fn, deps) { const i = cursor++; if (!slots[i] || !same(slots[i].deps, deps)) slots[i] = { deps, fn }; return slots[i].fn; },
    useEffect(fn, deps) { const i = cursor++; if (!slots[i] || !same(slots[i].deps, deps)) { const prior = slots[i]; slots[i] = { deps }; effects.push(() => { prior?.cleanup?.(); slots[i].cleanup = fn(); }); } },
  };
  const requests = [];
  const hook = compile(read('../hooks/useRecommendations.ts'), { react, '../features/authentication': { useAuth: () => ({ user: profile }) }, '../services/recommendationService': { resolveRecommendationPathway: user => user?.pathway ?? null, recommendationService: { getCurrent: (id, pathway) => new Promise(resolve => requests.push({ id, pathway, resolve })), getSavedAIPlan: async () => ({ data: { plan: null }, error: null }) } } });
  const render = () => { cursor = 0; return hook.useRecommendations(); };
  const flush = () => { while (effects.length) effects.shift()(); };
  assert.equal(render().loading, true); flush();
  profile = { id: 'bob', pathway: 'male_hypogonadism', accessToken: 'bob-jwt' };
  assert.equal(render().data, null); flush();
  requests[0].resolve({ data: fixture('female_pcos'), error: null });
  await new Promise(setImmediate); assert.equal(render().data, null);
  requests[1].resolve({ data: fixture('male_hypogonadism', 'bob'), error: null });
  await new Promise(setImmediate); assert.equal(render().data.user_id, 'bob');
  profile = null; assert.equal(render().data, null); flush();
  assert.match(render().error, /profile pathway/);
});

for (const kind of ['meal', 'fitness']) {
  test(`${kind} diary edits preserve actual values and invalidate adherence progress`, async () => {
    const calls = []; let invalidated = 0;
    const api = { SUPABASE_URL: 'http://local', getSupabaseHeaders: token => ({ Authorization: `Bearer ${token}` }), safeRequest: async (url, options) => {
      calls.push({url,options}); return {data:[{id:'own-log'}],error:null,status:200};
    } };
    const module = compile(read(kind === 'meal' ? './nutritionService.ts' : './trackingService.ts'), { './api': api, './adherenceService': { invalidateAdherenceProgress() { invalidated++; } } });
    const res = kind === 'meal' ? await module.NutritionService.updateFoodLog('own-log','jwt',{mealType:'lunch',foodName:'Actual meal',calories:123,portionDescription:'half bowl'}) : await module.TrackingService.updateFitnessLog('own-log','jwt',{activityName:'Actual walk',durationMinutes:7});
    assert.equal(res.data,true); assert.equal(invalidated,1); assert.equal(calls[0].options.method,'PATCH');
    const body=JSON.parse(calls[0].options.body); assert.equal(body.user_id,undefined);
    if (kind==='meal') { assert.equal(body.calories,123); assert.equal(body.carbs_g,null); } else assert.equal(body.duration_minutes,7);
  });
  test(`existing ${kind} logging persists authenticated user input and propagates failures`, async () => {
    const calls = []; let fail = false;
    const api = { SUPABASE_URL: 'https://mock.supabase.test', getSupabaseHeaders: token => ({ Authorization: `Bearer ${token}` }), safeRequest: async (url, options) => {
      calls.push({ url, options });
      return fail ? { data: null, error: 'Unavailable', status: 503 } : { data: [{ id: 'saved-log', ...JSON.parse(options.body) }], error: null, status: 201 };
    } };
    const module = compile(read(kind === 'meal' ? './nutritionService.ts' : './trackingService.ts'), { './api': api, './adherenceService': { invalidateAdherenceProgress() {} } });
    const save = kind === 'meal' ? () => module.NutritionService.logFood('alice', 'jwt-alice', { mealType: 'breakfast', foodName: 'Manually entered meal', calories: 350, proteinG: 20 }) : () => module.TrackingService.logFitness('alice', 'jwt-alice', { activityType: 'walking', activityName: 'Actual walk', durationMinutes: 18 });
    assert.equal(calls.length, 0);
    const result = await save(); assert.equal(result.data.id, 'saved-log');
    assert.equal(calls[0].options.headers.Authorization, 'Bearer jwt-alice');
    assert.equal(JSON.parse(calls[0].options.body).user_id, 'alice');
    assert.match(calls[0].url, kind === 'meal' ? /nutrition_food_logs$/ : /fitness_logs$/);
    fail = true; assert.equal((await save()).error, 'Unavailable');
  });
}
