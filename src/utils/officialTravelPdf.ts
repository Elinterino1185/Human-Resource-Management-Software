import { jsPDF } from 'jspdf';
import type {
  HrDocumentRequest,
  HrLocatorSlip,
  HrTravelAuthority,
  SchoolHeaderInfo,
} from '../types/hr';
import {
  DEFAULT_SCHOOL_FOOTER,
  formatPeso,
  formatShortDateRange,
  formatShortMonthDate,
  isApprovedForOfficialForm,
} from './hrRules.ts';
import { loadDepEdSealDataUrl } from './depedSeal';

// A4 Portrait in points (210mm x 297mm)
const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const NAVY_HEX = '#0b2e6b';

function sanitizeFileSegment(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
}

export function buildLocatorSlipPdfFilename(locator: HrLocatorSlip): string {
  const emp = sanitizeFileSegment(locator.employeeName) || 'EMPLOYEE';
  const ctrl = sanitizeFileSegment(locator.controlNo) || locator.locatorDate || 'LOCATOR';
  return `Locator_Slip_${emp}_${ctrl}.pdf`;
}

export function buildTravelAuthorityPdfFilename(travel: HrTravelAuthority): string {
  const emp = sanitizeFileSegment(travel.employeeName) || 'EMPLOYEE';
  const ctrl = sanitizeFileSegment(travel.controlNo) || travel.startDate || 'TRAVEL';
  return `Travel_Authority_${emp}_${ctrl}.pdf`;
}

export function buildCertificatePdfFilename(request: HrDocumentRequest): string {
  const emp = sanitizeFileSegment(request.employeeName) || 'EMPLOYEE';
  const ctrl = sanitizeFileSegment(request.controlNo) || 'CERT';
  const kind =
    request.docType === 'Certificate of Employment With Compensation'
      ? 'COE_With_Compensation'
      : request.docType === 'Certificate of First Day of Service'
      ? 'Certificate_First_Day'
      : 'Certificate_of_Employment';
  return `${kind}_${emp}_${ctrl}.pdf`;
}

function formatEmploymentStatusWord(raw?: string): string {
  const val = String(raw || '').trim();
  if (!val) return 'permanent';
  const upper = val.toUpperCase();
  if (upper === 'P' || upper === 'PERM') return 'permanent';
  if (upper === 'C' || upper === 'CAS') return 'casual';
  if (upper === 'T' || upper === 'TEMP') return 'temporary';
  if (upper === 'S' || upper === 'SUB') return 'substitute';
  if (upper === 'JO') return 'job order';
  return val.toLowerCase();
}

function formatPurposeClause(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return 'official reference purposes';
  if (/\bpurposes?\.?$/i.test(clean)) return clean.replace(/\.+$/, '');
  return `${clean} purposes`;
}

function formatSignatoryDisplayName(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return 'SCHOOL HEAD';
  // Preserve mixed-case suffixes like "PhD" while keeping all-lowercase entries capitalized
  if (clean === clean.toLowerCase()) return clean.toUpperCase();
  return clean;
}

function formatSchoolDisplayName(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return 'Tinawagan National High School';
  if (clean === clean.toUpperCase() && clean.length > 4) {
    return clean
      .toLowerCase()
      .replace(/\b([a-z])/g, (_, ch: string) => ch.toUpperCase())
      .replace(/\b(Ng|Na|Sa|Of|And|The|For|In|At)\b/g, (w) => w.toLowerCase());
  }
  return clean;
}

interface RichSegment {
  text: string;
  bold?: boolean;
}

/**
 * Draws an indented paragraph containing mixed bold and regular inline spans
 * wrapped cleanly inside maxWidth.
 */
function drawRichParagraph(
  doc: jsPDF,
  segments: RichSegment[],
  x: number,
  startY: number,
  maxWidth: number,
  lineHeight: number,
  firstLineIndent: number
): number {
  const tokens: { text: string; bold: boolean; isSpace: boolean }[] = [];
  for (const seg of segments) {
    const parts = seg.text.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      tokens.push({
        text: part,
        bold: Boolean(seg.bold),
        isSpace: /^\s+$/.test(part),
      });
    }
  }

  let curY = startY;
  let lineTokens: typeof tokens = [];
  let curW = 0;
  let isFirstLine = true;

  const flushLine = () => {
    while (lineTokens.length && lineTokens[lineTokens.length - 1].isSpace) {
      lineTokens.pop();
    }
    let drawX = x + (isFirstLine ? firstLineIndent : 0);
    for (const tk of lineTokens) {
      doc.setFont('helvetica', tk.bold ? 'bold' : 'normal');
      doc.text(tk.text, drawX, curY);
      drawX += doc.getTextWidth(tk.text);
    }
    curY += lineHeight;
    lineTokens = [];
    curW = 0;
    isFirstLine = false;
  };

  for (const tk of tokens) {
    doc.setFont('helvetica', tk.bold ? 'bold' : 'normal');
    const w = doc.getTextWidth(tk.text);
    const limit = isFirstLine ? maxWidth - firstLineIndent : maxWidth;
    if (tk.isSpace && lineTokens.length === 0) continue;
    if (!tk.isSpace && curW + w > limit && lineTokens.length > 0) {
      flushLine();
    }
    lineTokens.push(tk);
    curW += w;
  }
  if (lineTokens.length > 0) {
    flushLine();
  }
  return curY;
}

