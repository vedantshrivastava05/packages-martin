'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusBadge } from '@/components/invoices/StatusBadge';
import { extractApiError, invoicesApi } from '@/lib/api';
import { queryKeys } from '@/lib/query-client';
import { useAuth } from '@/auth/useAuth';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { InvoiceStatus } from '@/types/invoice';

export default function ExceptionsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: queryKeys.invoicesByStatus('EXCEPTION'),
    queryFn: () => invoicesApi.list('EXCEPTION'),
    staleTime: 15_000,
  });

  // Resolving an exception back into the pipeline is a break-glass transition,
  // which the backend restricts to Finance_Director.
  const canResolve = user?.role === 'Finance_Director' || user?.role === 'VP_Finance';

  const resolve = useMutation({
    mutationFn: (id: string) =>
      invoicesApi.transition(id, 'PENDING_MATCH' as InvoiceStatus, 'Exception resolved — returned to matching'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.invoicesByStatus('EXCEPTION') });
      qc.invalidateQueries({ queryKey: ['invoices'] });
      toast.success('Returned to matching');
    },
    onError: (err) => toast.error(extractApiError(err, 'Could not resolve exception')),
  });

  const invoices = q.data ?? [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-semibold tracking-tight text-ink">
          Exceptions
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          Invoices with flagged discrepancies, held for supervisor resolution.
        </p>
      </div>

      <Card>
        <CardContent className="p-3">
          {q.isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : invoices.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-14 text-center">
              <AlertTriangle className="h-8 w-8 text-ink-subtle" />
              <p className="text-[13px] text-ink-muted">
                No exceptions — the queue is clear.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {invoices.map((inv) => (
                <div
                  key={inv.id}
                  className="flex flex-col gap-3 rounded-lg border border-rose-200 bg-rose-50/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/invoices/${inv.id}`}
                        className="text-[14px] font-semibold text-ink hover:text-brand"
                      >
                        {inv.invoiceNumber}
                      </Link>
                      <StatusBadge status={inv.status} size="sm" />
                    </div>
                    <p className="mt-0.5 text-[12.5px] text-ink-muted">
                      {inv.supplierName}
                      {inv.poNumber ? ` · PO ${inv.poNumber}` : ''} · Flagged{' '}
                      {formatDate(inv.updatedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-[15px] font-semibold tabular-nums text-ink">
                      {formatCurrency(Number(inv.totalAmount), inv.currency)}
                    </span>
                    {canResolve && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={resolve.isPending}
                        onClick={() => resolve.mutate(inv.id)}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Return to matching
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
