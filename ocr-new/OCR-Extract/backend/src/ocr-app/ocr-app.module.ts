import { Module } from '@nestjs/common';
import { AuditModule } from './audit/audit.module';
import { DocumentsModule } from './documents/documents.module';
import { FilesModule } from './files/files.module';
import { InvoicesModule } from './invoices/invoices.module';
import { OciModule } from './oci/oci.module';
import { OcrModule } from './ocr/ocr.module';
import { PrismaModule } from './prisma/prisma.module';
import { QueueModule } from './queue/queue.module';
import { SharePointModule } from './sharepoint/sharepoint.module';

/**
 * Aggregates the AI Invoice OCR feature set (formerly a standalone NestJS app)
 * into the workflow-service. All OCR HTTP routes are mounted under /api/ocr/*.
 *
 * - Persistence uses Prisma against the workflow database, isolated in the
 *   dedicated `ocr` Postgres schema (see DATABASE_URL).
 * - Authentication is handled by the workflow-service global JwtAuthGuard;
 *   this module brings no auth of its own.
 */
@Module({
  imports: [
    PrismaModule,
    QueueModule,
    FilesModule,
    AuditModule,
    OcrModule,
    InvoicesModule,
    OciModule,
    SharePointModule,
    DocumentsModule,
  ],
})
export class OcrAppModule {}
