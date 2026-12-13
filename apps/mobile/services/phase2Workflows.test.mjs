import test from 'node:test';
import assert from 'node:assert/strict';
import { compileFile, settle } from './testHarness.mjs';

function pdfHarness(platform = 'web') {
  let session = { user: { id: 'alice' }, access_token: 'jwt-alice' }, listener;
  let response = async () => new Response('%PDF-1.4\nsynthetic test', { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="clinical.pdf"' } });
  const calls = [], writes = [], shares = [], removed = [], clicks = [], timers = [];
  const api = compileFile('services/pdfService.ts', {
    'react-native': { Platform: { OS: platform } },
    'expo-file-system': { cacheDirectory: 'file:///private/cache/', EncodingType: { Base64: 'base64' }, writeAsStringAsync: async (...args) => writes.push(args), deleteAsync: async uri => removed.push(uri) },
    'expo-sharing': { isAvailableAsync: async () => true, shareAsync: async (...args) => shares.push(args) },
    '../lib/supabase': { mobileSupabaseAuth: { getSession: () => session, ensureValidSession: async () => session }, subscribeToAuthChanges: fn => { listener = fn; } },
    './api': { BACKEND_API_URL: 'https://local.test/api', notifyAuthFailure: () => calls.push('expired') },
  }, { Uint8Array, Blob, File, navigator: {},
    URL: { createObjectURL: () => 'blob:private', revokeObjectURL: url => removed.push(url) },
    document: { createElement: () => ({ click() { clicks.push(this.download); }, remove() {} }), body: { appendChild() {} } },
    setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout() {},
    fetch: async (...args) => { calls.push(args); return response(...args); },
  });
  return { ...api, calls, writes, shares, removed, clicks, respond: fn => { response = fn; }, switch: value => { session = value; listener(value); } };
}
test('PDF request consumes authenticated binary response and sanitizes filenames', async () => {
  const h = pdfHarness();
  const result = await h.downloadSummaryPdf();
  assert.equal(result.data.fileName, 'clinical.pdf'); assert.equal(result.data.userId, 'alice');
  assert.equal(h.calls[0][1].headers.Authorization, 'Bearer jwt-alice');
  assert.equal(h.pdfFilename('attachment; filename="../../secret.pdf"'), 'secret.pdf');
  assert.equal(h.pdfFilename('attachment; filename="evil.html"'), 'BioPulse_Clinical_Summary.pdf');
  assert.equal(h.bytesToBase64(new Uint8Array([0, 255, 128, 64])), Buffer.from([0, 255, 128, 64]).toString('base64'));
});
test('malformed, non-PDF and oversized responses never reach save/share', async () => {
  for (const response of [
    new Response('{"error":"not a PDF"}', { headers: { 'content-type': 'application/json' } }),
    new Response('not pdf', { headers: { 'content-type': 'application/pdf' } }),
    new Response('%PDF-1.4', { headers: { 'content-type': 'application/pdf', 'content-length': String(16 * 1024 * 1024) } }),
  ]) {
    const h = pdfHarness(); h.respond(async () => response);
    assert.equal((await h.downloadSummaryPdf()).status, 422); assert.equal(h.writes.length, 0);
  }
});
test('unauthorized and late cross-account PDF responses are rejected', async () => {
  const h = pdfHarness(); h.respond(async () => new Response('', { status: 401 }));
  assert.equal((await h.downloadSummaryPdf()).status, 401); assert.ok(h.calls.includes('expired'));
  let release; h.respond(() => new Promise(resolve => { release = resolve; }));
  const pending = h.downloadSummaryPdf(); await settle();
  h.switch({ user: { id: 'bob' }, access_token: 'jwt-bob' });
  release(new Response('%PDF-1.4\nold', { headers: { 'content-type': 'application/pdf' } }));
  assert.equal((await pending).status, 409);
});
test('browser downloads the actual PDF and native shares only a private file', async () => {
  const web = pdfHarness(), native = pdfHarness('android');
  const document = (await web.downloadSummaryPdf()).data;
  assert.equal(await web.deliverSummaryPdf(document, 'download'), 'download'); assert.deepEqual(web.clicks, ['clinical.pdf']);
  assert.equal(await native.deliverSummaryPdf(document, 'share'), 'share');
  assert.match(native.writes[0][0], /^file:\/\/\/private\/cache\/.+\.pdf$/);
  assert.equal(Buffer.from(native.writes[0][1], 'base64').toString().startsWith('%PDF-'), true);
  assert.equal(native.shares[0][1].mimeType, 'application/pdf');
  native.switch(null); await Promise.resolve(); assert.equal(native.removed.length, 1);
});
test('native export is discarded if the account changes during file preparation', async () => {
  const h = pdfHarness('android'); const pdf = (await h.downloadSummaryPdf()).data;
  h.switch(null); await assert.rejects(h.deliverSummaryPdf(pdf, 'share'), /Account changed/); assert.equal(h.shares.length, 0);
});

function labHarness() {
  let owner = 'alice', failed = true;
  const events = [];
  const service = compileFile('services/labWorkflowService.ts', {
    '../lib/supabase': { mobileSupabaseAuth: { getSession: () => owner ? { user: { id: owner } } : null } },
    './assessmentService': {
      mapVerifiedLabsToTier2Inputs: rows => ({ inputs: rows.some(row => row.testName === 'FSH') ? { fsh: 6 } : {}, rejected: [] }),
      submitTier2AssessmentWithStatus: async () => { events.push('infer'); return failed ? { data: null, error: 'Inference unavailable' } : { data: { id: 'assessment', probability: 0.2 }, error: null }; },
    },
  });
  return { ...service, events, fail: value => { failed = value; }, owner: value => { owner = value; } };
}
for (const module of ['female_pcos', 'male_hypogonadism']) test(`${module}: persistence precedes inference, and retry reuses the saved report`, async () => {
  const h = labHarness(), checkpoint = {};
  const options = { rows: [{ id: 'first', testName: 'FSH', value: '6', unit: 'IU/L' }], module, checkpoint,
    persist: async () => { h.events.push('persist'); return 'report-id'; }, refresh: async () => { h.events.push('refresh'); } };
  const failed = await h.submitVerifiedLabWorkflow(options);
  assert.equal(failed.saved, true); assert.equal(failed.assessed, false); assert.match(failed.message, /Labs saved/);
  h.fail(false); options.rows[0].id = 'a-new-render-id';
  const retried = await h.submitVerifiedLabWorkflow(options);
  assert.equal(retried.assessed, true); assert.equal(checkpoint.reportId, 'report-id');
  assert.deepEqual(h.events, ['persist', 'infer', 'infer', 'refresh']);
});
test('report-save failure never triggers inference, and unsupported labs remain saved', async () => {
  const h = labHarness();
  const input = { rows: [{ testName: 'Other observation', value: 'Negative', unit: '' }], module: 'female_pcos', checkpoint: {}, persist: async () => { throw new Error('Database offline'); }, refresh: async () => {} };
  assert.equal((await h.submitVerifiedLabWorkflow(input)).saved, false); assert.equal(h.events.length, 0);
  input.persist = async () => 'saved-unsupported';
  const saved = await h.submitVerifiedLabWorkflow(input);
  assert.equal(saved.saved, true); assert.equal(saved.assessed, false); assert.match(saved.message, /No results matched/);
});
test('Tier 2 mapping preserves units, missingness and qualified results', () => {
  const { mapVerifiedLabsToTier2Inputs } = compileFile('services/assessmentService.ts', { '../lib/supabase': {}, './api': {} });
  const result = mapVerifiedLabsToTier2Inputs([
    { testName: 'FSH', value: '6000', unit: 'mIU/L' },
    { testName: 'LH', value: '8', unit: 'IU/L' },
    { testName: 'AMH', value: '< 4', unit: 'ng/mL' },
    { testName: 'TSH', value: '0.002', unit: 'mIU/mL' },
    { testName: 'Insulin', value: '12', unit: 'uIU/mL' },
  ], 'female_pcos');
  assert.equal(result.inputs.fsh, 6); assert.equal(result.inputs.lh, 8); assert.equal(result.inputs.tsh, 2);
  assert.equal(result.inputs.amh, undefined); assert.equal(result.rejected.length, 2);
});
