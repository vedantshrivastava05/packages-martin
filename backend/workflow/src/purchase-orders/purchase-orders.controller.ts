import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PurchaseOrdersService } from './purchase-orders.service';

/**
 * Seeded PO read for the 2-way match workbench (UI-B). Serves the workflow
 * service's own `purchase_orders` + `purchase_order_lines` tables so the PO
 * panel matches the line-level match gate.
 */
@ApiTags('Purchase Orders')
@Controller('purchase-orders')
export class PurchaseOrdersController {
  constructor(private readonly poService: PurchaseOrdersService) {}

  @Get(':poNumber')
  @ApiOperation({
    summary: 'Fetch a seeded purchase order header and line items by PO number',
  })
  async getPurchaseOrder(@Param('poNumber') poNumber: string) {
    const result = await this.poService.findWithLinesByPoNumber(poNumber);
    if (!result) {
      throw new NotFoundException(`Purchase order ${poNumber} not found`);
    }
    const { header: po, lines: lineItems } = result;
    const totalAmount = Number(po.totalAmount ?? po.orderTotal ?? 0);
    return {
      success: true,
      data: {
        poNumber: po.poNumber,
        supplierName: po.supplierName,
        supplierCode: po.supplierCode,
        vendorCode: po.supplierCode,
        plantId: po.plantId,
        currency: po.currency,
        totalAmount,
        status: po.status,
        issuedDate: po.issuedDate,
        expectedDeliveryDate: po.expectedDeliveryDate,
        lineItems,
      },
    };
  }
}
