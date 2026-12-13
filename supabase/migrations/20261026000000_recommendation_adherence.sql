-- LOCAL replay history only. Hosted migration ledger must be reconciled separately.
-- Catalog is server-owned; actual meals/workouts stay in existing canonical tables.
CREATE TABLE public.recommendation_plan_items (
 id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 pathway text NOT NULL CHECK(pathway IN ('female_pcos','male_hypogonadism')),
 plan_version text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('meal','workout','habit')),
 title text NOT NULL,
 weekday integer CHECK(weekday BETWEEN 0 AND 6),
 position integer NOT NULL,
 details jsonb NOT NULL CHECK(jsonb_typeof(details)='object'),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,user_id),
 CHECK((kind='workout') = (weekday IS NOT NULL))
);
CREATE INDEX recommendation_items_owner_version ON public.recommendation_plan_items(user_id,plan_version);
ALTER TABLE public.recommendation_plan_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_catalog ON public.recommendation_plan_items FOR SELECT TO authenticated USING(user_id=(SELECT auth.uid()));
GRANT SELECT ON public.recommendation_plan_items TO authenticated;
GRANT ALL ON public.recommendation_plan_items TO service_role;

-- Composite references prevent ownership reassignment of linked logs.
ALTER TABLE public.nutrition_food_logs ADD CONSTRAINT nutrition_logs_id_owner UNIQUE(id,user_id);
ALTER TABLE public.fitness_logs ADD CONSTRAINT fitness_logs_id_owner UNIQUE(id,user_id);
CREATE TABLE public.recommendation_adherence (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 item_id uuid NOT NULL,
 scheduled_date date NOT NULL,
 status text NOT NULL CHECK(status IN ('completed','partially_completed','skipped','deleted')),
 actual jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(actual)='object'),
 food_log_id uuid UNIQUE,
 fitness_log_id uuid UNIQUE,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 mutation_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(item_id,scheduled_date),
 FOREIGN KEY(item_id,user_id) REFERENCES public.recommendation_plan_items(id,user_id) ON DELETE CASCADE,
 FOREIGN KEY(food_log_id,user_id) REFERENCES public.nutrition_food_logs(id,user_id) ON DELETE CASCADE,
 FOREIGN KEY(fitness_log_id,user_id) REFERENCES public.fitness_logs(id,user_id) ON DELETE CASCADE,
 CHECK(NOT(food_log_id IS NOT NULL AND fitness_log_id IS NOT NULL)),
 CHECK(status<>'skipped' OR (food_log_id IS NULL AND fitness_log_id IS NULL))
);
CREATE INDEX adherence_owner_day ON public.recommendation_adherence(user_id,scheduled_date);
ALTER TABLE public.recommendation_adherence ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_adherence ON public.recommendation_adherence FOR SELECT TO authenticated USING(user_id=(SELECT auth.uid()));
GRANT SELECT ON public.recommendation_adherence TO authenticated;
GRANT ALL ON public.recommendation_adherence TO service_role;

CREATE SCHEMA IF NOT EXISTS pmosense_private;
REVOKE ALL ON SCHEMA pmosense_private FROM PUBLIC;
GRANT USAGE ON SCHEMA pmosense_private TO authenticated;

