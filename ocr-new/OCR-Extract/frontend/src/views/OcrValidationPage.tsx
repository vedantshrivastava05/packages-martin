'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Ban,
  Loader2,
  RotateCw,
  ScanLine,
  Send,
  XCircle,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { StatusBadge } from '@/components/invoices/StatusBadge';
import { DocumentViewer } from '@/components/invoices/DocumentViewer';
import { extractApiError, invoicesApi, ocrApi } from '@/lib/api';
import { queryKeys } from '@/lib/query-client';
import { useInvoice } from '@/hooks/useInvoices';
import { formatCurrency } from '@/lib/utils';
import { CURRENCIES } from '@/lib/constants';
import { clearPendingUpload, usePendingUploads } from '@/lib/upload-tracker';

/** Pull a leading SKU/part code (e.g. "LCB-1251") out of a combined description. */
function splitItemCode(description: string | null): { code: string | null; desc: string } {
  if (!description) return { code: null, desc: '—' };
  const m = description.match(/^([A-Za-z]{1,5}[-/]?\d[\w/-]*)\s+(.*\S)/);
  if (m && /[A-Za-z]/.test(m[1]) && /\d/.test(m[1])) {
    return { code: m[1], desc: m[2] };
  }
  return { code: null, desc: description };
}

interface FormState {
  invoiceNumber: string;
  supplierName: string;
  poNumber: string;
  totalAmount: string;
  currency: string;
}

/** OCR-stage reject reasons (document never enters matching). */
const REJECT_REASONS = [
  'NOT_AN_INVOICE',
  'ILLEGIBLE_SCAN',
  'DUPLICATE_INVOICE',
  'WRONG_DOCUMENT',
  'OTHER',
] as const;

