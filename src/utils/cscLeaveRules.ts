import {
  CivilStatus,
  Department,
  Gender,
  PersonnelCategory,
} from '../types/dtr';

export interface CscLeaveDefinition {
  id: string;
  label: string;
  shortCode: string;
  remarkValue: string;
  /** Personnel allowed under CSC / DepEd rules */
  personnel: 'both' | 'teaching' | 'non_teaching';
  /** Gender restriction */
  gender: 'all' | 'female' | 'male';
  /** Marital / solo parent restriction */
  civilStatus: 'all' | 'married' | 'solo_parent';
  /** True = with pay / charged to credits (0 DTR salary deduction); False = unpaid / deductible absence */
  withPay: boolean;
  /** Concise legal / day-limit reference */
  ruleHint: string;
  /** Uppercase matching terms for imported PDF remarks */
  keywords: string[];
}

export const CSC_ANNUAL_ENTITLEMENTS = {
  wellness: 5,          // CSC MC 01 s. 2026 / DepEd DO 002 s. 2026 (All personnel, max 3 consecutive)
  spl: 3,               // CSC Rule XVI Sec. 21 (Non-Teaching only, non-cumulative)
  soloParent: 7,        // RA 8972 / RA 11861 (Solo Parent ID holders only, non-cumulative)
  forcedLeaveMinVl: 10, // CSC Rule XVI Sec. 25 (Mandatory 5-day FL if ≥10 VL credits)
} as const;

