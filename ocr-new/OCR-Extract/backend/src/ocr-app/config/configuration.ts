// NOTE: This config is merged into the workflow-service ConfigModule alongside
// the main configuration.ts. Keys that the workflow config already owns
// (port, nodeEnv, jwt) are intentionally omitted here so they are not
// clobbered. Only OCR-specific namespaces are contributed.
export interface OcrAppConfig {
  appName: string;
  database: {
    url: string;
  };
  redis: {
    host: string;
    port: number;
    password?: string;
  };
  admin: {
    username: string;
    password: string;
  };
  upload: {
    dir: string;
    maxFileSizeMB: number;
  };
  ocr: {
    language: string;
    maxRetries: number;
    confidenceThreshold: number;
    tessdataDir?: string;
  };
  oci: {
    parUrl: string;
  };
  sharePoint: {
    tenantId: string;
    clientId: string;
    clientSecret: string;
    driveId: string;
    rootFolder: string;
  };
}

export default (): OcrAppConfig => ({
  appName: process.env.APP_NAME ?? 'AI-Invoice-OCR',
  database: {
    url: process.env.DATABASE_URL ?? '',
  },
  redis: {
    host: process.env.REDIS_HOST ?? 'localhost',
    port: parseInt(process.env.REDIS_PORT ?? '6379', 10),
    password: process.env.REDIS_PASSWORD || undefined,
  },
  admin: {
    username: process.env.ADMIN_USERNAME ?? 'admin',
    password: process.env.ADMIN_PASSWORD ?? 'admin123',
  },
  upload: {
    dir: process.env.UPLOAD_DIR ?? './uploads',
    maxFileSizeMB: parseInt(process.env.MAX_FILE_SIZE_MB ?? '10', 10),
  },
  ocr: {
    // 'eng+spa' = English + Spanish combined Tesseract pass, passed straight to
    // the native binary's `-l` flag. Requires the matching traineddata packs to
    // be installed on the system (Docker: tesseract-ocr-data-eng/-spa; macOS
    // dev: `brew install tesseract tesseract-lang`). Override via env if Spanish
    // OCR is not needed in a deployment.
    language: process.env.OCR_LANGUAGE ?? 'eng+spa',
    maxRetries: parseInt(process.env.OCR_MAX_RETRIES ?? '3', 10),
    confidenceThreshold: parseInt(process.env.CONFIDENCE_THRESHOLD ?? '80', 10),
    // Directory holding the *.traineddata models. When unset, Tesseract uses its
    // compiled-in default (e.g. brew/apk location). In Docker this points at the
    // downloaded high-accuracy tessdata_best models via TESSDATA_PREFIX.
    tessdataDir: process.env.OCR_TESSDATA_DIR || process.env.TESSDATA_PREFIX || undefined,
  },
  oci: {
    parUrl: process.env.OCI_PAR_URL ?? '',
  },
  sharePoint: {
    // SharePoint/OneDrive (Graph) source for the OCR poller. Credentials default
    // to the GRAPH_* app registration; SP_GRAPH_* override them if they diverge.
    tenantId: process.env.SP_GRAPH_TENANT_ID || process.env.GRAPH_TENANT_ID || '',
    clientId: process.env.SP_GRAPH_CLIENT_ID || process.env.GRAPH_CLIENT_ID || '',
    clientSecret: process.env.SP_GRAPH_CLIENT_SECRET || process.env.GRAPH_CLIENT_SECRET || '',
    driveId: process.env.SP_DRIVE_ID ?? '',
    rootFolder: process.env.SP_ROOT_FOLDER ?? 'AP-Ingestion',
  },
});
