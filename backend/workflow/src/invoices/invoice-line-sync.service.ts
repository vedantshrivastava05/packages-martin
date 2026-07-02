import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { InvoiceLineItem } from '../invoices/entities/invoice-line-item.entity';
import { PrismaService } from '../ocr-app/prisma/prisma.service';
import { extractInvoiceItemCode } from '../match-records/line-matcher';

@Injectable()
export class InvoiceLineSyncService {
  private readonly logger = new Logger(InvoiceLineSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectModel(InvoiceLineItem)
    private readonly lineModel: typeof InvoiceLineItem,
  ) {}

  /**
   * Copy OCR Prisma invoice lines into workflow `invoice_line_items`.
   * Idempotent per (invoiceId, lineNumber).
   */
  async syncFromOcr(invoiceId: string): Promise<number> {
    const ocrLines = await this.prisma.invoiceLine.findMany({
      where: { invoiceId },
      orderBy: { id: 'asc' },
    });
    if (ocrLines.length === 0) {
      return 0;
    }

    let lineNumber = 0;
    for (const row of ocrLines) {
      lineNumber += 1;
      const description = row.description ?? null;
      const skuOrPartNumber =
        description !== null
          ? (() => {
              const code = extractInvoiceItemCode({
                id: row.id,
                lineNumber,
                description,
                skuOrPartNumber: null,
                quantity:
                  row.quantity === null ? null : Number(row.quantity),
                unitPrice:
                  row.unitPrice === null ? null : Number(row.unitPrice),
                lineTotal:
                  row.lineTotal === null ? null : Number(row.lineTotal),
              });
              return code ?? description;
            })()
          : null;

      const quantity =
        row.quantity === null || row.quantity === undefined
          ? null
          : Number(row.quantity);
      const unitPrice =
        row.unitPrice === null || row.unitPrice === undefined
          ? null
          : Number(row.unitPrice);
      const lineTotal =
        row.lineTotal === null || row.lineTotal === undefined
          ? null
          : Number(row.lineTotal);

      const existing = await this.lineModel.findOne({
        where: { invoiceId, lineNumber },
      });
      const payload = {
        invoiceId,
        lineNumber,
        description,
        skuOrPartNumber,
        quantity,
        unitPrice,
        lineTotal,
        unitOfMeasure: null,
      };
      if (existing) {
        await existing.update(payload);
      } else {
        await this.lineModel.create(payload as InvoiceLineItem);
      }
    }

    this.logger.debug(
      `Synced ${ocrLines.length} line(s) from OCR to workflow for invoice ${invoiceId}`,
    );
    return ocrLines.length;
  }
}
