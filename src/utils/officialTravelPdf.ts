import { jsPDF } from 'jspdf';
import type {
  HrLocatorSlip,
  HrTravelAuthority,
  SchoolHeaderInfo,
} from '../types/hr';
import {
  formatPeso,
  formatShortDateRange,
  formatShortMonthDate,
  isApprovedForOfficialForm,
} from './hrRules';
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
  const hasFooterText = Boolean(
    header.schoolMotto ||
      header.schoolAddress ||
      header.schoolEmail ||
      header.schoolPhone ||
      header.schoolFacebook
  );
  if (!hasFooterText && !customLogo && !sealDataUrl) return;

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

  if (header.schoolMotto) {
    doc.setFont('helvetica', 'bolditalic');
    doc.text(fitTextSingleLine(doc, header.schoolMotto, A4_WIDTH - textX - 36), textX, ty);
    ty += 8.8;
  }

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

  if (header.schoolAddress) drawContact('Address', header.schoolAddress);
  if (header.schoolEmail) drawContact('Email', header.schoolEmail);
  if (header.schoolPhone) drawContact('Cellphone Number', header.schoolPhone);
  if (header.schoolFacebook) drawContact('Facebook Page', header.schoolFacebook, true);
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
