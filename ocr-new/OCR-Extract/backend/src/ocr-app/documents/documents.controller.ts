import {
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OciService } from '../oci/oci.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * PRD DAT-02 - document viewer hand-off.
 *
 * GET /api/documents/:id/view returns a short-lived, directly-loadable URL for
 * the original invoice document so the split-screen PDF viewer (UI-A-03) can
 * render it without proxying bytes through the API.
 *
 * When OCI is configured the URL is the PAR-signed object URL (the SAS
 * equivalent in this deployment). Otherwise it falls back to the
 * authenticated streaming endpoint.
 */
@ApiTags('Documents')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('documents')
export class DocumentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly oci: OciService,
    private readonly config: ConfigService,
  ) {}

  @Get(':id/view')
  @ApiOperation({ summary: 'Get a short-lived view URL for an invoice document' })
  async view(@Param('id', new ParseUUIDPipe()) id: string) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      select: { id: true, originalFilename: true },
    });
    if (!invoice) {
      throw new NotFoundException(`Invoice ${id} not found`);
    }

    const expiresInMinutes = parseInt(
      this.config.get<string>('DOCUMENT_VIEW_EXPIRY_MINUTES') ?? '15',
      10,
    );

    // Ingestion stores objects under `<prefix><originalFilename>` (default raw/).
    const prefix = this.config.get<string>('OCI_AUTOINGEST_PREFIX') ?? 'raw/';
    const objectName = invoice.originalFilename
      ? `${prefix}${invoice.originalFilename}`
      : null;
    const ociUrl = objectName ? this.oci.getViewUrl(objectName) : null;

    if (ociUrl) {
      return {
        success: true,
        data: { url: ociUrl, source: 'oci', expiresInMinutes, originalFilename: invoice.originalFilename },
      };
    }

    // Fallback: stream through the API (requires the bearer token). The path is
    // relative to the client's API base URL (which already includes the global
    // `/api` prefix), so it must NOT be repeated here — otherwise the viewer
    // requests `/api/api/ocr/...` and the document fails to load.
    return {
      success: true,
      data: {
        url: `/ocr/invoices/${id}/file`,
        source: 'api',
        expiresInMinutes,
        originalFilename: invoice.originalFilename,
      },
    };
  }
}
