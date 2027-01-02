export interface IpcrfParsedMetadata {
  employeeName: string;
  raterName: string;
  positionTitle: string;
  reviewPeriod: string;
  schoolYear: string;
  dateReviewed: string;
  documentTitle: string;
  documentNumber: string;
  periodKey: string;
  extractedText: string;
}

export interface IpcrfRosterCandidate {
  employeeKey: string;
  fullName: string;
  empNo?: string;
  department?: string;
  positionTitle?: string;
  sheetTabName?: string;
}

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

const SUFFIX_SET = new Set(['JR', 'SR', 'II', 'III', 'IV', 'V', 'VI']);

function pad2(val: string | number): string {
  return String(val).padStart(2, '0');
}

export function normalizeIpcrfTokens(raw: string): string[] {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\.[A-Z0-9]{2,5}$/i, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function parseFlexibleIsoDate(source: string): string {
  const clean = source.replace(/\s+/g, ' ').trim();
  if (!clean || /^[-–—_/.\s]+$/.test(clean)) return '';

  // YYYY-MM-DD or YYYY/MM/DD
  const iso = clean.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/);
  if (iso) {
    return `${iso[1]}-${pad2(iso[2])}-${pad2(iso[3])}`;
  }

  // Month DD, YYYY
  const mdy = clean.match(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2}),?\s+(20\d{2})\b/i
  );
  if (mdy) {
    const mm = MONTH_MAP[mdy[1].toLowerCase()];
    const day = Number(mdy[2]);
    if (mm && day >= 1 && day <= 31) {
      return `${mdy[3]}-${mm}-${pad2(day)}`;
    }
  }

  // DD Month YYYY
  const dmy = clean.match(
    /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?,?\s+(20\d{2})\b/i
  );
  if (dmy) {
    const mm = MONTH_MAP[dmy[2].toLowerCase()];
    const day = Number(dmy[1]);
    if (mm && day >= 1 && day <= 31) {
      return `${dmy[3]}-${mm}-${pad2(day)}`;
    }
  }

  // MM/DD/YYYY or MM-DD-YYYY
  const slashMdy = clean.match(/\b(0?[1-9]|1[0-2])[/-](0?[1-9]|[12]\d|3[01])[/-](20\d{2})\b/);
  if (slashMdy) {
    return `${slashMdy[3]}-${pad2(slashMdy[1])}-${pad2(slashMdy[2])}`;
  }

  return '';
}

