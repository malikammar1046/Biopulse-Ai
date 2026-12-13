import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { compileFile, compileSource, readSource, hookHost, nativeHost, nodes, settle, storeHarness } from './testHarness.mjs';

function authHarness(raw = null) {
  const saved = new Map(raw ? [['biopulse_auth_session', raw]] : []), requests = [];
  let respond = async () => ({ status: 401, body: {} });
  const storage = {
    getItem: async key => saved.get(key) ?? null,
    setItem: async (key, value) => { saved.set(key, value); },
    removeItem: async key => { saved.delete(key); },
  };
  const { mobileSupabaseAuth: auth } = compileFile('lib/supabase.ts', {
    'react-native': { ...nativeHost, Linking: {} }, './authStorage': { authStorage: storage },
  }, { process: { env: {} }, fetch: async (url, options) => {
    requests.push([url, options]);
    const result = await respond(url, options);
    return { status: result.status, text: async () => JSON.stringify(result.body) };
  } });
  return { auth, saved, requests, respond: fn => { respond = fn; } };
}
const session = (id = 'alice', expires = Math.floor(Date.now() / 1000) + 3600) => ({ access_token: `jwt-${id}`, refresh_token: `refresh-${id}`, expires_at: expires, expires_in: 3600, user: { id, email: `${id}@test.invalid` } });

test('expired restoration never publishes an expired session after rejected refresh', async () => {
  const h = authHarness(JSON.stringify(session('alice', 1)));
  assert.equal(await h.auth.restoreSession(), null);
  assert.equal(h.auth.getSession(), null);
  await settle();
  assert.equal(h.saved.size, 0);
});
test('secure native refresh-only credentials restore through authenticated token refresh', async () => {
  const h = authHarness(JSON.stringify({ refresh_token: 'refresh-alice' }));
  h.respond(async () => ({ status: 200, body: session() }));
  assert.equal((await h.auth.restoreSession()).user.id, 'alice');
  assert.match(h.requests[0][0], /grant_type=refresh_token/);
});
test('concurrent foreground refreshes are deduplicated and do not resurrect logout', async () => {
  const h = authHarness();
  h.auth.setSession(session('alice', 1));
  let release;
  h.respond(() => new Promise(resolve => { release = resolve; }));
  const first = h.auth.ensureValidSession(), second = h.auth.ensureValidSession();
  assert.equal(h.requests.length, 1);
  h.auth.setSession(null);
  release({ status: 200, body: session() });
  assert.equal(await first, null); assert.equal(await second, null);
  assert.equal(h.auth.getSession(), null);
  await settle(); assert.equal(h.saved.size, 0);
});
test('late refresh for a previous account cannot replace the new account', async () => {
  const h = authHarness(); h.auth.setSession(session('alice', 1));
  let release; h.respond(() => new Promise(resolve => { release = resolve; }));
  const pending = h.auth.ensureValidSession();
  h.auth.setSession(session('bob'));
  release({ status: 200, body: session('alice') });
  assert.equal(await pending, null); assert.equal(h.auth.getSession().user.id, 'bob');
});
test('expired session on network failure is removed from active authentication', async () => {
  const h = authHarness(); h.auth.setSession(session('alice', 1));
  h.respond(async () => { throw new Error('Offline'); });
  assert.equal(await h.auth.ensureValidSession(), null);
  assert.equal(h.auth.getSession(), null);
});
test('valid sessions avoid unnecessary refresh requests', async () => {
  const h = authHarness(); h.auth.setSession(session());
  assert.equal((await h.auth.ensureValidSession()).user.id, 'alice');
  assert.equal(h.requests.length, 0);
});
test('logout clears local authentication even when remote logout fails', async () => {
  const h = authHarness(); h.auth.setSession(session());
  h.respond(async () => { throw new Error('Offline'); });
  const pending = h.auth.signOut();
  assert.equal(h.auth.getSession(), null);
  await pending; assert.equal(h.saved.size, 0);
});
test('native credential migration stores only the refresh token and deletes plaintext', async () => {
  const plain = new Map([['biopulse_auth_session', JSON.stringify(session())]]), secure = new Map();
  const { authStorage } = compileFile('lib/authStorage.ts', {
    'react-native': { Platform: { OS: 'android' } },
    'expo-secure-store': { getItemAsync: async key => secure.get(key) ?? null, setItemAsync: async (key, value) => { secure.set(key, value); }, deleteItemAsync: async key => { secure.delete(key); } },
    './storage': { persistentStorage: { getItem: async key => plain.get(key), removeItem: async key => { plain.delete(key); } } },
  });
  const restored = JSON.parse(await authStorage.getItem('biopulse_auth_session'));
  assert.deepEqual(restored, { refresh_token: 'refresh-alice' }); assert.equal(plain.size, 0);
  assert.deepEqual([...secure.values()], ['refresh-alice']);
  await authStorage.setItem('biopulse_auth_session', JSON.stringify(session('bob')));
  assert.deepEqual([...secure.values()], ['refresh-bob']);
  await authStorage.removeItem('biopulse_auth_session'); assert.equal(secure.size, 0);
});
test('secure-store failure never falls back to writing plaintext credentials', async () => {
  let plaintextWrites = 0;
  const { authStorage } = compileFile('lib/authStorage.ts', {
    'react-native': { Platform: { OS: 'ios' } },
    'expo-secure-store': { setItemAsync: async () => { throw new Error('Keychain unavailable'); } },
    './storage': { persistentStorage: { removeItem: async () => {}, setItem: async () => { plaintextWrites++; } } },
  });
  await assert.rejects(authStorage.setItem('biopulse_auth_session', JSON.stringify(session())), /Keychain/);
  assert.equal(plaintextWrites, 0);
});

