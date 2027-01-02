import { MAX_201_FILE_BYTES, MAX_201_FILE_MB, validate201FileDataUrl } from './hrRules';
import { extractTextFromPdfBuffer } from './issuanceReader';
import {
  matchIpcrfEmployee,
  parseIpcrfMetadataFromText,
  type IpcrfParsedMetadata,
  type IpcrfRosterCandidate,
} from './ipcrfMeta';

export interface ReadIpcrfResult<T extends IpcrfRosterCandidate> extends IpcrfParsedMetadata {
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  fileDataUrl: string;
  matchedEmployee: T | null;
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

function isPdfMimeOrName(mimeType: string, fileName: string): boolean {
  return (
    mimeType.toLowerCase() === 'application/pdf' ||
    fileName.toLowerCase().endsWith('.pdf')
  );
}

export async function readIpcrfBuffer<T extends IpcrfRosterCandidate>(
  buffer: ArrayBuffer,
  fileName: string,
  roster: T[],
  fallbackTitle = 'IPCRF / Performance Rating'
): Promise<{
  meta: IpcrfParsedMetadata;
  matchedEmployee: T | null;
  readMethod: 'pdf-text' | 'filename';
  pageCount: number;
}> {
  let extractedText = '';
  let readMethod: 'pdf-text' | 'filename' = 'filename';
  let pageCount = 1;

  try {
    const parsed = await extractTextFromPdfBuffer(buffer);
    extractedText = parsed.text;
    pageCount = parsed.pageCount;
    if (extractedText.length >= 10) {
      readMethod = 'pdf-text';
    }
  } catch {
    // fallback to filename metadata if PDF text layer cannot be decoded
  }

  const meta = parseIpcrfMetadataFromText(extractedText, fileName, fallbackTitle);
  const matchedEmployee = matchIpcrfEmployee(meta.employeeName, fileName, roster);
  return { meta, matchedEmployee, readMethod, pageCount };
}

export async function readIpcrfFile<T extends IpcrfRosterCandidate>(
  file: File,
  roster: T[],
  options?: {
    fallbackTitle?: string;
    skipDataUrl?: boolean;
  }
): Promise<ReadIpcrfResult<T>> {
  if (file.size > MAX_201_FILE_BYTES) {
    throw new Error(`"${file.name}" exceeds the ${MAX_201_FILE_MB} MB upload limit.`);
  }

  let fileDataUrl = '';
  let mimeType = file.type || '';
  let fileSizeBytes = file.size;

  if (!options?.skipDataUrl) {
    fileDataUrl = await readFileAsDataUrl(file);
    const check = validate201FileDataUrl(fileDataUrl);
    if (!check.ok) {
      throw new Error(check.error || `"${file.name}" is not a supported PDF or image.`);
    }
    mimeType = check.mimeType;
    fileSizeBytes = check.approxBytes;
  } else if (!mimeType && file.name.toLowerCase().endsWith('.pdf')) {
    mimeType = 'application/pdf';
  }

  let extractedText = '';
  let readMethod: 'pdf-text' | 'filename' = 'filename';
  let pageCount = 1;

  if (isPdfMimeOrName(mimeType, file.name)) {
    try {
      const buffer = await file.arrayBuffer();
      const parsed = await extractTextFromPdfBuffer(buffer);
      extractedText = parsed.text;
      pageCount = parsed.pageCount;
      if (extractedText.length >= 10) {
        readMethod = 'pdf-text';
      }
    } catch {
      // fall back to filename metadata
    }
  }

  const meta = parseIpcrfMetadataFromText(
    extractedText,
    file.name,
    options?.fallbackTitle || 'IPCRF / Performance Rating'
  );
  const matchedEmployee = matchIpcrfEmployee(meta.employeeName, file.name, roster);

  return {
    ...meta,
    fileName: file.name,
    mimeType: mimeType || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/png'),
    fileSizeBytes,
    fileDataUrl,
    matchedEmployee,
    readMethod,
    pageCount,
  };
}