function cleanFieldTail(raw: string): string {
  return raw
    .replace(
      /\s*(?:Name\s+of\s+(?:Employee|Rater)|Position|Bureau\/Center\/Service\/Division|Rating\s+Period|Review\s+Period|Date\s+of\s+Review|TO\s+BE\s+FILLED|PART\s+[I1V]|KRA|MFO|Objectives)\b.*$/i,
      ''
    )
    .replace(/^[:\s\-–—]+/, '')
    .replace(/[:\s\-–—]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractLabeledInlineValue(lines: string[], labelRegex: RegExp): string {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = line.match(labelRegex);
    if (!match) continue;
    const afterLabel = cleanFieldTail(match[1] || '');
    if (afterLabel && !/^[:\-–—_]+$/.test(afterLabel)) {
      return afterLabel;
    }
    // Check next line only if it isn't itself a known form label
    const next = (lines[i + 1] || '').trim();
    if (
      next &&
      !/^(?:Name\s+of|Position|Bureau|Rating\s+Period|Review\s+Period|Date\s+of\s+Review|TO\s+BE\s+FILLED|PART\s+[I1V])/i.test(
        next
      )
    ) {
      const cleanedNext = cleanFieldTail(next);
      if (cleanedNext) return cleanedNext;
    }
    return '';
  }
  return '';
}

function normalizeSchoolYearFromText(source: string): string {
  const clean = String(source || '');
  const syMatch = clean.match(
    /\b(?:SY|S\.Y\.|School\s+Year)\s*[:.]?\s*(20\d{2})\s*[-–/]\s*(20\d{2})\b/i
  );
  if (syMatch) {
    return `SY ${syMatch[1]}-${syMatch[2]}`;
  }

  // Month Year – Month Year (e.g., August 2022 – July 2023)
  const monthRange = clean.match(
    /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s*(20\d{2})\s*[-–/to]+\s*(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s*(20\d{2})\b/i
  );
  if (monthRange) {
    return `SY ${monthRange[1]}-${monthRange[2]}`;
  }

  const pairMatch = clean.match(/\b(20\d{2})\s*[-–/]\s*(20\d{2})\b/);
  if (pairMatch) {
    return `SY ${pairMatch[1]}-${pairMatch[2]}`;
  }

  return '';
}

export function extractIpcrfPeriodKey(doc: {
  documentTitle?: string;
  documentNumber?: string;
  dateIssued?: string;
}): string {
  const combined = `${doc.documentNumber || ''} ${doc.documentTitle || ''}`.trim();
  const sy = normalizeSchoolYearFromText(combined);
  if (sy) return sy;

  const yearMatch = combined.match(/\b(20\d{2})\b/);
  if (yearMatch) return yearMatch[1];

  if (doc.dateIssued && /^\d{4}/.test(doc.dateIssued)) {
    return doc.dateIssued.slice(0, 4);
  }
  return '';
}

export function inferIpcrfFallbackTitleFromFileName(
  fileName: string,
  fallbackTitle = 'IPCRF / Performance Rating'
): string {
  const base = fileName.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ');
  const sy = normalizeSchoolYearFromText(base);
  if (sy) return `IPCRF ${sy}`;
  const yearMatch = base.match(/\b(20\d{2})\b/);
  if (yearMatch) return `IPCRF ${yearMatch[1]}`;
  return fallbackTitle.trim() || 'IPCRF / Performance Rating';
}

export function parseIpcrfMetadataFromText(
  extractedText: string,
  fileName = '',
  fallbackTitle = 'IPCRF / Performance Rating'
): IpcrfParsedMetadata {
  const cleanText = String(extractedText || '').replace(/\u0000/g, '').trim();
  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const employeeName = extractLabeledInlineValue(
    lines,
    /\bName\s+of\s+Employee\s*:\s*(.*)$/i
  );
  const raterName = extractLabeledInlineValue(lines, /\bName\s+of\s+Rater\s*:\s*(.*)$/i);
  const positionTitle = extractLabeledInlineValue(lines, /\bPosition\s*:\s*(.*)$/i);

  let reviewPeriod = extractLabeledInlineValue(
    lines,
    /\b(?:Review|Rating)\s+Period\s*:\s*(.*)$/i
  );
  if (reviewPeriod) {
    reviewPeriod = reviewPeriod
      .replace(/\s*[-–—]+\s*/g, ' – ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Strictly extract Date of Review ONLY from the segment following "Date of Review:"
  let dateReviewed = '';
  for (const line of lines) {
    const m = line.match(/\bDate\s+of\s+Review\s*:\s*(.*)$/i);
    if (!m) continue;
    const rawDateTail = cleanFieldTail(m[1] || '');
    dateReviewed = parseFlexibleIsoDate(rawDateTail);
    break;
  }

  const schoolYear =
    normalizeSchoolYearFromText(reviewPeriod) ||
    normalizeSchoolYearFromText(cleanText.slice(0, 3000)) ||
    normalizeSchoolYearFromText(fileName.replace(/[_]+/g, ' '));

  let documentTitle = '';
  if (reviewPeriod) {
    documentTitle = `IPCRF ${reviewPeriod}`;
  } else if (schoolYear) {
    documentTitle = `IPCRF ${schoolYear}`;
  } else {
    const fallbackYear =
      cleanText.slice(0, 2000).match(/\b(20\d{2})\b/)?.[1] ||
      fileName.match(/\b(20\d{2})\b/)?.[1] ||
      '';
    documentTitle = fallbackYear
      ? `IPCRF ${fallbackYear}`
      : inferIpcrfFallbackTitleFromFileName(fileName, fallbackTitle);
  }

  const documentNumber = schoolYear;
  const periodKey = extractIpcrfPeriodKey({
    documentTitle,
    documentNumber,
    dateIssued: dateReviewed,
  });

  return {
    employeeName,
    raterName,
    positionTitle,
    reviewPeriod,
    schoolYear,
    dateReviewed,
    documentTitle,
    documentNumber,
    periodKey,
    extractedText: cleanText,
  };
}

function scoreRosterMatch(
  candidateTokens: string[],
  candidateRaw: string,
  roster: IpcrfRosterCandidate[]
): { match: IpcrfRosterCandidate | null; score: number } {
  if (!roster.length || candidateTokens.length === 0) {
    return { match: null, score: 0 };
  }

  const tokenSet = new Set(candidateTokens);
  const significantCandidate = candidateTokens.filter(
    (t) => t.length >= 2 && !SUFFIX_SET.has(t)
  );
  const candidateSuffixes = new Set(candidateTokens.filter((t) => SUFFIX_SET.has(t)));
  const joinedCandidate = ` ${candidateTokens.join(' ')} `;

  const byEmpNo = roster.filter(
    (emp) =>
      emp.empNo &&
      emp.empNo.trim().length >= 4 &&
      tokenSet.has(emp.empNo.trim().toUpperCase())
  );
  if (byEmpNo.length === 1) {
    return { match: byEmpNo[0], score: 100 };
  }

  let best: IpcrfRosterCandidate | null = null;
  let bestScore = 0;
  let tied = false;

  for (const emp of roster) {
    const cleanName = emp.fullName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase();
    const parts = cleanName.split(',');
    const surnameTokens = normalizeIpcrfTokens(parts[0] || '');
    const firstAllTokens = normalizeIpcrfTokens(parts[1] || '');
    const firstGivenTokens = firstAllTokens.filter(
      (t) => t.length >= 2 && !SUFFIX_SET.has(t)
    );
    const empSuffixes = new Set(firstAllTokens.filter((t) => SUFFIX_SET.has(t)));
    const tabTokens = normalizeIpcrfTokens(emp.sheetTabName || '').filter((t) => t.length >= 3);

    let score = 0;
    const fullSurname = surnameTokens.join(' ');
    if (fullSurname.length >= 3 && joinedCandidate.includes(` ${fullSurname} `)) {
      score += 8;
    } else if (surnameTokens.some((t) => t.length >= 3 && tokenSet.has(t))) {
      score += 4;
    }

    const firstHits = firstGivenTokens.filter((t) => tokenSet.has(t)).length;
    if (firstHits > 0 && score > 0) {
      score += 5 + firstHits * 2;
      if (firstHits === firstGivenTokens.length) {
        score += 3;
      }
    } else if (firstHits >= 2) {
      score += 4;
    }

    // Bonus for matching suffix (e.g. III, JR)
    if (empSuffixes.size > 0 && candidateSuffixes.size > 0) {
      let suffixMatch = false;
      for (const s of empSuffixes) {
        if (candidateSuffixes.has(s)) suffixMatch = true;
      }
      if (suffixMatch) score += 2;
    }

    // Bonus if the extracted candidate has middle initial or middle name matching emp
    if (significantCandidate.length >= 2 && score >= 10) {
      const empSig = new Set([...surnameTokens, ...firstGivenTokens]);
      const allMatched = significantCandidate.every(
        (t) => empSig.has(t) || firstAllTokens.some((ft) => ft === t)
      );
      if (allMatched) score += 2;
    }

    if (tabTokens.length > 0 && tabTokens.every((t) => tokenSet.has(t))) {
      score += 2;
    }

    // Exact normalized reversal comparison e.g. "LINO INTERINO III" vs "INTERINO LINO III"
    const rawUpper = candidateRaw.toUpperCase();
    if (rawUpper && emp.empNo && rawUpper.includes(emp.empNo.toUpperCase())) {
      score += 10;
    }

    if (score > bestScore) {
      bestScore = score;
      best = emp;
      tied = false;
    } else if (score === bestScore && score > 0) {
      tied = true;
    }
  }

  if (best && !tied && bestScore >= 4) {
    return { match: best, score: bestScore };
  }
  return { match: null, score: 0 };
}

export function matchIpcrfEmployee<T extends IpcrfRosterCandidate>(
  extractedEmployeeName: string,
  fileName: string,
  roster: T[]
): T | null {
  if (!roster.length) return null;

  if (extractedEmployeeName.trim()) {
    const nameTokens = normalizeIpcrfTokens(extractedEmployeeName);
    const byPdfName = scoreRosterMatch(nameTokens, extractedEmployeeName, roster);
    if (byPdfName.match && byPdfName.score >= 8) {
      return byPdfName.match as T;
    }
  }

  const fileTokens = normalizeIpcrfTokens(fileName);
  const byFileName = scoreRosterMatch(fileTokens, fileName, roster);
  return byFileName.match ? (byFileName.match as T) : null;
}