-- Restricted definer is necessary: the transaction writes a protected adherence
-- table and canonical logs together. Every item is checked against auth.uid().
CREATE OR REPLACE FUNCTION pmosense_private.save_adherence(p_item uuid,p_date date,p_mutation uuid,p_revision integer,p_status text,p_actual jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 item public.recommendation_plan_items;
 old public.recommendation_adherence;
 result public.recommendation_adherence;
 uid uuid := auth.uid();
 food_id uuid;
 fitness_id uuid;
 minutes integer;
 percent numeric;
 effective text := p_status;
 gender text;
 profile_pathway text;
BEGIN
 IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
 SELECT * INTO item FROM public.recommendation_plan_items WHERE id=p_item AND user_id=uid;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown owned item' USING ERRCODE='42501'; END IF;
 SELECT lower(p.gender),p.pathway INTO gender,profile_pathway FROM public.profiles p WHERE p.id=uid;
 IF gender IS NULL OR gender NOT IN ('male','female') OR
    (gender='male')<>(item.pathway='male_hypogonadism') OR
    profile_pathway IS NULL OR
    (CASE WHEN profile_pathway='female' THEN 'female_pcos' WHEN profile_pathway='male' THEN 'male_hypogonadism' ELSE profile_pathway END)<>item.pathway THEN
   RAISE EXCEPTION 'Profile pathway mismatch' USING ERRCODE='42501';
 END IF;
 IF p_date IS NULL OR p_date > CURRENT_DATE + 1 OR p_mutation IS NULL OR p_revision IS NULL OR p_revision<0
    OR (item.weekday IS NOT NULL AND item.weekday<>extract(isodow FROM p_date)::int-1)
    OR p_status NOT IN ('completed','partially_completed','skipped','delete')
    OR p_status IS NULL OR p_actual IS NULL OR jsonb_typeof(p_actual)<>'object' THEN
   RAISE EXCEPTION 'Invalid occurrence or state' USING ERRCODE='22023';
 END IF;
 -- Serializes even concurrent first inserts. Revision check prevents lost edits.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_item::text||':'||p_date::text,0));
 SELECT * INTO old FROM public.recommendation_adherence WHERE item_id=p_item AND scheduled_date=p_date FOR UPDATE;
 IF old.mutation_id=p_mutation THEN RETURN to_jsonb(old); END IF;
 IF coalesce(old.revision,0)<>p_revision THEN RAISE EXCEPTION 'Revision conflict' USING ERRCODE='40001'; END IF;
 food_id:=old.food_log_id; fitness_id:=old.fitness_log_id;
 IF p_status IN ('skipped','delete') THEN
   -- Remove relationship first: log DELETE cascades are also supported from diaries.
   DELETE FROM public.recommendation_adherence WHERE id=old.id;
   DELETE FROM public.nutrition_food_logs WHERE id=food_id AND user_id=uid;
   DELETE FROM public.fitness_logs WHERE id=fitness_id AND user_id=uid;
   food_id:=NULL; fitness_id:=NULL;
   IF p_status='delete' THEN effective:='deleted'; END IF;
 ELSIF item.kind='meal' THEN
   percent:=(p_actual->>'consumed_percent')::numeric;
   IF percent IS NULL OR percent<=0 OR percent>100 OR percent='NaN'::numeric
      OR length(trim(coalesce(p_actual->>'food_name','')))=0
      OR length(trim(coalesce(p_actual->>'portion_description','')))=0 THEN
     RAISE EXCEPTION 'Actual food, portion and consumption percentage required' USING ERRCODE='22023';
   END IF;
   IF EXISTS(SELECT 1 FROM jsonb_each_text(p_actual) a WHERE a.key IN ('calories','protein_g','carbs_g','fat_g') AND
       (a.value::numeric<0 OR a.value::numeric IN ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric))) THEN
     RAISE EXCEPTION 'Invalid nutrients' USING ERRCODE='22023';
   END IF;
   effective:=CASE WHEN percent<100 OR p_status='partially_completed' THEN 'partially_completed' ELSE 'completed' END;
   food_id:=coalesce(food_id,gen_random_uuid());
   INSERT INTO public.nutrition_food_logs(id,user_id,meal_type,food_name,portion_description,logged_at,calories,protein_g,carbs_g,fat_g,notes)
   VALUES(food_id,uid,lower(item.details->>'meal_type'),p_actual->>'food_name',p_actual->>'portion_description',
     (p_date::text||'T12:00:00Z')::timestamptz,(p_actual->>'calories')::numeric,(p_actual->>'protein_g')::numeric,
     (p_actual->>'carbs_g')::numeric,(p_actual->>'fat_g')::numeric,p_actual->>'notes')
   ON CONFLICT(id) DO UPDATE SET food_name=excluded.food_name,portion_description=excluded.portion_description,
     calories=excluded.calories,protein_g=excluded.protein_g,carbs_g=excluded.carbs_g,fat_g=excluded.fat_g,notes=excluded.notes;
 ELSIF item.kind='workout' THEN
   minutes:=(p_actual->>'duration_minutes')::integer;
   IF minutes IS NULL OR minutes<=0 OR minutes>1440 THEN RAISE EXCEPTION 'Actual minutes required' USING ERRCODE='22023'; END IF;
   effective:=CASE WHEN minutes<(item.details->>'duration_mins')::numeric OR p_status='partially_completed' THEN 'partially_completed' ELSE 'completed' END;
   fitness_id:=coalesce(fitness_id,gen_random_uuid());
   INSERT INTO public.fitness_logs(id,user_id,activity_type,activity_name,duration_minutes,occurred_at,notes)
   VALUES(fitness_id,uid,'other',coalesce(nullif(trim(p_actual->>'activity_name'),''),item.title),minutes,p_date,p_actual->>'notes')
   ON CONFLICT(id) DO UPDATE SET activity_name=excluded.activity_name,duration_minutes=excluded.duration_minutes,notes=excluded.notes;
 ELSE
   IF length(trim(coalesce(p_actual->>'notes','')))=0 THEN RAISE EXCEPTION 'Describe actual habit performed' USING ERRCODE='22023'; END IF;
   IF p_actual ? 'sleep_hours' AND lower(coalesce(item.details->>'category',''))<>'sleep' THEN
     RAISE EXCEPTION 'Sleep hours require a sleep habit' USING ERRCODE='22023'; END IF;
   IF p_actual ? 'duration_minutes' AND ((p_actual->>'duration_minutes')::numeric NOT BETWEEN 0 AND 1440 OR (p_actual->>'duration_minutes')::numeric='NaN'::numeric) THEN
     RAISE EXCEPTION 'Invalid habit minutes' USING ERRCODE='22023'; END IF;
   IF p_actual ? 'sleep_hours' AND ((p_actual->>'sleep_hours')::numeric NOT BETWEEN 0 AND 24 OR (p_actual->>'sleep_hours')::numeric='NaN'::numeric) THEN
     RAISE EXCEPTION 'Invalid sleep hours' USING ERRCODE='22023'; END IF;
 END IF;
 INSERT INTO public.recommendation_adherence(user_id,item_id,scheduled_date,status,actual,food_log_id,fitness_log_id,revision,mutation_id)
 VALUES(uid,p_item,p_date,effective,
   CASE WHEN item.kind='meal' THEN p_actual-'food_name'-'portion_description'-'calories'-'protein_g'-'carbs_g'-'fat_g'
        WHEN item.kind='workout' THEN p_actual-'activity_name'-'duration_minutes' ELSE p_actual END,
   food_id,fitness_id,coalesce(old.revision,0)+1,p_mutation)
 ON CONFLICT(item_id,scheduled_date) DO UPDATE SET status=excluded.status,actual=excluded.actual,
   food_log_id=excluded.food_log_id,fitness_log_id=excluded.fitness_log_id,revision=excluded.revision,
   mutation_id=excluded.mutation_id,updated_at=now()
 RETURNING * INTO result;
 RETURN to_jsonb(result);