for (const sex of ['Female', 'Male']) test(`${sex} onboarding starts unanswered and retains an explicitly empty symptom answer`, async () => {
  const h = hookHost(), writes = [];
  const mod = compileFile(`features/onboarding/${sex}OnboardingContext.tsx`, {
    react: h.React, 'react-native': nativeHost,
    '../authentication': { useAuth: () => ({ user: null }) },
    '../../services/userService': { saveOnboardingStepData: async (...args) => { writes.push(args); }, completeOnboardingInDb: async () => true, fetchOnboardingDraft: async () => null },
  });
  const Provider = mod[`${sex}OnboardingProvider`];
  let value = h.render(Provider).props.value;
  assert.equal(value.basicInfo.age, 0); assert.equal(value.basicInfo.heightCm, 0); assert.equal(value.basicInfo.weightKg, 0);
  assert.equal(value.lifestyle.sleepHours, 0);
  if (sex === 'Female') {
    assert.equal(value.cycleHealth.lastPeriodDate, ''); assert.equal(value.symptoms.length, 0); assert.equal(value.symptomsConfirmed, false);
    value.updateSymptoms([]); value = h.render(Provider).props.value;
    assert.equal(value.symptoms.length, 0); assert.equal(value.symptomsConfirmed, true);
  } else {
    assert.equal(value.lifestyle.diabetes, ''); assert.equal(Object.keys(value.adam.answers).length, 0);
  }
  assert.equal(await value.saveAndCompleteOnboarding(), false);
});