export const CSC_LEAVE_TYPES: CscLeaveDefinition[] = [
  {
    id: 'sl_paid',
    label: 'Sick Leave With Pay',
    shortCode: 'SL-WP',
    remarkValue: 'Sick Leave With Pay',
    personnel: 'both',
    gender: 'all',
    civilStatus: 'all',
    withPay: true,
    ruleHint: 'Paid — charged to SL credits (Non-Teaching) or VSC (Teaching)',
    keywords: [
      'SICK LEAVE WITH PAY',
      'SICK LEAVE (WITH PAY)',
      'SICK LEAVE W/ PAY',
      'SICK LEAVE - WITH PAY',
      'SL-WP',
      'SLWP',
      'SL-VSC',
      'SL VSC',
    ],
  },
  {
    id: 'sl_unpaid',
    label: 'Sick Leave Without Pay',
    shortCode: 'SL-WOP',
    remarkValue: 'Sick Leave Without Pay',
    personnel: 'both',
    gender: 'all',
    civilStatus: 'all',
    withPay: false,
    ruleHint: 'Unpaid / charged as absence when no leave/service credits remain',
    keywords: [
      'SICK LEAVE WITHOUT PAY',
      'SICK LEAVE (WITHOUT PAY)',
      'SICK LEAVE W/O PAY',
      'SICK LEAVE - WITHOUT PAY',
      'SL-WOP',
      'SLWOP',
      'SICK LEAVE',
    ],
  },
  {
    id: 'vl_paid',
    label: 'Vacation Leave With Pay',
    shortCode: 'VL-WP',
    remarkValue: 'Vacation Leave With Pay',
    personnel: 'non_teaching',
    gender: 'all',
    civilStatus: 'all',
    withPay: true,
    ruleHint: '15 days/yr (1.25/mo) — Non-Teaching only; teachers use PVP/VSC',
    keywords: [
      'VACATION LEAVE WITH PAY',
      'VACATION LEAVE (WITH PAY)',
      'VACATION LEAVE W/ PAY',
      'VL-WP',
      'VLWP',
    ],
  },
  {
    id: 'vl_unpaid',
    label: 'Vacation Leave Without Pay',
    shortCode: 'VL-WOP',
    remarkValue: 'Vacation Leave Without Pay',
    personnel: 'non_teaching',
    gender: 'all',
    civilStatus: 'all',
    withPay: false,
    ruleHint: 'Unpaid / deducted when no VL credits remain — Non-Teaching only',
    keywords: [
      'VACATION LEAVE WITHOUT PAY',
      'VACATION LEAVE (WITHOUT PAY)',
      'VACATION LEAVE W/O PAY',
      'VL-WOP',
      'VLWOP',
      'VACATION LEAVE',
    ],
  },
  {
    id: 'spl',
    label: 'Special Privilege Leave',
    shortCode: 'SPL',
    remarkValue: 'Special Privilege Leave',
    personnel: 'non_teaching',
    gender: 'all',
    civilStatus: 'all',
    withPay: true,
    ruleHint: '3 days/yr non-cumulative, non-monetizable, separate from VL/SL — Non-Teaching only (CSC Rule XVI Sec. 21)',
    keywords: ['SPECIAL PRIVILEGE LEAVE', 'SPL'],
  },
  {
    id: 'fl',
    label: 'Forced Leave',
    shortCode: 'FL',
    remarkValue: 'Forced Leave',
    personnel: 'non_teaching',
    gender: 'all',
    civilStatus: 'all',
    withPay: true,
    ruleHint: '5 days/yr mandatory if ≥10 VL credits; deducted from VL credits — Non-Teaching only (CSC Rule XVI Sec. 25)',
    keywords: ['FORCED LEAVE', 'MANDATORY LEAVE'],
  },
  {
    id: 'maternity',
    label: 'Maternity Leave',
    shortCode: 'ML',
    remarkValue: 'Maternity Leave',
    personnel: 'both',
    gender: 'female',
    civilStatus: 'all',
    withPay: true,
    ruleHint: 'Female only — 105 days RA 11210 (+15d solo parent; 60d miscarriage)',
    keywords: ['MATERNITY LEAVE', 'MATERNITY'],
  },
  {
    id: 'paternity',
    label: 'Paternity Leave',
    shortCode: 'PL',
    remarkValue: 'Paternity Leave',
    personnel: 'both',
    gender: 'male',
    civilStatus: 'married',
    withPay: true,
    ruleHint: 'Married male only — 7 days RA 8187',
    keywords: ['PATERNITY LEAVE', 'PATERNITY'],
  },
  {
    id: 'mcl',
    label: 'Magna Carta Leave for Women',
    shortCode: 'MCL',
    remarkValue: 'Magna Carta Leave for Women',
    personnel: 'both',
    gender: 'female',
    civilStatus: 'all',
    withPay: true,
    ruleHint: 'Female only — up to 2 months RA 9710 (gynecological surgery)',
    keywords: [
      'MAGNA CARTA LEAVE FOR WOMEN',
      'MAGNA CARTA',
      'SPECIAL LEAVE FOR WOMEN',
      'SPECIAL LEAVE BENEFITS FOR WOMEN',
      'SLBW',
      'GYNECOLOGICAL',
    ],
  },
  {
    id: 'wellness',
    label: 'Wellness Leave',
    shortCode: 'WL',
    remarkValue: 'Wellness Leave',
    personnel: 'both',
    gender: 'all',
    civilStatus: 'all',
    withPay: true,
    ruleHint: '5 days/yr non-cumulative, non-monetizable, max 3 consecutive days — All personnel (CSC MC 01 s. 2026 / DO 002 s. 2026)',
    keywords: ['WELLNESS LEAVE', 'WELLNESS'],
  },
  {
    id: 'calamity',
    label: 'Calamity Leave',
    shortCode: 'CL',
    remarkValue: 'Calamity Leave',
    personnel: 'both',
    gender: 'all',
    civilStatus: 'all',
    withPay: true,
    ruleHint: 'Up to 5 days/yr special emergency (CSC MC 02 s. 2012)',
    keywords: ['CALAMITY LEAVE', 'SPECIAL EMERGENCY LEAVE', 'EMERGENCY LEAVE', 'SCL'],
  },
  {
    id: 'adoption',
    label: 'Adoption Leave',
    shortCode: 'AL',
    remarkValue: 'Adoption Leave',
    personnel: 'both',
    gender: 'all',
    civilStatus: 'all',
    withPay: true,
    ruleHint: '60 days with pay (RA 8552 / RA 11642)',
    keywords: ['ADOPTION LEAVE', 'ADOPTION'],
  },
  {
    id: 'study_teaching',
    label: 'Study Leave(Teaching)',
    shortCode: 'STL-T',
    remarkValue: 'Study Leave(Teaching)',
    personnel: 'teaching',
    gender: 'all',
    civilStatus: 'all',
    withPay: true,
    ruleHint: 'Teaching only — RA 4670 Magna Carta for Public School Teachers',
    keywords: ['STUDY LEAVE(TEACHING)', 'STUDY LEAVE (TEACHING)', 'STL-T', 'STLT'],
  },
  {
    id: 'study_non_teaching',
    label: 'Study Leave(Non-Teaching)',
    shortCode: 'STL-NT',
    remarkValue: 'Study Leave(Non-Teaching)',
    personnel: 'non_teaching',
    gender: 'all',
    civilStatus: 'all',
    withPay: true,
    ruleHint: 'Non-Teaching only — up to 6 mos review/thesis (CSC MC 14 s. 1999)',
    keywords: ['STUDY LEAVE(NON-TEACHING)', 'STUDY LEAVE (NON-TEACHING)', 'STL-NT', 'STLNT'],
  },
  {
    id: 'vawc',
    label: 'Violence Against Women Leave',
    shortCode: 'VAWC',
    remarkValue: 'Violence Against Women Leave',
    personnel: 'both',
    gender: 'female',
    civilStatus: 'all',
    withPay: true,
    ruleHint: 'Female only — up to 10 days with pay (RA 9262)',
    keywords: ['VIOLENCE AGAINST WOMEN LEAVE', 'VAWC LEAVE', 'VAWC'],
  },
  {
    id: 'rehab',
    label: 'Rehabilitation Leave',
    shortCode: 'RL',
    remarkValue: 'Rehabilitation Leave',
    personnel: 'both',
    gender: 'all',
    civilStatus: 'all',
    withPay: true,
    ruleHint: 'Up to 6 mos for job-related injury (CSC/DBM JC 01 s. 2006)',
    keywords: ['REHABILITATION LEAVE', 'REHAB LEAVE'],
  },
  {
    id: 'solo_parent',
    label: 'Solo Parent Leave',
    shortCode: 'SOLO',
    remarkValue: 'Solo Parent Leave',
    personnel: 'both',
    gender: 'all',
    civilStatus: 'solo_parent',
    withPay: true,
    ruleHint: 'Solo Parent ID required — 7 working days/yr non-cumulative, non-monetizable (RA 8972 / RA 11861)',
    keywords: ['SOLO PARENT LEAVE', 'PARENTAL LEAVE', 'SOLO PARENT', 'SPPL'],
  },
  {
    id: 'lwop',
    label: 'Leave Without Pay',
    shortCode: 'LWOP',
    remarkValue: 'Leave Without Pay',
    personnel: 'both',
    gender: 'all',
    civilStatus: 'all',
    withPay: false,
    ruleHint: 'Unpaid absence — deducted on Form 7 / MPWRS',
    keywords: ['LEAVE WITHOUT PAY', 'WITHOUT PAY', 'LWOP'],
  },
];

