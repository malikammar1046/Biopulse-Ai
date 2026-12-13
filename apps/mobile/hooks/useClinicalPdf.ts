import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../features/authentication';
import { deliverSummaryPdf, downloadSummaryPdf, PdfDelivery } from '../services/pdfService';

export function useClinicalPdf() {
  const { user } = useAuth();
  const owner = useRef(user?.id); owner.current = user?.id;
  const busy = useRef(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  useEffect(() => { owner.current = user?.id; return () => { owner.current = undefined; }; }, [user?.id]);
  async function exportPdf(action: PdfDelivery = 'download') {
    if (busy.current || !user?.id) return;
    const started = user.id;
    busy.current = true; setExporting(true); setExportError(null);
    try {
      const result = await downloadSummaryPdf();
      if (owner.current !== started) return;
      if (result.error || !result.data) throw new Error(result.error || 'PDF generation failed.');
      await deliverSummaryPdf(result.data, action);
    } catch (error: any) {
      if (owner.current === started) setExportError(error?.message || 'PDF export failed. Please retry.');
    } finally {
      busy.current = false;
      if (owner.current === started) setExporting(false);
    }
  }
  return { exporting, exportError, exportPdf };
}
