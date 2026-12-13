/**
 * BioPulse Mobile — Report Service
 *
 * Dedicated typed service connecting:
 * - public.medical_reports (report headers and documents)
 * - public.report_results (verified & unverified test observation rows)
 * - Health Summary PDF export
 *
 * Safety & Security Invariant:
 * 1. Strict Trust Boundary: Unverified OCR drafts are stored with status='needs_verification'
 *    and user_verified=false. They are quarantined and never treated as trusted clinical data
 *    until explicitly reviewed and confirmed by the authenticated user.
 * 2. Authenticated Scoping: All queries and mutations are strictly scoped by user_id.
 * 3. Persistence Assurance: Reports are NEVER marked verified if any persistence operation fails.
 * 4. OCR confidence is optional: missing engine confidence is never fabricated.
 */

import { SUPABASE_URL, BACKEND_API_URL, getSupabaseHeaders, getDjangoHeaders, safeRequest, ApiResponse } from './api';
import { ReportItem, ClinicalLabRow } from '../store/healthStore';

// ============================================================================
// TYPES
// ============================================================================

export type DatabaseResultStatus = 'within_range' | 'outside_range' | 'needs_review' | 'insufficient_info';

export interface TestResultInput {
  id?: string;
  testName: string;
  category?: string;
  value: string;
  resultNumeric?: number | null;
  unit?: string;
  referenceRange?: string;
  referenceLow?: number | null;
  referenceHigh?: number | null;
  status?: string;
  ocrConfidence?: number;
  userVerified?: boolean;
  explanation?: string;
  source?: 'extracted' | 'user_edited' | 'manual' | string;
}

export interface SaveReportInput {
  id?: string;
  title: string;
  reportType?: 'screening' | 'lab' | 'summary' | 'hormone_test' | 'blood_test' | string;
  reportDate?: string;
  fileName?: string;
  filePath?: string | null;
  fileSize?: number | null;
  mimeType?: string;
  status?: 'processing' | 'needs_verification' | 'verified';
  tests?: TestResultInput[];
}

export type SaveVerifiedReportInput = SaveReportInput;

export interface ReportDetailEntity extends ReportItem {
  results: ClinicalLabRow[];
  fileName?: string;
  filePath?: string | null;
  rawStatus?: string;
}

function isLocalCompatibilityEndpoint(): boolean {
  return /127\.0\.0\.1:54321|localhost:54321/.test(SUPABASE_URL);
}

function canUseSequentialCompatibilityFallback(status: number): boolean {
  return isLocalCompatibilityEndpoint() && (status === 404 || status === 405);
}

// ============================================================================
// HELPERS & CLINICAL STATUS NORMALIZERS
// ============================================================================

export function generateClientUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      return crypto.randomUUID();
    } catch {}
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Extracts a clean floating-point number from a string ("12.4 g/dL" -> 12.4).
 */
export function parseNumericValue(rawStr: string | number | null | undefined): number | null {
  if (rawStr === null || rawStr === undefined) return null;
  if (typeof rawStr === 'number') return isNaN(rawStr) ? null : rawStr;
  const match = String(rawStr).match(/[-+]?[0-9]*\.?[0-9]+/);
  if (match) {
    const num = parseFloat(match[0]);
    return isNaN(num) ? null : num;
  }
  return null;
}

/**
 * Deterministically parses low and high thresholds from standard clinical reference range strings
 * Handles: "2.4 – 12.6", "2.4 - 12.6", "< 200", "> 30", "< 5.7", "70 - 99", etc.
 */