function fitTextSingleLine(doc: jsPDF, text: string, maxWidth: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (doc.getTextWidth(clean) <= maxWidth) return clean;
  let clipped = clean;
  while (clipped.length > 1 && doc.getTextWidth(`${clipped}...`) > maxWidth) {
    clipped = clipped.slice(0, -1).trimEnd();
  }
  return `${clipped}...`;
}

/**
 * Renders Old English text ("Republika ng Pilipinas" / "Kagawaran ng Edukasyon")
 * using an offscreen HTML canvas in the browser so jsPDF matches the official
 * DepEd Manual of Style (Old English Text MT bold, UnifrakturMaguntia fallback).
 */
async function renderOldEnglishImage(
  text: string,
  fontSizePx: number
): Promise<{ dataUrl: string; widthPt: number; heightPt: number } | null> {
  if (typeof document === 'undefined') return null;
  try {
    if (document.fonts?.load) {
      await document.fonts.load(`bold ${fontSizePx}px "UnifrakturMaguntia"`);
    }
    const scale = 3;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const fontStr = `bold ${fontSizePx}px "Old English Text MT", "UnifrakturMaguntia", "Times New Roman", Georgia, serif`;
    ctx.font = fontStr;
    const metrics = ctx.measureText(text);
    const widthPx = Math.ceil(metrics.width + 20);
    const heightPx = Math.ceil(fontSizePx * 1.42);
    canvas.width = widthPx * scale;
    canvas.height = heightPx * scale;
    ctx.scale(scale, scale);
    ctx.font = fontStr;
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, widthPx / 2, heightPx / 2 + 1);
    return {
      dataUrl: canvas.toDataURL('image/png'),
      widthPt: widthPx * 0.75,
      heightPt: heightPx * 0.75,
    };
  } catch {
    return null;
  }
}

