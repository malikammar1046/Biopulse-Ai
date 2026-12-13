import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { mobileSupabaseAuth, subscribeToAuthChanges } from '../lib/supabase';
import { BACKEND_API_URL, ApiResponse, notifyAuthFailure } from './api';

export interface ClinicalPdf { bytes: Uint8Array; fileName: string; userId: string }
export type PdfDelivery = 'download' | 'share';
const MAX_BYTES = 15 * 1024 * 1024;
const files = new Set<string>();
let lastOwner = mobileSupabaseAuth.getSession()?.user.id;
let sequence = 0;
subscribeToAuthChanges(session => {
  if (lastOwner !== session?.user.id) {
    for (const uri of files) { void FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {}); }
    files.clear();
  }
  lastOwner = session?.user.id;
});

export function pdfFilename(disposition: string | null): string {
  let raw = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
    ?? disposition?.match(/filename="([^"]+)"/i)?.[1]
    ?? disposition?.match(/filename=([^;]+)/i)?.[1] ?? 'BioPulse_Clinical_Summary.pdf';
  try { raw = decodeURIComponent(raw); } catch { /* Sanitize the original value. */ }
  const safe = raw.split(/[\\/]/).pop()!.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '').slice(0, 120);
  return safe && /\.pdf$/i.test(safe) ? safe : 'BioPulse_Clinical_Summary.pdf';
}
function owns(userId: string): boolean { return mobileSupabaseAuth.getSession()?.user.id === userId; }
export async function downloadSummaryPdf(): Promise<ApiResponse<ClinicalPdf>> {
  const owner = mobileSupabaseAuth.getSession()?.user.id;
  if (!owner) return { data: null, error: 'Sign in to export your clinical summary.', status: 401 };
  const session = await mobileSupabaseAuth.ensureValidSession();
  if (!session || session.user.id !== owner) return { data: null, error: 'Your session changed. Please sign in again.', status: 401 };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60000);
  try {
    const response = await fetch(`${BACKEND_API_URL}/v1/health/summary/pdf/`, {
      headers: { Authorization: `Bearer ${session.access_token}`, Accept: 'application/pdf' }, signal: controller.signal,
    });
    if (!owns(owner)) return { data: null, error: 'Account changed. Export was discarded.', status: 409 };
    if (!response.ok) {
      if (response.status === 401) notifyAuthFailure();
      return { data: null, error: response.status === 401 ? 'Your session expired. Sign in and retry.' : 'Unable to generate your PDF. Please retry.', status: response.status };
    }
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const declaredSize = Number(response.headers.get('content-length'));
    if (mime !== 'application/pdf' || declaredSize > MAX_BYTES) return { data: null, error: 'The server did not return a supported PDF.', status: 422 };
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!owns(owner)) return { data: null, error: 'Account changed. Export was discarded.', status: 409 };
    if (bytes.length < 8 || bytes.length > MAX_BYTES || String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') {
      return { data: null, error: 'The server returned an invalid PDF. Please retry.', status: 422 };
    }
    return { data: { bytes, userId: owner, fileName: pdfFilename(response.headers.get('content-disposition')) }, error: null, status: 200 };
  } catch (error: any) {
    return { data: null, error: error?.name === 'AbortError' ? 'PDF generation timed out. Please retry.' : 'Could not download the PDF. Check your connection and retry.', status: error?.name === 'AbortError' ? 408 : 0 };
  } finally { clearTimeout(timeout); }
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    chunks.push(chars[(n >>> 18) & 63] + chars[(n >>> 12) & 63] + (i + 1 < bytes.length ? chars[(n >>> 6) & 63] : '=') + (i + 2 < bytes.length ? chars[n & 63] : '='));
  }
  return chunks.join('');
}

/** Opens a user-controlled save/share surface; never claims the recipient saved it. */
export async function deliverSummaryPdf(pdf: ClinicalPdf, action: PdfDelivery): Promise<'download' | 'share' | 'cancelled'> {
  if (!owns(pdf.userId)) throw new Error('Account changed. Please export again.');
  if (Platform.OS === 'web') {
    const blob = new Blob([new Uint8Array(pdf.bytes)], { type: 'application/pdf' });
    const file = new File([blob], pdf.fileName, { type: 'application/pdf' });
    if (action === 'share' && typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'BioPulse clinical summary' }); return 'share'; }
      catch (error: any) { if (error?.name === 'AbortError') return 'cancelled'; throw error; }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = pdf.fileName;
    try { document.body.appendChild(link); link.click(); }
    finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    return 'download';
  }
  if (!await Sharing.isAvailableAsync()) throw new Error('File sharing is unavailable on this device. No file was shared.');
  if (!FileSystem.cacheDirectory) throw new Error('Private export storage is unavailable. Please retry.');
  // App-private cache only. Never put access tokens or names in a shared URI.
  const uri = `${FileSystem.cacheDirectory}biopulse-summary-${Date.now()}-${++sequence}.pdf`;
  try {
    await FileSystem.writeAsStringAsync(uri, bytesToBase64(pdf.bytes), { encoding: FileSystem.EncodingType.Base64 });
    files.add(uri);
    if (!owns(pdf.userId)) throw new Error('Account changed. Export was discarded.');
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Save or share clinical summary' });
    // Leave time for the chosen receiving app to read the FileProvider stream.
    setTimeout(() => { files.delete(uri); void FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {}); }, 10 * 60 * 1000);
    return 'share';
  } catch (error: any) {
    files.delete(uri); await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
    if (error?.name === 'AbortError') return 'cancelled';
    throw error;
  }
}
