import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, ReactNode } from 'react';
import { Alert } from 'react-native';
import { createMutationQueue } from '../utils/mutationQueue';
import { useAuth } from '../features/authentication';
import {
  fetchUserProfileFromDb,
  updateUserProfileInDb,
  fetchVerifiedDoctorsFromBackend,
  fetchCycleRecordsFromDb,
  fetchTodayWaterLogsFromDb,
  fetchMedicationsFromDb,
  fetchAppointmentsFromDb,
  fetchCareCircleFromDb,
  fetchMedicalReportsFromDb,
} from '../services/userService';
import {
  profileService,
  trackingService,
  assessmentService,
  medicationService,
  measurementService,
  appointmentService,
  careCircleService,
  reportService,
  nutritionService,
  notificationService,
  MobileNotificationItem,
  ProgressiveAssessment,
  formatShapFactorForPatient,
  formatAssessmentDate,
  resolveRiskBand,
  resolveAssessmentPathway,
  resolveUserProfilePathway,
  MALE_LOWER_CUTOFF,
  FEMALE_LOWER_CUTOFF,
  getFeatureIconName,
  CycleRecord,
  SymptomRecord,
  LogCycleInput,
  LogSymptomInput,
  FitnessLog,
  DoseLogEntity,
  MetricObservation,
  calculateAuthoritativeBmi,
  getBmiCategory,
  longitudinalService,
  MetricTrendSummary,
  TimeRangeOption,
} from '../services';


// ============================================================================
// TYPES
// ============================================================================

export type HealthPathway = 'female' | 'female_pcos' | 'male' | 'male_hypogonadism' | 'unresolved';

export interface ScreeningFactor {
  id: string;
  featureKey?: string;
  name: string;
  humanLabel?: string;
  patientLabel?: string;
  patientValue?: string;
  impactScore?: number;
  impactPercent: number;
  explanationSharePercent?: number;
  relativeInfluence?: number;
  direction: 'increases_risk' | 'decreases_risk' | 'neutral';
  explanation: string;
  patientExplanation?: string;
  iconName: string;
}

export interface ScreeningAssessmentState {
  assessmentId?: string;
  patientId?: string;
  module?: string;
  probability?: number | null;
  probabilityPercent: number;
  threshold?: number;
  riskBand: 'Lower Risk' | 'Intermediate Risk' | 'Higher Risk' | string;
  riskCategory: 'lower' | 'intermediate' | 'higher' | 'insufficient_data';
  tier: number;
  tierStatus: string;
  lastAssessedDate: string;
  createdAt?: string;
  summaryText?: string;
  topFactors: ScreeningFactor[];
  allFactors: ScreeningFactor[];
  isNonDiagnostic: boolean;
  disclaimer?: string;
  modelName?: string;
  title?: string;
  unavailableReason?: string;
  guidelineNotice?: string;
  clinicalRecommendations?: string[];
}

export interface CycleTrackingState {
  currentCycleDay: number;
  cycleLength: number;
  periodDuration: number;
  lastPeriodStartDate: string;
  nextPeriodDaysRemaining: number;
  nextPeriodExpectedDate: string;
  fertileWindowStart: string;
  fertileWindowEnd: string;
  phase: 'Menstrual Phase' | 'Follicular Phase' | 'Ovulation Window' | 'Luteal Phase';
  regularity: 'regular' | 'irregular' | 'not_sure';
  flow: 'Light' | 'Moderate' | 'Heavy';
  missedPeriodsPerYear: '0' | '1-2' | '3+';
  notes: string;
}

export interface SymptomLogEntry {
  id: string;
  name: string;
  category: 'physical' | 'menstrual' | 'other';
  selected: boolean;
  intensity?: 'Mild' | 'Moderate' | 'Severe';
}

export interface SymptomCheckInState {
  loggedToday: boolean;
  lastUpdatedTime: string;
  symptoms: SymptomLogEntry[];
  intensity: 'Mild' | 'Moderate' | 'Severe';
  notes: string;
}

export interface MealItem {
  id: string;
  name: string;
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  description: string;
  calories: number | null;
  proteinGrams: number | null;
  carbsGrams?: number | null;
  fatGrams?: number | null;
  loggedAt?: string;
  time: string;
  imageUrl?: string;
}

export interface NutritionState {
  caloriesConsumed: number;
  calorieTarget: number;
  proteinConsumed: number;
  proteinTarget: number;
  carbsConsumed: number;
  carbsTarget: number;
  fatsConsumed: number;
  fatsTarget: number;
  meals: MealItem[];
  cuisineFilter: 'South Asian' | 'Vegetarian' | 'Low-cost';
}

export interface WaterLogEntry {
  id: string;
  time: string;
  amountMl: number;
}

export interface WaterState {
  consumedLiters: number;
  targetLiters: number;
  logs: WaterLogEntry[];
}

export interface MovementState {
  todayActivityMinutes: number;
  targetMinutes: number;
  todaySteps: number;
  weeklyMinutes: { day: string; minutes: number }[];
  currentGoalText: string;
}

export interface MedicationItem {
  id: string;
  name: string;
  dosage: string;
  dose?: string;
  unit?: string;
  scheduledTime: string;
  scheduledTimes?: string[];
  frequency?: string;
  startDate?: string;
  endDate?: string | null;
  instructions: string;
  notes?: string;
  status: 'pending' | 'taken' | 'skipped' | 'snoozed';
  isActive?: boolean;
  pathway: 'female' | 'male' | 'all';
}

export interface AppointmentItem {
  id: string;
  doctorId: string;
  doctorName: string;
  doctorPhoto?: string;
  specialty: string;
  clinicOrHospital: string;
  date: string;
  time: string;
  location: string;
  visitType: 'In-person' | 'Online Consultation';
  status: 'Upcoming' | 'Completed' | 'Cancelled';
  appointmentType?: 'consultation' | 'follow_up' | 'lab_review' | 'routine_check' | 'other';
  reason?: string;
  patientNotes?: string;
  durationMinutes?: number;
}

export interface SpecialistDoctor {
  id: string;
  name: string;
  specialty: string;
  pathway: 'female' | 'male';
  hospital: string;
  experienceYears: number;
  patientsCount: number;
  rating: number;
  photoUrl?: string;
  areasOfExpertise: string[];
  about: string;
  isAvailableToday: boolean;
}

export interface CareCircleMember {
  id: string;
  name: string;
  role: 'Doctor' | 'Family Member' | 'Trusted Contact';
  relationship?: string;
  accessLevel: 'Full Access' | 'View Only' | 'Clinical Summary Only' | string;
  photoUrl?: string;
  email?: string;
  verified?: boolean;
  permissions?: Record<string, boolean>;
  status?: 'pending' | 'active' | 'revoked';
}

export interface ReportItem {
  id: string;
  title: string;
  date: string;
  type: 'Screening' | 'Lab' | 'Clinical Summary';
  status: 'Completed' | 'Uploaded' | 'Generated';
  tags?: string[];
  pdfUrl?: string;
}

export interface PendingOcrReport {
  id?: string;
  title: string;
  fileName?: string;
  fileUri?: string;
  mimeType?: string;
  results: {
    id?: string;
    testName: string;
    category?: string;
    value: string;
    unit: string;
    referenceRange: string;
    status?: string;
    confidence?: number;
    requiresReview?: boolean;
  }[];
  rawSnippet?: string;
  requiresReview?: boolean;
  disclaimer?: string;
}

export interface ClinicalLabRow {
  id: string;
  testName: string;
  category: 'Hormones' | 'Metabolic' | 'Other' | string;
  value: string;
  unit: string;
  referenceRange: string;
  status: 'Normal' | 'High' | 'Low' | 'Needs Review';
  source?: 'extracted' | 'user_edited' | 'manual' | string;
  confidence?: number;
  userVerified?: boolean;
}

export interface UserProfileState {
  fullName: string;
  email: string;
  dateOfBirth: string;
  age: number;
  heightCm: number;
  weightKg: number;
  waistCm: number;
  hipCm?: number;
  gender?: string;
  pathway?: HealthPathway | null;
  isOnboarded?: boolean;
  bloodType?: string;
  maritalStatus: 'Single' | 'Married' | 'Prefer not to say';
  pregnancyStatus: 'Not Pregnant' | 'Currently Pregnant' | 'Trying to Conceive' | 'Prefer not to say';
  emergencyContactName: string;
  emergencyContactPhone: string;
  emergencyContactRelationship: string;
  profilePhotoUrl?: string;
  cycleLength?: string;
  periodDuration?: number;
  lastPeriodDate?: string;
  periodRegularity?: string;
  commonSymptoms?: string[];
  sleepHours?: number;
  fastFoodIntake?: string;
  regularExercise?: boolean;
  activityLevel?: string;
}

export interface NotificationSettingsState {
  medicationDue: boolean;
  periodPredicted: boolean;
  labUploadProcessed: boolean;
  appointmentTomorrow: boolean;
  screeningFollowUp: boolean;
  newRecommendation: boolean;
  appUpdates: boolean;
  marketingUpdates: boolean;
}

// ============================================================================
// CONTEXT VALUE INTERFACE
// ============================================================================

export interface RealtimeHealthStoreValue {
  // Pathway
  pathway: HealthPathway;
  isFemale: boolean;
  switchPathway: (p: HealthPathway) => void;

  // Profile & BMI
  profile: UserProfileState;
  bmi: number;
  bmiCategory: string;
  profileCompletionPercent: number;
  updateProfile: (partial: Partial<UserProfileState>) => Promise<boolean>;
  updateProfileMetrics: (weightKg: number, heightCm: number) => void;

  // Screening & Longitudinal
  screening: ScreeningAssessmentState;
  assessmentHistory: ProgressiveAssessment[];
  updateScreeningAssessment: (assessment: Partial<ScreeningAssessmentState>) => void;
  refreshAssessment: () => Promise<void>;
  loadAssessmentHistory: (pathwayOverride?: HealthPathway) => Promise<ProgressiveAssessment[]>;
  deleteAssessmentRecord: (assessmentId: string) => Promise<boolean>;
  getLongitudinalTrend: (metricKey: string, timeRange?: TimeRangeOption) => Promise<MetricTrendSummary | null>;

  // Cycle (Female)
  cycle: CycleTrackingState;
  cycleHistory: CycleRecord[];
  isLoadingCycle: boolean;
  cycleError: string | null;
  loadCycleData: () => Promise<void>;
  updateCycle: (partial: Partial<CycleTrackingState>) => void;
  logPeriodStart: (dateString: string, flow?: 'Light' | 'Moderate' | 'Heavy') => void;
  logCycleEntry: (input: LogCycleInput) => Promise<boolean>;
  deleteCycleEntry: (recordId: string) => Promise<boolean>;

  // Symptoms
  symptoms: SymptomCheckInState;
  symptomHistory: SymptomRecord[];
  isLoadingSymptoms: boolean;
  symptomError: string | null;
  loadSymptoms: () => Promise<void>;
  toggleSymptom: (symptomId: string) => void;
  setSymptomIntensity: (intensity: 'Mild' | 'Moderate' | 'Severe') => void;
  addCustomSymptom: (name: string, category?: 'physical' | 'menstrual' | 'other') => void;
  saveSymptomCheckIn: (notesOrInput?: string | { notes?: string; intensity?: 'Mild' | 'Moderate' | 'Severe'; cycleDay?: number; date?: string; symptomIds?: string[] }) => Promise<boolean>;
  deleteSymptomLog: (recordId: string) => Promise<boolean>;

  // Nutrition
  nutrition: NutritionState;
  isLoadingNutrition: boolean;
  nutritionError: string | null;
  loadNutritionData: (date?: string) => Promise<void>;
  addMeal: (meal: Omit<MealItem, 'id'>) => Promise<boolean>;
  deleteMeal: (id: string) => Promise<boolean>;
  removeMeal: (id: string) => Promise<boolean>;
  setCuisineFilter: (filter: 'South Asian' | 'Vegetarian' | 'Low-cost') => void;

