import type { HrSchoolMemoKind } from '../types/hr';

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

const FULL_MONTH_NAMES: Record<string, string> = {
  '01': 'January',
  '02': 'February',
  '03': 'March',
  '04': 'April',
  '05': 'May',
  '06': 'June',
  '07': 'July',
  '08': 'August',
  '09': 'September',
  '10': 'October',
  '11': 'November',
  '12': 'December',
};

export interface InferredIssuanceMetadata {
  title: string;
  memoNumber: string;
  series: string;
  calendarMonth: string;
  issuedDate: string;
  description: string;
  extractedText: string;
}

export function humanizeFileName(fileName: string): string {
  const withoutExt = fileName.replace(/\.[a-z0-9]{1,6}$/i, '');
  const cleaned = withoutExt
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Untitled Document';
  return cleaned.length > 160 ? cleaned.slice(0, 160).trim() : cleaned;
}

function pad2(val: string | number): string {
  return String(val).padStart(2, '0');
}

function extractIsoDate(source: string): string | null {
  // YYYY-MM-DD
  const iso = source.match(/\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  // Month DD, YYYY (e.g. December 15, 2026)
  const mdy = source.match(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2}),?\s+(20\d{2})\b/i
  );
  if (mdy) {
    const mm = MONTH_MAP[mdy[1].toLowerCase()];
    const day = Number(mdy[2]);
    if (mm && day >= 1 && day <= 31) {
      return `${mdy[3]}-${mm}-${pad2(day)}`;
    }
  }

  // DD Month YYYY (e.g. 15 December 2026)
  const dmy = source.match(
    /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?,?\s+(20\d{2})\b/i
  );
  if (dmy) {
    const mm = MONTH_MAP[dmy[2].toLowerCase()];
    const day = Number(dmy[1]);
    if (mm && day >= 1 && day <= 31) {
      return `${dmy[3]}-${mm}-${pad2(day)}`;
    }
  }

  return null;
}

function extractCalendarMonth(source: string): string {
  const monthYear = source.match(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(20\d{2})\b/i
  );
  if (monthYear) {
    const mm = MONTH_MAP[monthYear[1].toLowerCase()];
    if (mm) return `${FULL_MONTH_NAMES[mm]} ${monthYear[2]}`;
  }

  const syMatch = source.match(/\b(?:SY|S\.Y\.|School\s+Year)\s*(20\d{2}\s*[-–]\s*20\d{2})\b/i);
  if (syMatch) {
    return `SY ${syMatch[1].replace(/\s+/g, '')}`;
  }

  return '';
}

