import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');
function harness() {
  let session = { user: { id: 'alice' }, access_token: 'jwt-alice' }, listener;
  let respond = async () => ({ data: fixture(), error: null, status: 200 });
  const calls = [];
  const imports = {
    './api': { getDjangoBaseUrl: () => 'http://local/api', getDjangoHeaders: t => ({ Authorization: `Bearer ${t}` }), safeRequest: async (...args) => { calls.push(args); return respond(...args); } },
    '../lib/supabase': { mobileSupabaseAuth: { getSession: () => session }, subscribeToAuthChanges: fn => { listener = fn; } },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('./adherenceService.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports, require: n => imports[n], Map, Date, Number });
  return { ...exports, calls, respond: fn => { respond = fn; }, switch: s => { session = s; listener(s); } };
}
function fixture(pathway = 'female_pcos', user_id = 'alice') {
  return { user_id, pathway, scheduled_date: '2026-10-15', plan_version: 'v1', items: [{ id: 'item', title: 'Meal', kind: 'meal', user_id, pathway, plan_version: 'v1', details: {} }], records: [], previous_plan_records: [], progress: { total: 1, pending: 1, completed: 0, partially_completed: 0, skipped: 0, completion_percent: 0 }, disclaimer: 'Clinical disclaimer' };
}
for (const pathway of ['female_pcos','male_hypogonadism']) {
  test(`${pathway} authenticated deduplicated reads, no AI regeneration`, async () => {
    const h = harness(); h.respond(async () => ({ data: fixture(pathway), error: null, status: 200 }));
    const responses = await Promise.all([h.adherenceService.daily('alice',pathway,'2026-10-15'),h.adherenceService.daily('alice',pathway,'2026-10-15')]);
    assert.equal(h.calls.length,1); assert.equal(responses[0].data.pathway,pathway);
    assert.equal(h.calls[0][1].headers.Authorization,'Bearer jwt-alice');
    await h.adherenceService.daily('alice',pathway,'2026-10-15'); assert.equal(h.calls.length,1);
    await h.adherenceService.daily('alice',pathway,'2026-10-15',true); assert.equal(h.calls.length,2);
    assert.ok(h.calls.every(([url]) => url.includes('recommendation-adherence') && !url.includes('ai-plan')));
  });
}
test('account changes reject in-flight results and clear caches', async () => {
  const h = harness(); let release;
  h.respond(() => new Promise(resolve => { release=resolve; }));
  const pending = h.adherenceService.daily('alice','female_pcos','2026-10-15');
  h.switch({ user: { id: 'bob' }, access_token: 'jwt-bob' });
  release({ data: fixture(), error:null,status:200 });
  assert.equal((await pending).status,409);
  assert.equal((await h.adherenceService.daily('alice','female_pcos','2026-10-15')).status,401);
  h.respond(async () => ({ data:fixture(),error:null,status:200 }));
  assert.equal((await h.adherenceService.daily('bob','female_pcos','2026-10-15')).status,422);
  h.switch(null); assert.equal((await h.adherenceService.daily('bob','female_pcos','2026-10-15')).status,401);
});
test('network failure is retryable and empty daily plan is valid', async () => {
  const h = harness(); h.respond(async () => ({ data:null,error:'Network unavailable',status:0 }));
  assert.equal((await h.adherenceService.daily('alice','female_pcos','2026-10-15')).error,'Network unavailable');
  const empty=fixture(); empty.items=[]; empty.progress.total=0; empty.progress.pending=0;
  h.respond(async () => ({ data:empty,error:null,status:200 }));
  assert.equal((await h.adherenceService.daily('alice','female_pcos','2026-10-15')).data.items.length,0);
});
test('malformed records and another pathway historical entries are rejected', async () => {
  const h=harness(); const data=fixture();
  data.previous_plan_records=[{user_id:'alice',scheduled_date:'2026-10-15',status:'completed',revision:1,item:{user_id:'alice',pathway:'male_hypogonadism'}}];
  h.respond(async()=>({data,error:null,status:200}));
  assert.equal((await h.adherenceService.daily('alice','female_pcos','2026-10-15')).status,422);
  data.previous_plan_records=[null];
  assert.equal((await h.adherenceService.daily('alice','female_pcos','2026-10-15')).status,422);
});
test('save and delete preserve mutation/revision, use actual values, invalidate progress', async () => {
  const h = harness(); await h.adherenceService.daily('alice','female_pcos','2026-10-15');
  const input={ item_id:'server-id',scheduled_date:'2026-10-15',mutation_id:'same-retry-token',expected_revision:2,status:'partially_completed',actual:{duration_minutes:7} };
  h.respond(async () => ({ data:{record:null},error:null,status:200 }));
  await h.adherenceService.save('alice',input);
  assert.equal(h.calls[1][1].method,'POST'); assert.equal(JSON.parse(h.calls[1][1].body).actual.duration_minutes,7);
  await h.adherenceService.save('alice',input,true); assert.equal(h.calls[2][1].method,'DELETE');
  assert.equal(JSON.parse(h.calls[2][1].body).expected_revision,2);
  h.respond(async () => ({data:fixture(),error:null,status:200}));
  await h.adherenceService.daily('alice','female_pcos','2026-10-15'); assert.equal(h.calls.length,4);
});