function drawDepEdLetterhead(
  doc: jsPDF,
  header: SchoolHeaderInfo,
  assets: {
    sealDataUrl: string | null;
    republikaImg: { dataUrl: string; widthPt: number; heightPt: number } | null;
    kagawaranImg: { dataUrl: string; widthPt: number; heightPt: number } | null;
  }
): number {
  const centerX = A4_WIDTH / 2;
  let y = 18;

  // Centered DepEd Seal (~0.72 in = 52x52 pt)
  if (assets.sealDataUrl) {
    try {
      doc.addImage(assets.sealDataUrl, 'PNG', centerX - 26, y, 52, 52);
    } catch {
      // ignore image errors
    }
  }
  y += 54;

  // Old English "Republika ng Pilipinas" (un-squished true pt height)
  if (assets.republikaImg) {
    const { widthPt: w, heightPt: h } = assets.republikaImg;
    doc.addImage(assets.republikaImg.dataUrl, 'PNG', centerX - w / 2, y - 2, w, h);
    y += 17;
  } else {
    doc.setFont('times', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(0, 0, 0);
    doc.text('Republika ng Pilipinas', centerX, y + 11, { align: 'center' });
    y += 17;
  }

  // Old English "Kagawaran ng Edukasyon" (bold, prominent, DO No. 31, s. 2019)
  if (assets.kagawaranImg) {
    const { widthPt: w, heightPt: h } = assets.kagawaranImg;
    doc.addImage(assets.kagawaranImg.dataUrl, 'PNG', centerX - w / 2, y - 3, w, h);
    y += 35;
  } else {
    doc.setFont('times', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(0, 0, 0);
    doc.text('Kagawaran ng Edukasyon', centerX, y + 18, { align: 'center' });
    y += 28;
  }

  const regionLine = (header.regionDivision || 'REGION V').toUpperCase();
  const divisionLine = (
    header.divisionHeaderLine || 'TANGGAPAN NG MGA PAARALANG PANSANGAY'
  ).toUpperCase();
  const schoolLine = (header.schoolName || 'SCHOOL NAME').toUpperCase();
  const addressLine = (header.schoolAddress || '').toUpperCase();

  doc.setFont('times', 'bold');
  doc.setFontSize(9.4);
  doc.setTextColor(0, 0, 0);

  const lines = [regionLine, divisionLine, schoolLine, addressLine].filter(Boolean);
  for (const line of lines) {
    doc.text(fitTextSingleLine(doc, line, A4_WIDTH - 96), centerX, y, { align: 'center' });
    y += 11.2;
  }

  // Symmetrically centered thick navy rule underneath letterhead
  y += 2;
  doc.setDrawColor(NAVY_HEX);
  doc.setLineWidth(2.0);
  doc.line(50, y, A4_WIDTH - 50, y);
  doc.setDrawColor('#000000');

  return y + 16;
}

function drawDepEdFooter(
  doc: jsPDF,
  header: SchoolHeaderInfo,
  sealDataUrl: string | null
): void {
  const customLogo =
    header.schoolLogoDataUrl && header.schoolLogoDataUrl.startsWith('data:image/')
      ? header.schoolLogoDataUrl
      : '';
  const motto = header.schoolMotto?.trim() || DEFAULT_SCHOOL_FOOTER.schoolMotto;
  const address = header.schoolAddress?.trim() || DEFAULT_SCHOOL_FOOTER.schoolAddress;
  const email = header.schoolEmail?.trim() || DEFAULT_SCHOOL_FOOTER.schoolEmail;
  const phone = header.schoolPhone?.trim() || DEFAULT_SCHOOL_FOOTER.schoolPhone;
  const facebook = header.schoolFacebook?.trim() || DEFAULT_SCHOOL_FOOTER.schoolFacebook;

  const ruleY = A4_HEIGHT - 68;
  doc.setDrawColor(NAVY_HEX);
  doc.setLineWidth(2.0);
  doc.line(106, ruleY, A4_WIDTH - 46, ruleY);
  doc.setDrawColor('#000000');

  let logoX = 40.5;
  const logoY = ruleY + 6;
  const logoSize = 40;
  if (sealDataUrl) {
    try {
      doc.addImage(sealDataUrl, 'PNG', logoX, logoY, logoSize, logoSize);
      logoX += logoSize + 6;
    } catch {
      // ignore
    }
  }
  if (customLogo) {
    try {
      const fmt = customLogo.includes('image/jpeg') || customLogo.includes('image/jpg') ? 'JPEG' : 'PNG';
      doc.addImage(customLogo, fmt, logoX, logoY, logoSize, logoSize);
      logoX += logoSize + 6;
    } catch {
      // ignore
    }
  }

  const textX = logoX + 6;
  let ty = ruleY + 13;
  doc.setTextColor(0, 0, 0);
  doc.setFontSize(7.6);

  doc.setFont('helvetica', 'bolditalic');
  doc.text(fitTextSingleLine(doc, motto, A4_WIDTH - textX - 36), textX, ty);
  ty += 8.8;

  const drawContact = (label: string, value: string, underlineValue = false) => {
    doc.setFont('helvetica', 'bold');
    const lbl = `${label}: `;
    doc.text(lbl, textX, ty);
    const lblW = doc.getTextWidth(lbl);
    doc.setFont('helvetica', 'normal');
    const clipped = fitTextSingleLine(doc, value, A4_WIDTH - textX - lblW - 36);
    doc.text(clipped, textX + lblW, ty);
    if (underlineValue) {
      doc.setLineWidth(0.4);
      doc.line(textX + lblW, ty + 1, textX + lblW + doc.getTextWidth(clipped), ty + 1);
    }
    ty += 8.6;
  };

  drawContact('Address', address);
  drawContact('Email', email);
  drawContact('Cellphone Number', phone);
  drawContact('Facebook Page', facebook, true);
}

async function prepareHeaderAssets(header: SchoolHeaderInfo) {
  const [sealDataUrl, republikaImg, kagawaranImg] = await Promise.all([
    loadDepEdSealDataUrl().catch(() => null),
    renderOldEnglishImage('Republika ng Pilipinas', 19),
    renderOldEnglishImage('Kagawaran ng Edukasyon', 30),
  ]);
  return { sealDataUrl, republikaImg, kagawaranImg, header };
}

function drawCheckbox(doc: jsPDF, x: number, y: number, checked: boolean): void {
  const size = 8.5;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.75);
  doc.rect(x, y - size + 1.5, size, size);
  if (checked) {
    doc.setLineWidth(1.0);
    doc.line(x + 1.6, y - 2.6, x + 3.4, y - 0.5);
    doc.line(x + 3.4, y - 0.5, x + 7.1, y - 6.0);
  }
}

export function buildLocatorSlipPdfDoc(
  locator: HrLocatorSlip,
  header: SchoolHeaderInfo,
  assets: {
    sealDataUrl: string | null;
    republikaImg: { dataUrl: string; widthPt: number; heightPt: number } | null;
    kagawaranImg: { dataUrl: string; widthPt: number; heightPt: number } | null;
  } = { sealDataUrl: null, republikaImg: null, kagawaranImg: null }
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
    compress: true,
  });

  const left = 40.5;
  const tableW = A4_WIDTH - left * 2; // ~514.28 pt
  const labelW = tableW * 0.255;
  const valueW = tableW - labelW;

  let y = drawDepEdLetterhead(doc, header, assets);

  // Right-aligned No. _____________
  const noText = 'No. ';
  const noLineW = 92;
  const noRightX = A4_WIDTH - 80;
  const noStartX = noRightX - noLineW - 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(noText, noStartX, y + 6);
  doc.setLineWidth(0.65);
  doc.line(noStartX + 18, y + 7.5, noStartX + 18 + noLineW, y + 7.5);
  if (locator.controlNo) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(locator.controlNo, noStartX + 18 + noLineW / 2, y + 5.5, { align: 'center' });
  }
  y += 24;

  // Title: LOCATOR SLIP
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15.5);
  const titleText = 'LOCATOR SLIP';
  doc.text(titleText, A4_WIDTH / 2, y + 10, { align: 'center' });
  const titleW = doc.getTextWidth(titleText);
  doc.setLineWidth(1.25);
  doc.line(A4_WIDTH / 2 - titleW / 2, y + 12.5, A4_WIDTH / 2 + titleW / 2, y + 12.5);
  y += 25;

  const drawRow = (
    labelLines: { text: string; bold?: boolean; italic?: boolean }[],
    value: string,
    rowH: number,
    opts?: { centerValue?: boolean; uppercaseValue?: boolean }
  ) => {
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.85);
    doc.rect(left, y, labelW, rowH);
    doc.rect(left + labelW, y, valueW, rowH);

    // Label
    let ly = y + (labelLines.length === 1 ? rowH / 2 + 3.5 : 14);
    for (const line of labelLines) {
      doc.setFont(
        'helvetica',
        line.bold && line.italic
          ? 'bolditalic'
          : line.bold
          ? 'bold'
          : line.italic
          ? 'italic'
          : 'normal'
      );
      doc.setFontSize(10.5);
      doc.text(line.text, left + 7, ly);
      ly += 12.0;
    }

    // Value
    const displayVal = opts?.uppercaseValue ? value.toUpperCase() : value;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    if (opts?.centerValue) {
      doc.text(
        fitTextSingleLine(doc, displayVal, valueW - 14),
        left + labelW + valueW / 2,
        y + rowH / 2 + 3.5,
        { align: 'center' }
      );
    } else {
      const wrapped = doc.splitTextToSize(displayVal, valueW - 14) as string[];
      const maxLines = Math.max(1, Math.floor((rowH - 8) / 11.8));
      const shown = wrapped.slice(0, maxLines);
      let vy = y + (shown.length === 1 ? rowH / 2 + 3.5 : 14.5);
      for (const wl of shown) {
        doc.text(wl, left + labelW + 7, vy);
        vy += 11.8;
      }
    }

    y += rowH;
  };

  const stationName = (
    locator.permanentStation ||
    header.schoolName ||
    locator.department
  ).toUpperCase();

  drawRow([{ text: 'NAME', bold: true }], locator.employeeName || '', 26);
  drawRow([{ text: 'Position/Designation', bold: true }], locator.positionTitle || '', 26);
  drawRow([{ text: 'Permanent Station', bold: true }], stationName, 26, {
    centerValue: true,
    uppercaseValue: true,
  });
  drawRow(
    [
      { text: 'Purpose of Travel', bold: true },
      { text: '(must be supported by', italic: true },
      { text: 'attachments)', italic: true },
    ],
    locator.purpose || '',
    50
  );

  // Please Check row
  const checkH = 26;
  doc.setLineWidth(0.85);
  doc.rect(left, y, labelW, checkH);
  doc.rect(left + labelW, y, valueW, checkH);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('Please Check', left + 7, y + checkH / 2 + 3.5);

  const isOB = locator.locatorType === 'On Official Business';
  const isOT = locator.locatorType === 'On Official Time';
  const isPersonal = locator.locatorType === 'Personal';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  let cx = left + labelW + 12;
  const cy = y + checkH / 2 + 3.5;
  drawCheckbox(doc, cx, cy, isOB);
  doc.text('Official Business', cx + 13, cy);
  cx += 108;
  drawCheckbox(doc, cx, cy, isOT);
  doc.text('Official Time', cx + 13, cy);
  if (isPersonal) {
    cx += 88;
    drawCheckbox(doc, cx, cy, true);
    doc.text('Personal', cx + 13, cy);
  }
  y += checkH;

  const dateTimeStr = `${formatShortMonthDate(locator.locatorDate)}${
    locator.timeRange ? ` (${locator.timeRange})` : ''
  }`;
  drawRow([{ text: 'Date & Time', bold: true }], dateTimeStr, 26);
  drawRow([{ text: 'Destination', bold: true }], locator.destination || '', 26);

  // Signature 2-column row
  const sigH = 94;
  const leftSigW = tableW * 0.465;
  const rightSigW = tableW - leftSigW;
  doc.setLineWidth(0.85);
  doc.rect(left, y, leftSigW, sigH);
  doc.rect(left + leftSigW, y, rightSigW, sigH);

  // Left: Signature of Requesting Party
  const lLineX1 = left + 32;
  const lLineX2 = left + leftSigW - 32;
  const lLineY = y + 61;
  doc.setLineWidth(0.8);
  doc.line(lLineX1, lLineY, lLineX2, lLineY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Signature of Requesting Party', left + leftSigW / 2, lLineY + 12, { align: 'center' });

  // Right: Approving Authority Name & Title
  const approvingName = (
    locator.approverName ||
    header.certifiedByName ||
    header.approvedByName ||
    'SCHOOL HEAD'
  ).toUpperCase();
  const approvingTitle =
    header.certifiedByTitle || header.approvedByTitle || 'Secondary School Principal II';
  const rCenterX = left + leftSigW + rightSigW / 2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  const clippedApprover = fitTextSingleLine(doc, approvingName, rightSigW - 28);
  doc.text(clippedApprover, rCenterX, lLineY - 2, { align: 'center' });
  const nameW = doc.getTextWidth(clippedApprover);
  doc.setLineWidth(0.85);
  doc.line(rCenterX - nameW / 2, lLineY, rCenterX + nameW / 2, lLineY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(approvingTitle, rCenterX, lLineY + 12, { align: 'center' });

  y += sigH + 22;

  // Separate Bordered CERTIFICATION Box
  const certH = 188;
  doc.setLineWidth(0.9);
  doc.rect(left, y, tableW, certH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  const certTitle = 'CERTIFICATION';
  doc.text(certTitle, A4_WIDTH / 2, y + 24, { align: 'center' });
  const certW = doc.getTextWidth(certTitle);
  doc.setLineWidth(0.95);
  doc.line(A4_WIDTH / 2 - certW / 2, y + 25.8, A4_WIDTH / 2 + certW / 2, y + 25.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.text('To the concerned:', left + 8, y + 52);

  const certParagraph =
    'This is to certify that the above-named DepEd official/personnel has visited or appeared in this office/place for the purpose and during the date and time stated above.';
  const certLines = doc.splitTextToSize(certParagraph, tableW - 44) as string[];
  let py = y + 78;
  certLines.forEach((line, idx) => {
    doc.text(line, idx === 0 ? left + 36 : left + 8, py);
    py += 13.5;
  });

  const rightBlockX = left + tableW * 0.44;
  const lineEndX = left + tableW - 10;
  let fy = y + 116;
  const certFields = [
    'Name and Signature:',
    'Position/Designation:',
    'Office:',
    'Contact Number:',
  ];
  doc.setFontSize(10);
  for (const label of certFields) {
    doc.text(label, rightBlockX, fy);
    const lw = doc.getTextWidth(label);
    doc.setLineWidth(0.75);
    doc.line(rightBlockX + lw + 4, fy + 1.2, lineEndX, fy + 1.2);
    fy += 17;
  }

  drawDepEdFooter(doc, header, assets.sealDataUrl);

  return doc;
}

export async function buildLocatorSlipPdfBlob(
  locator: HrLocatorSlip,
  header: SchoolHeaderInfo
): Promise<{ blob: Blob; filename: string }> {
  const assets = await prepareHeaderAssets(header);
  const doc = buildLocatorSlipPdfDoc(locator, header, assets);
  return {
    blob: doc.output('blob'),
    filename: buildLocatorSlipPdfFilename(locator),
  };
}

export function buildTravelAuthorityPdfDoc(
  travel: HrTravelAuthority,
  header: SchoolHeaderInfo,
  assets: {
    sealDataUrl: string | null;
    republikaImg: { dataUrl: string; widthPt: number; heightPt: number } | null;
    kagawaranImg: { dataUrl: string; widthPt: number; heightPt: number } | null;
  } = { sealDataUrl: null, republikaImg: null, kagawaranImg: null }
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
    compress: true,
  });

  const left = 40.5;
  const tableW = A4_WIDTH - left * 2; // ~514.28 pt
  const labelW = tableW * 0.275;
  const valueW = tableW - labelW;

  let y = drawDepEdLetterhead(doc, header, assets);

  // Right-aligned No. _____________
  const noLineW = 92;
  const noRightX = A4_WIDTH - 80;
  const noStartX = noRightX - noLineW - 18;
  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  doc.text('No. ', noStartX, y + 6);
  doc.setLineWidth(0.65);
  doc.line(noStartX + 18, y + 7.5, noStartX + 18 + noLineW, y + 7.5);
  if (travel.controlNo) {
    doc.setFont('times', 'bold');
    doc.setFontSize(9.5);
    doc.text(travel.controlNo, noStartX + 18 + noLineW / 2, y + 5.5, { align: 'center' });
  }
  y += 24;

  // Title: TRAVEL AUTHORITY FOR OFFICIAL TRAVEL (serif bold underlined matching TRAVEL.pdf)
  doc.setFont('times', 'bold');
  doc.setFontSize(15);
  const titleText = 'TRAVEL AUTHORITY FOR OFFICIAL TRAVEL';
  doc.text(titleText, A4_WIDTH / 2, y + 10, { align: 'center' });
  const titleW = doc.getTextWidth(titleText);
  doc.setLineWidth(1.2);
  doc.line(A4_WIDTH / 2 - titleW / 2, y + 12.2, A4_WIDTH / 2 + titleW / 2, y + 12.2);
  y += 24;

  const drawRow = (
    labelLines: { text: string; bold?: boolean; italic?: boolean }[],
    value: string,
    rowH: number,
    uppercaseValue = false
  ) => {
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.85);
    doc.rect(left, y, labelW, rowH);
    doc.rect(left + labelW, y, valueW, rowH);

    let ly = y + (labelLines.length === 1 ? rowH / 2 + 3.5 : 13.5);
    for (const line of labelLines) {
      doc.setFont(
        'times',
        line.bold && line.italic
          ? 'bolditalic'
          : line.bold
          ? 'bold'
          : line.italic
          ? 'italic'
          : 'normal'
      );
      doc.setFontSize(10.8);
      doc.text(line.text, left + 7, ly);
      ly += 11.8;
    }

    const displayVal = uppercaseValue ? value.toUpperCase() : value;
    doc.setFont('times', 'normal');
    doc.setFontSize(10.8);
    const wrapped = doc.splitTextToSize(displayVal, valueW - 14) as string[];
    const maxLines = Math.max(1, Math.floor((rowH - 8) / 11.5));
    const shown = wrapped.slice(0, maxLines);
    let vy = y + (shown.length === 1 ? rowH / 2 + 3.5 : 13.5);
    for (const wl of shown) {
      doc.text(wl, left + labelW + 7, vy);
      vy += 11.5;
    }
    y += rowH;
  };

  const stationName = (
    travel.permanentStation ||
    header.schoolName ||
    travel.department
  ).toUpperCase();
  const nameWithCompanion =
    travel.accompanyingPersonnel?.length > 0
      ? `${travel.employeeName} (With: ${travel.accompanyingPersonnel.map((p) => p.name).join(', ')})`
      : travel.employeeName;

  drawRow([{ text: 'NAME', bold: true }], nameWithCompanion || '', 23);
  drawRow([{ text: 'Position/Designation', bold: true }], travel.positionTitle || '', 23);
  drawRow([{ text: 'Permanent Station', bold: true }], stationName, 23, true);
  drawRow(
    [
      { text: 'Purpose of Travel', bold: true },
      { text: '(must be supported by', italic: true },
      { text: 'attachments)', italic: true },
    ],
    travel.purpose || '',
    46
  );
  drawRow([{ text: 'Host of Activity', bold: true }], travel.hostOfActivity || '', 23);
  drawRow(
    [{ text: 'Inclusive Dates', bold: true }],
    formatShortDateRange(travel.startDate, travel.endDate),
    23
  );
  drawRow(
    [{ text: 'Destination', bold: true }],
    `${travel.destination || ''}${travel.venue ? `, ${travel.venue}` : ''}`,
    23
  );
  drawRow(
    [{ text: 'Fund Source', bold: true }],
    `${travel.fundSource || ''}${
      travel.estimatedExpense > 0 ? ` (${formatPeso(travel.estimatedExpense)})` : ''
    }`,
    23
  );

  // Common signature geometry inside colSpan={2} boxes
  const sigLineLeftX1 = left + 8;
  const sigLineLeftX2 = left + 242;
  const sigLineRightX1 = left + tableW - 110;
  const sigLineRightX2 = left + tableW - 14;

  const isApproved = isApprovedForOfficialForm(travel.status);
  const isDisapproved = travel.status === 'Disapproved';

  // Box 1: Attestation
  const b1H = 100;
  doc.setLineWidth(0.85);
  doc.rect(left, y, tableW, b1H);
  doc.setFont('times', 'italic');
  doc.setFontSize(10.5);
  const attestLines = doc.splitTextToSize(
    'I hereby attest that the information in this form and in the supporting document attached hereto are true and correct.',
    tableW - 44
  ) as string[];
  let ay = y + 19;
  attestLines.forEach((line, idx) => {
    doc.text(line, idx === 0 ? left + 36 : left + 8, ay);
    ay += 12.8;
  });
  const s1Y = y + 73;
  doc.setFont('times', 'bold');
  doc.setFontSize(10.5);
  doc.text(
    fitTextSingleLine(doc, (travel.employeeName || '').toUpperCase(), sigLineLeftX2 - sigLineLeftX1),
    (sigLineLeftX1 + sigLineLeftX2) / 2,
    s1Y - 2,
    { align: 'center' }
  );
  doc.setLineWidth(0.8);
  doc.line(sigLineLeftX1, s1Y, sigLineLeftX2, s1Y);
  doc.setFont('times', 'normal');
  doc.setFontSize(9.8);
  doc.text('Name and Signature of Requesting Employee', sigLineLeftX1, s1Y + 12);

  doc.setFont('times', 'bold');
  doc.setFontSize(10);
  doc.text(
    formatShortMonthDate(travel.dateFiled),
    (sigLineRightX1 + sigLineRightX2) / 2,
    s1Y - 2,
    { align: 'center' }
  );
  doc.line(sigLineRightX1, s1Y, sigLineRightX2, s1Y);
  doc.setFont('times', 'normal');
  doc.text('Date', (sigLineRightX1 + sigLineRightX2) / 2, s1Y + 12, { align: 'center' });
  y += b1H;

  // Box 2: Recommending Authority
  const b2H = 104;
  doc.setLineWidth(0.85);
  doc.rect(left, y, tableW, b2H);
  doc.setFont('times', 'italic');
  doc.setFontSize(10.5);
  const recLines = doc.splitTextToSize(
    'This is to certify that the trip of the requesting employee satisfies all the minimum condition for authorized travel and that alternatives to travel are insufficient for purpose stated herein.',
    tableW - 44
  ) as string[];
  let ry = y + 19;
  recLines.forEach((line, idx) => {
    doc.text(line, idx === 0 ? left + 36 : left + 8, ry);
    ry += 12.8;
  });
  const s2Y = y + 76;
  if (travel.recommendingAuthority) {
    doc.setFont('times', 'bold');
    doc.setFontSize(10.5);
    doc.text(
      fitTextSingleLine(
        doc,
        travel.recommendingAuthority.toUpperCase(),
        sigLineLeftX2 - sigLineLeftX1
      ),
      (sigLineLeftX1 + sigLineLeftX2) / 2,
      s2Y - 2,
      { align: 'center' }
    );
  }
  doc.setLineWidth(0.8);
  doc.line(sigLineLeftX1, s2Y, sigLineLeftX2, s2Y);
  doc.setFont('times', 'normal');
  doc.setFontSize(9.8);
  doc.text('Name and Signature of Recommending Authority', sigLineLeftX1, s2Y + 12);

  if (travel.recommendedAt) {
    doc.setFont('times', 'bold');
    doc.text(
      formatShortMonthDate(travel.recommendedAt),
      (sigLineRightX1 + sigLineRightX2) / 2,
      s2Y - 2,
      { align: 'center' }
    );
  }
  doc.line(sigLineRightX1, s2Y, sigLineRightX2, s2Y);
  doc.setFont('times', 'normal');
  doc.text('Date', (sigLineRightX1 + sigLineRightX2) / 2, s2Y + 12, { align: 'center' });
  y += b2H;

  // Box 3: APPROVED:
  const b3H = 98;
  doc.setLineWidth(0.85);
  doc.rect(left, y, tableW, b3H);
  doc.setFont('times', 'bolditalic');
  doc.setFontSize(10.8);
  doc.text(isDisapproved ? 'DISAPPROVED:' : 'APPROVED:', left + 8, y + 19);
  if (isDisapproved && travel.approverRemarks) {
    doc.setFont('times', 'italic');
    doc.setFontSize(9.2);
    doc.text(
      fitTextSingleLine(doc, `Remarks: ${travel.approverRemarks}`, tableW - 20),
      left + 8,
      y + 33
    );
  }
  const s3Y = y + 69;
  const approvingAuthorityName = (
    travel.approverName ||
    header.certifiedByName ||
    header.approvedByName ||
    'APPROVING AUTHORITY'
  ).toUpperCase();
  doc.setFont('times', 'bold');
  doc.setFontSize(10.8);
  const clippedApprover = fitTextSingleLine(
    doc,
    approvingAuthorityName,
    sigLineLeftX2 - sigLineLeftX1
  );
  doc.text(clippedApprover, (sigLineLeftX1 + sigLineLeftX2) / 2, s3Y - 2, { align: 'center' });
  doc.setLineWidth(0.8);
  doc.line(sigLineLeftX1, s3Y, sigLineLeftX2, s3Y);
  doc.setFont('times', 'normal');
  doc.setFontSize(9.8);
  doc.text('Name and Signature of Approving Authority', sigLineLeftX1, s3Y + 12);

  if ((isApproved || isDisapproved) && travel.decidedAt) {
    doc.setFont('times', 'bold');
    doc.text(
      formatShortMonthDate(travel.decidedAt),
      (sigLineRightX1 + sigLineRightX2) / 2,
      s3Y - 2,
      { align: 'center' }
    );
  }
  doc.line(sigLineRightX1, s3Y, sigLineRightX2, s3Y);
  doc.setFont('times', 'normal');
  doc.text('Date', (sigLineRightX1 + sigLineRightX2) / 2, s3Y + 12, { align: 'center' });

  drawDepEdFooter(doc, header, assets.sealDataUrl);

  return doc;
}

