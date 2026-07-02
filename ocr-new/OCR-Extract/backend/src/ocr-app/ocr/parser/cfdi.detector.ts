import { Injectable, Logger } from '@nestjs/common';

export interface CfdiDetectionResult {
  /** Whether the document looks like a Mexican CFDI invoice. */
  detected: boolean;
  /** Number of CFDI signal keywords matched (case-insensitive). */
  hits: number;
  /** Which keywords were matched, for diagnostics and audit logs. */
  matchedKeywords: string[];
  /** Whether at least one Mexican RFC tax-id pattern was found. */
  rfcFound: boolean;
}

/**
 * Detects Mexican CFDI (Comprobante Fiscal Digital por Internet) invoices.
 *
 * CFDI is the official Mexican electronic invoice format and a CFDI document
 * is highly likely to contain a recognisable subset of the keywords below
 * along with a Mexican RFC tax ID.
 *
 * Decision rule (Feature 6):
 *   - If the explicit string "CFDI" appears anywhere -> detected.
 *   - Else if at least 2 distinct CFDI keywords appear -> detected.
 *   - Else if exactly 1 keyword + an RFC pattern appears -> detected.
 *   - Otherwise -> not detected.
 *
 * The detector is intentionally case-insensitive and tolerant of OCR noise
 * (e.g. it matches "Factura", "FACTURA", and "factura" alike).
 */
@Injectable()
export class CfdiDetector {
  private readonly logger = new Logger(CfdiDetector.name);

  /** Per Feature 6: the canonical CFDI signal words. */
  private static readonly KEYWORDS = [
    'CFDI',
    'Factura',
    'IVA',
    'RFC',
    'Emisor',
    'Receptor',
  ] as const;

  /**
   * Mexican RFC pattern. Personas Morales: 3 uppercase + 6 digits + 3 alnum.
   * Personas Físicas: 4 uppercase + 6 digits + 3 alnum. We accept both.
   * The leading word boundary + uppercase enforcement avoids matching random
   * substrings in OCR garbage.
   */
  private static readonly RFC_PATTERN = /\b[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}\b/;

  detect(text: string): CfdiDetectionResult {
    const empty: CfdiDetectionResult = {
      detected: false,
      hits: 0,
      matchedKeywords: [],
      rfcFound: false,
    };
    if (!text || text.trim().length === 0) return empty;

    // Use lowercase haystack but record the canonical (original-case) keyword.
    const haystack = text.toLowerCase();
    const matched: string[] = [];
    for (const kw of CfdiDetector.KEYWORDS) {
      const needle = kw.toLowerCase();
      // \b boundary to avoid matching "factura" inside "manufactura".
      const re = new RegExp(`\\b${this.escapeRegex(needle)}\\b`, 'i');
      if (re.test(haystack)) matched.push(kw);
    }

    const rfcFound = CfdiDetector.RFC_PATTERN.test(text);
    const hasExplicitCfdi = matched.includes('CFDI');

    const detected =
      hasExplicitCfdi ||
      matched.length >= 2 ||
      (matched.length >= 1 && rfcFound);

    const result: CfdiDetectionResult = {
      detected,
      hits: matched.length,
      matchedKeywords: matched,
      rfcFound,
    };

    if (detected) {
      this.logger.debug(
        `CFDI detected: hits=${matched.length} keywords=[${matched.join(', ')}] rfc=${rfcFound}`,
      );
    }
    return result;
  }

  /** Escape regex metacharacters in keyword strings. */
  private escapeRegex(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
}
