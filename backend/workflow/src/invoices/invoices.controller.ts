import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { InvoicesService } from './invoices.service';
import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { QueryInvoicesDto } from './dto/query-invoices.dto';
import { SearchInvoicesDto } from './dto/search-invoices.dto';
import { UpdateInvoiceDto } from './dto/update-invoice.dto';
import { FlagExceptionDto } from './dto/flag-exception.dto';
import {
  RejectInvoiceDto,
  TransitionInvoiceDto,
} from './dto/transition-invoice.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import { InvoiceStatus } from '../common/enums/invoice-status.enum';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';

/**
 * Phase 1 / WF-02 endpoints.
 *
 * - POST   /api/invoices                          create (any authenticated user; system actor in production)
 * - GET    /api/invoices/:id                      fetch
 * - GET    /api/invoices/:id/allowed-transitions  for UI button enablement
 * - POST   /api/invoices/:id/transitions          generic transition (used by tests + ops; FD only)
 * - POST   /api/invoices/:id/submit-review        Aditya UI hook (PENDING_REVIEW -> PENDING_MATCH)
 * - POST   /api/invoices/:id/submit-match         Yash UI hook, step 1 (PENDING_MATCH -> MATCHED)
 * - POST   /api/invoices/:id/submit-approval      Yash UI hook, step 2 (MATCHED -> PENDING_APPROVAL; WF-03 routing engine)
 * - POST   /api/invoices/:id/approve              approver action (PENDING_APPROVAL -> APPROVED)
 * - POST   /api/invoices/:id/reject               approver action (PENDING_APPROVAL -> REJECTED)
 * - POST   /api/invoices/:id/flag-exception       AP_Clerk action (PENDING_MATCH -> EXCEPTION)
 */
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Post()
  async create(
    @Body() dto: CreateInvoiceDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const invoice = await this.invoices.create(dto, user.id);
    return { success: true, data: this.toDto(invoice) };
  }

  /**
   * Paginated list for the dashboard / workbench grids. Any authenticated
   * user may list; filter via ?status=&plantId=&currentApproverId=&supplierId=
   * and page through with ?page=&limit=.
   */
  @Get()
  async findAll(@Query() query: QueryInvoicesDto) {
    const result = await this.invoices.findAll(query);
    return {
      success: true,
      data: result.data.map((invoice) => this.toDto(invoice)),
      pagination: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: result.totalPages,
      },
    };
  }

  /**
   * PRD DAT-05 advanced search. Filters: dateFrom/dateTo, supplierName,
   * supplierId, poNumber, invoiceNumber, status, amountMin/amountMax,
   * ingestionChannel; plus sortBy/sortDir + pagination. CSV export via
   * ?format=csv or the `Accept: text/csv` header.
   *
   * NOTE: declared before `:id` so the literal path wins the route match.
   */
  @Get('search')
  async search(
    @Query() dto: SearchInvoicesDto,
    @Headers('accept') accept: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.invoices.search(dto);
    const wantsCsv =
      dto.format === 'csv' || (accept ?? '').includes('text/csv');

    if (wantsCsv) {
      res.set({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="invoices.csv"',
      });
      return this.toCsv(result.data);
    }

    return {
      success: true,
      data: result.data.map((invoice) => this.toDto(invoice)),
      pagination: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: result.totalPages,
      },
    };
  }

  @Get(':id')
  async findOne(@Param('id', new ParseUUIDPipe()) id: string) {
    const invoice = await this.invoices.findById(id);
    return { success: true, data: this.toDto(invoice) };
  }

  /**
   * PRD DAT-03: edit invoice fields (not status). Returns the updated record.
   */
  @Patch(':id')
  async update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateInvoiceDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const invoice = await this.invoices.update(id, dto, user.id);
    return { success: true, data: this.toDto(invoice) };
  }

  /**
   * PRD DAT-03: soft delete (paranoid). The row is retained for the 7-year
   * audit window; reads exclude it.
   */
  @Delete(':id')
  async remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.invoices.softDelete(id, user.id);
    return { success: true, data: { id, deleted: true } };
  }

  @Get(':id/allowed-transitions')
  async allowedTransitions(@Param('id', new ParseUUIDPipe()) id: string) {
    const invoice = await this.invoices.findById(id);
    return {
      success: true,
      data: {
        id: invoice.id,
        currentStatus: invoice.status,
        allowedTransitions: this.invoices.getAllowedTransitions(invoice.status),
      },
    };
  }

  /**
   * Dry-run 2-way match for the workbench: discrepancies, header diffs, and
   * line comparison rows. Syncs OCR lines before evaluate (same as confirm).
   */
  @Get(':id/match-preview')
  async matchPreview(@Param('id', new ParseUUIDPipe()) id: string) {
    const data = await this.invoices.getMatchPreview(id);
    return { success: true, data };
  }

  /**
   * Generic admin / ops transition. Restricted to Finance_Director so
   * arbitrary moves cannot be made by anyone else (this endpoint exists
   * primarily for testing and break-glass scenarios).
   */
  @Post(':id/transitions')
  @Roles(Role.FINANCE_DIRECTOR, Role.FINANCE_MANAGER)
  @HttpCode(HttpStatus.OK)
  async transition(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: TransitionInvoiceDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const updated = await this.invoices.transition(id, dto.to, {
      performedBy: user.id,
      notes: dto.notes ?? null,
    });
    return { success: true, data: this.toDto(updated) };
  }

  @Post(':id/submit-review')
  @HttpCode(HttpStatus.OK)
  async submitReview(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    // Idempotent: if the invoice has already advanced past review (e.g. a
    // double-click, a stale review list, or the OCR->workflow bridge), return
    // it unchanged instead of attempting an illegal PENDING_MATCH -> PENDING_MATCH
    // transition. Only the genuine PENDING_REVIEW -> PENDING_MATCH step runs the
    // state machine.
    const current = await this.invoices.findById(id);
    if (current.status !== InvoiceStatus.PENDING_REVIEW) {
      return { success: true, data: this.toDto(current) };
    }

    const updated = await this.invoices.transition(
      id,
      InvoiceStatus.PENDING_MATCH,
      { performedBy: user.id, notes: 'OCR review completed by AP Clerk' },
    );
    return { success: true, data: this.toDto(updated) };
  }

  /**
   * Yash's hook from UI-B-05: verify line-level 2-way match. On success moves
   * PENDING_MATCH -> PENDING_APPROVAL (match + approval routing chained).
   */
  @Post(':id/submit-match')
  @HttpCode(HttpStatus.OK)
  async submitMatch(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const queued = await this.invoices.submitMatch(id, user.id);
    return { success: true, data: this.toDto(queued) };
  }

  /**
   * Yash's hook from UI-B-05, step 2: route a MATCHED invoice for approval.
   * Moves MATCHED -> PENDING_APPROVAL and uses the WF-03 rules engine to
   * compute the approver chain.
   */
  @Post(':id/submit-approval')
  @HttpCode(HttpStatus.OK)
  async submitForApproval(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const queued = await this.invoices.submitForApproval(id, user.id);
    return { success: true, data: this.toDto(queued) };
  }

  @Post(':id/approve')
  @Roles(Role.PLANT_MANAGER, Role.FINANCE_DIRECTOR, Role.FINANCE_MANAGER, Role.VP_FINANCE)
  @HttpCode(HttpStatus.OK)
  async approve(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const result = await this.invoices.approve(id, user.id);
    return {
      success: true,
      data: {
        ...this.toDto(result.invoice),
        chainComplete: result.chainComplete,
        nextApproverId: result.nextApproverId,
      },
    };
  }

  @Post(':id/reject')
  @Roles(Role.PLANT_MANAGER, Role.FINANCE_DIRECTOR, Role.FINANCE_MANAGER, Role.VP_FINANCE)
  @HttpCode(HttpStatus.OK)
  async reject(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RejectInvoiceDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const updated = await this.invoices.reject(id, user.id, dto.reason);
    return { success: true, data: this.toDto(updated) };
  }

  @Post(':id/flag-exception')
  @HttpCode(HttpStatus.OK)
  async flagException(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: FlagExceptionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const updated = await this.invoices.transition(id, InvoiceStatus.EXCEPTION, {
      performedBy: user.id,
      notes: dto.notes ?? `Exception flagged: ${dto.reasonCode}`,
      metadata: {
        reasonCode: dto.reasonCode,
        attachmentRef: dto.attachmentRef ?? null,
      },
    });
    return { success: true, data: this.toDto(updated) };
  }

  private toDto(invoice: import('./entities/invoice.entity').Invoice) {
    return {
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      supplierName: invoice.supplierName,
      supplierId: invoice.supplierId,
      poNumber: invoice.poNumber,
      totalAmount: invoice.totalAmount,
      currency: invoice.currency,
      status: invoice.status,
      cfdiValid: invoice.cfdiValid,
      ingestionChannel: invoice.ingestionChannel,
      plantId: invoice.plantId,
      currentApproverId: invoice.currentApproverId,
      approvalChain: invoice.approvalChain,
      approvalsCompleted: invoice.approvalsCompleted,
      rejectionReason: invoice.rejectionReason,
      pendingApprovalSince: invoice.pendingApprovalSince,
      lastEscalatedAt: invoice.lastEscalatedAt,
      createdAt: invoice.get('createdAt'),
      updatedAt: invoice.get('updatedAt'),
    };
  }

  /** Render search results as CSV (PRD DAT-05 export). */
  private toCsv(invoices: import('./entities/invoice.entity').Invoice[]): string {
    const cols = [
      'id',
      'invoiceNumber',
      'supplierName',
      'supplierId',
      'poNumber',
      'totalAmount',
      'currency',
      'status',
      'ingestionChannel',
      'plantId',
      'createdAt',
    ] as const;
    const esc = (v: unknown): string => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = cols.join(',');
    const lines = invoices.map((invoice) => {
      const dto = this.toDto(invoice) as Record<string, unknown>;
      return cols.map((c) => esc(dto[c])).join(',');
    });
    return [header, ...lines].join('\n');
  }
}