export function resolvePersonnelCategory(employee: {
  department: Department;
  positionTitle: string;
  personnelCategory?: PersonnelCategory;
}): PersonnelCategory {
  if (
    employee.personnelCategory === 'teaching' ||
    employee.personnelCategory === 'non_teaching'
  ) {
    return employee.personnelCategory;
  }
  if (employee.department === 'NTP') return 'non_teaching';
  const pos = (employee.positionTitle || '').toUpperCase();
  if (
    /\b(PRINCIPAL|ADMIN|ADAS|ADOF|CLERK|REGISTRAR|BOOKKEEPER|ACCOUNTANT|CASHIER|UTILITY|SECURITY|DRIVER|WATCHMAN|NURSE|LIBRARIAN)\b/.test(
      pos
    )
  ) {
    return 'non_teaching';
  }
  return 'teaching';
}

export function getEligibleLeavesForEmployee(employee: {
  department: Department;
  positionTitle: string;
  personnelCategory?: PersonnelCategory;
  gender?: Gender;
  civilStatus?: CivilStatus;
  isSoloParent?: boolean;
}): {
  leave: CscLeaveDefinition;
  eligibilityTag?: string;
}[] {
  const category = resolvePersonnelCategory(employee);
  const gender = employee.gender || 'unspecified';
  const civilStatus = employee.civilStatus || 'unspecified';
  const isSoloParent = employee.isSoloParent;

  const result: { leave: CscLeaveDefinition; eligibilityTag?: string }[] = [];

  for (const leave of CSC_LEAVE_TYPES) {
    // 1. Teaching vs Non-Teaching is strictly enforced (Teachers do not earn VL/FL/SPL; STL-T vs STL-NT)
    if (leave.personnel === 'non_teaching' && category !== 'non_teaching') {
      continue;
    }
    if (leave.personnel === 'teaching' && category !== 'teaching') {
      continue;
    }

    // 2. Gender check (if explicitly set on employee profile, filter out ineligible ones)
    if (leave.gender === 'female' && gender === 'male') continue;
    if (leave.gender === 'male' && gender === 'female') continue;

    // 3. Civil status check (if explicitly set, filter out ineligible ones)
    if (
      leave.civilStatus === 'married' &&
      civilStatus !== 'unspecified' &&
      civilStatus !== 'married'
    ) {
      continue;
    }
    if (leave.civilStatus === 'solo_parent' && isSoloParent === false) {
      continue;
    }

    // Add helpful restriction hint only when the profile attribute is still unset
    const tags: string[] = [];
    if (leave.gender === 'female' && gender === 'unspecified') tags.push('Female');
    if (leave.gender === 'male' && gender === 'unspecified') tags.push('Male');
    if (leave.civilStatus === 'married' && civilStatus === 'unspecified') {
      tags.push('Married');
    }
    if (leave.civilStatus === 'solo_parent' && isSoloParent === undefined) {
      tags.push('Solo Parent');
    }

    result.push({
      leave,
      eligibilityTag: tags.length > 0 ? tags.join(' · ') : undefined,
    });
  }

  return result;
}

