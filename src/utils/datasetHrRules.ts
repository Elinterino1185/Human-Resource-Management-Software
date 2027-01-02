import type { CivilStatus, Gender } from '../types/dtr.ts';
import type { HrPersonnelRecord } from '../types/hr.ts';
import { HR_EMPLOYMENT_STATUSES, isValidIsoDate } from './hrRules.ts';

export type DataSetHrFieldKey =
  | 'plantillaItemNo'
  | 'employmentStatus'
  | 'salaryGrade'
  | 'stepIncrement'
  | 'dateOfOriginalAppointment'
  | 'dateOfLastPromotion'
  | 'tin'
  | 'gsisNo'
  | 'philhealthNo'
  | 'pagibigNo'
  | 'prcLicenseNo'
  | 'prcExpiryDate'
  | 'highestEducation'
  | 'eligibility'
  | 'bloodType'
  | 'mobileNumber'
  | 'residentialAddress'
  | 'emergencyContactName'
  | 'emergencyContactRelation'
  | 'emergencyContactPhone'
  | 'notes';

export interface DataSetHrColumnDef {
  key: DataSetHrFieldKey;
  header: string;
  hint: string;
  width: number;
  excelCol: number; // 1-based Excel column number (starts at 39 = AM)
  textFormat?: boolean;
  validationList?: string;
}

export const DATASET_HR_START_COL = 39; // Column AM

export const HR_BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

export const HR_STEP_INCREMENTS = [
  'Step 1',
  'Step 2',
  'Step 3',
  'Step 4',
  'Step 5',
  'Step 6',
  'Step 7',
  'Step 8',
] as const;

export const DATASET_HR_COLUMNS: DataSetHrColumnDef[] = [
  {
    key: 'plantillaItemNo',
    header: 'Plantilla Item No.',
    hint: 'e.g., OSEC-DECSB-TCH1-...',
    width: 24,
    excelCol: 39,
    textFormat: true,
  },
  {
    key: 'employmentStatus',
    header: 'Employment Status',
    hint: 'Permanent / Provisional / etc.',
    width: 20,
    excelCol: 40,
    validationList: `"${HR_EMPLOYMENT_STATUSES.join(',')}"`,
  },
  {
    key: 'salaryGrade',
    header: 'Salary Grade',
    hint: 'e.g., SG 11',
    width: 13,
    excelCol: 41,
  },
  {
    key: 'stepIncrement',
    header: 'Step Increment',
    hint: 'Step 1 – Step 8',
    width: 14,
    excelCol: 42,
    validationList: `"${HR_STEP_INCREMENTS.join(',')}"`,
  },
  {
    key: 'dateOfOriginalAppointment',
    header: 'Date of Original Appointment',
    hint: 'YYYY-MM-DD',
    width: 19,
    excelCol: 43,
    textFormat: true,
  },
  {
    key: 'dateOfLastPromotion',
    header: 'Date of Last Promotion',
    hint: 'YYYY-MM-DD',
    width: 18,
    excelCol: 44,
    textFormat: true,
  },
  {
    key: 'tin',
    header: 'TIN',
    hint: '000-000-000-000',
    width: 17,
    excelCol: 45,
    textFormat: true,
  },
  {
    key: 'gsisNo',
    header: 'GSIS BP No.',
    hint: '10-digit BP No.',
    width: 17,
    excelCol: 46,
    textFormat: true,
  },
  {
    key: 'philhealthNo',
    header: 'PhilHealth No.',
    hint: '00-000000000-0',
    width: 18,
    excelCol: 47,
    textFormat: true,
  },
  {
    key: 'pagibigNo',
    header: 'Pag-IBIG MID No.',
    hint: '0000-0000-0000',
    width: 18,
    excelCol: 48,
    textFormat: true,
  },
  {
    key: 'prcLicenseNo',
    header: 'PRC License No.',
    hint: '7-digit ID',
    width: 16,
    excelCol: 49,
    textFormat: true,
  },
  {
    key: 'prcExpiryDate',
    header: 'PRC Expiry Date',
    hint: 'YYYY-MM-DD',
    width: 15,
    excelCol: 50,
    textFormat: true,
  },
  {
    key: 'highestEducation',
    header: 'Highest Educational Attainment',
    hint: 'e.g., MAEd, BSEd',
    width: 24,
    excelCol: 51,
  },
  {
    key: 'eligibility',
    header: 'Eligibility',
    hint: 'e.g., RA 1080 (LET)',
    width: 20,
    excelCol: 52,
  },
  {
    key: 'bloodType',
    header: 'Blood Type',
    hint: 'A+, O+, etc.',
    width: 11,
    excelCol: 53,
    validationList: `"${HR_BLOOD_TYPES.join(',')}"`,
  },
  {
    key: 'mobileNumber',
    header: 'Mobile Number',
    hint: '09XX-XXX-XXXX',
    width: 16,
    excelCol: 54,
    textFormat: true,
  },
  {
    key: 'residentialAddress',
    header: 'Residential Address',
    hint: 'Brgy, City/Municipality, Province',
    width: 30,
    excelCol: 55,
  },
  {
    key: 'emergencyContactName',
    header: 'Emergency Contact Name',
    hint: 'Full name',
    width: 22,
    excelCol: 56,
  },
  {
    key: 'emergencyContactRelation',
    header: 'Emergency Relationship',
    hint: 'e.g., Spouse, Parent',
    width: 18,
    excelCol: 57,
  },
  {
    key: 'emergencyContactPhone',
    header: 'Emergency Phone',
    hint: '09XX-XXX-XXXX',
    width: 16,
    excelCol: 58,
    textFormat: true,
  },
  {
    key: 'notes',
    header: 'HR Notes',
    hint: 'Optional remarks',
    width: 26,
    excelCol: 59,
  },
];

