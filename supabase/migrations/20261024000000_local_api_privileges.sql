-- Local replay grants derived from existing policies, not an RLS policy rewrite.
-- Do not apply reconstructed migration history to a linked hosted project.
-- Current CLI defaults no longer auto-expose newly created public objects.
GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
 public.profiles, public.cycle_records, public.symptom_records,
 public.medical_reports, public.report_results, public.care_circle_members,
 public.care_circle_permissions, public.care_circle_invitations,
 public.weekly_health_summaries, public.food_logs, public.water_logs, public.meal_plans,
 public.fitness_logs, public.medications, public.medication_logs, public.appointments,
 public.patient_clinical_state, public.nutrition_food_logs
TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.lifestyle_recommendations TO authenticated;
GRANT SELECT ON public.nutrition_plans, public.screening_assessments,
 public.pcos_ultrasound_assessments, public.pcos_assessments TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
-- Preserve the historical read-only archive even for the backend role.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
 ON public.pcos_assessments_legacy FROM service_role;
GRANT EXECUTE ON FUNCTION public.has_care_circle_permission(UUID, TEXT) TO authenticated, service_role;
-- The SHAP migration drops/recreates this RPC and loses Stage 5's explicit grants.
-- Restore its documented backend-only authorization; no patient-facing write access.
REVOKE ALL ON FUNCTION public.save_screening_assessment FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_screening_assessment TO service_role;
