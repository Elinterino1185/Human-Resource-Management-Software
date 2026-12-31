import { ensurePdfJsReady, pdfjsLib } from './pdfjsSetup';
import type { ParsedDtrRecordFromApi } from '../types/dtr';
import {
  MONTH_NAMES,
  normalizeTimeString,
  repairOutOfOrderDtrPunches,
  sanitizeDtrRemark,
} from './dtrEngine';

export interface TextSpan {
  x: number;
  y: number;
  w: number;
  h: number;
  str: string;
}

interface ParsedTimeToken {
  normalized: string; // HH:MM (24h)
  hadExplicitMeridiem: boolean;
}

const MONTH_LOOKUP = new Map<string, number>(
  MONTH_NAMES.flatMap((name, idx) => [
    [name.toLowerCase(), idx + 1],
    [name.slice(0, 3).toLowerCase(), idx + 1],
  ])
);

const HEADER_NOISE_RE =
  /\b(?:REPUBLIC\s+OF\s+THE\s+PHILIPPINES|DEPARTMENT\s+OF\s+EDUCATION|DEPED|CIVIL\s+SERVICE|FORM\s+NO\.?\s*48|DAILY\s+TIME\s+RECORD|OFFICIAL\s+HOURS|ARRIVAL|DEPARTURE|UNDERTIME|SIGNATURE|VERIFIED\s+AS|IN\s+CHARGE|CERTIFIED\s+CORRECT|PRINT\s+NAME|REGULAR\s+DAYS|SATURDAYS?|SUNDAYS?|MONTH\s+OF|FOR\s+THE\s+MONTH|TIME\s+RECORD|EMPLOYEE\s+RECORD|BIOMETRIC\s+REPORT)\b/i;

const FOOTER_LINE_RE =
  /\b(?:PRINTED|DATE\s+PRINTED|GENERATED|TIMESTAMP|PAGE\s+\d+\s+OF\s+\d+|RUN\s+DATE|EXPORTED|TOTAL\s+HOURS|TOTAL\s+DAYS|UNDERTIME\s+HOURS|VERIFIED\s+BY|CERTIFIED\s+BY)\b/i;

const MONTH_YEAR_RE =
  /(?:^|[^A-Za-z])(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[\s,._\-]*(\d{4})(?:$|[^0-9])/i;

function normalizeMeridiemSuffix(raw: string): string {
  return raw
    .replace(/\bA\.?\s*M\.?(?=$|\s)/gi, 'AM')
    .replace(/\bP\.?\s*M\.?(?=$|\s)/gi, 'PM')
    .replace(/(\d)([AP])\.?$/gi, '$1$2M')
    .replace(/\b(NN|NOON)\b/gi, 'PM')
    .replace(/\s+/g, ' ')
    .trim();
}

export function inferIdentityFromFileName(
  fileName: string,
  defaultMonth: number,
  defaultYear: number
): { employeeName: string; empNo: string; month: number; year: number } {
  const base = fileName.replace(/\.[^.]+$/, '').trim();
  const monthMatch = base.match(MONTH_YEAR_RE);
  const mNum = monthMatch
    ? MONTH_LOOKUP.get(monthMatch[1].slice(0, 3).toLowerCase())
    : undefined;
  const yNum = monthMatch ? Number(monthMatch[2]) : undefined;
  const month = mNum && mNum >= 1 && mNum <= 12 ? mNum : defaultMonth;
  const year = yNum && yNum >= 2000 && yNum <= 2100 ? yNum : defaultYear;

  let employeeName = '';
  let empNo = '';

  // Common DepEd / Biometric export format:
  // "ABELLON, RAMIL BUENA_2612017442_December 2026.pdf"
  const parts = base
    .split('_')
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    if (!empNo && /^\d{4,14}$/.test(part)) {
      empNo = part;
      continue;
    }
    if (MONTH_YEAR_RE.test(part)) continue;
    if (
      !employeeName &&
      /[A-Za-zÑñ]/.test(part) &&
      !/\b(?:dtr|form|48|biometric|record|scan|copy)\b/i.test(part)
    ) {
      const candidate = sanitizeDetectedName(part);
      if (candidate) employeeName = candidate;
    }
  }

  return { employeeName, empNo, month, year };
}

