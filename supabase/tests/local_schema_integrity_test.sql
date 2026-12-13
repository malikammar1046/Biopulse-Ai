-- Local-only synthetic schema/RLS smoke tests. No persistent fixture data.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
SELECT no_plan();

SELECT has_table('public', name, name || ' exists') FROM unnest(ARRAY[
 'profiles','cycle_records','symptom_records','medical_reports','report_results',
 'care_circle_members','care_circle_permissions','care_circle_invitations',
 'fitness_logs','medications','medication_logs','appointments',
 'nutrition_plans','food_logs','nutrition_food_logs','patient_clinical_state',
 'screening_assessments','pcos_ultrasound_assessments','lifestyle_recommendations'
]) AS t(name);
SELECT is((SELECT count(*)::int FROM supabase_migrations.schema_migrations),23,'all 23 migrations recorded');
SELECT is((SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND NOT c.relrowsecurity),0,'every public application table has RLS');
SELECT ok((SELECT relforcerowsecurity FROM pg_class WHERE oid='public.pcos_assessments_legacy'::regclass),'legacy assessment RLS forced');
SELECT ok((SELECT reloptions @> ARRAY['security_invoker=on'] FROM pg_class WHERE oid='public.pcos_assessments'::regclass),'compatibility view respects underlying RLS');
SELECT is((SELECT count(*)::int FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace AND NOT convalidated),0,'all public foreign keys validated');
SELECT ok(EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.profiles'::regclass AND confrelid='auth.users'::regclass AND contype='f'),'profile references auth user');
SELECT ok(EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.report_results'::regclass AND confrelid='public.medical_reports'::regclass AND contype='f'),'report results reference medical reports');
SELECT ok(EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.pcos_ultrasound_assessments'::regclass AND confrelid='public.screening_assessments'::regclass AND contype='f'),'ultrasound references canonical assessment');
SELECT ok(NOT has_table_privilege('authenticated','public.screening_assessments','INSERT'),'assessment writes remain backend-only');
SELECT ok(NOT has_table_privilege('authenticated','public.pcos_assessments_legacy','SELECT'),'legacy assessment inaccessible to clients');
SELECT ok(NOT has_table_privilege('anon','public.profiles','SELECT'),'anonymous cannot read profiles');
SELECT ok(NOT has_table_privilege('service_role','public.pcos_assessments_legacy','UPDATE'),'backend archive remains read-only');
SELECT ok(NOT has_function_privilege('authenticated',p.oid,'EXECUTE'),'assessment RPC not executable by patient') FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname='save_screening_assessment';
SELECT ok(has_function_privilege('service_role',p.oid,'EXECUTE'),'assessment RPC executable by backend') FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname='save_screening_assessment';
SELECT ok(EXISTS(SELECT 1 FROM storage.buckets WHERE id='medical-reports' AND NOT public),'private reports storage bucket exists');
SELECT ok(EXISTS(SELECT 1 FROM storage.buckets WHERE id='profile-avatars'),'avatar bucket exists');
SELECT ok(EXISTS(SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname='idx_nutrition_plans_one_active_per_user'),'one active nutrition plan index');
SELECT ok(EXISTS(SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname='idx_screening_assessments_one_active'),'one active assessment per module index');
SELECT has_column('public','profiles','food_allergies','nutrition preferences migrated');
SELECT has_column('public','profiles','gender','gender migrated');
SELECT has_column('public','profiles','waist_cm','existing application waist measurement contract');
SELECT has_column('public','profiles','hip_cm','existing application hip measurement contract');
SELECT has_column('public','screening_assessments','shap_explanation','SHAP columns migrated');

-- Deliberately synthetic, reserved example.invalid addresses; trigger creates profiles.
INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
 ('10000000-0000-4000-8000-000000000001','synthetic-female@example.invalid','{"full_name":"Synthetic female","gender":"female","pathway":"female"}'),
 ('10000000-0000-4000-8000-000000000002','synthetic-male@example.invalid','{"full_name":"Synthetic male","gender":"male","pathway":"male"}');
SELECT is((SELECT gender FROM public.profiles WHERE id='10000000-0000-4000-8000-000000000001'),'female','signup trigger stores female profile');
SELECT is((SELECT pathway FROM public.profiles WHERE id='10000000-0000-4000-8000-000000000002'),'male','signup trigger stores male pathway');
INSERT INTO public.lifestyle_recommendations(user_id,module,context_version,payload_json) VALUES
 ('10000000-0000-4000-8000-000000000001','female_pcos','synthetic','{"synthetic":true}'),
 ('10000000-0000-4000-8000-000000000002','male_hypogonadism','synthetic','{"synthetic":true}');
INSERT INTO public.patient_clinical_state(user_id,module) VALUES
 ('10000000-0000-4000-8000-000000000001','female_pcos'),
 ('10000000-0000-4000-8000-000000000002','male_hypogonadism');
INSERT INTO public.nutrition_plans(user_id,start_date,end_date) VALUES
 ('10000000-0000-4000-8000-000000000001',CURRENT_DATE,CURRENT_DATE+6),
 ('10000000-0000-4000-8000-000000000002',CURRENT_DATE,CURRENT_DATE+6);

-- Exercise the actual backend-only assessment RPC using synthetic model metadata.
SET LOCAL ROLE service_role;
SELECT lives_ok($$SELECT public.save_screening_assessment('10000000-0000-4000-8000-000000000001','female_pcos','tier_1','[1]','synthetic','test',0.2,20,0.5,'synthetic','synthetic','synthetic','{}','{}','[]','[]',2,'Synthetic fixture only')$$,'backend saves synthetic female assessment');
SELECT lives_ok($$SELECT public.save_screening_assessment('10000000-0000-4000-8000-000000000002','male_hypogonadism','tier_1','[1]','synthetic','test',0.2,20,0.5,'synthetic','synthetic','synthetic','{}','{}','[]','[]',2,'Synthetic fixture only')$$,'backend saves synthetic male assessment');
RESET ROLE;
INSERT INTO public.care_circle_members(id,patient_id,member_email,member_name,role,invite_token) VALUES
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','synthetic-male@example.invalid','Synthetic invited member','family','synthetic-invitation-token-0001');
INSERT INTO public.care_circle_invitations(patient_id,invite_email,member_name,role,token,member_id) VALUES
 ('10000000-0000-4000-8000-000000000001','synthetic-male@example.invalid','Synthetic invited member','family','synthetic-invitation-token-0001','20000000-0000-4000-8000-000000000001');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
SELECT is((SELECT count(*)::int FROM public.profiles),1,'female reads only own profile');
SELECT is((SELECT module FROM public.screening_assessments),'female_pcos','female assessment isolation');
SELECT is((SELECT count(*)::int FROM public.pcos_assessments),1,'compatibility view returns own female assessment');
SELECT is((SELECT module FROM public.lifestyle_recommendations),'female_pcos','female reads only own recommendation pathway');
SELECT is((SELECT count(*)::int FROM public.patient_clinical_state),1,'clinical state isolated');
SELECT is((SELECT count(*)::int FROM public.nutrition_plans),1,'nutrition plan isolated');
SELECT lives_ok($$INSERT INTO public.nutrition_food_logs(user_id,meal_type,food_name,calories) VALUES('10000000-0000-4000-8000-000000000001','breakfast','Synthetic meal',300)$$,'own meal log accepted');
SELECT lives_ok($$INSERT INTO public.fitness_logs(user_id,activity_type,activity_name,duration_minutes) VALUES('10000000-0000-4000-8000-000000000001','walking','Synthetic walk',15)$$,'own fitness log accepted');
SELECT throws_ok($$INSERT INTO public.nutrition_food_logs(user_id,meal_type,food_name) VALUES('10000000-0000-4000-8000-000000000002','breakfast','Forbidden cross-account fixture')$$,'42501',NULL,'cross-account food insert denied');
SELECT throws_ok($$INSERT INTO public.fitness_logs(user_id,activity_type,activity_name,duration_minutes) VALUES('10000000-0000-4000-8000-000000000002','walking','Forbidden cross-account fixture',15)$$,'42501',NULL,'cross-account fitness insert denied');
SELECT throws_ok($$UPDATE public.lifestyle_recommendations SET user_id='10000000-0000-4000-8000-000000000002' WHERE module='female_pcos'$$,'42501',NULL,'recommendation ownership cannot be reassigned');
SELECT set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated","email":"synthetic-male@example.invalid"}',true);
SELECT is((SELECT module FROM public.lifestyle_recommendations),'male_hypogonadism','male reads only own recommendations');
SELECT is((SELECT module FROM public.screening_assessments),'male_hypogonadism','male assessment isolation');
SELECT is((SELECT count(*)::int FROM public.pcos_assessments),0,'male cannot see female compatibility view');
SELECT is(public.get_care_invitation_info('synthetic-invitation-token-0001')->>'isValid','true','invitation metadata works without legacy aliases');
SELECT is(public.accept_care_circle_invitation('synthetic-invitation-token-0001')->>'success','true','invitation acceptance works with canonical columns');

SELECT is((SELECT count(*)::int FROM public.nutrition_food_logs),0,'male cannot see female meal log');
SELECT is((SELECT count(*)::int FROM public.fitness_logs),0,'male cannot see female fitness log');
RESET ROLE;
SELECT throws_ok($$INSERT INTO public.fitness_logs(user_id,activity_type,activity_name,duration_minutes) VALUES('10000000-0000-4000-8000-999999999999','walking','Invalid FK fixture',15)$$,'23503',NULL,'fitness user foreign key enforced');
SELECT * FROM finish();
ROLLBACK;

