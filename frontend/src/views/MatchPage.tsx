'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  FileText,
  Flag,
  GitMerge,
  Lock,
  ShieldCheck,
  ShoppingCart,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { StatusBadge } from '@/components/invoices/StatusBadge';
import {
  type ComparisonRow,
  extractApiError,
  integrationsApi,
  invoicesApi,
} from '@/lib/api';
import { queryKeys } from '@/lib/query-client';
import { useInvoice } from '@/hooks/useInvoices';
import { useSubmitMatch } from '@/hooks/useInvoiceMutations';
import { cn, formatCurrency } from '@/lib/utils';

const REASON_CODES = [
  'PRICE_VARIANCE',
  'QUANTITY_MISMATCH',
  'DUPLICATE_INVOICE',
  'MISSING_PO',
  'OTHER',
] as const;

function cellClass(active: boolean, severity: 'red' | 'amber' = 'red') {
  return active
    ? severity === 'red'
      ? 'bg-rose-100 text-rose-800 font-semibold'
      : 'bg-amber-100 text-amber-800 font-semibold'
    : '';
}

function rowHasIssue(r: ComparisonRow) {
  return (
    r.kind === 'invoice_only' ||
    r.kind === 'po_only' ||
    r.flags.quantityMismatch ||
    r.flags.priceMismatch
  );
}

