import type { Hr201CategoryId, Hr201Document, HrPersonnelRecord } from '../types/hr';

export interface Hr201ChecklistItem {
  id: Hr201CategoryId;
  label: string;
  required: boolean;
  shortDesc: string;
}

export const HR_201_CHECKLIST: Hr201ChecklistItem[] = [
  {
    id: 'pds',
    label: 'Personal Data Sheet (CS Form 212)',
    required: true,
    shortDesc: 'Updated notarized PDS with Work Experience Sheet',
  },
  {
    id: 'appointment',
    label: 'Appointment Paper (CS Form 33-B)',
    required: true,
    shortDesc: 'Original or latest promotional appointment',
  },
  {
    id: 'oath_of_office',
    label: 'Oath of Office & Assumption',
    required: true,
    shortDesc: 'Sworn oath and Certification of Assumption to Duty',
  },
  {
    id: 'service_record',
    label: 'Updated Service Record',
    required: true,
    shortDesc: 'Certified government service history',
  },
  {
    id: 'prc_license',
    label: 'PRC License / Valid ID',
    required: true,
    shortDesc: 'Active professional license or government ID',
  },
  {
    id: 'eligibility',
    label: 'Certificate of Eligibility',
    required: true,
    shortDesc: 'LET / CSC Eligibility rating certificate',
  },
  {
    id: 'tor_diploma',
    label: 'Transcript of Records & Diploma',
    required: true,
    shortDesc: 'Official college or graduate school credentials',
  },
  {
    id: 'saln',
    label: 'SALN (Annual Filing)',
    required: true,
    shortDesc: 'Statement of Assets, Liabilities, and Net Worth',
  },
  {
    id: 'medical',
    label: 'Medical Certificate (CS Form 211)',
    required: false,
    shortDesc: 'Physical exam and neuro-psychiatric clearance',
  },
  {
    id: 'nbi_clearance',
    label: 'NBI Clearance',
    required: false,
    shortDesc: 'Valid national clearance certificate',
  },
  {
    id: 'ipcrf',
    label: 'IPCRF / Performance Rating',
    required: false,
    shortDesc: 'Latest school year performance commitment & rating',
  },
  {
    id: 'pdf_cert',
    label: 'Trainings & Certificates',
    required: false,
    shortDesc: 'INSET, LAC, seminars, and commendations',
  },
  {
    id: 'other',
    label: 'Other Supporting Record',
    required: false,
    shortDesc: 'Memoranda, notices of salary adjustment, etc.',
  },
];

export const HR_REQUIRED_201_CATEGORIES: Hr201CategoryId[] = HR_201_CHECKLIST.filter(
  (item) => item.required
).map((item) => item.id);

export const HR_EMPLOYMENT_STATUSES = [
  'Permanent',
  'Provisional',
  'Substitute',
  'Contractual',
  'Job Order / COS',
  'Detailed / Reassigned',
] as const;

export const HR_TRAVEL_SCOPES = [
  'Within Division',
  'Outside Division / Regional',
  'National / Inter-Region',
  'International',
] as const;

export const HR_TRAVEL_TYPES = [
  'Official Business',
  'Official Time Only',
  'Personal',
] as const;

export const HR_TRAVEL_FUND_SOURCES = [
  'School MOOE',
  'Division / Regional Fund',
  'Central Office Fund',
  'LGU / SEF',
  'Personal Expense',
  'No Expense',
] as const;

export function getHr201CategoryLabel(category: string): string {
  return HR_201_CHECKLIST.find((c) => c.id === category)?.label || 'Other Supporting Record';
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Counts working weekdays (Mon–Fri) inclusive between two YYYY-MM-DD dates,
 * excluding any holiday keys passed in `holidayIsoDates`.
 */
export function calculateWorkingDaysInclusive(
  startDate: string,
  endDate: string,
  holidayIsoDates: Set<string> = new Set()
): number {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) return 0;
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const start = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  if (end.getTime() < start.getTime()) return 0;

  let count = 0;
  const cursor = new Date(start.getTime());
  // Guard against accidental multi-decade ranges
  const MAX_DAYS = 400;
  let steps = 0;
  while (cursor.getTime() <= end.getTime() && steps < MAX_DAYS) {
    const dayOfWeek = cursor.getUTCDay(); // 0=Sun, 6=Sat
    const iso = cursor.toISOString().slice(0, 10);
    if (dayOfWeek !== 0 && dayOfWeek !== 6 && !holidayIsoDates.has(iso)) {
      count += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    steps += 1;
  }
  return count;
}

/**
 * Counts calendar days inclusive between two YYYY-MM-DD dates (used for Authority to Travel).
 */
export function calculateCalendarDaysInclusive(startDate: string, endDate: string): number {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) return 0;
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const start = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  if (end.getTime() < start.getTime()) return 0;
  const diffDays = Math.floor((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000));
  return diffDays + 1;
}

