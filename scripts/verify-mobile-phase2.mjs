// Runs actual mobile service code against isolated local HTTP services.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { compileFile } from '../apps/mobile/services/testHarness.mjs';
const root = new URL('../', import.meta.url);
const env = Object.fromEntries(fs.readFileSync(new URL('apps/mobile/.env.development.local', root), 'utf8').split(/\r?\n/).filter(line => line.includes('=') && !line.startsWith('#')).map(line => { const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1).replace(/^['"]|['"]$/g, '')]; }));
assert.equal(env.EXPO_PUBLIC_SUPABASE_URL, 'http://127.0.0.1:54321');
assert.equal(env.EXPO_PUBLIC_BACKEND_URL, 'http://127.0.0.1:8000/api');
const base = env.EXPO_PUBLIC_SUPABASE_URL, backend = env.EXPO_PUBLIC_BACKEND_URL;
const accounts = JSON.parse(fs.readFileSync(new URL('scratch/local-test-accounts.json', root)));
let session = null, injectInferenceFailure = false;
const subs = [];
const auth = { getSession: () => session, ensureValidSession: async () => session };
const supabase = { SUPABASE_URL: base, SUPABASE_ANON_KEY: env.EXPO_PUBLIC_SUPABASE_ANON_KEY, mobileSupabaseAuth: auth, subscribeToAuthChanges: fn => { subs.push(fn); } };
const realFetch = globalThis.fetch;
const fetchRequest = (url, options) => injectInferenceFailure && /assessment\/(male\/)?tier2\//.test(url)
  ? Promise.resolve(new Response(JSON.stringify({ error: 'Synthetic inference outage' }), { status: 503 })) : realFetch(url, options);
const globals = { process: { env }, fetch: fetchRequest, Blob, File, FormData, Uint8Array, window: {} };
const api = compileFile('services/api.ts', { '../lib/supabase': supabase }, globals);
const assessment = compileFile('services/assessmentService.ts', { '../lib/supabase': supabase, './api': api }, globals);
const reports = compileFile('services/reportService.ts', { './api': api }, globals).reportService;
const workflow = compileFile('services/labWorkflowService.ts', { '../lib/supabase': supabase, './assessmentService': assessment }, globals);
const ocr = compileFile('services/ocrService.ts', { './api': api, 'react-native': { Platform: { OS: 'web' } } }, globals).ocrService;
const pdf = compileFile('services/pdfService.ts', { './api': api, '../lib/supabase': supabase, 'react-native': { Platform: { OS: 'web' } }, 'expo-file-system': {}, 'expo-sharing': {} }, globals);
const checks = [];
const pass = label => { checks.push(label); console.log('PASS:', label); };
async function db(path, method = 'GET', body) {
  const response = await realFetch(`${base}/rest/v1/${path}`, { method, headers: { apikey: supabase.SUPABASE_ANON_KEY, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await response.text(); return { status: response.status, data: text ? JSON.parse(text) : null };
}
const fixture = fs.readFileSync(new URL('scratch/phase2-lab-fixture.pdf', root));
const reportIds = [];
fs.mkdirSync(new URL('scratch/phase2-acceptance/', root), { recursive: true });
for (const [gender, module] of [['female', 'female_pcos'], ['male', 'male_hypogonadism']]) {
  const account = accounts[gender]; assert.match(account.email, /@example\.invalid$/);
  const login = await realFetch(`${base}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: supabase.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: account.email, password: account.password }) });
  assert.equal(login.status, 200); session = await login.json(); assert.equal(session.user.user_metadata.synthetic_local_fixture, true); subs.forEach(fn => fn(session));
  const t1 = gender === 'female'
    ? await assessment.submitFemaleTier1AssessmentWithStatus({ date_of_birth: '1995-01-01', age: 31, weight_kg: 70, height_cm: 165, bmi: 25.7, cycle_length_raw: 32, cycle_regularity: 'irregular', hirsutism: 1, pimples_acne: 1, hair_loss: 0, weight_gain: 1, skin_darkening: 0, fast_food: 0, regular_exercise: 1, marriage_years: 0, is_pregnant: false })
    : await assessment.submitMaleTier1AssessmentWithStatus({ age: 31, weight_kg: 85, height_cm: 178, bmi: 26.8, waist_cm: 90, sleep_hours: 7, decreased_libido_flag: 0, low_energy_flag: 1, diabetes: 0, high_blood_pressure: 0, fast_food: 0, exercise_frequency: '1-2_days', adam_answers: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`q${i + 1}`, i === 1])) });
  assert.equal(t1.error, null, `${gender} Tier 1: ${t1.error}`); assert.ok(t1.data.probability >= 0 && t1.data.probability <= 1); pass(`${gender}: actual model Tier 1 submission`);
  const extracted = await ocr.uploadDocument(session.access_token, new Blob([fixture], { type: 'application/pdf' }), 'phase2-lab-fixture.pdf', 'application/pdf', fixture.length);
  assert.equal(extracted.error, null); assert.ok(extracted.data.results.length > 0); pass(`${gender}: actual Django OCR extraction through mobile upload service`);
  const rows = extracted.data.results.map(row => ({ testName: row.test_name, value: row.result_value, unit: row.unit, referenceRange: row.reference_range, userVerified: false }));
  const draft = await reports.createUnverifiedReport(session.user.id, session.access_token, { title: `Phase 2 ${gender} OCR synthetic`, tests: rows });
  assert.equal(draft.error, null); const id = draft.data.id; reportIds.push(id);
  const before = await reports.getReportDetail(id, session.user.id, session.access_token);
  assert.equal(before.data.rawStatus, 'needs_verification'); assert.ok(before.data.results.every(row => row.userVerified === false));
  rows[0].value = '7.1';
  const verified = await reports.confirmReportVerification(id, session.user.id, session.access_token, rows);
  assert.equal(verified.error, null); const after = await reports.getReportDetail(id, session.user.id, session.access_token);
  assert.equal(after.data.rawStatus, 'verified'); assert.ok(after.data.results.every(row => row.userVerified)); assert.equal(after.data.results.find(row => row.testName === rows[0].testName).value, '7.1');
  pass(`${gender}: OCR quarantine, edited confirmation, atomic RPC and readback`);
  const manualRows = gender === 'female' ? [{ testName: 'FSH', value: '6.2', unit: 'mIU/mL', userVerified: true }, { testName: 'LH', value: '8.1', unit: 'IU/L', userVerified: true }, { testName: 'AMH', value: '4.3', unit: 'ng/mL', userVerified: true }]
    : [{ testName: 'Total Testosterone', value: '350', unit: 'ng/dL', userVerified: true }, { testName: 'Hemoglobin', value: '14.2', unit: 'g/dL', userVerified: true }, { testName: 'Glucose', value: '96', unit: 'mg/dL', userVerified: true }];
  const checkpoint = {}; let saves = 0;
  const options = { rows: manualRows, module, checkpoint,
    persist: async values => { saves++; const saved = await reports.saveVerifiedReport(session.user.id, session.access_token, { title: `Phase 2 ${gender} manual synthetic`, tests: values }); assert.equal(saved.error, null); reportIds.push(saved.data.id); return saved.data.id; },
    refresh: async () => { const active = await assessment.fetchActiveScreeningAssessment(session.user.id, module); assert.ok(active); assert.equal(active.assessment_level, 'tier_1_2'); },
  };
  injectInferenceFailure = true; const failure = await workflow.submitVerifiedLabWorkflow(options);
  assert.equal(failure.saved, true); assert.equal(failure.assessed, false); assert.match(failure.message, /Labs saved/);
  assert.equal((await reports.getReportDetail(checkpoint.reportId, session.user.id, session.access_token)).data.rawStatus, 'verified');
  injectInferenceFailure = false; const success = await workflow.submitVerifiedLabWorkflow(options); assert.equal(success.assessed, true, success.message); assert.equal(saves, 1);
  const active = await assessment.fetchActiveScreeningAssessment(session.user.id, module); assert.ok(active.probability >= 0 && active.probability <= 1);
  const persisted = await db(`screening_assessments?id=eq.${active.id ?? active.assessment_id}`); assert.equal(persisted.data[0].user_id, session.user.id); assert.equal(persisted.data[0].module, module);
  pass(`${gender}: manual labs persist before inference; outage preserves labs; retry promotes Tier 2 without duplicate reports`);
  const document = await pdf.downloadSummaryPdf(); assert.equal(document.error, null, document.error); assert.ok(document.data.bytes.length > 1000);
  fs.writeFileSync(new URL(`scratch/phase2-acceptance/${gender}-summary.pdf`, root), document.data.bytes); pass(`${gender}: authenticated binary PDF generated from real local records`);
  if (gender === 'male') {
    const foreign = await reports.getReportDetail(reportIds[0], session.user.id, session.access_token); assert.equal(foreign.data, null); pass('cross-account report details denied');
  }
  const deleted = await reports.deleteReport(id, session.user.id, session.access_token); assert.equal(deleted.error, null);
  assert.equal((await db(`report_results?report_id=eq.${id}`)).data.length, 0); pass(`${gender}: report deletion cascades to observations`);
}
fs.writeFileSync(new URL('scratch/phase2-acceptance/results.json', root), JSON.stringify({ checks, count: checks.length, localOnly: true }, null, 2));
console.log(`Verified ${checks.length} mobile-service checks against real local HTTP/model/PostgreSQL services.`);