export const DATASET_HR_END_COL =
  DATASET_HR_COLUMNS[DATASET_HR_COLUMNS.length - 1].excelCol; // 59 = BG

export const DATASET_HR_HEADER_PATTERNS: Record<DataSetHrFieldKey, RegExp[]> = {
  plantillaItemNo: [/\bplantilla(\s*item)?(\s*no\.?)?\b/, /\bitem\s*(no\.?|number)\b/],
  employmentStatus: [/\bemployment\s*status\b/, /\bappointment\s*status\b/, /\bemp\.?\s*status\b/],
  salaryGrade: [/\bsalary\s*grade\b/, /^sg$/],
  stepIncrement: [/\bstep\s*increment\b/, /^step$/],
  dateOfOriginalAppointment: [/\boriginal\s*appointment\b/, /\bdate\s*(of\s*)?hired\b/, /\bappointment\s*date\b/],
  dateOfLastPromotion: [/\blast\s*promotion\b/, /\bpromotion\s*date\b/],
  tin: [/^tin$/, /\btin\s*(no\.?|number)?\b/, /\btax\s*id\b/],
  gsisNo: [/\bgsis\b/],
  philhealthNo: [/\bphil\s*health\b/, /\bphic\b/],
  pagibigNo: [/\bpag-?\s*ibig\b/, /\bhdmf\b/],
  prcLicenseNo: [/\bprc\s*(license|id|no\.?|number)\b/, /^prc$/],
  prcExpiryDate: [/\bprc\s*expir/, /\blicense\s*expir/],
  highestEducation: [/\bhighest\s*educat/, /\beducational\s*attainment\b/, /^education$/],
  eligibility: [/\beligibility\b/, /\bcsc\s*elig/],
  bloodType: [/\bblood\s*type\b/],
  mobileNumber: [/\bmobile(\s*(no\.?|number))?\b/, /\bcontact\s*(no\.?|number)\b/, /\bcell\s*(phone|no\.?)?\b/],
  residentialAddress: [/\bresidential\s*address\b/, /\bhome\s*address\b/, /^address$/],
  emergencyContactName: [/\bemergency\s*contact(\s*name)?\b(?!.*\b(phone|no|number|relation)\b)/],
  emergencyContactRelation: [/\bemergency\s*(contact\s*)?relation/, /^relationship$/],
  emergencyContactPhone: [/\bemergency\s*(contact\s*)?(phone|no\.?|number|mobile)\b/],
  notes: [/\bhr\s*(notes|remarks)\b/, /^remarks$/, /^notes$/],
};

export interface PartialDataSetHrRow {
  empNo: string;
  fullName: string;
  department: string;
  positionTitle: string;
  email: string;
  fields: Partial<Record<DataSetHrFieldKey, string>>;
}

