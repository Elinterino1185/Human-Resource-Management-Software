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
    const heightPx = Math.ceil(fontSizePx * 1.38);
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
  let y = 16;

  // Centered DepEd Seal (~0.76 in = 55x55 pt per DepEd Manual of Style)
  if (assets.sealDataUrl) {
    try {
      doc.addImage(assets.sealDataUrl, 'PNG', centerX - 27.5, y, 55, 55);
    } catch {
      // ignore image errors
    }
  }
  y += 57;

  // Old English "Republika ng Pilipinas" (rendered at true pt height — no squishing)
  if (assets.republikaImg) {
    const { widthPt: w, heightPt: h } = assets.republikaImg;
    doc.addImage(assets.republikaImg.dataUrl, 'PNG', centerX - w / 2, y - 2, w, h);
    y += 15;
  } else {
    doc.setFont('times', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(0, 0, 0);
    doc.text('Republika ng Pilipinas', centerX, y + 10, { align: 'center' });
    y += 15;
  }

  // Old English "Kagawaran ng Edukasyon" (bold, prominent, matching DO No. 31, s. 2019)
  if (assets.kagawaranImg) {
    const { widthPt: w, heightPt: h } = assets.kagawaranImg;
    doc.addImage(assets.kagawaranImg.dataUrl, 'PNG', centerX - w / 2, y - 3, w, h);
    y += 34;
  } else {
    doc.setFont('times', 'bold');
    doc.setFontSize(21);
    doc.setTextColor(0, 0, 0);
    doc.text('Kagawaran ng Edukasyon', centerX, y + 17, { align: 'center' });
    y += 28;
  }

  const regionLine = (header.regionDivision || 'REGION V').toUpperCase();
  const divisionLine = (
    header.divisionHeaderLine || 'TANGGAPAN NG MGA PAARALANG PANSANGAY'
  ).toUpperCase();
  const schoolLine = (header.schoolName || 'SCHOOL NAME').toUpperCase();
  const addressLine = (header.schoolAddress || '').toUpperCase();

  doc.setFont('times', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(0, 0, 0);

  const lines = [regionLine, divisionLine, schoolLine, addressLine].filter(Boolean);
  for (const line of lines) {
    doc.text(fitTextSingleLine(doc, line, A4_WIDTH - 108), centerX, y, { align: 'center' });
    y += 11.4;
  }

  // Dark blue thick rule underneath letterhead (slightly inset)
  y += 1.5;
  doc.setDrawColor(NAVY_HEX);
  doc.setLineWidth(2.0);
  doc.line(78, y, A4_WIDTH - 57, y);
  doc.setDrawColor('#000000');

  return y + 15;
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

  const ruleY = A4_HEIGHT - 70;
  doc.setDrawColor(NAVY_HEX);
  doc.setLineWidth(2.0);
  doc.line(94, ruleY, A4_WIDTH - 36, ruleY);
  doc.setDrawColor('#000000');

  let logoX = 18;
  const logoY = ruleY + 6;
  const logoSize = 42;
  if (sealDataUrl) {
    try {
      doc.addImage(sealDataUrl, 'PNG', logoX, logoY, logoSize, logoSize);
      logoX += logoSize + 4;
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

  const textX = Math.max(logoX + 6, 152);
  let ty = ruleY + 13;
  doc.setTextColor(0, 0, 0);
  doc.setFontSize(7.8);

  if (header.schoolMotto) {
    doc.setFont('helvetica', 'bolditalic');
    doc.text(fitTextSingleLine(doc, header.schoolMotto, A4_WIDTH - textX - 24), textX, ty);
    ty += 9.0;
  }

  const drawContact = (label: string, value: string, underlineValue = false) => {
    doc.setFont('helvetica', 'bold');
    const lbl = `${label}: `;
    doc.text(lbl, textX, ty);
    const lblW = doc.getTextWidth(lbl);
    doc.setFont('helvetica', 'normal');
    const clipped = fitTextSingleLine(doc, value, A4_WIDTH - textX - lblW - 24);
    doc.text(clipped, textX + lblW, ty);
    if (underlineValue) {
      doc.setLineWidth(0.4);
      doc.line(textX + lblW, ty + 1, textX + lblW + doc.getTextWidth(clipped), ty + 1);
    }
    ty += 8.8;
  };

  if (header.schoolAddress) drawContact('Address', header.schoolAddress);
  if (header.schoolEmail) drawContact('Email', header.schoolEmail);
  if (header.schoolPhone) drawContact('Cellphone Number', header.schoolPhone);
  if (header.schoolFacebook) drawContact('Facebook Page', header.schoolFacebook, true);
}

async function prepareHeaderAssets(header: SchoolHeaderInfo) {
  const [sealDataUrl, republikaImg, kagawaranImg] = await Promise.all([
    loadDepEdSealDataUrl().catch(() => null),
    renderOldEnglishImage('Republika ng Pilipinas', 18),
    renderOldEnglishImage('Kagawaran ng Edukasyon', 29),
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

  const left = 42.5; // ~15mm margin matching screenshot
  const tableW = A4_WIDTH - left * 2; // ~510 pt
  const labelW = tableW * 0.255; // ~130 pt
  const valueW = tableW - labelW;

  let y = drawDepEdLetterhead(doc, header, assets);

  // Right-aligned No. _____________
  const noText = 'No. ';
  const noLineW = 88;
  const noRightX = A4_WIDTH - 92;
  const noStartX = noRightX - noLineW - 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(noText, noStartX, y + 6);
  doc.setLineWidth(0.6);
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
  y += 26;

  const drawRow = (
    labelLines: { text: string; bold?: boolean; italic?: boolean }[],
    value: string,
    rowH: number,
    opts?: { centerValue?: boolean; uppercaseValue?: boolean }
  ) => {
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.9);
    doc.rect(left, y, labelW, rowH);
    doc.rect(left + labelW, y, valueW, rowH);

    // Label
    let ly = y + (labelLines.length === 1 ? rowH / 2 + 3.5 : 13);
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
      ly += 11.8;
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
      const maxLines = Math.max(1, Math.floor((rowH - 8) / 11.5));
      const shown = wrapped.slice(0, maxLines);
      let vy = y + (shown.length === 1 ? rowH / 2 + 3.5 : 14);
      for (const wl of shown) {
        doc.text(wl, left + labelW + 7, vy);
        vy += 11.5;
      }
    }

    y += rowH;
  };

  const stationName = (
    locator.permanentStation ||
    header.schoolName ||
    locator.department
  ).toUpperCase();

  drawRow([{ text: 'NAME', bold: true }], locator.employeeName || '', 23);
  drawRow([{ text: 'Position/Designation', bold: true }], locator.positionTitle || '', 23);
  drawRow([{ text: 'Permanent Station', bold: true }], stationName, 23, {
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
    44
  );

  // Please Check row
  const checkH = 23;
  doc.setLineWidth(0.9);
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
  drawRow([{ text: 'Date & Time', bold: true }], dateTimeStr, 23);
  drawRow([{ text: 'Destination', bold: true }], locator.destination || '', 23);

  // Signature 2-column row
  const sigH = 88;
  const leftSigW = tableW * 0.465;
  const rightSigW = tableW - leftSigW;
  doc.setLineWidth(0.9);
  doc.rect(left, y, leftSigW, sigH);
  doc.rect(left + leftSigW, y, rightSigW, sigH);

  // Left: Signature of Requesting Party
  const lLineX1 = left + 33;
  const lLineX2 = left + leftSigW - 33;
  const lLineY = y + 58;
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
  const certH = 180;
  doc.setLineWidth(0.95);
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

  const left = 36;
  const tableW = A4_WIDTH - left * 2; // ~523 pt
  const labelW = tableW * 0.275; // ~144 pt
  const valueW = tableW - labelW;

  let y = drawDepEdLetterhead(doc, header, assets);

  // Right-aligned No. _____________
  const noLineW = 88;
  const noRightX = A4_WIDTH - 92;
  const noStartX = noRightX - noLineW - 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('No. ', noStartX, y + 6);
  doc.setLineWidth(0.6);
  doc.line(noStartX + 18, y + 7.5, noStartX + 18 + noLineW, y + 7.5);
  if (travel.controlNo) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(travel.controlNo, noStartX + 18 + noLineW / 2, y + 5.5, { align: 'center' });
  }
  y += 24;

  // Title: TRAVEL AUTHORITY FOR OFFICIAL TRAVEL
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.5);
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
    doc.setLineWidth(0.9);
    doc.rect(left, y, labelW, rowH);
    doc.rect(left + labelW, y, valueW, rowH);

    let ly = y + (labelLines.length === 1 ? rowH / 2 + 3.5 : 13);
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
      doc.setFontSize(10.2);
      doc.text(line.text, left + 7, ly);
      ly += 11.4;
    }

    const displayVal = uppercaseValue ? value.toUpperCase() : value;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.2);
    const wrapped = doc.splitTextToSize(displayVal, valueW - 14) as string[];
    const maxLines = Math.max(1, Math.floor((rowH - 8) / 11.2));
    const shown = wrapped.slice(0, maxLines);
    let vy = y + (shown.length === 1 ? rowH / 2 + 3.5 : 13);
    for (const wl of shown) {
      doc.text(wl, left + labelW + 7, vy);
      vy += 11.2;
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

  drawRow([{ text: 'NAME', bold: true }], nameWithCompanion || '', 21);
  drawRow([{ text: 'Position/Designation', bold: true }], travel.positionTitle || '', 21);
  drawRow([{ text: 'Permanent Station', bold: true }], stationName, 21, true);
  drawRow(
    [
      { text: 'Purpose of Travel', bold: true },
      { text: '(must be supported by', italic: true },
      { text: 'attachments)', italic: true },
    ],
    travel.purpose || '',
    41
  );
  drawRow([{ text: 'Host of Activity', bold: true }], travel.hostOfActivity || '', 21);
  drawRow(
    [{ text: 'Inclusive Dates', bold: true }],
    formatShortDateRange(travel.startDate, travel.endDate),
    21
  );
  drawRow(
    [{ text: 'Destination', bold: true }],
    `${travel.destination || ''}${travel.venue ? `, ${travel.venue}` : ''}`,
    21
  );
  drawRow(
    [{ text: 'Fund Source', bold: true }],
    `${travel.fundSource || ''}${
      travel.estimatedExpense > 0 ? ` (${formatPeso(travel.estimatedExpense)})` : ''
    }`,
    21
  );

  // Common signature geometry inside colSpan={2} boxes
  const sigLineLeftX1 = left + 8;
  const sigLineLeftX2 = left + 224;
  const sigLineRightX1 = left + tableW - 114;
  const sigLineRightX2 = left + tableW - 18;

  const isApproved = isApprovedForOfficialForm(travel.status);
  const isDisapproved = travel.status === 'Disapproved';

  // Box 1: Attestation
  const b1H = 98;
  doc.setLineWidth(0.9);
  doc.rect(left, y, tableW, b1H);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(10);
  const attestLines = doc.splitTextToSize(
    'I hereby attest that the information in this form and in the supporting document attached hereto are true and correct.',
    tableW - 44
  ) as string[];
  let ay = y + 19;
  attestLines.forEach((line, idx) => {
    doc.text(line, idx === 0 ? left + 36 : left + 8, ay);
    ay += 12.5;
  });
  const s1Y = y + 71;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(
    fitTextSingleLine(doc, (travel.employeeName || '').toUpperCase(), sigLineLeftX2 - sigLineLeftX1),
    (sigLineLeftX1 + sigLineLeftX2) / 2,
    s1Y - 2,
    { align: 'center' }
  );
  doc.setLineWidth(0.8);
  doc.line(sigLineLeftX1, s1Y, sigLineLeftX2, s1Y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Name and Signature of Requesting Employee', sigLineLeftX1, s1Y + 12);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(
    formatShortMonthDate(travel.dateFiled),
    (sigLineRightX1 + sigLineRightX2) / 2,
    s1Y - 2,
    { align: 'center' }
  );
  doc.line(sigLineRightX1, s1Y, sigLineRightX2, s1Y);
  doc.setFont('helvetica', 'normal');
  doc.text('Date', (sigLineRightX1 + sigLineRightX2) / 2, s1Y + 12, { align: 'center' });
  y += b1H;

  // Box 2: Recommending Authority
  const b2H = 102;
  doc.setLineWidth(0.9);
  doc.rect(left, y, tableW, b2H);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(10);
  const recLines = doc.splitTextToSize(
    'This is to certify that the trip of the requesting employee satisfies all the minimum condition for authorized travel and that alternatives to travel are insufficient for purpose stated herein.',
    tableW - 44
  ) as string[];
  let ry = y + 19;
  recLines.forEach((line, idx) => {
    doc.text(line, idx === 0 ? left + 36 : left + 8, ry);
    ry += 12.5;
  });
  const s2Y = y + 74;
  if (travel.recommendingAuthority) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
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
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Name and Signature of Recommending Authority', sigLineLeftX1, s2Y + 12);

  if (travel.recommendedAt) {
    doc.setFont('helvetica', 'bold');
    doc.text(
      formatShortMonthDate(travel.recommendedAt),
      (sigLineRightX1 + sigLineRightX2) / 2,
      s2Y - 2,
      { align: 'center' }
    );
  }
  doc.line(sigLineRightX1, s2Y, sigLineRightX2, s2Y);
  doc.setFont('helvetica', 'normal');
  doc.text('Date', (sigLineRightX1 + sigLineRightX2) / 2, s2Y + 12, { align: 'center' });
  y += b2H;

  // Box 3: APPROVED:
  const b3H = 98;
  doc.setLineWidth(0.9);
  doc.rect(left, y, tableW, b3H);
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(10.2);
  doc.text(isDisapproved ? 'DISAPPROVED:' : 'APPROVED:', left + 8, y + 19);
  if (isDisapproved && travel.approverRemarks) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.text(
      fitTextSingleLine(doc, `Remarks: ${travel.approverRemarks}`, tableW - 20),
      left + 8,
      y + 33
    );
  }
  const s3Y = y + 68;
  const approvingAuthorityName = (
    travel.approverName ||
    header.certifiedByName ||
    header.approvedByName ||
    'APPROVING AUTHORITY'
  ).toUpperCase();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.2);
  const clippedApprover = fitTextSingleLine(
    doc,
    approvingAuthorityName,
    sigLineLeftX2 - sigLineLeftX1
  );
  doc.text(clippedApprover, (sigLineLeftX1 + sigLineLeftX2) / 2, s3Y - 2, { align: 'center' });
  doc.setLineWidth(0.8);
  doc.line(sigLineLeftX1, s3Y, sigLineLeftX2, s3Y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Name and Signature of Approving Authority', sigLineLeftX1, s3Y + 12);

  if ((isApproved || isDisapproved) && travel.decidedAt) {
    doc.setFont('helvetica', 'bold');
    doc.text(
      formatShortMonthDate(travel.decidedAt),
      (sigLineRightX1 + sigLineRightX2) / 2,
      s3Y - 2,
      { align: 'center' }
    );
  }
  doc.line(sigLineRightX1, s3Y, sigLineRightX2, s3Y);
  doc.setFont('helvetica', 'normal');
  doc.text('Date', (sigLineRightX1 + sigLineRightX2) / 2, s3Y + 11.5, { align: 'center' });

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
