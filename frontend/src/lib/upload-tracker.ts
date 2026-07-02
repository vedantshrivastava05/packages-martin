'use client';

import { useSyncExternalStore } from 'react';

/**
 * Tiny in-memory store of invoices the user just uploaded, so the OCR Validation
 * page can show an instant "Processing…" placeholder for each one until it has
 * been OCR'd and promoted into the review queue by the workflow bridge.
 *
 * It's a module-level store (not React state) because the upload modal and the
 * validation page don't share a parent component — both subscribe to the same
 * singleton via `usePendingUploads`.
 */
export interface PendingUpload {
  filename: string;
  uploadedAt: number;
}

let pendings: PendingUpload[] = [];
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

/** Record a just-uploaded file. Replaces any earlier entry with the same name. */
export function addPendingUpload(filename: string): void {
  pendings = [
    ...pendings.filter((p) => p.filename !== filename),
    { filename, uploadedAt: Date.now() },
  ];
  emit();
}

/** Drop a placeholder once its invoice reaches the queue (or failed / expired). */
export function clearPendingUpload(filename: string): void {
  const next = pendings.filter((p) => p.filename !== filename);
  if (next.length !== pendings.length) {
    pendings = next;
    emit();
  }
}

function getSnapshot(): PendingUpload[] {
  return pendings;
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

// Stable empty array for SSR so getServerSnapshot keeps a constant reference.
const EMPTY: PendingUpload[] = [];

/** React hook: re-renders when the set of pending uploads changes. */
export function usePendingUploads(): PendingUpload[] {
  return useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => EMPTY,
  );
}