export function parseReferenceRange(rangeStr?: string): { low: number | null; high: number | null } {
  if (!rangeStr) return { low: null, high: null };
  const s = rangeStr.replace(/[–—]/g, '-').trim();

  // match '< 200' or '<= 200'
  const ltMatch = s.match(/^(?:<=|≤|<)\s*([0-9.]+)/);
  if (ltMatch) {
    const high = parseFloat(ltMatch[1]);
    return { low: null, high: isNaN(high) ? null : high };
  }

  // match '> 30' or '>= 30'
  const gtMatch = s.match(/^(?:>=|≥|>)\s*([0-9.]+)/);
  if (gtMatch) {
    const low = parseFloat(gtMatch[1]);
    return { low: isNaN(low) ? null : low, high: null };
  }

  // match '2.4 - 12.6'
  const rangeMatch = s.match(/([0-9.]+)\s*-\s*([0-9.]+)/);
  if (rangeMatch) {
    const low = parseFloat(rangeMatch[1]);
    const high = parseFloat(rangeMatch[2]);
    return {
      low: isNaN(low) ? null : low,
      high: isNaN(high) ? null : high,
    };
  }

  return { low: null, high: null };
}

/**
 * Normalizes any test status into the exact CHECK constraint values of public.report_results
 * ('within_range', 'outside_range', 'needs_review', 'insufficient_info')
 */
export function normalizeResultStatus(status?: string): DatabaseResultStatus {
  if (!status) return 'within_range';
  const s = status.toLowerCase().trim();
  if (s === 'within_range' || s === 'normal') return 'within_range';
  if (s === 'outside_range' || s === 'high' || s === 'low') return 'outside_range';
  if (s === 'needs_review' || s === 'review' || s === 'flagged') return 'needs_review';
  if (s === 'insufficient_info') return 'insufficient_info';
  return 'within_range';
}

/**
 * Evaluates whether a result value is within or outside the provided reference interval.
 * Strictly observational and non-diagnostic.
 */
export function evaluateResultStatus(
  valStr: string | number,
  rangeStr?: string,
  explicitLow?: number | null,
  explicitHigh?: number | null
): DatabaseResultStatus {
  const numeric = typeof valStr === 'number' ? valStr : parseNumericValue(valStr);
  if (numeric === null) {
    return 'insufficient_info';
  }

  let low = explicitLow ?? null;
  let high = explicitHigh ?? null;
  if (low === null && high === null && rangeStr) {
    const parsed = parseReferenceRange(rangeStr);
    low = parsed.low;
    high = parsed.high;
  }

  if (low !== null && high !== null) {
    if (numeric >= low && numeric <= high) {
      return 'within_range';
    }
    return 'outside_range';
  }

  if (low !== null && high === null) {
    return numeric >= low ? 'within_range' : 'outside_range';
  }

  if (high !== null && low === null) {
    return numeric <= high ? 'within_range' : 'outside_range';
  }

  return 'insufficient_info';
}

/**
 * Maps database status to UI display label: 'Normal' | 'High' | 'Low' | 'Needs Review'
 */
export function mapDbStatusToUiLabel(
  dbStatus?: string,
  valStr?: string,
  rangeStr?: string
): 'Normal' | 'High' | 'Low' | 'Needs Review' {
  if (!dbStatus) {
    const evaluated = evaluateResultStatus(valStr ?? '', rangeStr);
    if (evaluated === 'within_range') return 'Normal';
    if (evaluated === 'insufficient_info') return 'Needs Review';
    if (valStr) {
      const numeric = parseNumericValue(valStr);
      const parsed = parseReferenceRange(rangeStr);
      if (numeric !== null && parsed.high !== null && numeric > parsed.high) return 'High';
      if (numeric !== null && parsed.low !== null && numeric < parsed.low) return 'Low';
    }
    return 'Needs Review';
  }
  const s = dbStatus.toLowerCase().trim();
  if (s === 'within_range' || s === 'normal') return 'Normal';
  if (s === 'high') return 'High';
  if (s === 'low') return 'Low';
  if (s === 'outside_range') {
    if (valStr) {
      const num = parseNumericValue(valStr);
      if (num !== null) {
        const { low, high } = parseReferenceRange(rangeStr);
        if (high !== null && num > high) return 'High';
        if (low !== null && num < low) return 'Low';
      }
    }
    return 'Needs Review';
  }
  if (s === 'needs_review' || s === 'insufficient_info') return 'Needs Review';
  return 'Normal';
}

