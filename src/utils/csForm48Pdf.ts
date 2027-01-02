import { jsPDF } from 'jspdf';
import type { ComputedEmployeeSummary, SchoolSettings } from '../types/dtr';
import type { SchoolHeaderInfo } from '../types/hr';
import { formatEmployeeScheduleSummary, formatTime12hSimple } from './hrRules';

const CS48_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export type CsForm48HeaderInput = Partial<
  Pick<
    SchoolHeaderInfo,
    'schoolName' | 'certifiedByName' | 'certifiedByTitle' | 'approvedByName' | 'approvedByTitle'
  >
> & {
  preparedByName?: string;
  preparedByTitle?: string;
};

export interface CsForm48PdfOptions {
  summary: ComputedEmployeeSummary;
  header?: CsForm48HeaderInput | SchoolSettings;
  scheduleSummary?: string;
}

function fitTextToWidth(doc: jsPDF, text: string, maxWidth: number): string {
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
 * Generates an exact single-page Letter (612x792pt) Civil Service Form No. 48 PDF
 * matching the official Daily Time Record table, punches, deductions, remarks,
 * Form 7 totals, and signatory lines.
 */
export function buildCsForm48PdfDoc({
  summary,
  header = {},
  scheduleSummary,
}: CsForm48PdfOptions): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter', // 612 x 792 pt
    compress: true,
  });

  const monthIdx = Math.max(0, Math.min(11, (summary.month || 1) - 1));
  const monthLabel = CS48_MONTH_NAMES[monthIdx] || '';
  const daysMap = new Map(summary.days.map((d) => [d.day, d]));

  const totalDedMinsAll = Math.max(0, Math.round(summary.totalDedMins || 0));
  const totalDedHrs = Math.floor(totalDedMinsAll / 60);
  const totalDedMins = totalDedMinsAll % 60;

  const schoolOrDept = (header.schoolName || summary.employee.department || '').toUpperCase();
  const empName = (summary.employee.name || '').toUpperCase();
  const positionText = summary.employee.positionTitle || summary.employee.department || '';
  const resolvedSchedule =
    (scheduleSummary && scheduleSummary.trim()) ||
    formatEmployeeScheduleSummary(summary.employee) ||
    'Regular Days (Mon–Fri Official Hours)';

  const inChargeName = (
    header.certifiedByName ||
    header.approvedByName ||
    header.preparedByName ||
    'SCHOOL HEAD'
  ).toUpperCase();
  const inChargeTitle =
    header.certifiedByTitle || header.approvedByTitle || header.preparedByTitle || 'Principal';

  const leftX = 36;
  const rightX = 576;
  const totalW = rightX - leftX; // 540 pt
  const centerX = 306;

  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);

  // Top corner metadata
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('Civil Service Form No. 48', leftX, 34);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.text('Daily Time Record', leftX, 44);

  if (schoolOrDept) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(fitTextToWidth(doc, schoolOrDept, 270), rightX, 34, { align: 'right' });
  }
  if (summary.employee.empNo) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(`EMP. NO. ${summary.employee.empNo}`, rightX, 44, { align: 'right' });
  }

  // Title & Name block
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('DAILY TIME RECORD', centerX, 60, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  const fittedName = fitTextToWidth(doc, empName, 440);
  doc.text(fittedName, centerX, 77, { align: 'center' });
  const nameLineW = Math.max(220, doc.getTextWidth(fittedName) + 32);
  doc.setLineWidth(0.75);
  doc.line(centerX - nameLineW / 2, 80, centerX + nameLineW / 2, 80);

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.text('(Name)', centerX, 89, { align: 'center' });

  // Month & Position row
  const infoY = 104;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const monthPrefix = 'For the month of ';
  doc.text(monthPrefix, leftX, infoY);
  const monthValStartX = leftX + doc.getTextWidth(monthPrefix) + 2;
  const monthVal = `${monthLabel.toUpperCase()} ${summary.year}`;
  doc.setFont('helvetica', 'bold');
  const monthUnderlineW = Math.max(130, doc.getTextWidth(monthVal) + 24);
  doc.text(monthVal, monthValStartX + 6, infoY);
  doc.setLineWidth(0.6);
  doc.line(monthValStartX, infoY + 2, monthValStartX + monthUnderlineW, infoY + 2);

  const posValue = fitTextToWidth(doc, positionText, 210);
  doc.setFont('helvetica', 'bold');
  const posValueW = doc.getTextWidth(posValue);
  doc.text(posValue, rightX, infoY, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text('Position: ', rightX - posValueW, infoY, { align: 'right' });

  // Official hours row
  const schedY = 117;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const schedPrefix = 'Official hours for arrival and departure: ';
  doc.text(schedPrefix, leftX, schedY);
  const schedPrefixW = doc.getTextWidth(schedPrefix);
  doc.setFont('helvetica', 'bold');
  doc.text(fitTextToWidth(doc, resolvedSchedule, totalW - schedPrefixW), leftX + schedPrefixW, schedY);

  // Table geometry: 8 columns totaling 540 pt
  // Day (26) | AM Arr (54) | AM Dep (54) | PM Arr (54) | PM Dep (54) | Hrs (30) | Mins (30) | Remarks (238)
  const colW = [26, 54, 54, 54, 54, 30, 30, 238] as const;
  const colX: number[] = [leftX];
  for (let i = 0; i < colW.length; i += 1) {
    colX.push(colX[i] + colW[i]);
  }

  const tableTopY = 125;
  const headerTopH = 12;
  const headerSubH = 12;
  const headerH = headerTopH + headerSubH;

  // Header background fill (#f1f5f9)
  doc.setFillColor(241, 245, 249);
  doc.rect(leftX, tableTopY, totalW, headerH, 'F');
  doc.setLineWidth(0.55);
  doc.rect(leftX, tableTopY, totalW, headerH);

  // Header vertical dividers
  // Day full height (colX[1])
  doc.line(colX[1], tableTopY, colX[1], tableTopY + headerH);
  // AM Arrival/Departure inner divider (sub-row only)
  doc.line(colX[2], tableTopY + headerTopH, colX[2], tableTopY + headerH);
  // AM / PM divider full height
  doc.line(colX[3], tableTopY, colX[3], tableTopY + headerH);
  // PM Arrival/Departure inner divider (sub-row only)
  doc.line(colX[4], tableTopY + headerTopH, colX[4], tableTopY + headerH);
  // PM / Undertime divider full height
  doc.line(colX[5], tableTopY, colX[5], tableTopY + headerH);
  // Undertime Hrs/Mins inner divider (sub-row only)
  doc.line(colX[6], tableTopY + headerTopH, colX[6], tableTopY + headerH);
  // Undertime / Remarks divider full height
  doc.line(colX[7], tableTopY, colX[7], tableTopY + headerH);

  // Horizontal divider between group labels and subheaders (spans colX[1] .. colX[7])
  doc.line(colX[1], tableTopY + headerTopH, colX[7], tableTopY + headerTopH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text('Day', colX[0] + colW[0] / 2, tableTopY + 14.5, { align: 'center' });
  doc.text('A.M.', colX[1] + (colW[1] + colW[2]) / 2, tableTopY + 8.5, { align: 'center' });
  doc.text('P.M.', colX[3] + (colW[3] + colW[4]) / 2, tableTopY + 8.5, { align: 'center' });
  doc.setFontSize(7);
  doc.text('Undertime / Tardy', colX[5] + (colW[5] + colW[6]) / 2, tableTopY + 8.5, {
    align: 'center',
  });
  doc.setFontSize(7.8);
  doc.text('Remarks', colX[7] + colW[7] / 2, tableTopY + 14.5, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.text('Arrival', colX[1] + colW[1] / 2, tableTopY + headerTopH + 8.5, { align: 'center' });
  doc.text('Departure', colX[2] + colW[2] / 2, tableTopY + headerTopH + 8.5, { align: 'center' });
  doc.text('Arrival', colX[3] + colW[3] / 2, tableTopY + headerTopH + 8.5, { align: 'center' });
  doc.text('Departure', colX[4] + colW[4] / 2, tableTopY + headerTopH + 8.5, { align: 'center' });
  doc.text('Hrs', colX[5] + colW[5] / 2, tableTopY + headerTopH + 8.5, { align: 'center' });
  doc.text('Mins', colX[6] + colW[6] / 2, tableTopY + headerTopH + 8.5, { align: 'center' });

  // 31 Daily Rows
  const rowH = 15.5;
  let y = tableTopY + headerH;

  for (let day = 1; day <= 31; day += 1) {
    const d = daysMap.get(day);
    doc.rect(leftX, y, totalW, rowH);
    for (let i = 1; i < colW.length; i += 1) {
      doc.line(colX[i], y, colX[i], y + rowH);
    }

    const textY = y + 10.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.text(String(day), colX[0] + colW[0] / 2, textY, { align: 'center' });

    if (d) {
      const amIn = d.entry.amIn ? formatTime12hSimple(d.entry.amIn) : '';
      const amOut = d.entry.amOut ? formatTime12hSimple(d.entry.amOut) : '';
      const pmIn = d.entry.pmIn ? formatTime12hSimple(d.entry.pmIn) : '';
      const pmOut = d.entry.pmOut ? formatTime12hSimple(d.entry.pmOut) : '';

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      if (amIn) doc.text(amIn, colX[1] + colW[1] / 2, textY, { align: 'center' });
      if (amOut) doc.text(amOut, colX[2] + colW[2] / 2, textY, { align: 'center' });
      if (pmIn) doc.text(pmIn, colX[3] + colW[3] / 2, textY, { align: 'center' });
      if (pmOut) doc.text(pmOut, colX[4] + colW[4] / 2, textY, { align: 'center' });

      const ded = d.totalDedMins || 0;
      if (ded > 0) {
        const hrs = Math.floor(ded / 60);
        const mins = ded % 60;
        doc.text(String(hrs), colX[5] + colW[5] / 2, textY, { align: 'center' });
        doc.text(String(mins).padStart(2, '0'), colX[6] + colW[6] / 2, textY, {
          align: 'center',
        });
      }

      const remark =
        d.entry.rawRemark ||
        (d.status === 'weekend'
          ? 'Rest Day'
          : d.status === 'absent'
          ? 'Absent'
          : '');
      if (remark) {
        doc.setFontSize(7.4);
        doc.text(fitTextToWidth(doc, remark, colW[7] - 8), colX[7] + 4, textY);
      }
    }

    y += rowH;
  }

  // TOTAL Row
  const totalRowH = 18;
  doc.setFillColor(241, 245, 249);
  doc.rect(leftX, y, totalW, totalRowH, 'F');
  doc.rect(leftX, y, totalW, totalRowH);
  // Dividers after col 5 (index 5), col 6 (index 6), col 7 (index 7)
  doc.line(colX[5], y, colX[5], y + totalRowH);
  doc.line(colX[6], y, colX[6], y + totalRowH);
  doc.line(colX[7], y, colX[7], y + totalRowH);

  const totalTextY = y + 11.8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.text(
    `TOTAL UNDERTIME / TARDY / ABSENT DEDUCTION (${summary.form7DyHrMi})`,
    colX[5] - 6,
    totalTextY,
    { align: 'right' }
  );
  doc.text(String(totalDedHrs), colX[5] + colW[5] / 2, totalTextY, { align: 'center' });
  doc.text(String(totalDedMins).padStart(2, '0'), colX[6] + colW[6] / 2, totalTextY, {
    align: 'center',
  });
  doc.setFontSize(7.4);
  doc.text(
    summary.totalAbsentDaysCount > 0 ? `${summary.totalAbsentDaysCount} absent day(s)` : 'Complete',
    colX[7] + 4,
    totalTextY
  );

  // Certification statement
  const certY = y + totalRowH + 17;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.2);
  doc.text(
    '      I certify on my honor that the above is a true and correct report of the hours of work performed, record of which was made daily at the time of arrival and departure from office.',
    leftX,
    certY,
    { maxWidth: totalW, lineHeightFactor: 1.35 }
  );

  // Signatories
  const sigLineY = certY + 50;
  const sigLeftCenter = leftX + 125;
  const sigRightCenter = rightX - 125;
  const sigLineHalfW = 105;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(fitTextToWidth(doc, empName, 200), sigLeftCenter, sigLineY - 4, { align: 'center' });
  doc.text(fitTextToWidth(doc, inChargeName, 200), sigRightCenter, sigLineY - 4, {
    align: 'center',
  });

  doc.setLineWidth(0.7);
  doc.line(sigLeftCenter - sigLineHalfW, sigLineY, sigLeftCenter + sigLineHalfW, sigLineY);
  doc.line(sigRightCenter - sigLineHalfW, sigLineY, sigRightCenter + sigLineHalfW, sigLineY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.text('Signature of Employee', sigLeftCenter, sigLineY + 11, { align: 'center' });
  doc.text(
    fitTextToWidth(doc, `Verified as to prescribed office hours · ${inChargeTitle}`, 235),
    sigRightCenter,
    sigLineY + 11,
    { align: 'center' }
  );

  return doc;
}

export function buildCsForm48PdfBlob(options: CsForm48PdfOptions): Blob {
  const doc = buildCsForm48PdfDoc(options);
  return doc.output('blob');
}

export function buildCsForm48PdfFilename(summary: ComputedEmployeeSummary): string {
  const monthIdx = Math.max(0, Math.min(11, (summary.month || 1) - 1));
  const monthLabel = CS48_MONTH_NAMES[monthIdx] || String(summary.month || '');
  const safeName = (summary.employee.name || 'Employee')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'Employee';
  return `${safeName}_CS_Form_48_${monthLabel}_${summary.year}.pdf`;
}
