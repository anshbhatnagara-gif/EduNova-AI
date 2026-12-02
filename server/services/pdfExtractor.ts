import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PdfPageContent } from '../types/pdf';

const workerAbsolutePath = path.resolve(
  process.cwd(),
  'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
);
GlobalWorkerOptions.workerSrc = pathToFileURL(workerAbsolutePath).href;

export interface ExtractedPdfResult {
  pageCount: number;
  pages: PdfPageContent[];
  totalCharacters: number;
}

export function hasValidPdfSignature(buffer: Buffer): boolean {
  if (buffer.length < 5) return false;
  return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
}

export async function extractPdfPages(
  buffer: Buffer,
): Promise<ExtractedPdfResult> {
  if (!hasValidPdfSignature(buffer)) {
    throw new Error('Invalid PDF file signature. Please upload a valid PDF.');
  }

  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  });

  const pdf = await loadingTask.promise;

  try {
    const pages: PdfPageContent[] = [];
    let totalCharacters = 0;

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();

      let pageText = '';
      for (const item of textContent.items) {
        if ('str' in item && typeof item.str === 'string') {
          pageText += item.str;
          pageText += item.hasEOL ? '\n' : ' ';
        }
      }

      const cleaned = pageText
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

      totalCharacters += cleaned.length;
      pages.push({
        pageNumber: pageNum,
        text: cleaned,
      });
    }

    return {
      pageCount: pdf.numPages,
      pages,
      totalCharacters,
    };
  } finally {
    await pdf.cleanup().catch(() => undefined);
    await loadingTask.destroy().catch(() => undefined);
  }
}
