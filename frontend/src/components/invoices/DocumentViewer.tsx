'use client';

import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileWarning, Loader2, Minus, Plus, RotateCw } from 'lucide-react';
import { api, documentsApi } from '@/lib/api';
import { queryKeys } from '@/lib/query-client';
import { Button } from '@/components/ui/button';

/**
 * Renders the original invoice document (PRD UI-A-03 / DAT-02). Fetches a
 * short-lived view URL from GET /api/documents/:id/view and shows it inline.
 * PDFs render in an iframe; images render with zoom controls.
 */
export function DocumentViewer({
  invoiceId,
  filename,
}: {
  invoiceId?: string | null;
  filename?: string | null;
}) {
  const [zoom, setZoom] = useState(1);

  const q = useQuery({
    queryKey: invoiceId ? queryKeys.documentView(invoiceId) : ['documents', 'noop'],
    queryFn: () => documentsApi.view(invoiceId as string),
    enabled: !!invoiceId,
  });

  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [isFetchingBlob, setIsFetchingBlob] = useState(false);

  useEffect(() => {
    let active = true;
    if (q.data?.source === 'api') {
      setIsFetchingBlob(true);
      api.get(q.data.url, { responseType: 'blob' })
        .then((res) => {
          if (active) {
            setBlobUrl(URL.createObjectURL(res.data));
            setIsFetchingBlob(false);
          }
        })
        .catch(() => {
          if (active) setIsFetchingBlob(false);
        });
    } else {
      setBlobUrl(null);
    }

    return () => {
      active = false;
    };
  }, [q.data]);

  useEffect(() => {
    return () => {
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
      }
    };
  }, [blobUrl]);

  if (!invoiceId) {
    return <Shell><Hint icon={FileWarning} text="Select an invoice to preview its document." /></Shell>;
  }
  if (q.isLoading || isFetchingBlob) {
    return <Shell><Loader2 className="h-6 w-6 animate-spin text-brand" /></Shell>;
  }
  if (q.isError || !q.data?.url) {
    return <Shell><Hint icon={FileWarning} text="Document not available for this invoice." /></Shell>;
  }

  const url = q.data.source === 'api' ? (blobUrl ?? q.data.url) : q.data.url;
  const looksPdf = (q.data.originalFilename ?? filename ?? url).toLowerCase().includes('.pdf');
  // The built-in browser PDF viewer honours the `#zoom=` fragment, so PDFs get
  // real zoom (not just iframe scroll); images use a CSS transform.
  const pdfSrc = looksPdf
    ? `${url}${url.includes('#') ? '&' : '#'}toolbar=1&navpanes=0&zoom=${Math.round(zoom * 100)}`
    : url;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-end gap-1 border-b border-line px-2 py-1.5">
        <Button variant="ghost" size="icon-sm" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}>
          <Minus className="h-3.5 w-3.5" />
        </Button>
        <span className="w-10 text-center text-[11px] tabular-nums text-ink-muted">
          {Math.round(zoom * 100)}%
        </span>
        <Button variant="ghost" size="icon-sm" onClick={() => setZoom((z) => Math.min(3, z + 0.25))}>
          <Plus className="h-3.5 w-3.5" />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => setZoom(1)}>
          <RotateCw className="h-3.5 w-3.5" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-canvas">
        {looksPdf ? (
          <iframe
            key={pdfSrc}
            src={pdfSrc}
            title="Invoice document"
            className="h-full min-h-[480px] w-full"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={url}
            alt="Invoice document"
            style={{ transform: `scale(${zoom})`, transformOrigin: 'top center' }}
            className="mx-auto block"
          />
        )}
      </div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-[480px] items-center justify-center bg-canvas">
      {children}
    </div>
  );
}

function Hint({ icon: Icon, text }: { icon: typeof FileWarning; text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 text-center text-ink-muted">
      <Icon className="h-8 w-8 text-ink-subtle" />
      <p className="max-w-[240px] text-[13px]">{text}</p>
    </div>
  );
}
