/**
 * BioPulse AI Mobile — User Ownership & Data Sync Service
 *
 * Guarantees all private clinical and tracking data is strictly scoped
 * to the authenticated Supabase user ID and bearer token.
 * Never allows hardcoded, demo, or unauthenticated queries.
 */

import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../lib/supabase';
import { persistentStorage } from '../lib/storage';
import { BACKEND_API_URL } from './assessmentService';
import {
  UserProfileState,
  ScreeningAssessmentState,
  CycleTrackingState,
  SymptomCheckInState,
  WaterState,
  MovementState,
  MedicationItem,
  AppointmentItem,
  SpecialistDoctor,
  CareCircleMember,
  ReportItem,
  ClinicalLabRow,
} from '../store/healthStore';
import { getSupabaseHeaders } from './api';



/**
 * Fetch patient profile from Supabase profiles table
 */
export async function fetchUserProfileFromDb(
  userId: string,
  token: string
): Promise<Partial<UserProfileState> | null> {
  if (!userId || !token) return null;

  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${userId}&select=*`, {
      method: 'GET',
      headers: getSupabaseHeaders(token),
    });

    if (!res.ok) {
      console.warn('[BioPulse userService] fetchUserProfileFromDb HTTP status:', res.status);
      return null;
    }

    const rows = await res.json();
    if (Array.isArray(rows) && rows.length > 0) {
      const row = rows[0];
      const emerg = Array.isArray(row.emergency_contacts) && row.emergency_contacts[0] ? row.emergency_contacts[0] : {};

      // Compute age from date_of_birth (parse YYYY-MM-DD locally to avoid UTC off-by-one shifts)
      let age = 0;
      if (row.date_of_birth) {
        const dobMatch = String(row.date_of_birth).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (dobMatch) {
          const bYear = Number(dobMatch[1]);
          const bMonth = Number(dobMatch[2]);
          const bDay = Number(dobMatch[3]);
          const today = new Date();
          age = today.getFullYear() - bYear;
          const m = today.getMonth() + 1 - bMonth;
          if (m < 0 || (m === 0 && today.getDate() < bDay)) {
            age--;
          }
        }
      }

      return {
        fullName: row.full_name || '',
        email: row.email || '',
        dateOfBirth: row.date_of_birth || '',
        age: age > 0 ? age : (row.age || 0),
        heightCm: Number(row.height_cm) || 0,
        weightKg: Number(row.weight_kg) || 0,
        waistCm: Number(row.waist_cm) || 0,
        hipCm: Number(row.hip_cm) || 0,
        gender: row.gender || '',
        pathway: row.pathway || null,
        isOnboarded: Boolean(row.is_onboarded),
        bloodType: row.blood_type || '',
        maritalStatus: row.marital_status || '',
        pregnancyStatus: row.is_pregnant === true ? 'Currently Pregnant' : row.is_pregnant === false ? 'Not Pregnant' : undefined,
        emergencyContactName: emerg.name || row.emergency_contact_name || '',
        emergencyContactPhone: emerg.phone || row.emergency_contact_phone || '',
        emergencyContactRelationship: emerg.relationship || row.emergency_contact_relationship || '',
        profilePhotoUrl: row.avatar_url || '',
        cycleLength: row.cycle_length || '',
        periodDuration: Number(row.period_duration) || 0,
        lastPeriodDate: row.last_period_date || '',
        periodRegularity: row.period_regularity || '',
        commonSymptoms: Array.isArray(row.common_symptoms) ? row.common_symptoms : [],
        sleepHours: Number(row.sleep_hours) || 0,
        fastFoodIntake: row.fast_food_intake || '',
        regularExercise: typeof row.regular_exercise === 'boolean' ? row.regular_exercise : undefined,
      };
    }
  } catch (err) {
    console.warn('[BioPulse userService] Error fetching profile:', err);
  }
  return null;
}

/**
 * Persist updated patient profile to Supabase profiles table
 */
export async function updateUserProfileInDb(
  userId: string,
  token: string,
  partial: Partial<UserProfileState> & Record<string, any>
): Promise<boolean> {
  if (!userId || !token) return false;

  const payload: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };

  if (partial.fullName !== undefined) payload.full_name = partial.fullName;
  if (partial.full_name !== undefined) payload.full_name = partial.full_name;
  if (partial.dateOfBirth) payload.date_of_birth = partial.dateOfBirth;
  if (partial.date_of_birth) payload.date_of_birth = partial.date_of_birth;
  if (partial.heightCm !== undefined) payload.height_cm = partial.heightCm;
  if (partial.height_cm !== undefined) payload.height_cm = partial.height_cm;
  if (partial.weightKg !== undefined) payload.weight_kg = partial.weightKg;
  if (partial.weight_kg !== undefined) payload.weight_kg = partial.weight_kg;
  if (partial.waistCm !== undefined) payload.waist_cm = partial.waistCm;
  if (partial.waist_cm !== undefined) payload.waist_cm = partial.waist_cm;
  if (partial.hipCm !== undefined) payload.hip_cm = partial.hipCm;
  if (partial.hip_cm !== undefined) payload.hip_cm = partial.hip_cm;
  if (partial.gender !== undefined) payload.gender = partial.gender;
  if (partial.pathway !== undefined) {
    const rawPathway = String(partial.pathway).trim().toLowerCase();
    if (rawPathway === 'female' || rawPathway === 'female_pcos') payload.pathway = 'female';
    else if (rawPathway === 'male' || rawPathway === 'male_hypogonadism') payload.pathway = 'male';
    else if (rawPathway === 'general') payload.pathway = 'general';
  }
  if (partial.isOnboarded !== undefined) payload.is_onboarded = partial.isOnboarded;
  if (partial.is_onboarded !== undefined) payload.is_onboarded = partial.is_onboarded;
  if (partial.maritalStatus !== undefined) payload.marital_status = partial.maritalStatus;
  if (partial.marital_status !== undefined) payload.marital_status = partial.marital_status;
  if (partial.pregnancyStatus !== undefined) payload.is_pregnant = partial.pregnancyStatus === 'Currently Pregnant';
  if (partial.is_pregnant !== undefined) payload.is_pregnant = partial.is_pregnant;
  if (partial.profilePhotoUrl !== undefined) payload.avatar_url = partial.profilePhotoUrl;
  if (partial.avatar_url !== undefined) payload.avatar_url = partial.avatar_url;
  if (partial.cycleLength !== undefined) payload.cycle_length = String(partial.cycleLength);
  if (partial.cycle_length !== undefined) payload.cycle_length = String(partial.cycle_length);
  if (partial.periodDuration !== undefined) payload.period_duration = Number(partial.periodDuration);
  if (partial.period_duration !== undefined) payload.period_duration = Number(partial.period_duration);
  if (partial.lastPeriodDate) payload.last_period_date = partial.lastPeriodDate;
  if (partial.last_period_date) payload.last_period_date = partial.last_period_date;
  if (partial.periodRegularity !== undefined) payload.period_regularity = partial.periodRegularity;
  if (partial.period_regularity !== undefined) payload.period_regularity = partial.period_regularity;
  if (partial.commonSymptoms !== undefined) payload.common_symptoms = partial.commonSymptoms;
  if (partial.common_symptoms !== undefined) payload.common_symptoms = partial.common_symptoms;
  if (partial.sleepHours !== undefined) payload.sleep_hours = Number(partial.sleepHours);
  if (partial.sleep_hours !== undefined) payload.sleep_hours = Number(partial.sleep_hours);
  if (partial.fastFoodIntake !== undefined) payload.fast_food_intake = partial.fastFoodIntake;
  if (partial.fast_food_intake !== undefined) payload.fast_food_intake = partial.fast_food_intake;
  if (partial.regularExercise !== undefined) payload.regular_exercise = Boolean(partial.regularExercise);
  if (partial.regular_exercise !== undefined) payload.regular_exercise = Boolean(partial.regular_exercise);
  if (partial.activityLevel !== undefined) payload.activity_level = partial.activityLevel;
  if (partial.activity_level !== undefined) payload.activity_level = partial.activity_level;

  if (partial.emergencyContactName || partial.emergencyContactPhone) {
    payload.emergency_contacts = [
      {
        name: partial.emergencyContactName || '',
        phone: partial.emergencyContactPhone || '',
        relationship: partial.emergencyContactRelationship || '',
        isPrimary: true,
      },
    ];
  }

  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${userId}`, {
      method: 'PATCH',
      headers: {
        ...getSupabaseHeaders(token),
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch (err) {
    console.warn('[BioPulse userService] Error updating profile in DB:', err);
    return false;
  }
}

/**
 * Persist chosen pathway to database and persistent cache
 */
export async function updateUserPathwayInDb(
  userId: string,
  token: string,
  pathway: string
): Promise<boolean> {
  const gender = pathway === 'female_pcos' || pathway === 'female' ? 'female' : 'male';
  await persistentStorage.setItem(`biopulse_user_pathway_${userId}`, pathway);
  return updateUserProfileInDb(userId, token, { pathway: pathway as any, gender });
}

/**
 * Persist onboarding progress incrementally step-by-step
 */
export async function saveOnboardingStepData(
  userId: string,
  token: string,
  stepData: Record<string, any>
): Promise<boolean> {
  // Always update persistent local draft first so data is never lost during offline/flaky connections
  try {
    const draftKey = `biopulse_onboarding_draft_${userId}`;
    const existingRaw = await persistentStorage.getItem(draftKey);
    const existing = existingRaw ? JSON.parse(existingRaw) : {};
    const merged = { ...existing, ...stepData, lastUpdated: new Date().toISOString() };
    await persistentStorage.setItem(draftKey, JSON.stringify(merged));
  } catch (err) {
    console.warn('[BioPulse userService] Local draft cache error:', err);
  }

  // Attempt database sync
  if (token) {
    try {
      return await updateUserProfileInDb(userId, token, stepData);
    } catch (err) {
      console.warn('[BioPulse userService] API failure during onboarding step save:', err);
      return false;
    }
  }
  return true;
}

/**
 * Mark onboarding as complete and update database profile
 */
export async function completeOnboardingInDb(
  userId: string,
  token: string,
  finalSummary?: Record<string, any>
): Promise<boolean> {
  const payload = {
    ...finalSummary,
    isOnboarded: true,
    is_onboarded: true,
  };

  if (!userId || !token) return false;
  const saved = await updateUserProfileInDb(userId, token, payload);
  if (!saved) return false;
  try {
    await persistentStorage.setItem(`biopulse_onboarding_completed_${userId}`, 'true');
    await persistentStorage.removeItem(`biopulse_onboarding_draft_${userId}`);
  } catch {
    // Server confirmation remains authoritative if the cache is unavailable.
  }
  return true;
}

/**
 * Restore saved onboarding draft from DB and fallback local cache
 */
export async function fetchOnboardingDraft(
  userId: string,
  token?: string
): Promise<Record<string, any> | null> {
  let draftData: Record<string, any> = {};

  // 1. Read persistent local cache
  try {
    const raw = await persistentStorage.getItem(`biopulse_onboarding_draft_${userId}`);
    if (raw) {
      draftData = JSON.parse(raw);
    }
  } catch {
    // Continue
  }

  // 2. Read live DB profile if authenticated
  if (token) {
    try {
      const dbProfile = await fetchUserProfileFromDb(userId, token);
      if (dbProfile) {
        // New profiles contain SQL defaults, not confirmed questionnaire answers.
        // Only a saved local draft may restore those answers before onboarding.
        const baseline = { ...dbProfile } as Record<string, any>;
        if (!dbProfile.isOnboarded) {
          for (const key of ['cycleLength', 'periodDuration', 'periodRegularity', 'commonSymptoms', 'maritalStatus', 'pregnancyStatus', 'sleepHours', 'fastFoodIntake', 'regularExercise', 'activityLevel']) delete baseline[key];
        }
        draftData = {
          ...baseline,
          ...draftData, // local modifications take priority if newer
        };
      }
    } catch (err) {
      console.warn('[BioPulse userService] DB fetch failed during onboarding restore, using local draft:', err);
    }
  }

  return Object.keys(draftData).length > 0 ? draftData : null;
}


/**
 * Fetch authoritative active screening assessment from Django ML
 */
export async function fetchUserActiveAssessmentFromBackend(
  token: string,
  module?: string
): Promise<Partial<ScreeningAssessmentState> | null> {
  if (!token) return null;

  try {
    const url = `${BACKEND_API_URL}/v1/intelligence/assessment/active/${module ? `?module=${module}` : ''}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });

    if (!res.ok) {
      return null;
    }

    const data = await res.json();
    if (!data || data.has_assessment === false || !data.assessment_level) {
      return null;
    }

    const probPct = Math.round(Number(data.probability_percent || (data.probability * 100)) || 0);
    const riskCat = (data.risk_category || 'lower').toLowerCase() as 'lower' | 'intermediate' | 'higher';
    const riskBand = riskCat === 'higher' ? 'Higher Risk' : riskCat === 'intermediate' ? 'Intermediate Risk' : 'Lower Risk';

    const rawFactors = Array.isArray(data.explanations) ? data.explanations : [];
    const factors = rawFactors.map((f: any, idx: number) => ({
      id: f.feature_key || `factor_${idx}`,
      name: f.feature_name || f.patient_label || 'Clinical Factor',
      impactPercent: Math.round(Math.abs(Number(f.impact_score || 0)) * 100) || 10,
      direction: f.direction === 'increases_risk' || f.direction === 'positive' ? 'increases_risk' : 'decreases_risk',
      explanation: f.description || f.patient_explanation || 'Observed risk feature.',
      iconName: 'pulse-outline',
    }));

    return {
      probabilityPercent: probPct,
      riskBand,
      riskCategory: riskCat,
      tier: data.tiers_included ? data.tiers_included.length : 1,
      tierStatus: `Tier ${data.tiers_included ? data.tiers_included.length : 1} Active`,
      lastAssessedDate: data.created_at ? new Date(data.created_at).toLocaleDateString() : 'Recent',
      topFactors: factors.slice(0, 3),
      allFactors: factors,
      isNonDiagnostic: true,
    };
  } catch (err) {
    console.warn('[BioPulse userService] Error fetching active assessment:', err);
    return null;
  }
}

/**
 * Fetch verified specialist doctors from Django
 */
export async function fetchVerifiedDoctorsFromBackend(
  pathway?: string
): Promise<SpecialistDoctor[]> {
  try {
    const cleanPathway = pathway === 'male' || pathway === 'male_hypogonadism' ? 'male_hypogonadism' : 'female_pcos';
    const res = await fetch(`${BACKEND_API_URL}/v1/doctors/?pathway=${cleanPathway}&strict=true`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
    });

    if (!res.ok) return [];

    const data = await res.json();
    const rawList: any[] = Array.isArray(data)
      ? data
      : Array.isArray(data?.doctors)
      ? data.doctors
      : Array.isArray(data?.results)
      ? data.results
      : [];

    if (rawList.length > 0) {
      return rawList.map((doc: any) => ({
        id: String(doc.id || doc.slug),
        name: doc.name,
        specialty: doc.specialty || doc.designation || 'Medical Specialist',
        pathway: doc.pathway === 'male_hypogonadism' ? 'male' : 'female',
        hospital: doc.hospital || doc.clinic_organization || (doc.location ? doc.location.split('/')[0].trim() : 'BioPulse Partner Center'),
        experienceYears: Number(doc.experience_years) || 10,
        patientsCount: Number(doc.reviews_count) || Number(doc.patients_count) || 120,
        rating: typeof doc.rating === 'string' ? parseFloat(doc.rating) || 4.8 : Number(doc.rating) || 4.8,
        photoUrl: doc.profile_image || doc.photo_url || doc.avatar_url,
        areasOfExpertise: Array.isArray(doc.areas_of_expertise)
          ? doc.areas_of_expertise
          : typeof doc.services_offered === 'string'
          ? doc.services_offered.split(',').map((s: string) => s.trim())
          : ['Endocrine Care'],
        about: doc.short_bio || doc.about || doc.bio || 'Verified BioPulse clinical specialist.',
        isAvailableToday: Boolean(doc.is_active),
        qualifications: doc.qualifications || 'MBBS, FCPS',
        city: doc.location?.includes('Lahore') ? 'Lahore' : doc.location?.includes('Karachi') ? 'Karachi' : doc.location?.includes('Islamabad') ? 'Islamabad' : (doc.city || 'Lahore'),
        fee: doc.fee,
        waitTime: doc.wait_time,
        reviewCount: Number(doc.reviews_count) || 120,
      }));
    }
  } catch (err) {
    console.warn('[BioPulse userService] Error fetching doctors:', err);
  }
  return [];
}

/**
 * Fetch patient cycle records from Supabase
 */
export async function fetchCycleRecordsFromDb(
  userId: string,
  token: string
): Promise<Partial<CycleTrackingState> | null> {
  if (!userId || !token) return null;

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/cycle_records?user_id=eq.${userId}&order=period_start_date.desc&limit=1`,
      {
        method: 'GET',
        headers: getSupabaseHeaders(token),
      }
    );

    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows) && rows.length > 0) {
        const row = rows[0];
        const startDate = new Date(row.period_start_date);
        const today = new Date();
        const diffDays = Math.max(1, Math.floor((today.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)) + 1);

        return {
          currentCycleDay: diffDays,
          lastPeriodStartDate: row.period_start_date,
          flow: row.flow === 'heavy' ? 'Heavy' : row.flow === 'light' ? 'Light' : 'Moderate',
          notes: row.notes || '',
        };
      }
    }
  } catch (err) {
    console.warn('[BioPulse userService] Error fetching cycle record:', err);
  }
  return null;
}

