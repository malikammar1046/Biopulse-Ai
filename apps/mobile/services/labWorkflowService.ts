import { mobileSupabaseAuth } from '../lib/supabase';
import { CanonicalAssessmentPathway, mapVerifiedLabsToTier2Inputs, submitTier2AssessmentWithStatus } from './assessmentService';
import type { ClinicalLabRow } from '../store/healthStore';

export interface LabCheckpoint { fingerprint?: string; reportId?: string }
export interface LabWorkflowResult { saved: boolean; assessed: boolean; message: string | null; reportId?: string }

/** A failed inference retries the already-saved report, rather than creating duplicates. */
export async function submitVerifiedLabWorkflow(options: {
  rows: ClinicalLabRow[]; module: CanonicalAssessmentPathway; reportId?: string;
  checkpoint: LabCheckpoint;
  persist: (rows: ClinicalLabRow[], reportId?: string) => Promise<string | void>;
  refresh: () => Promise<void>;
}): Promise<LabWorkflowResult> {
  const owner = mobileSupabaseAuth.getSession()?.user.id;
  if (!owner) return { saved: false, assessed: false, message: 'Sign in before saving clinical labs.' };
  const fingerprint = JSON.stringify([owner, options.module, options.rows.map(({ id: _id, ...row }) => row)]);
  let saved = options.checkpoint.fingerprint === fingerprint;
  try {
    if (!saved) {
      const id = await options.persist(options.rows, options.reportId ?? options.checkpoint.reportId);
      saved = true;
      options.checkpoint.fingerprint = fingerprint;
      options.checkpoint.reportId = id || options.reportId;
    }
    if (mobileSupabaseAuth.getSession()?.user.id !== owner) throw new Error('Account changed. Reload your reports.');
    const { inputs, rejected } = mapVerifiedLabsToTier2Inputs(options.rows, options.module);
    if (!Object.keys(inputs).length) return { saved, assessed: false, reportId: options.checkpoint.reportId, message: 'Labs saved. No results matched this model’s supported tests and units. You can review them in Reports.' };
    const result = await submitTier2AssessmentWithStatus(inputs, options.module, owner);
    if (result.error || !result.data) throw new Error(result.error || 'Tier 2 screening did not return a result.');
    if (mobileSupabaseAuth.getSession()?.user.id !== owner) throw new Error('Account changed. Reload your reports.');
    await options.refresh();
    return { saved, assessed: true, reportId: options.checkpoint.reportId, message: rejected.length ? `${rejected.length} result(s) were excluded from inference because the test, value, or unit is unsupported. The original values remain saved.` : null };
  } catch (error: any) {
    return { saved, assessed: false, reportId: options.checkpoint.reportId,
      message: saved ? `Labs saved. Tier 2 screening could not be completed: ${error?.message || 'Please retry.'} Retry here or from Screening Progress; your saved labs will be reused.` : error?.message || 'Labs could not be saved. Your edits are still available; please retry.' };
  }
}
