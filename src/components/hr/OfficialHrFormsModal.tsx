import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Lock, Printer, X } from 'lucide-react';
import { DEPED_SEAL_SRC } from '../../utils/depedSeal';
import {
  CS_FORM6_LEAVE_OPTIONS,
  formatPeso,
  formatShortDateRange,
  hasOfficialTrackingNumber,
  isApprovedForOfficialForm,
  matchCsForm6LeaveOption,
  splitFullNameParts,
} from '../../utils/hrRules';
import type {
  HrLeaveApplication,
  HrLocatorSlip,
  HrTravelAuthority,
  SchoolHeaderInfo,
} from '../../types/hr';

export type OfficialHrFormRecord =
  | { kind: 'leave'; data: HrLeaveApplication }
  | { kind: 'travel'; data: HrTravelAuthority }
  | { kind: 'locator'; data: HrLocatorSlip };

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

function DepEdLetterhead({ header }: { header: SchoolHeaderInfo }) {
  const regionText = (header.regionDivision || 'REGION V - BICOL').toUpperCase();
  const divisionText = (
    header.divisionHeaderLine || 'SCHOOLS DIVISION OFFICE'
  ).toUpperCase();
  const schoolText = (header.schoolName || 'SCHOOL NAME').toUpperCase();
  const addressText = (header.schoolAddress || '').toUpperCase();

  return (
    <div className="mb-3 text-center text-black">
      <div className="mb-1 flex justify-center">
        <img src={DEPED_SEAL_SRC} alt="DepEd Official Seal" className="h-14 w-14 object-contain" />
      </div>
      <p className="font-serif text-[11px] leading-tight tracking-wide">
        Republic of the Philippines
      </p>
      <p className="font-serif text-[15px] font-bold leading-tight">
        Department of Education
      </p>
      <p className="text-[9.5px] font-medium uppercase tracking-wide">{regionText}</p>
      <p className="text-[9.5px] font-bold uppercase tracking-wide">{divisionText}</p>
      <p className="mt-0.5 text-[10.5px] font-bold uppercase">{schoolText}</p>
      {addressText && <p className="text-[8.5px] uppercase">{addressText}</p>}
      <div className="mt-2 border-b-[2px] border-black" />
    </div>
  );
}