export default function MatchPage() {
  const qc = useQueryClient();
  const queueQ = useQuery({
    queryKey: queryKeys.invoicesByStatus('PENDING_MATCH'),
    queryFn: () => invoicesApi.list('PENDING_MATCH'),
    staleTime: 10_000,
  });
  const queue = queueQ.data ?? [];

  const searchParams = useSearchParams();
  const deepLinkId = searchParams?.get('invoice') ?? null;

  const [selected, setSelected] = useState<string | null>(null);
  const activeId = selected ?? deepLinkId ?? queue[0]?.id ?? null;
  const invoiceQ = useInvoice(activeId);
  const invoice = invoiceQ.data;

  const previewQ = useQuery({
    queryKey: activeId ? queryKeys.matchPreview(activeId) : ['invoices', 'match-preview', 'none'],
    queryFn: () => invoicesApi.matchPreview(activeId as string),
    enabled: !!activeId,
    retry: false,
  });

  const preview = previewQ.data;
  const poData = preview?.purchaseOrder ?? null;
  const rows = preview?.rows ?? [];
  const discrepancyMessages =
    preview?.discrepancies.map((d) => d.message) ?? [];
  const headerFields = preview?.headerFields;

  const canConfirmMatch =
    !!invoice &&
    invoice.status === 'PENDING_MATCH' &&
    preview?.matchStatus === 'MATCHED' &&
    !previewQ.isLoading &&
    invoice.cfdiValid !== false;

  const isMx = (invoice?.currency ?? '').toUpperCase() === 'MXN';

  const confirmMatch = useSubmitMatch();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [flagOpen, setFlagOpen] = useState(false);
  const [reasonCode, setReasonCode] = useState<string>('PRICE_VARIANCE');
  const [notes, setNotes] = useState('');
  const [attachment, setAttachment] = useState<string>('');

  const validateCfdi = useMutation({
    mutationFn: () =>
      integrationsApi.validateCfdi(
        activeId as string,
        `raw/cfdi/${invoice?.invoiceNumber ?? activeId}.xml`,
      ),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: queryKeys.invoice(activeId as string) });
      qc.invalidateQueries({ queryKey: ['invoices'] });
      if (res.cfdiValid) {
        toast.success(`CFDI valid (SAT: ${res.satStatus ?? 'n/a'})`);
      } else {
        toast.error(`CFDI invalid: ${res.violationReason ?? 'see SAT'}`);
      }
    },
    onError: (err) => toast.error(extractApiError(err, 'CFDI validation failed')),
  });

  const flag = useMutation({
    mutationFn: (id: string) => {
      const note = attachment
        ? `${notes || ''} [attachment: ${attachment}]`.trim()
        : notes || undefined;
      return invoicesApi.flagException(id, reasonCode, note);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.invoicesByStatus('PENDING_MATCH') });
      qc.invalidateQueries({ queryKey: ['invoices'] });
      if (activeId) {
        qc.invalidateQueries({ queryKey: queryKeys.matchPreview(activeId) });
      }
      toast.success('Flagged as exception');
      setFlagOpen(false);
      setNotes('');
      setAttachment('');
      setSelected(null);
    },
    onError: (err) => toast.error(extractApiError(err, 'Flag failed')),
  });

  function doConfirmMatch() {
    if (!activeId) return;
    setConfirmOpen(false);
    confirmMatch.mutate(activeId, {
      onSuccess: () => {
        setSelected(null);
        qc.invalidateQueries({ queryKey: queryKeys.matchPreview(activeId) });
      },
      onError: () => {
        qc.invalidateQueries({ queryKey: queryKeys.matchPreview(activeId) });
      },
    });
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-semibold tracking-tight text-ink">
          2-Way / 3-Way Match
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          Reconcile each invoice against its purchase order and goods receipts.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <Card>
          <CardContent className="p-3">
            <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
              Ready to match ({queue.length})
            </p>
            <div className="max-h-[64vh] space-y-1 overflow-y-auto">
              {queueQ.isLoading ? (
                Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)
              ) : queue.length === 0 ? (
                <p className="px-1 py-8 text-center text-[13px] text-ink-muted">
                  Nothing ready to match.
                </p>
              ) : (
                queue.map((inv) => (
                  <button
                    key={inv.id}
                    onClick={() => setSelected(inv.id)}
                    className={`w-full rounded-md border px-3 py-2 text-left transition ${
                      inv.id === activeId ? 'border-brand-200 bg-brand-50' : 'border-transparent hover:bg-canvas'
                    }`}
                  >
                    <p className="truncate text-[13px] font-medium text-ink">{inv.invoiceNumber}</p>
                    <p className="truncate text-[11.5px] text-ink-muted">
                      {inv.poNumber ? `PO ${inv.poNumber}` : 'No PO'}
                    </p>
                  </button>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        {!activeId || !invoice ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-2 py-20 text-center">
              <GitMerge className="h-8 w-8 text-ink-subtle" />
              <p className="text-[13px] text-ink-muted">Select an invoice to start matching.</p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {isMx && invoice.cfdiValid !== true && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-[13px] text-sky-900">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4" />
                  {invoice.cfdiValid === false
                    ? 'CFDI invalid — SAT compliance failed. Cannot submit until resolved.'
                    : 'Mexico invoice — validate CFDI against SAT before submitting.'}
                </div>
                <Button size="sm" variant="secondary" onClick={() => validateCfdi.mutate()} disabled={validateCfdi.isPending}>
                  {validateCfdi.isPending ? 'Validating…' : 'Validate CFDI'}
                </Button>
              </div>
            )}

            {previewQ.isLoading ? (
              <Skeleton className="h-14 w-full" />
            ) : previewQ.isError ? (
              <div className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
                Could not load match preview: {extractApiError(previewQ.error, 'unknown error')}
              </div>
            ) : discrepancyMessages.length === 0 ? (
              <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[13px] text-emerald-800">
                <CheckCircle2 className="h-4 w-4" />
                No discrepancies detected — ready to submit for approval.
              </div>
            ) : (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-900">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="h-4 w-4" />
                  {discrepancyMessages.length} discrepanc
                  {discrepancyMessages.length === 1 ? 'y' : 'ies'} detected
                </div>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-6 text-[12.5px] text-amber-800">
                  {discrepancyMessages.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid gap-3 xl:grid-cols-3">
              <Panel title="Invoice (Vendor)" icon={FileText}>
                <KV k="Invoice #" v={invoice.invoiceNumber} />
                <KV
                  k="Supplier"
                  v={invoice.supplierName}
                  mismatch={headerFields ? !headerFields.supplierName.matches : false}
                />
                <KV
                  k="Currency"
                  v={invoice.currency}
                  mismatch={headerFields ? !headerFields.currency.matches : false}
                />
                <KV
                  k="PO #"
                  v={invoice.poNumber ?? '—'}
                  mismatch={headerFields ? !headerFields.poNumber.matches : false}
                />
                <KV
                  k="Total"
                  v={formatCurrency(Number(invoice.totalAmount), invoice.currency)}
                  strong
                  mismatch={headerFields ? !headerFields.totalAmount.matches : false}
                />
                <div className="mt-1">
                  <StatusBadge status={invoice.status} size="sm" />
                </div>
              </Panel>

              <Panel title="Purchase Order" icon={ShoppingCart}>
                {previewQ.isLoading ? (
                  <PanelSkeleton />
                ) : !poData ? (
                  <PanelEmpty text={invoice.poNumber ? 'PO not found.' : 'No PO on invoice.'} />
                ) : (
                  <>
                    <KV
                      k="PO #"
                      v={poData.poNumber}
                      mismatch={headerFields ? !headerFields.poNumber.matches : false}
                    />
                    <KV
                      k="Supplier"
                      v={poData.supplierName}
                      mismatch={headerFields ? !headerFields.supplierName.matches : false}
                      altValue={
                        headerFields && !headerFields.supplierName.matches
                          ? headerFields.supplierName.invoiceValue
                          : undefined
                      }
                    />
                    <KV
                      k="Currency"
                      v={poData.currency}
                      mismatch={headerFields ? !headerFields.currency.matches : false}
                      altValue={
                        headerFields && !headerFields.currency.matches
                          ? headerFields.currency.invoiceValue
                          : undefined
                      }
                    />
                    <KV k="Status" v={poData.status} />
                    <KV
                      k="Total"
                      v={formatCurrency(Number(poData.totalAmount), poData.currency)}
                      strong
                      mismatch={headerFields ? !headerFields.totalAmount.matches : false}
                      altValue={
                        headerFields && !headerFields.totalAmount.matches
                          ? headerFields.totalAmount.invoiceValue
                          : undefined
                      }
                    />
                  </>
                )}
              </Panel>

              <div className="pointer-events-none relative select-none opacity-60">
                <span className="absolute right-3 top-3 z-10 rounded-full border border-line bg-canvas px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-subtle">
                  Phase 2
                </span>
                <Panel title="Goods Receipt (CMS)" icon={Boxes}>
                  <div className="flex flex-col items-center gap-2 py-6 text-center">
                    <Lock className="h-5 w-5 text-ink-subtle" />
                    <p className="text-[12.5px] font-medium text-ink-muted">
                      3-way match — Phase 2
                    </p>
                    <p className="text-[11px] text-ink-subtle">
                      Goods Receipt reconciliation is not enabled in Phase 1.
                    </p>
                  </div>
                </Panel>
              </div>
            </div>

            <Card>
              <CardContent className="py-4">
                <h3 className="mb-2 text-[13px] font-semibold text-ink">Line-by-line comparison</h3>
                {previewQ.isLoading ? (
                  <PanelSkeleton />
                ) : rows.length === 0 ? (
                  <p className="py-4 text-center text-[12.5px] text-ink-muted">
                    No comparable line items {invoice.poNumber ? 'for this PO.' : '— invoice has no PO.'}
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-md border border-line">
                    <table className="w-full min-w-[560px] text-left text-[12px]">
                      <thead className="bg-canvas text-[10.5px] uppercase tracking-wide text-ink-subtle">
                        <tr>
                          <th className="px-2.5 py-1.5">Description</th>
                          <th className="px-2.5 py-1.5 text-right">Inv Qty</th>
                          <th className="px-2.5 py-1.5 text-right">PO Rem</th>
                          <th className="px-2.5 py-1.5 text-right">PO Unit</th>
                          <th className="px-2.5 py-1.5 text-right">Billed Unit</th>
                          <th className="px-2.5 py-1.5">Flag</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r, i) => {
                          const qtyHighlight =
                            r.flags.quantityMismatch || r.flags.unmatchedInvoiceLine;
                          const priceHighlight = r.flags.priceMismatch;
                          const rowTint =
                            r.kind === 'invoice_only' || r.flags.missingInvoiceLine
                              ? 'bg-rose-50/70'
                              : priceHighlight && !qtyHighlight
                              ? 'bg-amber-50/50'
                              : qtyHighlight
                              ? 'bg-rose-50/50'
                              : '';

                          return (
                            <tr key={i} className={cn('border-t border-line/60', rowTint)}>
                              <td className="px-2.5 py-1.5">
                                {r.kind === 'invoice_only' && (
                                  <span className="mr-1 rounded bg-rose-100 px-1 py-px text-[10px] font-semibold uppercase text-rose-700">
                                    Invoice only
                                  </span>
                                )}
                                {r.description}
                              </td>
                              <td
                                className={cn(
                                  'px-2.5 py-1.5 text-right tabular-nums',
                                  cellClass(qtyHighlight, 'red'),
                                )}
                              >
                                {r.invoiceQty ?? '—'}
                              </td>
                              <td className="px-2.5 py-1.5 text-right tabular-nums">
                                {r.poRemainingQty ?? '—'}
                              </td>
                              <td className="px-2.5 py-1.5 text-right tabular-nums">
                                {r.poUnitPrice ?? '—'}
                              </td>
                              <td
                                className={cn(
                                  'px-2.5 py-1.5 text-right tabular-nums',
                                  cellClass(priceHighlight, 'amber'),
                                )}
                              >
                                {r.billedUnitPrice ?? '—'}
                              </td>
                              <td className="px-2.5 py-1.5">
                                {!rowHasIssue(r) ? (
                                  <span className="text-emerald-600">OK</span>
                                ) : (
                                  <span
                                    className={
                                      qtyHighlight ? 'text-rose-700' : 'text-amber-700'
                                    }
                                  >
                                    {r.note}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" onClick={() => setFlagOpen(true)} disabled={flag.isPending}>
                <Flag className="h-4 w-4" />
                Flag exception
              </Button>
              <Button
                onClick={() => setConfirmOpen(true)}
                disabled={!canConfirmMatch || confirmMatch.isPending}
                title={
                  invoice.status !== 'PENDING_MATCH'
                    ? 'Invoice is not pending match'
                    : invoice.cfdiValid === false
                    ? 'CFDI invalid — cannot match'
                    : previewQ.isLoading
                    ? 'Loading match preview'
                    : preview?.matchStatus !== 'MATCHED'
                    ? 'Resolve discrepancies first'
                    : undefined
                }
              >
                <CheckCircle2 className="h-4 w-4" />
                {confirmMatch.isPending ? 'Confirming…' : 'Confirm match'}
              </Button>
            </div>
          </div>
        )}
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm match</DialogTitle>
          </DialogHeader>
          {invoice && (
            <div className="space-y-2 text-[13px]">
              <Confirm k="Invoice" v={invoice.invoiceNumber} />
              <Confirm k="Supplier" v={invoice.supplierName} />
              <Confirm k="Amount" v={formatCurrency(Number(invoice.totalAmount), invoice.currency)} />
              <p className="pt-1 text-[12px] text-ink-muted">
                This verifies the line-level 2-way match, updates PO remaining
                quantities, and routes the invoice directly to Pending Approval.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button onClick={doConfirmMatch} disabled={confirmMatch.isPending}>
              {confirmMatch.isPending ? 'Confirming…' : 'Confirm match'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={flagOpen} onOpenChange={setFlagOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Flag exception</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Reason code</Label>
              <Select value={reasonCode} onValueChange={setReasonCode}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REASON_CODES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r.replace(/_/g, ' ')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="flag-notes">
                Notes{reasonCode === 'OTHER' ? ' (required)' : ''}
              </Label>
              <Textarea
                id="flag-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Describe the discrepancy"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="flag-file">Attachment (optional)</Label>
              <Input
                id="flag-file"
                type="file"
                onChange={(e) => setAttachment(e.target.files?.[0]?.name ?? '')}
              />
              {attachment && (
                <span className="text-[11.5px] text-ink-muted">Attached: {attachment}</span>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setFlagOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={flag.isPending || (reasonCode === 'OTHER' && !notes.trim())}
              onClick={() => activeId && flag.mutate(activeId)}
            >
              {flag.isPending ? 'Flagging…' : 'Flag exception'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Panel({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: typeof FileText;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="py-4">
        <div className="mb-3 flex items-center gap-2 border-b border-line pb-2">
          <Icon className="h-4 w-4 text-brand" />
          <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
        </div>
        <div className="space-y-1.5">{children}</div>
      </CardContent>
    </Card>
  );
}

function KV({
  k,
  v,
  strong,
  mismatch,
  altValue,
}: {
  k: string;
  v: string;
  strong?: boolean;
  mismatch?: boolean;
  altValue?: string | null;
}) {
  return (
    <div
      className={cn(
        'flex items-baseline justify-between gap-3',
        mismatch && 'rounded border border-rose-300 bg-rose-50/50 px-2 py-1',
      )}
    >
      <span className="text-[11.5px] text-ink-subtle">{k}</span>
      <div className="text-right">
        <span className={`text-[12.5px] ${strong ? 'font-semibold text-ink' : 'text-ink'}`}>
          {v}
        </span>
        {mismatch && altValue && (
          <p className="text-[10.5px] text-rose-700">Invoice: {altValue}</p>
        )}
      </div>
    </div>
  );
}

function Confirm({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line/60 pb-1.5">
      <span className="text-ink-subtle">{k}</span>
      <span className="font-medium text-ink">{v}</span>
    </div>
  );
}

function PanelSkeleton() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 4 }).map((_, i) => (
        <Skeleton key={i} className="h-5 w-full" />
      ))}
    </div>
  );
}

function PanelEmpty({ text }: { text: string }) {
  return <p className="py-6 text-center text-[12px] text-ink-muted">{text}</p>;
}
