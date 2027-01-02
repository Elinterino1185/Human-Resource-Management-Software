import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileText, Lock, Printer, X } from 'lucide-react';
import { buildCsForm48PdfBlob, buildCsForm48PdfFilename } from '../../utils/csForm48Pdf';
import {
  buildCertificatePdfBlob,
  buildLocatorSlipPdfBlob,
  buildTravelAuthorityPdfBlob,
} from '../../utils/officialTravelPdf';
import { DEPED_SEAL_SRC } from '../../utils/depedSeal';
import { MONTH_NAMES } from '../../utils/dtrEngine';
import {
  CS_FORM6_LEAVE_OPTIONS,
  DEFAULT_SCHOOL_FOOTER,
  formatLeaveLocationLine,
  formatPeso,
  formatShortDateRange,
  formatShortMonthDate,
  formatTime12hSimple,
  hasOfficialTrackingNumber,
  isApprovedForOfficialForm,
  matchCsForm6LeaveOption,
  resolveLeaveSignatories,
  resolveLocatorSignatory,
  resolveOfficialSchoolName,
  resolveTravelSignatories,
  splitFullNameParts,
} from '../../utils/hrRules';
import type { ComputedEmployeeSummary } from '../../types/dtr';
import type {
  HrDocumentRequest,
  HrLeaveApplication,
  HrLocatorSlip,
  HrTravelAuthority,
  SchoolHeaderInfo,
} from '../../types/hr';

export type OfficialHrFormRecord =
  | { kind: 'leave'; data: HrLeaveApplication }
  | { kind: 'travel'; data: HrTravelAuthority }
  | { kind: 'locator'; data: HrLocatorSlip }
  | {
      kind: 'certificate';
      data: HrDocumentRequest;
      employeeCompensation?: { basicMonthlySalary: number; peraAca: number };
      employeeStatus?: string;
    }
  | {
      kind: 'dtr';
      data: ComputedEmployeeSummary;
      scheduleSummary?: string;
      hasUploadedFile?: boolean;
      uploadedFileUrl?: string | null;
      uploadedFileName?: string;
      uploadedFileMimeType?: string;
      loadingUploadedFile?: boolean;
      onDownloadUploadedFile?: () => void;
    };

interface OfficialHrFormsModalProps {
  open: boolean;
  record: OfficialHrFormRecord | null;
  schoolHeader: SchoolHeaderInfo;
  onClose: () => void;
}

function formatFormDate(iso: string | undefined): string {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(iso)) {
    const clean = iso.slice(0, 10);
    const [y, m, d] = clean.split('-').map(Number);
    if (y && m && d) {
      return `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}/${y}`;
    }
  }
  return iso;
}

function FormCheckbox({ checked }: { checked: boolean }) {
  return (
    <span className="mt-[1px] inline-flex h-[11px] w-[11px] shrink-0 items-center justify-center border border-black bg-white font-sans text-[9px] font-bold leading-none text-black">
      {checked ? '✓' : ''}
    </span>
  );
}

function DepEdTagalogLetterhead({ header }: { header: SchoolHeaderInfo }) {
  const regionText = (header.regionDivision || 'REGION V').toUpperCase();
  const divisionText = (
    header.divisionHeaderLine || 'TANGGAPAN NG MGA PAARALANG PANSANGAY'
  ).toUpperCase();
  const schoolText = resolveOfficialSchoolName(header.schoolName).toUpperCase();
  const addressText = (header.schoolAddress || '').toUpperCase();

  return (
    <div className="mb-2 text-center text-black">
      <div className="mb-1 flex justify-center">
        <img
          src={DEPED_SEAL_SRC}
          alt="Kagawaran ng Edukasyon Official Seal"
          className="h-[68px] w-[68px] object-contain"
        />
      </div>
      <p
        className="text-[17px] leading-[1.12] font-bold text-black"
        style={{
          fontFamily: '"Old English Text MT", "UnifrakturMaguntia", "Times New Roman", Georgia, serif',
        }}
      >
        Republika ng Pilipinas
      </p>
      <p
        className="text-[28px] leading-[1.06] font-bold tracking-normal text-black"
        style={{
          fontFamily: '"Old English Text MT", "UnifrakturMaguntia", "Times New Roman", Georgia, serif',
        }}
      >
        Kagawaran ng Edukasyon
      </p>
      <div
        className="mt-0.5 text-[11.5px] font-bold uppercase leading-[1.2] tracking-[0.02em] text-black"
        style={{ fontFamily: '"Trajan Pro", "Bookman Old Style", "Times New Roman", Georgia, serif' }}
      >
        <p>{regionText}</p>
        <p>{divisionText}</p>
        <p>{schoolText}</p>
        {addressText && <p>{addressText}</p>}
      </div>
      <div className="mx-auto mt-1.5 h-[2.5px] w-[96%] bg-[#0b2e6b]" />
    </div>
  );
}

function DepEdOfficialFooter({ header }: { header: SchoolHeaderInfo }) {
  const motto = header.schoolMotto?.trim() || DEFAULT_SCHOOL_FOOTER.schoolMotto;
  const address = header.schoolAddress?.trim() || DEFAULT_SCHOOL_FOOTER.schoolAddress;
  const email = header.schoolEmail?.trim() || DEFAULT_SCHOOL_FOOTER.schoolEmail;
  const phone = header.schoolPhone?.trim() || DEFAULT_SCHOOL_FOOTER.schoolPhone;
  const facebook = header.schoolFacebook?.trim() || DEFAULT_SCHOOL_FOOTER.schoolFacebook;

  const customLogo =
    header.schoolLogoDataUrl &&
    header.schoolLogoDataUrl.startsWith('data:image/')
      ? header.schoolLogoDataUrl
      : '';

  return (
    <div className="mt-auto pt-3 text-black">
      <div className="mb-1.5 mr-[2%] ml-[14%] h-[2.5px] bg-[#0b2e6b]" />
      <div className="flex items-center gap-3">
        <div className="flex shrink-0 items-center gap-1.5">
          <img
            src={DEPED_SEAL_SRC}
            alt="DepEd Seal"
            className="h-[50px] w-[50px] object-contain"
          />
          {customLogo && (
            <img
              src={customLogo}
              alt="School Seal"
              className="h-[50px] w-[50px] rounded-full object-contain"
            />
          )}
        </div>
        <div className="font-sans text-[9.5px] leading-[1.3] text-black">
          <p className="font-bold italic">{motto}</p>
          <p>
            <span className="font-bold">Address:</span> {address}
          </p>
          <p>
            <span className="font-bold">Email:</span> {email}
          </p>
          <p>
            <span className="font-bold">Cellphone Number:</span> {phone}
          </p>
          <p>
            <span className="font-bold">Facebook Page:</span>{' '}
            <span className="underline">{facebook}</span>
          </p>
        </div>
      </div>
    </div>
  );
}

