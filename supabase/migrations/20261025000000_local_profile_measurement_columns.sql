-- Nullable numeric biometrics already read/written by existing application contracts:
-- backend/apps/health/services/supabase_health_service.py: PatientProfile.waist_cm/hip_cm
-- apps/mobile/services/userService.ts: updateUserProfileInDb numeric waist_cm/hip_cm.
-- Local replay alignment only; no hosted migration is applied by this task.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS waist_cm NUMERIC;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS hip_cm NUMERIC;