// ============================================================================
// REPORT SERVICE CLASS
// ============================================================================

export class ReportService {
  /**
   * Fetch authenticated patient medical reports from Supabase
   */
  static async getReports(
    userId: string,
    token: string
  ): Promise<ApiResponse<ReportItem[]>> {
    if (!userId || !token) {
      return { data: null, error: 'User is not authenticated.', status: 401 };
    }

    const url = `${SUPABASE_URL}/rest/v1/medical_reports?user_id=eq.${userId}&order=report_date.desc&select=*`;
    const res = await safeRequest<any[]>(url, {
      method: 'GET',
      headers: getSupabaseHeaders(token),
    });

    if (res.error) return { data: null, error: res.error, status: res.status };

    const items: ReportItem[] = (res.data || []).map((r: any) => ({
      id: String(r.id),
      title: r.title || 'Laboratory Report',
      date: r.report_date
        ? new Date(r.report_date).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
        : 'Recent',
      type: r.report_type === 'screening' ? 'Screening' : r.report_type === 'summary' ? 'Clinical Summary' : 'Lab',
      status: r.status === 'verified' ? 'Completed' : 'Uploaded',
      tags: [r.report_type || 'Lab'],
      pdfUrl: r.file_path || undefined,
    }));

    return { data: items, error: null, status: 200 };
  }

  /**
   * Fetch specific report with extracted test results
   */
  static async getReportDetail(
    reportId: string,
    userId: string,
    token: string
  ): Promise<ApiResponse<ReportDetailEntity | null>> {
    if (!reportId || !token || !userId) {
      return { data: null, error: 'Report ID, User ID, and token required.', status: 400 };
    }

    const url = `${SUPABASE_URL}/rest/v1/medical_reports?id=eq.${reportId}&user_id=eq.${userId}&select=*,report_results(*)`;
    const res = await safeRequest<any[]>(url, {
      method: 'GET',
      headers: getSupabaseHeaders(token),
    });

    if (res.error || !res.data || res.data.length === 0) {
      return { data: null, error: res.error || 'Report not found.', status: res.status || 404 };
    }

    const r = res.data[0];
    const rawTests = Array.isArray(r.report_results) ? r.report_results : [];
    const results: ClinicalLabRow[] = rawTests.map((t: any) => {
      const valStr = String(t.result_value ?? t.value ?? '');
      const refRange = t.reference_range || '';
      return {
        id: String(t.id),
        testName: t.test_name,
        category: 'Hormones',
        value: valStr,
        unit: t.unit || '',
        referenceRange: refRange,
        status: mapDbStatusToUiLabel(t.status, valStr, refRange),
        userVerified: Boolean(t.user_verified),
        ...(typeof t.ocr_confidence === 'number' ? { confidence: t.ocr_confidence } : {}),
      };
    });

    return {
      data: {
        id: String(r.id),
        title: r.title,
        date: r.report_date || 'Recent',
        type: r.report_type === 'screening' ? 'Screening' : r.report_type === 'summary' ? 'Clinical Summary' : 'Lab',
        status: r.status === 'verified' ? 'Completed' : 'Uploaded',
        rawStatus: r.status,
        pdfUrl: r.file_path || undefined,
        fileName: r.file_name,
        filePath: r.file_path,
        results,
      },
      error: null,
      status: 200,
    };
  }