function LeaveFormSheet({
  leave,
  header,
}: {
  leave: HrLeaveApplication;
  header: SchoolHeaderInfo;
}) {
  const nameParts = splitFullNameParts(leave.employeeName);
  const matchedOption = matchCsForm6LeaveOption(leave.leaveTypeId, leave.leaveTypeLabel);
  const explicitOpt = (leave.leaveDetailOption || '').trim().toLowerCase();
  const detailText = `${explicitOpt} ${leave.locationDetail || ''}`.toLowerCase();

  const isMonetization =
    explicitOpt === 'monetization' ||
    detailText.includes('monetization') ||
    leave.leaveTypeId.toLowerCase().includes('monetization');
  const isTerminal =
    explicitOpt === 'terminal' ||
    detailText.includes('terminal') ||
    leave.leaveTypeId.toLowerCase().includes('terminal');

  const isWithinPh =
    (matchedOption === 'vl' || matchedOption === 'spl') &&
    !isMonetization &&
    !isTerminal &&
    (explicitOpt ? explicitOpt === 'within_ph' : !detailText.includes('abroad'));
  const isAbroad =
    (matchedOption === 'vl' || matchedOption === 'spl') &&
    !isMonetization &&
    !isTerminal &&
    (explicitOpt === 'abroad' || (!explicitOpt && detailText.includes('abroad')));
  const withinPhText = formatLeaveLocationLine(leave.locationDetail, isWithinPh);
  const abroadText = formatLeaveLocationLine(leave.locationDetail, isAbroad);

  const isInHospital =
    matchedOption === 'sl' &&
    (explicitOpt === 'in_hospital' || (!explicitOpt && detailText.includes('hospital')));
  const isOutPatient = matchedOption === 'sl' && !isInHospital;

  const isMasters =
    matchedOption === 'study' &&
    (explicitOpt === 'masters' || (!explicitOpt && detailText.includes('master')));
  const isBarReview =
    matchedOption === 'study' &&
    (explicitOpt === 'bar_board' ||
      (!explicitOpt && (detailText.includes('bar') || detailText.includes('board'))));

  const vlEarned = Number(
    leave.vlEarned ?? (matchedOption === 'vl' ? leave.creditBalanceAtFiling : 0)
  );
  const vlLess = Number(leave.vlLess ?? (matchedOption === 'vl' ? leave.workingDays : 0));
  const vlBalance = Math.max(0, vlEarned - vlLess);

  const slEarned = Number(
    leave.slEarned ?? (matchedOption === 'sl' ? leave.creditBalanceAtFiling : 0)
  );
  const slLess = Number(leave.slLess ?? (matchedOption === 'sl' ? leave.workingDays : 0));
  const slBalance = Math.max(0, slEarned - slLess);

  const approvedForApproval = isApprovedForOfficialForm(leave.status);
  const isDisapproved = leave.status === 'Disapproved';

  const {
    hrmoName,
    hrmoTitle,
    recommendingName,
    recommendingTitle,
    finalApproverName,
    finalApproverTitle,
  } = resolveLeaveSignatories(leave, header);

  const headerSeal =
    header.schoolLogoDataUrl && header.schoolLogoDataUrl.startsWith('data:image/')
      ? header.schoolLogoDataUrl
      : DEPED_SEAL_SRC;

  const isOtherLeave = matchedOption === 'others';
  const showVlCredits = matchedOption === 'vl' || vlEarned > 0 || vlLess > 0;
  const showSlCredits = matchedOption === 'sl' || slEarned > 0 || slLess > 0;

  return (
    <div
      className="hr-print-sheet hr-leave-form-sheet mx-auto flex min-h-[1123px] w-full max-w-[794px] flex-col bg-white px-[28px] pt-[18px] pb-[16px] text-[10px] leading-[1.2] text-black print:px-[7mm] print:pt-[4mm] print:pb-[4mm]"
      style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}
    >
      {/* Top-Left CSC Form Label */}
      <div className="mb-0.5 text-[9.5px] leading-[1.12] text-black">
        <p className="font-bold italic">Civil Service Form No. 6</p>
        <p className="italic">Revised 2020</p>
      </div>

      {/* Centered Letterhead with Seal & Stamp of Date of Receipt Box (DepEd Manual of Style) */}
      <div className="mb-1 grid grid-cols-[120px_1fr_120px] items-center">
        <div className="flex items-center justify-end pr-2">
          <img
            src={headerSeal}
            alt="DepEd Division Seal"
            className="h-[68px] w-[68px] object-contain"
          />
        </div>
        <div className="text-center leading-[1.16]">
          <p
            className="text-[16px] leading-[1.12] font-bold text-black"
            style={{
              fontFamily:
                '"Old English Text MT", "UnifrakturMaguntia", "Times New Roman", Georgia, serif',
            }}
          >
            Republika ng Pilipinas
          </p>
          <p
            className="text-[26px] leading-[1.06] font-bold text-black"
            style={{
              fontFamily:
                '"Old English Text MT", "UnifrakturMaguntia", "Times New Roman", Georgia, serif',
            }}
          >
            Kagawaran ng Edukasyon
          </p>
          <p
            className="mt-0.5 text-[10.5px] font-bold uppercase tracking-[0.02em]"
            style={{
              fontFamily: '"Trajan Pro", "Bookman Old Style", "Times New Roman", Georgia, serif',
            }}
          >
            {(header.regionDivision || 'REGION V').toUpperCase()}
          </p>
          <p
            className="text-[10.5px] font-bold uppercase tracking-[0.015em]"
            style={{
              fontFamily: '"Trajan Pro", "Bookman Old Style", "Times New Roman", Georgia, serif',
            }}
          >
            {(header.divisionHeaderLine || 'SCHOOLS DIVISION OFFICE').toUpperCase()}
          </p>
        </div>
        <div className="flex flex-col items-center justify-center pl-1">
          <div className="flex h-[34px] w-[116px] items-center justify-center border border-black/45 px-1.5 text-center">
            <span className="text-[8.5px] text-black">Stamp of Date of Receipt</span>
          </div>
          {leave.controlNo && (
            <p className="mt-1 font-mono text-[8px] text-black/75">No. {leave.controlNo}</p>
          )}
        </div>
      </div>

      {/* Title */}
      <h2 className="mt-0.5 mb-2 text-center text-[18px] font-bold tracking-[0.02em] uppercase">
        APPLICATION FOR LEAVE
      </h2>

      {/* Main Bordered CSC Form No. 6 Frame (matches LEAVE FORM.pdf solid lines & weight) */}
      <div className="flex flex-1 flex-col border-[1.8px] border-black">
        {/* Row 1: 1. OFFICE/DEPARTMENT | 2. NAME */}
        <div className="grid grid-cols-[minmax(0,35fr)_minmax(0,65fr)] border-b border-black">
          <div className="px-2.5 pt-1 pb-1.5">
            <p className="text-[10.5px]">1. OFFICE/DEPARTMENT</p>
            <p className="mt-1.5 min-h-[15px] text-[11px] font-bold uppercase">
              {resolveOfficialSchoolName(header.schoolName)}
            </p>
          </div>
          <div className="px-2.5 pt-1 pb-1.5">
            <div className="grid grid-cols-[70px_1fr_1fr_1fr] text-[10.5px]">
              <span>2. NAME :</span>
              <span className="text-center">(Last)</span>
              <span className="text-center">(First)</span>
              <span className="text-center">(Middle)</span>
            </div>
            <div className="mt-1.5 grid min-h-[15px] grid-cols-[70px_1fr_1fr_1fr] text-[11px] font-bold uppercase">
              <span />
              <span className="truncate px-0.5 text-center">{nameParts.last}</span>
              <span className="truncate px-0.5 text-center">{nameParts.first}</span>
              <span className="truncate px-0.5 text-center">{nameParts.middle}</span>
            </div>
          </div>
        </div>

        {/* Row 2: 3. DATE OF FILING | 4. POSITION | 5. SALARY (fr units prevent gap overflow!) */}
        <div className="grid grid-cols-[minmax(0,33fr)_minmax(0,39fr)_minmax(0,28fr)] items-baseline gap-x-3 border-b-[2.5px] border-black px-2.5 py-2 text-[10.5px]">
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className="shrink-0">3. DATE OF FILING</span>
            <span className="min-w-0 flex-1 border-b border-black pb-[1px] text-center text-[10.8px] font-bold">
              {formatFormDate(leave.dateFiled) || '\u00A0'}
            </span>
          </div>
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className="shrink-0">4. POSITION</span>
            <span className="min-w-0 flex-1 truncate border-b border-black pb-[1px] text-center text-[10.8px] font-bold">
              {leave.positionTitle || '\u00A0'}
            </span>
          </div>
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className="shrink-0">5. SALARY</span>
            <span className="min-w-0 flex-1 border-b border-black pb-[1px] text-center text-[10.8px] font-bold">
              {leave.monthlySalary > 0 ? formatPeso(leave.monthlySalary) : '\u00A0'}
            </span>
          </div>
        </div>

        {/* Section 6 Header (double bottom border) */}
        <div className="border-b-[3px] border-double border-black bg-white py-[2.5px] text-center text-[12.5px] font-bold tracking-[0.015em]">
          6. DETAILS OF APPLICATION
        </div>

        {/* 6.A & 6.B */}
        <div className="grid grid-cols-[minmax(0,56.5fr)_minmax(0,43.5fr)] border-b border-black">
          <div className="flex flex-col justify-between border-r border-black px-2.5 pt-1.5 pb-2.5">
            <div>
              <p className="mb-1.5 text-[10.5px]">6.A TYPE OF LEAVE TO BE AVAILED OF</p>
              <div className="space-y-[5.5px]">
                {CS_FORM6_LEAVE_OPTIONS.map((opt) => {
                  const checked = matchedOption === opt.id;
                  return (
                    <div
                      key={opt.id}
                      className="flex items-start gap-2 text-[9.8px] leading-[1.18]"
                    >
                      <FormCheckbox checked={checked} />
                      <span className="min-w-0">
                        <span className={checked ? 'font-bold' : ''}>{opt.checkboxLabel}</span>{' '}
                        <span className="text-[7.8px]">{opt.legalBasis}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="mt-4 text-[10px]">
              <p className="italic">Others:</p>
              <div className="mt-2.5 min-h-[15px] w-[72%] border-b border-black pb-[1px] text-[10.5px] font-bold">
                {isOtherLeave ? leave.leaveTypeLabel || '' : '\u00A0'}
              </div>
            </div>
          </div>

          <div className="space-y-2 px-3 pt-1.5 pb-2.5 text-[9.8px]">
            <p className="text-[10.5px]">6.B DETAILS OF LEAVE</p>
            <div>
              <p className="italic">In case of Vacation/Special Privilege Leave:</p>
              <div className="mt-1.5 flex min-w-0 items-baseline gap-1.5">
                <FormCheckbox checked={isWithinPh} />
                <span className="shrink-0">Within the Philippines</span>
                <span className="min-w-0 flex-1 truncate border-b border-black pb-[0.5px] text-center font-semibold">
                  {withinPhText || '\u00A0'}
                </span>
              </div>
              <div className="mt-2 flex min-w-0 items-baseline gap-1.5">
                <FormCheckbox checked={isAbroad} />
                <span className="shrink-0">Abroad (Specify)</span>
                <span className="min-w-0 flex-1 truncate border-b border-black pb-[0.5px] text-center font-semibold">
                  {abroadText || '\u00A0'}
                </span>
              </div>
            </div>
            <div>
              <p className="italic">In case of Sick Leave:</p>
              <div className="mt-1.5 flex min-w-0 items-baseline gap-1.5">
                <FormCheckbox checked={isInHospital} />
                <span className="shrink-0">In Hospital (Specify Illness)</span>
                <span className="min-w-0 flex-1 truncate border-b border-black pb-[0.5px] text-center font-semibold">
                  {isInHospital ? leave.sickIllness || leave.reason || '\u00A0' : '\u00A0'}
                </span>
              </div>
              <div className="mt-2 flex min-w-0 items-baseline gap-1.5">
                <FormCheckbox checked={isOutPatient} />
                <span className="shrink-0">Out Patient (Specify Illness)</span>
                <span className="min-w-0 flex-1 truncate border-b border-black pb-[0.5px] text-center font-semibold">
                  {isOutPatient ? leave.sickIllness || leave.reason || '\u00A0' : '\u00A0'}
                </span>
              </div>
              <div className="mt-3.5 border-b border-black" />
            </div>
            <div>
              <p className="italic">In case of Special Leave Benefits for Women:</p>
              <div className="mt-1.5 flex min-w-0 items-baseline gap-1.5">
                <span className="shrink-0">(Specify Illness)</span>
                <span className="min-w-0 flex-1 truncate border-b border-black pb-[0.5px] text-center font-semibold">
                  {matchedOption === 'women_special' ? leave.sickIllness || leave.reason || '\u00A0' : '\u00A0'}
                </span>
              </div>
              <div className="mt-3.5 border-b border-black" />
            </div>
            <div>
              <p className="italic">In case of Study Leave:</p>
              <div className="mt-1.5 flex items-center gap-2">
                <FormCheckbox checked={isMasters} />
                <span>Completion of Master&apos;s Degree</span>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <FormCheckbox checked={isBarReview} />
                <span>BAR/Board Examination Review</span>
              </div>
            </div>
            <div>
              <p className="italic">Other purpose:</p>
              <div className="mt-1.5 flex items-center gap-2">
                <FormCheckbox checked={isMonetization} />
                <span>Monetization of Leave Credits</span>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <FormCheckbox checked={isTerminal} />
                <span>Terminal Leave</span>
              </div>
            </div>
          </div>
        </div>

        {/* 6.C & 6.D */}
        <div className="grid grid-cols-[minmax(0,56.5fr)_minmax(0,43.5fr)] border-b-[2.5px] border-black">
          <div className="border-r border-black px-2.5 pt-1.5 pb-2.5">
            <p className="text-[10.5px]">6.C NUMBER OF WORKING DAYS APPLIED FOR</p>
            <div className="mx-auto mt-3 w-[78%] border-b border-black pb-[1px] text-center text-[11px] font-bold">
              {leave.workingDays} working day{leave.workingDays === 1 ? '' : 's'}
            </div>
            <p className="mt-2 pl-6 text-[10px]">INCLUSIVE DATES</p>
            <div className="mx-auto mt-3 w-[78%] border-b border-black pb-[1px] text-center text-[11px] font-bold">
              {formatShortDateRange(leave.startDate, leave.endDate)}
            </div>
          </div>
          <div className="flex flex-col justify-between px-3 pt-1.5 pb-2">
            <div>
              <p className="text-[10.5px]">6.D COMMUTATION</p>
              <div className="mt-1.5 space-y-1.5 pl-2 text-[10px]">
                <div className="flex items-center gap-2">
                  <FormCheckbox checked={leave.commutation !== 'Requested'} />
                  <span>Not Requested</span>
                </div>
                <div className="flex items-center gap-2">
                  <FormCheckbox checked={leave.commutation === 'Requested'} />
                  <span>Requested</span>
                </div>
              </div>
            </div>
            <div className="mt-6 text-center">
              <div className="mx-auto w-[86%] border-t border-black pt-0.5 text-[9.8px]">
                (Signature of Applicant)
              </div>
            </div>
          </div>
        </div>

        {/* Section 7 Header (double bottom border) */}
        <div className="border-b-[3px] border-double border-black bg-white py-[2.5px] text-center text-[12.5px] font-bold tracking-[0.015em]">
          7. DETAILS OF ACTION ON APPLICATION
        </div>

        {/* 7.A & 7.B */}
        <div className="grid grid-cols-[minmax(0,56.5fr)_minmax(0,43.5fr)] border-b-[2.5px] border-black">
          <div className="flex flex-col justify-between border-r border-black px-2.5 pt-1.5 pb-2">
            <div>
              <p className="text-[10.5px]">7.A CERTIFICATION OF LEAVE CREDITS</p>
              <p className="mt-1.5 text-center text-[10px]">
                As of{' '}
                <span className="inline-block min-w-[130px] border-b border-black pb-[0.5px] text-center font-semibold">
                  {leave.creditsAsOf || formatFormDate(leave.dateFiled)}
                </span>
              </p>
              <table className="mx-auto mt-2 w-[90%] border-collapse border border-black text-center text-[9.8px]">
                <thead>
                  <tr>
                    <th className="w-[38%] border border-black p-1" />
                    <th className="border border-black p-1 font-normal">Vacation Leave</th>
                    <th className="border border-black p-1 font-normal">Sick Leave</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border border-black px-2 py-[3.5px] text-center italic">
                      Total Earned
                    </td>
                    <td className="border border-black px-2 py-[3.5px] font-mono">
                      {showVlCredits ? vlEarned.toFixed(2) : ''}
                    </td>
                    <td className="border border-black px-2 py-[3.5px] font-mono">
                      {showSlCredits ? slEarned.toFixed(2) : ''}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-black px-2 py-[3.5px] text-center italic">
                      Less this application
                    </td>
                    <td className="border border-black px-2 py-[3.5px] font-mono">
                      {showVlCredits ? vlLess.toFixed(2) : ''}
                    </td>
                    <td className="border border-black px-2 py-[3.5px] font-mono">
                      {showSlCredits ? slLess.toFixed(2) : ''}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-black px-2 py-[3.5px] text-center italic">
                      Balance
                    </td>
                    <td className="border border-black px-2 py-[3.5px] font-mono font-bold">
                      {showVlCredits ? vlBalance.toFixed(2) : ''}
                    </td>
                    <td className="border border-black px-2 py-[3.5px] font-mono font-bold">
                      {showSlCredits ? slBalance.toFixed(2) : ''}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="mt-7 text-center">
              <div className="mx-auto min-h-[15px] w-[84%] border-b border-black pb-[1px] text-[10.5px] font-bold uppercase">
                {hrmoName || '\u00A0'}
              </div>
              <p className="mt-0.5 text-[10px]">{hrmoTitle}</p>
            </div>
          </div>

          <div className="flex flex-col justify-between px-3 pt-1.5 pb-2">
            <div>
              <p className="text-[10.5px]">7.B RECOMMENDATION</p>
              <div className="mt-1.5 space-y-2 pl-2 text-[9.8px]">
                <div className="flex items-center gap-2">
                  <FormCheckbox checked={approvedForApproval} />
                  <span>For approval</span>
                </div>
                <div>
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <FormCheckbox checked={isDisapproved} />
                    <span className="shrink-0">For disapproval due to</span>
                    <span className="min-w-0 flex-1 truncate border-b border-black font-semibold">
                      {isDisapproved ? leave.approverRemarks || '\u00A0' : '\u00A0'}
                    </span>
                  </div>
                  <div className="mt-3.5 ml-5 border-b border-black" />
                  <div className="mt-3.5 ml-5 border-b border-black" />
                  <div className="mt-3.5 ml-5 border-b border-black" />
                </div>
              </div>
            </div>
            <div className="mt-6 text-center">
              <div className="mx-auto min-h-[15px] w-[84%] border-b border-black pb-[1px] text-[10.5px] font-bold uppercase">
                {recommendingName || '\u00A0'}
              </div>
              <p className="mt-0.5 text-[10px]">{recommendingTitle}</p>
            </div>
          </div>
        </div>

        {/* 7.C, 7.D, and Bottom Superintendent Signatory (No vertical divider between 7.C & 7.D) */}
        <div className="flex flex-1 flex-col justify-between px-2.5 pt-2 pb-3">
          <div className="grid grid-cols-[minmax(0,56.5fr)_minmax(0,43.5fr)] gap-x-3">
            <div className="text-[10px]">
              <p className="text-[10.5px]">7.C APPROVED FOR:</p>
              <div className="mt-1.5 ml-6 space-y-1.5">
                <p>
                  <span className="inline-block min-w-[46px] border-b border-black text-center font-bold">
                    {approvedForApproval && leave.withPay ? leave.workingDays : '\u00A0'}
                  </span>{' '}
                  days with pay
                </p>
                <p>
                  <span className="inline-block min-w-[46px] border-b border-black text-center font-bold">
                    {approvedForApproval && !leave.withPay ? leave.workingDays : '\u00A0'}
                  </span>{' '}
                  days without pay
                </p>
                <p>
                  <span className="inline-block min-w-[46px] border-b border-black text-center font-bold">
                    {'\u00A0'}
                  </span>{' '}
                  others (Specify)
                </p>
              </div>
            </div>
            <div className="pr-1 text-[10px]">
              <p className="text-[10.5px]">7.D DISAPPROVED DUE TO:</p>
              <div className="mt-1.5 ml-5 min-h-[15px] border-b border-black font-semibold">
                {isDisapproved ? leave.approverRemarks || '\u00A0' : '\u00A0'}
              </div>
              <div className="mt-3.5 ml-5 border-b border-black" />
              <div className="mt-3.5 ml-5 border-b border-black" />
            </div>
          </div>

          <div className="mt-auto pt-8 text-center">
            <div className="mx-auto min-h-[16px] w-[260px] border-b border-black pb-[2px] text-[11px] font-bold uppercase">
              {finalApproverName || '\u00A0'}
            </div>
            <p className="mt-0.5 text-[10.5px] font-bold">{finalApproverTitle}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function TravelAuthoritySheet({
  travel,
  header,
}: {
  travel: HrTravelAuthority;
  header: SchoolHeaderInfo;
}) {
  const isApproved = isApprovedForOfficialForm(travel.status);
  const isDisapproved = travel.status === 'Disapproved';
  const { recommendingName: travelRecommendingName, approvingAuthorityName } =
    resolveTravelSignatories(travel, header);
  const stationName = resolveOfficialSchoolName(
    header.schoolName,
    travel.permanentStation
  ).toUpperCase();

  return (
    <div
      className="hr-print-sheet hr-travel-sheet mx-auto flex min-h-[1123px] w-full max-w-[794px] flex-col justify-between bg-white px-[54px] pt-[20px] pb-[18px] text-[12.5px] leading-[1.26] text-black print:px-[13mm] print:pt-[5mm] print:pb-[5mm]"
      style={{ fontFamily: '"Bookman Old Style", Georgia, "Times New Roman", serif' }}
    >
      <div className="w-full">
        <DepEdTagalogLetterhead header={header} />

        {/* Right-aligned No. line */}
        <div className="mt-2.5 mb-3.5 flex justify-end pr-[8%] text-[12px]">
          <span className="mr-1">No.</span>
          <span className="inline-block min-w-[126px] border-b border-black px-2 text-center font-bold">
            {travel.controlNo || '\u00A0'}
          </span>
        </div>

        <h2 className="mb-3.5 text-center text-[19px] font-bold tracking-[0.015em] uppercase underline decoration-[1.5px] underline-offset-[3px]">
          TRAVEL AUTHORITY FOR OFFICIAL TRAVEL
        </h2>

        <table className="w-full table-fixed border-collapse border-[1.1px] border-black text-[12.5px]">
          <colgroup>
            <col className="w-[27.5%]" />
            <col className="w-[72.5%]" />
          </colgroup>
          <tbody>
            <tr>
              <td className="border border-black px-2.5 py-[6px] align-middle font-bold">
                NAME
              </td>
              <td className="border border-black px-2.5 py-[6px] align-middle">
                <div>{travel.employeeName || '\u00A0'}</div>
                {travel.accompanyingPersonnel?.length > 0 && (
                  <div className="mt-0.5 text-[10.5px] italic text-black/80">
                    With: {travel.accompanyingPersonnel.map((p) => p.name).join(', ')}
                  </div>
                )}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-[6px] align-middle font-bold">
                Position/Designation
              </td>
              <td className="border border-black px-2.5 py-[6px] align-middle">
                {travel.positionTitle || '\u00A0'}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-[6px] align-middle font-bold">
                Permanent Station
              </td>
              <td className="border border-black px-2.5 py-[6px] align-middle uppercase">
                {stationName}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-[6px] align-top">
                <div className="font-bold">Purpose of Travel</div>
                <div className="italic leading-[1.18]">(must be supported by attachments)</div>
              </td>
              <td className="border border-black px-2.5 py-[6px] align-top">
                <div className="min-h-[48px]">{travel.purpose}</div>
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-[6px] align-middle font-bold">
                Host of Activity
              </td>
              <td className="border border-black px-2.5 py-[6px] align-middle">
                {travel.hostOfActivity || '\u00A0'}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-[6px] align-middle font-bold">
                Inclusive Dates
              </td>
              <td className="border border-black px-2.5 py-[6px] align-middle">
                {formatShortDateRange(travel.startDate, travel.endDate)}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-[6px] align-middle font-bold">
                Destination
              </td>
              <td className="border border-black px-2.5 py-[6px] align-middle">
                {travel.destination}
                {travel.venue ? `, ${travel.venue}` : ''}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-[6px] align-middle font-bold">
                Fund Source
              </td>
              <td className="border border-black px-2.5 py-[6px] align-middle">
                {travel.fundSource}
                {travel.estimatedExpense > 0 ? ` (${formatPeso(travel.estimatedExpense)})` : ''}
              </td>
            </tr>

            {/* Attestation box */}
            <tr>
              <td colSpan={2} className="border border-black px-2.5 pt-3 pb-3.5">
                <p className="indent-9 text-[12px] italic leading-[1.32]">
                  I hereby attest that the information in this form and in the supporting document attached hereto are true and correct.
                </p>
                <div className="mt-11 flex items-end justify-between gap-8 pr-[1.5%] pl-0.5 text-[11.5px]">
                  <div className="w-[47%] min-w-0">
                    <div className="min-h-[18px] break-words border-b border-black pb-[1px] text-center font-bold uppercase leading-tight">
                      {travel.employeeName || '\u00A0'}
                    </div>
                    <div className="mt-1 text-left">Name and Signature of Requesting Employee</div>
                  </div>
                  <div className="w-[20%] min-w-0 text-center">
                    <div className="min-h-[18px] border-b border-black pb-[1px] font-bold">
                      {formatShortMonthDate(travel.dateFiled) || '\u00A0'}
                    </div>
                    <div className="mt-1">Date</div>
                  </div>
                </div>
              </td>
            </tr>

            {/* Recommending certification box */}
            <tr>
              <td colSpan={2} className="border border-black px-2.5 pt-3 pb-3.5">
                <p className="indent-9 text-[12px] italic leading-[1.32]">
                  This is to certify that the trip of the requesting employee satisfies all the minimum condition for authorized travel and that alternatives to travel are insufficient for purpose stated herein.
                </p>
                <div className="mt-12 flex items-end justify-between gap-8 pr-[1.5%] pl-0.5 text-[11.5px]">
                  <div className="w-[47%] min-w-0">
                    <div className="min-h-[18px] break-words border-b border-black pb-[1px] text-center font-bold uppercase leading-tight">
                      {travelRecommendingName || '\u00A0'}
                    </div>
                    <div className="mt-1 text-left">Name and Signature of Recommending Authority</div>
                  </div>
                  <div className="w-[20%] min-w-0 text-center">
                    <div className="min-h-[18px] border-b border-black pb-[1px] font-bold">
                      {travel.recommendedAt ? formatShortMonthDate(travel.recommendedAt) : '\u00A0'}
                    </div>
                    <div className="mt-1">Date</div>
                  </div>
                </div>
              </td>
            </tr>

            {/* Approved box */}
            <tr>
              <td colSpan={2} className="border border-black px-2.5 pt-3 pb-3.5">
                <div className="text-[12.5px] font-bold italic">
                  {isDisapproved ? 'DISAPPROVED:' : 'APPROVED:'}
                </div>
                {isDisapproved && travel.approverRemarks && (
                  <p className="mt-1 text-[10.5px] italic">
                    Remarks: {travel.approverRemarks}
                  </p>
                )}
                <div className="mt-11 flex items-end justify-between gap-8 pr-[1.5%] pl-0.5 text-[11.5px]">
                  <div className="w-[47%] min-w-0">
                    <div className="min-h-[18px] break-words border-b border-black pb-[1px] text-center text-[12.5px] font-bold uppercase leading-tight">
                      {approvingAuthorityName}
                    </div>
                    <div className="mt-1 text-left">Name and Signature of Approving Authority</div>
                  </div>
                  <div className="w-[20%] min-w-0 text-center">
                    <div className="min-h-[18px] border-b border-black pb-[1px] font-bold">
                      {(isApproved || isDisapproved) && travel.decidedAt
                        ? formatShortMonthDate(travel.decidedAt)
                        : '\u00A0'}
                    </div>
                    <div className="mt-1">Date</div>
                  </div>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <DepEdOfficialFooter header={header} />
    </div>
  );
}

function LocatorSlipSheet({
  locator,
  header,
}: {
  locator: HrLocatorSlip;
  header: SchoolHeaderInfo;
}) {
  const stationName = resolveOfficialSchoolName(
    header.schoolName,
    locator.permanentStation
  ).toUpperCase();
  const { approvingName, approvingTitle } = resolveLocatorSignatory(locator, header);

  const isOfficialBusiness = locator.locatorType === 'On Official Business';
  const isOfficialTime = locator.locatorType === 'On Official Time';
  const isPersonal = locator.locatorType === 'Personal';

  return (
    <div
      className="hr-print-sheet hr-locator-sheet mx-auto flex min-h-[1123px] w-full max-w-[794px] flex-col justify-between bg-white px-[54px] pt-[20px] pb-[18px] text-[13px] leading-[1.26] text-black print:px-[14mm] print:pt-[5mm] print:pb-[5mm]"
      style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}
    >
      <div className="w-full">
        <DepEdTagalogLetterhead header={header} />

        {/* Right-aligned No. line */}
        <div className="mt-2.5 mb-3.5 flex justify-end pr-[8%] text-[12px]">
          <span className="mr-1">No.</span>
          <span className="inline-block min-w-[126px] border-b border-black px-2 text-center font-bold">
            {locator.controlNo || '\u00A0'}
          </span>
        </div>

        <h2 className="mb-3.5 text-center text-[20px] font-bold tracking-[0.015em] uppercase underline decoration-[1.5px] underline-offset-[3px]">
          LOCATOR SLIP
        </h2>

        <table className="w-full table-fixed border-collapse border-[1.1px] border-black text-[13px]">
          <colgroup>
            <col className="w-[25.5%]" />
            <col className="w-[74.5%]" />
          </colgroup>
          <tbody>
            <tr>
              <td className="border border-black px-2.5 py-[6px] align-middle font-bold">
                NAME
              </td>
              <td className="border border-black px-2.5 py-[6px] align-middle">
                {locator.employeeName || '\u00A0'}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-[6px] align-middle font-bold">
                Position/Designation
              </td>
              <td className="border border-black px-2.5 py-[6px] align-middle">
                {locator.positionTitle || '\u00A0'}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-[6px] align-middle font-bold">
                Permanent Station
              </td>
              <td className="border border-black px-2.5 py-[6px] text-center align-middle uppercase">
                {stationName}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-[6px] align-top">
                <div className="font-bold">Purpose of Travel</div>
                <div className="italic leading-[1.18]">(must be supported by attachments)</div>
              </td>
              <td className="border border-black px-2.5 py-[6px] align-top">
                <div className="min-h-[48px]">{locator.purpose}</div>
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-[6px] align-middle font-bold">
                Please Check
              </td>
              <td className="border border-black px-2.5 py-[6px] align-middle">
                <div className="flex flex-wrap items-center gap-x-8 gap-y-1 text-[12px]">
                  <span className="inline-flex items-center gap-1.5">
                    <FormCheckbox checked={isOfficialBusiness} />
                    <span>Official Business</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <FormCheckbox checked={isOfficialTime} />
                    <span>Official Time</span>
                  </span>
                  {isPersonal && (
                    <span className="inline-flex items-center gap-1.5">
                      <FormCheckbox checked={true} />
                      <span>Personal</span>
                    </span>
                  )}
                </div>
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-[6px] align-middle font-bold">
                Date &amp; Time
              </td>
              <td className="border border-black px-2.5 py-[6px] align-middle">
                {formatShortMonthDate(locator.locatorDate)}
                {locator.timeRange ? ` (${locator.timeRange})` : ''}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2.5 py-[6px] align-middle font-bold">
                Destination
              </td>
              <td className="border border-black px-2.5 py-[6px] align-middle">
                {locator.destination || '\u00A0'}
              </td>
            </tr>
            <tr>
              <td colSpan={2} className="border border-black p-0">
                <div className="grid grid-cols-[minmax(0,46.5fr)_minmax(0,53.5fr)]">
                  <div className="border-r border-black px-5 pt-[68px] pb-5 text-center text-[12px]">
                    <div className="mx-auto w-[80%] border-b border-black" />
                    <div className="mt-1">Signature of Requesting Party</div>
                  </div>
                  <div className="px-5 pt-[54px] pb-5 text-center text-[12px]">
                    <div className="text-[12.5px] font-bold uppercase">
                      <span className="inline-block border-b-[1.3px] border-black px-1">
                        {approvingName}
                      </span>
                    </div>
                    <div className="mt-0.5">{approvingTitle}</div>
                  </div>
                </div>
              </td>
            </tr>
          </tbody>
        </table>

        {/* Separate Bordered Certification Box */}
        <div className="mt-7 border-[1.1px] border-black px-4 pt-5 pb-7 text-[12.5px]">
          <h3 className="text-center text-[15.5px] font-bold uppercase underline decoration-[1.3px] underline-offset-[2px]">
            CERTIFICATION
          </h3>
          <p className="mt-4">To the concerned:</p>
          <p className="mt-4 indent-9 leading-[1.38]">
            This is to certify that the above-named DepEd official/personnel has visited or appeared in this office/place for the purpose and during the date and time stated above.
          </p>

          <div className="mt-7 ml-[44%] space-y-2.5 text-[12px]">
            <div className="flex items-end gap-1.5">
              <span className="shrink-0">Name and Signature:</span>
              <span className="min-w-0 flex-1 border-b border-black" />
            </div>
            <div className="flex items-end gap-1.5">
              <span className="shrink-0">Position/Designation:</span>
              <span className="min-w-0 flex-1 border-b border-black" />
            </div>
            <div className="flex items-end gap-1.5">
              <span className="shrink-0">Office:</span>
              <span className="min-w-0 flex-1 border-b border-black" />
            </div>
            <div className="flex items-end gap-1.5">
              <span className="shrink-0">Contact Number:</span>
              <span className="min-w-0 flex-1 border-b border-black" />
            </div>
          </div>
        </div>
      </div>

      <DepEdOfficialFooter header={header} />
    </div>
  );
}

function formatCertificateStatusLabel(raw?: string): string {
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

function formatCertificatePurpose(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return 'official reference purposes';
  if (/\bpurposes?\.?$/i.test(clean)) return clean.replace(/\.+$/, '');
  return `${clean} purposes`;
}

function formatCertificateSchoolName(raw?: string): string {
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

function formatCertificateSignatory(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return 'SCHOOL HEAD';
  if (clean === clean.toLowerCase()) return clean.toUpperCase();
  return clean;
}

function CertificateSheet({
  request,
  header,
  employeeCompensation,
  employeeStatus,
}: {
  request: HrDocumentRequest;
  header: SchoolHeaderInfo;
  employeeCompensation?: { basicMonthlySalary: number; peraAca: number };
  employeeStatus?: string;
}) {
  const isWithComp = request.docType === 'Certificate of Employment With Compensation';
  const isFirstDay = request.docType === 'Certificate of First Day of Service';
  const mainTitle = isFirstDay
    ? 'Certificate of First Day of Service'
    : request.docType === 'Others' && request.otherDocType.trim()
    ? request.otherDocType.trim()
    : 'Certificate of Employment';

  const schoolName = formatCertificateSchoolName(header.schoolName);
  const empName = (request.employeeName || '').trim() || 'EMPLOYEE NAME';
  const positionTitle = (request.positionTitle || '').trim() || 'DepEd Personnel';
  const statusWord = formatCertificateStatusLabel(employeeStatus);
  const issuedDate = formatShortMonthDate(
    (request.processedAt || request.createdAt || new Date().toISOString()).slice(0, 10)
  );
  const firstDayText = request.firstDayOfService
    ? formatShortMonthDate(request.firstDayOfService)
    : 'the date recorded in the school 201 file';
  const purposeClause = formatCertificatePurpose(request.purpose);

  const basicMonthly = Math.max(0, Number(employeeCompensation?.basicMonthlySalary) || 0);
  const peraAca = Math.max(0, Number(employeeCompensation?.peraAca) || 0);
  const monthlyGross = basicMonthly + peraAca;
  const annualGross = monthlyGross * 12;

  const headName = formatCertificateSignatory(header.certifiedByName || header.approvedByName);
  const headTitle =
    header.certifiedByTitle || header.approvedByTitle || 'Secondary School Principal II';

  return (
    <div
      className="hr-print-sheet hr-certificate-sheet mx-auto flex min-h-[1123px] w-full max-w-[794px] flex-col justify-between bg-white px-[68px] pt-[20px] pb-[18px] text-[14.5px] leading-[1.48] text-black print:px-[16mm] print:pt-[5mm] print:pb-[5mm]"
      style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}
    >
      <div className="w-full">
        <DepEdTagalogLetterhead header={header} />

        {/* Old English Title — NO underline (matches uploaded COE template) */}
        <div
          className="mt-11 mb-9 text-center font-bold text-black"
          style={{
            fontFamily:
              '"Old English Text MT", "UnifrakturMaguntia", "Times New Roman", Georgia, serif',
          }}
        >
          <h2 className={`${isFirstDay ? 'text-[30px]' : 'text-[36px]'} leading-[1.12]`}>
            {mainTitle}
          </h2>
          {isWithComp && (
            <p className="mt-1 text-[22px] leading-[1.15]">with Compensation</p>
          )}
        </div>

        <p className="mb-7 text-[14.5px] text-black">To whom it may concern:</p>

        {isFirstDay ? (
          <p className="indent-11 text-[14.5px] leading-[1.48]">
            This is to certify that <strong className="font-bold">{empName}</strong> is currently
            employed as <strong className="font-bold">{positionTitle}</strong> at {schoolName} and
            officially reported for duty on {firstDayText}, based on official school attendance and
            personnel records on file.
          </p>
        ) : isWithComp ? (
          <>
            <p className="indent-11 text-[14.5px] leading-[1.48]">
              This is to certify that <strong className="font-bold">{empName}</strong> is currently
              employed as <strong className="font-bold">{positionTitle}</strong> on {statusWord}{' '}
              status at {schoolName} from {firstDayText} to present, receiving the following monthly
              and annualized compensation:
            </p>
            <table className="mx-auto my-6 w-[90%] border-collapse border border-black text-[12.5px]">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-black px-3 py-2 text-left font-bold">
                    Compensation Component
                  </th>
                  <th className="border border-black px-3 py-2 text-right font-bold">
                    Amount (PHP)
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-black px-3 py-1.5">Basic Monthly Salary</td>
                  <td className="border border-black px-3 py-1.5 text-right font-mono tabular-nums">
                    {formatPeso(basicMonthly)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black px-3 py-1.5">
                    Personnel Economic Relief Allowance (PERA / ACA)
                  </td>
                  <td className="border border-black px-3 py-1.5 text-right font-mono tabular-nums">
                    {formatPeso(peraAca)}
                  </td>
                </tr>
                <tr className="font-bold">
                  <td className="border border-black px-3 py-1.5">Gross Monthly Compensation</td>
                  <td className="border border-black px-3 py-1.5 text-right font-mono tabular-nums">
                    {formatPeso(monthlyGross)}
                  </td>
                </tr>
                <tr className="font-bold">
                  <td className="border border-black px-3 py-1.5">
                    Estimated Gross Annual Compensation (12 Months)
                  </td>
                  <td className="border border-black px-3 py-1.5 text-right font-mono tabular-nums">
                    {formatPeso(annualGross)}
                  </td>
                </tr>
              </tbody>
            </table>
          </>
        ) : (
          <p className="indent-11 text-[14.5px] leading-[1.48]">
            This is to certify that <strong className="font-bold">{empName}</strong> is currently
            employed as <strong className="font-bold">{positionTitle}</strong> on {statusWord}{' '}
            status at {schoolName} from {firstDayText} to present.
          </p>
        )}

        <p className="mt-6 indent-11 text-[14.5px] leading-[1.48]">
          This certification is being issued on {issuedDate}, at the request of{' '}
          <strong className="font-bold">{empName}</strong> for {purposeClause}.
        </p>

        {/* Single Centered Signatory Block (NO underline — matches uploaded PDFs) */}
        <div className={`${isWithComp ? 'mt-16' : 'mt-24'} text-center`}>
          <p className="text-[15.5px] font-bold leading-[1.25] text-black">{headName}</p>
          <p className="mt-0.5 text-[14.5px] leading-[1.25] text-black">{headTitle}</p>
        </div>
      </div>

      <DepEdOfficialFooter header={header} />
    </div>
  );
}

function CsForm48Sheet({
  summary,
  header,
  scheduleSummary,
}: {
  summary: ComputedEmployeeSummary;
  header: SchoolHeaderInfo;
  scheduleSummary?: string;
}) {
  const monthLabel = MONTH_NAMES[Math.max(0, summary.month - 1)] || '';
  const daysMap = new Map(summary.days.map((d) => [d.day, d]));
  const totalDedHrs = Math.floor((summary.totalDedMins || 0) / 60);
  const totalDedMins = (summary.totalDedMins || 0) % 60;
  const inChargeName = (
    header.certifiedByName ||
    header.approvedByName ||
    'SCHOOL HEAD'
  ).toUpperCase();
  const inChargeTitle = header.certifiedByTitle || header.approvedByTitle || 'Principal';

  return (
    <div className="hr-print-sheet mx-auto flex min-h-[1060px] w-full max-w-[780px] flex-col justify-between bg-white px-6 py-4 font-sans text-[9.2px] leading-tight text-black print:px-3 print:py-2">
      <div className="w-full">
        <div className="flex items-start justify-between">
          <div className="text-[8px]">
            <p className="font-bold">Civil Service Form No. 48</p>
            <p className="italic">Daily Time Record</p>
          </div>
          <div className="text-right text-[8px] uppercase">
            <p className="font-bold">{header.schoolName || summary.employee.department}</p>
            {summary.employee.empNo && <p>Emp. No. {summary.employee.empNo}</p>}
          </div>
        </div>

        <h2 className="mt-1 text-center text-[13px] font-bold tracking-wider uppercase">
          DAILY TIME RECORD
        </h2>
        <div className="mt-1.5 text-center">
          <p className="inline-block min-w-[260px] border-b border-black px-3 text-[11px] font-bold uppercase">
            {summary.employee.name}
          </p>
          <p className="text-[7.5px] italic">(Name)</p>
        </div>

        <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-2 text-[8.5px]">
          <div>
            For the month of{' '}
            <span className="inline-block min-w-[140px] border-b border-black px-2 font-bold uppercase">
              {monthLabel} {summary.year}
            </span>
          </div>
          <div>
            Position:{' '}
            <span className="font-bold">
              {summary.employee.positionTitle || summary.employee.department}
            </span>
          </div>
        </div>

        <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2 text-[8px]">
          <div>
            Official hours for arrival and departure:{' '}
            <span className="font-semibold">
              {scheduleSummary || 'Regular Days (Mon–Fri Official Hours)'}
            </span>
          </div>
        </div>

        <table className="mt-2 w-full border-collapse border border-black text-center text-[8px] tabular-nums">
          <thead>
            <tr className="bg-slate-100">
              <th rowSpan={2} className="w-[34px] border border-black px-1 py-1 font-bold">
                Day
              </th>
              <th colSpan={2} className="border border-black px-1 py-0.5 font-bold">
                A.M.
              </th>
              <th colSpan={2} className="border border-black px-1 py-0.5 font-bold">
                P.M.
              </th>
              <th colSpan={2} className="border border-black px-1 py-0.5 font-bold">
                Undertime / Tardy
              </th>
              <th rowSpan={2} className="border border-black px-1.5 py-1 font-bold">
                Remarks
              </th>
            </tr>
            <tr className="bg-slate-100 text-[7.5px]">
              <th className="w-[62px] border border-black px-1 py-0.5 font-semibold">Arrival</th>
              <th className="w-[62px] border border-black px-1 py-0.5 font-semibold">Departure</th>
              <th className="w-[62px] border border-black px-1 py-0.5 font-semibold">Arrival</th>
              <th className="w-[62px] border border-black px-1 py-0.5 font-semibold">Departure</th>
              <th className="w-[40px] border border-black px-1 py-0.5 font-semibold">Hrs</th>
              <th className="w-[40px] border border-black px-1 py-0.5 font-semibold">Mins</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 31 }, (_, idx) => {
              const day = idx + 1;
              const d = daysMap.get(day);
              if (!d) {
                return (
                  <tr key={day} className="h-[19px]">
                    <td className="border border-black font-bold">{day}</td>
                    <td className="border border-black" />
                    <td className="border border-black" />
                    <td className="border border-black" />
                    <td className="border border-black" />
                    <td className="border border-black" />
                    <td className="border border-black" />
                    <td className="border border-black" />
                  </tr>
                );
              }
              const ded = d.totalDedMins || 0;
              const hrs = ded > 0 ? Math.floor(ded / 60) : 0;
              const mins = ded > 0 ? ded % 60 : 0;
              const remark =
                d.entry.rawRemark ||
                (d.status === 'weekend'
                  ? 'Rest Day'
                  : d.status === 'absent'
                  ? 'Absent'
                  : '');
              return (
                <tr key={day} className="h-[19px]">
                  <td className="border border-black font-bold">{day}</td>
                  <td className="border border-black font-mono">
                    {d.entry.amIn ? formatTime12hSimple(d.entry.amIn) : ''}
                  </td>
                  <td className="border border-black font-mono">
                    {d.entry.amOut ? formatTime12hSimple(d.entry.amOut) : ''}
                  </td>
                  <td className="border border-black font-mono">
                    {d.entry.pmIn ? formatTime12hSimple(d.entry.pmIn) : ''}
                  </td>
                  <td className="border border-black font-mono">
                    {d.entry.pmOut ? formatTime12hSimple(d.entry.pmOut) : ''}
                  </td>
                  <td className="border border-black font-mono">{ded > 0 ? hrs : ''}</td>
                  <td className="border border-black font-mono">
                    {ded > 0 ? String(mins).padStart(2, '0') : ''}
                  </td>
                  <td className="max-w-[145px] truncate border border-black px-1 text-left">
                    {remark}
                  </td>
                </tr>
              );
            })}
            <tr className="bg-slate-100 font-bold">
              <td colSpan={5} className="border border-black px-2 py-1 text-right uppercase">
                Total Undertime / Tardy / Absent Deduction ({summary.form7DyHrMi})
              </td>
              <td className="border border-black font-mono">{totalDedHrs}</td>
              <td className="border border-black font-mono">
                {String(totalDedMins).padStart(2, '0')}
              </td>
              <td className="border border-black px-1 text-left text-[7.5px]">
                {summary.totalAbsentDaysCount > 0
                  ? `${summary.totalAbsentDaysCount} absent day(s)`
                  : 'Complete'}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-2.5 text-[8.3px]">
        <p className="indent-6 italic leading-snug">
          I certify on my honor that the above is a true and correct report of the hours of work
          performed, record of which was made daily at the time of arrival and departure from
          office.
        </p>

        <div className="mt-6 grid grid-cols-2 gap-10 px-6 text-center">
          <div>
            <p className="inline-block min-w-[210px] border-b border-black px-3 font-bold uppercase">
              {summary.employee.name}
            </p>
            <p className="mt-0.5 text-[7.8px]">Signature of Employee</p>
          </div>
          <div>
            <p className="inline-block min-w-[210px] border-b border-black px-3 font-bold uppercase">
              {inChargeName}
            </p>
            <p className="mt-0.5 text-[7.8px]">Verified as to prescribed office hours · {inChargeTitle}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function OfficialHrFormsModal({
  open,
  record,
  schoolHeader,
  onClose,
}: OfficialHrFormsModalProps) {
  const [dtrViewMode, setDtrViewMode] = useState<'uploaded' | 'pdf' | 'form'>('pdf');
  const [downloadingOfficialPdf, setDownloadingOfficialPdf] = useState(false);
  const dtrIframeRef = useRef<HTMLIFrameElement>(null);
  const uploadedIframeRef = useRef<HTMLIFrameElement>(null);

  const dtrPeriodKey =
    record?.kind === 'dtr'
      ? `${record.data.employee.id}::${record.data.month}::${record.data.year}::${Boolean(record.hasUploadedFile)}`
      : '';

  useEffect(() => {
    if (!open || record?.kind !== 'dtr') return;
    setDtrViewMode(record.hasUploadedFile ? 'uploaded' : 'pdf');
  }, [open, record?.kind, dtrPeriodKey]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const dtrPdfData = useMemo(() => {
    if (!open || !record || record.kind !== 'dtr') return null;
    try {
      const blob = buildCsForm48PdfBlob({
        summary: record.data,
        header: schoolHeader,
        scheduleSummary: record.scheduleSummary,
      });
      const url = URL.createObjectURL(blob);
      const fileName = buildCsForm48PdfFilename(record.data);
      return { url, fileName };
    } catch {
      return null;
    }
  }, [open, record, schoolHeader]);

  useEffect(() => {
    return () => {
      if (dtrPdfData?.url) {
        URL.revokeObjectURL(dtrPdfData.url);
      }
    };
  }, [dtrPdfData?.url]);

  if (!open || !record) return null;

  let canPrint = false;
  let subtitle = '';
  let title = '';
  let lockBannerBody = '';
  let watermarkText = 'DRAFT · PENDING';

  if (record.kind === 'dtr') {
    canPrint = true;
    const monthName = MONTH_NAMES[Math.max(0, record.data.month - 1)] || '';
    title =
      dtrViewMode === 'uploaded' && record.hasUploadedFile
        ? record.uploadedFileName || 'Uploaded Daily Time Record'
        : 'Civil Service Form No. 48 — Daily Time Record';
    subtitle =
      dtrViewMode === 'uploaded' && record.hasUploadedFile
        ? `Uploaded DTR · ${record.data.employee.name} · ${monthName} ${record.data.year}`
        : `${record.data.employee.name} · ${monthName} ${record.data.year}`;
  } else if (record.kind === 'certificate') {
    canPrint = record.data.status === 'Ready' || record.data.status === 'Released';
    title =
      record.data.docType === 'Others' && record.data.otherDocType.trim()
        ? record.data.otherDocType.trim()
        : record.data.docType;
    subtitle = `${record.data.controlNo} · Status: ${record.data.status}`;
    lockBannerBody =
      'This certificate unlocks for official printing once HR marks the document request Ready or Released.';
    watermarkText =
      record.data.status === 'Disapproved' ? 'DISAPPROVED' : 'DRAFT · PROCESSING';
  } else {
    const isApproved = isApprovedForOfficialForm(record.data.status);
    const hasTracking = hasOfficialTrackingNumber(record.data.controlNo);
    canPrint = isApproved && hasTracking;
    subtitle = `${record.data.controlNo} · Status: ${record.data.status}`;
    title =
      record.kind === 'leave'
        ? 'Civil Service Form No. 6 — Application for Leave'
        : record.kind === 'travel'
        ? 'Travel Authority for Official Travel'
        : 'Locator Slip';
    lockBannerBody =
      'This form unlocks for official printing once the School Head approves the request and assigns an official tracking number (School ID-AL/AT/LS-YYYY-nnn).';
    watermarkText = record.data.status === 'Disapproved' ? 'DISAPPROVED' : 'DRAFT · PENDING';
  }

  const handleDownloadDtr = () => {
    if (record.kind === 'dtr' && dtrViewMode === 'uploaded' && record.hasUploadedFile) {
      if (record.onDownloadUploadedFile) {
        record.onDownloadUploadedFile();
        return;
      }
      if (record.uploadedFileUrl) {
        const a = document.createElement('a');
        a.href = record.uploadedFileUrl;
        a.download = record.uploadedFileName || 'DTR.pdf';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      return;
    }
    if (!dtrPdfData) return;
    const a = document.createElement('a');
    a.href = dtrPdfData.url;
    a.download = dtrPdfData.fileName;
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handlePrintDtr = () => {
    if (dtrViewMode === 'uploaded' && record.kind === 'dtr' && record.uploadedFileUrl) {
      try {
        const win = uploadedIframeRef.current?.contentWindow;
        if (win) {
          win.focus();
          win.print();
          return;
        }
      } catch {
        // Fallback to Form View print if iframe print is blocked
      }
    }
    if (dtrViewMode === 'pdf' && dtrPdfData) {
      try {
        const win = dtrIframeRef.current?.contentWindow;
        if (win) {
          win.focus();
          win.print();
          return;
        }
      } catch {
        // Fallback to Form View print if iframe print is blocked
      }
      setDtrViewMode('form');
      window.setTimeout(() => window.print(), 120);
      return;
    }
    window.print();
  };

  const handleDownloadOfficialTravelOrLocator = async () => {
    if (record.kind !== 'locator' && record.kind !== 'travel' && record.kind !== 'certificate') {
      return;
    }
    setDownloadingOfficialPdf(true);
    try {
      const result =
        record.kind === 'locator'
          ? await buildLocatorSlipPdfBlob(record.data, schoolHeader)
          : record.kind === 'travel'
          ? await buildTravelAuthorityPdfBlob(record.data, schoolHeader)
          : await buildCertificatePdfBlob(record.data, schoolHeader, {
              employeeCompensation: record.employeeCompensation,
              employeeStatus: record.employeeStatus,
            });
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.filename;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } finally {
      setDownloadingOfficialPdf(false);
    }
  };

  const isUploadedDtrView =
    record.kind === 'dtr' && dtrViewMode === 'uploaded' && Boolean(record.hasUploadedFile);
  const isDtrPdfActive =
    record.kind === 'dtr' && dtrViewMode === 'pdf' && Boolean(dtrPdfData?.url);

  return createPortal(
    <div
      className="official-hr-print-modal fixed inset-0 z-[80] flex flex-col bg-slate-950/75 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-slate-900 px-5 py-3 text-white print:hidden">
        <div className="flex min-w-0 items-center gap-3">
          {record.kind === 'dtr' && (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-700/60 text-teal-100">
              <FileText className="h-4 w-4" />
            </div>
          )}
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold">{title}</h3>
            <p className="truncate font-mono text-[11px] text-slate-300">{subtitle}</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {record.kind === 'dtr' && (record.hasUploadedFile || dtrPdfData) ? (
            <>
              <div className="flex items-center rounded-lg bg-white/10 p-0.5 text-[11px] font-medium">
                {record.hasUploadedFile && (
                  <button
                    type="button"
                    onClick={() => setDtrViewMode('uploaded')}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1 transition-colors ${
                      dtrViewMode === 'uploaded'
                        ? 'bg-white text-slate-900'
                        : 'text-slate-200 hover:text-white'
                    }`}
                  >
                    Uploaded DTR
                  </button>
                )}
                {dtrPdfData && (
                  <button
                    type="button"
                    onClick={() => setDtrViewMode('pdf')}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1 transition-colors ${
                      dtrViewMode === 'pdf'
                        ? 'bg-white text-slate-900'
                        : 'text-slate-200 hover:text-white'
                    }`}
                  >
                    CS Form 48 PDF
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDtrViewMode('form')}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 transition-colors ${
                    dtrViewMode === 'form'
                      ? 'bg-white text-slate-900'
                      : 'text-slate-200 hover:text-white'
                  }`}
                >
                  Form View
                </button>
              </div>
              <button
                type="button"
                onClick={handlePrintDtr}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
              >
                <Printer className="h-3.5 w-3.5" />
                Print
              </button>
              <button
                type="button"
                onClick={handleDownloadDtr}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-500"
              >
                <Download className="h-3.5 w-3.5" />
                Download PDF
              </button>
            </>
          ) : canPrint ? (
            <>
              {(record.kind === 'locator' ||
                record.kind === 'travel' ||
                record.kind === 'certificate') && (
                <button
                  type="button"
                  disabled={downloadingOfficialPdf}
                  onClick={() => void handleDownloadOfficialTravelOrLocator()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-500 disabled:opacity-60 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloadingOfficialPdf ? 'Preparing PDF...' : 'Download PDF'}
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  record.kind === 'locator' ||
                  record.kind === 'travel' ||
                  record.kind === 'certificate'
                    ? 'border border-white/25 bg-white/10 text-white hover:bg-white/20'
                    : 'bg-teal-600 text-white hover:bg-teal-500'
                }`}
              >
                <Printer className="h-3.5 w-3.5" />
                Print Official Form
              </button>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200">
              <Lock className="h-3.5 w-3.5" />
              {record.kind === 'certificate' ? 'Locked until Ready' : 'Locked until Approved'}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close form viewer"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6 print:overflow-visible print:p-0">
        {!canPrint && (
          <div className="mx-auto mb-4 flex max-w-[780px] items-start gap-2.5 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-xs text-amber-900 print:hidden">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">Official Form Locked — Draft Preview Only</p>
              <p className="mt-0.5">{lockBannerBody}</p>
            </div>
          </div>
        )}

        {isUploadedDtrView ? (
          record.loadingUploadedFile || !record.uploadedFileUrl ? (
            <div className="mx-auto flex h-[60vh] max-w-4xl items-center justify-center rounded-xl bg-slate-900/60 text-sm text-slate-200 print:hidden">
              Loading uploaded DTR document...
            </div>
          ) : (
            <div className="mx-auto max-w-4xl print:hidden">
              <div className="rounded-lg bg-white p-2 shadow-2xl">
                {(record.uploadedFileMimeType || '').startsWith('image/') ? (
                  <img
                    src={record.uploadedFileUrl}
                    alt={title}
                    className="mx-auto max-h-[78vh] w-auto object-contain"
                  />
                ) : (
                  <iframe
                    ref={uploadedIframeRef}
                    src={record.uploadedFileUrl}
                    title={title}
                    className="h-[78vh] w-full rounded border border-slate-200"
                  />
                )}
              </div>
            </div>
          )
        ) : isDtrPdfActive && dtrPdfData ? (
          <div className="mx-auto max-w-4xl print:hidden">
            <div className="rounded-lg bg-white p-2 shadow-2xl">
              <iframe
                ref={dtrIframeRef}
                src={dtrPdfData.url}
                title={title}
                className="h-[78vh] w-full rounded border border-slate-200"
              />
            </div>
          </div>
        ) : (
          <div
            className={`relative mx-auto rounded-lg shadow-2xl print:max-w-none print:rounded-none print:shadow-none ${
              record.kind === 'leave' ||
              record.kind === 'locator' ||
              record.kind === 'travel' ||
              record.kind === 'certificate'
                ? 'max-w-[794px]'
                : 'max-w-[780px]'
            }`}
          >
            {!canPrint && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center overflow-hidden print:hidden">
                <span className="-rotate-30 select-none text-5xl font-black tracking-widest text-rose-600/15 uppercase">
                  {watermarkText}
                </span>
              </div>
            )}
            {record.kind === 'leave' && (
              <LeaveFormSheet leave={record.data} header={schoolHeader} />
            )}
            {record.kind === 'travel' && (
              <TravelAuthoritySheet travel={record.data} header={schoolHeader} />
            )}
            {record.kind === 'locator' && (
              <LocatorSlipSheet locator={record.data} header={schoolHeader} />
            )}
            {record.kind === 'certificate' && (
              <CertificateSheet
                request={record.data}
                header={schoolHeader}
                employeeCompensation={record.employeeCompensation}
                employeeStatus={record.employeeStatus}
              />
            )}
            {record.kind === 'dtr' && (
              <CsForm48Sheet
                summary={record.data}
                header={schoolHeader}
                scheduleSummary={record.scheduleSummary}
              />
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
