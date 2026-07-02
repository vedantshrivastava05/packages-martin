import {
  Column,
  DataType,
  Default,
  Model,
  PrimaryKey,
  Table,
} from 'sequelize-typescript';

/**
 * Individual line items belonging to a goods receipt, linked to a PO line.
 */
@Table({
  tableName: 'goods_receipt_lines',
  timestamps: true,
  underscored: true,
})
export class GoodsReceiptLine extends Model<GoodsReceiptLine> {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column(DataType.UUID)
  declare id: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare goodsReceiptId: string;

  @Column({ type: DataType.UUID, allowNull: true })
  declare purchaseOrderLineId: string | null;

  @Column({ type: DataType.DECIMAL(14, 3), allowNull: true })
  declare receivedQuantity: number | null;

  @Column({ type: DataType.DECIMAL(14, 3), allowNull: true })
  declare acceptedQuantity: number | null;

  @Column({ type: DataType.DECIMAL(14, 3), allowNull: true })
  declare rejectedQuantity: number | null;

  @Column({ type: DataType.DECIMAL(16, 4), allowNull: true })
  declare unitPrice: number | null;
}
