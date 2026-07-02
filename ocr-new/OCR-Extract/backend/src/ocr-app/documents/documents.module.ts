import { Module } from '@nestjs/common';
import { OciModule } from '../oci/oci.module';
import { DocumentsController } from './documents.controller';

/**
 * PRD DAT-02 document-view endpoint. Relies on OciService (from OciModule) for
 * the PAR view URL and the global PrismaService for invoice lookup.
 */
@Module({
  imports: [OciModule],
  controllers: [DocumentsController],
})
export class DocumentsModule {}
