/**
 * BioPulse AI Mobile — PCOS Screening & Intelligence Assessment Service
 *
 * Connects directly to the authoritative Django PCOS-ML and Supabase backend services.
 * Implements Tier 1 assessment execution, active assessment querying, canonical risk band
 * resolution, SHAP factor normalization, and non-diagnostic clinical progression.
 */

import { SUPABASE_URL, SUPABASE_ANON_KEY, mobileSupabaseAuth } from '../lib/supabase';
import { BACKEND_API_URL, resolveBackendApiUrl } from './api';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export { BACKEND_API_URL, resolveBackendApiUrl };

const DEFAULT_TIMEOUT_MS = 90000;

// ---------------------------------------------------------------------------
// Canonical Types
// ---------------------------------------------------------------------------

export type RiskCategory = 'lower' | 'intermediate' | 'higher' | 'insufficient_data';
export type AssessmentLevel = 'tier_1' | 'tier_1_2' | 'tier_1_3' | 'tier_1_2_3';

export interface ShapFactor {
  feature_key: string;
  feature_name: string;
  patient_label?: string;
  human_label?: string;
  iconName?: string;
  patient_value?: string;
  impact_score: number;
  direction: 'increases_risk' | 'decreases_risk' | 'positive' | 'negative' | 'higher' | 'lower' | 'neutral';
  explanation_share_percent?: number;
  relative_influence?: number;
  description?: string;
  patient_explanation?: string;
  [key: string]: any;
}

export interface ProgressiveAssessment {
  id?: string;
  assessment_id?: string;
  patient_id?: string;
  has_assessment?: boolean;
  module?: 'female_pcos' | 'male_hypogonadism' | string;
  assessment_level: AssessmentLevel;
  tiers_included: number[];
  model_name?: string;
  model_version?: string;
  probability: number | null;
  probability_percent: number | null;
  threshold: number;
  risk_category: RiskCategory | string;
  risk_label?: string;
  summary_text?: string;
  explanations?: ShapFactor[];
  shap_explanation?: {
    factors?: ShapFactor[];
    explained_fold_count?: number;
    additivity_verified?: boolean;
    [key: string]: any;
  } | null;
  limitations?: string[];
  next_available_tier?: number | null;
  next_step?: string;
  disclaimer?: string;
  title?: string;
  unavailable_reason?: string;
  guideline_notice?: string;
  clinical_recommendations?: string[];
  eligible_for_ml?: boolean;
  created_at?: string;
  updated_at?: string;
  is_active?: boolean;
}

export interface FemaleTier1Inputs {
  date_of_birth?: string;
  age: number;
  weight_kg: number;
  height_cm: number;
  bmi: number;
  cycle_regularity: 'regular' | 'irregular' | 'not_sure' | number;
  cycle_length_raw: number;
  hirsutism?: number | boolean;
  weight_gain?: number | boolean;
  skin_darkening?: number | boolean;
  hair_loss?: number | boolean;
  pimples_acne?: number | boolean;
  fast_food?: number | boolean;
  regular_exercise?: number | boolean;
  waist_inch?: number;
  hip_inch?: number;
  marriage_years?: number;
  is_pregnant?: boolean;
}

export interface Tier2LabMapping {
  inputs: Record<string, number>;
  rejected: string[];
}