export function formatLeaveEligibilitySummary(employee: {
  department: Department;
  positionTitle: string;
  personnelCategory?: PersonnelCategory;
  gender?: Gender;
  civilStatus?: CivilStatus;
  isSoloParent?: boolean;
}): string {
  const parts: string[] = [
    resolvePersonnelCategory(employee) === 'non_teaching'
      ? 'Non-Teaching'
      : 'Teaching',
  ];
  if (employee.gender && employee.gender !== 'unspecified') {
    parts.push(employee.gender === 'female' ? 'Female' : 'Male');
  }
  if (employee.civilStatus && employee.civilStatus !== 'unspecified') {
    parts.push(
      employee.civilStatus.charAt(0).toUpperCase() + employee.civilStatus.slice(1)
    );
  }
  if (employee.isSoloParent) {
    parts.push('Solo Parent');
  }
  return parts.join(' · ');
}

export function matchCscLeaveByRemark(remark: string): CscLeaveDefinition | null {
  const upper = (remark || '').trim().toUpperCase();
  if (!upper) return null;

  for (const leave of CSC_LEAVE_TYPES) {
    for (const kw of leave.keywords) {
      if (upper.includes(kw)) return leave;
    }
    // Check standalone short code match (e.g. "WL", "SL", "VL", "ML", "PL")
    const codeRegex = new RegExp(`\\b${leave.shortCode.replace('-', '[-\\s]?')}\\b`);
    if (codeRegex.test(upper)) return leave;
  }
  return null;
}

/**
 * Validate Wellness Leave days inside a month against CSC MC 01 s. 2026 / DO 002 s. 2026:
 * - Max 5 days per calendar year
 * - Max 3 consecutive days at a time
 */
