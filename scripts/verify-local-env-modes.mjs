// Prove development dotenv files do not override normal production build modes.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const web = createRequire(path.join(root,'apps/web/package.json'));
const vite = await import(pathToFileURL(web.resolve('vite')).href);
const dev = vite.loadEnv('development', path.join(root,'apps/web'));
const prod = vite.loadEnv('production', path.join(root,'apps/web'));
assert.equal(dev.VITE_SUPABASE_URL, 'http://127.0.0.1:54321');
assert.notEqual(prod.VITE_SUPABASE_URL, dev.VITE_SUPABASE_URL);
console.log('PASS: Vite development resolves local Supabase; production retains separate existing settings');
const mobile = createRequire(path.join(root,'apps/mobile/package.json'));
const expoCli = createRequire(createRequire(mobile.resolve('expo/bin/cli')).resolve('@expo/cli'));
const expoEnv = expoCli('@expo/env');
assert.ok(expoEnv.getFiles('development').includes('.env.development.local'));
assert.ok(!expoEnv.getFiles('production').includes('.env.development.local'));
console.log('PASS: Expo production env resolution excludes the development-only local configuration');
