import fs from 'node:fs';
import assert from 'node:assert/strict';
import { compileFile } from '../apps/mobile/services/testHarness.mjs';
const env = Object.fromEntries(fs.readFileSync('apps/mobile/.env.development.local', 'utf8').split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#')).map(l => { const i = l.indexOf('='); return [l.slice(0,i), l.slice(i+1).replace(/^['"]|['"]$/g,'')]; }));
assert.equal(env.EXPO_PUBLIC_SUPABASE_URL, 'http://127.0.0.1:54321');
const accounts = JSON.parse(fs.readFileSync('scratch/local-test-accounts.json'));
const api = compileFile('services/api.ts', { '../lib/supabase': { SUPABASE_URL: env.EXPO_PUBLIC_SUPABASE_URL, SUPABASE_ANON_KEY: env.EXPO_PUBLIC_SUPABASE_ANON_KEY } }, { process: { env }, fetch });
const { notificationService } = compileFile('services/notificationService.ts', { './api': api });
for (const gender of ['female', 'male']) {
  const account = accounts[gender]; assert.ok(account.email.endsWith('@example.invalid'));
  const response = await fetch(`${env.EXPO_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: env.EXPO_PUBLIC_SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: account.email, password: account.password }) });
  assert.equal(response.status,200); const session = await response.json();
  assert.equal(session.user.user_metadata.synthetic_local_fixture,true);
  const result = await notificationService.getNotifications(session.access_token,session.user.id,gender);
  assert.equal(result.error,null); const lab = result.data.find(n => n.notificationType === 'lab_report');
  assert.ok(lab); assert.match(lab.title,/Lab upload processed/); assert.match(lab.subtitle,/Verified results/);
  const mark = await notificationService.markAsRead(lab.id,session.access_token,session.user.id); assert.equal(mark.error,null);
  const readback = await notificationService.getNotifications(session.access_token,session.user.id,gender);
  assert.equal(readback.data.find(n => n.id === lab.id).isRead,true);
  console.log(`PASS: ${gender} verified-report notification synchronization and persisted read state`);
}
