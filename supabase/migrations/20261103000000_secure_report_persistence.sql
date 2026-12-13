-- Remove fabricated OCR confidence defaults and make report parent/child writes atomic.
ALTER TABLE public.report_results
  ALTER COLUMN ocr_confidence DROP DEFAULT;

CREATE OR REPLACE FUNCTION public.create_medical_report(
  p_report jsonb,
  p_results jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, extensions
AS $$
DECLARE
  owner_id uuid := auth.uid();
  report_id uuid;
  saved_report public.medical_reports;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  report_id := COALESCE(NULLIF(p_report->>'id', '')::uuid, gen_random_uuid());
  IF NULLIF(p_report->>'user_id', '')::uuid IS DISTINCT FROM owner_id THEN
    RAISE EXCEPTION 'Report ownership mismatch' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.medical_reports (
    id, user_id, title, report_type, report_date, file_path, file_name,
    file_size, mime_type, status
  )
  VALUES (
    report_id,
    owner_id,
    p_report->>'title',
    COALESCE(p_report->>'report_type', 'lab'),
    COALESCE((p_report->>'report_date')::date, CURRENT_DATE),
    NULLIF(p_report->>'file_path', ''),
    COALESCE(p_report->>'file_name', 'lab_report.pdf'),
    NULLIF(p_report->>'file_size', '')::bigint,
    COALESCE(p_report->>'mime_type', 'application/octet-stream'),
    COALESCE(p_report->>'status', 'needs_verification')
  )
  RETURNING * INTO saved_report;

  IF jsonb_typeof(COALESCE(p_results, '[]'::jsonb)) = 'array'
     AND jsonb_array_length(COALESCE(p_results, '[]'::jsonb)) > 0 THEN
    INSERT INTO public.report_results (
      id, report_id, test_name, result_value, result_numeric, unit,
      reference_range, reference_low, reference_high, status,
      ocr_confidence, user_verified, explanation
    )
    SELECT
      COALESCE(NULLIF(item.id, '')::uuid, gen_random_uuid()),
      report_id,
      item.test_name,
      item.result_value,
      item.result_numeric,
      COALESCE(item.unit, ''),
      COALESCE(item.reference_range, ''),
      item.reference_low,
      item.reference_high,
      item.status,
      item.ocr_confidence,
      COALESCE(item.user_verified, false),
      COALESCE(item.explanation, '')
    FROM jsonb_to_recordset(p_results) AS item(
      id text,
      test_name text,
      result_value text,
      result_numeric numeric,
      unit text,
      reference_range text,
      reference_low numeric,
      reference_high numeric,
      status text,
      ocr_confidence numeric,
      user_verified boolean,
      explanation text
    );
  END IF;

  RETURN jsonb_build_object('report', to_jsonb(saved_report));
END;
$$;

CREATE OR REPLACE FUNCTION public.confirm_medical_report(
  p_report_id uuid,
  p_results jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, extensions
AS $$
DECLARE
  owner_id uuid := auth.uid();
  existing_report public.medical_reports;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO existing_report
  FROM public.medical_reports
  WHERE id = p_report_id AND user_id = owner_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.report_results WHERE report_id = p_report_id;

  IF jsonb_typeof(COALESCE(p_results, '[]'::jsonb)) = 'array'
     AND jsonb_array_length(COALESCE(p_results, '[]'::jsonb)) > 0 THEN
    INSERT INTO public.report_results (
      id, report_id, test_name, result_value, result_numeric, unit,
      reference_range, reference_low, reference_high, status,
      ocr_confidence, user_verified, explanation
    )
    SELECT
      COALESCE(NULLIF(item.id, '')::uuid, gen_random_uuid()),
      p_report_id,
      item.test_name,
      item.result_value,
      item.result_numeric,
      COALESCE(item.unit, ''),
      COALESCE(item.reference_range, ''),
      item.reference_low,
      item.reference_high,
      item.status,
      item.ocr_confidence,
      true,
      COALESCE(item.explanation, '')
    FROM jsonb_to_recordset(p_results) AS item(
      id text,
      test_name text,
      result_value text,
      result_numeric numeric,
      unit text,
      reference_range text,
      reference_low numeric,
      reference_high numeric,
      status text,
      ocr_confidence numeric,
      user_verified boolean,
      explanation text
    );
  ELSE
    UPDATE public.report_results
    SET user_verified = true
    WHERE report_id = p_report_id;
  END IF;

  UPDATE public.medical_reports
  SET status = 'verified', updated_at = timezone('utc'::text, now())
  WHERE id = p_report_id AND user_id = owner_id;

  RETURN jsonb_build_object('report_id', p_report_id, 'status', 'verified');
END;
$$;

REVOKE ALL ON FUNCTION public.create_medical_report(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_medical_report(jsonb, jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.confirm_medical_report(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_medical_report(uuid, jsonb) TO authenticated, service_role;
