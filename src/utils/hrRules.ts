import type { SchoolEmployee, SchoolSettings } from '../types/dtr';
import type {
  FilingConflictItem,
  Hr201CategoryId,
  Hr201Document,
  HrDocRequestType,
  HrLeaveApplication,
  HrLocatorSlip,
  HrPersonnelRecord,
  HrProfileUpdateFieldKey,
  HrTravelAuthority,
  SchoolHeaderInfo,
} from '../types/hr';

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

export function sanitizeTrackingSchoolId(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/[^A-Za-z0-9-]/g, '')
    .replace(/^-+|-+$/g, '')
    .toUpperCase();
}

export function formatControlNumber(
  prefix: 'AL' | 'LA' | 'AT' | 'LS' | 'HR' | 'PU',
  year: number,
  sequence: number,
  schoolId?: string | null
): string {
  const safeSeq = Math.max(1, Math.floor(sequence) || 1);
  if (prefix === 'AL' || prefix === 'AT' || prefix === 'LS') {
    const padded = String(safeSeq).padStart(3, '0');
    const cleanSchoolId = sanitizeTrackingSchoolId(schoolId);
    return cleanSchoolId
      ? `${cleanSchoolId}-${prefix}-${year}-${padded}`
      : `${prefix}-${year}-${padded}`;
  }
  return `${prefix}-${year}-${String(safeSeq).padStart(4, '0')}`;
}

const SHORT_MONTHS_WITH_PERIOD = [
  'Jan.',
  'Feb.',
  'Mar.',
  'Apr.',
  'May',
  'Jun.',
  'Jul.',
  'Aug.',
  'Sept.',
  'Oct.',
  'Nov.',
  'Dec.',
];

export function formatShortMonthDate(iso: string | undefined): string {
  if (!iso) return '—';
  const clean = String(iso).slice(0, 10);
  if (!isValidIsoDate(clean)) return String(iso);
  const [y, m, d] = clean.split('-').map(Number);
  const monthLabel = SHORT_MONTHS_WITH_PERIOD[m - 1] || '';
  return `${monthLabel} ${d}, ${y}`;
}

export function formatShortDateRange(startDate: string, endDate: string): string {
  if (!isValidIsoDate(startDate)) return startDate || '—';
  if (!isValidIsoDate(endDate) || startDate === endDate) return formatShortMonthDate(startDate);
  return `${formatShortMonthDate(startDate)} – ${formatShortMonthDate(endDate)}`;
}

export function calculateTimeDurationLabel(startHHMM: string, endHHMM: string): string {
  const m1 = /^(\d{2}):(\d{2})$/.exec((startHHMM || '').trim());
  const m2 = /^(\d{2}):(\d{2})$/.exec((endHHMM || '').trim());
  if (!m1 || !m2) return '';
  const startMins = Number(m1[1]) * 60 + Number(m1[2]);
  const endMins = Number(m2[1]) * 60 + Number(m2[2]);
  const diff = endMins - startMins;
  if (!Number.isFinite(diff) || diff <= 0) return '';
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  const parts: string[] = [];
  if (hrs > 0) parts.push(`${hrs} hr${hrs === 1 ? '' : 's'}`);
  if (mins > 0) parts.push(`${mins} min${mins === 1 ? '' : 's'}`);
  return parts.join(' ');
}

