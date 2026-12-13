BEGIN;
SET LOCAL search_path=public,extensions;
SELECT no_plan();
SELECT has_table('public','recommendation_plan_items','server catalog exists');
SELECT has_table('public','recommendation_adherence','dated adherence exists');
SELECT ok(NOT has_table_privilege('authenticated','public.recommendation_plan_items','INSERT'),'catalog is server owned');
SELECT ok(NOT has_table_privilege('authenticated','public.recommendation_adherence','INSERT'),'adherence requires atomic RPC');
SELECT ok(NOT has_function_privilege('anon','public.save_recommendation_adherence(uuid,date,uuid,integer,text,jsonb)','EXECUTE'),'anonymous cannot save');
SELECT ok(has_function_privilege('authenticated','public.save_recommendation_adherence(uuid,date,uuid,integer,text,jsonb)','EXECUTE'),'authenticated RPC granted');
INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
 ('20000000-0000-4000-8000-000000000001','synthetic.p3.f@example.invalid','{"gender":"female","pathway":"female"}'),
 ('20000000-0000-4000-8000-000000000002','synthetic.p3.m@example.invalid','{"gender":"male","pathway":"male"}');
UPDATE public.profiles SET gender='female' WHERE id='20000000-0000-4000-8000-000000000001';
UPDATE public.profiles SET gender='male' WHERE id='20000000-0000-4000-8000-000000000002';
INSERT INTO public.recommendation_plan_items(id,user_id,pathway,plan_version,kind,title,position,details) VALUES
 ('20000000-0000-4000-8000-000000000010','20000000-0000-4000-8000-000000000001','female_pcos','synthetic-v1','meal','Synthetic meal',0,'{"meal_type":"breakfast"}'),
 ('20000000-0000-4000-8000-000000000020','20000000-0000-4000-8000-000000000002','male_hypogonadism','synthetic-v1','habit','Synthetic sleep habit',0,'{"category":"Sleep"}');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',true);
SELECT is((SELECT count(*)::int FROM public.recommendation_plan_items),1,'female sees only owned catalog');
SELECT throws_ok($$SELECT public.save_recommendation_adherence('20000000-0000-4000-8000-000000000020','2026-10-15',gen_random_uuid(),0,'skipped','{}')$$,'42501','Unknown owned item','cannot save another account item');
SELECT throws_ok($$SELECT public.save_recommendation_adherence('20000000-0000-4000-8000-000000000010','2026-10-15',gen_random_uuid(),0,'completed','{}')$$,'22023','Actual food, portion and consumption percentage required','no planned-only food completion');
SELECT lives_ok($$SELECT public.save_recommendation_adherence('20000000-0000-4000-8000-000000000010','2026-10-15','20000000-0000-4000-8000-000000000030',0,'completed','{"food_name":"Synthetic meal","portion_description":"half bowl","consumed_percent":50,"calories":123}')$$,'atomic food save');
SELECT is((SELECT status FROM public.recommendation_adherence WHERE item_id='20000000-0000-4000-8000-000000000010'),'partially_completed','actual consumption drives partial');
SELECT lives_ok($$SELECT public.save_recommendation_adherence('20000000-0000-4000-8000-000000000010','2026-10-15','20000000-0000-4000-8000-000000000030',0,'completed','{"food_name":"Synthetic meal","portion_description":"half bowl","consumed_percent":50,"calories":123}')$$,'same mutation safely retried');
SELECT is((SELECT count(*)::int FROM public.nutrition_food_logs WHERE user_id=auth.uid()),1,'no duplicate canonical food log');
SELECT throws_ok($$SELECT public.save_recommendation_adherence('20000000-0000-4000-8000-000000000010','2026-10-15',gen_random_uuid(),0,'skipped','{}')$$,'40001','Revision conflict','stale update rejected');
DELETE FROM public.nutrition_food_logs WHERE user_id=auth.uid();
SELECT is((SELECT status FROM public.recommendation_adherence WHERE item_id='20000000-0000-4000-8000-000000000010'),'deleted','direct diary delete clears completion and retains retry tombstone');
SELECT throws_ok($$SELECT public.save_recommendation_adherence('20000000-0000-4000-8000-000000000010','2026-10-15','20000000-0000-4000-8000-000000000030',0,'completed','{"food_name":"Synthetic meal","portion_description":"half bowl","consumed_percent":50}')$$,'40001','Revision conflict','delayed original retry cannot recreate deleted activity');
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',true);
SELECT is((SELECT count(*)::int FROM public.recommendation_plan_items),1,'male sees only owned catalog');
SELECT lives_ok($$SELECT public.save_recommendation_adherence('20000000-0000-4000-8000-000000000020','2026-10-15',gen_random_uuid(),0,'completed','{"notes":"Synthetic sleep routine","sleep_hours":7}')$$,'male sleep habit log persists');
SELECT is((SELECT actual->>'sleep_hours' FROM public.recommendation_adherence WHERE user_id=auth.uid()),'7','actual sleep recorded');
RESET ROLE;
UPDATE public.profiles SET pathway='female' WHERE id='20000000-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.save_recommendation_adherence('20000000-0000-4000-8000-000000000020','2026-10-15',gen_random_uuid(),1,'skipped','{}')$$,'42501','Profile pathway mismatch','inconsistent persisted profile cannot bypass pathway checks');
SELECT * FROM finish();
ROLLBACK;
