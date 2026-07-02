import {
  Controller,
  Get,
  NotFoundException,
  Param,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import { PurchaseOrdersService } from './purchase-orders.service';

/**
 * Cached PO read for the 3-way match workbench (UI-B). Returns the canonical
 * PO header; goods-receipt line items (ordered/received qty, unit price) come
 * from GET /api/integrations/goods-receipts.
 */
@ApiTags('Purchase Orders')
@Controller('api/integrations')
export class PurchaseOrdersController {
  constructor(private readonly poService: PurchaseOrdersService) {}

  @Get('purchase-orders/:poNumber')
  @ApiOperation({
    summary: 'Fetch a cached purchase order header + line items by PO number',
  })
  async getPurchaseOrder(@Param('poNumber') poNumber: string) {
    const po = await this.poService.findByPoNumber(poNumber);
    if (!po) {
      throw new NotFoundException(`Purchase order ${poNumber} not found`);
    }
    const lineItems = this.poService.getLines(po.poNumber);
    return {
      success: true,
      data: {
        poNumber: po.poNumber,
        supplierCode: po.supplierCode,
        vendorCode: po.vendorCode,
        supplierName: po.supplierName,
        plantId: po.plantId,
        currency: po.currency,
        totalAmount: Number(po.totalAmount),
        status: po.status,
        issuedDate: po.issuedDate,
        expectedDeliveryDate: po.expectedDeliveryDate,
        lineItems,
      },
    };
  }
}
