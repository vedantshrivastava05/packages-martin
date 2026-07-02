import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  MockEpicorService,
  MockPurchaseOrderLine,
} from '../../mock-epicor/mock-epicor.service';
import { PurchaseOrderEntity } from '../entities/purchase-order.entity';

/**
 * Read access to the synced purchase-order cache (INT-02). Used by the 3-way
 * match workbench to show the PO header alongside the invoice and goods
 * receipts. (Soft-deleted rows are excluded automatically by TypeORM.)
 *
 * The canonical `purchase_orders` table stores headers only, so PO line items
 * are re-fetched from the source (mock Epicor) on read and merged into the
 * response — this is what the matching workbench aligns against the GR lines.
 */
@Injectable()
export class PurchaseOrdersService {
  constructor(
    @InjectRepository(PurchaseOrderEntity)
    private readonly repo: Repository<PurchaseOrderEntity>,
    private readonly mockEpicor: MockEpicorService,
  ) {}

  findByPoNumber(poNumber: string): Promise<PurchaseOrderEntity | null> {
    return this.repo.findOne({ where: { poNumber } });
  }

  /** PO line items by PO number (from source ERP / mock), region-normalised. */
  getLines(poNumber: string): MockPurchaseOrderLine[] {
    return this.mockEpicor.getPurchaseOrderLines(poNumber);
  }
}
