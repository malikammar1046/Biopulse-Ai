-- READ ONLY. Review against the intended hosted project before planning any repair.
-- Do not push this checkout's reconstructed local migration history to hosted DBs.
BEGIN TRANSACTION READ ONLY;
SELECT current_database(), current_user;
SELECT table_name,column_name,data_type,is_nullable
FROM information_schema.columns
WHERE table_schema='public' AND table_name IN (
 'medical_reports','report_results','patient_metric_observations','user_notifications',
 'screening_assessments','patient_clinical_state','recommendation_plan_items',
 'recommendation_adherence','recommendation_adherence_mutations')
ORDER BY table_name,ordinal_position;
SELECT c.relname,c.relrowsecurity,p.policyname,p.roles,p.cmd,p.qual,p.with_check
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
LEFT JOIN pg_policies p ON p.schemaname=n.nspname AND p.tablename=c.relname
WHERE n.nspname='public' AND c.relname IN (
 'medical_reports','report_results','patient_metric_observations','user_notifications',
 'screening_assessments','recommendation_plan_items','recommendation_adherence')
ORDER BY c.relname,p.policyname;
SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS arguments,
 p.prosecdef AS security_definer,
 has_function_privilege('authenticated',p.oid,'EXECUTE') AS patient_execute,
 has_function_privilege('anon',p.oid,'EXECUTE') AS anonymous_execute,
 has_function_privilege('service_role',p.oid,'EXECUTE') AS backend_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN (
 'save_screening_assessment','create_medical_report','confirm_medical_report')
ORDER BY p.proname;
SELECT table_name,grantee,privilege_type FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name IN (
 'screening_assessments','patient_metric_observations','user_notifications')
ORDER BY table_name,grantee,privilege_type;
ROLLBACK;
