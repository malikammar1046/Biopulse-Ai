BEGIN;
SET LOCAL search_path = public, extensions;
SELECT no_plan();
INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
 ('30000000-0000-4000-8000-000000000001','mobile-contract-a@example.invalid','{}'),
 ('30000000-0000-4000-8000-000000000002','mobile-contract-b@example.invalid','{}');
INSERT INTO public.patient_metric_observations(user_id,metric_key,value) VALUES
 ('30000000-0000-4000-8000-000000000001','weight_kg',70),
 ('30000000-0000-4000-8000-000000000002','weight_kg',80);
INSERT INTO public.user_notifications(user_id,title) VALUES
 ('30000000-0000-4000-8000-000000000001','Synthetic A'),
 ('30000000-0000-4000-8000-000000000002','Synthetic B');
SELECT ok(NOT has_table_privilege('anon','public.user_notifications','SELECT'),'notifications inaccessible anonymously');
SELECT ok(NOT has_table_privilege('anon','public.patient_metric_observations','SELECT'),'observations inaccessible anonymously');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"30000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
SELECT is((SELECT count(*)::int FROM public.patient_metric_observations),1,'observations owner isolated');
SELECT is((SELECT title FROM public.user_notifications),'Synthetic A','notifications owner isolated');
SELECT lives_ok($$UPDATE public.user_notifications SET is_read=true,read_at=now()$$,'owner can mark notifications read');
SELECT throws_ok($$INSERT INTO public.user_notifications(user_id,title) VALUES('30000000-0000-4000-8000-000000000002','Forbidden')$$,'42501',NULL,'cross-account notification insert rejected');
SELECT throws_ok($$INSERT INTO public.patient_metric_observations(user_id,metric_key,value) VALUES('30000000-0000-4000-8000-000000000002','weight_kg',100)$$,'42501',NULL,'cross-account observation insert rejected');
SELECT throws_ok($$UPDATE public.patient_metric_observations SET user_id='30000000-0000-4000-8000-000000000002'$$,'42501',NULL,'observation ownership cannot change');
SELECT throws_ok($$INSERT INTO public.patient_metric_observations(user_id,metric_key,value) VALUES('30000000-0000-4000-8000-000000000001','weight_kg','NaN')$$,'23514',NULL,'nonfinite observation rejected');
SELECT ok(NOT has_function_privilege('authenticated',p.oid,'EXECUTE'),'model output RPC remains backend only') FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname='save_screening_assessment';
SELECT is((SELECT count(*)::int FROM public.sync_screening_metric_observations(
 '30000000-0000-4000-8000-000000000001','female_pcos',
 '[{"module":"shared","metric_key":"weight_kg","value":70,"unit":"kg","tolerance":0.05},{"module":"shared","metric_key":"height_cm","value":165,"unit":"cm","tolerance":0.05}]',
 NULL,'profile_update')),1,'batch inserts new metrics and skips unchanged values');
SELECT is((SELECT count(*)::int FROM public.sync_screening_metric_observations(
 '30000000-0000-4000-8000-000000000001','female_pcos',
 '[{"module":"shared","metric_key":"height_cm","value":165.01,"unit":"cm","tolerance":0.05}]',
 NULL,'profile_update')),0,'batch skips changes below display precision');
SELECT throws_ok($$SELECT public.sync_screening_metric_observations(
 '30000000-0000-4000-8000-000000000002','female_pcos','[]',NULL,'profile_update')$$,
 '42501',NULL,'batch rejects another account');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