function DepEdFooter({ header }: { header: SchoolHeaderInfo }) {
  if (!header.schoolEmail && !header.schoolPhone && !header.schoolFacebook && !header.schoolMotto) {
    return null;
  }
  return (
    <div className="mt-5 border-t border-black pt-2 text-[8px] text-black">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="italic">{header.schoolMotto || ''}</div>
        <div className="space-y-0.5 text-right">
          {header.schoolEmail && (
            <p>
              <span className="font-bold">Email:</span> {header.schoolEmail}
            </p>
          )}
          {header.schoolPhone && (
            <p>
              <span className="font-bold">Contact:</span> {header.schoolPhone}
            </p>
          )}
          {header.schoolFacebook && (
            <p>
              <span className="font-bold">Facebook:</span> {header.schoolFacebook}
            </p>
          )}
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

  return (
    <div className="hr-print-sheet mx-auto w-full max-w-[780px] bg-white p-6 font-sans text-[10px] leading-tight text-black">
      <div className="mb-1 text-[8.5px] italic leading-tight">
        <p className="font-bold not-italic">Civil Service Form No. 6</p>
        <p>Revised 2020</p>
      </div>

      <div className="mb-2 grid grid-cols-[90px_1fr_140px] items-center gap-2">
        <div className="flex justify-center">
          <img src={DEPED_SEAL_SRC} alt="DepEd Seal" className="h-12 w-12 object-contain" />
        </div>
        <div className="text-center">
          <p className="font-serif text-[11px]">Republic of the Philippines</p>
          <p className="font-serif text-[14px] font-bold">Department of Education</p>
          <p className="text-[9.5px]">{header.regionDivision || 'Region V'}</p>
          <p className="text-[9.5px] font-bold uppercase">
            {header.divisionHeaderLine || 'SCHOOLS DIVISION OFFICE'}
          </p>
        </div>
        <div className="border border-dashed border-black px-2 py-2 text-center text-[8px]">
          <p className="font-bold">Stamp of Date of Receipt</p>
          <p className="mt-1 font-mono text-[8.5px] font-semibold">
            {formatFormDate(leave.dateFiled)}
          </p>
          <p className="mt-0.5 font-mono text-[8px]">{leave.controlNo}</p>
        </div>
      </div>

      <h2 className="mb-2 text-center text-[14px] font-bold tracking-wide">
        APPLICATION FOR LEAVE
      </h2>

      <div className="border-[1.5px] border-black">
        <div className="grid grid-cols-[0.95fr_1.45fr] border-b border-black">
          <div className="border-r border-black p-1.5">
            <p className="text-[8.5px] font-semibold">1. OFFICE/DEPARTMENT</p>
            <p className="mt-1 text-[10px] font-semibold uppercase">
              {header.schoolName || leave.department}
            </p>
          </div>
          <div className="p-1.5">
            <div className="grid grid-cols-4 text-[8.5px] font-semibold">
              <span>2. NAME :</span>
              <span>(Last)</span>
              <span>(First)</span>
              <span>(Middle)</span>
            </div>
            <div className="mt-1 grid grid-cols-4 text-[10px] font-bold uppercase">
              <span />
              <span>{nameParts.last}</span>
              <span>{nameParts.first}</span>
              <span>{nameParts.middle}</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-[0.95fr_1.45fr] border-b-[2px] border-black">
          <div className="flex items-baseline gap-1 border-r border-black p-1.5">
            <span className="shrink-0 text-[8.5px] font-semibold">3. DATE OF FILING</span>
            <span className="flex-1 border-b border-black text-center font-semibold">
              {formatFormDate(leave.dateFiled)}
            </span>
          </div>
          <div className="grid grid-cols-[1.2fr_0.9fr] gap-2 p-1.5">
            <div className="flex items-baseline gap-1">
              <span className="shrink-0 text-[8.5px] font-semibold">4. POSITION</span>
              <span className="flex-1 truncate border-b border-black text-center font-semibold">
                {leave.positionTitle || '—'}
              </span>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="shrink-0 text-[8.5px] font-semibold">5. SALARY</span>
              <span className="flex-1 border-b border-black text-center font-semibold">
                {leave.monthlySalary > 0 ? formatPeso(leave.monthlySalary) : '—'}
              </span>
            </div>
          </div>
        </div>

        <div className="border-b-[2px] border-black py-0.5 text-center text-[10.5px] font-bold">
          6. DETAILS OF APPLICATION
        </div>

        <div className="grid grid-cols-[1.18fr_0.82fr] border-b border-black">
          <div className="border-r border-black p-2">
            <p className="mb-1.5 text-[9px] font-bold">6.A TYPE OF LEAVE TO BE AVAILED OF</p>
            <div className="space-y-[3px]">
              {CS_FORM6_LEAVE_OPTIONS.map((opt) => {
                const checked = matchedOption === opt.id;
                return (
                  <div key={opt.id} className="flex items-start gap-1.5 text-[8.7px] leading-tight">
                    <span className="mt-[0.5px] font-mono text-[10px] leading-none">
                      {checked ? '☑' : '☐'}
                    </span>
                    <span>
                      <span className={checked ? 'font-bold' : ''}>{opt.checkboxLabel}</span>{' '}
                      <span className="text-[7.5px]">{opt.legalBasis}</span>
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="mt-2.5 text-[8.7px]">
              <p className="italic">Others:</p>
              <div className="min-h-[14px] border-b border-black pt-0.5 font-semibold">
                {matchedOption === 'others' ? leave.leaveTypeLabel : ''}
              </div>
            </div>
          </div>

          <div className="space-y-1.5 p-2 text-[8.7px]">
            <p className="text-[9px] font-bold">6.B DETAILS OF LEAVE</p>
            <div>
              <p className="italic">In case of Vacation/Special Privilege Leave:</p>
              <div className="mt-0.5 flex items-baseline gap-1">
                <span className="font-mono">{isWithinPh ? '☑' : '☐'}</span>
                <span className="shrink-0">Within the Philippines</span>
                <span className="flex-1 truncate border-b border-black text-center font-semibold">
                  {isWithinPh ? leave.locationDetail : ''}
                </span>
              </div>
              <div className="mt-0.5 flex items-baseline gap-1">
                <span className="font-mono">{isAbroad ? '☑' : '☐'}</span>
                <span className="shrink-0">Abroad (Specify)</span>
                <span className="flex-1 truncate border-b border-black text-center font-semibold">
                  {isAbroad ? leave.locationDetail : ''}
                </span>
              </div>
            </div>
            <div>
              <p className="italic">In case of Sick Leave:</p>
              <div className="mt-0.5 flex items-baseline gap-1">
                <span className="font-mono">{isInHospital ? '☑' : '☐'}</span>
                <span className="shrink-0">In Hospital (Specify Illness)</span>
                <span className="flex-1 truncate border-b border-black text-center font-semibold">
                  {isInHospital ? leave.sickIllness || leave.reason : ''}
                </span>
              </div>
              <div className="mt-0.5 flex items-baseline gap-1">
                <span className="font-mono">{isOutPatient ? '☑' : '☐'}</span>
                <span className="shrink-0">Out Patient (Specify Illness)</span>
                <span className="flex-1 truncate border-b border-black text-center font-semibold">
                  {isOutPatient ? leave.sickIllness || leave.reason : ''}
                </span>
              </div>
            </div>
            <div>
              <p className="italic">In case of Study Leave:</p>
              <div className="mt-0.5 flex items-center gap-1">
                <span className="font-mono">{isMasters ? '☑' : '☐'}</span>
                <span>Completion of Master&apos;s Degree</span>
              </div>
              <div className="mt-0.5 flex items-center gap-1">
                <span className="font-mono">{isBarReview ? '☑' : '☐'}</span>
                <span>BAR/Board Examination Review</span>
              </div>
            </div>
            <div>
              <p className="italic">Other purpose:</p>
              <div className="mt-0.5 flex items-center gap-1">
                <span className="font-mono">{isMonetization ? '☑' : '☐'}</span>
                <span>Monetization of Leave Credits</span>
              </div>
              <div className="mt-0.5 flex items-center gap-1">
                <span className="font-mono">{isTerminal ? '☑' : '☐'}</span>
                <span>Terminal Leave</span>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-[1.18fr_0.82fr] border-b-[2px] border-black">
          <div className="border-r border-black p-2">
            <p className="text-[9px] font-bold">6.C NUMBER OF WORKING DAYS APPLIED FOR</p>
            <div className="mt-1.5 border-b border-black text-center text-[10px] font-bold">
              {leave.workingDays} working day{leave.workingDays === 1 ? '' : 's'}
            </div>
            <p className="mt-2 text-[8.5px] font-semibold">INCLUSIVE DATES</p>
            <div className="mt-1 border-b border-black text-center text-[10px] font-semibold">
              {formatShortDateRange(leave.startDate, leave.endDate)}
            </div>
          </div>
          <div className="p-2">
            <p className="text-[9px] font-bold">6.D COMMUTATION</p>
            <div className="mt-1.5 space-y-1 text-[8.7px]">
              <div className="flex items-center gap-1.5">
                <span className="font-mono">
                  {leave.commutation !== 'Requested' ? '☑' : '☐'}
                </span>
                <span>Not Requested</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="font-mono">
                  {leave.commutation === 'Requested' ? '☑' : '☐'}
                </span>
                <span>Requested</span>
              </div>
            </div>
            <div className="mt-5 border-t border-black pt-0.5 text-center text-[8px]">
              (Signature of Applicant)
            </div>
          </div>
        </div>

        <div className="border-b-[2px] border-black py-0.5 text-center text-[10.5px] font-bold">
          7. DETAILS OF ACTION ON APPLICATION
        </div>

        <div className="grid grid-cols-[1.18fr_0.82fr] border-b border-black">
          <div className="border-r border-black p-2">
            <p className="text-[9px] font-bold">7.A CERTIFICATION OF LEAVE CREDITS</p>
            <p className="mt-1 text-[8.5px]">
              As of{' '}
              <span className="inline-block min-w-[100px] border-b border-black text-center font-semibold">
                {leave.creditsAsOf || formatFormDate(leave.dateFiled)}
              </span>
            </p>
            <table className="mt-2 w-full border-collapse border border-black text-center text-[8.5px]">
              <thead>
                <tr>
                  <th className="border border-black p-1" />
                  <th className="border border-black p-1">Vacation Leave</th>
                  <th className="border border-black p-1">Sick Leave</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-black p-1 text-left">Total Earned</td>
                  <td className="border border-black p-1 font-mono">{vlEarned.toFixed(2)}</td>
                  <td className="border border-black p-1 font-mono">{slEarned.toFixed(2)}</td>
                </tr>
                <tr>
                  <td className="border border-black p-1 text-left">Less this application</td>
                  <td className="border border-black p-1 font-mono">{vlLess.toFixed(2)}</td>
                  <td className="border border-black p-1 font-mono">{slLess.toFixed(2)}</td>
                </tr>
                <tr>
                  <td className="border border-black p-1 text-left font-bold">Balance</td>
                  <td className="border border-black p-1 font-mono font-bold">
                    {vlBalance.toFixed(2)}
                  </td>
                  <td className="border border-black p-1 font-mono font-bold">
                    {slBalance.toFixed(2)}
                  </td>
                </tr>
              </tbody>
            </table>
            <div className="mt-5 text-center">
              <p className="border-b border-black px-2 text-[9.5px] font-bold uppercase">
                {header.hrmoName || header.certifiedByName || 'ADMINISTRATIVE OFFICER'}
              </p>
              <p className="mt-0.5 text-[8px]">
                {header.hrmoTitle || 'Authorized Personnel / HRMO'}
              </p>
            </div>
          </div>

          <div className="p-2">
            <p className="text-[9px] font-bold">7.B RECOMMENDATION</p>
            <div className="mt-2 space-y-1.5 text-[8.7px]">
              <div className="flex items-center gap-1.5">
                <span className="font-mono">{approvedForApproval ? '☑' : '☐'}</span>
                <span>For approval</span>
              </div>
              <div className="flex items-start gap-1.5">
                <span className="font-mono">{isDisapproved ? '☑' : '☐'}</span>
                <span className="flex-1">
                  For disapproval due to{' '}
                  <span className="inline-block min-w-[120px] border-b border-black font-semibold">
                    {isDisapproved ? leave.approverRemarks : ''}
                  </span>
                </span>
              </div>
            </div>
            <div className="mt-10 text-center">
              <p className="border-b border-black px-2 text-[9.5px] font-bold uppercase">
                {leave.endorsedBy || header.certifiedByName || 'RECOMMENDING OFFICER'}
              </p>
              <p className="mt-0.5 text-[8px]">(Authorized Officer)</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 p-2">
          <div>
            <p className="text-[9px] font-bold">7.C APPROVED FOR:</p>
            <p className="mt-1.5 text-[8.7px]">
              <span className="inline-block min-w-[36px] border-b border-black text-center font-bold">
                {approvedForApproval && leave.withPay ? leave.workingDays : ''}
              </span>{' '}
              days with pay
            </p>
            <p className="mt-1 text-[8.7px]">
              <span className="inline-block min-w-[36px] border-b border-black text-center font-bold">
                {approvedForApproval && !leave.withPay ? leave.workingDays : ''}
              </span>{' '}
              days without pay
            </p>
          </div>
          <div>
            <p className="text-[9px] font-bold">7.D DISAPPROVED DUE TO:</p>
            <div className="mt-1.5 min-h-[34px] border-b border-black text-[8.7px] font-semibold">
              {isDisapproved ? leave.approverRemarks : ''}
            </div>
          </div>
          <div className="col-span-2 mt-7 text-center">
            <p className="mx-auto max-w-[280px] border-b border-black text-[10px] font-bold uppercase">
              {leave.approverName || header.approvedByName || 'SCHOOL HEAD'}
            </p>
            <p className="mt-0.5 text-[8.5px]">
              {header.approvedByTitle || 'School Principal / Authorized Official'}
            </p>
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
  const approved = isApprovedForOfficialForm(travel.status);
  return (
    <div className="hr-print-sheet mx-auto w-full max-w-[780px] bg-white p-8 font-serif text-[11px] leading-relaxed text-black">
      <DepEdLetterhead header={header} />
      <div className="mb-4 flex items-center justify-between text-[10px]">
        <span className="font-mono font-bold">Tracking No.: {travel.controlNo}</span>
        <span>Date: {formatFormDate(travel.dateFiled)}</span>
      </div>
      <h2 className="mb-5 text-center text-[15px] font-bold uppercase tracking-wider">
        Authority to Travel
      </h2>
      <p className="mb-4 text-justify">
        This certifies that the following personnel of{' '}
        <strong>{header.schoolName || travel.department}</strong> is hereby authorized to travel on{' '}
        <strong>{travel.travelType}</strong> basis under the following terms and details:
      </p>

      <table className="mb-5 w-full border-collapse border border-black text-[10.5px]">
        <tbody>
          <tr>
            <td className="w-[34%] border border-black px-3 py-1.5 font-bold">Name of Personnel</td>
            <td className="border border-black px-3 py-1.5 font-bold uppercase">
              {travel.employeeName}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-1.5 font-bold">Position / Designation</td>
            <td className="border border-black px-3 py-1.5">{travel.positionTitle || '—'}</td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-1.5 font-bold">Permanent Station</td>
            <td className="border border-black px-3 py-1.5">
              {travel.permanentStation || header.schoolName || travel.department}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-1.5 font-bold">Scope of Travel</td>
            <td className="border border-black px-3 py-1.5">{travel.travelScope}</td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-1.5 font-bold">Purpose of Travel</td>
            <td className="border border-black px-3 py-1.5">{travel.purpose}</td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-1.5 font-bold">Host of Activity</td>
            <td className="border border-black px-3 py-1.5">{travel.hostOfActivity || '—'}</td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-1.5 font-bold">Destination / Venue</td>
            <td className="border border-black px-3 py-1.5">
              {travel.destination}
              {travel.venue ? ` — ${travel.venue}` : ''}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-1.5 font-bold">Inclusive Dates</td>
            <td className="border border-black px-3 py-1.5 font-semibold">
              {formatShortDateRange(travel.startDate, travel.endDate)} ({travel.estimatedDays} day
              {travel.estimatedDays === 1 ? '' : 's'})
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-1.5 font-bold">Source of Fund</td>
            <td className="border border-black px-3 py-1.5">
              {travel.fundSource}
              {travel.estimatedExpense > 0 ? ` (Est. ${formatPeso(travel.estimatedExpense)})` : ''}
            </td>
          </tr>
          {travel.memoReference && (
            <tr>
              <td className="border border-black px-3 py-1.5 font-bold">Reference Memorandum</td>
              <td className="border border-black px-3 py-1.5">{travel.memoReference}</td>
            </tr>
          )}
        </tbody>
      </table>

      <p className="mb-8 text-justify text-[10px]">
        Upon completion of this official travel, the concerned personnel shall submit a Certificate
        of Appearance and Travel Report as required by DepEd policy.
      </p>

      <div className="grid grid-cols-2 gap-10 pt-4 text-center">
        <div>
          <p className="mb-8 text-left text-[9.5px] font-bold">Recommending Approval:</p>
          <p className="border-b border-black pb-0.5 text-[10.5px] font-bold uppercase">
            {travel.recommendingAuthority || header.hrmoName || header.certifiedByName || '—'}
          </p>
          <p className="mt-0.5 text-[9px]">{header.hrmoTitle || 'Administrative Officer'}</p>
        </div>
        <div>
          <p className="mb-8 text-left text-[9.5px] font-bold">
            {approved ? 'APPROVED:' : 'ACTION:'}
          </p>
          <p className="border-b border-black pb-0.5 text-[10.5px] font-bold uppercase">
            {travel.approverName || header.approvedByName || 'SCHOOL HEAD'}
          </p>
          <p className="mt-0.5 text-[9px]">{header.approvedByTitle || 'School Principal'}</p>
        </div>
      </div>

      <DepEdFooter header={header} />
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
  return (
    <div className="hr-print-sheet mx-auto w-full max-w-[780px] bg-white p-8 font-serif text-[11px] leading-relaxed text-black">
      <DepEdLetterhead header={header} />
      <div className="mb-3 flex items-center justify-between text-[10px]">
        <span className="font-mono font-bold">Tracking No.: {locator.controlNo}</span>
        <span>Date Filed: {formatFormDate(locator.dateFiled)}</span>
      </div>
      <h2 className="mb-5 text-center text-[15px] font-bold uppercase tracking-wider">
        Locator Slip
      </h2>

      <div className="space-y-2.5 border-[1.5px] border-black p-5 text-[10.5px]">
        <div className="grid grid-cols-[170px_1fr] gap-2">
          <span className="font-bold">Name of Employee:</span>
          <span className="border-b border-black font-bold uppercase">{locator.employeeName}</span>
        </div>
        <div className="grid grid-cols-[170px_1fr] gap-2">
          <span className="font-bold">Position / Department:</span>
          <span className="border-b border-black">
            {locator.positionTitle || '—'} · {locator.department}
          </span>
        </div>
        <div className="grid grid-cols-[170px_1fr] gap-2">
          <span className="font-bold">Permanent Station:</span>
          <span className="border-b border-black">
            {locator.permanentStation || header.schoolName || locator.department}
          </span>
        </div>
        <div className="grid grid-cols-[170px_1fr] gap-2">
          <span className="font-bold">Date of Travel / Departure:</span>
          <span className="border-b border-black font-semibold">
            {formatFormDate(locator.locatorDate)}
          </span>
        </div>
        <div className="grid grid-cols-[170px_1fr] gap-2">
          <span className="font-bold">Time / Duration:</span>
          <span className="border-b border-black">{locator.timeRange || 'Whole Day'}</span>
        </div>
        <div className="grid grid-cols-[170px_1fr] gap-2">
          <span className="font-bold">Nature of Trip:</span>
          <div className="flex flex-wrap gap-4">
            {(['On Official Business', 'On Official Time', 'Personal'] as const).map((t) => (
              <span key={t} className="inline-flex items-center gap-1">
                <span className="font-mono">{locator.locatorType === t ? '☑' : '☐'}</span>
                <span className={locator.locatorType === t ? 'font-bold' : ''}>{t}</span>
              </span>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-[170px_1fr] gap-2">
          <span className="font-bold">Destination:</span>
          <span className="border-b border-black font-semibold">{locator.destination}</span>
        </div>
        <div className="grid grid-cols-[170px_1fr] gap-2">
          <span className="font-bold">Purpose:</span>
          <span className="border-b border-black">{locator.purpose}</span>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-10 pt-4 text-center">
          <div>
            <p className="border-b border-black pb-0.5 text-[10.5px] font-bold uppercase">
              {locator.employeeName}
            </p>
            <p className="mt-0.5 text-[9px]">Signature of Employee</p>
          </div>
          <div>
            <p className="border-b border-black pb-0.5 text-[10.5px] font-bold uppercase">
              {locator.approverName || header.approvedByName || 'SCHOOL HEAD'}
            </p>
            <p className="mt-0.5 text-[9px]">
              {header.approvedByTitle || 'Approved by School Head'}
            </p>
          </div>
        </div>
      </div>

      <DepEdFooter header={header} />
    </div>
  );
}

export function OfficialHrFormsModal({
  open,
  record,
  schoolHeader,
  onClose,
}: OfficialHrFormsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !record) return null;

  const isApproved = isApprovedForOfficialForm(record.data.status);
  const hasTracking = hasOfficialTrackingNumber(record.data.controlNo);
  const canPrint = isApproved && hasTracking;

  const title =
    record.kind === 'leave'
      ? 'Civil Service Form No. 6 — Application for Leave'
      : record.kind === 'travel'
      ? 'Authority to Travel'
      : 'Locator Slip';

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex flex-col bg-slate-950/75 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex items-center justify-between border-b border-white/10 bg-slate-900 px-5 py-3 text-white print:hidden">
        <div>
          <h3 className="text-sm font-bold">{title}</h3>
          <p className="font-mono text-[11px] text-slate-300">
            {record.data.controlNo} · Status: {record.data.status}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canPrint ? (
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
              Locked until Approved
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

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {!canPrint && (
          <div className="mx-auto mb-4 flex max-w-[780px] items-start gap-2.5 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-xs text-amber-900 print:hidden">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">Official Form Locked — Draft Preview Only</p>
              <p className="mt-0.5">
                This form unlocks for official printing once the School Head approves the request
                and assigns an official tracking number (LA/AT/LS-YYYY-XXXX).
              </p>
            </div>
          </div>
        )}

        <div className="relative mx-auto max-w-[780px] rounded-lg shadow-2xl">
          {!canPrint && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center overflow-hidden">
              <span className="-rotate-30 select-none text-5xl font-black tracking-widest text-rose-600/15 uppercase">
                {record.data.status === 'Disapproved' ? 'DISAPPROVED' : 'DRAFT · PENDING'}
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
        </div>
      </div>
    </div>,
    document.body
  );
}
