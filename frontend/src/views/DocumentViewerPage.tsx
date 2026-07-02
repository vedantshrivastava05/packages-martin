'use client';

import { useSearchParams } from 'next/navigation';
import { FileSearch } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DocumentViewer } from '@/components/invoices/DocumentViewer';

/**
 * Standalone document preview page. Pass an invoice id via `?id=` to load the
 * original file from GET /api/documents/:id/view. Not wired to the sidebar yet;
 * embedded preview lives on OCR validation and invoice review screens.
 */
export default function DocumentViewerPage() {
  const searchParams = useSearchParams();
  const invoiceId = searchParams.get('id');

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand/10">
          <FileSearch className="h-5 w-5 text-brand" />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-ink">Document Viewer</h1>
          <p className="text-sm text-ink-muted">
            Preview the original invoice file for a processed record.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            {invoiceId ? `Invoice ${invoiceId}` : 'No invoice selected'}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="h-[min(72vh,720px)] border-t border-line">
            <DocumentViewer invoiceId={invoiceId} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