export function getWellnessLeaveWarnings(
  wellnessDaysSorted: number[]
): Map<number, string> {
  const warnings = new Map<number, string>();
  if (wellnessDaysSorted.length === 0) return warnings;

  // Check total > 5 days in month (minimum lower bound on yearly cap)
  if (wellnessDaysSorted.length > 5) {
    wellnessDaysSorted.forEach((d, idx) => {
      if (idx >= 5) {
        warnings.set(d, 'Exceeds 5 days/yr Wellness Leave cap (DO 002 s. 2026)');
      }
    });
  }

  // Check consecutive run > 3 days (counting calendar weekdays Mon-Fri or consecutive dates)
  let run: number[] = [wellnessDaysSorted[0]];
  const flushRun = () => {
    if (run.length > 3) {
      run.slice(3).forEach((d) => {
        warnings.set(
          d,
          warnings.get(d) || 'Exceeds 3 consecutive days max (DO 002 s. 2026)'
        );
      });
    }
  };
  for (let i = 1; i < wellnessDaysSorted.length; i++) {
    if (wellnessDaysSorted[i] === wellnessDaysSorted[i - 1] + 1) {
      run.push(wellnessDaysSorted[i]);
    } else {
      flushRun();
      run = [wellnessDaysSorted[i]];
    }
  }
  flushRun();

  return warnings;
}

export interface LeaveRuleGuide {
  title: string;
  legalBasis: string;
  requirements: string[];
  notes: string;
}

export function getLeaveRuleGuide(leaveTypeId: string): LeaveRuleGuide {
  switch (leaveTypeId) {
    case 'sl_paid':
    case 'sl_unpaid':
      return {
        title: 'Sick Leave (SL)',
        legalBasis: 'Sec. 43, Rule XVI, Omnibus Rules Implementing E.O. No. 292',
        requirements: [
          'CS Form No. 6 (Revised 2020)',
          'Medical Certificate if leave exceeds 5 consecutive days or for hospitalization',
        ],
        notes: 'Charged to Sick Leave credits (Non-Teaching) or Vacation Service Credits / VSC (Teaching).',
      };
    case 'vl_paid':
    case 'vl_unpaid':
      return {
        title: 'Vacation Leave (VL)',
        legalBasis: 'Sec. 51, Rule XVI, Omnibus Rules Implementing E.O. No. 292',
        requirements: ['CS Form No. 6 filed at least 5 days in advance whenever possible'],
        notes: 'Applicable to Non-Teaching personnel only (15 days/yr). Insufficient VL balance converts excess days to LWOP.',
      };
    case 'spl':
      return {
        title: 'Special Privilege Leave (SPL)',
        legalBasis: 'Sec. 21, Rule XVI, Omnibus Rules Implementing E.O. No. 292',
        requirements: ['CS Form No. 6 (max 3 working days per calendar year)'],
        notes: 'Non-Teaching personnel only. Non-cumulative, non-monetizable, separate from VL/SL.',
      };
    case 'fl':
      return {
        title: 'Mandatory / Forced Leave (FL)',
        legalBasis: 'Sec. 25, Rule XVI, Omnibus Rules Implementing E.O. No. 292',
        requirements: ['CS Form No. 6 (mandatory 5 days/yr if VL balance >= 10 days)'],
        notes: 'Non-Teaching personnel only. Automatically deducted from Vacation Leave credits.',
      };
    case 'wellness':
      return {
        title: 'Wellness Leave (WL)',
        legalBasis: 'CSC MC No. 01, s. 2026 / DepEd DO No. 002, s. 2026',
        requirements: [
          'CS Form No. 6 (specify Wellness Leave under Others)',
          'Maximum of 3 consecutive working days per availment; 5 days total per calendar year',
        ],
        notes: 'Available to all teaching and non-teaching personnel. Non-cumulative and non-monetizable.',
      };
    case 'maternity':
      return {
        title: 'Expanded Maternity Leave',
        legalBasis: 'R.A. No. 11210 / CSC-DOLE-SSS Joint IRR',
        requirements: ['CS Form No. 6', 'Proof of pregnancy / live childbirth or medical certificate'],
        notes: 'Female personnel: 105 days with full pay (+15 days for solo mothers; 60 days miscarriage).',
      };
    case 'paternity':
      return {
        title: 'Paternity Leave',
        legalBasis: 'R.A. No. 8187 / CSC MC No. 71, s. 1998',
        requirements: ['CS Form No. 6', 'Marriage Contract & Child Birth Certificate / Medical Certificate'],
        notes: 'Married male personnel only: 7 working days with full pay (first 4 deliveries).',
      };
    case 'solo_parent':
      return {
        title: 'Solo Parent Leave',
        legalBasis: 'R.A. No. 8972 / R.A. No. 11861',
        requirements: ['CS Form No. 6', 'Valid LGU-issued Solo Parent Identification Card'],
        notes: 'Up to 7 working days per year, non-cumulative and non-monetizable.',
      };
    case 'vawc':
      return {
        title: '10-Day VAWC Leave',
        legalBasis: 'R.A. No. 9262 / CSC MC No. 15, s. 2005',
        requirements: ['CS Form No. 6', 'BPO / TPO / PPO or Certification from Punong Barangay / Prosecutor'],
        notes: 'Female personnel only: up to 10 days with full pay.',
      };
    case 'mcl':
      return {
        title: 'Special Leave Benefits for Women (Magna Carta)',
        legalBasis: 'R.A. No. 9710 / CSC MC No. 25, s. 2010',
        requirements: ['CS Form No. 6', 'Medical Certificate & Clinical Summary for gynecological surgery'],
        notes: 'Female personnel only: up to 2 months with full pay.',
      };
    case 'study_teaching':
    case 'study_non_teaching':
      return {
        title: 'Study Leave',
        legalBasis: 'Sec. 68, Rule XVI, EO 292 / R.A. 4670',
        requirements: ['CS Form No. 6', 'Approved School/Division Endorsement & Enrollment / Review Proof'],
        notes: 'Up to 6 months for board/bar review or graduate thesis completion.',
      };
    case 'calamity':
      return {
        title: 'Special Emergency (Calamity) Leave',
        legalBasis: 'CSC MC No. 2, s. 2012, as amended',
        requirements: ['CS Form No. 6', 'Proof of calamity/declaration of state of calamity in residence'],
        notes: 'Up to 5 days per year when directly affected by a natural calamity.',
      };
    default:
      return {
        title: 'CSC Leave Application',
        legalBasis: 'Civil Service Commission Omnibus Rules on Leave (Rule XVI)',
        requirements: ['CS Form No. 6 (Revised 2020) and supporting documents'],
        notes: 'Subject to endorsement by the School Head and approval by the Division Office.',
      };
  }
}

