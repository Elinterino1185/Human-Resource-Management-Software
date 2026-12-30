import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { HrSchoolMemoKind } from '../types/hr';
import { validateMemoFileDataUrl } from './hrRules';
import {
  inferIssuanceMetadataFromText,
  type InferredIssuanceMetadata,
} from './issuanceMeta';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
  import.meta.url
).href;

export interface ReadIssuanceResult extends InferredIssuanceMetadata {
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  fileDataUrl: string;
  readMethod: 'pdf-text' | 'filename';
  pageCount: number;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Unable to read "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

async function extractTextFromPdfBuffer(buffer: ArrayBuffer): Promise<{
  text: string;
  pageCount: number;
}> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  try {
    const maxPages = Math.min(pdf.numPages, 12);
    const pages: string[] = [];
    for (let p = 1; p <= maxPages; p++) {
      const page = await pdf.getPage(p);
      const textContent = await page.getTextContent();
      const lines: { y: number; items: { x: number; str: string }[] }[] = [];
      for (const raw of textContent.items) {
        if (!('str' in raw)) continue;
        const txt = raw.str.trim();
        if (!txt) continue;
        const tr = raw.transform as number[];
        const x = tr[4] || 0;
        const y = Math.round((tr[5] || 0) / 4) * 4;
        let bucket = lines.find((l) => Math.abs(l.y - y) <= 4);
        if (!bucket) {
          bucket = { y, items: [] };
          lines.push(bucket);
        }
        bucket.items.push({ x, str: txt });
      }
      lines.sort((a, b) => b.y - a.y);
      const pageLines = lines
        .map((line) =>
          line.items
            .sort((a, b) => a.x - b.x)
            .map((it) => it.str)
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim()
        )
        .filter(Boolean);
      if (pageLines.length > 0) {
        pages.push(pageLines.join('\n'));
      }
    }
    return {
      text: pages.join('\n\n').trim(),
      pageCount: pdf.numPages,
    };
  } finally {
    await loadingTask.destroy();
  }
}

export async function readIssuanceFile(
  file: File,
  kind: HrSchoolMemoKind,
  options?: { onStatus?: (status: string) => void }
): Promise<ReadIssuanceResult> {
  if (file.size > 10 * 1024 * 1024) {
    throw new Error(`"${file.name}" exceeds the 10 MB upload limit.`);
  }
  const fileDataUrl = await readFileAsDataUrl(file);
  const check = validateMemoFileDataUrl(fileDataUrl);
  if (!check.ok) {
    throw new Error(check.error || `"${file.name}" is not a supported PDF or image.`);
  }

  let extractedText = '';
  let readMethod: ReadIssuanceResult['readMethod'] = 'filename';
  let pageCount = 1;

  if (check.mimeType === 'application/pdf') {
    options?.onStatus?.('Reading PDF text...');
    const buffer = await file.arrayBuffer();
    try {
      const parsed = await extractTextFromPdfBuffer(buffer.slice(0));
      extractedText = parsed.text;
      pageCount = parsed.pageCount;
      if (extractedText.length >= 20) {
        readMethod = 'pdf-text';
      }
    } catch {
      // fall back to filename metadata
    }
  }

  const meta = inferIssuanceMetadataFromText(file.name, extractedText, kind);
  return {
    ...meta,
    fileName: file.name,
    mimeType: check.mimeType,
    fileSizeBytes: check.approxBytes,
    fileDataUrl,
    readMethod,
    pageCount,
  };
}