END $$;
REVOKE ALL ON FUNCTION pmosense_private.save_adherence(uuid,date,uuid,integer,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pmosense_private.save_adherence(uuid,date,uuid,integer,text,jsonb) TO authenticated;
CREATE FUNCTION public.save_recommendation_adherence(p_item uuid,p_date date,p_mutation uuid,p_revision integer,p_status text,p_actual jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT pmosense_private.save_adherence(p_item,p_date,p_mutation,p_revision,p_status,p_actual);
$$;
REVOKE ALL ON FUNCTION public.save_recommendation_adherence(uuid,date,uuid,integer,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_recommendation_adherence(uuid,date,uuid,integer,text,jsonb) TO authenticated;

-- Existing diary deletes remove adherence via FK CASCADE. Edits invalidate stale
-- revisions, preserve occurrence ownership/date, and adjust workout completion.
CREATE OR REPLACE FUNCTION pmosense_private.tracked_log_edit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.recommendation_adherence; target numeric;
BEGIN
 SELECT * INTO r FROM public.recommendation_adherence
 WHERE (TG_TABLE_NAME='fitness_logs' AND fitness_log_id=OLD.id)
    OR (TG_TABLE_NAME='nutrition_food_logs' AND food_log_id=OLD.id) FOR UPDATE;
 IF FOUND THEN
   IF TG_OP='DELETE' THEN
     -- Retain a tombstone so delayed retries cannot recreate a deleted log.
     UPDATE public.recommendation_adherence SET status='deleted',food_log_id=NULL,fitness_log_id=NULL,
       actual='{}',revision=revision+1,mutation_id=gen_random_uuid(),updated_at=now() WHERE id=r.id;
     RETURN OLD;
   END IF;
   IF NEW.user_id<>OLD.user_id OR
      (TG_TABLE_NAME='fitness_logs' AND (to_jsonb(NEW)->>'occurred_at')<>(to_jsonb(OLD)->>'occurred_at')) OR
      (TG_TABLE_NAME='nutrition_food_logs' AND (to_jsonb(NEW)->>'logged_at')<>(to_jsonb(OLD)->>'logged_at')) THEN
     RAISE EXCEPTION 'Edit dated recommendations through adherence tracking' USING ERRCODE='22023'; END IF;
   IF TG_TABLE_NAME='fitness_logs' THEN
     SELECT (details->>'duration_mins')::numeric INTO target FROM public.recommendation_plan_items WHERE id=r.item_id;
   END IF;
   UPDATE public.recommendation_adherence SET revision=revision+1,updated_at=now(),
     status=CASE WHEN target IS NOT NULL AND (to_jsonb(NEW)->>'duration_minutes')::numeric<target THEN 'partially_completed' ELSE status END
   WHERE id=r.id;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION pmosense_private.tracked_log_edit() FROM PUBLIC;
CREATE TRIGGER adherence_food_edit BEFORE UPDATE ON public.nutrition_food_logs FOR EACH ROW EXECUTE FUNCTION pmosense_private.tracked_log_edit();
CREATE TRIGGER adherence_fitness_edit BEFORE UPDATE ON public.fitness_logs FOR EACH ROW EXECUTE FUNCTION pmosense_private.tracked_log_edit();
CREATE TRIGGER adherence_food_delete BEFORE DELETE ON public.nutrition_food_logs FOR EACH ROW EXECUTE FUNCTION pmosense_private.tracked_log_edit();
CREATE TRIGGER adherence_fitness_delete BEFORE DELETE ON public.fitness_logs FOR EACH ROW EXECUTE FUNCTION pmosense_private.tracked_log_edit();
