import { Injectable, Logger } from '@nestjs/common';
import { AuditAction, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditPayload {
  invoiceId?: string | null;
  action: AuditAction;
  oldValue?: Prisma.InputJsonValue | null;
  newValue?: Prisma.InputJsonValue | null;
  message?: string;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(payload: AuditPayload): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          invoiceId: payload.invoiceId ?? null,
          action: payload.action,
          oldValue: payload.oldValue ?? Prisma.JsonNull,
          newValue: payload.newValue ?? Prisma.JsonNull,
          message: payload.message,
        },
      });
      this.logger.debug(`Audit logged: ${payload.action} :: ${payload.message ?? ''}`);
    } catch (err) {
      this.logger.error(`Failed to write audit log for action=${payload.action}`, err as Error);
    }
  }

  async listForInvoice(invoiceId: string) {
    return this.prisma.auditLog.findMany({
      where: { invoiceId },
      orderBy: { timestamp: 'desc' },
    });
  }
}