export interface ValidateLeaveFilingInput {
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  workingDays: number;
  todayIso: string;
  allowBackdated?: boolean;
  employee?: {
    department: Department;
    positionTitle: string;
    personnelCategory?: PersonnelCategory;
    gender?: Gender;
    civilStatus?: CivilStatus;
    isSoloParent?: boolean;
  };
  existingLeaves?: {
    id?: number;
    leaveTypeId: string;
    startDate: string;
    workingDays: number;
    status: string;
  }[];
  availableCredits?: {
    vlRemaining?: number;
    wellnessRemaining?: number;
    splRemaining?: number;
  };
}

export interface ValidateLeaveFilingResult {
  ok: boolean;
  error?: string;
  warning?: string;
  paidDays?: number;
  lwopDays?: number;
}

export function validateLeaveFilingRules(
  input: ValidateLeaveFilingInput
): ValidateLeaveFilingResult {
  const {
    leaveTypeId,
    startDate,
    endDate,
    workingDays,
    todayIso,
    allowBackdated = false,
    employee,
    existingLeaves = [],
    availableCredits,
  } = input;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return { ok: false, error: 'Enter valid inclusive start and end dates.' };
  }
  if (endDate < startDate) {
    return { ok: false, error: 'End date cannot be earlier than start date.' };
  }
  if (!allowBackdated && todayIso && startDate < todayIso) {
    return {
      ok: false,
      error: `Backdated leave filing is not allowed (${startDate} is earlier than ${todayIso}).`,
    };
  }
  if (!Number.isFinite(workingDays) || workingDays <= 0 || workingDays > 365) {
    return {
      ok: false,
      error: 'Selected dates must include at least one working weekday (Mon–Fri).',
    };
  }

  const def = CSC_LEAVE_TYPES.find((l) => l.id === leaveTypeId);
  if (!def) {
    return { ok: false, error: 'Select a valid CSC leave type.' };
  }

  if (employee) {
    const category = resolvePersonnelCategory(employee);
    if (def.personnel === 'non_teaching' && category !== 'non_teaching') {
      return {
        ok: false,
        error: `${def.label} is only available for Non-Teaching personnel. Teaching personnel use Vacation Service Credits (VSC).`,
      };
    }
    if (def.personnel === 'teaching' && category !== 'teaching') {
      return {
        ok: false,
        error: `${def.label} is reserved for Teaching personnel.`,
      };
    }
    const gender = employee.gender || 'unspecified';
    const civilStatus = employee.civilStatus || 'unspecified';
    if (def.gender === 'female' && gender === 'male') {
      return { ok: false, error: `${def.label} is only available to female personnel.` };
    }
    if (def.gender === 'male' && gender === 'female') {
      return { ok: false, error: `${def.label} is only available to male personnel.` };
    }
    if (def.civilStatus === 'married' && civilStatus !== 'unspecified' && civilStatus !== 'married') {
      return { ok: false, error: `${def.label} requires married civil status.` };
    }
    if (def.civilStatus === 'solo_parent' && employee.isSoloParent === false) {
      return { ok: false, error: 'Solo Parent Leave requires Solo Parent eligibility in HR records.' };
    }
  }

  const targetYear = startDate.slice(0, 4);
  const activeSameYear = (typeId: string) =>
    existingLeaves
      .filter(
        (l) =>
          l.leaveTypeId === typeId &&
          l.startDate.slice(0, 4) === targetYear &&
          l.status !== 'Disapproved' &&
          l.status !== 'Cancelled'
      )
      .reduce((sum, l) => sum + (Number(l.workingDays) || 0), 0);

  if (leaveTypeId === 'wellness') {
    if (workingDays > 3) {
      return {
        ok: false,
        error: 'Wellness Leave is limited to a maximum of 3 consecutive working days per availment (CSC MC 01 s. 2026 / DO 002 s. 2026).',
      };
    }
    const usedFromFilings = activeSameYear('wellness');
    const remaining =
      availableCredits?.wellnessRemaining !== undefined
        ? Math.min(availableCredits.wellnessRemaining, Math.max(0, CSC_ANNUAL_ENTITLEMENTS.wellness - usedFromFilings))
        : Math.max(0, CSC_ANNUAL_ENTITLEMENTS.wellness - usedFromFilings);
    if (workingDays > remaining) {
      return {
        ok: false,
        error: `Insufficient Wellness Leave balance for ${targetYear}. Remaining: ${remaining} day(s) out of ${CSC_ANNUAL_ENTITLEMENTS.wellness}.`,
      };
    }
  }

  if (leaveTypeId === 'spl') {
    const usedFromFilings = activeSameYear('spl');
    const remaining =
      availableCredits?.splRemaining !== undefined
        ? Math.min(availableCredits.splRemaining, Math.max(0, CSC_ANNUAL_ENTITLEMENTS.spl - usedFromFilings))
        : Math.max(0, CSC_ANNUAL_ENTITLEMENTS.spl - usedFromFilings);
    if (workingDays > remaining) {
      return {
        ok: false,
        error: `Special Privilege Leave cannot exceed ${CSC_ANNUAL_ENTITLEMENTS.spl} working days in ${targetYear}. Remaining: ${remaining} day(s).`,
      };
    }
  }

  if ((leaveTypeId === 'vl_paid' || leaveTypeId === 'fl') && availableCredits?.vlRemaining !== undefined) {
    const vlBal = Math.max(0, availableCredits.vlRemaining);
    if (workingDays > vlBal) {
      const paidDays = Math.min(vlBal, workingDays);
      const lwopDays = Math.max(0, workingDays - paidDays);
      return {
        ok: true,
        paidDays,
        lwopDays,
        warning: `VL balance is ${vlBal} day(s). ${paidDays} day(s) will be with pay and ${lwopDays} day(s) without pay (LWOP).`,
      };
    }
  }

  return { ok: true };
}