/**
 * Returns every weekday (Mon–Fri) { year, month, day, iso } within an inclusive date range.
 */
export function listWeekdaysInRange(
  startDate: string,
  endDate: string
): { year: number; month: number; day: number; iso: string }[] {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) return [];
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const start = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  if (end.getTime() < start.getTime()) return [];

  const days: { year: number; month: number; day: number; iso: string }[] = [];
  const cursor = new Date(start.getTime());
  let steps = 0;
  while (cursor.getTime() <= end.getTime() && steps < 400) {
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      const year = cursor.getUTCFullYear();
      const month = cursor.getUTCMonth() + 1;
      const day = cursor.getUTCDate();
      days.push({ year, month, day, iso: cursor.toISOString().slice(0, 10) });
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    steps += 1;
  }
  return days;
}

export function compute201Completeness(docs: Pick<Hr201Document, 'category'>[]): {
  presentRequired: number;
  totalRequired: number;
  percentage: number;
  missingCategories: Hr201CategoryId[];
} {
  const presentSet = new Set<string>(docs.map((d) => d.category));
  const missingCategories = HR_REQUIRED_201_CATEGORIES.filter((cat) => !presentSet.has(cat));
  const totalRequired = HR_REQUIRED_201_CATEGORIES.length;
  const presentRequired = totalRequired - missingCategories.length;
  const percentage = totalRequired > 0 ? Math.round((presentRequired / totalRequired) * 100) : 100;
  return { presentRequired, totalRequired, percentage, missingCategories };
}

export function computeProfileCompleteness(record: Partial<HrPersonnelRecord> | null | undefined): {
  filled: number;
  total: number;
  percentage: number;
} {
  const fields: (keyof HrPersonnelRecord)[] = [
    'plantillaItemNo',
    'employmentStatus',
    'salaryGrade',
    'dateOfOriginalAppointment',
    'tin',
    'gsisNo',
    'philhealthNo',
    'pagibigNo',
    'highestEducation',
    'mobileNumber',
    'residentialAddress',
    'emergencyContactName',
    'emergencyContactPhone',
  ];
  if (!record) return { filled: 0, total: fields.length, percentage: 0 };
  const filled = fields.filter((f) => String(record[f] || '').trim().length > 0).length;
  return {
    filled,
    total: fields.length,
    percentage: Math.round((filled / fields.length) * 100),
  };
}

export function daysUntilDate(targetIsoDate: string, referenceIsoDate?: string): number | null {
  if (!isValidIsoDate(targetIsoDate)) return null;
  const refIso = referenceIsoDate && isValidIsoDate(referenceIsoDate)
    ? referenceIsoDate
    : new Date().toISOString().slice(0, 10);
  const [ty, tm, td] = targetIsoDate.split('-').map(Number);
  const [ry, rm, rd] = refIso.split('-').map(Number);
  const targetMs = Date.UTC(ty, tm - 1, td);
  const refMs = Date.UTC(ry, rm - 1, rd);
  return Math.round((targetMs - refMs) / (24 * 60 * 60 * 1000));
}

export function formatControlNumber(prefix: 'LA' | 'AT' | 'LS', year: number, sequence: number): string {
  return `${prefix}-${year}-${String(Math.max(1, sequence)).padStart(4, '0')}`;
}

export function formatShortDateRange(startDate: string, endDate: string): string {
  if (!isValidIsoDate(startDate)) return startDate || '—';
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    });
  };
  if (!isValidIsoDate(endDate) || startDate === endDate) return fmt(startDate);
  return `${fmt(startDate)} – ${fmt(endDate)}`;
}

