import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { PurchaseOrder } from './entities/purchase-order.entity';
import { PurchaseOrderLine } from './entities/purchase-order-line.entity';
import {
  poLineRemainingAmount,
  poLineRemainingQuantity,
  toMatchablePoLine,
} from '../match-records/line-matcher';

export interface PurchaseOrderLineResponse {
  lineNum: number;
  itemCode: string | null;
  description: string | null;
  orderedQty: number;
  remainingQty: number;
  unitPrice: number;
  remainingAmount: number;
  unitOfMeasure: string;
  lineTotal: number;
}

export interface PurchaseOrderWithLines {
  header: PurchaseOrder;
  lines: PurchaseOrderLineResponse[];
}

/**
 * Read access to the seeded `purchase_orders` table (the rows produced by
 * seed-purchase-orders.ts). This is the same table the 2-way match gate
 * resolves against, so the match workbench PO panel and the server-side match
 * verdict share a single source of truth (no integrations/CMS dependency).
 */
@Injectable()
export class PurchaseOrdersService {
  constructor(
    @InjectModel(PurchaseOrder)
    private readonly poModel: typeof PurchaseOrder,
    @InjectModel(PurchaseOrderLine)
    private readonly poLineModel: typeof PurchaseOrderLine,
  ) {}

  findByPoNumber(poNumber: string): Promise<PurchaseOrder | null> {
    return this.poModel.findOne({ where: { poNumber } });
  }

  async findWithLinesByPoNumber(
    poNumber: string,
  ): Promise<PurchaseOrderWithLines | null> {
    const header = await this.poModel.findOne({ where: { poNumber } });
    if (!header) {
      return null;
    }
    const rawLines = await this.poLineModel.findAll({
      where: { purchaseOrderId: header.id },
      order: [['lineNumber', 'ASC']],
    });
    const lines = rawLines.map((line) => this.toLineResponse(line));
    return { header, lines };
  }

  private toLineResponse(line: PurchaseOrderLine): PurchaseOrderLineResponse {
    const matchable = toMatchablePoLine(line);
    const orderedQty = Number(line.orderQuantity ?? 0);
    const unitPrice = Number(line.unitPrice ?? 0);
    const lineTotal = Number(line.lineTotal ?? orderedQty * unitPrice);
    return {
      lineNum: line.lineNumber,
      itemCode: line.itemCode,
      description: line.description,
      orderedQty,
      remainingQty: poLineRemainingQuantity(matchable),
      unitPrice,
      remainingAmount: poLineRemainingAmount(matchable),
      unitOfMeasure: line.unitOfMeasure ?? '',
      lineTotal,
    };
  }
}
