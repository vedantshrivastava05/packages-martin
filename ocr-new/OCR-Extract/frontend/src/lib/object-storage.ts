/**
 * Invoice upload.
 *
 * The file is POSTed to `POST /api/ocr/invoices/upload` (proxied by Next to the
 * workflow service on :3001). The workflow service saves the document, queues a
 * BullMQ OCR job, and its in-process worker runs native Tesseract — then the
 * OCR->workflow bridge promotes the extracted invoice into the review queue.
 *
 * (The original ING-04 path POSTed to the separate ingestion microservice at
 * `/api/ingestion/upload`, which stores into the OCI cloud bucket for the OCI
 * poller to pick up. That path requires the ingestion service + cloud storage;
 * uploading straight to the workflow OCR endpoint keeps everything local.)
 */
import { AUTH_COOKIE, getCookie } from './storage';

/** Accepted invoice document types (PRD ING-01: PDF, JPG, PNG, TIF). */
export const ACCEPTED_UPLOAD_EXTENSIONS = [
  '.pdf',
  '.jpg',
  '.jpeg',
  '.png',
  '.tif',
  '.tiff',
] as const;

export const ACCEPTED_UPLOAD_ACCEPT_ATTR =
  '.pdf,.jpg,.jpeg,.png,.tif,.tiff,application/pdf,image/jpeg,image/png,image/tiff';

/** Max document size — 10 MB (PRD ING-01). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Returns an error message if the file is invalid, or null if it's acceptable. */
export function validateInvoiceFile(file: File): string | null {
  const name = file.name.toLowerCase();
  const okType = ACCEPTED_UPLOAD_EXTENSIONS.some((ext) => name.endsWith(ext));
  if (!okType) {
    return 'Unsupported type — use PDF, JPG, PNG, or TIF.';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return 'Too large — the limit is 10 MB.';
  }
  if (file.size === 0) {
    return 'File is empty.';
  }
  return null;
}

/**
 * Uploads a single document through the ingestion service. Resolves on success,
 * throws with a readable message on failure. The browser sets the multipart
 * boundary automatically (no Content-Type header is forced).
 */
export async function uploadInvoiceFile(file: File): Promise<void> {
  const form = new FormData();
  form.append('file', file, file.name);

  const token = getCookie(AUTH_COOKIE);
  let res: Response;
  try {
    res = await fetch('/api/ocr/invoices/upload', {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
  } catch {
    throw new Error('Network error — could not reach the OCR service.');
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail.trim() || `Upload failed (HTTP ${res.status}).`);
  }
}