function extractMemoNumber(source: string): string {
  // e.g. School Memorandum No. 042, s. 2026 | DM No. 123 | RM 045 | Memo No. 12 | SM-042
  const patterns = [
    /\b((?:SM|DM|RM|OM|DO|ADVISORY|MEMO)\s*[-#]?\s*(?:No\.?\s*)?\d{1,4}(?:\s*,?\s*s\.?\s*20\d{2})?)\b/i,
    /\b(?:School|Division|Regional|Office|Department)\s+(?:Memorandum|Advisory|Order)\s*(?:No\.?|#)?\s*(\d{1,4}(?:\s*,?\s*s\.?\s*20\d{2})?)\b/i,
    /\bMemorandum\s+No\.?\s*(\d{1,4}(?:\s*,?\s*s\.?\s*20\d{2})?)\b/i,
    /\bNo\.?\s*(\d{1,4})\s*,?\s*s\.?\s*(20\d{2})\b/i,
  ];
  for (const rx of patterns) {
    const m = source.match(rx);
    if (m && m[1]) {
      if (rx === patterns[3] && m[2]) {
        return `No. ${m[1]}, s. ${m[2]}`;
      }
      if (rx === patterns[1] || rx === patterns[2]) {
        return `No. ${m[1].trim()}`;
      }
      return m[1].replace(/\s+/g, ' ').trim();
    }
  }
  return '';
}

function extractSeries(source: string, fallbackYear: string): string {
  const sMatch = source.match(/\bs\.?\s*(20\d{2})\b/i);
  if (sMatch) return sMatch[1];
  const yr = source.match(/\b(20\d{2})\b/);
  if (yr) return yr[1];
  return fallbackYear;
}

const BOILERPLATE_LINE_RE =
  /^(republic of the philippines|department of education|region\s+[ivx\d]+|schools division|office of the|deped|telephone|email:|website:|address:|matatag|bagoong pilipinas|bagong pilipinas|page\s+\d+)/i;

function pickBestTitle(text: string, fileName: string, kind: HrSchoolMemoKind): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 6 && l.length <= 180);

  // Look for SUBJECT: line on memos
  if (kind === 'memo') {
    for (let i = 0; i < Math.min(lines.length, 40); i++) {
      const m = lines[i].match(/^SUBJECT\s*:\s*(.+)$/i);
      if (m && m[1].trim().length >= 5) {
        const nextLine =
          lines[i + 1] &&
          !/^(to|for|from|date|cc|reference|please|in accordance|all |this )/i.test(lines[i + 1]) &&
          lines[i + 1].length <= 90
            ? ` ${lines[i + 1]}`
            : '';
        return `${m[1].trim()}${nextLine}`.slice(0, 180).trim();
      }
    }
  }

  // Look for explicit Calendar / Activity title
  if (kind === 'calendar') {
    const calLine = lines.find((l) =>
      /(calendar|schedule of activities|monthly activities|school year)/i.test(l) &&
      !BOILERPLATE_LINE_RE.test(l)
    );
    if (calLine) return calLine.slice(0, 180);
  }

  // Otherwise pick the first substantive non-boilerplate line
  const substantive = lines.find(
    (l) => !BOILERPLATE_LINE_RE.test(l) && !/^\d+[\s./-]*$/.test(l) && l.length >= 10
  );
  if (substantive) return substantive.slice(0, 180);

  return humanizeFileName(fileName);
}

function buildSummary(text: string, title: string): string {
  const clean = text.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  // Remove DepEd header noise before building snippet
  let body = clean;
  const subjIdx = clean.search(/\bSUBJECT\s*:/i);
  if (subjIdx >= 0 && subjIdx < 600) {
    body = clean.slice(subjIdx);
  } else {
    const titleIdx = title.length > 8 ? clean.indexOf(title.slice(0, 20)) : -1;
    if (titleIdx >= 0 && titleIdx < 500) {
      body = clean.slice(titleIdx);
    }
  }

  const trimmed = body.slice(0, 280).trim();
  if (body.length <= 280) return trimmed;
  const lastSpace = trimmed.lastIndexOf(' ');
  return `${(lastSpace > 120 ? trimmed.slice(0, lastSpace) : trimmed).trim()}...`;
}

export function inferIssuanceMetadataFromText(
  fileName: string,
  extractedText: string,
  kind: HrSchoolMemoKind,
  todayIso = new Date().toISOString().slice(0, 10)
): InferredIssuanceMetadata {
  const cleanText = extractedText.replace(/\u0000/g, '').trim().slice(0, 25000);
  const combinedHead = `${humanizeFileName(fileName)}\n${cleanText.slice(0, 2500)}`;
  const fallbackYear = todayIso.slice(0, 4);

  const issuedDate = extractIsoDate(cleanText.slice(0, 2000)) || extractIsoDate(fileName) || todayIso;
  const memoNumber =
    extractMemoNumber(cleanText.slice(0, 2500)) ||
    extractMemoNumber(humanizeFileName(fileName));
  const series = extractSeries(combinedHead, issuedDate.slice(0, 4) || fallbackYear);
  const calendarMonth =
    kind === 'calendar'
      ? extractCalendarMonth(combinedHead) || `${FULL_MONTH_NAMES[issuedDate.slice(5, 7)] || ''} ${issuedDate.slice(0, 4)}`.trim()
      : extractCalendarMonth(fileName);

  const title = cleanText
    ? pickBestTitle(cleanText, fileName, kind)
    : humanizeFileName(fileName);

  const description = cleanText ? buildSummary(cleanText, title) : '';

  return {
    title: title || humanizeFileName(fileName),
    memoNumber,
    series,
    calendarMonth,
    issuedDate,
    description,
    extractedText: cleanText,
  };
}