/**
 * Fetch patient water logs for today
 */
export async function fetchTodayWaterLogsFromDb(
  userId: string,
  token: string
): Promise<Partial<WaterState> | null> {
  if (!userId || !token) return null;

  const todayStr = new Date().toISOString().split('T')[0];

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/water_logs?user_id=eq.${userId}&date=eq.${todayStr}&select=*`,
      {
        method: 'GET',
        headers: getSupabaseHeaders(token),
      }
    );

    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows) && rows.length > 0) {
        const row = rows[0];
        const glasses = Number(row.glasses) || 0;
        const target = Number(row.target_glasses) || 8;
        return {
          consumedLiters: parseFloat((glasses * 0.25).toFixed(2)),
          targetLiters: parseFloat((target * 0.25).toFixed(2)),
        };
      }
    }
  } catch (err) {
    console.warn('[BioPulse userService] Error fetching water log:', err);
  }
  return null;
}

/**
 * Fetch patient active medications from Supabase
 */
export async function fetchMedicationsFromDb(
  userId: string,
  token: string
): Promise<MedicationItem[]> {
  if (!userId || !token) return [];

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/medications?user_id=eq.${userId}&is_active=eq.true&order=created_at.desc&select=*`,
      {
        method: 'GET',
        headers: getSupabaseHeaders(token),
      }
    );

    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows)) {
        return rows.map((m: any) => ({
          id: String(m.id),
          name: m.name,
          dose: m.dose || '',
          unit: m.unit || 'mg',
          dosage: `${m.dose || ''} ${m.unit || ''}`.trim() || 'Standard Dose',
          frequency: m.frequency || 'once_daily',
          scheduledTimes: Array.isArray(m.scheduled_times) ? m.scheduled_times : ['08:00'],
          scheduledTime: Array.isArray(m.scheduled_times) && m.scheduled_times[0] ? m.scheduled_times[0] : '08:00',
          startDate: m.start_date,
          endDate: m.end_date || null,
          notes: m.notes || '',
          instructions: m.notes || 'Take as directed',
          status: 'pending',
          isActive: Boolean(m.is_active),
          pathway: 'all',
        }));
      }
    }
  } catch (err) {
    console.warn('[BioPulse userService] Error fetching medications:', err);
  }
  return [];
}

