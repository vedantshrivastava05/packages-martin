import {
  Column,
  DataType,
  Default,
  Index,
  Model,
  PrimaryKey,
  Table,
} from 'sequelize-typescript';

export enum PurchaseOrderLineStatus {
  OPEN = 'OPEN',
  PARTIALLY_RECEIVED = 'PARTIALLY_RECEIVED',
  FULLY_RECEIVED = 'FULLY_RECEIVED',
  CANCELLED = 'CANCELLED',
}

/**
 * Individual line items belonging to a purchase order header.
 */
@Table({
  tableName: 'purchase_order_lines',
  timestamps: true,
  underscored: true,
})
export class PurchaseOrderLine extends Model<PurchaseOrderLine> {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column(DataType.UUID)
  declare id: string;

  @Index({ name: 'purchase_order_lines_po_line_uq', unique: true })
  @Column({ type: DataType.UUID, allowNull: false })
  declare purchaseOrderId: string;

  @Index({ name: 'purchase_order_lines_po_line_uq', unique: true })
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare lineNumber: number;

  @Column({ type: DataType.STRING(120), allowNull: true })
  declare itemCode: string | null;

  @Column({ type: DataType.STRING(500), allowNull: true })
  declare description: string | null;

  @Column({ type: DataType.DECIMAL(14, 3), allowNull: true })
  declare orderQuantity: number | null;

  @Column({ type: DataType.DECIMAL(14, 3), allowNull: true })
  declare reservedQuantity: number | null;

  @Column({ type: DataType.DECIMAL(14, 3), allowNull: true })
  declare consumedQuantity: number | null;

  @Column({ type: DataType.STRING(20), allowNull: true })
  declare unitOfMeasure: string | null;

  @Column({ type: DataType.DECIMAL(16, 4), allowNull: true })
  declare unitPrice: number | null;

  @Column({ type: DataType.DECIMAL(16, 2), allowNull: true })
  declare lineTotal: number | null;

  @Column({ type: DataType.DECIMAL(14, 3), allowNull: true })
  declare remainingQuantity: number | null;

  @Column({ type: DataType.DECIMAL(16, 2), allowNull: true })
  declare remainingAmount: number | null;

  @Default(PurchaseOrderLineStatus.OPEN)
  @Column({
    type: DataType.ENUM(...Object.values(PurchaseOrderLineStatus)),
    allowNull: false,
  })
  declare status: PurchaseOrderLineStatus;
}
