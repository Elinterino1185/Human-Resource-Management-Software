import { getDtrSourceFileRecord, loadAllSqliteState } from '../../serverSqlite.ts';
import { DEFAULT_SCHOOL_SETTINGS } from '../data/schoolData.ts';
import type {
  CivilStatus,
  Department,
  EmployeeMonthlySheet,
  Gender,
  PersonnelCategory,
  SchoolEmployee,
  SchoolSettings,
} from '../types/dtr.ts';
import type {
  EmployeeDtrSummaryPayload,
  EmployeePortalBalances,
  EmployeeWellnessSlot,
  HrLeaveApplication,
  HrPersonnelRecord,
} from '../types/hr.ts';
import {
  CSC_ANNUAL_ENTITLEMENTS,
  resolvePersonnelCategory,
} from './cscLeaveRules.ts';
import {
  computeEmployeeAttendance,
  getMonthKey,
} from './dtrEngine.ts';
import { formatEmployeeScheduleSummary, formatShortDateRange } from './hrRules.ts';

function normalizeToken(val: string | undefined): string {
  return String(val || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function matchSchoolEmployeeFromRoster(
  employees: SchoolEmployee[],
  identity: {
    employeeKey: string;
    empNo?: string;
    fullName?: string;
  }
): SchoolEmployee | null {
  if (!Array.isArray(employees) || employees.length === 0) return null;

  const byId = employees.find((e) => e.id === identity.employeeKey);
  if (byId) return byId;

  const targetEmpNo = normalizeToken(identity.empNo);
  if (targetEmpNo) {
    const byEmpNo = employees.find((e) => normalizeToken(e.empNo) === targetEmpNo);
    if (byEmpNo) return byEmpNo;
  }

  const targetName = normalizeToken(identity.fullName);
  if (targetName) {
    const byName = employees.find((e) => normalizeToken(e.name) === targetName);
    if (byName) return byName;
  }

  return null;
}

function buildScheduleSummary(emp: SchoolEmployee): string {
  return formatEmployeeScheduleSummary(emp);
}

function buildFallbackEmployee(identity: {
  employeeKey: string;
  empNo: string;
  fullName: string;
  department: string;
  positionTitle: string;
}): SchoolEmployee {
  const dept = (['JHS', 'SHS', 'NTP'].includes(identity.department)
    ? identity.department
    : 'JHS') as Department;
  return {
    id: identity.employeeKey,
    sheetTabName: identity.fullName.split(',')[0]?.trim() || 'STAFF',
    name: identity.fullName,
    empNo: identity.empNo,
    positionTitle: identity.positionTitle,
    department: dept,
    status: 'P',
    basicMonthlySalary: 0,
    peraAca: 2000,
    dob: '',
    email: '',
    schedule: DEFAULT_SCHOOL_SETTINGS.holidaysByMonth
      ? {
          mon: { amIn: '07:30', amOut: '12:00', pmIn: '13:00', pmOut: '16:30' },
          tue: { amIn: '07:30', amOut: '12:00', pmIn: '13:00', pmOut: '16:30' },
          wed: { amIn: '07:30', amOut: '12:00', pmIn: '13:00', pmOut: '16:30' },
          thu: { amIn: '07:30', amOut: '12:00', pmIn: '13:00', pmOut: '16:30' },
          fri: { amIn: '07:30', amOut: '12:00', pmIn: '13:00', pmOut: '16:30' },
        }
      : {
          mon: { amIn: '07:30', amOut: '12:00', pmIn: '13:00', pmOut: '16:30' },
          tue: { amIn: '07:30', amOut: '12:00', pmIn: '13:00', pmOut: '16:30' },
          wed: { amIn: '07:30', amOut: '12:00', pmIn: '13:00', pmOut: '16:30' },
          thu: { amIn: '07:30', amOut: '12:00', pmIn: '13:00', pmOut: '16:30' },
          fri: { amIn: '07:30', amOut: '12:00', pmIn: '13:00', pmOut: '16:30' },
        },
  };
}

export async function getEmployeeDtrSummaryForPeriod(params: {
  employeeKey: string;
  empNo: string;
  fullName: string;
  month: number;
  year: number;
}): Promise<EmployeeDtrSummaryPayload> {
  const state = await loadAllSqliteState();
  const employees = Array.isArray(state.employees)
    ? (state.employees as SchoolEmployee[])
    : [];
  const settings: SchoolSettings = {
    ...DEFAULT_SCHOOL_SETTINGS,
    ...((state.settings || {}) as Partial<SchoolSettings>),
    holidaysByMonth:
      ((state.settings as Partial<SchoolSettings> | null)?.holidaysByMonth) || {},
  };
  const sheetsByMonth = (state.sheetsByMonth || {}) as Record<
    string,
    Record<string, EmployeeMonthlySheet>
  >;

  const matched = matchSchoolEmployeeFromRoster(employees, params);
  if (!matched) {
    return {
      month: params.month,
      year: params.year,
      matched: false,
      summary: null,
    };
  }

  const mKey = getMonthKey(params.year, params.month);
  const sheet = sheetsByMonth[mKey]?.[matched.id];
  const uploadedSource = await getDtrSourceFileRecord(mKey, matched.id);
  const summary = computeEmployeeAttendance(
    matched,
    sheet,
    params.month,
    params.year,
    settings,
    sheetsByMonth
  );

  return {
    month: params.month,
    year: params.year,
    matched: true,
    matchedEmployeeName: matched.name,
    scheduleSummary: buildScheduleSummary(matched),
    hasUploadedFile: Boolean(uploadedSource),
    uploadedFileName: uploadedSource?.fileName,
    uploadedFileMimeType: uploadedSource?.mimeType,
    summary,
  };
}

function round1(val: number): number {
  return Math.round(val * 1000) / 1000;
}

export async function computeEmployeePortalBalancesAndMeta(params: {
  employeeKey: string;
  empNo: string;
  fullName: string;
  department: string;
  positionTitle: string;
  leaveApplications: HrLeaveApplication[];
  profile?: HrPersonnelRecord | null;
  year?: number;
}): Promise<{
  balances: EmployeePortalBalances;
  matchedEmployee: SchoolEmployee | null;
  employeeCompensation: {
    basicMonthlySalary: number;
    peraAca: number;
  };
  employeeEligibility: {
    gender: Gender;
    civilStatus: CivilStatus;
    isSoloParent: boolean;
    personnelCategory: PersonnelCategory;
  };
}> {
  const targetYear = params.year || new Date().getFullYear();
  const state = await loadAllSqliteState();
  const employees = Array.isArray(state.employees)
    ? (state.employees as SchoolEmployee[])
    : [];
  const settings: SchoolSettings = {
    ...DEFAULT_SCHOOL_SETTINGS,
    ...((state.settings || {}) as Partial<SchoolSettings>),
    holidaysByMonth:
      ((state.settings as Partial<SchoolSettings> | null)?.holidaysByMonth) || {},
  };
  const sheetsByMonth = (state.sheetsByMonth || {}) as Record<
    string,
    Record<string, EmployeeMonthlySheet>
  >;

  const matched = matchSchoolEmployeeFromRoster(employees, {
    employeeKey: params.employeeKey,
    empNo: params.empNo,
    fullName: params.fullName,
  });

  const baseEmp =
    matched ||
    buildFallbackEmployee({
      employeeKey: params.employeeKey,
      empNo: params.empNo,
      fullName: params.fullName,
      department: params.department,
      positionTitle: params.positionTitle,
    });

  const resolvedGender: Gender =
    params.profile?.gender && params.profile.gender !== 'unspecified'
      ? params.profile.gender
      : matched?.gender || 'unspecified';
  const resolvedCivilStatus: CivilStatus =
    params.profile?.civilStatus && params.profile.civilStatus !== 'unspecified'
      ? params.profile.civilStatus
      : matched?.civilStatus || 'unspecified';
  const resolvedSoloParent = Boolean(params.profile?.isSoloParent || matched?.isSoloParent);

  const evalEmp: SchoolEmployee = {
    ...baseEmp,
    gender: resolvedGender,
    civilStatus: resolvedCivilStatus,
    isSoloParent: resolvedSoloParent,
  };

  const decKey = getMonthKey(targetYear, 12);
  const decSummary = computeEmployeeAttendance(
    evalEmp,
    sheetsByMonth[decKey]?.[evalEmp.id],
    12,
    targetYear,
    settings,
    sheetsByMonth
  );

  const lc = decSummary.leaveCredits;
  const category = resolvePersonnelCategory(evalEmp);

  // Sum unposted active filings so pending/approved-unposted requests immediately reserve balances
  const unpostedActive = params.leaveApplications.filter(
    (l) =>
      !l.postedToDtr &&
      (l.status === 'Pending' || l.status === 'Endorsed' || l.status === 'Approved')
  );
  const unpostedThisYear = unpostedActive.filter(
    (l) => l.startDate.slice(0, 4) === String(targetYear)
  );

  const unpostedSl = unpostedActive
    .filter((l) => l.leaveTypeId === 'sl_paid')
    .reduce((sum, l) => sum + (Number(l.workingDays) || 0), 0);
  const unpostedVl = unpostedActive
    .filter((l) => l.leaveTypeId === 'vl_paid' || l.leaveTypeId === 'fl')
    .reduce((sum, l) => sum + (Number(l.workingDays) || 0), 0);
  const unpostedWellness = unpostedThisYear
    .filter((l) => l.leaveTypeId === 'wellness')
    .reduce((sum, l) => sum + (Number(l.workingDays) || 0), 0);
  const unpostedSpl = unpostedThisYear
    .filter((l) => l.leaveTypeId === 'spl')
    .reduce((sum, l) => sum + (Number(l.workingDays) || 0), 0);
  const unpostedSolo = unpostedThisYear
    .filter((l) => l.leaveTypeId === 'solo_parent')
    .reduce((sum, l) => sum + (Number(l.workingDays) || 0), 0);

  const dtrWellnessCap =
    lc?.wellness?.beginning ?? CSC_ANNUAL_ENTITLEMENTS.wellness;
  const dtrWellnessUsed = (lc?.wellness?.priorDeducted ?? 0) + (lc?.wellness?.deducted ?? 0);
  const wellnessUsed = round1(Math.min(CSC_ANNUAL_ENTITLEMENTS.wellness, dtrWellnessUsed + unpostedWellness));
  const wellnessRemaining = round1(Math.max(0, dtrWellnessCap - dtrWellnessUsed - unpostedWellness));

  const dtrSplCap = lc?.spl?.beginning ?? (category === 'non_teaching' ? CSC_ANNUAL_ENTITLEMENTS.spl : 0);
  const dtrSplUsed = (lc?.spl?.priorDeducted ?? 0) + (lc?.spl?.deducted ?? 0);
  const splUsed = category === 'non_teaching' ? round1(dtrSplUsed + unpostedSpl) : 0;
  const splRemaining =
    category === 'non_teaching'
      ? round1(Math.max(0, dtrSplCap - dtrSplUsed - unpostedSpl))
      : 0;

  const soloEntitled = Boolean(evalEmp.isSoloParent);
  const dtrSoloRem = lc?.soloParent?.remaining ?? (soloEntitled ? CSC_ANNUAL_ENTITLEMENTS.soloParent : 0);
  const soloParentRemaining = soloEntitled ? round1(Math.max(0, dtrSoloRem - unpostedSolo)) : 0;

  const vscBase = lc?.vsc?.remaining ?? evalEmp.vscCredits ?? 0;
  const vlBase = lc?.vl?.remaining ?? evalEmp.vlCredits ?? 0;
  const slBase = lc?.sl?.remaining ?? evalEmp.slCredits ?? 0;

  const vscAvailable = category === 'teaching' ? round1(Math.max(0, vscBase - unpostedSl)) : 0;
  const vlAvailable = category === 'non_teaching' ? round1(Math.max(0, vlBase - unpostedVl)) : 0;
  const slAvailable = category === 'non_teaching' ? round1(Math.max(0, slBase - unpostedSl)) : 0;

  // Build 5 Wellness Slots (oldest -> newest active filings in targetYear, padded with DTR usage & Available slots)
  const wellnessFilingsThisYear = params.leaveApplications
    .filter(
      (l) =>
        l.leaveTypeId === 'wellness' &&
        l.startDate.slice(0, 4) === String(targetYear) &&
        l.status !== 'Disapproved' &&
        l.status !== 'Cancelled'
    )
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id - b.id);

  const wellnessSlots: EmployeeWellnessSlot[] = [];
  let slotNum = 1;
  for (const filing of wellnessFilingsThisYear) {
    const count = Math.max(1, Math.min(3, Math.round(Number(filing.workingDays) || 1)));
    const dateRange = formatShortDateRange(filing.startDate, filing.endDate);
    for (let k = 0; k < count && slotNum <= CSC_ANNUAL_ENTITLEMENTS.wellness; k += 1) {
      wellnessSlots.push({
        slotIndex: slotNum,
        label: `Wellness Day ${slotNum}`,
        dateRange,
        days: 1,
        purpose: filing.reason || 'Wellness Leave',
        status: filing.status,
        controlNo: filing.controlNo,
      });
      slotNum += 1;
    }
  }

  // Fill any DTR-posted wellness days that weren't represented by portal filings
  const occupiedSlots = slotNum - 1;
  const dtrRounded = Math.min(CSC_ANNUAL_ENTITLEMENTS.wellness, Math.round(dtrWellnessUsed));
  while (slotNum <= Math.max(occupiedSlots, dtrRounded) && slotNum <= CSC_ANNUAL_ENTITLEMENTS.wellness) {
    wellnessSlots.push({
      slotIndex: slotNum,
      label: `Wellness Day ${slotNum}`,
      dateRange: `Recorded in ${targetYear} DTR`,
      days: 1,
      purpose: 'Logged via DTR Sheet',
      status: 'Posted',
      controlNo: 'DTR',
    });
    slotNum += 1;
  }

  while (slotNum <= CSC_ANNUAL_ENTITLEMENTS.wellness) {
    wellnessSlots.push({
      slotIndex: slotNum,
      label: `Wellness Day ${slotNum}`,
      dateRange: 'Available',
      days: 0,
      purpose: 'Unused annual entitlement',
      status: 'Available',
      controlNo: '',
    });
    slotNum += 1;
  }

  return {
    balances: {
      category,
      vscAvailable,
      vlAvailable,
      slAvailable,
      wellnessUsed,
      wellnessRemaining,
      splUsed,
      splRemaining,
      soloParentRemaining,
      creditsAsOf: new Date().toISOString().slice(0, 10),
      wellnessSlots,
    },
    matchedEmployee: matched ? evalEmp : null,
    employeeCompensation: {
      basicMonthlySalary: matched?.basicMonthlySalary || 0,
      peraAca: matched?.peraAca ?? (settings.defaultPeraAca || 2000),
    },
    employeeEligibility: {
      gender: resolvedGender,
      civilStatus: resolvedCivilStatus,
      isSoloParent: resolvedSoloParent,
      personnelCategory: category,
    },
  };
}