test('private provider tree preserves navigation stack and resets onboarding state when account changes', async () => {
  const h = hookHost(); let user = { id: 'alice' };
  const layoutMod = compileSource(readSource('app/_layout.tsx') + '\nexport { AccountProviders };', {
    react: h.React, 'expo-router': { Stack: {} }, 'expo-status-bar': {},
    'react-native-safe-area-context': {}, 'react-native': {}, '../constants/Colors': {},
    '../features/authentication': { useAuth: () => ({ user }) }, '../features/onboarding': {}, '../store': { RealtimeHealthStoreProvider: 'HealthProvider' },
  });
  const renderedProviders = h.render(layoutMod.AccountProviders);
  assert.equal(renderedProviders.props.key ?? renderedProviders.key ?? null, null);

  for (const sex of ['Female', 'Male']) {
    let activeUser = { id: 'alice', accessToken: 'tok-alice' };
    const localH = hookHost();
    const mod = compileFile(`features/onboarding/${sex}OnboardingContext.tsx`, {
      react: localH.React, 'react-native': nativeHost,
      '../authentication': { useAuth: () => ({ user: activeUser }) },
      '../../services/userService': { saveOnboardingStepData: async () => {}, completeOnboardingInDb: async () => true, fetchOnboardingDraft: async () => null },
    });
    const Provider = mod[`${sex}OnboardingProvider`];
    let value = localH.render(Provider).props.value;
    value.updateBasicInfo({ heightCm: 170, weightKg: 70 });
    value = localH.render(Provider).props.value;
    assert.equal(value.basicInfo.heightCm, 170);

    activeUser = { id: 'bob', accessToken: 'tok-bob' };
    value = localH.render(Provider).props.value;
    assert.equal(value.basicInfo.heightCm, 0);

    activeUser = null;
    value = localH.render(Provider).props.value;
    assert.equal(value.basicInfo.heightCm, 0);
  }
});
test('late pathway history cannot overwrite the latest selected pathway', async () => {
  const releases = {};
  const h = storeHarness({ assessmentService: {
    fetchActiveScreeningAssessment: async () => null,
    fetchAssessmentHistory: (_id, module) => new Promise(resolve => { releases[module] = resolve; }),
  } });
  h.value().switchPathway('male'); h.value().switchPathway('female');
  releases.female_pcos([{ id: 'female', module: 'female_pcos' }]); await settle();
  releases.male_hypogonadism([{ id: 'male', module: 'male_hypogonadism' }]); await settle();
  assert.equal(h.value().assessmentHistory[0].id, 'female');
});
test('profile, report deletion, and preference failures preserve confirmed UI state', async () => {
  const h = storeHarness({ updateUserProfileInDb: async () => false,
    reportService: { saveVerifiedReport: async () => ({ data: { id: 'report-id', title: 'Confirmed report' }, error: null }), deleteReport: async () => ({ data: false, error: 'Offline' }) },
  });
  const before = h.value().profile;
  assert.equal(await h.value().updateProfile({ fullName: 'Unconfirmed' }), false);
  assert.equal(h.value().profile.fullName, before.fullName);
  await h.value().saveReport({ title: 'Confirmed report' });
  assert.equal(h.value().reports.length, 1);
  assert.equal(await h.value().deleteReport('report-id'), false);
  assert.equal(h.value().reports.length, 1);
  const preferences = JSON.stringify(h.value().notifications);
  assert.equal(await h.value().updateNotificationSetting('marketingUpdates', true), false);
  assert.equal(JSON.stringify(h.value().notifications), preferences);
});
test('failed water writes never increase hydration; rapid successful taps serialize', async () => {
  let fail = true; const totals = [];
  const h = storeHarness({ trackingService: { logWater: async (_id, _token, glasses) => {
    totals.push(glasses); return fail ? { data: null, error: 'Offline' } : { data: { glasses }, error: null };
  } } });
  assert.equal(await h.value().addWaterMl(250), false);
  assert.equal(h.value().water.consumedLiters, 0);
  fail = false;
  const add = h.value().addWaterMl;
  assert.deepEqual(await Promise.all([add(250), add(250)]), [true, true]);
  assert.deepEqual(totals, [1, 1, 2]); assert.equal(h.value().water.consumedLiters, 0.5);
  assert.equal(await h.value().deleteWaterLog(h.value().water.logs[0].id), true);
  assert.equal(totals.at(-1), 1); assert.equal(h.value().water.consumedLiters, 0.25);
});
test('mutation queue rejects stale account responses and continues after failure', async () => {
  const { createMutationQueue } = compileFile('utils/mutationQueue.ts');
  let current = true, release; const values = [], errors = [];
  const enqueue = createMutationQueue(() => current, error => errors.push(error));
  const pending = enqueue(() => new Promise(resolve => { release = resolve; }), value => values.push(value));
  await settle(); current = false; release({ data: 'old-private-data', error: null });
  assert.equal(await pending, false); assert.equal(values.length, 0);
  current = true;
  assert.equal(await enqueue(async () => ({ data: null, error: 'Offline' }), value => values.push(value)), false);
  assert.equal(await enqueue(async () => ({ data: 'confirmed', error: null }), value => values.push(value)), true);
  assert.deepEqual(values, ['confirmed']); assert.equal(errors.length, 1);
});
test('clinical summary renders verified observations, handles zero risk, and delegates PDF export to the authenticated binary workflow', () => {
  const h = hookHost(), alerts = [];
  const store = { screening: { tierStatus: 'Tier 1 Complete', probability: 0, probabilityPercent: 0, riskBand: 'Lower Risk', topFactors: [] }, verifiedLabs: [
    { id: 'confirmed', testName: 'Testosterone', value: '412', unit: 'ng/dL', status: 'Normal', userVerified: true },
    { id: 'draft', testName: 'Unverified Secret', value: '999', userVerified: false },
  ] };
  const { default: Screen } = compileFile('app/(app)/clinical-summary.tsx', {
    react: h.React, 'react-native': { ...nativeHost, Alert: { alert: (...args) => alerts.push(args) } },
    'expo-router': { useRouter: () => ({ back() {}, push() {} }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'expo-status-bar': { StatusBar: 'StatusBar' }, '@expo/vector-icons': { Ionicons: 'Icon' },
    '../../constants/Colors': { BioPulseColors: {} }, '../../components/common/BioPulseBackground': {},
    '../../features/authentication': { useAuth: () => ({ pathway: 'male_hypogonadism' }) },
    '../../store': { useHealthStore: () => store }, '../../services/assessmentService': { formatAssessmentDate: () => 'Today' },
    '../../hooks/useClinicalPdf': { useClinicalPdf: () => ({ exporting: false, exportError: null, exportPdf: action => alerts.push([action]) }) },
  });
  let tree = h.render(Screen), serialized = JSON.stringify(tree);
  assert.match(serialized, /412/); assert.doesNotMatch(serialized, /Unverified Secret|6.2 mIU|8.1 mIU|4.3 ng/);
  assert.match(serialized, /Lower Risk/);
  nodes(tree, node => node.props?.accessibilityLabel === 'Export PDF')[0].props.onPress();
  assert.equal(alerts[0][0], 'download');
  store.verifiedLabs = []; tree = h.render(Screen);
  assert.match(JSON.stringify(tree), /No verified lab results/);
});
test('every literal grouped navigation target resolves to a real route', () => {
  const root = new URL('../', import.meta.url);
  function walk(url) { return fs.readdirSync(url, { withFileTypes: true }).flatMap(item => item.isDirectory() ? walk(new URL(`${item.name}/`, url)) : [new URL(item.name, url)]); }
  const routes = new Set(walk(new URL('app/', root)).filter(url => url.pathname.endsWith('.tsx')).map(url => '/' + path.relative(new URL('app/', root).pathname, url.pathname).replaceAll('\\', '/').replace(/\.tsx$/, '').replace(/\/index$/, '')));
  for (const dir of ['app/', 'components/', 'hooks/']) for (const file of walk(new URL(dir, root)).filter(url => /\.tsx?$/.test(url.pathname))) {
    for (const match of fs.readFileSync(file, 'utf8').matchAll(/["'`]((?:\/\(app\)|\/\(auth\))\/[^"'`?\s${}]+)["'`?]/g)) assert.ok(routes.has(match[1]), `${file.pathname}: missing ${match[1]}`);
  }
});
test('production config rejects development endpoints and disables cleartext', () => {
  const require = createRequire(import.meta.url), config = require('../app.json').expo;
  const env = { APP_ENV: 'production' };
  const mod = compileSource(readSource('app.config.js').replace('module.exports =', 'exports.configure ='), {}, { process: { env } });
  assert.throws(() => mod.configure({ config }), /HTTPS/);
  Object.assign(env, { EXPO_PUBLIC_BACKEND_URL: 'https://api.test.invalid', EXPO_PUBLIC_SUPABASE_URL: 'https://db.test.invalid', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'public-test' });
  const production = mod.configure({ config });
  assert.equal(production.android.usesCleartextTraffic, false);
  assert.equal(production.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === 'expo-build-properties')[1].android.usesCleartextTraffic, false);
});

test('cached auth profiles follow refreshed tokens, account switches and logout', () => {
  let active = session();
  const { getCurrentUser } = compileFile('features/authentication/authService.ts', {
    '../../lib/supabase': { mobileSupabaseAuth: { getSession: () => active } },
  });
  assert.equal(getCurrentUser().accessToken, 'jwt-alice');
  active = { ...active, access_token: 'rotated-alice' };
  assert.equal(getCurrentUser().accessToken, 'rotated-alice');
  active = session('bob'); assert.equal(getCurrentUser().id, 'bob');
  active = null; assert.equal(getCurrentUser(), null);
});

test('new-profile SQL defaults are not restored as confirmed questionnaire answers', async () => {
  const stored = new Map(); let success = false;
  const user = compileFile('services/userService.ts', {
    '../lib/supabase': { SUPABASE_URL: 'https://test.invalid', SUPABASE_ANON_KEY: 'public-test' },
    '../lib/storage': { persistentStorage: { getItem: async key => stored.get(key) ?? null, setItem: async (key, value) => stored.set(key, value), removeItem: async key => stored.delete(key) } },
    './assessmentService': { BACKEND_API_URL: 'https://test.invalid/api' }, './api': { getSupabaseHeaders: () => ({}) },
  }, { fetch: async (_url, options) => options?.method === 'PATCH' ? { ok: success } : { ok: true, json: async () => [{ is_onboarded: false, cycle_length: '28', period_regularity: 'mostly_regular', sleep_hours: 7.5, fast_food_intake: 'occasional', is_pregnant: false }] } });
  const draft = await user.fetchOnboardingDraft('alice', 'jwt-alice');
  assert.equal(draft.cycleLength, undefined); assert.equal(draft.sleepHours, undefined); assert.equal(draft.pregnancyStatus, undefined);
  stored.set('biopulse_onboarding_draft_alice', JSON.stringify({ sleepHours: 9, symptomsConfirmed: true, commonSymptoms: [] }));
  assert.equal((await user.fetchOnboardingDraft('alice', 'jwt-alice')).sleepHours, 9);
  assert.equal(await user.completeOnboardingInDb('alice', 'jwt-alice'), false);
  assert.ok(stored.has('biopulse_onboarding_draft_alice'));
  assert.equal(stored.has('biopulse_onboarding_completed_alice'), false);
  success = true;
  assert.equal(await user.completeOnboardingInDb('alice', 'jwt-alice'), true);
  assert.equal(stored.has('biopulse_onboarding_draft_alice'), false);
});

test('report notifications distinguish verified data from drafts', async () => {
  const inserted = [];
  const mod = compileFile('services/notificationService.ts', { './api': {
    SUPABASE_URL: 'https://test.invalid', getSupabaseHeaders: () => ({}),
    safeRequest: async (url, options) => {
      if (options.method === 'POST') { inserted.push(...JSON.parse(options.body)); return { data: null, error: null, status: 201 }; }
      const data = url.includes('/medical_reports?') ? [{ id: 'draft', title: 'Draft', status: 'needs_verification' }, { id: 'verified', title: 'Verified', status: 'verified' }] : [];
      return { data, error: null, status: 200 };
    },
  } });
  await mod.notificationService.syncClinicalNotifications('jwt-alice', 'alice', 'female');
  const draft = inserted.find(item => item.related_entity_id === 'draft'), verified = inserted.find(item => item.related_entity_id === 'verified');
  assert.match(draft.subtitle, /Review and confirm/); assert.doesNotMatch(draft.subtitle, /analyzed and verified/);
  assert.equal(verified.title, 'Lab upload processed');
});