export function formatPeso(amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return `₱${num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function sanitizeUploadFileName(raw: string): string {
  const base = String(raw || 'document')
    .replace(/\\/g, '/')
    .split('/')
    .pop() || 'document';
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_')
    .trim()
    .slice(0, 140);
  return cleaned || 'document';
}

export const ALLOWED_201_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export function validate201FileDataUrl(dataUrl: string): {
  ok: boolean;
  mimeType: string;
  approxBytes: number;
  error?: string;
} {
  if (!dataUrl) return { ok: true, mimeType: '', approxBytes: 0 };
  const match = dataUrl.match(/^data:([a-zA-Z0-9.+\-\/]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    return {
      ok: false,
      mimeType: '',
      approxBytes: 0,
      error: 'Attached file must be a valid base64-encoded PDF, JPEG, PNG, or WebP.',
    };
  }
  const mimeType = match[1].toLowerCase();
  if (!ALLOWED_201_MIME_TYPES.has(mimeType)) {
    return {
      ok: false,
      mimeType,
      approxBytes: 0,
      error: 'Only PDF, JPEG, PNG, and WebP files are accepted for 201 File uploads.',
    };
  }
  const cleanB64 = match[2].replace(/\s+/g, '');
  const padding = cleanB64.endsWith('==') ? 2 : cleanB64.endsWith('=') ? 1 : 0;
  const approxBytes = Math.max(0, Math.floor((cleanB64.length * 3) / 4) - padding);
  const MAX_BYTES = 5 * 1024 * 1024; // 5 MB limit
  if (approxBytes > MAX_BYTES) {
    return {
      ok: false,
      mimeType,
      approxBytes,
      error: 'File size exceeds the 5 MB limit for 201 File attachments.',
    };
  }
  return { ok: true, mimeType, approxBytes };
}

export const HR_LOCATOR_TYPES = [
  'On Official Business',
  'On Official Time',
  'Personal',
] as const;

export function hasOfficialTrackingNumber(controlNo: string): boolean {
  const clean = String(controlNo || '').trim();
  return /^(LA|AT|LS)-\d{4}-\d{4}$/.test(clean);
}

export function isApprovedForOfficialForm(status: string): boolean {
  return status === 'Approved' || status === 'Completed';
}

export function nextTrackingSequence(controlNo: string): number {
  const match = String(controlNo || '').match(/-(\d+)$/);
  if (!match) return 1;
  const num = Number(match[1]);
  return Number.isSafeInteger(num) ? num + 1 : 1;
}

export function buildPendingFilingRef(prefix: 'LA' | 'AT' | 'LS', seq: number): string {
  const year = new Date().getFullYear();
  return `REQ-${prefix}-${year}-${String(Math.max(1, seq)).padStart(4, '0')}`;
}

export function validateDecisionPayload(
  inputOrAction: unknown,
  remarksParam?: string
): {
  ok: boolean;
  error?: string;
  action?: 'Approved' | 'Disapproved';
  remarks?: string;
} {
  let action = '';
  let remarks = '';
  if (typeof inputOrAction === 'string') {
    action = inputOrAction.trim();
    remarks = String(remarksParam || '').trim();
  } else if (inputOrAction && typeof inputOrAction === 'object') {
    const obj = inputOrAction as Record<string, unknown>;
    action = String(obj.action || obj.decision || '').trim();
    remarks = String(obj.remarks !== undefined ? obj.remarks : (remarksParam || '')).trim();
  }
  if (action !== 'Approved' && action !== 'Disapproved') {
    return { ok: false, error: 'Action must be Approved or Disapproved.' };
  }
  if (action === 'Disapproved' && !remarks) {
    return { ok: false, error: 'Please provide a reason or remarks when disapproving a request.' };
  }
  return { ok: true, action, remarks };
}

export const CS_FORM6_LEAVE_OPTIONS = [
  {
    id: 'vl',
    label: 'Vacation Leave',
    checkboxLabel: 'Vacation Leave',
    legalBasis: '(Sec. 51, Rule XVI, Omnibus Rules Implementing E.O. No. 292)',
  },
  {
    id: 'fl',
    label: 'Mandatory/Forced Leave',
    checkboxLabel: 'Mandatory/Forced Leave',
    legalBasis: '(Sec. 25, Rule XVI, Omnibus Rules Implementing E.O. No. 292)',
  },
  {
    id: 'sl',
    label: 'Sick Leave',
    checkboxLabel: 'Sick Leave',
    legalBasis: '(Sec. 43, Rule XVI, Omnibus Rules Implementing E.O. No. 292)',
  },
  {
    id: 'maternity',
    label: 'Maternity Leave',
    checkboxLabel: 'Maternity Leave',
    legalBasis: '(R.A. No. 11210 / IRR issued by CSC, DOLE and SSS)',
  },
  {
    id: 'paternity',
    label: 'Paternity Leave',
    checkboxLabel: 'Paternity Leave',
    legalBasis: '(R.A. No. 8187 / CSC MC No. 71, s. 1998, as amended)',
  },
  {
    id: 'spl',
    label: 'Special Privilege Leave',
    checkboxLabel: 'Special Privilege Leave',
    legalBasis: '(Sec. 21, Rule XVI, Omnibus Rules Implementing E.O. No. 292)',
  },
  {
    id: 'solo_parent',
    label: 'Solo Parent Leave',
    checkboxLabel: 'Solo Parent Leave',
    legalBasis: '(RA No. 8972 / CSC MC No. 8, s. 2004)',
  },
  {
    id: 'study',
    label: 'Study Leave',
    checkboxLabel: 'Study Leave',
    legalBasis: '(Sec. 68, Rule XVI, Omnibus Rules Implementing E.O. No. 292)',
  },
  {
    id: 'vawc',
    label: '10-Day VAWC Leave',
    checkboxLabel: '10-Day VAWC Leave',
    legalBasis: '(RA No. 9262 / CSC MC No. 15, s. 2005)',
  },
  {
    id: 'rehab',
    label: 'Rehabilitation Privilege',
    checkboxLabel: 'Rehabilitation Privilege',
    legalBasis: '(Sec. 55, Rule XVI, Omnibus Rules Implementing E.O. No. 292)',
  },
  {
    id: 'women_special',
    label: 'Special Leave Benefits for Women',
    checkboxLabel: 'Special Leave Benefits for Women',
    legalBasis: '(RA No. 9710 / CSC MC No. 25, s. 2010)',
  },
  {
    id: 'calamity',
    label: 'Special Emergency (Calamity) Leave',
    checkboxLabel: 'Special Emergency (Calamity) Leave',
    legalBasis: '(CSC MC No. 2, s. 2012, as amended)',
  },
  {
    id: 'adoption',
    label: 'Adoption Leave',
    checkboxLabel: 'Adoption Leave',
    legalBasis: '(R.A. No. 8552)',
  },
] as const;

export function matchCsForm6LeaveOption(leaveTypeId: string, detailOption?: string): string {
  const target = `${leaveTypeId || ''} ${detailOption || ''}`.toLowerCase();
  if (target.includes('forced') || target.includes('fl')) return 'fl';
  if (target.includes('vacation') || target.includes('vl')) return 'vl';
  if (target.includes('sick') || target.includes('sl') || target.includes('vsc')) return 'sl';
  if (target.includes('maternity')) return 'maternity';
  if (target.includes('paternity')) return 'paternity';
  if (target.includes('privilege') || target.includes('spl')) return 'spl';
  if (target.includes('solo')) return 'solo_parent';
  if (target.includes('study')) return 'study';
  if (target.includes('vawc')) return 'vawc';
  if (target.includes('rehab')) return 'rehab';
  if (target.includes('women')) return 'women_special';
  if (target.includes('calamity') || target.includes('emergency')) return 'calamity';
  if (target.includes('adoption')) return 'adoption';
  return 'others';
}

export function splitFullNameParts(fullName: string): {
  lastName: string;
  firstName: string;
  middleName: string;
  last: string;
  first: string;
  middle: string;
} {
  const parts = String(fullName || '').split(',').map((s) => s.trim());
  const lastName = parts[0] || '';
  const rest = parts[1] || '';
  const restParts = rest.split(/\s+/);
  const firstName = restParts[0] || '';
  const middleName = restParts.slice(1).join(' ') || '';
  return {
    lastName,
    firstName,
    middleName,
    last: lastName,
    first: firstName,
    middle: middleName,
  };
}

export function getStatusLabelClass(status: string): string {
  switch (status) {
    case 'Approved':
    case 'Verified':
    case 'Completed':
      return 'text-teal-700 dark:text-[#7fd4b8]';
    case 'Pending':
      return 'text-amber-700 dark:text-amber-300';
    case 'Endorsed':
      return 'text-slate-700 dark:text-slate-200';
    case 'Disapproved':
    case 'Needs Renewal':
      return 'text-rose-700 dark:text-rose-300';
    case 'Cancelled':
    default:
      return 'text-[var(--app-ink-muted)]';
  }
}