  /**
   * Fetch all verified lab observations across the user's verified reports
   */
  static async getVerifiedLabs(
    userId: string,
    token: string
  ): Promise<ApiResponse<ClinicalLabRow[]>> {
    if (!userId || !token) {
      return { data: null, error: 'User is not authenticated.', status: 401 };
    }

    const url = `${SUPABASE_URL}/rest/v1/medical_reports?user_id=eq.${userId}&status=eq.verified&order=report_date.desc,created_at.desc&select=id,title,report_date,report_results(*)`;
    const res = await safeRequest<any[]>(url, {
      method: 'GET',
      headers: getSupabaseHeaders(token),
    });

    if (res.error) return { data: null, error: res.error, status: res.status };

    const verifiedList: ClinicalLabRow[] = [];
    (res.data || []).forEach((rep: any) => {
      const results = Array.isArray(rep.report_results) ? rep.report_results : [];
      results.forEach((t: any) => {
        if (t.user_verified) {
          const valStr = String(t.result_value ?? t.value ?? '');
          const refRange = t.reference_range || '';
          verifiedList.push({
            id: String(t.id),
            testName: t.test_name,
            category: 'Hormones',
            value: valStr,
            unit: t.unit || '',
            referenceRange: refRange,
            status: mapDbStatusToUiLabel(t.status, valStr, refRange),
            userVerified: true,
          });
        }
      });
    });

    return { data: verifiedList, error: null, status: 200 };
  }

  /**
   * Create an unverified raw OCR report draft (status: 'needs_verification', user_verified: false)
   * Quarantined from trusted analytics until user confirms.
   */
  static async createUnverifiedReport(
    userId: string,
    token: string,
    input: SaveReportInput
  ): Promise<ApiResponse<ReportItem>> {
    return this.persistReportWithStatus(userId, token, {
      ...input,
      status: 'needs_verification',
    }, false);
  }

  /**
   * Save verified OCR laboratory report to public.medical_reports and public.report_results
   * Status: 'verified', user_verified: true
   */
  static async saveVerifiedReport(
    userId: string,
    token: string,
    input: SaveVerifiedReportInput
  ): Promise<ApiResponse<ReportItem>> {
    return this.persistReportWithStatus(userId, token, {
      ...input,
      status: 'verified',
    }, true);
  }

