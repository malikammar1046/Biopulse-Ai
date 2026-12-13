import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import type { ProgressiveAssessment } from '../../services/assessmentService';
import { useAuth } from '../authentication';
import {
  saveOnboardingStepData,
  completeOnboardingInDb,
  fetchOnboardingDraft,
} from '../../services/userService';

export type CycleRegularity = '' | 'regular' | 'irregular' | 'not_sure';
export type MissedPeriodsRange = '' | '0' | '1-2' | '3+';
export type FlowIntensity = '' | 'light' | 'moderate' | 'heavy';

export interface FemaleCycleHealthState {
  regularity: CycleRegularity;
  cycleLength: number; // default: 28 days
  lastPeriodDate: string; // ISO format: 'YYYY-MM-DD'
  periodDuration: number; // default: 5 days
  missedPeriodsYear: MissedPeriodsRange;
  flowPattern: FlowIntensity;
  additionalNotes: string; // max 200 chars
}

export interface FemaleBasicInfoState {
  dateOfBirth: string;
  age: number;
  heightCm: number;
  weightKg: number;
  bmi: number;
  maritalStatus: '' | 'single' | 'married' | 'prefer_not_to_say';
  marriageYears?: number;
  pregnancyStatus: '' | 'not_pregnant' | 'currently_pregnant' | 'trying_to_conceive' | 'prefer_not_to_say';
}

export interface FemaleLifestyleState {
  sleepHours: number;
  fastFoodIntake: '' | 'never' | 'occasionally' | 'frequently';
  exerciseFrequency: '' | 'none' | '1-2_days' | '3+_days';
  stressLevel: '' | 'low' | 'moderate' | 'high';
  waterIntake?: string;
  smokingStatus?: string;
  alcoholIntake?: string;
  additionalNotes?: string;
}

export interface FemaleOnboardingState {
  basicInfo: FemaleBasicInfoState;
  cycleHealth: FemaleCycleHealthState;
  symptoms: string[];
  lifestyle: FemaleLifestyleState;
  activeAssessment: ProgressiveAssessment | null;
}

const DEFAULT_CYCLE_HEALTH: FemaleCycleHealthState = {
  regularity: '',
  cycleLength: 0,
  lastPeriodDate: '',
  periodDuration: 0,
  missedPeriodsYear: '',
  flowPattern: '',
  additionalNotes: '',
};

const DEFAULT_BASIC_INFO: FemaleBasicInfoState = {
  dateOfBirth: '',
  age: 0,
  heightCm: 0,
  weightKg: 0,
  bmi: 0,
  maritalStatus: '',
  pregnancyStatus: '',
};

const DEFAULT_LIFESTYLE: FemaleLifestyleState = {
  sleepHours: 0,
  fastFoodIntake: '',
  exerciseFrequency: '',
  stressLevel: '',
  waterIntake: '',
  smokingStatus: '',
  alcoholIntake: '',
  additionalNotes: '',
};

interface FemaleOnboardingContextValue {
  basicInfo: FemaleBasicInfoState;
  updateBasicInfo: (partial: Partial<FemaleBasicInfoState>) => void;
  cycleHealth: FemaleCycleHealthState;
  updateCycleHealth: (partial: Partial<FemaleCycleHealthState>) => void;
  symptoms: string[];
  symptomsConfirmed: boolean;
  updateSymptoms: (symptoms: string[]) => void;
  lifestyle: FemaleLifestyleState;
  updateLifestyle: (partial: Partial<FemaleLifestyleState>) => void;
  activeAssessment: ProgressiveAssessment | null;
  setActiveAssessment: (assessment: ProgressiveAssessment | null) => void;
  isLoadingAssessment: boolean;
  setIsLoadingAssessment: (loading: boolean) => void;
  assessmentError: string | null;
  setAssessmentError: (error: string | null) => void;
  resetOnboarding: () => void;
  lastActiveScreeningRoute: string;
  setLastActiveScreeningRoute: (route: string) => void;
  saveAndCompleteOnboarding: (finalSummary?: Record<string, any>) => Promise<boolean>;
}

const FemaleOnboardingContext = createContext<FemaleOnboardingContextValue | undefined>(undefined);