export async function buildTravelAuthorityPdfBlob(
  travel: HrTravelAuthority,
  header: SchoolHeaderInfo
): Promise<{ blob: Blob; filename: string }> {
  const assets = await prepareHeaderAssets(header);
  const doc = buildTravelAuthorityPdfDoc(travel, header, assets);
  return {
    blob: doc.output('blob'),
    filename: buildTravelAuthorityPdfFilename(travel),
  };
}

export function buildCertificatePdfDoc(
  request: HrDocumentRequest,
  header: SchoolHeaderInfo,
  options: {
    employeeCompensation?: { basicMonthlySalary: number; peraAca: number };
    employeeStatus?: string;
  } = {},
  assets: {
    sealDataUrl: string | null;
    republikaImg: { dataUrl: string; widthPt: number; heightPt: number } | null;
    kagawaranImg: { dataUrl: string; widthPt: number; heightPt: number } | null;
    titleImg?: { dataUrl: string; widthPt: number; heightPt: number } | null;
    subtitleImg?: { dataUrl: string; widthPt: number; heightPt: number } | null;
  } = { sealDataUrl: null, republikaImg: null, kagawaranImg: null }
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
    compress: true,
  });

  const left = 64;
  const contentW = A4_WIDTH - left * 2;
  const centerX = A4_WIDTH / 2;

  let y = drawDepEdLetterhead(doc, header, assets);
  y += 38;

  const isWithComp = request.docType === 'Certificate of Employment With Compensation';
  const isFirstDay = request.docType === 'Certificate of First Day of Service';
  const mainTitle = isFirstDay
    ? 'Certificate of First Day of Service'
    : request.docType === 'Others' && request.otherDocType.trim()
    ? request.otherDocType.trim()
    : 'Certificate of Employment';

  // Centered Old English title (NO underline — matches uploaded COE template)
  if (assets.titleImg) {
    const { widthPt: w, heightPt: h } = assets.titleImg;
    doc.addImage(assets.titleImg.dataUrl, 'PNG', centerX - w / 2, y, w, h);
    y += h + (isWithComp ? 2 : 28);
  } else {
    doc.setFont('times', 'bold');
    doc.setFontSize(26);
    doc.setTextColor(0, 0, 0);
    doc.text(fitTextSingleLine(doc, mainTitle, contentW), centerX, y + 20, { align: 'center' });
    y += isWithComp ? 28 : 50;
  }

  if (isWithComp) {
    if (assets.subtitleImg) {
      const { widthPt: w, heightPt: h } = assets.subtitleImg;
      doc.addImage(assets.subtitleImg.dataUrl, 'PNG', centerX - w / 2, y, w, h);
      y += h + 22;
    } else {
      doc.setFont('times', 'bold');
      doc.setFontSize(17);
      doc.text('with Compensation', centerX, y + 12, { align: 'center' });
      y += 36;
    }
  }

  const schoolName = formatSchoolDisplayName(header.schoolName);
  const empName = (request.employeeName || '').trim() || 'EMPLOYEE NAME';
  const positionTitle = (request.positionTitle || '').trim() || 'DepEd Personnel';
  const statusWord = formatEmploymentStatusWord(options.employeeStatus);
  const firstDayText = request.firstDayOfService
    ? formatShortMonthDate(request.firstDayOfService)
    : 'the date recorded in the school 201 file';
  const issuedDate = formatShortMonthDate(
    (request.processedAt || request.createdAt || new Date().toISOString()).slice(0, 10)
  );
  const purposeClause = formatPurposeClause(request.purpose);

  // Salutation
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11.5);
  doc.setTextColor(0, 0, 0);
  doc.text('To whom it may concern:', left, y);
  y += 32;

  const lineH = 16.8;
  const indent = 36;

  if (isFirstDay) {
    y = drawRichParagraph(
      doc,
      [
        { text: 'This is to certify that ' },
        { text: empName, bold: true },
        { text: ' is currently employed as ' },
        { text: positionTitle, bold: true },
        { text: ` at ${schoolName} and officially reported for duty on ${firstDayText}, based on official school attendance and personnel records on file.` },
      ],
      left,
      y,
      contentW,
      lineH,
      indent
    );
  } else if (isWithComp) {
    y = drawRichParagraph(
      doc,
      [
        { text: 'This is to certify that ' },
        { text: empName, bold: true },
        { text: ' is currently employed as ' },
        { text: positionTitle, bold: true },
        { text: ` on ${statusWord} status at ${schoolName} from ${firstDayText} to present, receiving the following monthly and annualized compensation:` },
      ],
      left,
      y,
      contentW,
      lineH,
      indent
    );

    // Clean Compensation Table
    const basicMonthly = Math.max(0, Number(options.employeeCompensation?.basicMonthlySalary) || 0);
    const peraAca = Math.max(0, Number(options.employeeCompensation?.peraAca) || 0);
    const monthlyGross = basicMonthly + peraAca;
    const annualGross = monthlyGross * 12;

    y += 14;
    const tblW = contentW * 0.9;
    const tblX = centerX - tblW / 2;
    const col1W = tblW * 0.72;
    const col2W = tblW - col1W;
    const rowH = 22;

    const compRows: { label: string; amount: string; bold?: boolean }[] = [
      { label: 'Basic Monthly Salary', amount: formatPeso(basicMonthly) },
      { label: 'Personnel Economic Relief Allowance (PERA / ACA)', amount: formatPeso(peraAca) },
      { label: 'Gross Monthly Compensation', amount: formatPeso(monthlyGross), bold: true },
      {
        label: 'Estimated Gross Annual Compensation (12 Months)',
        amount: formatPeso(annualGross),
        bold: true,
      },
    ];

    // Header
    doc.setFillColor(242, 244, 247);
    doc.rect(tblX, y, col1W, rowH, 'FD');
    doc.rect(tblX + col1W, y, col2W, rowH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('Compensation Component', tblX + 8, y + 14.5);
    doc.text('Amount (PHP)', tblX + tblW - 8, y + 14.5, { align: 'right' });
    y += rowH;

    for (const r of compRows) {
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.7);
      doc.rect(tblX, y, col1W, rowH);
      doc.rect(tblX + col1W, y, col2W, rowH);
      doc.setFont('helvetica', r.bold ? 'bold' : 'normal');
      doc.setFontSize(10);
      doc.text(r.label, tblX + 8, y + 14.5);
      doc.text(r.amount, tblX + tblW - 8, y + 14.5, { align: 'right' });
      y += rowH;
    }
    y += 10;
  } else {
    y = drawRichParagraph(
      doc,
      [
        { text: 'This is to certify that ' },
        { text: empName, bold: true },
        { text: ' is currently employed as ' },
        { text: positionTitle, bold: true },
        { text: ` on ${statusWord} status at ${schoolName} from ${firstDayText} to present.` },
      ],
      left,
      y,
      contentW,
      lineH,
      indent
    );
  }

  y += 14;
  y = drawRichParagraph(
    doc,
    [
      { text: `This certification is being issued on ${issuedDate}, at the request of ` },
      { text: empName, bold: true },
      { text: ` for ${purposeClause}.` },
    ],
    left,
    y,
    contentW,
    lineH,
    indent
  );

  // Single centered signatory block (NO underline — matches uploaded COE PDFs)
  const headName = formatSignatoryDisplayName(
    header.certifiedByName || header.approvedByName || 'SCHOOL HEAD'
  );
  const headTitle = header.certifiedByTitle || header.approvedByTitle || 'Secondary School Principal II';

  y += isWithComp ? 62 : 84;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(headName, centerX, y, { align: 'center' });
  y += 15;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(headTitle, centerX, y, { align: 'center' });

  drawDepEdFooter(doc, header, assets.sealDataUrl);

  return doc;
}

export async function buildCertificatePdfBlob(
  request: HrDocumentRequest,
  header: SchoolHeaderInfo,
  options: {
    employeeCompensation?: { basicMonthlySalary: number; peraAca: number };
    employeeStatus?: string;
  } = {}
): Promise<{ blob: Blob; filename: string }> {
  const isWithComp = request.docType === 'Certificate of Employment With Compensation';
  const isFirstDay = request.docType === 'Certificate of First Day of Service';
  const mainTitle = isFirstDay
    ? 'Certificate of First Day of Service'
    : request.docType === 'Others' && request.otherDocType.trim()
    ? request.otherDocType.trim()
    : 'Certificate of Employment';

  const [baseAssets, titleImg, subtitleImg] = await Promise.all([
    prepareHeaderAssets(header),
    renderOldEnglishImage(mainTitle, isFirstDay ? 30 : 35),
    isWithComp ? renderOldEnglishImage('with Compensation', 22) : Promise.resolve(null),
  ]);

  const doc = buildCertificatePdfDoc(request, header, options, {
    ...baseAssets,
    titleImg,
    subtitleImg,
  });

  return {
    blob: doc.output('blob'),
    filename: buildCertificatePdfFilename(request),
  };
}