export function formatTime12hSimple(hhmm: string): string {
  const match = /^(\d{2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!match) return hhmm || '';
  const h24 = Number(match[1]);
  const mm = match[2];
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${mm} ${suffix}`;
}

export function formatTimeRange12h(startHHMM: string, endHHMM: string): string {
  const a = formatTime12hSimple(startHHMM);
  const b = formatTime12hSimple(endHHMM);
  if (!a || !b) return '';
  return `${a} - ${b}`;
}

export function formatEmployeeScheduleSummary(
  emp: Pick<SchoolEmployee, 'scheduleType' | 'flexStart' | 'flexEnd' | 'flexOutStart' | 'flexOutEnd' | 'schedule'>
): string {
  if (emp.scheduleType === 'flextime') {
    return `Flextime (${formatTimeRange12h(
      emp.flexStart || '07:00',
      emp.flexEnd || '09:00'
    )} in · ${formatTimeRange12h(
      emp.flexOutStart || '16:00',
      emp.flexOutEnd || '18:00'
    )} out)`;
  }
  const mon = emp.schedule?.mon;
  if (!mon) return 'Standard 8-hour shift';
  return `${formatTimeRange12h(mon.amIn, mon.amOut)} / ${formatTimeRange12h(mon.pmIn, mon.pmOut)}`;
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

export const MAX_201_FILE_MB = 15;
export const MAX_201_FILE_BYTES = MAX_201_FILE_MB * 1024 * 1024;
export const MAX_MEMO_FILE_MB = 50;
export const MAX_MEMO_FILE_BYTES = MAX_MEMO_FILE_MB * 1024 * 1024;

export function detectSupportedFileMimeFromHeader(
  header: Uint8Array,
  kind: '201' | 'memo' = 'memo'
): { ok: boolean; mimeType: string; error?: string } {
  if (!header || header.length < 3) {
    return {
      ok: false,
      mimeType: '',
      error:
        kind === '201'
          ? 'Only PDF, JPEG, PNG, and WebP files are accepted for 201 File uploads.'
          : 'Only PDF, JPEG, PNG, and WebP files are accepted.',
    };
  }
  // PDF: %PDF-
  if (
    header.length >= 5 &&
    header[0] === 0x25 &&
    header[1] === 0x50 &&
    header[2] === 0x44 &&
    header[3] === 0x46 &&
    header[4] === 0x2d
  ) {
    return { ok: true, mimeType: 'application/pdf' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    header.length >= 8 &&
    header[0] === 0x89 &&
    header[1] === 0x50 &&
    header[2] === 0x4e &&
    header[3] === 0x47 &&
    header[4] === 0x0d &&
    header[5] === 0x0a &&
    header[6] === 0x1a &&
    header[7] === 0x0a
  ) {
    return { ok: true, mimeType: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return { ok: true, mimeType: 'image/jpeg' };
  }
  // WebP: RIFF....WEBP
  if (
    header.length >= 12 &&
    header[0] === 0x52 &&
    header[1] === 0x49 &&
    header[2] === 0x46 &&
    header[3] === 0x46 &&
    header[8] === 0x57 &&
    header[9] === 0x45 &&
    header[10] === 0x42 &&
    header[11] === 0x50
  ) {
    return { ok: true, mimeType: 'image/webp' };
  }
  return {
    ok: false,
    mimeType: '',
    error:
      kind === '201'
        ? 'Only PDF, JPEG, PNG, and WebP files are accepted for 201 File uploads.'
        : 'Only PDF, JPEG, PNG, and WebP files are accepted.',
  };
}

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
  if (approxBytes > MAX_201_FILE_BYTES) {
    return {
      ok: false,
      mimeType,
      approxBytes,
      error: `File size exceeds the ${MAX_201_FILE_MB} MB limit for 201 File attachments.`,
    };
  }
  return { ok: true, mimeType, approxBytes };
}

export function validateMemoFileDataUrl(dataUrl: string): {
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
      error: 'Only PDF, JPEG, PNG, and WebP files are accepted.',
    };
  }
  const cleanB64 = match[2].replace(/\s+/g, '');
  const padding = cleanB64.endsWith('==') ? 2 : cleanB64.endsWith('=') ? 1 : 0;
  const approxBytes = Math.max(0, Math.floor((cleanB64.length * 3) / 4) - padding);
  if (approxBytes > MAX_MEMO_FILE_BYTES) {
    return {
      ok: false,
      mimeType,
      approxBytes,
      error: `File size exceeds the ${MAX_MEMO_FILE_MB} MB limit.`,
    };
  }
  return { ok: true, mimeType, approxBytes };
}

export const HR_LOCATOR_TYPES = [
  'On Official Business',
  'On Official Time',
  'Personal',
] as const;

export const HR_DOC_REQUEST_TYPES: readonly HrDocRequestType[] = [
  'Certificate of First Day of Service',
  'Certificate of Employment',
  'Certificate of Employment With Compensation',
  'Certificate of Authenticated Appointment',
  'Certificate of Authenticated Payslip',
  'Others',
] as const;

export const HR_PROFILE_UPDATE_FIELDS: readonly {
  key: HrProfileUpdateFieldKey;
  label: string;
}[] = [
  { key: 'email', label: 'DepEd Email Address' },
  { key: 'mobileNumber', label: 'Contact Number' },
  { key: 'residentialAddress', label: 'Home Address' },
  { key: 'positionTitle', label: 'Position / Designation' },
  { key: 'plantillaItemNo', label: 'Plantilla Item No.' },
  { key: 'dateOfOriginalAppointment', label: 'Date of Original Appointment' },
  { key: 'dateOfLastPromotion', label: 'Date of Last Promotion' },
  { key: 'tin', label: 'TIN Number' },
  { key: 'gsisNo', label: 'GSIS BP Number' },
  { key: 'philhealthNo', label: 'PhilHealth Number' },
  { key: 'pagibigNo', label: 'Pag-IBIG MID Number' },
  { key: 'prcLicenseNo', label: 'PRC License Number' },
  { key: 'eligibility', label: 'Eligibility (LET / CSC)' },
  { key: 'highestEducation', label: 'Highest Educational Attainment' },
  { key: 'other', label: 'Other 201 Record Detail' },
] as const;

export function findOverlappingActiveFilings(params: {
  employeeKey: string;
  startDate: string;
  endDate: string;
  excludeKind?: 'leave' | 'travel' | 'locator';
  excludeId?: number;
  leaves?: HrLeaveApplication[];
  travels?: HrTravelAuthority[];
  locators?: HrLocatorSlip[];
}): FilingConflictItem[] {
  const {
    employeeKey,
    startDate,
    endDate,
    excludeKind,
    excludeId,
    leaves = [],
    travels = [],
    locators = [],
  } = params;
  if (!employeeKey || !isValidIsoDate(startDate) || !isValidIsoDate(endDate)) return [];
  const activeStatuses = new Set(['Pending', 'Endorsed', 'Approved', 'Completed']);
  const conflicts: FilingConflictItem[] = [];
  const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) =>
    isValidIsoDate(bStart) && isValidIsoDate(bEnd) && aStart <= bEnd && bStart <= aEnd;

  for (const l of leaves) {
    if (l.employeeKey !== employeeKey) continue;
    if (!activeStatuses.has(l.status)) continue;
    if (excludeKind === 'leave' && excludeId === l.id) continue;
    if (overlaps(startDate, endDate, l.startDate, l.endDate)) {
      conflicts.push({
        kind: 'leave',
        id: l.id,
        controlNo: l.controlNo,
        label: l.leaveTypeLabel,
        status: l.status,
        startDate: l.startDate,
        endDate: l.endDate,
        dateRange: formatShortDateRange(l.startDate, l.endDate),
      });
    }
  }
  for (const t of travels) {
    if (t.employeeKey !== employeeKey) continue;
    if (!activeStatuses.has(t.status)) continue;
    if (excludeKind === 'travel' && excludeId === t.id) continue;
    if (overlaps(startDate, endDate, t.startDate, t.endDate)) {
      conflicts.push({
        kind: 'travel',
        id: t.id,
        controlNo: t.controlNo,
        label: `Travel to ${t.destination}`,
        status: t.status,
        startDate: t.startDate,
        endDate: t.endDate,
        dateRange: formatShortDateRange(t.startDate, t.endDate),
      });
    }
  }
  for (const loc of locators) {
    if (loc.employeeKey !== employeeKey) continue;
    if (!activeStatuses.has(loc.status)) continue;
    if (excludeKind === 'locator' && excludeId === loc.id) continue;
    if (overlaps(startDate, endDate, loc.locatorDate, loc.locatorDate)) {
      conflicts.push({
        kind: 'locator',
        id: loc.id,
        controlNo: loc.controlNo,
        label: `Locator: ${loc.destination}`,
        status: loc.status,
        startDate: loc.locatorDate,
        endDate: loc.locatorDate,
        dateRange: formatShortMonthDate(loc.locatorDate),
      });
    }
  }
  return conflicts;
}

export function hasOfficialTrackingNumber(controlNo: string): boolean {
  const clean = String(controlNo || '').trim();
  if (!clean || /^(REQ|TMP)-/i.test(clean)) return false;
  return /^([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*-)?(AL|LA|AT|LS|HR|PU)-\d{4}-\d{3,}$/.test(clean);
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

export function computeNextYearlySequence(
  existingControlNos: string[],
  prefixes: string[],
  year: number
): number {
  const escaped = prefixes
    .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  const rx = new RegExp(`(?:^|-)(?:${escaped})-${year}-(\\d+)$`, 'i');
  let maxSeq = 0;
  for (const raw of existingControlNos) {
    const clean = String(raw || '').trim();
    if (/^(REQ|TMP)-/i.test(clean)) continue;
    const match = clean.match(rx);
    if (!match) continue;
    const num = Number(match[1]);
    if (Number.isSafeInteger(num) && num > maxSeq) maxSeq = num;
  }
  return maxSeq + 1;
}

export function buildPendingFilingRef(
  prefix: 'AL' | 'LA' | 'AT' | 'LS',
  seq: number,
  schoolId?: string | null
): string {
  const year = new Date().getFullYear();
  const cleanSchoolId = sanitizeTrackingSchoolId(schoolId);
  const padded = String(Math.max(1, seq)).padStart(3, '0');
  return cleanSchoolId
    ? `REQ-${cleanSchoolId}-${prefix}-${year}-${padded}`
    : `REQ-${prefix}-${year}-${padded}`;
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

export const DEFAULT_SCHOOL_FOOTER = {
  schoolName: 'Tinawagan National High School',
  schoolMotto: 'TNHS: Building Character, Cultivating Success.',
  schoolAddress: 'Zone 5, Tinawagan, Tigaon, Camarines Sur',
  schoolEmail: '302029@deped.gov.ph',
  schoolPhone: '09209441419',
  schoolFacebook: 'https://www.facebook.com/TinawaganNationalHighSchool',
} as const;

export function buildSchoolHeaderFromSettings(s: SchoolSettings): SchoolHeaderInfo {
  return {
    schoolName: s.schoolName,
    regionDivision: s.regionDivision,
    divisionHeaderLine: s.divisionHeaderLine,
    districtName: s.districtName,
    schoolAddress: s.schoolAddress,
    schoolMotto: s.schoolMotto,
    schoolEmail: s.schoolEmail,
    schoolPhone: s.schoolPhone,
    schoolFacebook: s.schoolFacebook,
    schoolLogoDataUrl: s.schoolLogoDataUrl,
    hrmoName: s.hrmoName || '',
    hrmoTitle: s.hrmoTitle || '',
    certifiedByName: s.certifiedByName,
    certifiedByTitle: s.certifiedByTitle,
    preparedByName: s.preparedByName,
    preparedByTitle: s.preparedByTitle,
    approvedByName: s.approvedByName,
    approvedByTitle: s.approvedByTitle,
    psdsName: s.psdsName || '',
    psdsTitle: s.psdsTitle || 'Public Schools District Supervisor',
  };
}

function isRawDepartmentCodeOrPlaceholder(value?: string): boolean {
  const clean = String(value || '').trim();
  if (!clean) return true;
  const upper = clean.toUpperCase();
  return (
    upper === 'JHS' ||
    upper === 'SHS' ||
    upper === 'NTP' ||
    upper === 'SCHOOL NAME' ||
    upper === 'DEPARTMENT' ||
    upper === 'N/A'
  );
}

export function resolveOfficialSchoolName(schoolName?: string, stationOverride?: string): string {
  const overrideClean = String(stationOverride || '').trim();
  if (!isRawDepartmentCodeOrPlaceholder(overrideClean)) {
    return overrideClean;
  }
  const schoolClean = String(schoolName || '').trim();
  if (!isRawDepartmentCodeOrPlaceholder(schoolClean)) {
    return schoolClean;
  }
  return DEFAULT_SCHOOL_FOOTER.schoolName;
}

function samePersonName(a?: string, b?: string): boolean {
  const norm = (v?: string) =>
    String(v || '')
      .toLowerCase()
      .replace(/\b(phd|edd|maed|ma|dr|mr|ms|mrs|jr|sr|ii|iii|iv)\b\.?/gi, '')
      .replace(/[^a-z0-9]/g, '');
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

export function isPrincipalOrSchoolHeadApplicant(
  applicant: { positionTitle?: string; employeeName?: string },
  header?: SchoolHeaderInfo
): boolean {
  const pos = String(applicant.positionTitle || '').trim();
  if (/\b(principal|school\s*head|oic[\s-]*principal|tic|teacher[\s-]*in[\s-]*charge)\b/i.test(pos)) {
    return true;
  }
  if (header?.certifiedByName && samePersonName(applicant.employeeName, header.certifiedByName)) {
    return true;
  }
  return false;
}

export function resolveLeaveSignatories(
  leave: { positionTitle?: string; employeeName?: string; endorsedBy?: string; approverName?: string },
  header: SchoolHeaderInfo
): {
  isPrincipalApplicant: boolean;
  hrmoName: string;
  hrmoTitle: string;
  recommendingName: string;
  recommendingTitle: string;
  finalApproverName: string;
  finalApproverTitle: string;
} {
  const isPrincipalApplicant = isPrincipalOrSchoolHeadApplicant(leave, header);
  const hrmoName = (header.hrmoName || header.preparedByName || 'SCHOOL HRMO').toUpperCase();
  const hrmoTitle = header.hrmoTitle || header.preparedByTitle || 'Administrative Officer II / HRMO';

  let recommendingName: string;
  let recommendingTitle: string;
  if (isPrincipalApplicant) {
    const customEndorser =
      leave.endorsedBy && !samePersonName(leave.endorsedBy, leave.employeeName)
        ? leave.endorsedBy
        : '';
    recommendingName = (
      customEndorser ||
      header.psdsName ||
      'PUBLIC SCHOOLS DISTRICT SUPERVISOR'
    ).toUpperCase();
    recommendingTitle = header.psdsTitle || 'Public Schools District Supervisor';
  } else {
    recommendingName = (
      leave.endorsedBy ||
      header.certifiedByName ||
      header.preparedByName ||
      ''
    ).toUpperCase();
    recommendingTitle = header.certifiedByTitle || header.preparedByTitle || 'Secondary School Principal II';
  }

  const finalApproverName = (header.approvedByName || leave.approverName || '').toUpperCase();
  const finalApproverTitle = header.approvedByTitle || 'Schools Division Superintendent';

  return {
    isPrincipalApplicant,
    hrmoName,
    hrmoTitle,
    recommendingName,
    recommendingTitle,
    finalApproverName,
    finalApproverTitle,
  };
}

export function resolveTravelSignatories(
  travel: {
    positionTitle?: string;
    employeeName?: string;
    recommendingAuthority?: string;
    approverName?: string;
  },
  header: SchoolHeaderInfo
): {
  isPrincipalApplicant: boolean;
  recommendingName: string;
  recommendingTitle: string;
  approvingAuthorityName: string;
  approvingAuthorityTitle: string;
} {
  const isPrincipalApplicant = isPrincipalOrSchoolHeadApplicant(travel, header);

  if (isPrincipalApplicant) {
    const customRec =
      travel.recommendingAuthority && !samePersonName(travel.recommendingAuthority, travel.employeeName)
        ? travel.recommendingAuthority
        : '';
    const customAppr =
      travel.approverName && !samePersonName(travel.approverName, travel.employeeName)
        ? travel.approverName
        : '';

    return {
      isPrincipalApplicant: true,
      recommendingName: (
        customRec ||
        header.psdsName ||
        'PUBLIC SCHOOLS DISTRICT SUPERVISOR'
      ).toUpperCase(),
      recommendingTitle: header.psdsTitle || 'Public Schools District Supervisor',
      approvingAuthorityName: (
        customAppr ||
        header.approvedByName ||
        'SCHOOLS DIVISION SUPERINTENDENT'
      ).toUpperCase(),
      approvingAuthorityTitle: header.approvedByTitle || 'Schools Division Superintendent',
    };
  }

  return {
    isPrincipalApplicant: false,
    recommendingName: (
      travel.recommendingAuthority ||
      header.certifiedByName ||
      ''
    ).toUpperCase(),
    recommendingTitle: header.certifiedByTitle || 'Secondary School Principal II',
    approvingAuthorityName: (
      travel.approverName ||
      header.certifiedByName ||
      header.approvedByName ||
      'APPROVING AUTHORITY'
    ).toUpperCase(),
    approvingAuthorityTitle: header.certifiedByName
      ? header.certifiedByTitle || 'Secondary School Principal II'
      : header.approvedByTitle || 'Schools Division Superintendent',
  };
}

export function resolveLocatorSignatory(
  locator: { positionTitle?: string; employeeName?: string; approverName?: string },
  header: SchoolHeaderInfo
): {
  isPrincipalApplicant: boolean;
  approvingName: string;
  approvingTitle: string;
} {
  const isPrincipalApplicant = isPrincipalOrSchoolHeadApplicant(locator, header);
  if (isPrincipalApplicant) {
    const customAppr =
      locator.approverName && !samePersonName(locator.approverName, locator.employeeName)
        ? locator.approverName
        : '';
    return {
      isPrincipalApplicant: true,
      approvingName: (
        customAppr ||
        header.psdsName ||
        'PUBLIC SCHOOLS DISTRICT SUPERVISOR'
      ).toUpperCase(),
      approvingTitle: header.psdsTitle || 'Public Schools District Supervisor',
    };
  }

  return {
    isPrincipalApplicant: false,
    approvingName: (
      locator.approverName ||
      header.certifiedByName ||
      header.approvedByName ||
      'SCHOOL HEAD'
    ).toUpperCase(),
    approvingTitle: header.certifiedByTitle || header.approvedByTitle || 'Secondary School Principal II',
  };
}

export function formatLeaveLocationLine(locationDetail?: string, isSelected?: boolean): string {
  if (!isSelected) return '';
  const clean = String(locationDetail || '').trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  if (lower === 'within the philippines' || lower === 'abroad' || lower === 'abroad (specify)') {
    return '';
  }
  return clean;
}