export const FemaleOnboardingProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user } = useAuth();

  const [basicInfo, setBasicInfo] = useState<FemaleBasicInfoState>(DEFAULT_BASIC_INFO);
  const [cycleHealth, setCycleHealth] = useState<FemaleCycleHealthState>(DEFAULT_CYCLE_HEALTH);
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [symptomsConfirmed, setSymptomsConfirmed] = useState(false);
  const [lifestyle, setLifestyle] = useState<FemaleLifestyleState>(DEFAULT_LIFESTYLE);
  const [activeAssessment, setActiveAssessment] = useState<ProgressiveAssessment | null>(null);
  const [isLoadingAssessment, setIsLoadingAssessment] = useState<boolean>(false);
  const [assessmentError, setAssessmentError] = useState<string | null>(null);
  const [lastActiveScreeningRoute, setLastActiveScreeningRoute] = useState<string>('/female-symptoms');

  const [hydrating, setHydrating] = useState(false);
  const currentUserId = user?.id ?? null;
  const lastUserIdRef = useRef<string | null>(currentUserId);
  const accountChanged = lastUserIdRef.current !== currentUserId;

  const resetOnboarding = useCallback(() => {
    setBasicInfo(DEFAULT_BASIC_INFO);
    setCycleHealth(DEFAULT_CYCLE_HEALTH);
    setSymptoms([]);
    setSymptomsConfirmed(false);
    setLifestyle(DEFAULT_LIFESTYLE);
    setActiveAssessment(null);
    setIsLoadingAssessment(false);
    setAssessmentError(null);
    setLastActiveScreeningRoute('/female-basic-info');
  }, []);

  // Hydrate draft state from DB / persistent storage on mount or account switch
  useEffect(() => {
    let isCurrent = true;
    const prevUserId = lastUserIdRef.current;
    lastUserIdRef.current = currentUserId;
    if (!currentUserId) {
      resetOnboarding();
      setHydrating(false);
      return;
    }
    if (prevUserId && prevUserId !== currentUserId) {
      resetOnboarding();
    }
    setHydrating(true);

    fetchOnboardingDraft(currentUserId, user?.accessToken)
      .then((draft) => {
        if (!isCurrent || !draft) return;

        // Restore basic info
        if (draft.dateOfBirth || draft.heightCm || draft.weightKg) {
          setBasicInfo((prev) => ({
            ...prev,
            dateOfBirth: draft.dateOfBirth || prev.dateOfBirth,
            age: draft.age || prev.age,
            heightCm: draft.heightCm || prev.heightCm,
            weightKg: draft.weightKg || prev.weightKg,
            bmi: draft.bmi || prev.bmi,
            maritalStatus: draft.maritalStatus === 'Married' ? 'married' : prev.maritalStatus,
            pregnancyStatus: draft.pregnancyStatus === 'Currently Pregnant' ? 'currently_pregnant' : draft.pregnancyStatus === 'Not Pregnant' ? 'not_pregnant' : draft.pregnancyStatus || prev.pregnancyStatus,
          }));
        }

        // Restore cycle health
        if (draft.cycleLength || draft.lastPeriodDate || draft.periodDuration) {
          setCycleHealth((prev) => ({
            ...prev,
            cycleLength: Number(draft.cycleLength) || prev.cycleLength,
            lastPeriodDate: draft.lastPeriodDate || prev.lastPeriodDate,
            periodDuration: Number(draft.periodDuration) || prev.periodDuration,
            regularity: draft.periodRegularity === 'mostly_regular' ? 'regular' : (draft.periodRegularity || prev.regularity),
          }));
        }

        // Restore symptoms
        if (Array.isArray(draft.commonSymptoms)) {
          setSymptoms(draft.commonSymptoms);
          setSymptomsConfirmed(draft.symptomsConfirmed === true);
        }

        // Restore lifestyle
        if (draft.sleepHours || draft.fastFoodIntake) {
          setLifestyle((prev) => ({
            ...prev,
            sleepHours: Number(draft.sleepHours) || prev.sleepHours,
            fastFoodIntake: draft.fastFoodIntake || prev.fastFoodIntake,
          }));
        }
        setLifestyle(prev => ({ ...prev,
          exerciseFrequency: draft.exerciseFrequency ?? prev.exerciseFrequency,
          stressLevel: draft.stressLevel ?? prev.stressLevel,
          waterIntake: draft.waterIntake ?? prev.waterIntake,
          smokingStatus: draft.smokingStatus ?? prev.smokingStatus,
          alcoholIntake: draft.alcoholIntake ?? prev.alcoholIntake,
          additionalNotes: draft.additionalNotes ?? prev.additionalNotes,
        }));
      })
      .catch((err) => {
        console.warn('[BioPulse FemaleOnboarding] Draft restoration error:', err);
      }).finally(() => { if (isCurrent) setHydrating(false); });

    return () => {
      isCurrent = false;
    };
  }, [user?.id, user?.accessToken]);

  const updateBasicInfo = useCallback((partial: Partial<FemaleBasicInfoState>) => {
    setBasicInfo((prev) => {
      const next = { ...prev, ...partial };
      if (user?.id) {
        saveOnboardingStepData(user.id, user.accessToken || '', {
          ...next,
          dateOfBirth: next.dateOfBirth,
          heightCm: next.heightCm,
          weightKg: next.weightKg,
          waistCm: (partial as any).waistCm,
          maritalStatus: next.maritalStatus ? (next.maritalStatus === 'married' ? 'Married' : next.maritalStatus === 'single' ? 'Single' : 'Prefer not to say') : undefined,
          pregnancyStatus: next.pregnancyStatus ? (next.pregnancyStatus === 'currently_pregnant' ? 'Currently Pregnant' : next.pregnancyStatus === 'not_pregnant' ? 'Not Pregnant' : next.pregnancyStatus) : undefined,
        }).catch((e) => console.warn('[FemaleOnboarding] save error:', e));
      }
      return next;
    });
  }, [user?.id, user?.accessToken]);

  const updateCycleHealth = useCallback((partial: Partial<FemaleCycleHealthState>) => {
    setCycleHealth((prev) => {
      const next = { ...prev, ...partial };
      if (user?.id) {
        saveOnboardingStepData(user.id, user.accessToken || '', {
          ...next,
          cycleLength: next.cycleLength ? String(next.cycleLength) : undefined,
          periodDuration: next.periodDuration || undefined,
          lastPeriodDate: next.lastPeriodDate,
          periodRegularity: next.regularity,
        }).catch((e) => console.warn('[FemaleOnboarding] save error:', e));
      }
      return next;
    });
  }, [user?.id, user?.accessToken]);

  const updateSymptoms = useCallback((newSymptoms: string[]) => {
    setSymptoms(newSymptoms);
    setSymptomsConfirmed(true);
    if (user?.id) {
      saveOnboardingStepData(user.id, user.accessToken || '', {
        commonSymptoms: newSymptoms,
        symptomsConfirmed: true,
      }).catch((e) => console.warn('[FemaleOnboarding] save error:', e));
    }
  }, [user?.id, user?.accessToken]);

  const updateLifestyle = useCallback((partial: Partial<FemaleLifestyleState>) => {
    setLifestyle((prev) => {
      const next = { ...prev, ...partial };
      if (user?.id) {
        saveOnboardingStepData(user.id, user.accessToken || '', {
          ...next,
          sleepHours: next.sleepHours || undefined,
          fastFoodIntake: next.fastFoodIntake || undefined,
          regularExercise: next.exerciseFrequency ? next.exerciseFrequency !== 'none' : undefined,
        }).catch((e) => console.warn('[FemaleOnboarding] save error:', e));
      }
      return next;
    });
  }, [user?.id, user?.accessToken]);

  const saveAndCompleteOnboarding = useCallback(
    async (finalSummary?: Record<string, any>): Promise<boolean> => {
      if (!user?.id || !user.accessToken) return false;
      return completeOnboardingInDb(user.id, user.accessToken || '', {
        pathway: 'female_pcos',
        gender: 'female',
        ...finalSummary,
      });
    },
    [user?.id, user?.accessToken]
  );

  return (
    <FemaleOnboardingContext.Provider
      value={{
        basicInfo: accountChanged ? DEFAULT_BASIC_INFO : basicInfo,
        updateBasicInfo,
        cycleHealth: accountChanged ? DEFAULT_CYCLE_HEALTH : cycleHealth,
        updateCycleHealth,
        symptoms: accountChanged ? [] : symptoms,
        symptomsConfirmed: accountChanged ? false : symptomsConfirmed,
        updateSymptoms,
        lifestyle: accountChanged ? DEFAULT_LIFESTYLE : lifestyle,
        updateLifestyle,
        activeAssessment: accountChanged ? null : activeAssessment,
        setActiveAssessment,
        isLoadingAssessment: accountChanged ? false : isLoadingAssessment,
        setIsLoadingAssessment,
        assessmentError: accountChanged ? null : assessmentError,
        setAssessmentError,
        resetOnboarding,
        lastActiveScreeningRoute: accountChanged ? '/female-basic-info' : lastActiveScreeningRoute,
        setLastActiveScreeningRoute,
        saveAndCompleteOnboarding,
      }}
    >
      {children}
    </FemaleOnboardingContext.Provider>
  );
};

export function useFemaleOnboarding(): FemaleOnboardingContextValue {
  const context = useContext(FemaleOnboardingContext);
  if (!context) {
    throw new Error('useFemaleOnboarding must be used within a FemaleOnboardingProvider');
  }
  return context;
}

