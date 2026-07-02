import {
  IsBoolean,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateInvoiceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  invoiceNumber!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(255)
  supplierName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  supplierId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  poNumber?: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  totalAmount!: number;

  /** Invoiced quantity for the matched PO line (2-way match criterion). */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  quantity?: number;

  /** Invoiced unit cost for the matched PO line (2-way match criterion). */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  unitPrice?: number;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsBoolean()
  cfdiValid?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  ingestionChannel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  plantId?: string;
}
