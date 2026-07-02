import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiQuery, ApiTags } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';
import * as path from 'path';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { FilesService } from '../files/files.service';
import { UPLOAD_SUBFOLDERS } from '../common/constants';
import { InvoicesService } from '../invoices/invoices.service';
import { OciAutoIngestService } from './oci-autoingest.service';
import { OciService } from './oci.service';

class OciProcessDto {
  @ApiProperty({ description: 'OCI object name to fetch and process', example: 'dummy_invoice_ocr_test.pdf' })
  @IsString()
  @IsNotEmpty()
  objectName!: string;
}

@ApiTags('OCI File Manager')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('ocr/oci')
export class OciController {
  constructor(
    private readonly oci: OciService,
    private readonly files: FilesService,
    private readonly invoices: InvoicesService,
    private readonly autoIngest: OciAutoIngestService,
  ) {}

  /**
   * Scan the bucket now and enqueue any new documents for OCR. Called by the
   * portal upload flow right after a file lands in the bucket so it enters OCR
   * immediately instead of waiting for the next auto-ingest poll tick. Dedup
   * keeps it idempotent.
   */
  @Post('scan')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Scan the OCI bucket now and enqueue new documents for OCR' })
  async scanNow() {
    const result = await this.autoIngest.runScan();
    return { success: true, ...result };
  }

  /**
   * List all files in the OCI bucket.
   * Optionally filter by a prefix (sub-folder).
   */
  @Get('files')
  @ApiOperation({ summary: 'List documents in OCI Object Storage bucket' })
  @ApiQuery({ name: 'prefix', required: false, description: 'OCI object name prefix (folder)' })
  async listFiles(@Query('prefix') prefix?: string) {
    const docs = await this.oci.listDocuments(prefix);
    return {
      success: true,
      count: docs.length,
      files: docs,
    };
  }

  /**
   * Fetch a file from OCI by object name, save it locally, and enqueue for OCR.
   * The file goes through exactly the same pipeline as a direct upload.
   */
  @Post('process')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Fetch an OCI file and trigger OCR processing' })
  async processOciFile(@Body() body: OciProcessDto) {
    if (!body.objectName || !body.objectName.trim()) {
      throw new BadRequestException('objectName is required');
    }

    const SUPPORTED_EXT = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.tif', '.tiff']);
    const ext = path.extname(body.objectName).toLowerCase();
    if (!SUPPORTED_EXT.has(ext)) {
      throw new BadRequestException(
        `Unsupported file type "${ext}". Allowed: ${[...SUPPORTED_EXT].join(', ')}`,
      );
    }

    // Download from OCI to local raw uploads folder
    const rawDir = this.files.getSubfolderPath(UPLOAD_SUBFOLDERS.RAW);
    const localPath = await this.oci.downloadToTmp(body.objectName, rawDir);

    // Build a synthetic Multer file object so we can reuse the existing upload service
    const { promises: fs } = await import('fs');
    const stat = await fs.stat(localPath);
    const mimeMap: Record<string, string> = {
      '.pdf': 'application/pdf',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.tif': 'image/tiff',
      '.tiff': 'image/tiff',
    };

    const syntheticFile: Express.Multer.File = {
      fieldname: 'file',
      originalname: path.basename(body.objectName),
      encoding: '7bit',
      mimetype: mimeMap[ext] ?? 'application/octet-stream',
      size: stat.size,
      buffer: await fs.readFile(localPath),
      destination: rawDir,
      filename: path.basename(localPath),
      path: localPath,
      stream: null as any,
    };

    // Remove the pre-downloaded file so upload() doesn't double-write
    await fs.unlink(localPath).catch(() => {});

    const result = await this.invoices.upload(syntheticFile);
    return {
      success: true,
      source: 'OCI',
      objectName: body.objectName,
      ...result,
    };
  }

  /**
   * Fetch a file from OCI and OCR-extract its fields WITHOUT saving to the DB.
   * The result feeds the human-verification page; saving happens later via
   * POST /api/invoices/commit.
   */
  @Post('extract')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Fetch an OCI file and OCR-extract its fields without saving (for review)' })
  async extractOciFile(@Body() body: OciProcessDto) {
    if (!body.objectName || !body.objectName.trim()) {
      throw new BadRequestException('objectName is required');
    }

    const SUPPORTED_EXT = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.tif', '.tiff']);
    const ext = path.extname(body.objectName).toLowerCase();
    if (!SUPPORTED_EXT.has(ext)) {
      throw new BadRequestException(
        `Unsupported file type "${ext}". Allowed: ${[...SUPPORTED_EXT].join(', ')}`,
      );
    }

    const stagingDir = this.files.getSubfolderPath(UPLOAD_SUBFOLDERS.STAGING);
    const localPath = await this.oci.downloadToTmp(body.objectName, stagingDir);

    const { promises: fsp } = await import('fs');
    const stat = await fsp.stat(localPath);
    const mimeMap: Record<string, string> = {
      '.pdf': 'application/pdf',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.tif': 'image/tiff',
      '.tiff': 'image/tiff',
    };

    const result = await this.invoices.runExtraction(
      path.basename(localPath),
      path.basename(body.objectName),
      mimeMap[ext] ?? 'application/octet-stream',
      stat.size,
    );

    return { success: true, source: 'OCI', objectName: body.objectName, ...result };
  }
}