function normalizeNameKey(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

function normalizeEmpNoKey(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

function slugify(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

export function normalizeHrDateString(raw: unknown): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  if (isValidIsoDate(text)) return text;

  const ymd = text.match(/^(\d{4})[\/.](\d{1,2})[\/.](\d{1,2})$/);
  if (ymd) {
    const candidate = `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
    return isValidIsoDate(candidate) ? candidate : '';
  }

  const mdy = text.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (mdy) {
    const candidate = `${mdy[3]}-${mdy[1].padStart(2, '0')}-${mdy[2].padStart(2, '0')}`;
    return isValidIsoDate(candidate) ? candidate : '';
  }

  return '';
}

export function normalizeEmploymentStatus(raw: unknown): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const low = text.toLowerCase();
  const exact = HR_EMPLOYMENT_STATUSES.find((s) => s.toLowerCase() === low);
  if (exact) return exact;
  if (low.includes('job order') || low === 'jo' || low === 'cos' || low.includes('service')) {
    return 'Job Order / COS';
  }
  if (low.includes('detail') || low.includes('reassign')) {
    return 'Detailed / Reassigned';
  }
  if (low.includes('substitut')) return 'Substitute';
  if (low.includes('contract')) return 'Contractual';
  if (low.includes('provis') || low.includes('temp') || low.includes('probat')) {
    return 'Provisional';
  }
  if (low.includes('perm') || low.includes('regular')) return 'Permanent';
  return text.slice(0, 60);
}

export function normalizeStepIncrement(raw: unknown): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const m = text.match(/^(?:step\s*)?([1-8])$/i);
  if (m) return `Step ${m[1]}`;
  return text.slice(0, 30);
}

export function normalizeSalaryGrade(raw: unknown): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const m = text.match(/^(?:sg[\s\-]*)?(\d{1,2})$/i);
  if (m) return `SG ${Number(m[1])}`;
  return text.slice(0, 40);
}

export function normalizeBloodType(raw: unknown): string {
  const text = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  if (!text) return '';
  return (HR_BLOOD_TYPES as readonly string[]).includes(text) ? text : text.slice(0, 20);
}

export function normalizeDataSetHrField(key: DataSetHrFieldKey, raw: unknown): string {
  if (
    key === 'dateOfOriginalAppointment' ||
    key === 'dateOfLastPromotion' ||
    key === 'prcExpiryDate'
  ) {
    return normalizeHrDateString(raw);
  }
  if (key === 'employmentStatus') return normalizeEmploymentStatus(raw);
  if (key === 'stepIncrement') return normalizeStepIncrement(raw);
  if (key === 'salaryGrade') return normalizeSalaryGrade(raw);
  if (key === 'bloodType') return normalizeBloodType(raw);
  const maxLen = key === 'notes' ? 1000 : key === 'residentialAddress' ? 300 : 160;
  return String(raw ?? '').trim().slice(0, maxLen);
}

export function buildStableHrEmployeeKey(
  empNo: string,
  fullName: string,
  existingPersonnel: Pick<HrPersonnelRecord, 'employeeKey' | 'empNo' | 'fullName'>[],
  existingEmployees: { id: string; empNo: string; name: string }[] = []
): string {
  const empNoKey = normalizeEmpNoKey(empNo);
  const nameKey = normalizeNameKey(fullName);

  if (empNoKey) {
    const hrMatch = existingPersonnel.find((p) => normalizeEmpNoKey(p.empNo) === empNoKey);
    if (hrMatch) return hrMatch.employeeKey;
  }
  if (nameKey) {
    const hrMatch = existingPersonnel.find((p) => normalizeNameKey(p.fullName) === nameKey);
    if (hrMatch) return hrMatch.employeeKey;
  }

  if (empNoKey) {
    const empMatch = existingEmployees.find((e) => normalizeEmpNoKey(e.empNo) === empNoKey);
    if (empMatch) return empMatch.id;
  }
  if (nameKey) {
    const empMatch = existingEmployees.find((e) => normalizeNameKey(e.name) === nameKey);
    if (empMatch) return empMatch.id;
  }

  if (empNoKey) {
    const cleanEmpNo = slugify(empNo);
    if (cleanEmpNo) return `empno_${cleanEmpNo}`;
  }
  const cleanName = slugify(fullName);
  return cleanName ? `hr_${cleanName}` : `hr_${Date.now()}`;
}

export function mergeHrPersonnelFromDataSetRow(
  row: PartialDataSetHrRow,
  employeeKey: string,
  existing?: HrPersonnelRecord | null,
  qualifiers?: {
    gender?: Gender;
    civilStatus?: CivilStatus;
    isSoloParent?: boolean;
  }
): Omit<HrPersonnelRecord, 'id' | 'updatedAt'> {
  const pick = (key: DataSetHrFieldKey, fallback = ''): string => {
    const incoming = row.fields[key]?.trim() ?? '';
    if (incoming) return incoming;
    const prev = existing?.[key]?.trim() ?? '';
    return prev || fallback;
  };

  return {
    employeeKey,
    empNo: row.empNo.trim() || existing?.empNo || '',
    fullName: row.fullName.trim() || existing?.fullName || '',
    department: row.department.trim() || existing?.department || 'JHS',
    positionTitle: row.positionTitle.trim() || existing?.positionTitle || '',
    plantillaItemNo: pick('plantillaItemNo'),
    employmentStatus: pick('employmentStatus', 'Permanent'),
    salaryGrade: pick('salaryGrade'),
    stepIncrement: pick('stepIncrement', 'Step 1'),
    dateOfOriginalAppointment: pick('dateOfOriginalAppointment'),
    dateOfLastPromotion: pick('dateOfLastPromotion'),
    tin: pick('tin'),
    gsisNo: pick('gsisNo'),
    philhealthNo: pick('philhealthNo'),
    pagibigNo: pick('pagibigNo'),
    prcLicenseNo: pick('prcLicenseNo'),
    prcExpiryDate: pick('prcExpiryDate'),
    highestEducation: pick('highestEducation'),
    eligibility: pick('eligibility'),
    bloodType: pick('bloodType'),
    mobileNumber: pick('mobileNumber'),
    email: row.email.trim() || existing?.email || '',
    residentialAddress: pick('residentialAddress'),
    emergencyContactName: pick('emergencyContactName'),
    emergencyContactRelation: pick('emergencyContactRelation'),
    emergencyContactPhone: pick('emergencyContactPhone'),
    notes: pick('notes'),
    gender: qualifiers?.gender || existing?.gender || 'unspecified',
    civilStatus: qualifiers?.civilStatus || existing?.civilStatus || 'unspecified',
    isSoloParent: qualifiers?.isSoloParent ?? existing?.isSoloParent ?? false,
  };
}
