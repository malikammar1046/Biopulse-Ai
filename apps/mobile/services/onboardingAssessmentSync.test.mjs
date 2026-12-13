import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mobileRoot = path.resolve(__dirname, '..');

function readMobile(relPath) {
  return fs.readFileSync(path.join(mobileRoot, relPath), 'utf8');
}

test('Onboarding-to-Assessment Auth Sync: AuthContext enriches login user and updates pathway/onboarding state', () => {
  const authCtx = readMobile('features/authentication/AuthContext.tsx');
  const loginScreen = readMobile('components/auth/BioPulseLoginScreen.tsx');
  const signupScreen = readMobile('components/auth/BioPulseSignupScreen.tsx');
  const loginRoute = readMobile('app/(auth)/login.tsx');

  assert.ok(authCtx.includes('return { ...res, user: loadedUser };'), 'login must return DB-enriched user');
  assert.ok(authCtx.includes('markOnboarded'), 'AuthContext must expose markOnboarded');
  assert.ok(loginScreen.includes('useAuth()') && loginScreen.includes('await login('), 'BioPulseLoginScreen must sign in via AuthContext.login');
  assert.ok(signupScreen.includes('useAuth()') && signupScreen.includes('await register('), 'BioPulseSignupScreen must sign up via AuthContext.register');
  assert.ok(signupScreen.includes('!result.user.accessToken'), 'BioPulseSignupScreen must guard unconfirmed email signup without access token');
  assert.ok(loginRoute.includes("user.isOnboarded === false"), 'login route must route incomplete onboarding to questionnaire rather than empty dashboard');
});

test('Onboarding-to-Assessment Store Sync: healthStore re-syncs when user pathway resolves', () => {
  const healthStore = readMobile('store/healthStore.tsx');
  assert.ok(
    healthStore.includes('[user?.id, user?.accessToken, isAuthenticated, user?.pathway]'),
    'healthStore effect must re-run when user.pathway resolves after pathway-selection'
  );
  assert.ok(
    healthStore.includes("pathway !== 'unresolved' ? pathway : (user?.pathway || null)"),
    'refreshAssessment must fall back to resolved user.pathway'
  );
});

test('Onboarding-to-Assessment Review & Result: full ScreeningAssessmentState, clinical guidance, and labs navigation', () => {
  const femaleReview = readMobile('app/female-review.tsx');
  const maleReview = readMobile('app/male-review.tsx');
  const femaleResult = readMobile('app/female-screening-result.tsx');
  const maleResult = readMobile('app/male-screening-result.tsx');

  for (const [label, src] of [['female-review', femaleReview], ['male-review', maleReview]]) {
    assert.ok(src.includes('assessmentId: assess.assessment_id || assess.id'), `${label} must populate assessmentId`);
    assert.ok(src.includes('probability: assess.probability'), `${label} must populate numeric probability`);
    assert.ok(src.includes('allFactors: mappedFactors'), `${label} must populate allFactors`);
    assert.ok(src.includes('clearCachedDashboardData'), `${label} must clear cached dashboard data on new screening`);
    assert.ok(src.includes("assess.risk_category === 'unavailable'"), `${label} must handle unavailable life-stage/age responses cleanly`);
    assert.ok(src.includes('validationError'), `${label} must show inline validation/error feedback for Web & Native`);
  }

  assert.ok(!femaleReview.includes('Water: 1.6 L'), 'female-review must not hardcode lifestyle water/smoking/alcohol text');
  assert.ok(!maleReview.includes('answeredCount > 0 ? answeredCount : 10'), 'male-review must display actual answeredCount');

  for (const [label, src] of [['female-screening-result', femaleResult], ['male-screening-result', maleResult]]) {
    assert.ok(src.includes('if (isUnavailable)'), `${label} must render life-stage/age clinical guidance when model score is unavailable`);
    assert.ok(src.includes('Recommended Clinical Guidance'), `${label} must display clinical recommendations when unavailable`);
  }

  assert.ok(femaleResult.includes("router.push('/female-basic-info')"), 'unassessed female CTA must start at step 1');
  assert.ok(maleResult.includes("router.push('/male-basic-info')"), 'unassessed male CTA must start at step 1');
  assert.ok(femaleResult.includes("router.push('/(app)/add-labs')"), 'female Next Best Action card must route to add-labs');
});

test('Dashboard & Navigation Sync: fresh focus reload, active filter, DOB local parse, and onboarded tab target', () => {
  const dashHook = readMobile('hooks/useDashboardData.ts');
  const dashService = readMobile('services/dashboardService.ts');
  const femaleDash = readMobile('components/dashboard/FemaleDashboardOverview.tsx');
  const maleDash = readMobile('components/dashboard/MaleDashboardOverview.tsx');
  const bottomNav = readMobile('components/navigation/BioPulseBottomNav.tsx');
  const userService = readMobile('services/userService.ts');
  const explanation = readMobile('app/(app)/screening-explanation.tsx');

  assert.ok(dashHook.includes('useFocusEffect'), 'useDashboardData must refresh on focus');
  assert.ok(dashHook.includes('probability: resolvedProb'), 'useDashboardData must sync probability into healthStore');
  assert.ok(dashService.includes('is_active=eq.true'), 'dashboardService Supabase fallback must query active assessment');
  assert.ok(femaleDash.includes('storeHasAssessment'), 'FemaleDashboardOverview must reflect immediate post-onboarding HealthStore screening');
  assert.ok(maleDash.includes('storeHasAssessment'), 'MaleDashboardOverview must reflect immediate post-onboarding HealthStore screening');
  assert.ok(bottomNav.includes("router.push('/(app)/screening')"), 'BioPulseBottomNav must route onboarded users to screening overview');
  assert.ok(userService.includes('dobMatch'), 'userService must parse YYYY-MM-DD locally without UTC timezone shift');
  assert.ok(!explanation.includes('screening.probabilityPercent > 0'), 'screening-explanation must allow valid 0% assessments');
});