function labNumber(value: string): number | null {
  let text = String(value ?? '').trim();
  if (/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(text)) text = text.replace(/,/g, '');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function unitKey(unit: string): string {
  return unit.toLowerCase().replace(/[μµ]/g, 'u').replace(/\s+/g, '').replace(/per/g, '/');
}

function acceptsUnit(unit: string, allowed: string[]): boolean {
  const normalized = unitKey(unit);
  return normalized.length > 0 && allowed.some((candidate) => normalized === unitKey(candidate));
}

/**
 * Maps only model-supported, unit-compatible verified laboratory observations
 * to the backend Tier 2 contract. Derived LH/FSH ratio and model imputation
 * remain server-side; the mobile client never calculates a risk score.
 */
export function mapVerifiedLabsToTier2Inputs(
  labs: Array<{ testName: string; value: string; unit?: string }>,
  module: CanonicalAssessmentPathway
): Tier2LabMapping {
  const inputs: Record<string, number> = {};
  const rejected: string[] = [];
  const used = new Set<string>();

  const assign = (key: string, label: string, value: string, unit: string | undefined, units: string[], multiplier = 1) => {
    if (used.has(key)) return;
    const numeric = labNumber(value);
    if (numeric === null || !acceptsUnit(unit || '', units)) {
      rejected.push(`${label} (unsupported or missing unit)`);
      return;
    }
    inputs[key] = Number((numeric * multiplier).toFixed(6));
    used.add(key);
  };

  for (const lab of labs) {
    const before = used.size;
    const rejectedBefore = rejected.length;
    const name = lab.testName.toLowerCase();
    const unit = lab.unit || '';

    if (module === 'female_pcos') {
      if (name.includes('fsh') || name.includes('follicle')) assign('fsh', lab.testName, lab.value, unit, ['mIU/mL', 'mIU/L', 'IU/L'], unitKey(unit) === 'miu/l' ? 0.001 : 1);
      else if (name.includes('lh') || name.includes('lutein')) assign('lh', lab.testName, lab.value, unit, ['mIU/mL', 'mIU/L', 'IU/L'], unitKey(unit) === 'miu/l' ? 0.001 : 1);
      else if (name.includes('amh') || name.includes('mullerian') || name.includes('müllerian')) assign('amh', lab.testName, lab.value, unit, ['ng/mL']);
      else if (name.includes('prolactin') || name.includes('prl')) assign('prolactin', lab.testName, lab.value, unit, ['ng/mL']);
      else if (name.includes('tsh') || name.includes('thyroid stimulating')) assign('tsh', lab.testName, lab.value, unit, ['mIU/L', 'mIU/mL', 'uIU/mL'], unitKey(unit) === 'miu/ml' ? 1000 : 1);
      else if (name.includes('progesterone') || name.includes('prg')) assign('progesterone', lab.testName, lab.value, unit, ['ng/mL']);
      else if (name.includes('vitamin d') || name.includes('vit d') || name.includes('25-oh')) assign('vitamin_d3', lab.testName, lab.value, unit, ['ng/mL']);
      else if (name.includes('glucose') || name.includes('rbs') || name.includes('blood sugar') || name.includes('fbs')) assign('rbs', lab.testName, lab.value, unit, ['mg/dL']);
      else if (name.includes('hemoglobin') || name === 'hb' || name.includes('(hb)')) assign('hemoglobin', lab.testName, lab.value, unit, ['g/dL']);
      else if (name.includes('pulse') || name.includes('heart rate')) assign('pulse_rate_bpm', lab.testName, lab.value, unit, ['bpm', 'beats/min']);
      else if (name.includes('respiratory') || name.includes('breathing')) assign('respiratory_rate', lab.testName, lab.value, unit, ['breaths/min', 'breaths/minute']);
      else if (name.includes('systolic')) assign('bp_systolic', lab.testName, lab.value, unit, ['mmHg']);
      else if (name.includes('diastolic')) assign('bp_diastolic', lab.testName, lab.value, unit, ['mmHg']);
    } else {
      if (name.includes('total testosterone') || name.includes('testosterone total')) assign('total_testosterone', lab.testName, lab.value, unit, ['ng/dL', 'nmol/L'], unitKey(unit) === 'nmol/l' ? 28.842 : 1);
      else if (name.includes('free testosterone')) rejected.push(`${lab.testName} (not an input to the current male Tier 2 model)`);
      else if (name.includes('shbg') || name.includes('sex hormone binding')) assign('shbg_nmol_l', lab.testName, lab.value, unit, ['nmol/L']);
      else if (name.includes('estradiol') || name === 'e2') assign('estradiol_pg_ml', lab.testName, lab.value, unit, ['pg/mL', 'pmol/L'], unitKey(unit) === 'pmol/l' ? 0.2724 : 1);
      else if (name.includes('albumin')) assign('albumin_g_dl', lab.testName, lab.value, unit, ['g/dL']);
      else if (name.includes('hba1c') || name.includes('glycated hemoglobin') || name === 'a1c') assign('hba1c_pct', lab.testName, lab.value, unit, ['%', 'percent']);
      else if (name.includes('glucose') || name.includes('blood sugar') || name.includes('fbs')) assign('glucose_mg_dl', lab.testName, lab.value, unit, ['mg/dL', 'mmol/L'], unitKey(unit) === 'mmol/l' ? 18.0182 : 1);
      else if (name.includes('hemoglobin') || name === 'hb' || name.includes('(hb)')) assign('hemoglobin_g_dl', lab.testName, lab.value, unit, ['g/dL']);
      else if (name.includes('hematocrit') || name.includes('hct')) assign('hematocrit_pct', lab.testName, lab.value, unit, ['%', 'percent']);
      else if (name.includes('rbc')) assign('rbc_count', lab.testName, lab.value, unit, ['million/cumm', '10^6/uL', 'x10^12/L']);
      else if (name.includes('alt') || name.includes('sgpt')) assign('alt_u_l', lab.testName, lab.value, unit, ['U/L', 'IU/L']);
      else if (name.includes('ast') || name.includes('sgot')) assign('ast_u_l', lab.testName, lab.value, unit, ['U/L', 'IU/L']);
      else if (name.includes('bilirubin')) assign('total_bilirubin_mg_dl', lab.testName, lab.value, unit, ['mg/dL', 'umol/L'], unitKey(unit) === 'umol/l' ? 1 / 17.1 : 1);
      else if (name.includes('creatinine')) assign('creatinine_mg_dl', lab.testName, lab.value, unit, ['mg/dL', 'umol/L'], unitKey(unit) === 'umol/l' ? 1 / 88.4 : 1);
      else if (name.includes('bun') || name.includes('blood urea nitrogen')) assign('bun_mg_dl', lab.testName, lab.value, unit, ['mg/dL']);
      else if (name.includes('uric acid')) assign('uric_acid_mg_dl', lab.testName, lab.value, unit, ['mg/dL']);
      else if (name.includes('hdl')) assign('hdl_mg_dl', lab.testName, lab.value, unit, ['mg/dL']);
      else if (name.includes('lh') || name.includes('lutein')) assign('lh', lab.testName, lab.value, unit, ['mIU/mL', 'mIU/L', 'IU/L'], unitKey(unit) === 'miu/l' ? 0.001 : 1);
      else if (name.includes('fsh') || name.includes('follicle')) assign('fsh', lab.testName, lab.value, unit, ['mIU/mL', 'mIU/L', 'IU/L'], unitKey(unit) === 'miu/l' ? 0.001 : 1);
      else if (name.includes('prolactin') || name.includes('prl')) assign('prolactin', lab.testName, lab.value, unit, ['ng/mL']);
    }
    if (used.size === before && rejected.length === rejectedBefore) rejected.push(`${lab.testName} (unsupported or duplicate test)`);
  }
  return { inputs, rejected };
}

// ---------------------------------------------------------------------------
// Human Labels & Feature Metadata
// ---------------------------------------------------------------------------

export const FEATURE_CANONICAL_LABELS: Record<string, { label: string; icon: string }> = {
  hirsutism: { label: 'Excess hair growth', icon: 'cut-outline' },
  'hair growth(Y/N)': { label: 'Excess hair growth', icon: 'cut-outline' },
  cycle_regularity: { label: 'Irregular menstrual cycle', icon: 'calendar-outline' },
  'Cycle(R/I)': { label: 'Irregular menstrual cycle', icon: 'calendar-outline' },
  pimples_acne: { label: 'Pimples / Acne', icon: 'sparkles-outline' },
  'Pimples(Y/N)': { label: 'Pimples / Acne', icon: 'sparkles-outline' },
  weight_gain: { label: 'Weight gain', icon: 'scale-outline' },
  'Weight gain(Y/N)': { label: 'Weight gain', icon: 'scale-outline' },
  skin_darkening: { label: 'Skin darkening', icon: 'color-palette-outline' },
  'Skin darkening (Y/N)': { label: 'Skin darkening', icon: 'color-palette-outline' },
  hair_loss: { label: 'Hair thinning / loss', icon: 'fitness-outline' },
  'hair(Y/N)': { label: 'Hair thinning / loss', icon: 'fitness-outline' },
  bmi: { label: 'Body Mass Index (BMI)', icon: 'speedometer-outline' },
  'BMI': { label: 'Body Mass Index (BMI)', icon: 'speedometer-outline' },
  cycle_length_raw: { label: 'Cycle duration variability', icon: 'time-outline' },
  'Cycle length(days)': { label: 'Cycle duration variability', icon: 'time-outline' },
  age: { label: 'Age profile', icon: 'person-outline' },
  'Age (yrs)': { label: 'Age profile', icon: 'person-outline' },
  waist_hip_ratio: { label: 'Waist-to-hip ratio', icon: 'body-outline' },
  waist_cm: { label: 'Waist circumference', icon: 'body-outline' },
  fast_food: { label: 'Dietary intake balance', icon: 'restaurant-outline' },
  regular_exercise: { label: 'Physical activity level', icon: 'walk-outline' },
  exercise_frequency: { label: 'Physical activity routine', icon: 'walk-outline' },
  sleep_hours: { label: 'Sleep duration & quality', icon: 'moon-outline' },
  low_energy_flag: { label: 'Daytime fatigue / energy level', icon: 'battery-dead-outline' },
  decreased_libido_flag: { label: 'Sexual interest / libido pattern', icon: 'heart-outline' },
  libido: { label: 'Sexual interest / libido pattern', icon: 'heart-outline' },
  energy: { label: 'Energy & endurance levels', icon: 'battery-charging-outline' },
  erection_strength: { label: 'Erectile firmness & stamina', icon: 'pulse-outline' },
  strength: { label: 'Muscle strength & physical vitality', icon: 'barbell-outline' },
  sports_ability: { label: 'Physical stamina & sports ability', icon: 'fitness-outline' },
  work_performance: { label: 'Work engagement & productivity', icon: 'briefcase-outline' },
  post_dinner_sleep: { label: 'Post-dinner sleepiness pattern', icon: 'bed-outline' },
  sadness_grumpiness: { label: 'Mood variability & emotional state', icon: 'happy-outline' },
  adam_answers: { label: 'ADAM Symptom Profile', icon: 'clipboard-outline' },
};

export function getFeatureLabel(key: string, fallback?: string): string {
  if (FEATURE_CANONICAL_LABELS[key]) {
    return FEATURE_CANONICAL_LABELS[key].label;
  }
  const clean = key.replace(/__.*$/, '').replace(/[\(\)\/\_]/g, ' ').trim();
  return fallback || clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function getFeatureIconName(key: string): any {
  if (FEATURE_CANONICAL_LABELS[key]) {
    return FEATURE_CANONICAL_LABELS[key].icon;
  }
  return 'analytics-outline';
}

/**
 * Format a raw model SHAP factor or explanation object into patient-facing language
 */
export function formatShapFactorForPatient(factor: any, index: number = 0): ShapFactor {
  const key = factor.feature_key || factor.key || factor.id || `factor_${index}`;
  const rawDirection = String(factor.direction || '').toLowerCase();
  const impact = Number(factor.impact_score ?? factor.impact ?? 0);

  let direction: 'increases_risk' | 'decreases_risk' | 'neutral' = 'neutral';
  if (
    rawDirection.includes('increase') ||
    rawDirection.includes('positive') ||
    rawDirection.includes('higher') ||
    impact > 0.001
  ) {
    direction = 'increases_risk';
  } else if (
    rawDirection.includes('decrease') ||
    rawDirection.includes('negative') ||
    rawDirection.includes('lower') ||
    impact < -0.001
  ) {
    direction = 'decreases_risk';
  }

  const patientTitle =
    factor.feature_name ||
    factor.human_label ||
    factor.title ||
    factor.name ||
    getFeatureLabel(key);

  // Friendly patient explanations tailored to clinical feature context
  const getContextualExplanation = (featKey: string, dir: string) => {
    const k = featKey.toLowerCase();
    if (k.includes('cycle') || k.includes('period')) {
      return dir === 'increases_risk'
        ? 'Variability or irregularities in menstrual cycle length are clinically associated with ovulatory patterns.'
        : 'Consistent cycle duration represents a stable hormonal ovulatory baseline.';
    }
    if (k.includes('hair') || k.includes('hirsutism')) {
      return dir === 'increases_risk'
        ? 'Reported excess or coarse hair growth correlates with active androgen influence.'
        : 'Minimal or normal hair growth indicates balanced peripheral androgen activity.';
    }
    if (k.includes('bmi') || k.includes('weight')) {
      return dir === 'increases_risk'
        ? 'Body mass and metabolic metrics correlate with endocrine and insulin sensitivity patterns.'
        : 'Body composition metrics align favorably within normal screening ranges.';
    }
    if (k.includes('skin') || k.includes('acanthosis')) {
      return dir === 'increases_risk'
        ? 'Skin pigmentation patterns are an observable clinical marker for insulin resistance.'
        : 'Absence of skin darkening markers is a favorable metabolic indicator.';
    }
    if (k.includes('pimple') || k.includes('acne')) {
      return dir === 'increases_risk'
        ? 'Persistent acne patterns reflect sebum gland sensitivity to circulating androgens.'
        : 'Skin profile reflects balanced androgenic receptor activation.';
    }
    if (k.includes('libido')) {
      return dir === 'increases_risk'
        ? 'Marked reduction in libido serves as a primary clinical indicator of lower bioavailable testosterone.'
        : 'Reported libido levels align with healthy hypothalamic-pituitary-gonadal activity.';
    }
    if (k.includes('energy') || k.includes('fatigue')) {
      return dir === 'increases_risk'
        ? 'Daytime fatigue and reduced vitality were evaluated as contributing factors to your score.'
        : 'Consistent daily vitality correlates with sustained endocrine equilibrium.';
    }
    if (k.includes('erect') || k.includes('strength')) {
      return dir === 'increases_risk'
        ? 'Changes in physical vigor or stamina contribute toward screening likelihood.'
        : 'Physical vitality and endurance markers remain favorable.';
    }
    if (k.includes('sleep')) {
      return dir === 'decreases_risk'
        ? 'Adequate and restorative nocturnal sleep supports natural diurnal hormone rhythm.'
        : 'Sleep disruption patterns can modulate nocturnal hormone synthesis.';
    }
    if (k.includes('exercise')) {
      return dir === 'decreases_risk'
        ? 'Regular physical exercise promotes insulin sensitivity and hormonal balance.'
        : 'Activity level is evaluated as part of overall metabolic lifestyle risk.';
    }
    if (k.includes('adam')) {
      return dir === 'increases_risk'
        ? 'Affirmative responses on the clinical ADAM questionnaire contributed to the screening result.'
        : 'Responses on the clinical ADAM questionnaire indicate low symptom burden.';
    }

    return dir === 'increases_risk'
      ? 'Contributed toward a higher likelihood based on screening patterns.'
      : dir === 'decreases_risk'
      ? 'Favorable indicator associated with reduced likelihood.'
      : 'Evaluated as part of your overall clinical screening profile.';
  };

  const patientExplanation =
    factor.patient_explanation ||
    factor.description ||
    factor.explanation ||
    getContextualExplanation(key, direction);

  return {
    feature_key: key,
    feature_name: patientTitle,
    patient_label: factor.patient_label || factor.patient_value || (factor.value !== undefined ? String(factor.value) : undefined),
    patient_value: factor.patient_value || factor.value,
    impact_score: impact,
    direction,
    explanation_share_percent: factor.explanation_share_percent,
    relative_influence: factor.relative_influence,
    description: patientExplanation,
    patient_explanation: patientExplanation,
    human_label: patientTitle,
    iconName: factor.iconName || getFeatureIconName(key),
  };
}

/**
 * Format an assessment ISO date string into a patient-friendly presentation string
 */
export function formatAssessmentDate(dateStr?: string): string {
  if (!dateStr) return 'Recent Assessment';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return dateStr;
  }
}

// ---------------------------------------------------------------------------
// Canonical Risk Band Resolution
// ---------------------------------------------------------------------------

export interface RiskBandDisplay {
  category: RiskCategory;
  label: string;
  color: string;
  badgeBg: string;
  badgeBorder: string;
  badgeTextColor: string;
  summaryText: string;
  progressPercent: number;
}

function normUnavailableCategory(category?: string): boolean {
  const normalized = String(category || '').toLowerCase().trim();
  return normalized === 'unavailable' || normalized === 'insufficient_data' || normalized === 'assessment unavailable';
}

export const FEMALE_DEFAULT_THRESHOLD = 0.25;
export const FEMALE_LOWER_CUTOFF = 0.18;
export const MALE_DEFAULT_THRESHOLD = 0.1808;
export const MALE_TIER1_DEFAULT_THRESHOLD = 0.1808;
export const MALE_TIER2_DEFAULT_THRESHOLD = 0.3379;
export const MALE_LOWER_CUTOFF = 0.10;

export type CanonicalAssessmentPathway = 'female_pcos' | 'male_hypogonadism';

/**
 * Resolves any pathway, module, or user string into an authoritative, canonical pathway identifier.
 * Prevents ambiguous substring detection (e.g. 'female_pcos' containing 'male').
 * Returns null if the pathway is unknown or unsupported.
 */
export function resolveAssessmentPathway(
  moduleOrPathway?: string | null
): CanonicalAssessmentPathway | null {
  if (!moduleOrPathway) return null;
  const raw = String(moduleOrPathway).trim().toLowerCase();

  // Explicit female pathway identification
  if (
    raw === 'female_pcos' ||
    raw === 'female' ||
    raw === 'pcos' ||
    raw.startsWith('female_') ||
    raw.startsWith('female-')
  ) {
    return 'female_pcos';
  }

  // Explicit male pathway identification
  if (
    raw === 'male_hypogonadism' ||
    raw === 'male' ||
    raw === 'hypogonadism' ||
    raw.startsWith('male_') ||
    raw.startsWith('male-')
  ) {
    return 'male_hypogonadism';
  }

  return null;
}


/**
 * Resolves user profile context (pathway and gender) to a canonical assessment module.
 * Returns null if the user's profile does not have an established pathway.
 * Strict rule: Never silently defaults to female.
 */
export function resolveUserProfilePathway(user?: {
  pathway?: string | null;
  gender?: string | null;
} | null): CanonicalAssessmentPathway | null {
  if (!user) return null;
  const fromPathway = resolveAssessmentPathway(user.pathway);
  if (fromPathway) return fromPathway;

  if (user.gender) {
    const rawGender = String(user.gender).trim().toLowerCase();
    if (rawGender === 'female' || rawGender === 'f') return 'female_pcos';
    if (rawGender === 'male' || rawGender === 'm') return 'male_hypogonadism';
  }

  return null;
}
export function resolveRiskBand(
  probability: number | null,
  category?: string,
  threshold?: number,
  lowCutoff?: number,
  module?: string | null,
  customSummaryText?: string
): RiskBandDisplay {
  const pathway = resolveAssessmentPathway(module);
  const probPercent = probability === null ? 0 : Math.round(probability * 100);

  // Unknown or unsupported pathway: do not silently guess female or male
  if (!pathway) {
    return {
      category: 'insufficient_data',
      label: 'Assessment Unavailable',
      color: '#6B7280',
      badgeBg: '#F3F4F6',
      badgeBorder: '#E5E7EB',
      badgeTextColor: '#4B5563',
      summaryText:
        customSummaryText ||
        'The assessment pathway for this record is unsupported or not specified. Please consult a healthcare professional for clinical evaluation.',
      progressPercent: Math.min(100, Math.max(0, probPercent)),
    };
  }

  if (probability === null || normUnavailableCategory(category)) {
    return {
      category: 'insufficient_data',
      label: 'Assessment Unavailable',
      color: '#6B7280',
      badgeBg: '#F3F4F6',
      badgeBorder: '#E5E7EB',
      badgeTextColor: '#4B5563',
      summaryText: customSummaryText || 'A validated screening probability is not available for this assessment yet.',
      progressPercent: 0,
    };
  }

  const isMale = pathway === 'male_hypogonadism';
  const effThreshold =
    threshold !== undefined
      ? threshold
      : isMale
      ? MALE_DEFAULT_THRESHOLD
      : FEMALE_DEFAULT_THRESHOLD;
  const effLowCutoff =
    lowCutoff !== undefined
      ? lowCutoff
      : isMale
      ? MALE_LOWER_CUTOFF
      : FEMALE_LOWER_CUTOFF;

  const normCategory = (category || '').toLowerCase().trim();
  let resolvedCat: RiskCategory;

  if (normCategory.includes('higher') || normCategory.includes('high')) {
    resolvedCat = 'higher';
  } else if (normCategory.includes('intermediate') || normCategory.includes('mod')) {
    resolvedCat = 'intermediate';
  } else if (normCategory.includes('lower') || normCategory.includes('low')) {
    resolvedCat = 'lower';
  } else {
    // Canonical backend fallback if category string absent
    if (probability >= effThreshold) {
      resolvedCat = 'higher';
    } else if (probability >= effLowCutoff) {
      resolvedCat = 'intermediate';
    } else {
      resolvedCat = 'lower';
    }
  }

  if (resolvedCat === 'higher') {
    if (isMale) {
      return {
        category: 'higher',
        label: 'Higher Screening Risk',
        color: '#E0316A',
        badgeBg: '#FCE8EF',
        badgeBorder: '#F8CAD9',
        badgeTextColor: '#E0316A',
        summaryText:
          customSummaryText ||
          'Your answers and health profile show factors that are sometimes associated with lower testosterone levels. Consider discussing these findings with a qualified healthcare professional.',
        progressPercent: Math.min(100, Math.max(0, probPercent)),
      };
    }
    return {
      category: 'higher',
      label: 'Higher Likelihood',
      color: '#E0316A',
      badgeBg: '#FCE8EF',
      badgeBorder: '#F8CAD9',
      badgeTextColor: '#E0316A',
      summaryText:
        customSummaryText ||
        'Several of your current screening factors are associated with PCOS. Consider discussing these findings with a qualified healthcare professional.',
      progressPercent: Math.min(100, Math.max(0, probPercent)),
    };
  }

  if (resolvedCat === 'intermediate') {
    if (isMale) {
      return {
        category: 'intermediate',
        label: 'Intermediate Screening Risk',
        color: '#D97706',
        badgeBg: '#FEF3C7',
        badgeBorder: '#FDE68A',
        badgeTextColor: '#B45309',
        summaryText:
          customSummaryText ||
          'Some of your screening answers are associated with testosterone patterns, but the result is not conclusive. Additional information or clinical review may be helpful.',
        progressPercent: Math.min(100, Math.max(0, probPercent)),
      };
    }
    return {
      category: 'intermediate',
      label: 'Intermediate Likelihood',
      color: '#D97706',
      badgeBg: '#FEF3C7',
      badgeBorder: '#FDE68A',
      badgeTextColor: '#B45309',
      summaryText:
        customSummaryText ||
        'Some of your current health patterns are associated with PCOS, but the result is not conclusive. Additional information or clinical review may be helpful.',
      progressPercent: Math.min(100, Math.max(0, probPercent)),
    };
  }

  if (isMale) {
    return {
      category: 'lower',
      label: 'Lower Screening Risk',
      color: '#059669',
      badgeBg: '#D1FAE5',
      badgeBorder: '#A7F3D0',
      badgeTextColor: '#047857',
      summaryText:
        customSummaryText ||
        'Your answers and health profile show a lower probability pattern for testosterone deficiency. Continue regular preventive health tracking.',
      progressPercent: Math.min(100, Math.max(0, probPercent)),
    };
  }
  return {
    category: 'lower',
    label: 'Lower Likelihood',
    color: '#059669',
    badgeBg: '#D1FAE5',
    badgeBorder: '#A7F3D0',
    badgeTextColor: '#047857',
    summaryText:
      customSummaryText ||
      'Your current screening pattern shows fewer features associated with PCOS. Continue regular preventive health tracking.',
    progressPercent: Math.min(100, Math.max(0, probPercent)),
  };
}

// ---------------------------------------------------------------------------
// Progression & Recommendations Engine
// ---------------------------------------------------------------------------

export interface NextActionInfo {
  title: string;
  description: string;
  buttonLabel: string;
  tier: number;
}

export function resolveNextAction(assessment?: ProgressiveAssessment | null): NextActionInfo {
  const level = assessment?.assessment_level || 'tier_1';
  const nextTier = assessment?.next_available_tier;

  if (level === 'tier_1_2_3') {
    return {
      title: 'Next Best Action',
      description:
        'Comprehensive multimodal screening is complete. Discuss your synthesized clinical ultrasound assessment with an endocrinologist.',
      buttonLabel: 'Book Specialist Consultation →',
      tier: 3,
    };
  }

  if (level === 'tier_1_2' || nextTier === 3) {
    return {
      title: 'Next Best Action',
      description:
        'Your clinical lab markers have been synthesized. Schedule a pelvic ultrasound to complete multimodal morphological analysis.',
      buttonLabel: 'Upload Pelvic Ultrasound →',
      tier: 3,
    };
  }

  // Tier 1 Default (Matches Screenshot Progression)
  return {
    title: 'Next Best Action',
    description:
      'Consider getting basic hormone tests (FSH, LH, TSH, Prolactin) to confirm your risk and learn more about your hormonal health.',
    buttonLabel: 'Book Lab Test →',
    tier: 2,
  };
}

// ---------------------------------------------------------------------------
// Remote API Client Methods
// ---------------------------------------------------------------------------

async function fetchWithTimeout(url: string, options: RequestInit, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch the user's current authoritative active assessment
 */
export async function fetchActiveScreeningAssessment(
  userId?: string,
  module?: 'female_pcos' | 'male_hypogonadism' | string | null
): Promise<ProgressiveAssessment | null> {
  const canonicalModule = resolveAssessmentPathway(module);
  // Unresolved or unknown pathway: do NOT query female_pcos or assume any gender
  if (!canonicalModule) {
    return null;
  }
  const session = mobileSupabaseAuth.getSession();
  const token = session?.access_token;
  const targetUser = userId || session?.user?.id;
  const targetModule = canonicalModule;

  // 1. Try authoritative backend endpoint if token available
  if (token) {
    try {
      const response = await fetchWithTimeout(
        `${BACKEND_API_URL}/v1/intelligence/assessment/active/?module=${targetModule}`,
        {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (response.ok) {
        const data = await response.json();
        if (data && (data.probability !== undefined || data.has_assessment)) {
          const rawExps =
            Array.isArray(data.explanations) && data.explanations.length > 0
              ? data.explanations
              : data.shap_explanation?.factors || [];
          const normalizedExps = rawExps.map((f: any, idx: number) => formatShapFactorForPatient(f, idx));

          return {
            ...data,
            id: data.id || data.assessment_id,
            assessment_id: data.assessment_id || data.id,
            patient_id: data.patient_id || targetUser,
            module: data.module || targetModule,
            explanations: normalizedExps,
            threshold: Number(data.threshold ?? (targetModule === 'male_hypogonadism' ? MALE_DEFAULT_THRESHOLD : FEMALE_DEFAULT_THRESHOLD)),
            probability: typeof data.probability === 'number' ? data.probability : null,
            probability_percent: typeof data.probability_percent === 'number'
              ? data.probability_percent
              : typeof data.probability === 'number' ? data.probability * 100 : null,
          } as ProgressiveAssessment;
        }
      }
    } catch {
      // Backend request notice: fall through to Supabase REST
    }
  }

  // 2. Query Supabase screening_assessments directly via REST (scoped to targetUser: patient_id=eq.${targetUser})
  if (targetUser) {
    try {
      const supaUrl = `${SUPABASE_URL}/rest/v1/screening_assessments?user_id=eq.${targetUser}&module=eq.${targetModule}&is_active=eq.true&order=created_at.desc&limit=1`;
      const response = await fetchWithTimeout(supaUrl, {
        method: 'GET',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token || SUPABASE_ANON_KEY}`,
          Accept: 'application/json',
        },
      });

      if (response.ok) {
        const rows = await response.json();
        if (Array.isArray(rows) && rows.length > 0) {
          const row = rows[0];
          const rawExps =
            Array.isArray(row.explanations) && row.explanations.length > 0
              ? row.explanations
              : row.shap_explanation?.factors || [];
          const normalizedExps = rawExps.map((f: any, idx: number) => formatShapFactorForPatient(f, idx));

          return {
            id: row.id,
            assessment_id: row.id,
            patient_id: row.patient_id || row.user_id || targetUser,
            module: row.module || targetModule,
            assessment_level: row.assessment_level || 'tier_1',
            tiers_included: row.tiers_included || [1],
            model_name: row.model_name || (targetModule === 'male_hypogonadism' ? 'Hypogonadism Clinical Model' : 'Extra Trees + Platt Sigmoid Calibration (Tier 1)'),
            model_version: row.model_version || (targetModule === 'male_hypogonadism' ? 'MALE-ML v1.0' : 'PCOS-ML v1.2-T1'),
            probability: typeof row.probability === 'number' ? row.probability : null,
            probability_percent: typeof row.probability_percent === 'number'
              ? row.probability_percent
              : typeof row.probability === 'number' ? row.probability * 100 : null,
            threshold: Number(row.threshold ?? (targetModule === 'male_hypogonadism' ? MALE_DEFAULT_THRESHOLD : FEMALE_DEFAULT_THRESHOLD)),
            risk_category: row.risk_category || 'lower',
            risk_label: row.risk_label,
            summary_text: row.summary_text,
            explanations: normalizedExps,
            shap_explanation: row.shap_explanation || null,
            limitations: row.limitations || [],
            next_available_tier: row.next_available_tier ?? 2,
            disclaimer: row.disclaimer,
            created_at: row.created_at,
          };
        }
      }
    } catch {
      // Supabase REST error notice
    }
  }

  return null;
}

export interface AssessmentSubmissionResult {
  data: ProgressiveAssessment | null;
  error: string | null;
  statusCode?: number;
}

/**
 * Submit Tier 1 Female Screening Inputs to the live ML model with explicit error reporting
 */
export async function submitFemaleTier1AssessmentWithStatus(
  inputs: FemaleTier1Inputs,
  userId?: string
): Promise<AssessmentSubmissionResult> {
  const session = mobileSupabaseAuth.getSession();
  const token = session?.access_token;

  if (!token) {
    return {
      data: null,
      error: 'Authentication required. Please sign in or register before submitting your assessment.',
      statusCode: 401,
    };
  }

  try {
    const response = await fetchWithTimeout(`${BACKEND_API_URL}/v1/intelligence/assessment/tier1/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(inputs),
    });

    if (response.ok) {
      const data = await response.json();
      return { data: data as ProgressiveAssessment, error: null, statusCode: response.status };
    }

    let errorDetail = 'Assessment service error';
    try {
      const errJson = await response.json();
      errorDetail = errJson.error || errJson.details || errJson.message || `Error status ${response.status}`;
    } catch {
      if (response.status === 401) {
        errorDetail = 'Your authentication session has expired. Please sign in again to continue.';
      } else if (response.status === 400 || response.status === 422) {
        errorDetail = 'Invalid screening inputs provided. Please review all health values.';
      } else if (response.status >= 500) {
        errorDetail = 'BioPulse screening service is currently encountering an internal error. Please retry shortly.';
      } else {
        errorDetail = `Assessment submission failed with HTTP ${response.status}.`;
      }
    }

    return { data: null, error: errorDetail, statusCode: response.status };
  } catch (err: any) {
    let errorMsg = 'Unable to connect to BioPulse screening service. Please check your network connection and retry.';
    let status = 0;
    if (err?.name === 'AbortError') {
      errorMsg = 'Screening request timed out. Please check your connection and retry.';
      status = 408;
    } else if (err?.message?.toLowerCase().includes('network request failed')) {
      errorMsg = 'Network connection failed. Please ensure your device is connected to the network and the BioPulse server is running.';
      status = 0;
    } else if (err?.message) {
      errorMsg = err.message;
    }
    return {
      data: null,
      error: errorMsg,
      statusCode: status,
    };
  }
}

/**
 * Submit Tier 1 Female Screening Inputs to the live ML model
 */
export async function submitFemaleTier1Assessment(
  inputs: FemaleTier1Inputs,
  userId?: string
): Promise<ProgressiveAssessment | null> {
  const res = await submitFemaleTier1AssessmentWithStatus(inputs, userId);
  return res.data;
}

/** Submit verified Tier 2 labs to the authoritative cumulative ML endpoint. */
export async function submitTier2AssessmentWithStatus(
  inputs: Record<string, number>,
  module: CanonicalAssessmentPathway,
  _userId?: string
): Promise<AssessmentSubmissionResult> {
  const session = mobileSupabaseAuth.getSession();
  const token = session?.access_token;
  if (!token) {
    return { data: null, error: 'Authentication required. Please sign in before submitting clinical labs.', statusCode: 401 };
  }

  const endpoint = module === 'male_hypogonadism'
    ? '/v1/intelligence/assessment/male/tier2/'
    : '/v1/intelligence/assessment/tier2/';

  try {
    const response = await fetchWithTimeout(`${BACKEND_API_URL}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(inputs),
    });
    if (response.ok) {
      return { data: (await response.json()) as ProgressiveAssessment, error: null, statusCode: response.status };
    }

    let errorDetail = `Tier 2 submission failed with HTTP ${response.status}.`;
    try {
      const errJson = await response.json();
      errorDetail = errJson.error || errJson.details || errJson.message || errorDetail;
    } catch {
      if (response.status === 401) errorDetail = 'Your authentication session has expired. Please sign in again to continue.';
      else if (response.status === 400 || response.status === 422) errorDetail = 'The verified lab values could not be accepted. Check the units and try again.';
      else if (response.status >= 500) errorDetail = 'BioPulse Tier 2 screening is temporarily unavailable. Your saved lab report remains unchanged; please retry shortly.';
    }
    return { data: null, error: errorDetail, statusCode: response.status };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { data: null, error: 'Tier 2 screening timed out. Please check your connection and retry.', statusCode: 408 };
    }
    return { data: null, error: err?.message || 'Unable to connect to the BioPulse Tier 2 screening service.', statusCode: 0 };
  }
}

export async function submitTier2Assessment(
  inputs: Record<string, number>,
  module: CanonicalAssessmentPathway,
  userId?: string
): Promise<ProgressiveAssessment | null> {
  const result = await submitTier2AssessmentWithStatus(inputs, module, userId);
  return result.data;
}

/**
 * Transform UI Onboarding State into authoritative Female Tier 1 API Payload
 */
export function buildFemaleTier1Inputs(
  basicInfo: {
    dateOfBirth?: string;
    age?: number;
    weightKg?: number;
    heightCm?: number;
    bmi?: number;
    marriageYears?: number;
    pregnancyStatus?: string;
  },
  cycleHealth: {
    regularity?: string;
    cycleLength?: number;
  },
  symptoms: string[],
  lifestyle: {
    fastFoodIntake?: string;
    exerciseFrequency?: string;
  }
): FemaleTier1Inputs {
  return {
    date_of_birth: basicInfo.dateOfBirth,
    age: Number(basicInfo.age) || 0,
    weight_kg: Number(basicInfo.weightKg) || 0,
    height_cm: Number(basicInfo.heightCm) || 0,
    bmi: Number(basicInfo.bmi) || 0,
    cycle_regularity: (cycleHealth.regularity === 'irregular' ? 'irregular' : cycleHealth.regularity === 'regular' ? 'regular' : 'not_sure') as 'regular' | 'irregular' | 'not_sure',
    cycle_length_raw: Number(cycleHealth.cycleLength) || 0,
    hirsutism: symptoms.includes('hirsutism') ? 1 : 0,
    weight_gain: symptoms.includes('weight_gain') ? 1 : 0,
    skin_darkening: symptoms.includes('skin_darkening') ? 1 : 0,
    hair_loss: symptoms.includes('hair_loss') ? 1 : 0,
    pimples_acne: symptoms.includes('pimples_acne') ? 1 : 0,
    fast_food: lifestyle.fastFoodIntake === 'frequently' ? 1 : 0,
    regular_exercise: lifestyle.exerciseFrequency === 'none' ? 0 : 1,
    marriage_years: Number(basicInfo.marriageYears) || 0,
    is_pregnant: basicInfo.pregnancyStatus === 'currently_pregnant',
  };
}

/**
 * Validates female review inputs before triggering backend inference
 */
/**
 * Validates female review inputs before triggering backend inference
 */
export function validateFemaleReviewInputs(
  basicInfo: {
    dateOfBirth?: string;
    age?: number;
    heightCm?: number;
    weightKg?: number;
  },
  cycleHealth: {
    cycleLength?: number;
    lastPeriodDate?: string;
  }
): { isValid: boolean; error?: string; missingFields?: string[] } {
  const missing: string[] = [];

  if (!basicInfo.dateOfBirth) {
    missing.push('Date of birth');
  }
  if (!basicInfo.age || basicInfo.age < 12 || basicInfo.age > 65) {
    if (!basicInfo.age) missing.push('Age');
    else return { isValid: false, error: 'Age must be between 12 and 65 years.', missingFields: ['Age'] };
  }
  if (!basicInfo.heightCm || basicInfo.heightCm < 100 || basicInfo.heightCm > 240) {
    if (!basicInfo.heightCm) missing.push('Height');
    else return { isValid: false, error: 'Height must be between 100 and 240 cm.', missingFields: ['Height'] };
  }
  if (!basicInfo.weightKg || basicInfo.weightKg < 30 || basicInfo.weightKg > 250) {
    if (!basicInfo.weightKg) missing.push('Weight');
    else return { isValid: false, error: 'Weight must be between 30 and 250 kg.', missingFields: ['Weight'] };
  }
  if (!cycleHealth.cycleLength || cycleHealth.cycleLength < 21 || cycleHealth.cycleLength > 45) {
    if (!cycleHealth.cycleLength) missing.push('Cycle length');
    else return { isValid: false, error: 'Average cycle length must be between 21 and 45 days.', missingFields: ['Cycle length'] };
  }
  if (!cycleHealth.lastPeriodDate) {
    missing.push('Last period start date');
  }

  if (missing.length > 0) {
    return {
      isValid: false,
      error: `Missing required screening information: ${missing.join(', ')}. Please provide all clinical measurements before assessing.`,
      missingFields: missing,
    };
  }

  return { isValid: true };
}

/**
 * Validates male review inputs before triggering backend inference
 */
export function validateMaleReviewInputs(
  basicInfo: {
    age?: number;
    heightCm?: number;
    weightKg?: number;
    waistCm?: number;
  },
  adam?: {
    answers?: Record<number, boolean>;
  }
): { isValid: boolean; error?: string; missingFields?: string[] } {
  const missing: string[] = [];

  if (!basicInfo.age || basicInfo.age < 19 || basicInfo.age > 60) {
    if (!basicInfo.age) missing.push('Age');
    else return { isValid: false, error: 'Age must be between 19 and 60 years.', missingFields: ['Age'] };
  }
  if (!basicInfo.heightCm || basicInfo.heightCm < 100 || basicInfo.heightCm > 240) {
    if (!basicInfo.heightCm) missing.push('Height');
    else return { isValid: false, error: 'Height must be between 100 and 240 cm.', missingFields: ['Height'] };
  }
  if (!basicInfo.weightKg || basicInfo.weightKg < 30 || basicInfo.weightKg > 250) {
    if (!basicInfo.weightKg) missing.push('Weight');
    else return { isValid: false, error: 'Weight must be between 30 and 250 kg.', missingFields: ['Weight'] };
  }

  const answeredAdamCount = adam?.answers ? Object.keys(adam.answers).length : 0;
  if (answeredAdamCount < 5) {
    missing.push('ADAM Questionnaire Answers (at least 5 required)');
  }

  if (missing.length > 0) {
    return {
      isValid: false,
      error: `Missing required screening information: ${missing.join(', ')}. Please complete all fields before assessing.`,
      missingFields: missing,
    };
  }

  return { isValid: true };
}

export interface MaleTier1Inputs {
  age: number;
  weight_kg: number;
  height_cm: number;
  bmi: number;
  waist_cm?: number;
  sleep_hours?: number;
  low_energy_flag?: number;
  decreased_libido_flag?: number;
  exercise_frequency?: string;
  fast_food?: number;
  high_blood_pressure?: number;
  diabetes?: number;
  adam_answers?: Record<string, boolean>;
}

/**
 * Transform UI Male Onboarding State into authoritative Male Tier 1 API Payload
 */
export function buildMaleTier1Inputs(
  basicInfo: {
    age?: number;
    heightCm?: number;
    weightKg?: number;
    bmi?: number;
    waistCm?: number;
  },
  adam?: {
    answers?: Record<number, boolean>;
  },
  lifestyle?: {
    sleepHours?: number;
    exerciseFrequency?: string;
    fastFoodIntake?: string;
    highBloodPressure?: string;
    diabetes?: string;
  }
): MaleTier1Inputs {
  const answersRecord: Record<string, boolean> = {};
  if (adam?.answers) {
    Object.entries(adam.answers).forEach(([k, v]) => {
      answersRecord[`q${k}`] = v;
    });
  }

  const weight = Number(basicInfo.weightKg) || 0;
  const height = Number(basicInfo.heightCm) || 0;
  const calculatedBmi = height > 0 ? parseFloat((weight / ((height / 100) ** 2)).toFixed(1)) : 0;

  return {
    age: Number(basicInfo.age) || 0,
    weight_kg: weight,
    height_cm: height,
    bmi: Number(basicInfo.bmi) || calculatedBmi,
    waist_cm: basicInfo.waistCm ? Number(basicInfo.waistCm) : undefined,
    sleep_hours: lifestyle?.sleepHours ? Number(lifestyle.sleepHours) : undefined,
    low_energy_flag: adam?.answers && adam.answers[2] ? 1 : 0,
    decreased_libido_flag: adam?.answers && adam.answers[1] ? 1 : 0,
    exercise_frequency: lifestyle?.exerciseFrequency,
    fast_food: lifestyle?.fastFoodIntake === 'frequently' ? 1 : 0,
    high_blood_pressure:
      lifestyle?.highBloodPressure === 'yes'
        ? 1
        : lifestyle?.highBloodPressure === 'no'
        ? 0
        : undefined,
    diabetes:
      lifestyle?.diabetes === 'yes'
        ? 1
        : lifestyle?.diabetes === 'no'
        ? 0
        : undefined,
    adam_answers: answersRecord,
  };
}

/**
 * Submit Tier 1 Male Screening Inputs to the live ML model with explicit error reporting
 */
export async function submitMaleTier1AssessmentWithStatus(
  inputs: MaleTier1Inputs,
  userId?: string
): Promise<AssessmentSubmissionResult> {
  const session = mobileSupabaseAuth.getSession();
  const token = session?.access_token;

  if (!token) {
    return {
      data: null,
      error: 'Authentication required. Please sign in or register before submitting your assessment.',
      statusCode: 401,
    };
  }

  try {
    const response = await fetchWithTimeout(`${BACKEND_API_URL}/v1/intelligence/assessment/male/tier1/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(inputs),
    });

    if (response.ok) {
      const data = await response.json();
      return { data: data as ProgressiveAssessment, error: null, statusCode: response.status };
    }

    let errorDetail = 'Assessment service error';
    try {
      const errJson = await response.json();
      errorDetail = errJson.error || errJson.details || errJson.message || `Error status ${response.status}`;
    } catch {
      if (response.status === 401) {
        errorDetail = 'Your authentication session has expired. Please sign in again to continue.';
      } else if (response.status === 400 || response.status === 422) {
        errorDetail = 'Invalid screening inputs provided. Please review all health values.';
      } else if (response.status >= 500) {
        errorDetail = 'BioPulse screening service is currently encountering an internal error. Please retry shortly.';
      } else {
        errorDetail = `Assessment submission failed with HTTP ${response.status}.`;
      }
    }

    return { data: null, error: errorDetail, statusCode: response.status };
  } catch (err: any) {
    let errorMsg = 'Unable to connect to BioPulse screening service. Please check your network connection and retry.';
    let status = 0;
    if (err?.name === 'AbortError') {
      errorMsg = 'Screening request timed out. Please check your connection and retry.';
      status = 408;
    } else if (err?.message?.toLowerCase().includes('network request failed')) {
      errorMsg = 'Network connection failed. Please ensure your device is connected to the network and the BioPulse server is running.';
      status = 0;
    } else if (err?.message) {
      errorMsg = err.message;
    }
    return {
      data: null,
      error: errorMsg,
      statusCode: status,
    };
  }
}

/**
 * Fetch chronological assessment history from Django or Supabase
 */
export async function fetchAssessmentHistory(
  userId?: string,
  module?: 'female_pcos' | 'male_hypogonadism' | string | null
): Promise<ProgressiveAssessment[]> {
  const canonicalModule = resolveAssessmentPathway(module);
  if (!canonicalModule) {
    return [];
  }
  const session = mobileSupabaseAuth.getSession();
  const token = session?.access_token;
  const targetUser = userId || session?.user?.id;
  const targetModule = canonicalModule;

  // 1. Try authoritative Django endpoint if token available
  if (token) {
    try {
      const response = await fetchWithTimeout(
        `${BACKEND_API_URL}/v1/intelligence/assessment/history/?module=${targetModule}`,
        {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (response.ok) {
        const data = await response.json();
        const rawList = Array.isArray(data.history) ? data.history : Array.isArray(data) ? data : [];
        if (rawList.length > 0) {
          return rawList.map((item: any) => {
            const rawExps =
              Array.isArray(item.explanations) && item.explanations.length > 0
                ? item.explanations
                : item.shap_explanation?.factors || [];
            return {
              ...item,
              id: item.id || item.assessment_id,
              assessment_id: item.assessment_id || item.id,
              patient_id: item.patient_id || targetUser,
              module: item.module || targetModule,
              explanations: rawExps.map((f: any, idx: number) => formatShapFactorForPatient(f, idx)),
            } as ProgressiveAssessment;
          });
        }
      }
    } catch {
      // Fall through to Supabase
    }
  }

  // 2. Query Supabase screening_assessments directly via REST
  if (targetUser) {
    try {
      const supaUrl = `${SUPABASE_URL}/rest/v1/screening_assessments?user_id=eq.${targetUser}&module=eq.${targetModule}&order=created_at.desc`;
      const response = await fetchWithTimeout(supaUrl, {
        method: 'GET',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token || SUPABASE_ANON_KEY}`,
          Accept: 'application/json',
        },
      });

      if (response.ok) {
        const rows = await response.json();
        if (Array.isArray(rows)) {
          return rows.map((row: any) => {
            const rawExps =
              Array.isArray(row.explanations) && row.explanations.length > 0
                ? row.explanations
                : row.shap_explanation?.factors || [];
            const normalizedExps = rawExps.map((f: any, idx: number) => formatShapFactorForPatient(f, idx));

            return {
              id: row.id,
              assessment_id: row.id,
              patient_id: row.patient_id || row.user_id || targetUser,
              module: row.module || targetModule,
              assessment_level: row.assessment_level || 'tier_1',
              tiers_included: row.tiers_included || [1],
              model_name: row.model_name || (targetModule === 'male_hypogonadism' ? 'Hypogonadism Clinical Model' : 'Extra Trees + Platt Sigmoid Calibration (Tier 1)'),
              model_version: row.model_version || (targetModule === 'male_hypogonadism' ? 'MALE-ML v1.0' : 'PCOS-ML v1.2-T1'),
              probability: typeof row.probability === 'number' ? row.probability : null,
              probability_percent: typeof row.probability_percent === 'number'
                ? row.probability_percent
                : typeof row.probability === 'number' ? row.probability * 100 : null,
              threshold: Number(row.threshold ?? (targetModule === 'male_hypogonadism' ? MALE_DEFAULT_THRESHOLD : FEMALE_DEFAULT_THRESHOLD)),
              risk_category: row.risk_category || 'lower',
              risk_label: row.risk_label,
              summary_text: row.summary_text,
              explanations: normalizedExps,
              shap_explanation: row.shap_explanation || null,
              limitations: row.limitations || [],
              next_available_tier: row.next_available_tier,
              disclaimer: row.disclaimer,
              created_at: row.created_at,
              is_active: Boolean(row.is_active),
            };
          });
        }
      }
    } catch {
      // Supabase REST error
    }
  }

  return [];
}

/**
 * Fetch a specific historical assessment by ID
 */
export async function getHistoricalAssessmentById(
  assessmentId: string,
  userId?: string
): Promise<ProgressiveAssessment | null> {
  if (!assessmentId) return null;
  const session = mobileSupabaseAuth.getSession();
  const token = session?.access_token;
  const targetUser = userId || session?.user?.id;

  // 1. Try Django endpoint
  if (token) {
    try {
      const response = await fetchWithTimeout(
        `${BACKEND_API_URL}/v1/intelligence/assessment/${assessmentId}/`,
        {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        }
      );
      if (response.ok) {
        const data = await response.json();
        if (data && (data.id || data.assessment_id)) {
          const rawExps =
            Array.isArray(data.explanations) && data.explanations.length > 0
              ? data.explanations
              : data.shap_explanation?.factors || [];
          return {
            ...data,
            id: data.id || data.assessment_id,
            assessment_id: data.assessment_id || data.id,
            explanations: rawExps.map((f: any, idx: number) => formatShapFactorForPatient(f, idx)),
          } as ProgressiveAssessment;
        }
      }
    } catch {
      // Fall through to Supabase
    }
  }

  // 2. Query Supabase
  try {
    const supaUrl = `${SUPABASE_URL}/rest/v1/screening_assessments?id=eq.${assessmentId}&limit=1`;
    const response = await fetchWithTimeout(supaUrl, {
      method: 'GET',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token || SUPABASE_ANON_KEY}`,
        Accept: 'application/json',
      },
    });
    if (response.ok) {
      const rows = await response.json();
      if (Array.isArray(rows) && rows.length > 0) {
        const row = rows[0];
        const rawExps =
          Array.isArray(row.explanations) && row.explanations.length > 0
            ? row.explanations
            : row.shap_explanation?.factors || [];
        return {
          id: row.id,
          assessment_id: row.id,
          patient_id: row.patient_id || row.user_id || targetUser,
          module: row.module,
          assessment_level: row.assessment_level,
          tiers_included: row.tiers_included || [1],
          model_name: row.model_name,
          model_version: row.model_version,
          probability: typeof row.probability === 'number' ? row.probability : null,
          probability_percent: typeof row.probability_percent === 'number'
            ? row.probability_percent
            : typeof row.probability === 'number' ? row.probability * 100 : null,
          threshold: Number(row.threshold ?? 0.25),
          risk_category: row.risk_category || 'lower',
          risk_label: row.risk_label,
          explanations: rawExps.map((f: any, idx: number) => formatShapFactorForPatient(f, idx)),
          shap_explanation: row.shap_explanation || null,
          limitations: row.limitations || [],
          next_available_tier: row.next_available_tier,
          disclaimer: row.disclaimer,
          created_at: row.created_at,
          is_active: Boolean(row.is_active),
        };
      }
    }
  } catch {
    // Ignore error
  }

  return null;
}

export const assessmentService = {
  FEMALE_DEFAULT_THRESHOLD,
  FEMALE_LOWER_CUTOFF,
  MALE_DEFAULT_THRESHOLD,
  MALE_TIER1_DEFAULT_THRESHOLD,
  MALE_LOWER_CUTOFF,
  MALE_TIER2_DEFAULT_THRESHOLD,
  fetchActiveScreeningAssessment,
  getLatestAssessment: fetchActiveScreeningAssessment,
  fetchAssessmentHistory,
  getHistoricalAssessmentById,
  formatShapFactorForPatient,
  formatAssessmentDate,
  submitTier1Screening: submitFemaleTier1AssessmentWithStatus,
  submitFemaleTier1Assessment,
  submitFemaleTier1AssessmentWithStatus,
  submitMaleTier1Screening: submitMaleTier1AssessmentWithStatus,
  submitMaleTier1AssessmentWithStatus,
  validateFemaleReviewInputs,
  validateMaleReviewInputs,
  buildFemaleTier1Inputs,
  buildMaleTier1Inputs,
  resolveAssessmentPathway,
  resolveUserProfilePathway,
  resolveRiskBand,
  resolveNextAction,
};



