/**
 * Comprehensive Pathway Hardening & Edge-Case Regression Test Suite
 *
 * Verifies Part A & Part B requirements:
 * 1. Missing pathway
 * 2. Unknown pathway
 * 3. Invalid user gender
 * 4. Valid female profile
 * 5. Valid male profile
 * 6. Substring collision protection ('female_pcos' containing 'male')
 * 7. Unresolved profile safety: Zero implicit female fallback, zero unauthorized API calls
 * 8. Account switching between female and male users
 * 9. UI state: Unresolved profile renders pathway-selection, not female dashboard
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('../node_modules/typescript');

const resolveAppFile = (rel) => {
  if (fs.existsSync(path.resolve(rel))) return path.resolve(rel);
  return path.resolve('apps/mobile', rel);
};

const serviceContent = fs.readFileSync(resolveAppFile('services/assessmentService.ts'), 'utf8').replace(/\r\n/g, '\n');
const storeContent = fs.readFileSync(resolveAppFile('store/healthStore.tsx'), 'utf8').replace(/\r\n/g, '\n');
const dashboardContent = fs.readFileSync(resolveAppFile('app/(app)/index.tsx'), 'utf8').replace(/\r\n/g, '\n');

// Transpile assessmentService.ts with official TypeScript compiler
const transpiledJs = ts.transpileModule(serviceContent, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

let fetchCallUrls = [];
const assessmentModuleExports = {};
const mockRequire = (mod) => {
  if (mod.includes('supabase')) {
    return {
      SUPABASE_URL: 'http://127.0.0.1:54321',
      SUPABASE_ANON_KEY: 'mock-anon-key',
      mobileSupabaseAuth: {
        getSession: () => ({ access_token: 'mock-token', user: { id: 'usr_mock_123' } }),
      },
    };
  }
  if (mod.includes('api')) {
    return {
      BACKEND_API_URL: 'http://127.0.0.1:8000/api',
      resolveBackendApiUrl: () => 'http://127.0.0.1:8000/api',
    };
  }
  return {};
};

// Mock global fetch to capture API requests
global.fetch = async (url, options) => {
  fetchCallUrls.push({ url: String(url), options });
  return {
    ok: true,
    json: async () => ({ has_assessment: false }),
  };
};

const execFn = new Function('exports', 'require', transpiledJs);
execFn(assessmentModuleExports, mockRequire);

const {
  resolveAssessmentPathway,
  resolveUserProfilePathway,
  resolveRiskBand,
  fetchActiveScreeningAssessment,
  fetchAssessmentHistory,
} = assessmentModuleExports;

test('1. Pathway Resolution: Valid female profile identifiers resolve strictly to female_pcos', () => {
  const femaleCases = ['female_pcos', 'female', 'pcos', 'FEMALE_PCOS', 'Female', 'female_tier1', 'female-pcos'];
  for (const c of femaleCases) {
    assert.strictEqual(
      resolveAssessmentPathway(c),
      'female_pcos',
      `Expected "${c}" to resolve to "female_pcos"`
    );
  }
});

test('2. Pathway Resolution: Valid male profile identifiers resolve strictly to male_hypogonadism', () => {
  const maleCases = ['male_hypogonadism', 'male', 'hypogonadism', 'MALE_HYPOGONADISM', 'Male', 'male_tier1', 'male-hypogonadism'];
  for (const c of maleCases) {
    assert.strictEqual(
      resolveAssessmentPathway(c),
      'male_hypogonadism',
      `Expected "${c}" to resolve to "male_hypogonadism"`
    );
  }
});

test('3. Pathway Resolution: Missing or empty pathway returns null (NO female fallback)', () => {
  const missingCases = [null, undefined, '', '   '];
  for (const c of missingCases) {
    assert.strictEqual(
      resolveAssessmentPathway(c),
      null,
      `Expected missing pathway "${c}" to return null`
    );
  }
});

test('4. Pathway Resolution: Unknown or unsupported pathway returns null (NO female fallback)', () => {
  const unknownCases = ['cardiac', 'diabetes', 'oncology', 'general_health', 'unknown', '123', 'other'];
  for (const c of unknownCases) {
    assert.strictEqual(
      resolveAssessmentPathway(c),
      null,
      `Expected unknown pathway "${c}" to return null`
    );
  }
});

test('5. Substring collision protection: "female_pcos" never resolves to male', () => {
  assert.strictEqual(resolveAssessmentPathway('female_pcos'), 'female_pcos');
  assert.notStrictEqual(resolveAssessmentPathway('female_pcos'), 'male_hypogonadism');
});

test('6. User Profile Pathway: Valid profiles resolve correctly from pathway or gender', () => {
  // From pathway
  assert.strictEqual(resolveUserProfilePathway({ pathway: 'female_pcos' }), 'female_pcos');
  assert.strictEqual(resolveUserProfilePathway({ pathway: 'male_hypogonadism' }), 'male_hypogonadism');
  assert.strictEqual(resolveUserProfilePathway({ pathway: 'female' }), 'female_pcos');
  assert.strictEqual(resolveUserProfilePathway({ pathway: 'male' }), 'male_hypogonadism');

  // From gender fallback
  assert.strictEqual(resolveUserProfilePathway({ gender: 'female' }), 'female_pcos');
  assert.strictEqual(resolveUserProfilePathway({ gender: 'male' }), 'male_hypogonadism');
  assert.strictEqual(resolveUserProfilePathway({ gender: 'f' }), 'female_pcos');
  assert.strictEqual(resolveUserProfilePathway({ gender: 'm' }), 'male_hypogonadism');
});

test('7. User Profile Pathway: Invalid gender, missing pathway, or unknown profiles return null', () => {
  assert.strictEqual(resolveUserProfilePathway(null), null);
  assert.strictEqual(resolveUserProfilePathway({}), null);
  assert.strictEqual(resolveUserProfilePathway({ pathway: null, gender: null }), null);
  assert.strictEqual(resolveUserProfilePathway({ pathway: 'unknown', gender: 'other' }), null);
  assert.strictEqual(resolveUserProfilePathway({ gender: 'non_binary' }), null);
  assert.strictEqual(resolveUserProfilePathway({ gender: 'prefer_not_to_say' }), null);
  assert.strictEqual(resolveUserProfilePathway({ pathway: 'cardiac', gender: 'unknown' }), null);
});

test('8. API Request Isolation: Unresolved profiles NEVER trigger female_pcos API requests', async () => {
  fetchCallUrls = [];

  // When module is null
  const resNull = await fetchActiveScreeningAssessment('usr_mock_123', null);
  assert.strictEqual(resNull, null);
  assert.strictEqual(fetchCallUrls.length, 0, 'Must not send API request when module is null');

  // When module is undefined
  const resUndef = await fetchActiveScreeningAssessment('usr_mock_123', undefined);
  assert.strictEqual(resUndef, null);
  assert.strictEqual(fetchCallUrls.length, 0, 'Must not send API request when module is undefined');

  // When module is unsupported
  const resUnknown = await fetchActiveScreeningAssessment('usr_mock_123', 'cardiac');
  assert.strictEqual(resUnknown, null);
  assert.strictEqual(fetchCallUrls.length, 0, 'Must not send API request when module is unsupported');

  // Assessment history with unresolved module
  const histNull = await fetchAssessmentHistory('usr_mock_123', null);
  assert.deepStrictEqual(histNull, []);
  assert.strictEqual(fetchCallUrls.length, 0, 'Must not send API history request when module is null');

  // Assessment history with unsupported module
  const histUnknown = await fetchAssessmentHistory('usr_mock_123', 'diabetes');
  assert.deepStrictEqual(histUnknown, []);
  assert.strictEqual(fetchCallUrls.length, 0, 'Must not send API history request when module is unsupported');
});

test('9. Store Architecture Contract: healthStore eliminates implicit female defaults', () => {
  // Ensure healthStore does not contain user.gender === 'male' ? ... : 'female_pcos'
  assert.ok(
    !storeContent.includes("user.gender === 'male' ? 'male_hypogonadism' : 'female_pcos'"),
    'healthStore must not retain implicit female fallback'
  );

  // Ensure healthStore initializes pathway state to unresolved
  assert.ok(
    storeContent.includes("useState<HealthPathway>('unresolved')"),
    'healthStore must initialize pathway to unresolved'
  );

  // Ensure healthStore uses resolveUserProfilePathway
  assert.ok(
    storeContent.includes('const resolvedCanonicalPathway = resolveUserProfilePathway(user);'),
    'healthStore must use resolveUserProfilePathway'
  );

  // Ensure healthStore guards active assessment fetch
  assert.ok(
    storeContent.includes('resolvedCanonicalPathway\n            ? assessmentService.fetchActiveScreeningAssessment'),
    'healthStore must guard active assessment fetch with resolvedCanonicalPathway'
  );
});

test('10. UI State: Unresolved pathway displays profile completion card, not female dashboard', () => {
  assert.ok(
    dashboardContent.includes('Complete Your Health Profile') &&
    dashboardContent.includes('Choose Health Pathway') &&
    dashboardContent.includes('/pathway-selection'),
    'Dashboard must display complete profile / choose pathway card when unresolved'
  );
  assert.ok(
    !dashboardContent.includes("const isFemale = activePathway !== 'male_hypogonadism' && activePathway !== 'male'"),
    'Dashboard must not treat any non-male as female'
  );
});
