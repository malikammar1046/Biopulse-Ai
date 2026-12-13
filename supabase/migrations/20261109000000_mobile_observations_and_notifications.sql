-- Additive mobile contract repair. No historical records are rewritten.
CREATE TABLE IF NOT EXISTS public.patient_metric_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  module text NOT NULL DEFAULT 'shared',
  metric_key text NOT NULL CHECK (length(trim(metric_key)) > 0),
  value numeric NOT NULL CHECK (value > '-Infinity'::numeric AND value < 'Infinity'::numeric),
  unit text NOT NULL DEFAULT '',
  observed_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL DEFAULT 'user_entry',
  source_record_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_mobile_metric_owner_time ON public.patient_metric_observations(user_id, metric_key, observed_at DESC);
CREATE INDEX IF NOT EXISTS idx_mobile_metric_owner_module ON public.patient_metric_observations(user_id, module);
ALTER TABLE public.patient_metric_observations ENABLE ROW LEVEL SECURITY;
CREATE POLICY mobile_metric_owner_select ON public.patient_metric_observations FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY mobile_metric_owner_insert ON public.patient_metric_observations FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY mobile_metric_owner_update ON public.patient_metric_observations FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY mobile_metric_owner_delete ON public.patient_metric_observations FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);
REVOKE ALL ON public.patient_metric_observations FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.patient_metric_observations TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  subtitle text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'System' CHECK (category IN ('Reminders', 'System')),
  notification_type text NOT NULL DEFAULT 'system',
  related_entity_id uuid,
  route text,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, related_entity_id, notification_type)
);
CREATE INDEX IF NOT EXISTS idx_mobile_notification_owner_time ON public.user_notifications(user_id, created_at DESC);
ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY mobile_notification_owner_select ON public.user_notifications FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY mobile_notification_owner_insert ON public.user_notifications FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY mobile_notification_owner_update ON public.user_notifications FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY mobile_notification_owner_delete ON public.user_notifications FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);
REVOKE ALL ON public.user_notifications FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_notifications TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
