import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileText, Lock, Printer, X } from 'lucide-react';
import { buildCsForm48PdfBlob, buildCsForm48PdfFilename } from '../../utils/csForm48Pdf';
import { DEPED_SEAL_SRC } from '../../utils/depedSeal';
import { MONTH_NAMES } from '../../utils/dtrEngine';
import {
  CS_FORM6_LEAVE_OPTIONS,
  formatPeso,
  formatShortDateRange,
  formatShortMonthDate,
  formatTime12hSimple,
  hasOfficialTrackingNumber,
  isApprovedForOfficialForm,
  matchCsForm6LeaveOption,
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
    <span className="mt-[0.5px] inline-flex h-[10px] w-[10px] shrink-0 items-center justify-center border border-black bg-white font-sans text-[8px] font-bold leading-none text-black">
      {checked ? '✓' : ''}
    </span>
  );
}

function DepEdTagalogLetterhead({ header }: { header: SchoolHeaderInfo }) {
  const regionText = (header.regionDivision || 'REGION V').toUpperCase();
  const divisionText = (
    header.divisionHeaderLine || 'TANGGAPAN NG MGA PAARALANG PANSANGAY'
  ).toUpperCase();
  const schoolText = (header.schoolName || 'SCHOOL NAME').toUpperCase();
  const addressText = (header.schoolAddress || '').toUpperCase();

  return (
    <div className="mb-3 text-center text-black">
      <div className="mb-1 flex justify-center">
        <img
          src={DEPED_SEAL_SRC}
          alt="Kagawaran ng Edukasyon Official Seal"
          className="h-14 w-14 object-contain"
        />
      </div>
      <p className="font-sans text-[11px] leading-tight text-black">
        Republika ng Pilipinas
      </p>
      <p className="font-sans text-[16.5px] leading-tight tracking-normal text-black">
        Kagawaran ng Edukasyon
      </p>
      <p className="mt-0.5 text-[9.5px] font-bold uppercase leading-snug tracking-wide">
        {regionText}
      </p>
      <p className="text-[9.5px] font-bold uppercase leading-snug tracking-wide">
        {divisionText}
      </p>
      <p className="text-[9.5px] font-bold uppercase leading-snug tracking-wide">
        {schoolText}
      </p>
      {addressText && (
        <p className="text-[9.5px] font-bold uppercase leading-snug tracking-wide">
          {addressText}
        </p>
      )}
      <div className="mt-2 border-t-[2px] border-b border-[#0b2e6b] pt-[1.5px]" />
    </div>
  );
}

