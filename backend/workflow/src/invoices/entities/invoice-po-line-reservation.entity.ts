import {
  Column,
  DataType,
  Default,
  Model,
  PrimaryKey,
  Table,
} from 'sequelize-typescript';

export enum ReservationStatus {
  RESERVED = 'RESERVED',
  PARTIAL = 'PARTIAL',
  CONSUMED = 'CONSUMED',
  RELEASED = 'RELEASED',
}

/**
 * Links an invoice line to a PO line with reserved quantity/amount tracking.
 */
@Table({
  tableName: 'invoice_po_line_reservations',
  timestamps: true,
  underscored: true,
})
export class InvoicePoLineReservation extends Model<InvoicePoLineReservation> {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column(DataType.UUID)
  declare id: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare invoiceId: string;

  @Column({ type: DataType.UUID, allowNull: true })
  declare invoiceLineId: string | null;

  @Column({ type: DataType.UUID, allowNull: false })
  declare purchaseOrderId: string;

  @Column({ type: DataType.UUID, allowNull: true })
  declare purchaseOrderLineId: string | null;

  @Column({ type: DataType.DECIMAL(14, 3), allowNull: true })
  declare reservedQuantity: number | null;

  @Column({ type: DataType.DECIMAL(16, 2), allowNull: true })
  declare reservedAmount: number | null;

  @Default(ReservationStatus.RESERVED)
  @Column({
    type: DataType.ENUM(...Object.values(ReservationStatus)),
    allowNull: false,
  })
  declare status: ReservationStatus;

  @Column({ type: DataType.DATE, allowNull: true })
  declare reservedAt: Date | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare consumedAt: Date | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare releasedAt: Date | null;
}
