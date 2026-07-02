import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { Invoice } from '../invoices/entities/invoice.entity';
import { InvoicesModule } from '../invoices/invoices.module';
import { OcrWorkflowBridgeService } from './ocr-workflow-bridge.service';

/**
 * Wires the OCR->workflow bridge. Pulls in the Sequelize Invoice model and the
 * audit service; PrismaService (OCR schema) is provided globally by PrismaModule.
 */
@Module({
  imports: [
    SequelizeModule.forFeature([Invoice]),
    AuditLogsModule,
    InvoicesModule,
  ],
  providers: [OcrWorkflowBridgeService],
})
export class OcrWorkflowBridgeModule {}