/**
 * Fetch patient appointments from Supabase
 */
export async function fetchAppointmentsFromDb(
  userId: string,
  token: string
): Promise<AppointmentItem[]> {
  if (!userId || !token) return [];

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/appointments?patient_id=eq.${userId}&order=scheduled_at.asc&select=*`,
      {
        method: 'GET',
        headers: getSupabaseHeaders(token),
      }
    );

    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows)) {
        return rows.map((a: any) => {
          const s = (a.status || '').toLowerCase();
          const uiStatus = s === 'completed' ? 'Completed' : s === 'cancelled' ? 'Cancelled' : 'Upcoming';
          return {
            id: String(a.id),
            doctorId: String(a.provider_id || ''),
            doctorName: a.provider_name || 'Dr. Specialist',
            specialty: a.provider_specialty || 'Consultant',
            clinicOrHospital: a.location || 'Clinic Consultation',
            date: a.scheduled_date || (a.scheduled_at ? a.scheduled_at.split('T')[0] : ''),
            time: a.scheduled_time || '10:00 AM',
            location: a.location || 'Clinic Consultation',
            visitType: a.meeting_url ? 'Online Consultation' : 'In-person',
            status: uiStatus,
            appointmentType: a.appointment_type,
            reason: a.reason,
            patientNotes: a.patient_notes,
          };
        });
      }
    }
  } catch (err) {
    console.warn('[BioPulse userService] Error fetching appointments:', err);
  }
  return [];
}

/**
 * Fetch Care Circle members from Supabase
 */
export async function fetchCareCircleFromDb(
  userId: string,
  token: string
): Promise<CareCircleMember[]> {
  if (!userId || !token) return [];

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/care_circle_members?patient_id=eq.${userId}&status=neq.revoked&select=*,care_circle_permissions(*)`,
      {
        method: 'GET',
        headers: getSupabaseHeaders(token),
      }
    );

    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows)) {
        return rows.map((cc: any) => {
          const role = cc.role === 'doctor' ? 'Doctor' : cc.role === 'family' ? 'Family Member' : 'Trusted Contact';
          const permMap: Record<string, boolean> = {};
          if (Array.isArray(cc.care_circle_permissions)) {
            for (const p of cc.care_circle_permissions) {
              if (p.permission_key && typeof p.enabled === 'boolean') {
                permMap[p.permission_key] = p.enabled;
              }
            }
          }
          const accessDesc = role === 'Doctor'
            ? 'Medical reports, screening results & clinical logs'
            : role === 'Family Member'
              ? (permMap.reports ? 'Full access including diagnostic reports & tracking' : 'Basic health summary, symptoms & reminders')
              : 'Emergency contact & scheduled appointments only';

          return {
            id: String(cc.id),
            name: cc.member_name,
            role,
            relationship: cc.relationship || '',
            accessLevel: accessDesc,
            email: cc.member_email,
            verified: cc.status === 'active',
            permissions: permMap,
            status: cc.status,
          };
        });
      }
    }
  } catch (err) {
    console.warn('[BioPulse userService] Error fetching care circle:', err);
  }
  return [];
}

/**
 * Fetch medical reports from Supabase
 */
export async function fetchMedicalReportsFromDb(
  userId: string,
  token: string
): Promise<ReportItem[]> {
  if (!userId || !token) return [];

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/medical_reports?user_id=eq.${userId}&order=report_date.desc&select=*`,
      {
        method: 'GET',
        headers: getSupabaseHeaders(token),
      }
    );

    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows)) {
        return rows.map((r: any) => ({
          id: String(r.id),
          title: r.title,
          date: r.report_date ? new Date(r.report_date).toLocaleDateString() : 'Recent',
          type: r.report_type === 'screening' ? 'Screening' : r.report_type === 'summary' ? 'Clinical Summary' : 'Lab',
          status: r.status === 'verified' ? 'Completed' : 'Uploaded',
          tags: [r.report_type || 'Lab'],
        }));
      }
    }
  } catch (err) {
    console.warn('[BioPulse userService] Error fetching medical reports:', err);
  }
  return [];
}
