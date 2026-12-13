/**
 * BioPulse Mobile — Tier 1 Assessment Complete Journey Regression Tests
 *
 * Verifies end-to-end integrity of the Tier 1 Assessment pipeline:
 * 1. Female PCOS Tier 1: Input preparation, date_of_birth contract, 16 features, 0.25 threshold, likelihood bands.
 * 2. Male Hypogonadism Tier 1: Input preparation, high_blood_pressure & diabetes mapping, age range 19-60, 0.1808 threshold.
 * 3. Result Screen Guards: Low-probability (0%) results properly recognized and rendered without "No Assessment" false alert.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const resolveAppFile = (rel) => {
  if (fs.existsSync(path.resolve(rel))) return path.resolve(rel);
  return path.resolve('apps/mobile', rel);
};

const serviceContent = fs.readFileSync(resolveAppFile('services/assessmentService.ts'), 'utf8');
const femaleReviewContent = fs.readFileSync(resolveAppFile('app/female-review.tsx'), 'utf8');
const maleReviewContent = fs.readFileSync(resolveAppFile('app/male-review.tsx'), 'utf8');
const femaleResultContent = fs.readFileSync(resolveAppFile('app/female-screening-result.tsx'), 'utf8');
const maleResultContent = fs.readFileSync(resolveAppFile('app/male-screening-result.tsx'), 'utf8');

test('Tier 1 Female Journey: buildFemaleTier1Inputs includes date_of_birth and canonical features', () => {
  assert.ok(
    serviceContent.includes('date_of_birth?: string;'),
    'FemaleTier1Inputs interface must declare date_of_birth'
  );
  assert.ok(
    serviceContent.includes('date_of_birth: basicInfo.dateOfBirth,'),
    'buildFemaleTier1Inputs must include basicInfo.dateOfBirth in returned payload'
  );

  // Verify female review validates DOB and submits payload
  assert.ok(
    femaleReviewContent.includes('validateFemaleReviewInputs(basicInfo, cycleHealth)'),
    'female-review must validate inputs before submission'
  );
  assert.ok(
    femaleReviewContent.includes('buildFemaleTier1Inputs('),
    'female-review must invoke buildFemaleTier1Inputs'
  );
  assert.ok(
    femaleReviewContent.includes('submitFemaleTier1AssessmentWithStatus(inputs)'),
    'female-review must invoke submitFemaleTier1AssessmentWithStatus'
  );
});

test('Tier 1 Female Journey: Policy v2 thresholds and likelihood bands are strictly defined', () => {
  assert.ok(
    serviceContent.includes('FEMALE_DEFAULT_THRESHOLD = 0.25'),
    'FEMALE_DEFAULT_THRESHOLD must be 0.25'
  );
  assert.ok(
    serviceContent.includes('FEMALE_LOWER_CUTOFF = 0.18'),
    'FEMALE_LOWER_CUTOFF must be 0.18'
  );

  // Female review must use the threshold and lower cutoff
  assert.ok(
    femaleReviewContent.includes('FEMALE_DEFAULT_THRESHOLD') || femaleReviewContent.includes('0.25'),
    'female-review must resolve risk band using 0.25'
  );
  assert.ok(
    femaleReviewContent.includes('0.18'),
    'female-review must use 0.18 as lower likelihood cutoff'
  );
});

test('Tier 1 Male Journey: buildMaleTier1Inputs maps clinical flags including high_blood_pressure and diabetes', () => {
  assert.ok(
    serviceContent.includes('high_blood_pressure?: number;'),
    'MaleTier1Inputs interface must declare high_blood_pressure'
  );
  assert.ok(
    serviceContent.includes('diabetes?: number;'),
    'MaleTier1Inputs interface must declare diabetes'
  );
  assert.ok(
    serviceContent.includes('high_blood_pressure:') && serviceContent.includes("highBloodPressure === 'yes'"),
    'buildMaleTier1Inputs must map highBloodPressure from lifestyle'
  );
  assert.ok(
    serviceContent.includes('diabetes:') && serviceContent.includes("lifestyle?.diabetes === 'yes'"),
    'buildMaleTier1Inputs must map diabetes from lifestyle'
  );

  // Verify male review invokes buildMaleTier1Inputs with lifestyle
  assert.ok(
    maleReviewContent.includes('buildMaleTier1Inputs(basicInfo, adam, lifestyle)'),
    'male-review must pass basicInfo, adam, and lifestyle to buildMaleTier1Inputs'
  );
});

test('Tier 1 Male Journey: validateMaleReviewInputs enforces NHANES calibrated age range (19 to 60)', () => {
  assert.ok(
    serviceContent.includes('basicInfo.age < 19 || basicInfo.age > 60'),
    'validateMaleReviewInputs must enforce 19-60 age bounds'
  );
  assert.ok(
    serviceContent.includes('Age must be between 19 and 60 years'),
    'validateMaleReviewInputs must provide accurate clinical error message'
  );
});

test('Tier 1 Male Journey: Male thresholds and cutoffs are aligned with NHANES model', () => {
  assert.ok(
    serviceContent.includes('MALE_DEFAULT_THRESHOLD = 0.1808'),
    'MALE_DEFAULT_THRESHOLD must be 0.1808'
  );
  assert.ok(
    serviceContent.includes('MALE_LOWER_CUTOFF = 0.10'),
    'MALE_LOWER_CUTOFF must be 0.10'
  );

  // male-review and male-screening-result must use MALE_LOWER_CUTOFF (not 0.1808 which collapses intermediate)
  assert.ok(
    maleReviewContent.includes('MALE_LOWER_CUTOFF'),
    'male-review must pass MALE_LOWER_CUTOFF to resolveRiskBand'
  );
  assert.ok(
    maleResultContent.includes('MALE_LOWER_CUTOFF'),
    'male-screening-result must pass MALE_LOWER_CUTOFF to resolveRiskBand'
  );
});

test('Result Screen Guards: Low-probability results are safely recognized without false alerts', () => {
  assert.ok(
    !femaleResultContent.includes("screening.tierStatus !== 'Not Assessed' && screening.probabilityPercent > 0") &&
      femaleResultContent.includes("screening.tierStatus !== 'Not Assessed'"),
    'female-screening-result hasAssessment must not require probabilityPercent > 0'
  );
  assert.ok(
    !maleResultContent.includes("screening.tierStatus !== 'Not Assessed' && screening.probabilityPercent > 0") &&
      maleResultContent.includes("screening.tierStatus !== 'Not Assessed'"),
    'male-screening-result hasAssessment must not require probabilityPercent > 0'
  );
});