export default function OcrValidationPage() {
  const qc = useQueryClient();
  const queueQ = useQuery({
    queryKey: queryKeys.invoicesByStatus('PENDING_REVIEW'),
    queryFn: () => invoicesApi.list('PENDING_REVIEW'),
    // Poll every 3s so a freshly uploaded invoice appears on its own once the
    // OCR worker + workflow bridge have promoted it into PENDING_REVIEW —
    // without the clerk having to navigate away and back.
    staleTime: 3_000,
    refetchInterval: 3_000,
  });
  const queue = queueQ.data ?? [];

  // Uploads whose OCR FAILED never reach the review queue or the workflow
  // bridge — without this panel they'd be invisible. Surface them with the
  // reason + a retry so nothing silently vanishes after upload.
  const failedQ = useQuery({
    queryKey: ['ocr', 'failed'],
    queryFn: () => ocrApi.list('FAILED'),
    staleTime: 10_000,
    refetchInterval: 30_000,
  });
  const failed = failedQ.data ?? [];

  // Files the user just uploaded (this session). We show an instant
  // "Processing…" row for each until OCR finishes and the bridge promotes it
  // into the PENDING_REVIEW queue — so an upload never feels like it vanished.
  const pending = usePendingUploads();

  // While anything is pending, poll the OCR pipeline for the live per-file
  // status (RECEIVED -> OCR_PROCESSING -> PENDING_REVIEW/COMPLETED / FAILED).
  const pipelineQ = useQuery({
    queryKey: ['ocr', 'pipeline'],
    queryFn: () => ocrApi.list(),
    enabled: pending.length > 0,
    refetchInterval: pending.length > 0 ? 3_000 : false,
    staleTime: 2_000,
  });

  const retry = useMutation({
    mutationFn: (id: string) => ocrApi.retry(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ocr', 'failed'] });
      qc.invalidateQueries({ queryKey: queryKeys.invoicesByStatus('PENDING_REVIEW') });
      qc.invalidateQueries({ queryKey: ['invoices'] });
      toast.success('Re-queued for OCR');
    },
    onError: (err) => toast.error(extractApiError(err, 'Retry failed')),
  });

  const [selected, setSelected] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reasonCode, setReasonCode] = useState<string>('NOT_AN_INVOICE');
  const [rejectNote, setRejectNote] = useState('');
  const activeId = selected ?? queue[0]?.id ?? null;

  const invoiceQ = useInvoice(activeId);
  const ocrQ = useQuery({
    queryKey: activeId ? queryKeys.ocrInvoice(activeId) : ['ocr', 'noop'],
    queryFn: () => ocrApi.get(activeId as string),
    enabled: !!activeId,
    retry: false,
  });

  const [form, setForm] = useState<FormState>({
    invoiceNumber: '',
    supplierName: '',
    poNumber: '',
    totalAmount: '',
    currency: 'USD',
  });

  // Hydrate the form whenever the active invoice loads/changes.
  useEffect(() => {
    const inv = invoiceQ.data;
    if (!inv) return;
    setForm({
      invoiceNumber: inv.invoiceNumber ?? '',
      supplierName: inv.supplierName ?? '',
      poNumber: inv.poNumber ?? '',
      totalAmount: String(inv.totalAmount ?? ''),
      // Use the currency OCR extracted (carried onto the invoice by the bridge);
      // the clerk can correct it via the dropdown before matching.
      currency: inv.currency || 'USD',
    });
  }, [invoiceQ.data]);

  const save = useMutation({
    mutationFn: async (id: string) => {
      await invoicesApi.update(id, {
        invoiceNumber: form.invoiceNumber.trim(),
        supplierName: form.supplierName.trim(),
        poNumber: form.poNumber.trim() || undefined,
        totalAmount: Number(form.totalAmount) || 0,
        currency: form.currency,
      });
      return invoicesApi.submitReview(id);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.invoicesByStatus('PENDING_REVIEW') });
      qc.invalidateQueries({ queryKey: ['invoices'] });
      toast.success('Saved & sent for matching');
      setSelected(null);
    },
    onError: (err) => toast.error(extractApiError(err, 'Save failed')),
  });

  // Reject = pull a bad/non-invoice doc out of the review queue. Routes to
  // EXCEPTION via flag-exception (the approval-stage REJECTED is left untouched).
  const reject = useMutation({
    mutationFn: (id: string) =>
      invoicesApi.flagException(id, reasonCode, rejectNote.trim() || undefined),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.invoicesByStatus('PENDING_REVIEW') });
      qc.invalidateQueries({ queryKey: ['invoices'] });
      toast.success('Invoice rejected (moved to exceptions)');
      setRejectOpen(false);
      setRejectNote('');
      setSelected(null);
    },
    onError: (err) => toast.error(extractApiError(err, 'Reject failed')),
  });

  const ocr = ocrQ.data;
  const lowConfidence =
    !!ocr && (ocr.requires_review || (ocr.confidence_score ?? 100) < 80);

  // ── Optimistic "Processing…" rows ─────────────────────────────────────────
  // Match each pending upload to its live OCR record (by original filename) and
  // turn it into a placeholder row with a stage label, until it lands in the
  // queue (same shared id), fails, or ages out.
  const pipeline = pipelineQ.data ?? [];
  const queueIds = new Set(queue.map((i) => i.id));
  const STAGE_LABEL: Record<string, string> = {
    RECEIVED: 'Queued for OCR…',
    OCR_PROCESSING: 'Reading document…',
    PENDING_REVIEW: 'Finalizing…',
    COMPLETED: 'Finalizing…',
  };
  const PENDING_MAX_AGE = 5 * 60_000;

  const processing = pending
    .map((p) => {
      const rec = pipeline.find((o) => o.original_filename === p.filename);
      return { ...p, rec };
    })
    .filter(({ rec }) => {
      // Hide once it's terminal-but-not-queued (failed/rejected — failures show
      // in the red box) or already promoted into the queue.
      if (rec && (rec.status === 'FAILED' || rec.status === 'REJECTED')) return false;
      if (rec && queueIds.has(rec.id)) return false;
      return true;
    })
    .map(({ filename, rec }) => {
      // A duplicate is never added to the queue (same supplier + invoice number
      // already exists), so explain that instead of spinning forever.
      const duplicate = rec?.status === 'DUPLICATE_INVOICE';
      return {
        key: rec?.id ?? filename,
        filename,
        supplier: rec?.supplier_name ?? null,
        duplicate,
        label: duplicate
          ? 'Already in the queue (duplicate)'
          : rec
            ? STAGE_LABEL[rec.status] ?? 'Processing…'
            : 'Uploading…',
      };
    });

  // Once a duplicate note has been shown, remove it shortly after so it doesn't
  // linger. Tracked per-filename so the timer is only scheduled once.
  const dupTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  useEffect(() => {
    const timers = dupTimers.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
    };
  }, []);

  // Side effect: drop placeholders that have reached a terminal/visible state
  // (in the queue, failed/rejected, duplicate, or older than the max age).
  useEffect(() => {
    const now = Date.now();
    for (const p of pending) {
      const rec = pipeline.find((o) => o.original_filename === p.filename);
      const terminal =
        now - p.uploadedAt > PENDING_MAX_AGE ||
        (rec &&
          (rec.status === 'FAILED' ||
            rec.status === 'REJECTED' ||
            queueIds.has(rec.id)));
      if (terminal) {
        clearPendingUpload(p.filename);
        continue;
      }
      // Duplicate: keep the note visible briefly, then clear it.
      if (
        rec &&
        rec.status === 'DUPLICATE_INVOICE' &&
        !dupTimers.current.has(p.filename)
      ) {
        const fn = p.filename;
        const t = setTimeout(() => {
          clearPendingUpload(fn);
          dupTimers.current.delete(fn);
        }, 6_000);
        dupTimers.current.set(fn, t);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, pipeline, queue]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-semibold tracking-tight text-ink">
          OCR Validation
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          Verify and correct extracted fields before invoices move into matching.
        </p>
      </div>

      {/* Failed uploads — needs attention. These never reach the review queue. */}
      {failed.length > 0 && (
        <Card className="border-rose-200">
          <CardContent className="py-4">
            <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-rose-800">
              <AlertTriangle className="h-4 w-4" />
              {failed.length} upload{failed.length === 1 ? '' : 's'} failed OCR — needs attention
            </div>
            <div className="space-y-1.5">
              {failed.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-3 rounded-md border border-rose-100 bg-rose-50/60 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[12.5px] font-medium text-ink">
                      {f.original_filename ?? f.id}
                    </p>
                    <p className="truncate text-[11.5px] text-rose-700">
                      {f.error_message ?? f.review_reason ?? 'OCR failed'}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => retry.mutate(f.id)}
                    disabled={retry.isPending}
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    Retry
                  </Button>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-ink-muted">
              Tip: scanned / image-only PDFs need GraphicsMagick + Ghostscript installed on the
              server to rasterize for OCR. Text-based PDFs and images (JPG/PNG/TIF) work without them.
            </p>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        {/* Review queue */}
        <Card>
          <CardContent className="p-3">
            <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
              Review queue ({queue.length})
            </p>
            <div className="max-h-[64vh] space-y-1 overflow-y-auto">
              {processing.map((p) => (
                <div
                  key={p.key}
                  className={`w-full rounded-md border border-dashed px-3 py-2 ${
                    p.duplicate
                      ? 'border-amber-300 bg-amber-50/60'
                      : 'border-brand-200 bg-brand-50/50'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {p.duplicate ? (
                      <Ban className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    ) : (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-brand-500" />
                    )}
                    <p className="truncate text-[13px] font-medium text-ink">
                      {p.supplier ?? p.filename}
                    </p>
                  </div>
                  <p
                    className={`mt-0.5 truncate pl-[22px] text-[11px] ${
                      p.duplicate ? 'text-amber-700' : 'text-ink-muted'
                    }`}
                  >
                    {p.label}
                  </p>
                </div>
              ))}
              {queueQ.isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))
              ) : queue.length === 0 ? (
                processing.length === 0 && (
                  <p className="px-1 py-8 text-center text-[13px] text-ink-muted">
                    Nothing awaiting review.
                  </p>
                )
              ) : (
                queue.map((inv) => (
                  <button
                    key={inv.id}
                    onClick={() => setSelected(inv.id)}
                    className={`w-full rounded-md border px-3 py-2 text-left transition ${
                      inv.id === activeId
                        ? 'border-brand-200 bg-brand-50'
                        : 'border-transparent hover:bg-canvas'
                    }`}
                  >
                    <p className="truncate text-[13px] font-medium text-ink">
                      {inv.invoiceNumber}
                    </p>
                    <p className="truncate text-[11.5px] text-ink-muted">
                      {inv.supplierName}
                    </p>
                  </button>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        {/* Split-screen: document + fields */}
        {!activeId ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-2 py-20 text-center">
              <ScanLine className="h-8 w-8 text-ink-subtle" />
              <p className="text-[13px] text-ink-muted">
                Select an invoice from the queue to review.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {/* Left: document */}
            <Card className="overflow-hidden">
              <CardContent className="p-0">
                <div className="h-[64vh]">
                  <DocumentViewer
                    invoiceId={activeId}
                    filename={ocr?.original_filename ?? invoiceQ.data?.invoiceNumber}
                  />
                </div>
              </CardContent>
            </Card>

            {/* Right: editable fields */}
            <Card>
              <CardContent className="space-y-4 py-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-semibold text-ink">
                    Extracted fields
                  </h2>
                  {invoiceQ.data && <StatusBadge status={invoiceQ.data.status} size="sm" />}
                </div>

                {lowConfidence && (
                  <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      OCR confidence low
                      {ocr?.confidence_score != null
                        ? ` (${Math.round(ocr.confidence_score)}%)`
                        : ''}{' '}
                      — please verify all fields before proceeding.
                    </span>
                  </div>
                )}

                {invoiceQ.data?.rejectionReason && (
                  <div className="flex items-start gap-2.5 rounded-md border border-rose-200 bg-rose-50 px-3.5 py-3 text-[13px] text-rose-800">
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-semibold">Rejection reason</p>
                      <p className="mt-0.5 text-rose-700">{invoiceQ.data.rejectionReason}</p>
                    </div>
                  </div>
                )}

                {invoiceQ.isLoading ? (
                  <div className="space-y-3">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Skeleton key={i} className="h-9 w-full" />
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <FieldInput
                      label="Invoice number"
                      value={form.invoiceNumber}
                      onChange={(v) => setForm((f) => ({ ...f, invoiceNumber: v }))}
                    />
                    <FieldInput
                      label="PO number"
                      value={form.poNumber}
                      onChange={(v) => setForm((f) => ({ ...f, poNumber: v }))}
                    />
                    <div className="col-span-2">
                      <FieldInput
                        label="Supplier"
                        value={form.supplierName}
                        onChange={(v) => setForm((f) => ({ ...f, supplierName: v }))}
                      />
                    </div>
                    <FieldInput
                      label="Total amount"
                      type="number"
                      value={form.totalAmount}
                      onChange={(v) => setForm((f) => ({ ...f, totalAmount: v }))}
                    />
                    <div className="grid gap-1">
                      <Label className="text-[11px] uppercase tracking-wide text-ink-subtle">
                        Currency
                      </Label>
                      <Select
                        value={form.currency}
                        onValueChange={(v) =>
                          setForm((f) => ({ ...f, currency: v }))
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {/* Keep an OCR-extracted code even if it's outside the
                              standard list, so nothing is silently dropped. */}
                          {(CURRENCIES.includes(form.currency as never)
                            ? CURRENCIES
                            : [form.currency, ...CURRENCIES]
                          ).map((c) => (
                            <SelectItem key={c} value={c}>
                              {c}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}

                {/* Line items (read-only, from OCR) */}
                {ocr && ocr.line_items?.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                      Line items
                    </p>
                    <div className="overflow-hidden rounded-md border border-line">
                      <table className="w-full text-left text-[12px]">
                        <thead className="bg-canvas text-[10.5px] uppercase tracking-wide text-ink-subtle">
                          <tr>
                            <th className="px-2 py-1.5">Code</th>
                            <th className="px-2 py-1.5">Description</th>
                            <th className="px-2 py-1.5 text-right">Qty</th>
                            <th className="px-2 py-1.5 text-right">Unit Price</th>
                            <th className="px-2 py-1.5 text-right">Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {ocr.line_items.map((l, i) => {
                            const { code, desc } = splitItemCode(l.description);
                            return (
                            <tr key={l.id ?? i} className="border-t border-line/60">
                              <td className="px-2 py-1.5 align-top font-mono text-[11px] text-ink-muted">
                                {code ?? '—'}
                              </td>
                              <td className="px-2 py-1.5 align-top">{desc}</td>
                              <td className="px-2 py-1.5 text-right align-top tabular-nums">
                                {l.quantity ?? '—'}
                              </td>
                              <td className="px-2 py-1.5 text-right align-top tabular-nums">
                                {l.unit_price ?? '—'}
                              </td>
                              <td className="px-2 py-1.5 text-right align-top tabular-nums">
                                {l.line_total ?? '—'}
                              </td>
                            </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-line pt-4">
                  <span className="text-[12.5px] text-ink-muted">
                    {form.totalAmount
                      ? formatCurrency(Number(form.totalAmount), form.currency)
                      : ''}
                  </span>
                  <div className="flex items-center gap-3">
                    {invoiceQ.data && invoiceQ.data.status !== 'PENDING_REVIEW' && (
                      <span className="text-[11.5px] text-ink-muted">
                        Already sent for matching.
                      </span>
                    )}
                    <Button
                      variant="destructive"
                      onClick={() => setRejectOpen(true)}
                      disabled={
                        reject.isPending ||
                        invoiceQ.data?.status !== 'PENDING_REVIEW'
                      }
                    >
                      <Ban className="h-4 w-4" />
                      Reject
                    </Button>
                    <Button
                      onClick={() => activeId && save.mutate(activeId)}
                      disabled={
                        save.isPending ||
                        !form.invoiceNumber.trim() ||
                        invoiceQ.data?.status !== 'PENDING_REVIEW'
                      }
                    >
                      <Send className="h-4 w-4" />
                      {save.isPending ? 'Saving…' : 'Save & proceed'}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </div>

      {/* Reject (OCR stage): files the doc as an EXCEPTION, out of matching. */}
      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject invoice</DialogTitle>
            <DialogDescription>
              This removes the document from the review queue and files it as an
              exception — it is not sent for matching.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Reason</Label>
              <Select value={reasonCode} onValueChange={setReasonCode}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REJECT_REASONS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r.replace(/_/g, ' ')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="reject-note">
                Note{reasonCode === 'OTHER' ? ' (required)' : ' (optional)'}
              </Label>
              <Textarea
                id="reject-note"
                rows={3}
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                placeholder="Why is this document being rejected?"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRejectOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={
                reject.isPending || (reasonCode === 'OTHER' && !rejectNote.trim())
              }
              onClick={() => activeId && reject.mutate(activeId)}
            >
              {reject.isPending ? 'Rejecting…' : 'Reject invoice'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function FieldInput({
  label,
  value,
  onChange,
  type = 'text',
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <div className="grid gap-1">
      <Label className="text-[11px] uppercase tracking-wide text-ink-subtle">
        {label}
      </Label>
      <Input type={type} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