function DepEdOfficialFooter({ header }: { header: SchoolHeaderInfo }) {
  const hasFooterText = Boolean(
    header.schoolMotto ||
      header.schoolAddress ||
      header.schoolEmail ||
      header.schoolPhone ||
      header.schoolFacebook
  );
  const customLogo =
    header.schoolLogoDataUrl &&
    header.schoolLogoDataUrl.startsWith('data:image/')
      ? header.schoolLogoDataUrl
      : '';

  if (!hasFooterText && !customLogo) return null;

  return (
    <div className="mt-6 text-black">
      <div className="mb-2 border-t-[2px] border-b border-[#0b2e6b] pt-[1.5px]" />
      <div className="flex items-center gap-3">
        <div className="flex shrink-0 items-center gap-1.5">
          <img
            src={DEPED_SEAL_SRC}
            alt="DepEd Seal"
            className="h-10 w-10 object-contain"
          />
          {customLogo && (
            <img
              src={customLogo}
              alt="School Seal"
              className="h-10 w-10 rounded-full object-contain"
            />
          )}
        </div>
        {hasFooterText && (
          <div className="font-serif text-[8.5px] leading-[1.3] text-black">
            {header.schoolMotto && (
              <p className="font-bold italic">{header.schoolMotto}</p>
            )}
            {header.schoolAddress && (
              <p>
                <span className="font-bold">Address:</span> {header.schoolAddress}
              </p>
            )}
            {header.schoolEmail && (
              <p>
                <span className="font-bold">Email:</span> {header.schoolEmail}
              </p>
            )}
            {header.schoolPhone && (
              <p>
                <span className="font-bold">Cellphone Number:</span> {header.schoolPhone}
              </p>
            )}
            {header.schoolFacebook && (
              <p>
                <span className="font-bold">Facebook Page:</span>{' '}
                <span className="underline">{header.schoolFacebook}</span>
              </p>
            )}
          </div>
        )}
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
  const detailText = `${leave.leaveDetailOption || ''} ${leave.locationDetail || ''}`.toLowerCase();

  const isWithinPh =
    (matchedOption === 'vl' || matchedOption === 'spl') &&
    (detailText.includes('within') || !detailText.includes('abroad'));
  const isAbroad =
    (matchedOption === 'vl' || matchedOption === 'spl') && detailText.includes('abroad');

  const isInHospital = matchedOption === 'sl' && detailText.includes('hospital');
  const isOutPatient = matchedOption === 'sl' && !isInHospital;

  const isMasters = matchedOption === 'study' && detailText.includes('master');
  const isBarReview =
    matchedOption === 'study' && (detailText.includes('bar') || detailText.includes('board'));

  const isMonetization =
    detailText.includes('monetization') || leave.leaveTypeId.toLowerCase().includes('monetization');
  const isTerminal =
    detailText.includes('terminal') || leave.leaveTypeId.toLowerCase().includes('terminal');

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

  const recommendingName = (
    leave.endorsedBy ||
    header.certifiedByName ||
    header.preparedByName ||
    header.approvedByName ||
    'SCHOOL HEAD'
  ).toUpperCase();
  const recommendingTitle =
    header.certifiedByTitle || header.preparedByTitle || 'Principal I';

  const hrmoName = (
    header.hrmoName ||
    header.certifiedByName ||
    'ADMINISTRATIVE OFFICER'
  ).toUpperCase();
  const hrmoTitle = header.hrmoTitle || 'Administrative Officer IV-HRMO';

  const finalApproverName = (
    header.approvedByName ||
    leave.approverName ||
    'SCHOOLS DIVISION SUPERINTENDENT'
  ).toUpperCase();
  const finalApproverTitle =
    header.approvedByTitle || 'Schools Division Superintendent';

  const headerSeal =
    header.schoolLogoDataUrl && header.schoolLogoDataUrl.startsWith('data:image/')
      ? header.schoolLogoDataUrl
      : DEPED_SEAL_SRC;

  return (
    <div className="hr-print-sheet mx-auto flex min-h-[1060px] w-full max-w-[780px] flex-col bg-white p-5 font-sans text-[9.5px] leading-tight text-black print:p-1.5">
      <div className="mb-0.5 text-[8px] leading-tight">
        <p className="font-bold">Civil Service Form No. 6</p>
        <p className="italic">Revised 2020</p>
      </div>

      <div className="mb-1.5 grid grid-cols-[95px_1fr_170px] items-center gap-2">
        <div className="flex justify-end pr-1">
          <img src={headerSeal} alt="DepEd Division Seal" className="h-14 w-14 object-contain" />
        </div>
        <div className="text-center">
          <p className="text-[10.5px]">Republic of the Philippines</p>
          <p className="font-serif text-[12px] font-bold">Department of Education</p>
          <p className="text-[9.5px]">{header.regionDivision || 'Region V'}</p>
          <p className="text-[9.5px] font-bold uppercase">
            {header.divisionHeaderLine || 'SCHOOLS DIVISION OFFICE'}
          </p>
        </div>
        <div className="pr-1 text-right text-[10.5px] font-bold">
          No. <span className="font-bold">{leave.controlNo}</span>
        </div>
      </div>

      <h2 className="mb-1.5 text-center text-[13.5px] font-bold tracking-wide uppercase">
        APPLICATION FOR LEAVE
      </h2>

      <div className="flex flex-1 flex-col border-[1.5px] border-black">
        {/* Row 1: Office/Dept + Name */}
        <div className="grid grid-cols-[0.82fr_1.58fr] border-b border-black">
          <div className="border-r border-black p-1.5">
            <p className="text-[8.5px]">1. OFFICE/DEPARTMENT</p>
            <p className="mt-1 text-[9.5px] font-bold uppercase">
              {header.schoolName || leave.department}
            </p>
          </div>
          <div className="p-1.5">
            <div className="grid grid-cols-[75px_1fr_1fr_1fr] text-[8.5px]">
              <span>2. NAME :</span>
              <span>(Last)</span>
              <span>(First)</span>
              <span>(Middle)</span>
            </div>
            <div className="mt-1 grid grid-cols-[75px_1fr_1fr_1fr] text-[9.5px] font-bold uppercase">
              <span />
              <span>{nameParts.last}</span>
              <span>{nameParts.first}</span>
              <span>{nameParts.middle}</span>
            </div>
          </div>
        </div>

        {/* Row 2: 3. Date of Filing | 4. Position | 5. Salary (continuous row matching form) */}
        <div className="flex flex-wrap items-baseline gap-3 border-b border-black px-1.5 py-1.5 text-[8.5px]">
          <div className="flex min-w-[175px] flex-1 items-baseline gap-1">
            <span className="shrink-0">3. DATE OF FILING:</span>
            <span className="flex-1 border-b border-black text-center font-bold">
              {formatFormDate(leave.dateFiled)}
            </span>
          </div>
          <div className="flex min-w-[210px] flex-[1.35] items-baseline gap-1">
            <span className="shrink-0">4. POSITION:</span>
            <span className="flex-1 truncate border-b border-black text-center font-bold">
              {leave.positionTitle || '—'}
            </span>
          </div>
          <div className="flex min-w-[140px] flex-[0.9] items-baseline gap-1">
            <span className="shrink-0">5. SALARY:</span>
            <span className="flex-1 border-b border-black text-center font-bold">
              {leave.monthlySalary > 0 ? formatPeso(leave.monthlySalary) : '—'}
            </span>
          </div>
        </div>

        {/* Section 6 Bar */}
        <div className="border-b border-black bg-slate-200/80 py-0.5 text-center text-[10px] font-bold">
          6. DETAILS OF APPLICATION
        </div>

        {/* 6.A & 6.B */}
        <div className="grid grid-cols-[1.16fr_0.84fr] border-b border-black">
          <div className="border-r border-black p-2">
            <p className="mb-1.5 text-[8.5px] font-bold">6.A TYPE OF LEAVE TO BE AVAILED OF</p>
            <div className="space-y-[3px]">
              {CS_FORM6_LEAVE_OPTIONS.map((opt) => {
                const checked = matchedOption === opt.id;
                return (
                  <div key={opt.id} className="flex items-start gap-1.5 text-[8.3px] leading-tight">
                    <FormCheckbox checked={checked} />
                    <span>
                      <span className={checked ? 'font-bold' : ''}>{opt.checkboxLabel}</span>{' '}
                      <span className="text-[7.2px]">{opt.legalBasis}</span>
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="mt-2.5 text-[8.3px]">
              <p className="italic">Others / Selected Leave Type:</p>
              <div className="mt-0.5 min-h-[14px] text-center font-bold">
                <span className="inline-block border-b border-black px-3">
                  {leave.leaveTypeLabel || ''}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-1.5 p-2 text-[8.3px]">
            <p className="text-[8.5px] font-bold">6.B DETAILS OF LEAVE</p>
            <div>
              <p className="italic">In case of Vacation/Special Privilege Leave:</p>
              <div className="mt-0.5 flex items-baseline gap-1">
                <FormCheckbox checked={isWithinPh} />
                <span className="shrink-0">Within the Philippines</span>
                <span className="flex-1 truncate border-b border-black text-center font-semibold">
                  {isWithinPh ? leave.locationDetail : ''}
                </span>
              </div>
              <div className="mt-1 flex items-baseline gap-1">
                <FormCheckbox checked={isAbroad} />
                <span className="shrink-0">Abroad (Specify)</span>
                <span className="flex-1 truncate border-b border-black text-center font-semibold">
                  {isAbroad ? leave.locationDetail : ''}
                </span>
              </div>
            </div>
            <div className="pt-0.5">
              <p className="italic">In case of Sick Leave:</p>
              <div className="mt-0.5 flex items-baseline gap-1">
                <FormCheckbox checked={isInHospital} />
                <span className="shrink-0">In Hospital (Specify Illness)</span>
                <span className="flex-1 truncate border-b border-black text-center font-semibold">
                  {isInHospital ? leave.sickIllness || leave.reason : ''}
                </span>
              </div>
              <div className="mt-1 flex items-baseline gap-1">
                <FormCheckbox checked={isOutPatient} />
                <span className="shrink-0">Out Patient (Specify Illness)</span>
                <span className="flex-1 truncate border-b border-black text-center font-semibold">
                  {isOutPatient ? leave.sickIllness || leave.reason : ''}
                </span>
              </div>
            </div>
            <div className="pt-0.5">
              <p className="italic">In case of Special Leave Benefits for Women:</p>
              <div className="mt-0.5 flex items-baseline gap-1">
                <span className="shrink-0">(Specify Illness)</span>
                <span className="flex-1 truncate border-b border-black text-center font-semibold">
                  {matchedOption === 'women_special' ? leave.sickIllness || leave.reason : ''}
                </span>
              </div>
            </div>
            <div className="pt-0.5">
              <p className="italic">In case of Study Leave:</p>
              <div className="mt-0.5 flex items-center gap-1.5">
                <FormCheckbox checked={isMasters} />
                <span>Completion of Master&apos;s Degree</span>
              </div>
              <div className="mt-1 flex items-center gap-1.5">
                <FormCheckbox checked={isBarReview} />
                <span>BAR/Board Examination Review</span>
              </div>
            </div>
            <div className="pt-0.5">
              <p className="italic">Other purpose:</p>
              <div className="mt-0.5 flex items-center gap-1.5">
                <FormCheckbox checked={isMonetization} />
                <span>Monetization of Leave Credits</span>
              </div>
              <div className="mt-1 flex items-center gap-1.5">
                <FormCheckbox checked={isTerminal} />
                <span>Terminal Leave</span>
              </div>
            </div>
          </div>
        </div>

        {/* 6.C & 6.D */}
        <div className="grid grid-cols-[1.16fr_0.84fr] border-b border-black">
          <div className="border-r border-black p-2">
            <p className="text-[8.5px] font-bold">6.C NUMBER OF WORKING DAYS APPLIED FOR</p>
            <div className="mt-1 text-center text-[9.5px] font-bold">
              <span className="inline-block border-b border-black px-4">
                {leave.workingDays} working day{leave.workingDays === 1 ? '' : 's'}
              </span>
            </div>
            <p className="mt-2 text-[8.5px] font-bold">INCLUSIVE DATES</p>
            <div className="mt-1 text-center text-[9.5px] font-bold">
              <span className="inline-block border-b border-black px-4">
                {formatShortDateRange(leave.startDate, leave.endDate)}
              </span>
            </div>
          </div>
          <div className="flex flex-col justify-between p-2">
            <div>
              <p className="text-[8.5px] font-bold">6.D COMMUTATION</p>
              <div className="mt-1 space-y-1 text-[8.3px]">
                <div className="flex items-center gap-1.5">
                  <FormCheckbox checked={leave.commutation !== 'Requested'} />
                  <span>Not Requested</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <FormCheckbox checked={leave.commutation === 'Requested'} />
                  <span>Requested</span>
                </div>
              </div>
            </div>
            <div className="mt-4 px-4 text-center">
              <div className="border-t border-black pt-0.5 text-[8px]">
                (Signature of Applicant)
              </div>
            </div>
          </div>
        </div>

        {/* Section 7 Bar */}
        <div className="border-b border-black bg-slate-200/80 py-0.5 text-center text-[10px] font-bold">
          7. DETAILS OF ACTION ON APPLICATION
        </div>

        {/* 7.A & 7.B */}
        <div className="grid grid-cols-[1.16fr_0.84fr] border-b border-black">
          <div className="flex flex-col justify-between border-r border-black p-2">
            <div>
              <p className="text-[8.5px] font-bold">7.A CERTIFICATION OF LEAVE CREDITS</p>
              <p className="mt-1 text-[8.3px]">
                As of{' '}
                <span className="inline-block min-w-[115px] border-b border-black text-center font-semibold">
                  {leave.creditsAsOf || formatFormDate(leave.dateFiled)}
                </span>
              </p>
              <table className="mt-1.5 w-full border-collapse border border-black text-center text-[8px]">
                <thead>
                  <tr>
                    <th className="w-[38%] border border-black p-1" />
                    <th className="border border-black p-1 font-bold">Vacation Leave</th>
                    <th className="border border-black p-1 font-bold">Sick Leave</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border border-black p-1 text-left">Total Earned</td>
                    <td className="border border-black p-1 font-mono">
                      {vlEarned > 0 || vlLess > 0 ? vlEarned.toFixed(2) : ''}
                    </td>
                    <td className="border border-black p-1 font-mono">
                      {slEarned > 0 || slLess > 0 ? slEarned.toFixed(2) : ''}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-black p-1 text-left">Less this application</td>
                    <td className="border border-black p-1 font-mono">
                      {vlEarned > 0 || vlLess > 0 ? vlLess.toFixed(2) : ''}
                    </td>
                    <td className="border border-black p-1 font-mono">
                      {slEarned > 0 || slLess > 0 ? slLess.toFixed(2) : ''}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-black p-1 text-left">Balance</td>
                    <td className="border border-black p-1 font-mono font-bold">
                      {vlEarned > 0 || vlLess > 0 ? vlBalance.toFixed(2) : ''}
                    </td>
                    <td className="border border-black p-1 font-mono font-bold">
                      {slEarned > 0 || slLess > 0 ? slBalance.toFixed(2) : ''}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="mt-5 text-center">
              <p className="inline-block border-b border-black px-3 text-[9px] font-bold uppercase">
                {hrmoName}
              </p>
              <p className="mt-0.5 text-[8px]">{hrmoTitle}</p>
            </div>
          </div>

          <div className="flex flex-col justify-between p-2">
            <div>
              <p className="text-[8.5px] font-bold">7.B RECOMMENDATION</p>
              <div className="mt-1.5 space-y-1.5 text-[8.3px]">
                <div className="flex items-center gap-1.5">
                  <FormCheckbox checked={approvedForApproval} />
                  <span>For approval</span>
                </div>
                <div>
                  <div className="flex items-baseline gap-1.5">
                    <FormCheckbox checked={isDisapproved} />
                    <span className="shrink-0">For disapproval due to</span>
                    <span className="flex-1 truncate border-b border-black font-semibold">
                      {isDisapproved ? leave.approverRemarks : ''}
                    </span>
                  </div>
                  <div className="mt-3 border-b border-black" />
                  <div className="mt-3 border-b border-black" />
                </div>
              </div>
            </div>
            <div className="mt-5 text-center">
              <p className="inline-block border-b border-black px-3 text-[9px] font-bold uppercase">
                {recommendingName}
              </p>
              <p className="mt-0.5 text-[8px]">{recommendingTitle}</p>
            </div>
          </div>
        </div>

        {/* 7.C, 7.D, and Bottom Superintendent Signatory */}
        <div className="flex flex-1 flex-col justify-between p-2.5">
          <div className="grid grid-cols-[1.16fr_0.84fr] gap-4">
            <div className="text-[8.3px]">
              <p className="text-[8.5px] font-bold">7.C APPROVED FOR:</p>
              <p className="mt-1.5">
                <span className="inline-block min-w-[38px] border-b border-black text-center font-bold">
                  {approvedForApproval && leave.withPay ? leave.workingDays : ''}
                </span>{' '}
                days with pay
              </p>
              <p className="mt-1">
                <span className="inline-block min-w-[38px] border-b border-black text-center font-bold">
                  {approvedForApproval && !leave.withPay ? leave.workingDays : ''}
                </span>{' '}
                days without pay
              </p>
              <p className="mt-1">
                <span className="inline-block min-w-[38px] border-b border-black text-center font-bold" />{' '}
                others (Specify)
              </p>
            </div>
            <div className="text-[8.3px]">
              <p className="text-[8.5px] font-bold">7.D DISAPPROVED DUE TO:</p>
              <div className="mt-1.5 min-h-[14px] border-b border-black font-semibold">
                {isDisapproved ? leave.approverRemarks : ''}
              </div>
              <div className="mt-3.5 border-b border-black" />
              <div className="mt-3.5 border-b border-black" />
            </div>
          </div>

          <div className="mt-6 text-center">
            <p className="inline-block border-b border-black px-4 text-[9.5px] font-bold uppercase">
              {finalApproverName}
            </p>
            <p className="mt-0.5 text-[8.3px]">{finalApproverTitle}</p>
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
  const approvingAuthorityName = (
    travel.approverName ||
    header.certifiedByName ||
    header.approvedByName ||
    'APPROVING AUTHORITY'
  ).toUpperCase();
  const stationName = (
    travel.permanentStation ||
    header.schoolName ||
    travel.department
  ).toUpperCase();

  return (
    <div className="hr-print-sheet mx-auto flex min-h-[1060px] w-full max-w-[780px] flex-col justify-between bg-white px-7 py-5 font-serif text-[11px] leading-[1.35] text-black print:px-4 print:py-2">
      <div className="w-full">
        <DepEdTagalogLetterhead header={header} />

        <div className="mt-3 mb-2 text-[11px]">
          <span>No. </span>
          <span className="font-bold underline">{travel.controlNo}</span>
        </div>

        <h2 className="mb-3.5 text-center text-[14.5px] font-bold tracking-wide uppercase underline underline-offset-2">
          TRAVEL AUTHORITY FOR OFFICIAL TRAVEL
        </h2>

        <table className="w-full border-collapse border border-black text-[11px]">
          <tbody>
            <tr>
              <td className="w-[29%] border border-black px-2 py-1.5 align-top font-bold">
                NAME
              </td>
              <td className="border border-black px-2 py-1.5 align-top">
                <div>{travel.employeeName}</div>
                {travel.accompanyingPersonnel?.length > 0 && (
                  <div className="mt-0.5 text-[9.5px] italic text-black/80">
                    With: {travel.accompanyingPersonnel.map((p) => p.name).join(', ')}
                  </div>
                )}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2 py-1.5 align-top font-bold">
                Position/Designation
              </td>
              <td className="border border-black px-2 py-1.5 align-top">
                {travel.positionTitle || '—'}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2 py-1.5 align-top font-bold">
                Permanent Station
              </td>
              <td className="border border-black px-2 py-1.5 align-top uppercase">
                {stationName}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2 py-1.5 align-top">
                <div className="font-bold">Purpose of Travel</div>
                <div className="italic leading-tight">(must be supported by attachments)</div>
              </td>
              <td className="border border-black px-2 py-1.5 align-top">
                {travel.purpose}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2 py-1.5 align-top font-bold">
                Host/Sponsor of Activity
              </td>
              <td className="border border-black px-2 py-1.5 align-top">
                {travel.hostOfActivity || '—'}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2 py-1.5 align-top font-bold">
                Inclusive Dates
              </td>
              <td className="border border-black px-2 py-1.5 align-top">
                {formatShortDateRange(travel.startDate, travel.endDate)}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2 py-1.5 align-top font-bold">
                Destination
              </td>
              <td className="border border-black px-2 py-1.5 align-top">
                {travel.destination}
                {travel.venue ? `, ${travel.venue}` : ''}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2 py-1.5 align-top font-bold">
                Fund Source
              </td>
              <td className="border border-black px-2 py-1.5 align-top">
                {travel.fundSource}
                {travel.estimatedExpense > 0 ? ` (${formatPeso(travel.estimatedExpense)})` : ''}
              </td>
            </tr>

            {/* Attestation box */}
            <tr>
              <td colSpan={2} className="border border-black px-3 pt-2.5 pb-3">
                <p className="pl-7 text-[10.5px] italic leading-snug">
                  I hereby attest that the information in this form and in the supporting document attached hereto are true and correct.
                </p>
                <div className="mt-7 grid grid-cols-[1.45fr_0.9fr] items-end gap-8 px-4 text-center text-[10px]">
                  <div>
                    <div className="font-bold uppercase">
                      <span className="inline-block border-b border-black px-3">
                        {travel.employeeName}
                      </span>
                    </div>
                    <div className="mt-0.5">Name and Signature of Requesting Employee</div>
                  </div>
                  <div>
                    <div className="font-bold">
                      <span className="inline-block border-b border-black px-3">
                        {formatShortMonthDate(travel.dateFiled)}
                      </span>
                    </div>
                    <div className="mt-0.5">Date</div>
                  </div>
                </div>
              </td>
            </tr>

            {/* Recommending certification box */}
            <tr>
              <td colSpan={2} className="border border-black px-3 pt-2.5 pb-3">
                <p className="pl-7 text-[10.5px] italic leading-snug">
                  This is to certify that the trip of the requesting employee satisfies all the minimum conditions for authorized travel and that alternatives to travel are insufficient for purpose stated herein.
                </p>
                <div className="mt-9 grid grid-cols-[1.45fr_0.9fr] items-end gap-8 px-4 text-center text-[10px]">
                  <div>
                    <div className="mx-auto min-h-[16px] w-[88%] border-b border-black font-bold uppercase">
                      {travel.recommendingAuthority || ''}
                    </div>
                    <div className="mt-0.5">Name and Signature of Recommending Authority</div>
                  </div>
                  <div>
                    <div className="mx-auto min-h-[16px] w-[85%] border-b border-black font-bold">
                      {travel.recommendedAt ? formatShortMonthDate(travel.recommendedAt) : ''}
                    </div>
                    <div className="mt-0.5">Date</div>
                  </div>
                </div>
              </td>
            </tr>

            {/* Approved box */}
            <tr>
              <td colSpan={2} className="border border-black px-3 pt-2.5 pb-3.5">
                <div className="text-[10.5px] font-bold italic">
                  {isDisapproved ? 'DISAPPROVED:' : 'APPROVED:'}
                </div>
                {isDisapproved && travel.approverRemarks && (
                  <p className="mt-1 text-[9.5px] italic">
                    Remarks: {travel.approverRemarks}
                  </p>
                )}
                <div className="mt-8 grid grid-cols-[1.45fr_0.9fr] items-end gap-8 px-4 text-center text-[10px]">
                  <div>
                    <div className="font-bold uppercase">
                      <span className="inline-block border-b border-black px-3">
                        {approvingAuthorityName}
                      </span>
                    </div>
                    <div className="mt-0.5">Name and Signature of Approving Authority</div>
                  </div>
                  <div>
                    <div className="mx-auto min-h-[16px] w-[85%] border-b border-black font-bold">
                      {(isApproved || isDisapproved) && travel.decidedAt
                        ? formatShortMonthDate(travel.decidedAt)
                        : ''}
                    </div>
                    <div className="mt-0.5">Date</div>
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
  const stationName = (
    locator.permanentStation ||
    header.schoolName ||
    locator.department
  ).toUpperCase();
  const approvingName = (
    locator.approverName ||
    header.certifiedByName ||
    header.approvedByName ||
    'SCHOOL HEAD'
  ).toUpperCase();
  const approvingTitle =
    header.certifiedByTitle || header.approvedByTitle || 'Secondary School Principal II';

  const isOfficialBusiness = locator.locatorType === 'On Official Business';
  const isOfficialTime = locator.locatorType === 'On Official Time';
  const isPersonal = locator.locatorType === 'Personal';

  return (
    <div className="hr-print-sheet mx-auto flex min-h-[1060px] w-full max-w-[780px] flex-col justify-between bg-white px-7 py-5 font-serif text-[11px] leading-[1.35] text-black print:px-4 print:py-2">
      <div className="w-full">
        <DepEdTagalogLetterhead header={header} />

        <div className="mt-3 mb-2 text-[11px] font-bold">
          <span>No. </span>
          <span>{locator.controlNo}</span>
        </div>

        <h2 className="mb-3.5 text-center text-[14.5px] font-bold tracking-wide uppercase underline underline-offset-2">
          LOCATOR SLIP
        </h2>

        <table className="w-full border-collapse border border-black text-[11px]">
          <tbody>
            <tr>
              <td className="w-[29%] border border-black px-2 py-1.5 align-top font-bold">
                NAME
              </td>
              <td className="border border-black px-2 py-1.5 align-top">
                {locator.employeeName}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2 py-1.5 align-top font-bold">
                Position/Designation
              </td>
              <td className="border border-black px-2 py-1.5 align-top">
                {locator.positionTitle || '—'}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2 py-1.5 align-top font-bold">
                Permanent Station
              </td>
              <td className="border border-black px-2 py-1.5 align-top uppercase">
                {stationName}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2 py-1.5 align-top">
                <div className="font-bold">Purpose of Travel</div>
                <div className="italic leading-tight">(must be supported by attachments)</div>
              </td>
              <td className="border border-black px-2 py-1.5 align-top">
                {locator.purpose}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2 py-1.5 align-top font-bold">
                Please Check
              </td>
              <td className="border border-black px-2 py-1.5 align-top">
                <div className="flex flex-wrap items-center gap-x-8 gap-y-1">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="font-mono font-bold">
                      [{isOfficialBusiness ? '✓' : '\u00A0\u00A0\u00A0'}]
                    </span>
                    <span>Official Business</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="font-mono font-bold">
                      [{isOfficialTime ? '✓' : '\u00A0\u00A0\u00A0'}]
                    </span>
                    <span>Official Time</span>
                  </span>
                  {isPersonal && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="font-mono font-bold">[✓]</span>
                      <span>Personal</span>
                    </span>
                  )}
                </div>
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2 py-1.5 align-top font-bold">
                Date &amp; Time
              </td>
              <td className="border border-black px-2 py-1.5 align-top">
                {formatShortMonthDate(locator.locatorDate)}
                {locator.timeRange ? ` (${locator.timeRange})` : ''}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-2 py-1.5 align-top font-bold">
                Destination
              </td>
              <td className="border border-black px-2 py-1.5 align-top">
                {locator.destination}
              </td>
            </tr>
            <tr>
              <td colSpan={2} className="border border-black p-0">
                <div className="grid grid-cols-2">
                  <div className="border-r border-black px-4 pt-12 pb-3 text-center text-[10.5px]">
                    <div className="mx-auto w-[78%] border-b border-black" />
                    <div className="mt-1">Signature of Requesting Party</div>
                  </div>
                  <div className="px-4 pt-10 pb-3 text-center text-[10.5px]">
                    <div className="font-bold uppercase">
                      <span className="inline-block border-b border-black px-2">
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
        <div className="mt-6 border border-black px-5 pt-4 pb-5 text-[11px]">
          <h3 className="text-center text-[12px] font-bold uppercase underline underline-offset-2">
            CERTIFICATION
          </h3>
          <p className="mt-3">To the concerned:</p>
          <p className="mt-2.5 indent-10 leading-relaxed">
            This is to certify that the above-named DepEd official/personnel has visited or appeared in this office/place for the purpose and during the date and time stated above.
          </p>

          <div className="mt-6 ml-auto w-[68%] space-y-2.5 text-[10.5px]">
            <div className="flex items-end gap-1.5">
              <span className="shrink-0">Name and Signature:</span>
              <span className="flex-1 border-b border-black" />
            </div>
            <div className="flex items-end gap-1.5">
              <span className="shrink-0">Position/Designation:</span>
              <span className="flex-1 border-b border-black" />
            </div>
            <div className="flex items-end gap-1.5">
              <span className="shrink-0">Office:</span>
              <span className="flex-1 border-b border-black" />
            </div>
            <div className="flex items-end gap-1.5">
              <span className="shrink-0">Contact Number:</span>
              <span className="flex-1 border-b border-black" />
            </div>
          </div>
        </div>
      </div>

      <DepEdOfficialFooter header={header} />
    </div>
  );
}

function CertificateSheet({
  request,
  header,
  employeeCompensation,
}: {
  request: HrDocumentRequest;
  header: SchoolHeaderInfo;
  employeeCompensation?: { basicMonthlySalary: number; peraAca: number };
}) {
  const docTitle =
    request.docType === 'Others' && request.otherDocType.trim()
      ? request.otherDocType.trim().toUpperCase()
      : request.docType.toUpperCase();
  const schoolName = header.schoolName || request.department || 'DepEd School';
  const issuedDate = formatShortMonthDate(
    (request.processedAt || request.createdAt || new Date().toISOString()).slice(0, 10)
  );
  const firstDayText = request.firstDayOfService
    ? formatShortMonthDate(request.firstDayOfService)
    : 'the date recorded in the school 201 file';

  const basicMonthly = Math.max(0, Number(employeeCompensation?.basicMonthlySalary) || 0);
  const peraAca = Math.max(0, Number(employeeCompensation?.peraAca) || 0);
  const monthlyGross = basicMonthly + peraAca;
  const annualGross = monthlyGross * 12;

  const hrmoName = (header.hrmoName || header.preparedByName || 'ADMINISTRATIVE OFFICER').toUpperCase();
  const hrmoTitle = header.hrmoTitle || header.preparedByTitle || 'Administrative Officer IV - HRMO';
  const headName = (header.certifiedByName || header.approvedByName || 'SCHOOL HEAD').toUpperCase();
  const headTitle = header.certifiedByTitle || header.approvedByTitle || 'Secondary School Principal';

  return (
    <div className="hr-print-sheet mx-auto flex min-h-[1060px] w-full max-w-[780px] flex-col justify-between bg-white px-8 py-6 font-serif text-[12px] leading-[1.65] text-black print:px-5 print:py-3">
      <div className="w-full">
        <DepEdTagalogLetterhead header={header} />

        <div className="mt-4 flex items-center justify-between text-[11px]">
          <div>
            <span>Ref. No. </span>
            <span className="font-bold">{request.controlNo}</span>
          </div>
          <div>
            <span>Date Issued: </span>
            <span className="font-bold">{issuedDate}</span>
          </div>
        </div>

        <h2 className="mt-7 mb-7 text-center text-[16px] font-bold tracking-wider uppercase underline underline-offset-4">
          {docTitle}
        </h2>

        <p className="mb-5 font-bold tracking-wide">TO WHOM IT MAY CONCERN:</p>

        {request.docType === 'Certificate of First Day of Service' ? (
          <p className="indent-10 text-justify">
            This is to certify that{' '}
            <span className="font-bold uppercase">{request.employeeName}</span>
            {request.empNo ? ` (Employee No. ${request.empNo})` : ''}, holding the position of{' '}
            <span className="font-bold">{request.positionTitle || 'DepEd Personnel'}</span>{' '}
            assigned at <span className="font-bold uppercase">{schoolName}</span>, officially
            reported for duty and rendered first day of service on{' '}
            <span className="font-bold">{firstDayText}</span>, per school attendance and personnel
            records on file.
          </p>
        ) : request.docType === 'Certificate of Employment With Compensation' ? (
          <>
            <p className="indent-10 text-justify">
              This is to certify that{' '}
              <span className="font-bold uppercase">{request.employeeName}</span>
              {request.empNo ? ` (Employee No. ${request.empNo})` : ''} is a bonafide personnel of
              the Department of Education assigned at{' '}
              <span className="font-bold uppercase">{schoolName}</span>, holding the position of{' '}
              <span className="font-bold">{request.positionTitle || 'DepEd Personnel'}</span>
              {request.firstDayOfService ? ` since ${firstDayText}` : ''}, receiving the following
              monthly and annualized compensation:
            </p>
            <table className="mx-auto my-6 w-[84%] border-collapse border border-black text-[11px]">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-black px-3 py-1.5 text-left font-bold">
                    Compensation Component
                  </th>
                  <th className="border border-black px-3 py-1.5 text-right font-bold">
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
          <p className="indent-10 text-justify">
            This is to certify that{' '}
            <span className="font-bold uppercase">{request.employeeName}</span>
            {request.empNo ? ` (Employee No. ${request.empNo})` : ''} is presently employed at{' '}
            <span className="font-bold uppercase">{schoolName}</span> as{' '}
            <span className="font-bold">{request.positionTitle || 'DepEd Personnel'}</span>
            {request.firstDayOfService ? `, with First Day of Service on ${firstDayText}` : ''},
            in active status based on official school 201 and HR records.
          </p>
        )}

        <p className="mt-5 indent-10 text-justify">
          This certification is issued upon the request of the above-named personnel for{' '}
          <span className="font-semibold">
            {request.purpose || 'official reference and documentation purposes'}
          </span>
          .
        </p>

        <p className="mt-5 indent-10 text-justify">
          Issued this <span className="font-semibold">{issuedDate}</span> at{' '}
          <span className="font-semibold uppercase">{schoolName}</span>.
        </p>

        <div className="mt-14 grid grid-cols-2 gap-10 px-2 text-center text-[11px]">
          <div>
            <p className="mb-9 text-left text-[10px] italic">Verified / Prepared by:</p>
            <p className="inline-block border-b border-black px-4 font-bold uppercase">
              {hrmoName}
            </p>
            <p className="mt-0.5 text-[10px]">{hrmoTitle}</p>
          </div>
          <div>
            <p className="mb-9 text-left text-[10px] italic">Certified Correct / Approved:</p>
            <p className="inline-block border-b border-black px-4 font-bold uppercase">
              {headName}
            </p>
            <p className="mt-0.5 text-[10px]">{headTitle}</p>
          </div>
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
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-500"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Official Form
            </button>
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
          <div className="relative mx-auto max-w-[780px] rounded-lg shadow-2xl print:max-w-none print:rounded-none print:shadow-none">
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
