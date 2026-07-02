import { Module } from '@nestjs/common';
import { InvoicesModule } from '../invoices/invoices.module';
import { OciAutoIngestService } from './oci-autoingest.service';
import { OciController } from './oci.controller';
import { OciService } from './oci.service';

@Module({
  imports: [InvoicesModule],
  controllers: [OciController],
  providers: [OciService, OciAutoIngestService],
  exports: [OciService],
})
export class OciModule {}