function parseTimeTokensFromRow(text: string): {
  times: ParsedTimeToken[];
  cleanedRemainder: string;
} {
  // Collapse spaced colons/dots inside digits (e.g. "07 : 30 AM" -> "07:30 AM")
  const normalizedText = text
    .replace(/(\d)\s*:\s*(\d{2})(?:\s*:\s*(\d{2}))?/g, (_m, h, mm, ss) =>
      ss ? `${h}:${mm}:${ss}` : `${h}:${mm}`
    )
    .replace(/(\d{1,2})\s+([AP]\.?\s*M\.?)\b/gi, '$1 $2');

  // Matches HH:MM[:SS] or HH.MM with optional AM/PM/A.M./P.M./A/P/NN/NOON
  const timeRe =
    /(^|[^\d:.])(\d{1,2}[:.]\d{2}(?::\d{2})?\s*(?:A\.?\s*M\.?|P\.?\s*M\.?|NN|NOON|[AP](?=\s|$|[,;|]))?)(?![\d:.])/gi;
  const times: ParsedTimeToken[] = [];
  let match: RegExpExecArray | null;
  while ((match = timeRe.exec(normalizedText)) !== null) {
    const rawToken = match[2];
    const cleanToken = normalizeMeridiemSuffix(rawToken).replace(/(\d)\.(\d{2})/, '$1:$2');
    const hadExplicitMeridiem = /(?:AM|PM|NN|NOON|[AP]$)/i.test(rawToken.replace(/[.\s]/g, ''));
    const norm = normalizeTimeString(cleanToken);
    if (norm) {
      times.push({
        normalized: norm,
        hadExplicitMeridiem,
      });
    }
  }
  const cleanedRemainder = normalizedText
    .replace(
      /\d{1,2}[:.]\d{2}(?::\d{2})?\s*(?:A\.?\s*M\.?|P\.?\s*M\.?|NN|NOON|[AP](?=\s|$|[,;|]))?/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  return { times, cleanedRemainder };
}

function assignFourPunches(times: ParsedTimeToken[]): {
  amIn: string;
  amOut: string;
  pmIn: string;
  pmOut: string;
} {
  if (times.length === 0) {
    return { amIn: '', amOut: '', pmIn: '', pmOut: '' };
  }
  const toMins = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  };

  // In biometric DTRs where afternoon punches omit AM/PM, convert bare 01:00–06:59
  // appearing after a midday/afternoon punch (or as the 3rd/4th punch) into 13:00–18:59.
  const adjusted = times.map((t) => t.normalized);
  let sawMiddayOrAfternoon = false;
  for (let i = 0; i < adjusted.length; i++) {
    const mins = toMins(adjusted[i]);
    if (mins >= 11 * 60 + 30) {
      sawMiddayOrAfternoon = true;
    } else if (
      !times[i].hadExplicitMeridiem &&
      mins >= 60 &&
      mins < 7 * 60 &&
      (sawMiddayOrAfternoon || (times.length >= 3 && i >= 2))
    ) {
      const [h, m] = adjusted[i].split(':').map(Number);
      adjusted[i] = `${String(h + 12).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      sawMiddayOrAfternoon = true;
    }
  }

  if (adjusted.length >= 4) {
    return repairOutOfOrderDtrPunches({
      amIn: adjusted[0],
      amOut: adjusted[1],
      pmIn: adjusted[2],
      pmOut: adjusted[3],
    });
  }
  if (adjusted.length === 3) {
    const m0 = toMins(adjusted[0]);
    const m2 = toMins(adjusted[2]);
    if (m0 >= 11 * 60 + 30) {
      return repairOutOfOrderDtrPunches({
        amIn: '',
        amOut: adjusted[0],
        pmIn: adjusted[1],
        pmOut: adjusted[2],
      });
    }
    if (m2 >= 13 * 60) {
      return repairOutOfOrderDtrPunches({
        amIn: adjusted[0],
        amOut: adjusted[1],
        pmIn: '',
        pmOut: adjusted[2],
      });
    }
    return repairOutOfOrderDtrPunches({
      amIn: adjusted[0],
      amOut: adjusted[1],
      pmIn: adjusted[2],
      pmOut: '',
    });
  }
  if (adjusted.length === 2) {
    const m0 = toMins(adjusted[0]);
    const m1 = toMins(adjusted[1]);
    if (m0 >= 12 * 60) {
      return repairOutOfOrderDtrPunches({
        amIn: '',
        amOut: '',
        pmIn: adjusted[0],
        pmOut: adjusted[1],
      });
    }
    if (m1 < 12 * 60 + 30) {
      return repairOutOfOrderDtrPunches({
        amIn: adjusted[0],
        amOut: adjusted[1],
        pmIn: '',
        pmOut: '',
      });
    }
    return repairOutOfOrderDtrPunches({
      amIn: adjusted[0],
      amOut: '',
      pmIn: '',
      pmOut: adjusted[1],
    });
  }
  const m0 = toMins(adjusted[0]);
  return m0 >= 12 * 60
    ? { amIn: '', amOut: '', pmIn: adjusted[0], pmOut: '' }
    : { amIn: adjusted[0], amOut: '', pmIn: '', pmOut: '' };
}

function computeMedianHeight(spans: TextSpan[]): number {
  const heights = spans
    .map((s) => s.h)
    .filter((h) => Number.isFinite(h) && h > 2 && h < 40)
    .sort((a, b) => a - b);
  if (heights.length === 0) return 8;
  return heights[Math.floor(heights.length / 2)];
}

/**
 * Group text spans into visual lines ordered top-to-bottom (viewport coordinates where y grows downward).
 * Smartly avoids inserting spaces between split characters inside timestamps/words (e.g. "0" "7" ":" "3" "0").
 */
export function groupSpansIntoLines(spans: TextSpan[]): string[] {
  if (spans.length === 0) return [];
  const medianH = computeMedianHeight(spans);
  const yTolerance = Math.min(7, Math.max(3.5, medianH * 0.62));
  const sorted = [...spans].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: { avgY: number; items: TextSpan[] }[] = [];

  for (const span of sorted) {
    const lastLine = lines[lines.length - 1];
    if (lastLine && Math.abs(lastLine.avgY - span.y) <= yTolerance) {
      lastLine.items.push(span);
      lastLine.avgY =
        lastLine.items.reduce((sum, s) => sum + s.y, 0) / lastLine.items.length;
    } else {
      lines.push({ avgY: span.y, items: [span] });
    }
  }

  return lines
    .map((line) => {
      const ordered = line.items.sort((a, b) => a.x - b.x);
      let joined = '';
      let prevEndX = -Infinity;
      let prevStr = '';
      for (const span of ordered) {
        const piece = span.str.trim();
        if (!piece) continue;
        if (joined) {
          const gap = span.x - prevEndX;
          const tightThreshold = Math.max(0.8, Math.min(span.h, medianH) * 0.22);
          const isTimeGlue =
            /[\d:.]$/.test(prevStr) && /^[\d:.]/.test(piece) && gap < Math.max(2.5, medianH * 0.45);
          if (gap > tightThreshold && !isTimeGlue) {
            joined += ' ';
          }
        }
        joined += piece;
        prevEndX = span.x + (span.w > 0 ? span.w : piece.length * span.h * 0.52);
        prevStr = piece;
      }
      return joined.trim();
    })
    .filter(Boolean);
}

function deduplicateRepeatedName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 4 && words.length % 2 === 0) {
    const half = words.length / 2;
    const norm = (w: string) =>
      w
        .toUpperCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^A-Z0-9]/g, '');
    let same = true;
    for (let i = 0; i < half; i++) {
      if (norm(words[i]) !== norm(words[i + half])) {
        same = false;
        break;
      }
    }
    if (same) {
      return words.slice(0, half).join(' ');
    }
  }
  return name;
}

function sanitizeDetectedName(raw: string): string {
  const cleaned = deduplicateRepeatedName(
    raw
      .replace(/\b(?:ID|EMP(?:LOYEE)?\s*(?:NO\.?|ID|#)|DEPT\.?|POSITION|OFFICE|STATION)\s*[:#\-].*$/i, '')
      .replace(/\((?:print\s*name|name|signature|in\s*charge|\s*\d{1,8}\s*)\)/gi, '')
      .replace(/[_]{2,}/g, ' ')
      .replace(/^[\s:,\-–—.]+|[\s:,\-–—]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
  const finalName = /\b(?:JR|SR|[A-Z])\.$/i.test(cleaned)
    ? cleaned.replace(/\.+$/, '.')
    : cleaned.replace(/\.+$/, '');
  if (finalName.length < 3 || finalName.length > 65) return '';
  if (HEADER_NOISE_RE.test(finalName)) return '';
  if (FOOTER_LINE_RE.test(finalName)) return '';
  if (/\d{3,}/.test(finalName)) return '';
  if (MONTH_YEAR_RE.test(finalName)) return '';
  return finalName;
}

function isLikelyPersonNameLine(line: string): boolean {
  const clean = line.replace(/\s+/g, ' ').trim();
  if (clean.length < 4 || clean.length > 65) return false;
  if (HEADER_NOISE_RE.test(clean) || FOOTER_LINE_RE.test(clean) || MONTH_YEAR_RE.test(clean)) {
    return false;
  }
  if (/\d/.test(clean) || /:/.test(clean)) return false;
  if (/^[A-ZÑÁÉÍÓÚÜ][A-ZÑÁÉÍÓÚÜ\s.'-]{1,35},\s*[A-ZÑÁÉÍÓÚÜ][A-ZÑÁÉÍÓÚÜ\s.'-]+$/i.test(clean)) {
    return true;
  }
  return false;
}

function normalizeRecordNameKey(name: string): string {
  return name
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]/g, '');
}

function parseLeadingDayPrefix(
  rawLine: string,
  expectedMonth: number
): { day: number; rest: string } | null {
  const line = rawLine.replace(/^[|\[\]()\s]+/, '').trim();
  if (!line) return null;

  // Format A: ISO date "2026-12-01 ..."
  const isoMatch = line.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b[|\s,.\-–—)]*(.*)$/);
  if (isoMatch) {
    const day = Number(isoMatch[3]);
    if (day >= 1 && day <= 31) return { day, rest: isoMatch[4] };
  }

  // Format B: Numeric date "12/01/2026 ..." or "01/12/2026 ..." or "12/01 ..."
  const slashMatch = line.match(/^(\d{1,2})[-/](\d{1,2})(?:[-/]\d{2,4})?\b[|\s,.\-–—)]*(.*)$/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    let day = b;
    if (a === expectedMonth && b >= 1 && b <= 31) day = b;
    else if (b === expectedMonth && a >= 1 && a <= 31) day = a;
    else if (b >= 1 && b <= 31) day = b;
    else return null;
    return { day, rest: slashMatch[3] };
  }

  // Format C: "Dec 01 ..." or "01-Dec ..." or "01 Dec 2026 ..."
  const monthDayMatch = line.match(
    /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s.\-,]+(\d{1,2})(?:,?\s*\d{4})?\b[|\s,.\-–—)]*(.*)$/i
  );
  if (monthDayMatch) {
    const day = Number(monthDayMatch[1]);
    if (day >= 1 && day <= 31) return { day, rest: monthDayMatch[2] };
  }
  const dayMonthMatch = line.match(
    /^(\d{1,2})[\s.\-,]+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:,?\s*\d{4})?\b[|\s,.\-–—)]*(.*)$/i
  );
  if (dayMonthMatch) {
    const day = Number(dayMonthMatch[1]);
    if (day >= 1 && day <= 31) return { day, rest: dayMonthMatch[2] };
  }

  // Format D: Weekday first "Mon 01 ..." or "Tue, 1 ..."
  const dowFirstMatch = line.match(
    /^(?:mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?[.,\s|\-]+(\d{1,2})\b[.)\s|\-]*(.*)$/i
  );
  if (dowFirstMatch) {
    const day = Number(dowFirstMatch[1]);
    if (day >= 1 && day <= 31) return { day, rest: dowFirstMatch[2] };
  }

  // Format E: Standard Form 48 "1 7:30 12:00 ..." or "01|07:30..." or "1-Tue 07:30..."
  const stdMatch = line.match(/^(\d{1,2})[.)]?(?:\s+|\||-(?=[A-Za-z]))(.*)$/);
  if (!stdMatch) return null;
  const day = Number(stdMatch[1]);
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  const rest = stdMatch[2];

  // Ignore header ranges like "1 to 30", "1 - 31", "48 hrs"
  if (/^\s*(?:to|-\s*\d{1,2}|of|hrs?|hours?|days?)\b/i.test(rest)) {
    return null;
  }

  return { day, rest };
}

function detectTwoUpSplitX(spans: TextSpan[], pageWidth: number): number | null {
  if (spans.length < 20 || pageWidth <= 0) return null;
  const xs = spans
    .map((s) => s.x)
    .filter((x) => x > pageWidth * 0.1 && x < pageWidth * 0.9)
    .sort((a, b) => a - b);
  if (xs.length < 10) return null;

  let bestGap = 0;
  let bestSplit = pageWidth * 0.5;
  for (let i = 1; i < xs.length; i++) {
    const prev = xs[i - 1];
    const curr = xs[i];
    const mid = (prev + curr) / 2;
    if (mid >= pageWidth * 0.38 && mid <= pageWidth * 0.62) {
      const gap = curr - prev;
      if (gap > bestGap) {
        bestGap = gap;
        bestSplit = mid;
      }
    }
  }
  return bestGap >= pageWidth * 0.03 ? bestSplit : pageWidth * 0.5;
}

export function extractRecordFromLines(
  lines: string[],
  defaultMonth: number,
  defaultYear: number,
  fileNameHint?: string
): ParsedDtrRecordFromApi | null {
  const fileInfo = fileNameHint
    ? inferIdentityFromFileName(fileNameHint, defaultMonth, defaultYear)
    : { employeeName: '', empNo: '', month: defaultMonth, year: defaultYear };

  let employeeName = '';
  let empNo = '';
  let month = fileInfo.month;
  let year = fileInfo.year;
  let monthPriority = 0;

  const entries: ParsedDtrRecordFromApi['entries'] = [];
  const seenDays = new Set<number>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const isFooter = FOOTER_LINE_RE.test(line);

    if (!isFooter) {
      const monthMatch = line.match(MONTH_YEAR_RE);
      if (monthMatch) {
        const isExplicitHeader = /\b(?:FOR\s+THE\s+MONTH\s+OF|MONTH\s+OF|PERIOD|COVERING|DTR\s+FOR)\b/i.test(
          line
        );
        const priority = isExplicitHeader ? 2 : i < 15 ? 1 : 0;
        if (priority > 0 && priority > monthPriority) {
          const mNum = MONTH_LOOKUP.get(monthMatch[1].slice(0, 3).toLowerCase());
          const yNum = Number(monthMatch[2]);
          if (mNum && yNum >= 2000 && yNum <= 2100) {
            month = mNum;
            year = yNum;
            monthPriority = priority;
          }
        }
      }
    }

    if (!empNo && !isFooter) {
      const idMatch = line.match(
        /\b(?:EMP(?:LOYEE)?\s*(?:NO\.?|NUM\.?|ID)|ID\s*(?:NO\.?|#)?|BIOMETRIC\s*ID)\s*[:\-]?\s*([0-9]{4,14})\b/i
      );
      if (idMatch) empNo = idMatch[1];
    }

    if (!employeeName && !isFooter) {
      const labelOnlyMatch = line.match(/^(?:EMPLOYEE\s*)?NAME\s*[:\-]?\s*$/i);
      if (labelOnlyMatch && i + 1 < lines.length) {
        const candidate = sanitizeDetectedName(lines[i + 1]);
        if (candidate) employeeName = candidate;
      } else {
        const labeledName = line.match(
          /\b(?:EMPLOYEE\s*NAME|NAME)\s*[:\-]\s*([A-ZÑÁÉÍÓÚÜ][A-ZÑÁÉÍÓÚÜ\s,.'-]{2,65})/i
        );
        if (labeledName) {
          const candidate = sanitizeDetectedName(labeledName[1]);
          if (candidate) employeeName = candidate;
        } else if (i < 25 && isLikelyPersonNameLine(line)) {
          const candidate = sanitizeDetectedName(line);
          if (candidate) employeeName = candidate;
        }
      }
    }

    if (isFooter) continue;

    const dayParsed = parseLeadingDayPrefix(line, month);
    if (!dayParsed || seenDays.has(dayParsed.day)) continue;
    const { day, rest } = dayParsed;

    const { times, cleanedRemainder } = parseTimeTokensFromRow(rest.trim());

    const cleanRemark = sanitizeDtrRemark(
      cleanedRemainder
        .replace(/\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?:day|sday|nesday|rsday|urday)?\.?\b/gi, '')
        .replace(/^[\s|\-–—:,]+|[\s|\-–—:,]+$/g, '')
        .trim()
    );

    const isPureWeekend =
      times.length === 0 && /^(?:sat(?:urday)?|sun(?:day)?)\.?$/i.test(cleanedRemainder);
    if (isPureWeekend || (times.length === 0 && !cleanRemark)) continue;

    if (times.length === 0 && HEADER_NOISE_RE.test(cleanRemark)) continue;

    const punches = assignFourPunches(times);
    seenDays.add(day);
    entries.push({
      day,
      ...punches,
      rawRemark: cleanRemark,
    });
  }

  if (entries.length === 0) return null;
  entries.sort((a, b) => a.day - b.day);

  return {
    employeeName: employeeName || fileInfo.employeeName,
    empNo: empNo || fileInfo.empNo,
    month,
    year,
    note: 'Parsed locally offline',
    entries,
  };
}

function mergeRecordEntries(
  target: ParsedDtrRecordFromApi,
  incoming: ParsedDtrRecordFromApi
): boolean {
  const existingByDay = new Map(target.entries.map((e) => [e.day, e]));
  let overlapCount = 0;
  let addedCount = 0;

  for (const entry of incoming.entries) {
    if (existingByDay.has(entry.day)) {
      overlapCount += 1;
    } else {
      existingByDay.set(entry.day, entry);
      addedCount += 1;
    }
  }

  if (addedCount === 0 || overlapCount >= incoming.entries.length * 0.7) {
    return false;
  }

  target.entries = Array.from(existingByDay.values()).sort((a, b) => a.day - b.day);
  if (!target.empNo && incoming.empNo) target.empNo = incoming.empNo;
  if (!target.employeeName && incoming.employeeName) target.employeeName = incoming.employeeName;
  return true;
}

/**
 * Repairs common Tesseract OCR noise inside DepEd Form 48 table lines:
 * - Grid bars (`|`, `¦`, `[`, `]`)
 * - Misread digits inside timestamps (`O`→`0`, `I`/`l`→`1`, `;`/`,`/`·`→`:`)
 * - Merged timestamps (`07:2912:01` → `07:29 12:01`)
 * - Misread leading day numbers (`I`/`l`→`1`, `ll`→`11`, `Z`→`2`, `S`→`5`, `B`→`8`)
 */
export function cleanOcrTextLines(rawText: string): string[] {
  return rawText
    .split(/\r?\n/)
    .map((raw) => {
      let line = raw
        .replace(/[¦\[\]{}]/g, ' ')
        // Replace stray vertical grid bars, keeping a leading bar away from digits
        .replace(/\|+/g, ' ')
        // Split merged double timestamps like "07:2912:01" or "07291201"
        .replace(/(\d{1,2}[:.]\d{2})(\d{2}[:.]\d{2})/g, '$1 $2')
        .replace(
          /(^|\s)(0[5-9]|1[0-8])([0-5]\d)(0[5-9]|1[0-8])([0-5]\d)(?=\s|$|[APap])/g,
          (_m, lead, h1, m1, h2, m2) => `${lead}${h1}:${m1} ${h2}:${m2}`
        )
        // Fix common OCR punctuation & letter substitutions inside HH:MM tokens
        .replace(
          /(^|\s)([0-2OoIlZzSsBb]?[0-9OoIlZzSsBb])\s*[;:,.·•]\s*([0-5OoIl][0-9OoIl])(?=\s|$|[APap])/g,
          (_m, lead, h, mm) => {
            const cleanH = String(h)
              .replace(/[Oo]/g, '0')
              .replace(/[Il]/g, '1')
              .replace(/[Zz]/g, '2')
              .replace(/[Ss]/g, '5')
              .replace(/[Bb]/g, '8');
            const cleanM = String(mm).replace(/[Oo]/g, '0').replace(/[Il]/g, '1');
            return `${lead}${cleanH}:${cleanM}`;
          }
        )
        // Fix bare 4-digit biometric timestamps (e.g. "0729", "1201", "1702"), ignoring years 19xx/20xx
        .replace(
          /(^|\s)(0[5-9]|1[0-8])([0-5]\d)(?=\s|$|[APap])/g,
          (_m, lead, hh, mm) => `${lead}${hh}:${mm}`
        )
        .replace(/\s+/g, ' ')
        .trim();

      // Fix OCR-garbled leading day numbers when clearly followed by a time token
      if (/\d{1,2}:\d{2}/.test(line)) {
        line = line.replace(/^([Il]{1,2}|[Oo][1-9]|[Il]\d|[ZzSsBb])\s+(?=\d{1,2}:\d{2})/, (tok) => {
          const fixed = tok
            .trim()
            .replace(/[Il]/g, '1')
            .replace(/[Oo]/g, '0')
            .replace(/[Zz]/g, '2')
            .replace(/[Ss]/g, '5')
            .replace(/[Bb]/g, '8');
          const n = Number(fixed);
          return n >= 1 && n <= 31 ? `${n} ` : tok;
        });
      }

      return line;
    })
    .filter(Boolean);
}

export async function parseDtrPdfLocallyOffline(
  file: File,
  defaultMonth: number,
  defaultYear: number
): Promise<{
  hasSelectableText: boolean;
  pageCount: number;
  sampleText: string;
  records: ParsedDtrRecordFromApi[];
}> {
  await ensurePdfJsReady();
  const data = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(data) });
  const pdf = await loadingTask.promise;

  let totalTextItems = 0;
  let sampleText = '';
  const records: ParsedDtrRecordFromApi[] = [];
  const recordIndexByKey = new Map<string, number>();

  const fileInfo = inferIdentityFromFileName(file.name, defaultMonth, defaultYear);
  const effectiveDefaultMonth = fileInfo.month;
  const effectiveDefaultYear = fileInfo.year;

  try {
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const viewport = page.getViewport({ scale: 1 });
      let textContent;
      try {
        textContent = await page.getTextContent();
      } finally {
        try {
          page.cleanup();
        } catch {
          // Ignore cleanup errors
        }
      }

      const allSpans: TextSpan[] = [];
      for (const item of textContent.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        totalTextItems += 1;
        const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
        const fontHeight = Math.max(
          4,
          Math.hypot(tx[2] || 0, tx[3] || 0) || Math.abs(item.height || 0) || 8
        );
        const rawWidth = Number((item as { width?: number }).width || 0);
        allSpans.push({
          x: tx[4],
          y: tx[5],
          w: rawWidth > 0 ? rawWidth * Math.max(0.5, viewport.scale) : 0,
          h: fontHeight,
          str: item.str,
        });
      }

      const splitX = detectTwoUpSplitX(allSpans, viewport.width);
      let spansToParse = allSpans;
      if (splitX !== null) {
        const leftSpans = allSpans.filter((s) => s.x < splitX);
        const rightSpans = allSpans.filter((s) => s.x >= splitX);
        const leftLines = groupSpansIntoLines(leftSpans);
        const rightLines = groupSpansIntoLines(rightSpans);

        const dayWithTimeRe =
          /^[\s|]*([1-9]|[12]\d|3[01])[.)]?(?:\s+|\|).*\d{1,2}[:.]\d{2}/;
        const leftDayRows = leftLines.filter((l) => dayWithTimeRe.test(l)).length;
        const rightDayRows = rightLines.filter((l) => dayWithTimeRe.test(l)).length;
        if (leftDayRows >= 3 && rightDayRows >= 3) {
          spansToParse = leftSpans;
        }
      }

      const lines = groupSpansIntoLines(spansToParse);
      if (!sampleText && lines.length > 0) {
        sampleText = lines.slice(0, 3).join(' / ').slice(0, 140);
      }

      let rec = extractRecordFromLines(
        lines,
        effectiveDefaultMonth,
        effectiveDefaultYear,
        file.name
      );

      // Fallback: if two-up crop failed to extract rows, retry the full page
      if (!rec && spansToParse !== allSpans) {
        const fullLines = groupSpansIntoLines(allSpans);
        rec = extractRecordFromLines(
          fullLines,
          effectiveDefaultMonth,
          effectiveDefaultYear,
          file.name
        );
      }

      if (!rec) continue;

      const normName = normalizeRecordNameKey(rec.employeeName);
      if (normName) {
        const key = `${normName}_${rec.month}_${rec.year}`;
        const existingIdx = recordIndexByKey.get(key);
        if (existingIdx !== undefined) {
          mergeRecordEntries(records[existingIdx], rec);
        } else {
          recordIndexByKey.set(key, records.length);
          records.push(rec);
        }
      } else if (records.length > 0) {
        const prev = records[records.length - 1];
        const prevMaxDay =
          prev.entries.length > 0 ? Math.max(...prev.entries.map((e) => e.day)) : 0;
        const currMinDay =
          rec.entries.length > 0 ? Math.min(...rec.entries.map((e) => e.day)) : 0;
        const looksLikeContinuation =
          prevMaxDay <= 18 && currMinDay >= 15 && currMinDay > prevMaxDay;
        if (looksLikeContinuation && mergeRecordEntries(prev, rec)) {
          continue;
        }
        records.push(rec);
      } else {
        records.push(rec);
      }
    }

    return {
      hasSelectableText: totalTextItems >= 12,
      pageCount: pdf.numPages,
      sampleText,
      records,
    };
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}