  // Water
  water: WaterState;
  isLoadingWater: boolean;
  waterError: string | null;
  loadWaterData: () => Promise<void>;
  addWaterMl: (amountMl: number) => Promise<boolean>;
  deleteWaterLog: (id: string) => Promise<boolean>;
  resetWater: () => Promise<boolean>;

  // Movement
  movement: MovementState;
  movementLogs: FitnessLog[];
  isLoadingMovement: boolean;
  movementError: string | null;
  loadMovementData: () => Promise<void>;
  logActivity: (minutes: number, steps?: number, activityName?: string, activityType?: string) => Promise<boolean>;
  deleteActivityLog: (id: string) => Promise<boolean>;

  // Medications
  medications: MedicationItem[];
  medicationHistory: DoseLogEntity[];
  isLoadingMedications: boolean;
  medicationError: string | null;
  loadMedications: () => Promise<void>;
  loadMedicationHistory: () => Promise<void>;
  markMedicationStatus: (id: string, status: 'pending' | 'taken' | 'skipped' | 'snoozed', notes?: string) => Promise<boolean>;
  addMedication: (med: Omit<MedicationItem, 'id'>) => Promise<boolean>;
  deleteMedication: (id: string) => Promise<boolean>;

  // Measurements & Metric Observations
  measurementObservations: MetricObservation[];
  isLoadingMeasurements: boolean;
  measurementError: string | null;
  loadMeasurementObservations: (metricKey?: string) => Promise<void>;
  logMeasurement: (input: { weightKg?: number; heightCm?: number; waistCm?: number; observedAt?: string }) => Promise<boolean>;

  // Appointments & Specialists
  appointments: AppointmentItem[];
  specialists: SpecialistDoctor[];
  isLoadingAppointments: boolean;
  appointmentError: string | null;
  loadAppointments: () => Promise<void>;
  bookAppointment: (appointment: Omit<AppointmentItem, 'id' | 'status'>) => Promise<boolean> | void;
  rescheduleAppointment: (id: string, date: string, time: string) => Promise<boolean> | void;
  cancelAppointment: (id: string) => Promise<boolean> | void;

  // Care Circle
  careCircle: CareCircleMember[];
  isLoadingCareCircle: boolean;
  careCircleError: string | null;
  loadCareCircle: () => Promise<void>;
  addCareCircleMember: (member: CareCircleMember) => Promise<boolean> | void;
  removeCareCircleMember: (id: string) => Promise<boolean> | void;
  addToCareCircle: (member: Omit<CareCircleMember, 'id'>) => Promise<boolean> | void;
  removeFromCareCircle: (id: string) => Promise<boolean> | void;
  updateCareCirclePermissions: (memberId: string, permissionsOrAccessLevel: any) => Promise<boolean>;

  // Reports & Labs
  reports: ReportItem[];
  isLoadingReports: boolean;
  reportError: string | null;
  loadReports: () => Promise<void>;
  verifiedLabs: ClinicalLabRow[];
  loadVerifiedLabs: () => Promise<void>;
  pendingOcrReport: PendingOcrReport | null;
  setPendingOcrReport: (report: PendingOcrReport | null) => void;
  updateVerifiedLab: (id: string, value: string) => void;
  confirmVerifiedLabs: (labs: ClinicalLabRow[], reportId?: string) => Promise<string>;
  saveReport: (input: any) => Promise<ReportItem | null>;
  deleteReport: (reportId: string) => Promise<boolean>;

  // Notifications
  notifications: NotificationSettingsState;
  updateNotificationSetting: (key: keyof NotificationSettingsState, value: boolean) => void;
  notificationList: MobileNotificationItem[];
  isLoadingNotifications: boolean;
  notificationError: string | null;
  loadNotifications: () => Promise<void>;
  markNotificationAsRead: (id: string) => Promise<boolean>;
  markAllNotificationsAsRead: () => Promise<boolean>;

  // Cross-user isolation reset
  resetHealthState: () => void;
}

const HealthContext = createContext<RealtimeHealthStoreValue | undefined>(undefined);

// ============================================================================
// CLEAN AUTHENTICATED USER INITIAL DEFAULTS (NO HARDCODED DEMO DATA)
// ============================================================================

const EMPTY_PROFILE: UserProfileState = {
  fullName: '',
  email: '',
  dateOfBirth: '',
  age: 0,
  heightCm: 0,
  weightKg: 0,
  waistCm: 0,
  maritalStatus: 'Prefer not to say',
  pregnancyStatus: 'Prefer not to say',
  emergencyContactName: '',
  emergencyContactPhone: '',
  emergencyContactRelationship: '',
  isOnboarded: false,
  pathway: null,
  gender: '',
};

const EMPTY_SCREENING: ScreeningAssessmentState = {
  probabilityPercent: 0,
  riskBand: 'Lower Risk',
  riskCategory: 'lower',
  tier: 1,
  tierStatus: 'Not Assessed',
  lastAssessedDate: 'Not yet assessed',
  topFactors: [],
  allFactors: [],
  isNonDiagnostic: true,
};

const EMPTY_CYCLE: CycleTrackingState = {
  currentCycleDay: 0,
  cycleLength: 28,
  periodDuration: 5,
  lastPeriodStartDate: '',
  nextPeriodDaysRemaining: 0,
  nextPeriodExpectedDate: '',
  fertileWindowStart: '',
  fertileWindowEnd: '',
  phase: 'Menstrual Phase',
  regularity: 'regular',
  flow: 'Moderate',
  missedPeriodsPerYear: '0',
  notes: '',
};

const DEFAULT_SYMPTOM_LIST: SymptomLogEntry[] = [
  { id: 'acne', name: 'Acne', category: 'physical', selected: false },
  { id: 'hair_growth', name: 'Excess hair growth', category: 'physical', selected: false },
  { id: 'hair_loss', name: 'Hair thinning / loss', category: 'physical', selected: false },
  { id: 'bloating', name: 'Bloating', category: 'other', selected: false },
  { id: 'mood', name: 'Mood swings', category: 'other', selected: false },
  { id: 'cramps', name: 'Pelvic cramps', category: 'menstrual', selected: false },
  { id: 'fatigue', name: 'Fatigue / low stamina', category: 'other', selected: false },
  { id: 'skin_darkening', name: 'Skin darkening (Acanthosis)', category: 'physical', selected: false },
  { id: 'irregular_periods', name: 'Irregular cycles', category: 'menstrual', selected: false },
];

const EMPTY_SYMPTOMS: SymptomCheckInState = {
  loggedToday: false,
  lastUpdatedTime: 'Not logged today',
  intensity: 'Mild',
  notes: '',
  symptoms: DEFAULT_SYMPTOM_LIST,
};

const EMPTY_WATER: WaterState = {
  consumedLiters: 0,
  targetLiters: 2.5,
  logs: [],
};

const EMPTY_MOVEMENT: MovementState = {
  todayActivityMinutes: 0,
  targetMinutes: 60,
  todaySteps: 0,
  weeklyMinutes: [
    { day: 'Mon', minutes: 0 },
    { day: 'Tue', minutes: 0 },
    { day: 'Wed', minutes: 0 },
    { day: 'Thu', minutes: 0 },
    { day: 'Fri', minutes: 0 },
    { day: 'Sat', minutes: 0 },
    { day: 'Sun', minutes: 0 },
  ],
  currentGoalText: 'Daily activity goal',
};

const EMPTY_NUTRITION: NutritionState = {
  caloriesConsumed: 0,
  calorieTarget: 1800,
  proteinConsumed: 0,
  proteinTarget: 90,
  carbsConsumed: 0,
  carbsTarget: 180,
  fatsConsumed: 0,
  fatsTarget: 55,
  meals: [],
  cuisineFilter: 'South Asian',
};

const DEFAULT_NOTIFICATIONS: NotificationSettingsState = {
  medicationDue: true,
  periodPredicted: true,
  labUploadProcessed: true,
  appointmentTomorrow: true,
  screeningFollowUp: true,
  newRecommendation: true,
  appUpdates: false,
  marketingUpdates: false,
};

