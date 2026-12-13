CREATE FUNCTION public.sync_screening_metric_observations(
  p_user_id uuid, p_module text, p_candidates jsonb,
  p_observed_at timestamptz, p_source text
) RETURNS SETOF public.patient_metric_observations
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS DISTINCT FROM p_user_id AND current_user <> 'service_role' THEN
    RAISE EXCEPTION 'Cannot synchronize another account' USING ERRCODE = '42501';
  END IF;

  -- Serialize screening batches for this account, including shared measurements.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));
  RETURN QUERY
    INSERT INTO public.patient_metric_observations AS inserted
      (user_id, module, metric_key, value, unit, observed_at, source)
    SELECT p_user_id, c.module, c.metric_key, c.value, c.unit,
      coalesce(p_observed_at, now()), p_source
    FROM pg_catalog.jsonb_to_recordset(p_candidates)
      AS c(module text, metric_key text, value numeric, unit text, tolerance numeric)
    LEFT JOIN LATERAL (
      SELECT o.value FROM public.patient_metric_observations o
      WHERE o.user_id = p_user_id AND o.metric_key = c.metric_key
        AND o.module IN (p_module, 'shared')
      ORDER BY o.observed_at DESC, o.created_at DESC, o.id DESC
      LIMIT 1
    ) latest ON true
    WHERE latest.value IS NULL OR (
      latest.value <> c.value AND abs(latest.value - c.value) >= c.tolerance
    )
    RETURNING inserted.*;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_screening_metric_observations(uuid,text,jsonb,timestamptz,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_screening_metric_observations(uuid,text,jsonb,timestamptz,text) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