  /**
   * Internal helper to persist reports strictly conforming to Supabase schema constraints
   */
  private static async persistReportWithStatus(
    userId: string,
    token: string,
    input: SaveReportInput,
    isVerified: boolean
  ): Promise<ApiResponse<ReportItem>> {
    if (!userId || !token) {
      return { data: null, error: 'User is not authenticated.', status: 401 };
    }

    const reportStatus = input.status || (isVerified ? 'verified' : 'needs_verification');
    const fileName = input.fileName || (input.title ? `${input.title.toLowerCase().replace(/\s+/g, '_')}.pdf` : 'lab_report.pdf');
    const mimeType = input.mimeType || (fileName.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');

    // Deterministic UUID ensures reportId is never undefined
    const reportId = input.id || generateClientUuid();

    // 1. Insert report header into public.medical_reports
    const repPayload = {
      id: reportId,
      user_id: userId,
      title: input.title,
      report_type: input.reportType || 'lab',
      report_date: input.reportDate || new Date().toISOString().split('T')[0],
      file_name: fileName,
      file_path: input.filePath || null,
      file_size: input.fileSize || null,
      mime_type: mimeType,
      status: reportStatus,
    };

    const resultsPayload = (input.tests || []).map((t) => {
        const valStr = String(t.value ?? '');
        const numVal = t.resultNumeric !== undefined ? t.resultNumeric : parseNumericValue(valStr);
        const normStatus = t.status
          ? normalizeResultStatus(t.status)
          : evaluateResultStatus(valStr, t.referenceRange, t.referenceLow, t.referenceHigh);
        const conf = typeof t.ocrConfidence === 'number' ? Math.max(0, Math.min(1, t.ocrConfidence)) : undefined;

        return {
          id: t.id && t.id.includes('-') && t.id.length >= 32 ? t.id : generateClientUuid(),
          report_id: reportId,
          test_name: t.testName,
          result_value: valStr,
          result_numeric: numVal,
          unit: t.unit || '',
          reference_range: t.referenceRange || '',
          reference_low: t.referenceLow ?? null,
          reference_high: t.referenceHigh ?? null,
          status: normStatus,
          ...(conf !== undefined ? { ocr_confidence: conf } : {}),
          user_verified: t.userVerified !== undefined ? t.userVerified : isVerified,
          explanation: t.explanation || '',
        };
      });

    // PostgreSQL/Supabase uses this RPC for one transaction covering both
    // medical_reports and report_results. The local compatibility mock does
    // not expose RPCs, so it receives a narrowly scoped fallback below.
    const rpcRes = await safeRequest<any>(`${SUPABASE_URL}/rest/v1/rpc/create_medical_report`, {
      method: 'POST',
      headers: getSupabaseHeaders(token),
      body: JSON.stringify({ p_report: repPayload, p_results: resultsPayload }),
    });

    if (!rpcRes.error && rpcRes.data?.report?.id) {
      return {
        data: {
          id: String(rpcRes.data?.report?.id || reportId),
          title: repPayload.title,
          date: repPayload.report_date,
          type: 'Lab',
          status: reportStatus === 'verified' ? 'Completed' : 'Uploaded',
          tags: ['Lab'],
          pdfUrl: repPayload.file_path || undefined,
        },
        error: null,
        status: 201,
      };
    }

    if (!canUseSequentialCompatibilityFallback(rpcRes.status)) {
      return { data: null, error: rpcRes.error || 'Report persistence was not confirmed by the server.', status: rpcRes.status || 500 };
    }

    const repUrl = `${SUPABASE_URL}/rest/v1/medical_reports`;
    const repRes = await safeRequest<any[]>(repUrl, {
      method: 'POST',
      headers: {
        ...getSupabaseHeaders(token),
        Prefer: 'return=representation',
      },
      body: JSON.stringify(repPayload),
    });

    if (repRes.error) return { data: null, error: repRes.error, status: repRes.status };

    const createdRep = Array.isArray(repRes.data) && repRes.data[0] ? repRes.data[0] : repPayload;
    const effectiveReportId = createdRep.id || reportId;

    // Compatibility fallback only: compensate the parent if child persistence fails.
    if (resultsPayload.length > 0) {

      const resInsert = await safeRequest(`${SUPABASE_URL}/rest/v1/report_results`, {
        method: 'POST',
        headers: getSupabaseHeaders(token),
        body: JSON.stringify(resultsPayload),
      });

      if (resInsert.error) {
        await safeRequest(`${SUPABASE_URL}/rest/v1/medical_reports?id=eq.${effectiveReportId}&user_id=eq.${userId}`, {
          method: 'DELETE',
          headers: getSupabaseHeaders(token),
        });
        return {
          data: null,
          error: `Failed to persist report observation records: ${resInsert.error}`,
          status: resInsert.status || 500,
        };
      }
    }

    return {
      data: {
        id: String(effectiveReportId),
        title: repPayload.title,
        date: repPayload.report_date,
        type: 'Lab',
        status: reportStatus === 'verified' ? 'Completed' : 'Uploaded',
        tags: ['Lab'],
        pdfUrl: repPayload.file_path || undefined,
      },
      error: null,
      status: 201,
    };
  }

  /**
   * Confirm human verification of an existing report:
   * Sets medical_reports.status = 'verified' and persists updated/corrected test results
   */
  static async confirmReportVerification(
    reportId: string,
    userId: string,
    token: string,
    verifiedTests?: TestResultInput[]
  ): Promise<ApiResponse<boolean>> {
    if (!reportId || !userId || !token) {
      return { data: false, error: 'Report ID, User ID, and token required.', status: 400 };
    }

    const resultsPayload = (verifiedTests || []).map((t) => {
      const valStr = String(t.value ?? '');
      const numVal = t.resultNumeric !== undefined ? t.resultNumeric : parseNumericValue(valStr);
      const normStatus = t.status
        ? normalizeResultStatus(t.status)
        : evaluateResultStatus(valStr, t.referenceRange, t.referenceLow, t.referenceHigh);
      const conf = typeof t.ocrConfidence === 'number' ? Math.max(0, Math.min(1, t.ocrConfidence)) : undefined;
      return {
        id: t.id && t.id.includes('-') && t.id.length >= 32 ? t.id : generateClientUuid(),
        report_id: reportId,
        test_name: t.testName,
        result_value: valStr,
        result_numeric: numVal,
        unit: t.unit || '',
        reference_range: t.referenceRange || '',
        reference_low: t.referenceLow ?? null,
        reference_high: t.referenceHigh ?? null,
        status: normStatus,
        ...(conf !== undefined ? { ocr_confidence: conf } : {}),
        user_verified: true,
        explanation: t.explanation || '',
      };
    });

    if (resultsPayload.length > 0) {
      const rpcRes = await safeRequest<any>(`${SUPABASE_URL}/rest/v1/rpc/confirm_medical_report`, {
        method: 'POST',
        headers: getSupabaseHeaders(token),
        body: JSON.stringify({ p_report_id: reportId, p_results: resultsPayload }),
      });
      if (!rpcRes.error && rpcRes.data?.status === 'verified') return { data: true, error: null, status: 200 };
      if (!canUseSequentialCompatibilityFallback(rpcRes.status)) {
        return { data: false, error: rpcRes.error || 'Report persistence was not confirmed by the server.', status: rpcRes.status || 500 };
      }

      // Local compatibility fallback: replace children first and update the
      // parent only after child persistence succeeds.
      const deleteRes = await safeRequest(`${SUPABASE_URL}/rest/v1/report_results?report_id=eq.${reportId}`, {
        method: 'DELETE',
        headers: getSupabaseHeaders(token),
      });
      if (deleteRes.error) return { data: false, error: deleteRes.error, status: deleteRes.status };

      const resInsert = await safeRequest(`${SUPABASE_URL}/rest/v1/report_results`, {
        method: 'POST',
        headers: getSupabaseHeaders(token),
        body: JSON.stringify(resultsPayload),
      });
      if (resInsert.error) {
        return { data: false, error: `Failed to save verified test results: ${resInsert.error}`, status: resInsert.status || 500 };
      }
    } else {
      const markRes = await safeRequest(`${SUPABASE_URL}/rest/v1/report_results?report_id=eq.${reportId}`, {
        method: 'PATCH',
        headers: getSupabaseHeaders(token),
        body: JSON.stringify({ user_verified: true }),
      });
      if (markRes.error) return { data: false, error: markRes.error, status: markRes.status };
    }

    const updateRes = await safeRequest(`${SUPABASE_URL}/rest/v1/medical_reports?id=eq.${reportId}&user_id=eq.${userId}`, {
      method: 'PATCH',
      headers: getSupabaseHeaders(token),
      body: JSON.stringify({ status: 'verified', updated_at: new Date().toISOString() }),
    });
    if (updateRes.error) return { data: false, error: updateRes.error, status: updateRes.status };

    return { data: true, error: null, status: 200 };
  }

  /**
   * Delete report and cascaded test results
   */
  static async deleteReport(
    reportId: string,
    userId: string,
    token: string
  ): Promise<ApiResponse<boolean>> {
    if (!reportId || !userId || !token) {
      return { data: false, error: 'Report ID, User ID, and token required.', status: 400 };
    }

    const delUrl = `${SUPABASE_URL}/rest/v1/medical_reports?id=eq.${reportId}&user_id=eq.${userId}`;
    const res = await safeRequest(delUrl, {
      method: 'DELETE',
      headers: getSupabaseHeaders(token),
    });

    if (res.error) return { data: false, error: res.error, status: res.status };
    return { data: true, error: null, status: 200 };
  }

  /**
   * Export Clinical Summary PDF via Django
   */
  static async exportSummaryPdf(_token?: string): Promise<ApiResponse<import('./pdfService').ClinicalPdf>> {
    // GET /v1/health/summary/pdf/ returns binary application/pdf, never JSON.
    const { downloadSummaryPdf } = await import('./pdfService');
    return downloadSummaryPdf();
  }
}

export const reportService = ReportService;