function computeWeeklyMinutes(logs: FitnessLog[]): { day: string; minutes: number }[] {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const now = new Date();
  const dayOfWeek = (now.getDay() + 6) % 7; // 0 for Mon, 6 for Sun
  const monday = new Date(now);
  monday.setDate(now.getDate() - dayOfWeek);
  monday.setHours(0, 0, 0, 0);

  const dayTotals: Record<string, number> = {
    Mon: 0, Tue: 0, Wed: 0, Thu: 0, Fri: 0, Sat: 0, Sun: 0,
  };

  logs.forEach((log) => {
    if (!log.occurredAt) return;
    const logDate = new Date(log.occurredAt + 'T00:00:00');
    const diffDays = Math.floor((logDate.getTime() - monday.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays >= 0 && diffDays < 7) {
      const dayName = days[diffDays];
      dayTotals[dayName] = (dayTotals[dayName] || 0) + (Number(log.durationMinutes) || 0);
    }
  });

  return days.map((day) => ({ day, minutes: dayTotals[day] || 0 }));
}

// ============================================================================
// PROVIDER COMPONENT — SCOPED TO AUTHENTICATED USER
// ============================================================================

export const RealtimeHealthStoreProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user, isAuthenticated } = useAuth();
  const trackingAccount = useRef(user?.id);
  trackingAccount.current = user?.id;

  const [pathway, setPathway] = useState<HealthPathway>('unresolved');
  const [profile, setProfile] = useState<UserProfileState>(EMPTY_PROFILE);
  const [screening, setScreening] = useState<ScreeningAssessmentState>(EMPTY_SCREENING);
  const [assessmentHistory, setAssessmentHistory] = useState<ProgressiveAssessment[]>([]);
  const [cycle, setCycle] = useState<CycleTrackingState>(EMPTY_CYCLE);
  const [cycleHistory, setCycleHistory] = useState<CycleRecord[]>([]);
  const [isLoadingCycle, setIsLoadingCycle] = useState<boolean>(false);
  const [cycleError, setCycleError] = useState<string | null>(null);

  const [symptoms, setSymptoms] = useState<SymptomCheckInState>(EMPTY_SYMPTOMS);
  const [symptomHistory, setSymptomHistory] = useState<SymptomRecord[]>([]);
  const [isLoadingSymptoms, setIsLoadingSymptoms] = useState<boolean>(false);
  const [symptomError, setSymptomError] = useState<string | null>(null);

  const [meals, setMeals] = useState<MealItem[]>([]);
  const [cuisineFilter, setCuisineFilter] = useState<'South Asian' | 'Vegetarian' | 'Low-cost'>('South Asian');
  const [isLoadingNutrition, setIsLoadingNutrition] = useState<boolean>(false);
  const [nutritionError, setNutritionError] = useState<string | null>(null);

  const [waterLogs, setWaterLogs] = useState<WaterLogEntry[]>([]);
  const [isLoadingWater, setIsLoadingWater] = useState<boolean>(false);
  const [waterError, setWaterError] = useState<string | null>(null);

  const [movementMinutes, setMovementMinutes] = useState<number>(0);
  const [movementSteps, setMovementSteps] = useState<number>(0);
  const [movementLogs, setMovementLogs] = useState<FitnessLog[]>([]);
  const [weeklyMovementMinutes, setWeeklyMovementMinutes] = useState<{ day: string; minutes: number }[]>([
    { day: 'Mon', minutes: 0 },
    { day: 'Tue', minutes: 0 },
    { day: 'Wed', minutes: 0 },
    { day: 'Thu', minutes: 0 },
    { day: 'Fri', minutes: 0 },
    { day: 'Sat', minutes: 0 },
    { day: 'Sun', minutes: 0 },
  ]);
  const [isLoadingMovement, setIsLoadingMovement] = useState<boolean>(false);
  const [movementError, setMovementError] = useState<string | null>(null);

  const [medications, setMedications] = useState<MedicationItem[]>([]);
  const [medicationHistory, setMedicationHistory] = useState<DoseLogEntity[]>([]);
  const [isLoadingMedications, setIsLoadingMedications] = useState<boolean>(false);
  const [medicationError, setMedicationError] = useState<string | null>(null);

  const [measurementObservations, setMeasurementObservations] = useState<MetricObservation[]>([]);
  const [isLoadingMeasurements, setIsLoadingMeasurements] = useState<boolean>(false);
  const [measurementError, setMeasurementError] = useState<string | null>(null);

  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [specialists, setSpecialists] = useState<SpecialistDoctor[]>([]);
  const [isLoadingAppointments, setIsLoadingAppointments] = useState<boolean>(false);
  const [appointmentError, setAppointmentError] = useState<string | null>(null);

  const [careCircle, setCareCircle] = useState<CareCircleMember[]>([]);
  const [isLoadingCareCircle, setIsLoadingCareCircle] = useState<boolean>(false);
  const [careCircleError, setCareCircleError] = useState<string | null>(null);

  const [reports, setReports] = useState<ReportItem[]>([]);
  const [isLoadingReports, setIsLoadingReports] = useState<boolean>(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [pendingOcrReport, setPendingOcrReport] = useState<PendingOcrReport | null>(null);
  const [verifiedLabs, setVerifiedLabs] = useState<ClinicalLabRow[]>([]);
  const [notifications, setNotifications] = useState<NotificationSettingsState>(DEFAULT_NOTIFICATIONS);
  const [notificationList, setNotificationList] = useState<MobileNotificationItem[]>([]);
  const [isLoadingNotifications, setIsLoadingNotifications] = useState<boolean>(false);
  const [notificationError, setNotificationError] = useState<string | null>(null);

  const resetHealthState = useCallback(() => {
    setProfile(EMPTY_PROFILE);
    setScreening(EMPTY_SCREENING);
    setAssessmentHistory([]);
    setCycle(EMPTY_CYCLE);
    setCycleHistory([]);
    setIsLoadingCycle(false);
    setCycleError(null);

    setSymptoms(EMPTY_SYMPTOMS);
    setSymptomHistory([]);
    setIsLoadingSymptoms(false);
    setSymptomError(null);

    setMeals([]);
    setIsLoadingNutrition(false);
    setNutritionError(null);

    setWaterLogs([]);
    setIsLoadingWater(false);
    setWaterError(null);

    setMovementMinutes(0);
    setMovementSteps(0);
    setMovementLogs([]);
    setWeeklyMovementMinutes([
      { day: 'Mon', minutes: 0 },
      { day: 'Tue', minutes: 0 },
      { day: 'Wed', minutes: 0 },
      { day: 'Thu', minutes: 0 },
      { day: 'Fri', minutes: 0 },
      { day: 'Sat', minutes: 0 },
      { day: 'Sun', minutes: 0 },
    ]);
    setIsLoadingMovement(false);
    setMovementError(null);

    setMedications([]);
    setMedicationHistory([]);
    setIsLoadingMedications(false);
    setMedicationError(null);

    setMeasurementObservations([]);
    setIsLoadingMeasurements(false);
    setMeasurementError(null);

    setAppointments([]);
    setSpecialists([]);
    setIsLoadingAppointments(false);
    setAppointmentError(null);

    setCareCircle([]);
    setIsLoadingCareCircle(false);
    setCareCircleError(null);

    setReports([]);
    setIsLoadingReports(false);
    setReportError(null);
    setPendingOcrReport(null);
    setVerifiedLabs([]);
    setNotificationList([]);
    setIsLoadingNotifications(false);
    setNotificationError(null);
  }, []);

  const lastLoadedUserIdRef = useRef<string | null>(null);

  // Synchronize store when authenticated user changes or logs out
  useEffect(() => {
    let isCurrent = true;

    if (!user || !isAuthenticated) {
      // User is logged out — reset all states immediately to guarantee zero cross-user leakage
      lastLoadedUserIdRef.current = null;
      resetHealthState();
      return;
    }

    const currentUserId = user.id;

    const isNewOrSwitchedUser = lastLoadedUserIdRef.current !== currentUserId;
    // Detect user switch: purge User A state before loading User B
    if (lastLoadedUserIdRef.current && lastLoadedUserIdRef.current !== currentUserId) {
      resetHealthState();
    }
    lastLoadedUserIdRef.current = currentUserId;

    // Resolve canonical pathway safely from user profile or auth metadata
    // DO NOT default unresolved or unknown pathways to female!
    const resolvedCanonicalPathway = resolveUserProfilePathway(user);
    const initialPathway: HealthPathway = resolvedCanonicalPathway === 'male_hypogonadism'
      ? 'male'
      : resolvedCanonicalPathway === 'female_pcos'
      ? 'female'
      : 'unresolved';
    setPathway(initialPathway);

    // Seed profile baseline immediately with verified auth claims (only on user change)
    if (isNewOrSwitchedUser) {
      setProfile({
        ...EMPTY_PROFILE,
        fullName: user.fullName || '',
        email: user.email || '',
      });
    }

    const token = user.accessToken;

    async function loadAuthenticatedData() {
      // 1. Fetch verified doctors from Django (only when pathway is resolved)
      if (resolvedCanonicalPathway) {
        fetchVerifiedDoctorsFromBackend(initialPathway).then((docs) => {
          if (isCurrent && docs && docs.length > 0) {
            setSpecialists(docs);
          }
        });
      }

      if (!token) return;

      try {
        // 2. Fetch user-owned private records in parallel
        const [
          dbProfile,
          assessmentData,
          assessmentHistoryData,
          cycleData,
          waterData,
          medsList,
          aptsList,
          circleList,
          reportsList,
          verifiedLabsRes,
          notifPrefs,
          notifListRes,
          recentSymptoms,
          fitnessLogs,
          foodLogsRes,
          cycleHistRes,
          fitnessHistory,
          medHistoryRes,
          measurementsRes,
        ] = await Promise.all([
          fetchUserProfileFromDb(currentUserId, token),
          resolvedCanonicalPathway
            ? assessmentService.fetchActiveScreeningAssessment(currentUserId, resolvedCanonicalPathway)
            : Promise.resolve(null),
          resolvedCanonicalPathway
            ? assessmentService.fetchAssessmentHistory(currentUserId, resolvedCanonicalPathway)
            : Promise.resolve([]),
          resolvedCanonicalPathway === 'female_pcos'
            ? fetchCycleRecordsFromDb(currentUserId, token)
            : Promise.resolve([]),
          fetchTodayWaterLogsFromDb(currentUserId, token),
          fetchMedicationsFromDb(currentUserId, token),
          fetchAppointmentsFromDb(currentUserId, token),
          fetchCareCircleFromDb(currentUserId, token),
          fetchMedicalReportsFromDb(currentUserId, token),
          reportService.getVerifiedLabs(currentUserId, token),
          notificationService.getPreferences(token, currentUserId),
          notificationService.getNotifications(token, currentUserId, initialPathway),
          trackingService.getRecentSymptoms(currentUserId, token, 50),
          trackingService.getTodayFitnessLogs(currentUserId, token),
          nutritionService.getFoodLogs(currentUserId, token),
          trackingService.getCycleHistory(currentUserId, token, 12),
          trackingService.getFitnessHistory(currentUserId, token, 60),
          medicationService.getMedicationHistory(currentUserId, token, 50),
          measurementService.getObservations(currentUserId, token, undefined, 50),
        ]);

        if (!isCurrent) return;

        if (dbProfile) {
          if (dbProfile.pathway && dbProfile.pathway !== pathway) {
            setPathway(dbProfile.pathway as HealthPathway);
          }
          setProfile((prev) => ({
            ...prev,
            ...dbProfile,
            fullName: dbProfile.fullName || prev.fullName,
            email: dbProfile.email || prev.email,
          }));
        }

        if (assessmentData) {
          const rawExps =
            Array.isArray(assessmentData.explanations) && assessmentData.explanations.length > 0
              ? assessmentData.explanations
              : assessmentData.shap_explanation?.factors || [];
          const normalizedFactors: ScreeningFactor[] = rawExps.map((exp: any, idx: number) => {
            const pf = formatShapFactorForPatient(exp, idx);
            return {
              id: pf.feature_key || `factor_${idx}`,
              featureKey: pf.feature_key,
              name: pf.feature_name,
              humanLabel: pf.human_label,
              patientLabel: pf.patient_label,
              patientValue: pf.patient_value,
              impactScore: pf.impact_score,
              impactPercent: pf.explanation_share_percent || Math.round(Math.abs(pf.impact_score || 0) * 100) || 10,
              explanationSharePercent: pf.explanation_share_percent,
              relativeInfluence: pf.relative_influence,
              direction: pf.direction as any,
              explanation: pf.patient_explanation || pf.description || '',
              patientExplanation: pf.patient_explanation,
              iconName: pf.iconName || getFeatureIconName(pf.feature_key),
            };
          });

          const probVal = typeof assessmentData.probability === 'number' ? assessmentData.probability : null;
          const probPct = assessmentData.probability_percent ?? (probVal === null ? 0 : Math.round(probVal * 100));
          const riskCat = (assessmentData.risk_category || (probVal === null ? 'insufficient_data' : 'lower')) as any;
          const effectiveModule = resolveAssessmentPathway(assessmentData.module) || resolvedCanonicalPathway;
          const isMaleAssessment = effectiveModule === 'male_hypogonadism';
          const band = resolveRiskBand(
            probVal,
            riskCat,
            assessmentData.threshold,
            isMaleAssessment ? MALE_LOWER_CUTOFF : FEMALE_LOWER_CUTOFF,
            effectiveModule,
            assessmentData.summary_text
          );

          setScreening((prev) => ({
            ...prev,
            assessmentId: assessmentData.id || assessmentData.assessment_id,
            patientId: assessmentData.patient_id || currentUserId,
            module: effectiveModule || undefined,
            probability: probVal,
            probabilityPercent: probPct,
            threshold: assessmentData.threshold,
            riskBand: assessmentData.risk_label || band.label,
            riskCategory: band.category,
            tier: assessmentData.assessment_level === 'tier_1_2_3' ? 3 : assessmentData.assessment_level === 'tier_1_2' ? 2 : 1,
            tierStatus: assessmentData.assessment_level ? `Tier ${assessmentData.assessment_level === 'tier_1_2_3' ? 3 : assessmentData.assessment_level === 'tier_1_2' ? 2 : 1} Complete` : 'Tier 1 Complete',
            lastAssessedDate: formatAssessmentDate(assessmentData.created_at) || 'Recent Assessment',
            createdAt: assessmentData.created_at,
            summaryText: assessmentData.summary_text || band.summaryText,
            disclaimer: assessmentData.disclaimer || (isMaleAssessment
              ? 'BioPulse AI provides algorithmic screening risk stratification based on clinical guidelines. This is not a formal medical diagnosis.'
              : 'This is not a medical diagnosis. Results are an AI-based risk assessment. Please consult a healthcare professional for a confirmed diagnosis.'),
            modelName: assessmentData.model_name,
            isNonDiagnostic: true,
            topFactors: normalizedFactors.slice(0, 3),
            allFactors: normalizedFactors,
          }));
        }

        if (assessmentHistoryData && assessmentHistoryData.length > 0) {
          setAssessmentHistory(assessmentHistoryData);
        }

        if (cycleHistRes?.data && cycleHistRes.data.length > 0) {
          setCycleHistory(cycleHistRes.data);
          const latestCycle = cycleHistRes.data[0];
          const startMs = new Date(latestCycle.periodStartDate).getTime();
          const todayMs = new Date().setHours(0, 0, 0, 0);
          const diffDays = Math.max(1, Math.floor((todayMs - startMs) / (1000 * 60 * 60 * 24)) + 1);
          const cycleLen = latestCycle.cycleLength || 28;
          setCycle((prev) => ({
            ...prev,
            lastPeriodStartDate: latestCycle.periodStartDate,
            flow: latestCycle.flow || 'Moderate',
            cycleLength: cycleLen,
            currentCycleDay: diffDays <= cycleLen ? diffDays : 1,
            nextPeriodDaysRemaining: Math.max(0, cycleLen - diffDays),
            notes: latestCycle.notes || prev.notes,
          }));
        } else if (cycleData) {
          setCycle((prev) => ({ ...prev, ...cycleData }));
        }

        if (waterData) {
          setWaterLogs(waterData.logs || []);
        }

        if (medsList && medsList.length > 0) {
          setMedications(medsList);
        }

        if (aptsList && aptsList.length > 0) {
          setAppointments(aptsList);
        }

        if (circleList && circleList.length > 0) {
          setCareCircle(circleList);
        }

        if (reportsList && reportsList.length > 0) {
          setReports(reportsList);
        }

        if (verifiedLabsRes?.data && verifiedLabsRes.data.length > 0) {
          setVerifiedLabs(verifiedLabsRes.data);
        }

        if (notifPrefs?.data) {
          setNotifications(notifPrefs.data);
        }

        if (notifListRes?.data && notifListRes.data.length > 0) {
          setNotificationList(notifListRes.data);
        }

        if (recentSymptoms?.data && recentSymptoms.data.length > 0) {
          setSymptomHistory(recentSymptoms.data);
          const symptomMap = new Set(recentSymptoms.data.map((s: any) => s.symptomType));
          const latestOccurred = recentSymptoms.data[0]?.occurredAt;
          setSymptoms((prev) => ({
            ...prev,
            loggedToday: true,
            lastUpdatedTime: latestOccurred ? new Date(latestOccurred).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Today',
            symptoms: prev.symptoms.map((s) => ({
              ...s,
              selected: symptomMap.has(s.id),
            })),
          }));
        }

        if (fitnessLogs?.data && fitnessLogs.data.length > 0) {
          const totalMins = fitnessLogs.data.reduce((acc: number, curr: any) => acc + (Number(curr.durationMinutes) || 0), 0);
          setMovementMinutes(totalMins);
          let totalSteps = 0;
          fitnessLogs.data.forEach((curr: any) => {
            if (curr.notes) {
              const match = String(curr.notes).match(/(\d+)\s*steps/i);
              if (match) totalSteps += parseInt(match[1], 10);
            }
          });
          if (totalSteps > 0) setMovementSteps(totalSteps);
        }

        if (fitnessHistory?.data && fitnessHistory.data.length > 0) {
          setMovementLogs(fitnessHistory.data);
          setWeeklyMovementMinutes(computeWeeklyMinutes(fitnessHistory.data));
        }

        if (foodLogsRes?.data && foodLogsRes.data.length > 0) {
          const parsedMeals: MealItem[] = foodLogsRes.data.map((f: any) => ({
            id: f.id,
            name: f.foodName,
            mealType: (f.mealType?.toLowerCase() || 'lunch') as any,
            description: f.portionDescription || f.foodName,
            calories: f.calories,
            proteinGrams: f.proteinG,
            carbsGrams: f.carbsG,
            fatGrams: f.fatG,
            loggedAt: f.loggedAt,
            time: f.loggedAt ? new Date(f.loggedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '12:00 PM',
          }));
          setMeals(parsedMeals);
        }

        if (medHistoryRes?.data && medHistoryRes.data.length > 0) {
          setMedicationHistory(medHistoryRes.data);
        }

        if (measurementsRes?.data && measurementsRes.data.length > 0) {
          setMeasurementObservations(measurementsRes.data);
        }
      } catch (err) {
        console.warn('[BioPulse HealthStore] Error syncing authenticated health data:', err);
      }
    }

    loadAuthenticatedData();

    return () => {
      isCurrent = false;
    };
  }, [user?.id, user?.accessToken, isAuthenticated, user?.pathway]);


  const isFemale = pathway === 'female' || pathway === 'female_pcos';

  // 1. BMI Calculation
  const bmi = useMemo(() => {
    if (!profile.heightCm || !profile.weightKg) return 0;
    const hM = profile.heightCm / 100;
    return parseFloat((profile.weightKg / (hM * hM)).toFixed(1));
  }, [profile.heightCm, profile.weightKg]);

  const bmiCategory = useMemo(() => {
    if (bmi <= 0) return 'Not recorded';
    if (bmi < 18.5) return 'Underweight';
    if (bmi < 25) return 'Normal';
    if (bmi < 30) return 'Overweight';
    return 'Obese';
  }, [bmi]);

  // 2. Profile Completeness Calculation
  const profileCompletionPercent = useMemo(() => {
    let fields = 0;
    let completed = 0;
    const check = (val: any) => {
      fields++;
      if (val !== undefined && val !== null && String(val).trim().length > 0 && String(val) !== '0') completed++;
    };
    check(profile.fullName);
    check(profile.email);
    check(profile.dateOfBirth);
    check(profile.heightCm);
    check(profile.weightKg);
    check(profile.waistCm);
    check(profile.emergencyContactName);
    check(profile.emergencyContactPhone);
    check(screening.probabilityPercent > 0 ? screening.probabilityPercent : null);
    check(cycle.currentCycleDay > 0 ? cycle.currentCycleDay : null);
    check(symptoms.loggedToday ? true : null);
    check(medications.length > 0 ? true : null);
    return Math.round((completed / fields) * 100);
  }, [profile, screening, cycle, symptoms, medications]);

  // 3. Nutrition Totals
  const nutrition: NutritionState = useMemo(() => {
    const caloriesConsumed = meals.reduce((sum, m) => sum + (m.calories ?? 0), 0);
    const proteinConsumed = meals.reduce((sum, m) => sum + (m.proteinGrams ?? 0), 0);
    const carbsConsumed = Math.round(caloriesConsumed * 0.45 / 4);
    const fatsConsumed = Math.round(caloriesConsumed * 0.28 / 9);

    return {
      caloriesConsumed,
      calorieTarget: isFemale ? 1800 : 2200,
      proteinConsumed,
      proteinTarget: isFemale ? 90 : 120,
      carbsConsumed,
      carbsTarget: isFemale ? 180 : 220,
      fatsConsumed,
      fatsTarget: isFemale ? 55 : 70,
      meals,
      cuisineFilter,
    };
  }, [meals, isFemale, cuisineFilter]);

  // 4. Water Totals
  const water: WaterState = useMemo(() => {
    const totalMl = waterLogs.reduce((sum, item) => sum + item.amountMl, 0);
    const consumedLiters = parseFloat((totalMl / 1000).toFixed(1));
    return {
      consumedLiters,
      targetLiters: isFemale ? 2.5 : 3.0,
      logs: waterLogs,
    };
  }, [waterLogs, isFemale]);

  // 5. Movement Totals
  const movement: MovementState = useMemo(() => {
    return {
      todayActivityMinutes: movementMinutes,
      targetMinutes: 60,
      todaySteps: movementSteps,
      weeklyMinutes: [
        { day: 'Mon', minutes: 0 },
        { day: 'Tue', minutes: 0 },
        { day: 'Wed', minutes: 0 },
        { day: 'Thu', minutes: 0 },
        { day: 'Fri', minutes: 0 },
        { day: 'Sat', minutes: 0 },
        { day: 'Sun', minutes: movementMinutes },
      ],
      currentGoalText: '60 min/day',
    };
  }, [movementMinutes, movementSteps]);

  // ---------------------------------------------------------------------------
  // ACTIONS / MUTATORS (STRICTLY BOUND TO USER)
  // ---------------------------------------------------------------------------

  const mutationOwner = useRef(user?.id);
  mutationOwner.current = user?.id;
  useEffect(() => {
    mutationOwner.current = user?.id;
    return () => { mutationOwner.current = undefined; };
  }, [user?.id]);
  const persistChange = useMemo(() => createMutationQueue(
    () => Boolean(user?.id && mutationOwner.current === user.id),
    message => Alert.alert('Change not saved', message),
  ), [user?.id]);
  const waterEntrySequence = useRef(0);
  const waterLogsRef = useRef(waterLogs);
  waterLogsRef.current = waterLogs;
  const pathwayRequest = useRef(0);
  useEffect(() => () => { pathwayRequest.current++; }, []);

  const switchPathway = useCallback((p: HealthPathway) => {
    const request = ++pathwayRequest.current;
    setPathway(p);
    setScreening(EMPTY_SCREENING);
    setAssessmentHistory([]);
    setSpecialists([]);
    const token = user?.accessToken;
    if (token && user?.id) {
      const canonicalP = resolveAssessmentPathway(p);
      if (canonicalP) {
        const isMaleP = canonicalP === 'male_hypogonadism';
        assessmentService.fetchActiveScreeningAssessment(user.id, canonicalP).then((assessmentData) => {
          if (request !== pathwayRequest.current) return;
          if (assessmentData) {
          const probVal = typeof assessmentData.probability === 'number' ? assessmentData.probability : null;
          const probPct = assessmentData.probability_percent ?? (probVal === null ? 0 : Math.round(probVal * 100));
          const riskCat = (assessmentData.risk_category || (probVal === null ? 'insufficient_data' : 'lower')) as any;
            const band = resolveRiskBand(
              probVal,
              riskCat,
              assessmentData.threshold,
              isMaleP ? MALE_LOWER_CUTOFF : FEMALE_LOWER_CUTOFF,
              canonicalP,
              assessmentData.summary_text
            );
            setScreening((prev) => ({
              ...prev,
              assessmentId: assessmentData.id || assessmentData.assessment_id,
              patientId: assessmentData.patient_id || user.id,
              module: assessmentData.module || canonicalP,
              probability: probVal,
              probabilityPercent: probPct,
              threshold: assessmentData.threshold,
              riskBand: assessmentData.risk_label || band.label,
              riskCategory: band.category,
              tier: assessmentData.assessment_level === 'tier_1_2_3' ? 3 : assessmentData.assessment_level === 'tier_1_2' ? 2 : 1,
              tierStatus: assessmentData.assessment_level ? `Tier ${assessmentData.assessment_level === 'tier_1_2_3' ? 3 : assessmentData.assessment_level === 'tier_1_2' ? 2 : 1} Complete` : 'Tier 1 Complete',
              lastAssessedDate: formatAssessmentDate(assessmentData.created_at) || 'Recent Assessment',
              createdAt: assessmentData.created_at,
              summaryText: assessmentData.summary_text || band.summaryText,
              isNonDiagnostic: true,
            }));
          }
        });
        assessmentService.fetchAssessmentHistory(user.id, canonicalP).then((hist) => {
          if (request === pathwayRequest.current) setAssessmentHistory(hist || []);
        });
        fetchVerifiedDoctorsFromBackend(p).then((docs) => {
          if (request === pathwayRequest.current && docs && docs.length > 0) {
            setSpecialists(docs);
          }
        });
      } else {
        // If switched to an unresolved pathway, do not keep screening data
        setScreening(EMPTY_SCREENING);
        setAssessmentHistory([]);
      }
    }
  }, [user?.accessToken, user?.id]);

  const updateProfile = useCallback(async (partial: Partial<UserProfileState>): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;
    return persistChange(async () => {
      const saved = await updateUserProfileInDb(user.id, user.accessToken!, partial);
      return { data: saved ? partial : null, error: saved ? null : 'Unable to save your profile. Reconnect and retry.' };
    }, saved => setProfile(prev => ({ ...prev, ...saved })));
  }, [user?.id, user?.accessToken, persistChange]);

  const updateScreeningAssessment = useCallback((assessment: Partial<ScreeningAssessmentState>) => {
    setScreening((prev) => ({ ...prev, ...assessment }));
  }, []);

  const refreshAssessment = useCallback(async () => {
    if (!user?.id) return;
    const effectivePathway = pathway !== 'unresolved' ? pathway : (user?.pathway || null);
    const canonicalP = resolveAssessmentPathway(effectivePathway);
    if (!canonicalP) return;
    try {
      const isMaleP = canonicalP === 'male_hypogonadism';
      const [activeRes, histRes] = await Promise.all([
        assessmentService.fetchActiveScreeningAssessment(user.id, canonicalP),
        assessmentService.fetchAssessmentHistory(user.id, canonicalP),
      ]);
      if (activeRes) {
        const rawExps =
          Array.isArray(activeRes.explanations) && activeRes.explanations.length > 0
            ? activeRes.explanations
            : activeRes.shap_explanation?.factors || [];
        const normalizedFactors: ScreeningFactor[] = rawExps.map((exp: any, idx: number) => {
          const pf = formatShapFactorForPatient(exp, idx);
          return {
            id: pf.feature_key || `factor_${idx}`,
            featureKey: pf.feature_key,
            name: pf.feature_name,
            humanLabel: pf.human_label,
            patientLabel: pf.patient_label,
            patientValue: pf.patient_value,
            impactScore: pf.impact_score,
            impactPercent: pf.explanation_share_percent || Math.round(Math.abs(pf.impact_score || 0) * 100) || 10,
            explanationSharePercent: pf.explanation_share_percent,
            relativeInfluence: pf.relative_influence,
            direction: pf.direction as any,
            explanation: pf.patient_explanation || pf.description || '',
            patientExplanation: pf.patient_explanation,
            iconName: pf.iconName || getFeatureIconName(pf.feature_key),
          };
        });

        const probVal = typeof activeRes.probability === 'number' ? activeRes.probability : null;
        const probPct = activeRes.probability_percent ?? (probVal === null ? 0 : Math.round(probVal * 100));
        const riskCat = (activeRes.risk_category || (probVal === null ? 'insufficient_data' : 'lower')) as any;
        const effModule = resolveAssessmentPathway(activeRes.module) || canonicalP;
        const isMaleAssess = effModule === 'male_hypogonadism';
        const band = resolveRiskBand(
          probVal,
          riskCat,
          activeRes.threshold,
          isMaleAssess ? MALE_LOWER_CUTOFF : FEMALE_LOWER_CUTOFF,
          effModule,
          activeRes.summary_text
        );

        setScreening((prev) => ({
          ...prev,
          assessmentId: activeRes.id || activeRes.assessment_id,
          patientId: activeRes.patient_id || user.id,
          module: effModule || undefined,
          probability: probVal,
          probabilityPercent: probPct,
          threshold: activeRes.threshold,
          riskBand: activeRes.risk_label || band.label,
          riskCategory: band.category,
          tier: activeRes.assessment_level === 'tier_1_2_3' ? 3 : activeRes.assessment_level === 'tier_1_2' ? 2 : 1,
          tierStatus: activeRes.assessment_level ? `Tier ${activeRes.assessment_level === 'tier_1_2_3' ? 3 : activeRes.assessment_level === 'tier_1_2' ? 2 : 1} Complete` : 'Tier 1 Complete',
          lastAssessedDate: formatAssessmentDate(activeRes.created_at) || 'Recent Assessment',
          createdAt: activeRes.created_at,
          summaryText: activeRes.summary_text || band.summaryText,
          disclaimer: activeRes.disclaimer || (isMaleAssess
            ? 'BioPulse AI provides algorithmic screening risk stratification based on clinical guidelines. This is not a formal medical diagnosis.'
            : 'This is not a medical diagnosis. Results are an AI-based risk assessment. Please consult a healthcare professional for a confirmed diagnosis.'),
          modelName: activeRes.model_name,
          isNonDiagnostic: true,
          topFactors: normalizedFactors.slice(0, 3),
          allFactors: normalizedFactors,
        }));
      }
      if (histRes) {
        setAssessmentHistory(histRes);
      } else {
        setAssessmentHistory([]);
      }
    } catch (err) {
      console.warn('[BioPulse HealthStore] Error refreshing assessment:', err);
    }
  }, [user?.id, pathway]);

  const loadAssessmentHistory = useCallback(async (pathwayOverride?: HealthPathway): Promise<ProgressiveAssessment[]> => {
    if (!user?.id) return [];
    const targetPathway = pathwayOverride || pathway;
    try {
      const histRes = await assessmentService.fetchAssessmentHistory(user.id, targetPathway);
      const historyList = histRes || [];
      setAssessmentHistory(historyList);
      return historyList;
    } catch (err) {
      console.warn('[BioPulse HealthStore] Error loading assessment history:', err);
      return [];
    }
  }, [user?.id, pathway]);

  const deleteAssessmentRecord = useCallback(async (assessmentId: string): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;
    try {
      const res = await longitudinalService.deleteAssessment(assessmentId, user.id, user.accessToken);
      if (res.data) {
        setAssessmentHistory((prev) => prev.filter((a) => (a.id || a.assessment_id) !== assessmentId));
        if (screening.assessmentId === assessmentId) {
          refreshAssessment();
        }
        return true;
      }
      return false;
    } catch (err) {
      console.warn('[BioPulse HealthStore] Error deleting assessment record:', err);
      return false;
    }
  }, [user?.id, user?.accessToken, screening.assessmentId, refreshAssessment]);

  const getLongitudinalTrend = useCallback(async (
    metricKey: string,
    timeRange?: TimeRangeOption
  ): Promise<MetricTrendSummary | null> => {
    if (!user?.id || !user?.accessToken) return null;
    try {
      const res = await longitudinalService.getMetricTrend(
        metricKey,
        user.id,
        user.accessToken,
        pathway,
        timeRange || '3M'
      );
      return res.data || null;
    } catch (err) {
      console.warn('[BioPulse HealthStore] Error getting longitudinal trend:', err);
      return null;
    }
  }, [user?.id, user?.accessToken, pathway]);

  const loadCycleData = useCallback(async () => {
    if (!user?.id || !user?.accessToken) return;
    setIsLoadingCycle(true);
    setCycleError(null);
    try {
      const res = await trackingService.getCycleHistory(user.id, user.accessToken, 12);
      if (res.error) {
        setCycleError(res.error);
      } else {
        const hist = res.data || [];
        setCycleHistory(hist);
        if (hist.length > 0) {
          const latest = hist[0];
          const startMs = new Date(latest.periodStartDate).getTime();
          const todayMs = new Date().setHours(0, 0, 0, 0);
          const diffDays = Math.max(1, Math.floor((todayMs - startMs) / (1000 * 60 * 60 * 24)) + 1);
          const cycleLen = latest.cycleLength || 28;
          const phase = diffDays <= 5 ? 'Menstrual Phase' : diffDays <= 14 ? 'Follicular Phase' : diffDays <= 17 ? 'Ovulation Window' : 'Luteal Phase';
          const daysRem = Math.max(0, cycleLen - diffDays);

          setCycle((prev) => ({
            ...prev,
            lastPeriodStartDate: latest.periodStartDate,
            flow: latest.flow || 'Moderate',
            cycleLength: cycleLen,
            currentCycleDay: diffDays <= cycleLen ? diffDays : cycleLen,
            phase,
            nextPeriodDaysRemaining: daysRem,
            notes: latest.notes || prev.notes,
          }));
        }
      }
    } catch (err: any) {
      setCycleError(err?.message || 'Failed to load cycle data');
    } finally {
      setIsLoadingCycle(false);
    }
  }, [user?.id, user?.accessToken]);

  const updateCycle = useCallback(async (partial: Partial<CycleTrackingState>): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;
    const patch: Record<string, any> = {};
    if (partial.cycleLength !== undefined) patch.cycle_length = String(partial.cycleLength);
    if (partial.lastPeriodStartDate !== undefined) patch.last_period_date = partial.lastPeriodStartDate;
    return persistChange(async () => {
      const saved = Object.keys(patch).length === 0 || await updateUserProfileInDb(user.id, user.accessToken!, patch);
      return { data: saved ? partial : null, error: saved ? null : 'Your cycle settings were not saved. Please retry.' };
    }, saved => setCycle(prev => ({ ...prev, ...saved })));
  }, [user?.id, user?.accessToken, persistChange]);

  const logCycleEntry = useCallback(async (input: LogCycleInput): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) {
      setCycleError('User not authenticated');
      return false;
    }
    setIsLoadingCycle(true);
    setCycleError(null);
    try {
      const res = await trackingService.logCycle(user.id, user.accessToken, input);
      if (res.error) {
        setCycleError(res.error);
        return false;
      }
      if (res.data) {
        setCycleHistory((prev) => [res.data!, ...prev.filter((c) => c.id !== res.data!.id)]);
        const startMs = new Date(res.data.periodStartDate).getTime();
        const todayMs = new Date().setHours(0, 0, 0, 0);
        const diffDays = Math.max(1, Math.floor((todayMs - startMs) / (1000 * 60 * 60 * 24)) + 1);
        const cycleLen = res.data.cycleLength || input.cycleLength || 28;

        setCycle((prev) => ({
          ...prev,
          lastPeriodStartDate: res.data!.periodStartDate,
          flow: res.data!.flow || 'Moderate',
          cycleLength: cycleLen,
          currentCycleDay: diffDays <= cycleLen ? diffDays : 1,
          nextPeriodDaysRemaining: Math.max(0, cycleLen - diffDays),
          notes: res.data!.notes || prev.notes,
        }));

        // Persist cycle length and period start date to profiles table (the canonical data model for cycle length)
        if (user.id && user.accessToken) {
          const profilePatch: Record<string, any> = {
            last_period_date: res.data.periodStartDate,
          };
          if (input.cycleLength !== undefined) {
            profilePatch.cycle_length = String(input.cycleLength);
          }
          updateUserProfileInDb(user.id, user.accessToken, profilePatch).catch((err) => {
            console.warn('[BioPulse HealthStore] Error updating profile cycle length/date:', err);
          });
        }

        return true;
      }
      return false;
    } catch (err: any) {
      setCycleError(err?.message || 'Failed to save cycle entry');
      return false;
    } finally {
      setIsLoadingCycle(false);
    }
  }, [user?.id, user?.accessToken]);

  const logPeriodStart = useCallback(async (dateString: string, flow: 'Light' | 'Moderate' | 'Heavy' = 'Moderate') => {
    return logCycleEntry({ periodStartDate: dateString, flow, ...(cycle.cycleLength > 0 ? { cycleLength: cycle.cycleLength } : {}) });
  }, [logCycleEntry, cycle.cycleLength]);

  const deleteCycleEntry = useCallback(async (recordId: string): Promise<boolean> => {
    if (!user?.accessToken) return false;
    try {
      const res = await trackingService.deleteCycleRecord(recordId, user.accessToken);
      if (res.data) {
        setCycleHistory((prev) => prev.filter((c) => c.id !== recordId));
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [user?.accessToken]);

  const loadSymptoms = useCallback(async () => {
    if (!user?.id || !user?.accessToken) return;
    setIsLoadingSymptoms(true);
    setSymptomError(null);
    try {
      const res = await trackingService.getRecentSymptoms(user.id, user.accessToken, 50);
      if (res.error) {
        setSymptomError(res.error);
      } else {
        const hist = res.data || [];
        setSymptomHistory(hist);
        const todayStr = new Date().toISOString().split('T')[0];
        const todayLogs = hist.filter((h) => h.occurredAt === todayStr);
        if (todayLogs.length > 0) {
          const selectedTypes = new Set(todayLogs.map((h) => h.symptomType));
          const latestOccurred = todayLogs[0]?.occurredAt;
          setSymptoms((prev) => ({
            ...prev,
            loggedToday: true,
            lastUpdatedTime: latestOccurred ? 'Today' : prev.lastUpdatedTime,
            symptoms: prev.symptoms.map((s) => ({
              ...s,
              selected: selectedTypes.has(s.id),
            })),
          }));
        }
      }
    } catch (err: any) {
      setSymptomError(err?.message || 'Failed to load symptoms');
    } finally {
      setIsLoadingSymptoms(false);
    }
  }, [user?.id, user?.accessToken]);

  const toggleSymptom = useCallback((symptomId: string) => {
    setSymptoms((prev) => {
      const updatedList = prev.symptoms.map((s) => (s.id === symptomId ? { ...s, selected: !s.selected } : s));
      const target = updatedList.find((s) => s.id === symptomId);
      if (target?.selected && user?.id && user?.accessToken) {
        trackingService.logSymptom(user.id, user.accessToken, {
          symptomType: symptomId,
          severity: prev.intensity.toLowerCase(),
          cycleDay: isFemale && cycle.currentCycleDay > 0 ? cycle.currentCycleDay : undefined,
        }).catch((err) => {
          console.warn('[BioPulse HealthStore] Error persisting symptom check-in:', err);
        });
      }
      return {
        ...prev,
        loggedToday: true,
        lastUpdatedTime: 'Just now',
        symptoms: updatedList,
      };
    });
  }, [user?.id, user?.accessToken, isFemale, cycle.currentCycleDay]);

  const setSymptomIntensity = useCallback((intensity: 'Mild' | 'Moderate' | 'Severe') => {
    setSymptoms((prev) => ({
      ...prev,
      intensity,
      lastUpdatedTime: 'Just now',
    }));
  }, []);

  const addCustomSymptom = useCallback((name: string, category: 'physical' | 'menstrual' | 'other' = 'other') => {
    const slug = name.trim().toLowerCase().replace(/\s+/g, '_');
    setSymptoms((prev) => {
      if (prev.symptoms.some((s) => s.id === slug)) return prev;
      const newSymptom: SymptomLogEntry = {
        id: slug,
        name: name.trim(),
        category,
        selected: true,
      };
      return {
        ...prev,
        symptoms: [...prev.symptoms, newSymptom],
      };
    });
  }, []);

  const saveSymptomCheckIn = useCallback(async (
    notesOrInput?: string | { notes?: string; intensity?: 'Mild' | 'Moderate' | 'Severe'; cycleDay?: number; date?: string; symptomIds?: string[] }
  ): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) {
      setSymptomError('User not authenticated');
      return false;
    }

    const noteText = typeof notesOrInput === 'string' ? notesOrInput : notesOrInput?.notes || symptoms.notes || '';
    const chosenIntensity = typeof notesOrInput === 'object' && notesOrInput?.intensity ? notesOrInput.intensity : symptoms.intensity;
    const chosenCycleDay = typeof notesOrInput === 'object' && notesOrInput?.cycleDay !== undefined ? notesOrInput.cycleDay : (isFemale && cycle.currentCycleDay > 0 ? cycle.currentCycleDay : undefined);
    const chosenDate = typeof notesOrInput === 'object' && notesOrInput?.date ? notesOrInput.date : new Date().toISOString().split('T')[0];

    const targetSymptomIds = typeof notesOrInput === 'object' && notesOrInput?.symptomIds
      ? notesOrInput.symptomIds
      : symptoms.symptoms.filter((s) => s.selected).map((s) => s.id);

    if (targetSymptomIds.length === 0) {
      setSymptomError('No symptoms selected');
      return false;
    }

    setIsLoadingSymptoms(true);
    setSymptomError(null);

    try {
      const createdRecords: SymptomRecord[] = [];
      for (const sId of targetSymptomIds) {
        const found = symptoms.symptoms.find((s) => s.id === sId);
        const res = await trackingService.logSymptom(user.id, user.accessToken, {
          symptomType: sId,
          category: found?.category || 'physical',
          severity: chosenIntensity.toLowerCase(),
          occurredAt: chosenDate,
          cycleDay: chosenCycleDay,
          notes: noteText || undefined,
        });
        if (res.data) {
          createdRecords.push(res.data);
        }
      }

      setSymptomHistory((prev) => [...createdRecords, ...prev]);
      setSymptoms((prev) => ({
        ...prev,
        loggedToday: true,
        lastUpdatedTime: 'Just now',
        intensity: chosenIntensity,
        notes: noteText,
      }));

      updateUserProfileInDb(user.id, user.accessToken, {
        common_symptoms: targetSymptomIds,
      }).catch(() => {});

      return true;
    } catch (err: any) {
      setSymptomError(err?.message || 'Failed to save symptoms');
      return false;
    } finally {
      setIsLoadingSymptoms(false);
    }
  }, [user?.id, user?.accessToken, symptoms, isFemale, cycle.currentCycleDay]);

  const deleteSymptomLog = useCallback(async (recordId: string): Promise<boolean> => {
    if (!user?.accessToken) return false;
    try {
      const res = await trackingService.deleteSymptom(recordId, user.accessToken);
      if (res.data) {
        setSymptomHistory((prev) => prev.filter((s) => s.id !== recordId));
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [user?.accessToken]);

  const loadNutritionData = useCallback(async (dateStr?: string) => {
    if (!user?.id || !user?.accessToken) return;
    setIsLoadingNutrition(true);
    setNutritionError(null);
    try {
      const res = await nutritionService.getFoodLogsByDate(user.id, user.accessToken, dateStr);
      if (trackingAccount.current !== user.id) return;
      if (res.error) {
        setNutritionError(res.error);
      } else if (res.data) {
        const parsedMeals: MealItem[] = res.data.map((f) => ({
          id: f.id,
          name: f.foodName,
          mealType: (f.mealType?.toLowerCase() || 'lunch') as any,
          description: f.portionDescription || f.foodName,
          calories: f.calories,
          proteinGrams: f.proteinG,
          carbsGrams: f.carbsG,
          fatGrams: f.fatG,
          loggedAt: f.loggedAt,
          time: f.loggedAt ? new Date(f.loggedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '12:00 PM',
        }));
        setMeals(parsedMeals);
      }
    } catch (err: any) {
      setNutritionError(err?.message || 'Failed to load nutrition data');
    } finally {
      setIsLoadingNutrition(false);
    }
  }, [user?.id, user?.accessToken]);

  const addMeal = useCallback(async (meal: Omit<MealItem, 'id'>): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;

    try {
      const res = await nutritionService.logFood(user.id, user.accessToken, {
        mealType: meal.mealType,
        foodName: meal.name,
        portionDescription: meal.description,
        calories: meal.calories,
        proteinG: meal.proteinGrams ?? undefined,
        carbsG: meal.carbsGrams ?? undefined,
        fatG: meal.fatGrams ?? undefined,
        loggedAt: meal.loggedAt,
      });
      if (trackingAccount.current !== user.id) return false;
      if (res.data?.id) {
        setMeals((prev) => [...prev, { ...meal, id: res.data!.id }]);
        return true;
      }
      return false;
    } catch (err: any) {
      console.warn('[BioPulse HealthStore] Error persisting food log in DB:', err);
      return false;
    }
  }, [user?.id, user?.accessToken]);

  const deleteMeal = useCallback(async (id: string): Promise<boolean> => {
    if (user?.id && user.accessToken) {
      try {
        const res = await nutritionService.deleteFoodLog(id, user.accessToken);
        if (trackingAccount.current !== user.id) return false;
        if (res.data) setMeals((prev) => prev.filter((m) => m.id !== id));
        return !!res.data;
      } catch {
        return false;
      }
    }
    return false;
  }, [user?.accessToken]);

  const setCuisineFilterAction = useCallback((filter: 'South Asian' | 'Vegetarian' | 'Low-cost') => {
    setCuisineFilter(filter);
  }, []);

  const loadWaterData = useCallback(async () => {
    if (!user?.id || !user?.accessToken) return;
    setIsLoadingWater(true);
    setWaterError(null);
    try {
      const res = await trackingService.getTodayWaterLog(user.id, user.accessToken);
      if (res.error) {
        setWaterError(res.error);
      } else if (res.data) {
        const glasses = res.data.glasses;
        const generatedLogs: WaterLogEntry[] = Array.from({ length: glasses }, (_, i) => ({
          id: `glass_${res.data!.id}_${i}`,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          amountMl: 250,
        }));
        setWaterLogs(generatedLogs);
      }
    } catch (err: any) {
      setWaterError(err?.message || 'Failed to load water data');
    } finally {
      setIsLoadingWater(false);
    }
  }, [user?.id, user?.accessToken]);

  const addWaterMl = useCallback(async (amountMl: number): Promise<boolean> => {
    if (!user?.id || !user?.accessToken || !Number.isFinite(amountMl) || amountMl <= 0) return false;
    let nextLogs: WaterLogEntry[] = [];
    return persistChange(async () => {
      nextLogs = [...waterLogsRef.current, { id: `water_${Date.now()}_${++waterEntrySequence.current}`, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), amountMl }];
      const glasses = Math.round(nextLogs.reduce((sum, row) => sum + row.amountMl, 0) / 250);
      return trackingService.logWater(user.id, user.accessToken!, glasses, isFemale ? 10 : 12);
    }, () => { waterLogsRef.current = nextLogs; setWaterLogs(nextLogs); });
  }, [user?.id, user?.accessToken, isFemale, persistChange]);

  const deleteWaterLog = useCallback(async (id: string): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;
    let nextLogs: WaterLogEntry[] = [];
    return persistChange(async () => {
      nextLogs = waterLogsRef.current.filter(row => row.id !== id);
      const glasses = Math.round(nextLogs.reduce((sum, row) => sum + row.amountMl, 0) / 250);
      return trackingService.logWater(user.id, user.accessToken!, glasses, isFemale ? 10 : 12);
    }, () => { waterLogsRef.current = nextLogs; setWaterLogs(nextLogs); });
  }, [user?.id, user?.accessToken, isFemale, persistChange]);

  const resetWater = useCallback(async (): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;
    return persistChange(() => trackingService.logWater(user.id, user.accessToken!, 0, isFemale ? 10 : 12),
      () => { waterLogsRef.current = []; setWaterLogs([]); });
  }, [user?.id, user?.accessToken, isFemale, persistChange]);

  const removeMeal = deleteMeal;

  const updateProfileMetrics = useCallback((weightKg: number, heightCm: number) => {
    updateProfile({ weightKg, heightCm });
  }, [updateProfile]);

  const loadMovementData = useCallback(async () => {
    if (!user?.id || !user?.accessToken) return;
    setIsLoadingMovement(true);
    setMovementError(null);
    try {
      const [todayRes, histRes] = await Promise.all([
        trackingService.getTodayFitnessLogs(user.id, user.accessToken),
        trackingService.getFitnessHistory(user.id, user.accessToken, 60),
      ]);
      if (trackingAccount.current !== user.id) return;
      if (todayRes.data) {
        const totalMins = todayRes.data.reduce((acc, l) => acc + (Number(l.durationMinutes) || 0), 0);
        setMovementMinutes(totalMins);
        let totalSteps = 0;
        todayRes.data.forEach((l) => {
          if (l.notes) {
            const match = String(l.notes).match(/(\d+)\s*steps/i);
            if (match) totalSteps += parseInt(match[1], 10);
          }
        });
        setMovementSteps(totalSteps);
      }
      if (histRes.data) {
        setMovementLogs(histRes.data);
        setWeeklyMovementMinutes(computeWeeklyMinutes(histRes.data));
      }
    } catch (err: any) {
      setMovementError(err?.message || 'Failed to load movement data');
    } finally {
      setIsLoadingMovement(false);
    }
  }, [user?.id, user?.accessToken]);

  const logActivity = useCallback(async (
    minutes: number,
    steps?: number,
    activityName: string = 'Activity',
    activityType: string = 'walking'
  ): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;

    setIsLoadingMovement(true);
    setMovementError(null);
    try {
      const res = await trackingService.logActivity(user.id, user.accessToken, {
        activityType,
        activityName,
        durationMinutes: minutes,
        notes: steps ? `${steps} steps` : undefined,
      });
      if (trackingAccount.current !== user.id) return false;
      if (res.data) {
        setMovementMinutes((prev) => prev + minutes);
        if (steps) setMovementSteps((prev) => prev + steps);
        setMovementLogs((prev) => [res.data!, ...prev]);
        setWeeklyMovementMinutes((prev) => {
          const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
          const todayIdx = (new Date().getDay() + 6) % 7;
          const todayName = days[todayIdx];
          return prev.map((item) =>
            item.day === todayName ? { ...item, minutes: item.minutes + minutes } : item
          );
        });
        return true;
      }
      return false;
    } catch (err: any) {
      setMovementError(err?.message || 'Failed to save activity');
      return false;
    } finally {
      setIsLoadingMovement(false);
    }
  }, [user?.id, user?.accessToken]);

  const deleteActivityLog = useCallback(async (id: string): Promise<boolean> => {
    if (!user?.id || !user.accessToken) return false;
    try {
      const res = await trackingService.deleteFitnessLog(id, user.accessToken);
      if (trackingAccount.current !== user.id) return false;
      if (res.data) {
        const deleted = movementLogs.find((m) => m.id === id);
        setMovementLogs((prev) => prev.filter((m) => m.id !== id));
        if (deleted && deleted.occurredAt === new Date().toISOString().split('T')[0]) {
          setMovementMinutes((prev) => Math.max(0, prev - (deleted.durationMinutes || 0)));
          if (deleted.notes) {
            const match = String(deleted.notes).match(/(\d+)\s*steps/i);
            if (match) {
              const s = parseInt(match[1], 10);
              setMovementSteps((prev) => Math.max(0, prev - s));
            }
          }
        }
        const remaining = movementLogs.filter((m) => m.id !== id);
        setWeeklyMovementMinutes(computeWeeklyMinutes(remaining));
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [movementLogs, user?.accessToken]);

  // Derived tracking state views reflecting live changes immediately
  const nutritionState: NutritionState = useMemo(() => {
    const caloriesConsumed = meals.reduce((acc, m) => acc + (m.calories || 0), 0);
    const proteinConsumed = meals.reduce((acc, m) => acc + (m.proteinGrams || 0), 0);
    const carbsConsumed = meals.reduce((acc, m) => acc + (m.carbsGrams || 0), 0);
    const fatsConsumed = meals.reduce((acc, m) => acc + (m.fatGrams || 0), 0);

    return {
      caloriesConsumed,
      calorieTarget: 1800,
      proteinConsumed,
      proteinTarget: 90,
      carbsConsumed,
      carbsTarget: 220,
      fatsConsumed,
      fatsTarget: 70,
      meals,
      cuisineFilter,
    };
  }, [meals, cuisineFilter]);

  const waterState: WaterState = useMemo(() => {
    const totalMl = waterLogs.reduce((acc, l) => acc + (l.amountMl || 0), 0);
    const consumedLiters = parseFloat((totalMl / 1000).toFixed(2));
    return {
      consumedLiters,
      targetLiters: isFemale ? 2.5 : 3.0,
      logs: waterLogs,
    };
  }, [waterLogs, isFemale]);

  const movementState: MovementState = useMemo(() => ({
    todayActivityMinutes: movementMinutes,
    targetMinutes: 30,
    todaySteps: movementSteps,
    weeklyMinutes: weeklyMovementMinutes,
    currentGoalText: 'Daily activity goal',
  }), [movementMinutes, movementSteps, weeklyMovementMinutes]);

  const loadMedications = useCallback(async () => {
    if (!user?.id || !user?.accessToken) return;
    setIsLoadingMedications(true);
    setMedicationError(null);
    try {
      const res = await medicationService.getMedications(user.id, user.accessToken);
      if (res.error) {
        setMedicationError(res.error);
      } else if (res.data) {
        setMedications(res.data.map((m) => ({
          id: m.id,
          name: m.name,
          dose: m.dose,
          unit: m.unit,
          dosage: m.dosage,
          scheduledTime: m.scheduledTime,
          scheduledTimes: m.scheduledTimes,
          frequency: m.frequency,
          startDate: m.startDate,
          endDate: m.endDate,
          notes: m.notes,
          instructions: m.instructions,
          status: 'pending',
          isActive: m.isActive,
          pathway: 'all',
        })));
      }
    } catch (err: any) {
      setMedicationError(err?.message || 'Failed to load medications');
    } finally {
      setIsLoadingMedications(false);
    }
  }, [user?.id, user?.accessToken]);

  const loadMedicationHistory = useCallback(async () => {
    if (!user?.id || !user?.accessToken) return;
    try {
      const res = await medicationService.getMedicationHistory(user.id, user.accessToken, 50);
      if (res.data) {
        setMedicationHistory(res.data);
      }
    } catch (err) {
      console.warn('[BioPulse HealthStore] Error loading medication history:', err);
    }
  }, [user?.id, user?.accessToken]);

  const markMedicationStatus = useCallback(async (
    id: string,
    status: 'pending' | 'taken' | 'skipped' | 'snoozed',
    notes?: string
  ): Promise<boolean> => {
    const targetMed = medications.find((m) => m.id === id);

    if (user?.id && user?.accessToken) {
      try {
        const res = await medicationService.logDose(user.id, user.accessToken, {
          medicationId: id,
          status,
          scheduledTime: targetMed?.scheduledTime || '08:00',
          notes,
        });
        if (res.data && mutationOwner.current === user.id) {
          setMedications(prev => prev.map(med => med.id === id ? { ...med, status } : med));
          const newLog: DoseLogEntity = {
            ...res.data,
            medicationName: targetMed?.name || 'Medication',
            dosage: targetMed?.dosage,
          };
          setMedicationHistory((prev) => [newLog, ...prev]);
          return true;
        }
      } catch (err) {
        console.warn('[BioPulse HealthStore] Error logging dose to DB:', err);
      }
    }
    setMedicationError('Dose was not saved. Reconnect and retry.');
    return false;
  }, [medications, user?.id, user?.accessToken]);

  const addMedication = useCallback(async (med: Omit<MedicationItem, 'id'>): Promise<boolean> => {
    const tempId = `med_${Date.now()}`;
    const newMed: MedicationItem = {
      ...med,
      id: tempId,
    };

    if (!user?.id || !user?.accessToken) return false;

    try {
      const res = await medicationService.addMedication(user.id, user.accessToken, {
        name: med.name,
        dose: med.dose || med.dosage.replace(/[^\d.]/g, '') || '1',
        unit: med.unit || (med.dosage.match(/[a-zA-Z]+/)?.[0]) || 'mg',
        scheduledTimes: med.scheduledTimes || (med.scheduledTime ? [med.scheduledTime] : ['08:00']),
        frequency: med.frequency || 'once_daily',
        startDate: med.startDate || new Date().toISOString().split('T')[0],
        endDate: med.endDate || null,
        notes: med.notes || med.instructions || '',
      });

      if (res.data?.id) {
        if (mutationOwner.current !== user.id) return false;
        setMedications(prev => [...prev, { ...newMed, ...res.data!, id: res.data!.id }]);
        return true;
      }
      return false;
    } catch (err: any) {
      console.warn('[BioPulse HealthStore] Error adding medication to DB:', err);
      setMedicationError(err?.message || 'Failed to save medication');
      return false;
    }
  }, [user?.id, user?.accessToken]);

  const deleteMedication = useCallback(async (id: string): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;
    return persistChange(() => medicationService.deleteMedication(id, user.accessToken!),
      () => setMedications(prev => prev.filter(m => m.id !== id)));
  }, [user?.id, user?.accessToken, persistChange]);

  const loadMeasurementObservations = useCallback(async (metricKey?: string) => {
    if (!user?.id || !user?.accessToken) return;
    setIsLoadingMeasurements(true);
    setMeasurementError(null);
    try {
      const res = await measurementService.getObservations(user.id, user.accessToken, metricKey, 50);
      if (res.error) {
        setMeasurementError(res.error);
      } else if (res.data) {
        setMeasurementObservations(res.data);
      }
    } catch (err: any) {
      setMeasurementError(err?.message || 'Failed to load measurement observations');
    } finally {
      setIsLoadingMeasurements(false);
    }
  }, [user?.id, user?.accessToken]);

  const logMeasurement = useCallback(async (input: {
    weightKg?: number;
    heightCm?: number;
    waistCm?: number;
    observedAt?: string;
  }): Promise<boolean> => {
    // 1. Update in-memory profile immediately
    const nextUpdates: Partial<UserProfileState> = {};
    if (input.weightKg !== undefined && input.weightKg > 0) nextUpdates.weightKg = input.weightKg;
    if (input.heightCm !== undefined && input.heightCm > 0) nextUpdates.heightCm = input.heightCm;
    if (input.waistCm !== undefined && input.waistCm > 0) nextUpdates.waistCm = input.waistCm;
    updateProfile(nextUpdates);

    if (!user?.id || !user?.accessToken) return true;

    setIsLoadingMeasurements(true);
    setMeasurementError(null);
    try {
      const res = await measurementService.logMeasurementSet(user.id, user.accessToken, {
        weightKg: input.weightKg,
        heightCm: input.heightCm,
        waistCm: input.waistCm,
        observedAt: input.observedAt || new Date().toISOString(),
        module: isFemale ? 'female_pcos' : 'male_hypogonadism',
      });
      if (res.data?.observations) {
        setMeasurementObservations((prev) => [...res.data!.observations, ...prev]);
        return true;
      }
      return false;
    } catch (err: any) {
      setMeasurementError(err?.message || 'Failed to persist measurements');
      return false;
    } finally {
      setIsLoadingMeasurements(false);
    }
  }, [updateProfile, user?.id, user?.accessToken, isFemale]);

  const loadAppointments = useCallback(async () => {
    if (!user?.id || !user?.accessToken) return;
    setIsLoadingAppointments(true);
    setAppointmentError(null);
    try {
      const res = await appointmentService.getAppointments(user.id, user.accessToken);
      if (res.error) {
        setAppointmentError(res.error);
      } else if (res.data) {
        setAppointments(res.data);
      }
    } catch (err: any) {
      setAppointmentError(err?.message || 'Failed to load appointments');
    } finally {
      setIsLoadingAppointments(false);
    }
  }, [user?.id, user?.accessToken]);

  const bookAppointment = useCallback(async (appointment: Omit<AppointmentItem, 'id' | 'status'>): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;
    return persistChange(() => appointmentService.bookAppointment(user.id, user.accessToken!, appointment),
      saved => setAppointments(prev => [{ ...appointment, id: saved.id, status: 'Upcoming' }, ...prev]));
  }, [user?.id, user?.accessToken, persistChange]);

  const rescheduleAppointment = useCallback(async (id: string, date: string, time: string): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;
    return persistChange(() => appointmentService.rescheduleAppointment(id, user.id, user.accessToken!, { date, time }),
      () => setAppointments(prev => prev.map(a => a.id === id ? { ...a, date, time } : a)));
  }, [user?.id, user?.accessToken, persistChange]);

  const cancelAppointment = useCallback(async (id: string): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;
    return persistChange(() => appointmentService.cancelAppointment(id, user.accessToken!, user.id),
      () => setAppointments(prev => prev.map(a => a.id === id ? { ...a, status: 'Cancelled' } : a)));
  }, [user?.id, user?.accessToken, persistChange]);

  const loadCareCircle = useCallback(async () => {
    if (!user?.id || !user?.accessToken) return;
    setIsLoadingCareCircle(true);
    setCareCircleError(null);
    try {
      const res = await careCircleService.getMembers(user.id, user.accessToken);
      if (res.error) {
        setCareCircleError(res.error);
      } else if (res.data) {
        setCareCircle(res.data);
      }
    } catch (err: any) {
      setCareCircleError(err?.message || 'Failed to load Care Circle');
    } finally {
      setIsLoadingCareCircle(false);
    }
  }, [user?.id, user?.accessToken]);

  const addCareCircleMember = useCallback(async (member: CareCircleMember): Promise<boolean> => {
    if (!member.email) { setCareCircleError('A valid invitation email is required.'); return false; }
    if (user?.id && user?.accessToken) {
      try {
        const res = await careCircleService.inviteMember(user.id, user.accessToken, {
          name: member.name,
          email: member.email,
          role: member.role,
          relationship: member.relationship,
          accessLevel: (member.accessLevel as any) || 'Full Access',
        });
        if (!res.data || res.error || mutationOwner.current !== user.id) { setCareCircleError(res.error || 'Invitation was not saved.'); return false; }
        await loadCareCircle();
        return true;
      } catch (err) {
        console.warn('[BioPulse HealthStore] Error adding Care Circle member to DB:', err);
        return false;
      }
    }
    return false;
  }, [user?.id, user?.accessToken, loadCareCircle]);

  const removeCareCircleMember = useCallback(async (id: string): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;
    return persistChange(() => careCircleService.revokeMember(id, user.accessToken!),
      () => setCareCircle(prev => prev.filter(m => m.id !== id)));
  }, [user?.id, user?.accessToken, persistChange]);

  const addToCareCircle = useCallback(async (member: Omit<CareCircleMember, 'id'>): Promise<boolean> => {
    if (!member.email) { setCareCircleError('A valid invitation email is required.'); return false; }
    if (user?.id && user?.accessToken) {
      try {
        const res = await careCircleService.inviteMember(user.id, user.accessToken, {
          name: member.name,
          email: member.email,
          role: member.role,
          relationship: member.relationship,
          accessLevel: (member.accessLevel as any) || 'Full Access',
        });
        if (res.data?.id) {
          if (mutationOwner.current !== user.id) return false;
          await loadCareCircle();
          return true;
        }
        return false;
      } catch (err) {
        console.warn('[BioPulse HealthStore] Error adding Care Circle member to DB:', err);
        return false;
      }
    }
    return false;
  }, [user?.id, user?.accessToken, loadCareCircle]);

  const removeFromCareCircle = removeCareCircleMember;

  const updateCareCirclePermissions = useCallback(async (memberId: string, permissionsOrAccessLevel: any): Promise<boolean> => {
    if (!user?.accessToken) return false;
    try {
      const res = await careCircleService.updatePermissions(memberId, user.accessToken, permissionsOrAccessLevel);
      if (res.data) {
        loadCareCircle();
        return true;
      }
      return false;
    } catch (err) {
      console.warn('[BioPulse HealthStore] Error updating Care Circle permissions in DB:', err);
      return false;
    }
  }, [user?.accessToken, loadCareCircle]);

  const updateVerifiedLab = useCallback((id: string, value: string) => {
    setVerifiedLabs((prev) =>
      prev.map((lab) => (lab.id === id ? { ...lab, value } : lab))
    );
  }, []);

  const loadReports = useCallback(async () => {
    if (!user?.id || !user?.accessToken) return;
    setIsLoadingReports(true);
    setReportError(null);
    try {
      const res = await reportService.getReports(user.id, user.accessToken);
      if (res.error) {
        setReportError(res.error);
      } else if (res.data) {
        setReports(res.data);
      }
    } catch (err: any) {
      setReportError(err.message || 'Failed to load reports.');
    } finally {
      setIsLoadingReports(false);
    }
  }, [user?.id, user?.accessToken]);

  const loadVerifiedLabs = useCallback(async () => {
    if (!user?.id || !user?.accessToken) return;
    try {
      const res = await reportService.getVerifiedLabs(user.id, user.accessToken);
      if (res.data) {
        setVerifiedLabs(res.data);
      }
    } catch (err) {
      console.warn('[BioPulse HealthStore] Error loading verified labs:', err);
    }
  }, [user?.id, user?.accessToken]);

  const confirmVerifiedLabs = useCallback(async (labs: ClinicalLabRow[], reportId?: string) => {
    if (!user?.id || !user?.accessToken) {
      throw new Error('Authentication required. User must be logged in to confirm verified labs.');
    }

    const testPayload = labs.map((l) => ({
      testName: l.testName,
      category: l.category,
      value: l.value,
      unit: l.unit,
      referenceRange: l.referenceRange,
      status: l.status,
      userVerified: true,
    }));

    let effectiveReportId = reportId;

    if (reportId) {
      const res = await reportService.confirmReportVerification(
        reportId,
        user.id,
        user.accessToken,
        testPayload
      );
      if (res.error || !res.data) {
        throw new Error(res.error || 'Failed to update verified report in database.');
      }
    } else {
      const res = await reportService.saveVerifiedReport(user.id, user.accessToken, {
        title: 'Verified Lab Report (OCR Extracted)',
        reportType: 'lab',
        reportDate: new Date().toISOString().split('T')[0],
        tests: testPayload,
      });
      if (res.error || !res.data) {
        throw new Error(res.error || 'Failed to persist verified report in database.');
      }
      effectiveReportId = res.data.id;
    }

    // Crucial Safety Invariant: Local state is ONLY updated once persistence has succeeded
    setVerifiedLabs(labs);
    const dateStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const finalReportId = effectiveReportId || `rep_${Date.now()}`;
    const newReport: ReportItem = {
      id: finalReportId,
      title: 'Verified Lab Report (OCR Extracted)',
      date: dateStr,
      type: 'Lab',
      status: 'Completed',
      tags: labs.map((l) => l.testName.split(' ')[0]),
    };

    setReports((prev) => {
      if (effectiveReportId && prev.some((r) => r.id === effectiveReportId)) {
        return prev.map((r) => (r.id === effectiveReportId ? { ...r, status: 'Completed' } : r));
      }
      return [newReport, ...prev.filter((r) => r.id !== finalReportId)];
    });
    setPendingOcrReport(null);
    return finalReportId;
  }, [user?.id, user?.accessToken]);

  const saveReport = useCallback(async (input: any): Promise<ReportItem | null> => {
    if (!user?.id || !user?.accessToken) return null;
    try {
      const res = await reportService.saveVerifiedReport(user.id, user.accessToken, input);
      if (res.data) {
        setReports((prev) => [res.data!, ...prev.filter((r) => r.id !== res.data!.id)]);
        return res.data;
      }
      return null;
    } catch (err) {
      console.warn('[BioPulse HealthStore] Error saving report:', err);
      return null;
    }
  }, [user?.id, user?.accessToken]);

  const deleteReport = useCallback(async (reportId: string): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;
    return persistChange(() => reportService.deleteReport(reportId, user.id, user.accessToken!),
      () => {
        setReports(prev => prev.filter(r => r.id !== reportId));
        setVerifiedLabs([]);
        void loadVerifiedLabs();
      });
  }, [user?.id, user?.accessToken, persistChange, loadVerifiedLabs]);

  const updateNotificationSetting = useCallback(async (key: keyof NotificationSettingsState, value: boolean): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;
    return persistChange(() => notificationService.updatePreferences(user.accessToken!, user.id, { [key]: value }),
      saved => setNotifications(saved));
  }, [user?.id, user?.accessToken, persistChange]);

  const loadNotifications = useCallback(async () => {
    if (!user?.id || !user?.accessToken) return;
    setIsLoadingNotifications(true);
    setNotificationError(null);
    try {
      const res = await notificationService.getNotifications(
        user.accessToken,
        user.id,
        pathway === 'male' || pathway === 'male_hypogonadism' ? 'male' : 'female'
      );
      if (res.data) {
        setNotificationList(res.data);
      } else if (res.error) {
        setNotificationError(res.error);
      }
    } catch (err: any) {
      setNotificationError(err?.message || 'Failed to load notifications');
    } finally {
      setIsLoadingNotifications(false);
    }
  }, [user?.id, user?.accessToken, pathway]);

  const markNotificationAsRead = useCallback(async (id: string): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;
    return persistChange(() => notificationService.markAsRead(id, user.accessToken!, user.id),
      () => setNotificationList(prev => prev.map(item => item.id === id ? { ...item, isRead: true } : item)));
  }, [user?.id, user?.accessToken, persistChange]);

  const markAllNotificationsAsRead = useCallback(async (): Promise<boolean> => {
    if (!user?.id || !user?.accessToken) return false;
    return persistChange(() => notificationService.markAllAsRead(user.accessToken!, user.id),
      () => setNotificationList(prev => prev.map(item => ({ ...item, isRead: true }))));
  }, [user?.id, user?.accessToken, persistChange]);

  const contextValue: RealtimeHealthStoreValue = {
    pathway,
    isFemale,
    switchPathway,
    profile,
    bmi,
    bmiCategory,
    profileCompletionPercent,
    updateProfile,
    updateProfileMetrics,
    screening,
    assessmentHistory,
    updateScreeningAssessment,
    refreshAssessment,
    loadAssessmentHistory,
    deleteAssessmentRecord,
    getLongitudinalTrend,
    cycle,
    cycleHistory,
    isLoadingCycle,
    cycleError,
    loadCycleData,
    updateCycle,
    logPeriodStart,
    logCycleEntry,
    deleteCycleEntry,

    symptoms,
    symptomHistory,
    isLoadingSymptoms,
    symptomError,
    loadSymptoms,
    toggleSymptom,
    setSymptomIntensity,
    addCustomSymptom,
    saveSymptomCheckIn,
    deleteSymptomLog,

    nutrition: nutritionState,
    isLoadingNutrition,
    nutritionError,
    loadNutritionData,
    addMeal,
    deleteMeal,
    removeMeal,
    setCuisineFilter: setCuisineFilterAction,

    water: waterState,
    isLoadingWater,
    waterError,
    loadWaterData,
    addWaterMl,
    deleteWaterLog,
    resetWater,

    movement: movementState,
    movementLogs,
    isLoadingMovement,
    movementError,
    loadMovementData,
    logActivity,
    deleteActivityLog,

    medications,
    medicationHistory,
    isLoadingMedications,
    medicationError,
    loadMedications,
    loadMedicationHistory,
    markMedicationStatus,
    addMedication,
    deleteMedication,

    measurementObservations,
    isLoadingMeasurements,
    measurementError,
    loadMeasurementObservations,
    logMeasurement,

    appointments,
    specialists,
    isLoadingAppointments,
    appointmentError,
    loadAppointments,
    bookAppointment,
    rescheduleAppointment,
    cancelAppointment,
    careCircle,
    isLoadingCareCircle,
    careCircleError,
    loadCareCircle,
    addCareCircleMember,
    removeCareCircleMember,
    addToCareCircle,
    removeFromCareCircle,
    updateCareCirclePermissions,
    reports,
    isLoadingReports,
    reportError,
    loadReports,
    verifiedLabs,
    loadVerifiedLabs,
    pendingOcrReport,
    setPendingOcrReport,
    updateVerifiedLab,
    confirmVerifiedLabs,
    saveReport,
    deleteReport,
    notifications,
    updateNotificationSetting,
    notificationList,
    isLoadingNotifications,
    notificationError,
    loadNotifications,
    markNotificationAsRead,
    markAllNotificationsAsRead,
    resetHealthState,
  };

  return (
    <HealthContext.Provider value={contextValue}>
      {children}
    </HealthContext.Provider>
  );
};

export const useHealthStore = (): RealtimeHealthStoreValue => {
  const context = useContext(HealthContext);
  if (!context) {
    throw new Error('useHealthStore must be used within a RealtimeHealthStoreProvider');
  }
  return context;
};
