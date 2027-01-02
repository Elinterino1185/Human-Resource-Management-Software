import { randomUUID } from 'node:crypto';
import type { Database } from 'sql.js';
import {
  commitSqliteChanges,
  deleteBlobRef,
  getSqliteDbHandle,
  isBlobRef,
  saveBlobFromDataUrl,
} from '../../serverSqlite.ts';
import {
  compute201Completeness,
  computeNextYearlySequence,
  findOverlappingActiveFilings,
  formatControlNumber,
  hasOfficialTrackingNumber,
  HR_DOC_REQUEST_TYPES,
  isValidIsoDate,
  sanitizeTrackingSchoolId,
  sanitizeUploadFileName,
  validate201FileDataUrl,
} from '../utils/hrRules.ts';
import { buildDocumentSyncKey } from '../utils/hrSyncRules.ts';
import type {
  FilingConflictItem,
  Hr201Document,
  HrDocRequestStatus,
  HrDocRequestType,
  HrDocumentRequest,
  HrEmployeeAccount,
  HrLeaveApplication,
  HrLocatorSlip,
  HrLocatorType,
  HrPersonnelRecord,
  HrProfileUpdateFieldKey,
  HrProfileUpdateRequest,
  HrProfileUpdateStatus,
  HrRequestStatus,
  HrSchoolMemoItem,
  HrSchoolMemoKind,
  HrSummaryPayload,
  HrTravelAccompanyingPerson,
  HrTravelAuthority,
  HrTravelFundSource,
  HrTravelScope,
  HrTravelType,
} from '../types/hr.ts';

export interface SqliteEmployeeAccountRow {
  id: number;
  employeeKey: string;
  employeeName: string;
  empNo: string;
  department: string;
  positionTitle: string;
  username: string;
  passwordHash: string;
  googleEmail: string;
  active: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string;
  createdAt: Date;
  updatedAt: Date;
}

type SqlRow = Record<string, unknown>;

function allRows(db: Database, sql: string, params: (string | number | null)[] = []): SqlRow[] {
  const stmt = db.prepare(sql);
  const rows: SqlRow[] = [];
  try {
    if (params.length > 0) stmt.bind(params);
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as SqlRow);
    }
    return rows;
  } finally {
    stmt.free();
  }
}

function getConfiguredSchoolIdSqlite(db: Database): string {
  try {
    const row = oneRow(db, "SELECT value_json FROM workspace_kv WHERE key = 'settings' LIMIT 1");
    if (row && row['value_json']) {
      const parsed = JSON.parse(String(row['value_json'])) as Record<string, unknown>;
      const fromSchoolId = sanitizeTrackingSchoolId(String(parsed.schoolId || ''));
      if (fromSchoolId) return fromSchoolId;
      const fromStation = sanitizeTrackingSchoolId(String(parsed.stationCode || ''));
      if (fromStation) return fromStation;
    }
  } catch {
    // ignore malformed settings JSON
  }
  return sanitizeTrackingSchoolId(process.env.SCHOOL_ID || '');
}

function oneRow(db: Database, sql: string, params: (string | number | null)[] = []): SqlRow | null {
  const stmt = db.prepare(sql);
  try {
    if (params.length > 0) stmt.bind(params);
    if (!stmt.step()) return null;
    return stmt.getAsObject() as SqlRow;
  } finally {
    stmt.free();
  }
}

function runStmt(db: Database, sql: string, params: (string | number | null)[] = []): void {
  const stmt = db.prepare(sql);
  try {
    stmt.run(params);
  } finally {
    stmt.free();
  }
}

function s(v: unknown, max = 400): string {
  return String(v ?? '').trim().slice(0, max);
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : v == null ? '' : String(v);
}

function mapPersonnel(row: SqlRow): HrPersonnelRecord {
  return {
    id: Number(row['id']),
    employeeKey: str(row['employee_key']),
    empNo: str(row['emp_no']),
    fullName: str(row['full_name']),
    department: str(row['department']) || 'JHS',
    positionTitle: str(row['position_title']),
    plantillaItemNo: str(row['plantilla_item_no']),
    employmentStatus: str(row['employment_status']) || 'Permanent',
    salaryGrade: str(row['salary_grade']),
    stepIncrement: str(row['step_increment']) || 'Step 1',
    dateOfOriginalAppointment: str(row['date_of_original_appointment']),
    dateOfLastPromotion: str(row['date_of_last_promotion']),
    tin: str(row['tin']),
    gsisNo: str(row['gsis_no']),
    philhealthNo: str(row['philhealth_no']),
    pagibigNo: str(row['pagibig_no']),
    prcLicenseNo: str(row['prc_license_no']),
    prcExpiryDate: str(row['prc_expiry_date']),
    highestEducation: str(row['highest_education']),
    eligibility: str(row['eligibility']),
    bloodType: str(row['blood_type']),
    mobileNumber: str(row['mobile_number']),
    email: str(row['email']),
    residentialAddress: str(row['residential_address']),
    emergencyContactName: str(row['emergency_contact_name']),
    emergencyContactRelation: str(row['emergency_contact_relation']),
    emergencyContactPhone: str(row['emergency_contact_phone']),
    notes: str(row['notes']),
    gender: (['male', 'female', 'unspecified'].includes(str(row['gender']))
      ? str(row['gender'])
      : 'unspecified') as HrPersonnelRecord['gender'],
    civilStatus: (['single', 'married', 'widowed', 'separated', 'unspecified'].includes(
      str(row['civil_status'])
    )
      ? str(row['civil_status'])
      : 'unspecified') as HrPersonnelRecord['civilStatus'],
    isSoloParent: Boolean(Number(row['is_solo_parent'])),
    updatedAt: str(row['updated_at']) || undefined,
  };
}

function mapDoc(row: SqlRow): Hr201Document {
  const status = str(row['verification_status']);
  const fileUrl = str(row['file_data_url']);
  const hasFileCol = row['has_file'];
  return {
    id: Number(row['id']),
    employeeKey: str(row['employee_key']),
    employeeName: str(row['employee_name']),
    category: str(row['category']) as Hr201Document['category'],
    documentTitle: str(row['document_title']),
    documentNumber: str(row['document_number']),
    dateIssued: str(row['date_issued']),
    expiryDate: str(row['expiry_date']),
    fileName: str(row['file_name']),
    mimeType: str(row['mime_type']),
    fileSizeBytes: Number(row['file_size_bytes'] || 0),
    hasFile: hasFileCol !== undefined ? Boolean(Number(hasFileCol)) : fileUrl.length > 0,
    verificationStatus: (['Pending', 'Verified', 'Needs Renewal'].includes(status)
      ? status
      : 'Pending') as Hr201Document['verificationStatus'],
    remarks: str(row['remarks']),
    uploadedBy: str(row['uploaded_by']),
    createdAt: str(row['created_at']) || new Date().toISOString(),
  };
}

function mapLeave(row: SqlRow): HrLeaveApplication {
  return {
    id: Number(row['id']),
    controlNo: str(row['control_no']),
    employeeKey: str(row['employee_key']),
    employeeName: str(row['employee_name']),
    empNo: str(row['emp_no']),
    department: str(row['department']) || 'JHS',
    positionTitle: str(row['position_title']),
    monthlySalary: Number(row['monthly_salary'] || 0),
    leaveTypeId: str(row['leave_type_id']),
    leaveTypeLabel: str(row['leave_type_label']),
    withPay: Boolean(Number(row['with_pay'])),
    dateFiled: str(row['date_filed']),
    startDate: str(row['start_date']),
    endDate: str(row['end_date']),
    workingDays: Number(row['working_days'] || 1),
    commutation: str(row['commutation']) === 'Requested' ? 'Requested' : 'Not Requested',
    locationDetail: str(row['location_detail']),
    leaveDetailOption: str(row['leave_detail_option']),
    sickIllness: str(row['sick_illness']),
    reason: str(row['reason']),
    creditBalanceAtFiling: Number(row['credit_balance_at_filing'] || 0),
    creditsAsOf: str(row['credits_as_of']),
    endorsedBy: str(row['endorsed_by']),
    endorsedAt: str(row['endorsed_at']),
    status: str(row['status']) as HrRequestStatus,
    approverName: str(row['approver_name']),
    approverRemarks: str(row['approver_remarks']),
    decidedAt: str(row['decided_at']),
    postedToDtr: Boolean(Number(row['posted_to_dtr'])),
    createdAt: str(row['created_at']) || new Date().toISOString(),
    updatedAt: str(row['updated_at']) || new Date().toISOString(),
  };
}

function mapTravel(row: SqlRow): HrTravelAuthority {
  let accompanying: HrTravelAccompanyingPerson[] = [];
  try {
    const parsed = JSON.parse(str(row['accompanying_personnel_json']) || '[]');
    if (Array.isArray(parsed)) accompanying = parsed as HrTravelAccompanyingPerson[];
  } catch {
    accompanying = [];
  }
  return {
    id: Number(row['id']),
    controlNo: str(row['control_no']),
    employeeKey: str(row['employee_key']),
    employeeName: str(row['employee_name']),
    empNo: str(row['emp_no']),
    department: str(row['department']) || 'JHS',
    positionTitle: str(row['position_title']),
    permanentStation: str(row['permanent_station']),
    accompanyingPersonnel: accompanying,
    dateFiled: str(row['date_filed']),
    travelScope: str(row['travel_scope']) as HrTravelScope,
    travelType: str(row['travel_type']) as HrTravelType,
    destination: str(row['destination']),
    venue: str(row['venue']),
    hostOfActivity: str(row['host_of_activity']),
    purpose: str(row['purpose']),
    memoReference: str(row['memo_reference']),
    startDate: str(row['start_date']),
    endDate: str(row['end_date']),
    estimatedDays: Number(row['estimated_days'] || 1),
    fundSource: str(row['fund_source']) as HrTravelFundSource,
    estimatedExpense: Number(row['estimated_expense'] || 0),
    itineraryNotes: str(row['itinerary_notes']),
    recommendingAuthority: str(row['recommending_authority']),
    recommendedAt: str(row['recommended_at']),
    status: str(row['status']) as HrRequestStatus,
    approverName: str(row['approver_name']),
    approverRemarks: str(row['approver_remarks']),
    decidedAt: str(row['decided_at']),
    postedToDtr: Boolean(Number(row['posted_to_dtr'])),
    createdAt: str(row['created_at']) || new Date().toISOString(),
    updatedAt: str(row['updated_at']) || new Date().toISOString(),
  };
}

function mapLocator(row: SqlRow): HrLocatorSlip {
  const rawType = str(row['locator_type']);
  const locatorType: HrLocatorType =
    rawType === 'On Official Time' || rawType === 'Personal'
      ? rawType
      : 'On Official Business';
  return {
    id: Number(row['id']),
    controlNo: str(row['control_no']),
    employeeKey: str(row['employee_key']),
    employeeName: str(row['employee_name']),
    empNo: str(row['emp_no']),
    department: str(row['department']) || 'JHS',
    positionTitle: str(row['position_title']),
    permanentStation: str(row['permanent_station']),
    dateFiled: str(row['date_filed']),
    locatorDate: str(row['locator_date']),
    timeRange: str(row['time_range']),
    locatorType,
    destination: str(row['destination']),
    purpose: str(row['purpose']),
    status: str(row['status']) as HrRequestStatus,
    approverName: str(row['approver_name']),
    approverRemarks: str(row['approver_remarks']),
    decidedAt: str(row['decided_at']),
    postedToDtr: Boolean(Number(row['posted_to_dtr'])),
    createdAt: str(row['created_at']) || new Date().toISOString(),
    updatedAt: str(row['updated_at']) || new Date().toISOString(),
  };
}

function mapInternalAccount(row: SqlRow): SqliteEmployeeAccountRow {
  const createdStr = str(row['created_at']) || new Date().toISOString();
  const updatedStr = str(row['updated_at']) || new Date().toISOString();
  return {
    id: Number(row['id']),
    employeeKey: str(row['employee_key']),
    employeeName: str(row['employee_name']),
    empNo: str(row['emp_no']),
    department: str(row['department']) || 'JHS',
    positionTitle: str(row['position_title']),
    username: str(row['username']),
    passwordHash: str(row['password_hash']),
    googleEmail: str(row['google_email']),
    active: Boolean(Number(row['active'])),
    mustChangePassword: Boolean(Number(row['must_change_password'])),
    lastLoginAt: str(row['last_login_at']),
    createdAt: new Date(createdStr),
    updatedAt: new Date(updatedStr),
  };
}

function mapPublicAccount(row: SqlRow): HrEmployeeAccount {
  const passwordHash = str(row['password_hash']);
  return {
    id: Number(row['id']),
    employeeKey: str(row['employee_key']),
    employeeName: str(row['employee_name']),
    empNo: str(row['emp_no']),
    department: str(row['department']) || 'JHS',
    positionTitle: str(row['position_title']),
    username: str(row['username']),
    hasPassword: passwordHash.length > 0,
    googleEmail: str(row['google_email']),
    active: Boolean(Number(row['active'])),
    mustChangePassword: Boolean(Number(row['must_change_password'])),
    lastLoginAt: str(row['last_login_at']),
    createdAt: str(row['created_at']) || new Date().toISOString(),
    updatedAt: str(row['updated_at']) || new Date().toISOString(),
  };
}

function upsertPersonnelStmt(
  db: Database,
  record: Omit<HrPersonnelRecord, 'id' | 'updatedAt'>,
  nowIso: string
): HrPersonnelRecord {
  runStmt(
    db,
    `INSERT INTO hr_personnel_records (
       employee_key, emp_no, full_name, department, position_title,
       plantilla_item_no, employment_status, salary_grade, step_increment,
       date_of_original_appointment, date_of_last_promotion,
       tin, gsis_no, philhealth_no, pagibig_no,
       prc_license_no, prc_expiry_date, highest_education, eligibility,
       blood_type, mobile_number, email, residential_address,
       emergency_contact_name, emergency_contact_relation, emergency_contact_phone,
       notes, gender, civil_status, is_solo_parent, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(employee_key) DO UPDATE SET
       emp_no = excluded.emp_no,
       full_name = excluded.full_name,
       department = excluded.department,
       position_title = excluded.position_title,
       plantilla_item_no = excluded.plantilla_item_no,
       employment_status = excluded.employment_status,
       salary_grade = excluded.salary_grade,
       step_increment = excluded.step_increment,
       date_of_original_appointment = excluded.date_of_original_appointment,
       date_of_last_promotion = excluded.date_of_last_promotion,
       tin = excluded.tin,
       gsis_no = excluded.gsis_no,
       philhealth_no = excluded.philhealth_no,
       pagibig_no = excluded.pagibig_no,
       prc_license_no = excluded.prc_license_no,
       prc_expiry_date = excluded.prc_expiry_date,
       highest_education = excluded.highest_education,
       eligibility = excluded.eligibility,
       blood_type = excluded.blood_type,
       mobile_number = excluded.mobile_number,
       email = excluded.email,
       residential_address = excluded.residential_address,
       emergency_contact_name = excluded.emergency_contact_name,
       emergency_contact_relation = excluded.emergency_contact_relation,
       emergency_contact_phone = excluded.emergency_contact_phone,
       notes = excluded.notes,
       gender = excluded.gender,
       civil_status = excluded.civil_status,
       is_solo_parent = excluded.is_solo_parent,
       updated_at = excluded.updated_at`,
    [
      record.employeeKey,
      record.empNo,
      record.fullName,
      record.department || 'JHS',
      record.positionTitle,
      record.plantillaItemNo,
      record.employmentStatus || 'Permanent',
      record.salaryGrade,
      record.stepIncrement || 'Step 1',
      record.dateOfOriginalAppointment,
      record.dateOfLastPromotion,
      record.tin,
      record.gsisNo,
      record.philhealthNo,
      record.pagibigNo,
      record.prcLicenseNo,
      record.prcExpiryDate,
      record.highestEducation,
      record.eligibility,
      record.bloodType,
      record.mobileNumber,
      record.email,
      record.residentialAddress,
      record.emergencyContactName,
      record.emergencyContactRelation,
      record.emergencyContactPhone,
      record.notes,
      record.gender || 'unspecified',
      record.civilStatus || 'unspecified',
      record.isSoloParent ? 1 : 0,
      nowIso,
    ]
  );
  const saved = oneRow(db, 'SELECT * FROM hr_personnel_records WHERE employee_key = ?', [
    record.employeeKey,
  ]);
  if (!saved) throw new Error('Failed to persist personnel record in SQLite.');
  return mapPersonnel(saved);
}

export async function getHrSummarySqlite(): Promise<HrSummaryPayload> {
  const db = await getSqliteDbHandle();
  const personnelRows = allRows(db, 'SELECT employee_key FROM hr_personnel_records');
  const docCats = allRows(
    db,
    'SELECT employee_key, category, verification_status FROM hr_201_documents'
  );
  const leaves = allRows(db, 'SELECT status FROM hr_leave_applications');
  const travels = allRows(db, 'SELECT status FROM hr_travel_authorities');
  const docRequests = allRows(db, 'SELECT status FROM hr_doc_requests');
  const profileUpdates = allRows(db, 'SELECT status FROM hr_profile_update_requests');
  const memoCountRow = oneRow(db, 'SELECT COUNT(*) AS cnt FROM hr_school_memos');

  const docsByEmp = new Map<string, { category: Hr201Document['category'] }[]>();
  let verifiedDocuments = 0;
  for (const d of docCats) {
    if (str(d['verification_status']) === 'Verified') verifiedDocuments += 1;
    const key = str(d['employee_key']);
    const list = docsByEmp.get(key) || [];
    list.push({ category: str(d['category']) as Hr201Document['category'] });
    docsByEmp.set(key, list);
  }

  const allKeys = new Set<string>([
    ...personnelRows.map((p) => str(p['employee_key'])),
    ...docsByEmp.keys(),
  ]);
  let complete201Count = 0;
  for (const key of allKeys) {
    const comp = compute201Completeness(docsByEmp.get(key) || []);
    if (comp.percentage === 100) complete201Count += 1;
  }

  return {
    personnelCount: personnelRows.length,
    complete201Count,
    totalDocuments: docCats.length,
    verifiedDocuments,
    pendingLeaves: leaves.filter((l) => {
      const st = str(l['status']);
      return st === 'Pending' || st === 'Endorsed';
    }).length,
    approvedLeaves: leaves.filter((l) => str(l['status']) === 'Approved').length,
    pendingTravels: travels.filter((t) => {
      const st = str(t['status']);
      return st === 'Pending' || st === 'Endorsed';
    }).length,
    approvedTravels: travels.filter((t) => {
      const st = str(t['status']);
      return st === 'Approved' || st === 'Completed';
    }).length,
    pendingDocRequests: docRequests.filter((r) => {
      const st = str(r['status']);
      return st === 'Pending' || st === 'Processing';
    }).length,
    pendingProfileUpdates: profileUpdates.filter((p) => str(p['status']) === 'Pending').length,
    schoolMemosCount: Number(memoCountRow?.['cnt'] || 0),
  };
}

export async function listHrPersonnelSqlite(): Promise<HrPersonnelRecord[]> {
  const db = await getSqliteDbHandle();
  const rows = allRows(db, 'SELECT * FROM hr_personnel_records ORDER BY full_name ASC');
  return rows.map(mapPersonnel);
}

export async function upsertHrPersonnelSqlite(
  record: Omit<HrPersonnelRecord, 'id' | 'updatedAt'>
): Promise<HrPersonnelRecord> {
  const db = await getSqliteDbHandle();
  const saved = upsertPersonnelStmt(db, record, new Date().toISOString());
  commitSqliteChanges();
  return saved;
}

export async function bulkUpsertHrPersonnelSqlite(
  records: Omit<HrPersonnelRecord, 'id' | 'updatedAt'>[]
): Promise<HrPersonnelRecord[]> {
  if (records.length === 0) return [];
  const db = await getSqliteDbHandle();
  const nowIso = new Date().toISOString();
  const savedItems: HrPersonnelRecord[] = [];
  db.run('BEGIN TRANSACTION');
  try {
    for (const record of records) {
      savedItems.push(upsertPersonnelStmt(db, record, nowIso));
    }
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
  commitSqliteChanges();
  return savedItems;
}

export async function listHr201DocumentsSqlite(employeeKey?: string): Promise<Hr201Document[]> {
  const db = await getSqliteDbHandle();
  const baseSql = `SELECT id, employee_key, employee_name, category, document_title,
       document_number, date_issued, expiry_date, file_name, mime_type,
       file_size_bytes, (length(file_data_url) > 0) AS has_file,
       verification_status, remarks, uploaded_by, created_at
     FROM hr_201_documents`;
  const rows = employeeKey
    ? allRows(db, `${baseSql} WHERE employee_key = ? ORDER BY created_at DESC, id DESC`, [
        employeeKey,
      ])
    : allRows(db, `${baseSql} ORDER BY created_at DESC, id DESC`);
  return rows.map(mapDoc);
}

export async function createHr201DocumentSqlite(input: {
  employeeKey: string;
  employeeName: string;
  category: string;
  documentTitle: string;
  documentNumber: string;
  dateIssued: string;
  expiryDate: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  fileDataUrl: string;
  remarks: string;
  uploadedBy: string;
}): Promise<Hr201Document> {
  const db = await getSqliteDbHandle();
  const nowIso = new Date().toISOString();
  const savedBlob = saveBlobFromDataUrl('doc201', input.fileDataUrl);
  const createdNewBlob = Boolean(savedBlob.blobRef && !isBlobRef(input.fileDataUrl));
  db.run('BEGIN TRANSACTION');
  let newId = 0;
  try {
    runStmt(
      db,
      `INSERT INTO hr_201_documents (
         employee_key, employee_name, category, document_title, document_number,
         date_issued, expiry_date, file_name, mime_type, file_size_bytes,
         file_data_url, verification_status, remarks, uploaded_by, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?)`,
      [
        input.employeeKey,
        input.employeeName,
        input.category,
        input.documentTitle,
        input.documentNumber,
        input.dateIssued,
        input.expiryDate,
        input.fileName,
        input.mimeType || savedBlob.mimeType,
        input.fileSizeBytes || savedBlob.fileSizeBytes,
        savedBlob.blobRef,
        input.remarks,
        input.uploadedBy,
        nowIso,
      ]
    );
    newId = Number(oneRow(db, 'SELECT last_insert_rowid() AS id')?.['id'] || 0);
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    if (createdNewBlob) {
      deleteBlobRef(savedBlob.blobRef);
    }
    throw err;
  }
  commitSqliteChanges();
  const row = oneRow(
    db,
    `SELECT id, employee_key, employee_name, category, document_title, document_number,
            date_issued, expiry_date, file_name, mime_type, file_size_bytes,
            (length(file_data_url) > 0) AS has_file,
            verification_status, remarks, uploaded_by, created_at
     FROM hr_201_documents WHERE id = ?`,
    [newId]
  );
  if (!row) throw new Error('Failed to load created 201 document.');
  return mapDoc(row);
}

export async function getHr201DocumentFileSqlite(id: number): Promise<{
  fileName: string;
  mimeType: string;
  fileDataUrl: string;
} | null> {
  const db = await getSqliteDbHandle();
  const row = oneRow(
    db,
    'SELECT file_name, mime_type, file_data_url FROM hr_201_documents WHERE id = ? LIMIT 1',
    [id]
  );
  if (!row) return null;
  return {
    fileName: str(row['file_name']),
    mimeType: str(row['mime_type']),
    fileDataUrl: str(row['file_data_url']),
  };
}

export async function updateHr201DocumentStatusSqlite(
  id: number,
  verificationStatus: 'Pending' | 'Verified' | 'Needs Renewal',
  remarks?: string
): Promise<Hr201Document | null> {
  const db = await getSqliteDbHandle();
  if (remarks !== undefined) {
    runStmt(
      db,
      'UPDATE hr_201_documents SET verification_status = ?, remarks = ? WHERE id = ?',
      [verificationStatus, remarks, id]
    );
  } else {
    runStmt(db, 'UPDATE hr_201_documents SET verification_status = ? WHERE id = ?', [
      verificationStatus,
      id,
    ]);
  }
  const updated = oneRow(
    db,
    `SELECT id, employee_key, employee_name, category, document_title, document_number,
            date_issued, expiry_date, file_name, mime_type, file_size_bytes,
            (length(file_data_url) > 0) AS has_file,
            verification_status, remarks, uploaded_by, created_at
     FROM hr_201_documents WHERE id = ?`,
    [id]
  );
  if (!updated) return null;
  commitSqliteChanges();
  return mapDoc(updated);
}

export async function updateHr201DocumentMetadataSqlite(
  id: number,
  patch: {
    employeeKey?: string;
    employeeName?: string;
    documentTitle?: string;
    documentNumber?: string;
    dateIssued?: string;
    expiryDate?: string;
    remarks?: string;
  }
): Promise<Hr201Document | null> {
  const db = await getSqliteDbHandle();
  const existing = oneRow(db, 'SELECT id FROM hr_201_documents WHERE id = ?', [id]);
  if (!existing) return null;

  const sets: string[] = [];
  const vals: (string | number | null)[] = [];
  if (patch.employeeKey !== undefined) {
    sets.push('employee_key = ?');
    vals.push(patch.employeeKey);
  }
  if (patch.employeeName !== undefined) {
    sets.push('employee_name = ?');
    vals.push(patch.employeeName);
  }
  if (patch.documentTitle !== undefined) {
    sets.push('document_title = ?');
    vals.push(patch.documentTitle);
  }
  if (patch.documentNumber !== undefined) {
    sets.push('document_number = ?');
    vals.push(patch.documentNumber);
  }
  if (patch.dateIssued !== undefined) {
    sets.push('date_issued = ?');
    vals.push(patch.dateIssued);
  }
  if (patch.expiryDate !== undefined) {
    sets.push('expiry_date = ?');
    vals.push(patch.expiryDate);
  }
  if (patch.remarks !== undefined) {
    sets.push('remarks = ?');
    vals.push(patch.remarks);
  }

  if (sets.length > 0) {
    vals.push(id);
    runStmt(db, `UPDATE hr_201_documents SET ${sets.join(', ')} WHERE id = ?`, vals);
    commitSqliteChanges();
  }

  const updated = oneRow(
    db,
    `SELECT id, employee_key, employee_name, category, document_title, document_number,
            date_issued, expiry_date, file_name, mime_type, file_size_bytes,
            (length(file_data_url) > 0) AS has_file,
            verification_status, remarks, uploaded_by, created_at
     FROM hr_201_documents WHERE id = ?`,
    [id]
  );
  return updated ? mapDoc(updated) : null;
}

export async function deleteHr201DocumentSqlite(id: number): Promise<boolean> {
  const db = await getSqliteDbHandle();
  const existing = oneRow(db, 'SELECT id, file_data_url FROM hr_201_documents WHERE id = ?', [id]);
  if (!existing) return false;
  const oldBlobRef = str(existing['file_data_url']);
  runStmt(db, 'DELETE FROM hr_201_documents WHERE id = ?', [id]);
  commitSqliteChanges();
  deleteBlobRef(oldBlobRef);
  return true;
}

export async function listHrLeaveApplicationsSqlite(): Promise<HrLeaveApplication[]> {
  const db = await getSqliteDbHandle();
  const rows = allRows(db, 'SELECT * FROM hr_leave_applications ORDER BY created_at DESC, id DESC');
  return rows.map(mapLeave);
}

export async function createHrLeaveApplicationSqlite(input: {
  employeeKey: string;
  employeeName: string;
  empNo: string;
  department: string;
  positionTitle: string;
  monthlySalary: number;
  leaveTypeId: string;
  leaveTypeLabel: string;
  withPay: boolean;
  dateFiled: string;
  startDate: string;
  endDate: string;
  workingDays: number;
  commutation: 'Not Requested' | 'Requested';
  locationDetail: string;
  leaveDetailOption?: string;
  sickIllness?: string;
  reason: string;
  creditBalanceAtFiling: number;
}): Promise<HrLeaveApplication> {
  const db = await getSqliteDbHandle();
  const year = Number(input.dateFiled.slice(0, 4)) || new Date().getFullYear();
  const nowIso = new Date().toISOString();
  let insertedId = 0;

  db.run('BEGIN TRANSACTION');
  try {
    runStmt(
      db,
      `INSERT INTO hr_leave_applications (
         control_no, employee_key, employee_name, emp_no, department, position_title,
         monthly_salary, leave_type_id, leave_type_label, with_pay, date_filed,
         start_date, end_date, working_days, commutation, location_detail,
         leave_detail_option, sick_illness, reason,
         credit_balance_at_filing, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)`,
      [
        `TMP-AL-${randomUUID()}`,
        input.employeeKey,
        input.employeeName,
        input.empNo,
        input.department || 'JHS',
        input.positionTitle,
        input.monthlySalary,
        input.leaveTypeId,
        input.leaveTypeLabel,
        input.withPay ? 1 : 0,
        input.dateFiled,
        input.startDate,
        input.endDate,
        input.workingDays,
        input.commutation,
        input.locationDetail,
        input.leaveDetailOption || '',
        input.sickIllness || '',
        input.reason,
        input.creditBalanceAtFiling,
        nowIso,
        nowIso,
      ]
    );
    insertedId = Number(oneRow(db, 'SELECT last_insert_rowid() AS id')?.['id'] || 0);
    const schoolId = getConfiguredSchoolIdSqlite(db);
    const existingControlNos = allRows(db, 'SELECT control_no FROM hr_leave_applications WHERE id != ?', [insertedId]).map((r) => str(r['control_no']));
    const seq = computeNextYearlySequence(existingControlNos, ['AL', 'LA'], year);
    const controlNo = formatControlNumber('AL', year, seq, schoolId);
    runStmt(db, 'UPDATE hr_leave_applications SET control_no = ? WHERE id = ?', [
      controlNo,
      insertedId,
    ]);
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
  commitSqliteChanges();
  const saved = oneRow(db, 'SELECT * FROM hr_leave_applications WHERE id = ?', [insertedId]);
  if (!saved) throw new Error('Failed to load created leave application.');
  return mapLeave(saved);
}

export async function updateHrLeaveStatusSqlite(
  id: number,
  params: {
    status?: HrRequestStatus;
    approverName?: string;
    approverRemarks?: string;
    postedToDtr?: boolean;
  }
): Promise<HrLeaveApplication | null> {
  const db = await getSqliteDbHandle();
  const existing = oneRow(db, 'SELECT id FROM hr_leave_applications WHERE id = ?', [id]);
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  const sets: string[] = ['updated_at = ?'];
  const vals: (string | number | null)[] = [nowIso];

  if (params.status) {
    sets.push('status = ?');
    vals.push(params.status);
    if (params.status !== 'Pending') {
      sets.push('decided_at = ?');
      vals.push(nowIso);
    }
  }
  if (params.approverName !== undefined) {
    sets.push('approver_name = ?');
    vals.push(params.approverName);
  }
  if (params.approverRemarks !== undefined) {
    sets.push('approver_remarks = ?');
    vals.push(params.approverRemarks);
  }
  if (params.postedToDtr !== undefined) {
    sets.push('posted_to_dtr = ?');
    vals.push(params.postedToDtr ? 1 : 0);
  }

  vals.push(id);
  runStmt(db, `UPDATE hr_leave_applications SET ${sets.join(', ')} WHERE id = ?`, vals);
  commitSqliteChanges();
  const updated = oneRow(db, 'SELECT * FROM hr_leave_applications WHERE id = ?', [id]);
  return updated ? mapLeave(updated) : null;
}

export async function deleteHrLeaveApplicationSqlite(id: number): Promise<boolean> {
  const db = await getSqliteDbHandle();
  const existing = oneRow(db, 'SELECT id FROM hr_leave_applications WHERE id = ?', [id]);
  if (!existing) return false;
  runStmt(db, 'DELETE FROM hr_leave_applications WHERE id = ?', [id]);
  commitSqliteChanges();
  return true;
}

export async function listHrTravelAuthoritiesSqlite(): Promise<HrTravelAuthority[]> {
  const db = await getSqliteDbHandle();
  const rows = allRows(db, 'SELECT * FROM hr_travel_authorities ORDER BY created_at DESC, id DESC');
  return rows.map(mapTravel);
}

export async function createHrTravelAuthoritySqlite(input: {
  employeeKey: string;
  employeeName: string;
  empNo: string;
  department: string;
  positionTitle: string;
  permanentStation?: string;
  accompanyingPersonnel: HrTravelAccompanyingPerson[];
  dateFiled: string;
  travelScope: HrTravelScope;
  travelType: HrTravelType;
  destination: string;
  venue: string;
  hostOfActivity?: string;
  purpose: string;
  memoReference: string;
  startDate: string;
  endDate: string;
  estimatedDays: number;
  fundSource: HrTravelFundSource;
  estimatedExpense: number;
  itineraryNotes: string;
  recommendingAuthority?: string;
}): Promise<HrTravelAuthority> {
  const db = await getSqliteDbHandle();
  const year = Number(input.dateFiled.slice(0, 4)) || new Date().getFullYear();
  const nowIso = new Date().toISOString();
  let insertedId = 0;

  db.run('BEGIN TRANSACTION');
  try {
    runStmt(
      db,
      `INSERT INTO hr_travel_authorities (
         control_no, employee_key, employee_name, emp_no, department, position_title,
         permanent_station, accompanying_personnel_json, date_filed, travel_scope, travel_type, destination,
         venue, host_of_activity, purpose, memo_reference, start_date, end_date, estimated_days, fund_source,
         estimated_expense, itinerary_notes, recommending_authority, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)`,
      [
        `TMP-AT-${randomUUID()}`,
        input.employeeKey,
        input.employeeName,
        input.empNo,
        input.department || 'JHS',
        input.positionTitle,
        input.permanentStation || '',
        JSON.stringify(input.accompanyingPersonnel || []),
        input.dateFiled,
        input.travelScope,
        input.travelType,
        input.destination,
        input.venue,
        input.hostOfActivity || '',
        input.purpose,
        input.memoReference,
        input.startDate,
        input.endDate,
        input.estimatedDays,
        input.fundSource,
        input.estimatedExpense,
        input.itineraryNotes,
        input.recommendingAuthority || '',
        nowIso,
        nowIso,
      ]
    );
    insertedId = Number(oneRow(db, 'SELECT last_insert_rowid() AS id')?.['id'] || 0);
    const schoolId = getConfiguredSchoolIdSqlite(db);
    const existingControlNos = allRows(db, 'SELECT control_no FROM hr_travel_authorities WHERE id != ?', [insertedId]).map((r) => str(r['control_no']));
    const seq = computeNextYearlySequence(existingControlNos, ['AT'], year);
    const controlNo = formatControlNumber('AT', year, seq, schoolId);
    runStmt(db, 'UPDATE hr_travel_authorities SET control_no = ? WHERE id = ?', [
      controlNo,
      insertedId,
    ]);
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
  commitSqliteChanges();
  const saved = oneRow(db, 'SELECT * FROM hr_travel_authorities WHERE id = ?', [insertedId]);
  if (!saved) throw new Error('Failed to load created travel authority.');
  return mapTravel(saved);
}

export async function updateHrTravelStatusSqlite(
  id: number,
  params: {
    status?: HrRequestStatus;
    approverName?: string;
    approverRemarks?: string;
    postedToDtr?: boolean;
  }
): Promise<HrTravelAuthority | null> {
  const db = await getSqliteDbHandle();
  const existing = oneRow(db, 'SELECT id FROM hr_travel_authorities WHERE id = ?', [id]);
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  const sets: string[] = ['updated_at = ?'];
  const vals: (string | number | null)[] = [nowIso];

  if (params.status) {
    sets.push('status = ?');
    vals.push(params.status);
    if (params.status !== 'Pending') {
      sets.push('decided_at = ?');
      vals.push(nowIso);
    }
  }
  if (params.approverName !== undefined) {
    sets.push('approver_name = ?');
    vals.push(params.approverName);
  }
  if (params.approverRemarks !== undefined) {
    sets.push('approver_remarks = ?');
    vals.push(params.approverRemarks);
  }
  if (params.postedToDtr !== undefined) {
    sets.push('posted_to_dtr = ?');
    vals.push(params.postedToDtr ? 1 : 0);
  }

  vals.push(id);
  runStmt(db, `UPDATE hr_travel_authorities SET ${sets.join(', ')} WHERE id = ?`, vals);
  commitSqliteChanges();
  const updated = oneRow(db, 'SELECT * FROM hr_travel_authorities WHERE id = ?', [id]);
  return updated ? mapTravel(updated) : null;
}

export async function deleteHrTravelAuthoritySqlite(id: number): Promise<boolean> {
  const db = await getSqliteDbHandle();
  const existing = oneRow(db, 'SELECT id FROM hr_travel_authorities WHERE id = ?', [id]);
  if (!existing) return false;
  runStmt(db, 'DELETE FROM hr_travel_authorities WHERE id = ?', [id]);
  commitSqliteChanges();
  return true;
}

export async function getHrPersonnelByKeySqlite(
  employeeKey: string
): Promise<HrPersonnelRecord | null> {
  const db = await getSqliteDbHandle();
  const row = oneRow(db, 'SELECT * FROM hr_personnel_records WHERE employee_key = ? LIMIT 1', [
    employeeKey,
  ]);
  return row ? mapPersonnel(row) : null;
}

export async function findHrPersonnelByEmailSqlite(email: string): Promise<HrPersonnelRecord[]> {
  const clean = email.trim().toLowerCase();
  if (!clean) return [];
  const db = await getSqliteDbHandle();
  const rows = allRows(db, 'SELECT * FROM hr_personnel_records WHERE lower(email) = ?', [clean]);
  return rows.map(mapPersonnel);
}

export async function updateHrPersonnelSelfServiceSqlite(
  employeeKey: string,
  fallbackMeta: { fullName: string; empNo: string; department: string; positionTitle: string },
  updates: Partial<{
    bloodType: string;
    mobileNumber: string;
    email: string;
    residentialAddress: string;
    emergencyContactName: string;
    emergencyContactRelation: string;
    emergencyContactPhone: string;
  }>
): Promise<HrPersonnelRecord> {
  const db = await getSqliteDbHandle();
  const nowIso = new Date().toISOString();
  const existing = oneRow(db, 'SELECT * FROM hr_personnel_records WHERE employee_key = ? LIMIT 1', [
    employeeKey,
  ]);

  if (existing) {
    const sets: string[] = ['updated_at = ?'];
    const vals: (string | number | null)[] = [nowIso];
    const mapField: [keyof typeof updates, string][] = [
      ['bloodType', 'blood_type'],
      ['mobileNumber', 'mobile_number'],
      ['email', 'email'],
      ['residentialAddress', 'residential_address'],
      ['emergencyContactName', 'emergency_contact_name'],
      ['emergencyContactRelation', 'emergency_contact_relation'],
      ['emergencyContactPhone', 'emergency_contact_phone'],
    ];
    for (const [prop, col] of mapField) {
      if (updates[prop] !== undefined) {
        sets.push(`${col} = ?`);
        vals.push(updates[prop] ?? '');
      }
    }
    vals.push(employeeKey);
    runStmt(
      db,
      `UPDATE hr_personnel_records SET ${sets.join(', ')} WHERE employee_key = ?`,
      vals
    );
    commitSqliteChanges();
    const saved = oneRow(db, 'SELECT * FROM hr_personnel_records WHERE employee_key = ?', [
      employeeKey,
    ]);
    if (!saved) throw new Error('Failed to load updated personnel record.');
    return mapPersonnel(saved);
  }

  runStmt(
    db,
    `INSERT INTO hr_personnel_records (
       employee_key, emp_no, full_name, department, position_title,
       blood_type, mobile_number, email, residential_address,
       emergency_contact_name, emergency_contact_relation, emergency_contact_phone,
       updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      employeeKey,
      fallbackMeta.empNo,
      fallbackMeta.fullName,
      fallbackMeta.department || 'JHS',
      fallbackMeta.positionTitle,
      updates.bloodType ?? '',
      updates.mobileNumber ?? '',
      updates.email ?? '',
      updates.residentialAddress ?? '',
      updates.emergencyContactName ?? '',
      updates.emergencyContactRelation ?? '',
      updates.emergencyContactPhone ?? '',
      nowIso,
    ]
  );
  commitSqliteChanges();
  const inserted = oneRow(db, 'SELECT * FROM hr_personnel_records WHERE employee_key = ?', [
    employeeKey,
  ]);
  if (!inserted) throw new Error('Failed to insert personnel record.');
  return mapPersonnel(inserted);
}

export async function getHr201DocumentByIdSqlite(id: number): Promise<{
  id: number;
  employeeKey: string;
  fileName: string;
  mimeType: string;
  fileDataUrl: string;
  verificationStatus: string;
} | null> {
  const db = await getSqliteDbHandle();
  const row = oneRow(
    db,
    `SELECT id, employee_key, file_name, mime_type, file_data_url, verification_status
     FROM hr_201_documents WHERE id = ? LIMIT 1`,
    [id]
  );
  if (!row) return null;
  return {
    id: Number(row['id']),
    employeeKey: str(row['employee_key']),
    fileName: str(row['file_name']),
    mimeType: str(row['mime_type']),
    fileDataUrl: str(row['file_data_url']),
    verificationStatus: str(row['verification_status']),
  };
}

export async function listHrLeaveApplicationsForEmployeeSqlite(
  employeeKey: string
): Promise<HrLeaveApplication[]> {
  const db = await getSqliteDbHandle();
  const rows = allRows(
    db,
    'SELECT * FROM hr_leave_applications WHERE employee_key = ? ORDER BY created_at DESC, id DESC',
    [employeeKey]
  );
  return rows.map(mapLeave);
}

export async function getHrLeaveByIdSqlite(id: number): Promise<HrLeaveApplication | null> {
  const db = await getSqliteDbHandle();
  const row = oneRow(db, 'SELECT * FROM hr_leave_applications WHERE id = ? LIMIT 1', [id]);
  return row ? mapLeave(row) : null;
}

export async function listHrTravelAuthoritiesForEmployeeSqlite(
  employeeKey: string
): Promise<HrTravelAuthority[]> {
  const db = await getSqliteDbHandle();
  const rows = allRows(
    db,
    'SELECT * FROM hr_travel_authorities WHERE employee_key = ? ORDER BY created_at DESC, id DESC',
    [employeeKey]
  );
  return rows.map(mapTravel);
}

export async function getHrTravelByIdSqlite(id: number): Promise<HrTravelAuthority | null> {
  const db = await getSqliteDbHandle();
  const row = oneRow(db, 'SELECT * FROM hr_travel_authorities WHERE id = ? LIMIT 1', [id]);
  return row ? mapTravel(row) : null;
}

export async function listHrEmployeeAccountsSqlite(): Promise<HrEmployeeAccount[]> {
  const db = await getSqliteDbHandle();
  const rows = allRows(db, 'SELECT * FROM hr_employee_accounts ORDER BY employee_name ASC');
  return rows.map(mapPublicAccount);
}

export async function getHrEmployeeAccountByKeySqlite(
  employeeKey: string
): Promise<SqliteEmployeeAccountRow | null> {
  const db = await getSqliteDbHandle();
  const row = oneRow(db, 'SELECT * FROM hr_employee_accounts WHERE employee_key = ? LIMIT 1', [
    employeeKey,
  ]);
  return row ? mapInternalAccount(row) : null;
}

export async function getHrEmployeeAccountByLoginSqlite(
  identifier: string
): Promise<SqliteEmployeeAccountRow | null> {
  const clean = identifier.trim().toLowerCase();
  if (!clean) return null;
  const db = await getSqliteDbHandle();
  const row = oneRow(
    db,
    `SELECT * FROM hr_employee_accounts
     WHERE lower(username) = ?
        OR (length(emp_no) > 0 AND lower(emp_no) = ?)
     LIMIT 1`,
    [clean, clean]
  );
  return row ? mapInternalAccount(row) : null;
}

export async function getHrEmployeeAccountByGoogleEmailSqlite(
  email: string
): Promise<SqliteEmployeeAccountRow | null> {
  const clean = email.trim().toLowerCase();
  if (!clean) return null;
  const db = await getSqliteDbHandle();
  const row = oneRow(
    db,
    `SELECT * FROM hr_employee_accounts
     WHERE length(google_email) > 0 AND lower(google_email) = ?
     LIMIT 1`,
    [clean]
  );
  return row ? mapInternalAccount(row) : null;
}

export async function upsertHrEmployeeAccountSqlite(input: {
  employeeKey: string;
  employeeName: string;
  empNo: string;
  department: string;
  positionTitle: string;
  username: string;
  passwordHash?: string;
  googleEmail: string;
  active: boolean;
  mustChangePassword?: boolean;
}): Promise<HrEmployeeAccount> {
  const db = await getSqliteDbHandle();
  const cleanUsername = input.username.toLowerCase();
  const conflict = oneRow(
    db,
    'SELECT employee_key FROM hr_employee_accounts WHERE lower(username) = ? AND employee_key != ? LIMIT 1',
    [cleanUsername, input.employeeKey]
  );
  if (conflict) {
    throw new Error('That login username is already assigned to another employee.');
  }

  const nowIso = new Date().toISOString();
  const existing = oneRow(db, 'SELECT * FROM hr_employee_accounts WHERE employee_key = ? LIMIT 1', [
    input.employeeKey,
  ]);
  if (existing) {
    const sets = [
      'employee_name = ?',
      'emp_no = ?',
      'department = ?',
      'position_title = ?',
      'username = ?',
      'google_email = ?',
      'active = ?',
      'updated_at = ?',
    ];
    const vals: (string | number | null)[] = [
      input.employeeName,
      input.empNo,
      input.department || 'JHS',
      input.positionTitle,
      cleanUsername,
      input.googleEmail.toLowerCase(),
      input.active ? 1 : 0,
      nowIso,
    ];
    if (input.passwordHash !== undefined) {
      sets.push('password_hash = ?');
      vals.push(input.passwordHash);
    }
    if (input.mustChangePassword !== undefined) {
      sets.push('must_change_password = ?');
      vals.push(input.mustChangePassword ? 1 : 0);
    }
    vals.push(input.employeeKey);
    runStmt(
      db,
      `UPDATE hr_employee_accounts SET ${sets.join(', ')} WHERE employee_key = ?`,
      vals
    );
  } else {
    runStmt(
      db,
      `INSERT INTO hr_employee_accounts (
         employee_key, employee_name, emp_no, department, position_title,
         username, password_hash, google_email, active, must_change_password,
         last_login_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`,
      [
        input.employeeKey,
        input.employeeName,
        input.empNo,
        input.department || 'JHS',
        input.positionTitle,
        cleanUsername,
        input.passwordHash || '',
        input.googleEmail.toLowerCase(),
        input.active ? 1 : 0,
        input.mustChangePassword ? 1 : 0,
        nowIso,
        nowIso,
      ]
    );
  }

  commitSqliteChanges();
  const saved = oneRow(db, 'SELECT * FROM hr_employee_accounts WHERE employee_key = ?', [
    input.employeeKey,
  ]);
  if (!saved) throw new Error('Failed to load saved employee portal account.');
  return mapPublicAccount(saved);
}

export async function updateHrEmployeePasswordSqlite(
  employeeKey: string,
  passwordHash: string,
  mustChangePassword = false
): Promise<boolean> {
  const db = await getSqliteDbHandle();
  const existing = oneRow(db, 'SELECT id FROM hr_employee_accounts WHERE employee_key = ? LIMIT 1', [
    employeeKey,
  ]);
  if (!existing) return false;
  runStmt(
    db,
    `UPDATE hr_employee_accounts
     SET password_hash = ?, must_change_password = ?, updated_at = ?
     WHERE employee_key = ?`,
    [passwordHash, mustChangePassword ? 1 : 0, new Date().toISOString(), employeeKey]
  );
  commitSqliteChanges();
  return true;
}

export async function touchHrEmployeeLastLoginSqlite(employeeKey: string): Promise<void> {
  try {
    const db = await getSqliteDbHandle();
    runStmt(db, 'UPDATE hr_employee_accounts SET last_login_at = ? WHERE employee_key = ?', [
      new Date().toISOString(),
      employeeKey,
    ]);
    commitSqliteChanges();
  } catch (err) {
    console.error('Unable to update employee last login (SQLite):', err);
  }
}

export async function deleteHrEmployeeAccountSqlite(employeeKey: string): Promise<boolean> {
  const db = await getSqliteDbHandle();
  const existing = oneRow(db, 'SELECT id FROM hr_employee_accounts WHERE employee_key = ? LIMIT 1', [
    employeeKey,
  ]);
  if (!existing) return false;
  runStmt(db, 'DELETE FROM hr_employee_accounts WHERE employee_key = ?', [employeeKey]);
  commitSqliteChanges();
  return true;
}

const VALID_REQUEST_STATUSES = new Set<string>([
  'Pending',
  'Endorsed',
  'Approved',
  'Disapproved',
  'Cancelled',
  'Completed',
]);

const VALID_DOC_STATUSES = new Set<string>(['Pending', 'Verified', 'Needs Renewal']);

export async function applySyncSnapshotToSqlite(payload: {
  personnel: HrPersonnelRecord[];
  documents: (Hr201Document & { fileDataUrl?: string })[];
  leaves: HrLeaveApplication[];
  travels: HrTravelAuthority[];
  accounts: HrEmployeeAccount[];
}): Promise<{
  personnelUpserted: number;
  documentsUpserted: number;
  leavesUpserted: number;
  travelsUpserted: number;
  accountsUpserted: number;
}> {
  const db = await getSqliteDbHandle();
  const nowIso = new Date().toISOString();

  let personnelUpserted = 0;
  let documentsUpserted = 0;
  let leavesUpserted = 0;
  let travelsUpserted = 0;
  let accountsUpserted = 0;
  const oldBlobRefsToDelete: string[] = [];
  const createdBlobRefs: string[] = [];

  db.run('BEGIN TRANSACTION');
  try {
    for (const p of payload.personnel) {
      const key = s(p.employeeKey, 160);
      const fullName = s(p.fullName, 180);
      if (!key || !fullName) continue;
      upsertPersonnelStmt(
        db,
        {
          employeeKey: key,
          empNo: s(p.empNo, 80),
          fullName,
          department: s(p.department, 40) || 'JHS',
          positionTitle: s(p.positionTitle, 140),
          plantillaItemNo: s(p.plantillaItemNo, 100),
          employmentStatus: s(p.employmentStatus, 60) || 'Permanent',
          salaryGrade: s(p.salaryGrade, 40),
          stepIncrement: s(p.stepIncrement, 30) || 'Step 1',
          dateOfOriginalAppointment: isValidIsoDate(s(p.dateOfOriginalAppointment, 20))
            ? s(p.dateOfOriginalAppointment, 20)
            : '',
          dateOfLastPromotion: isValidIsoDate(s(p.dateOfLastPromotion, 20))
            ? s(p.dateOfLastPromotion, 20)
            : '',
          tin: s(p.tin, 60),
          gsisNo: s(p.gsisNo, 60),
          philhealthNo: s(p.philhealthNo, 60),
          pagibigNo: s(p.pagibigNo, 60),
          prcLicenseNo: s(p.prcLicenseNo, 60),
          prcExpiryDate: isValidIsoDate(s(p.prcExpiryDate, 20)) ? s(p.prcExpiryDate, 20) : '',
          highestEducation: s(p.highestEducation, 160),
          eligibility: s(p.eligibility, 160),
          bloodType: s(p.bloodType, 20),
          mobileNumber: s(p.mobileNumber, 40),
          email: s(p.email, 160),
          residentialAddress: s(p.residentialAddress, 300),
          emergencyContactName: s(p.emergencyContactName, 140),
          emergencyContactRelation: s(p.emergencyContactRelation, 80),
          emergencyContactPhone: s(p.emergencyContactPhone, 40),
          notes: s(p.notes, 1000),
          gender: (['male', 'female', 'unspecified'].includes(s(p.gender, 20))
            ? s(p.gender, 20)
            : 'unspecified') as HrPersonnelRecord['gender'],
          civilStatus: (['single', 'married', 'widowed', 'separated', 'unspecified'].includes(
            s(p.civilStatus, 20)
          )
            ? s(p.civilStatus, 20)
            : 'unspecified') as HrPersonnelRecord['civilStatus'],
          isSoloParent: Boolean(p.isSoloParent),
        },
        nowIso
      );
      personnelUpserted += 1;
    }

    const existingDocs = allRows(
      db,
      'SELECT id, employee_key, category, document_title, document_number, created_at, file_data_url FROM hr_201_documents'
    );
    const existingDocByKey = new Map<string, { id: number; fileDataUrl: string }>();
    for (const row of existingDocs) {
      existingDocByKey.set(
        buildDocumentSyncKey({
          employeeKey: str(row['employee_key']),
          category: str(row['category']),
          documentTitle: str(row['document_title']),
          documentNumber: str(row['document_number']),
          createdAt: str(row['created_at']),
        }),
        { id: Number(row['id']), fileDataUrl: str(row['file_data_url']) }
      );
    }

    for (const d of payload.documents) {
      const employeeKey = s(d.employeeKey, 160);
      const employeeName = s(d.employeeName, 180);
      const documentTitle = s(d.documentTitle, 180);
      if (!employeeKey || !employeeName || !documentTitle) continue;
      const rawDataUrl = typeof d.fileDataUrl === 'string' ? d.fileDataUrl.trim() : '';
      const validFile = rawDataUrl
        ? validate201FileDataUrl(rawDataUrl)
        : { ok: true, mimeType: s(d.mimeType, 80), approxBytes: Number(d.fileSizeBytes) || 0 };
      const safeDataUrl = validFile.ok ? rawDataUrl : '';
      const savedBlob = safeDataUrl
        ? saveBlobFromDataUrl('doc201', safeDataUrl)
        : { blobRef: '', mimeType: '', fileSizeBytes: 0 };
      if (savedBlob.blobRef && !isBlobRef(safeDataUrl)) {
        createdBlobRefs.push(savedBlob.blobRef);
      }
      const status = VALID_DOC_STATUSES.has(s(d.verificationStatus, 40))
        ? s(d.verificationStatus, 40)
        : 'Pending';
      const syncKey = buildDocumentSyncKey({
        employeeKey,
        category: s(d.category, 60),
        documentTitle,
        documentNumber: s(d.documentNumber, 100),
        createdAt: s(d.createdAt, 40),
      });
      const existingEntry = existingDocByKey.get(syncKey);
      const existingId = existingEntry?.id;
      if (existingId) {
        if (savedBlob.blobRef) {
          if (existingEntry.fileDataUrl && existingEntry.fileDataUrl !== savedBlob.blobRef) {
            oldBlobRefsToDelete.push(existingEntry.fileDataUrl);
          }
          runStmt(
            db,
            `UPDATE hr_201_documents
             SET verification_status = ?, remarks = ?, file_data_url = ?, mime_type = ?, file_size_bytes = ?
             WHERE id = ?`,
            [
              status,
              s(d.remarks, 500),
              savedBlob.blobRef,
              validFile.mimeType || savedBlob.mimeType || s(d.mimeType, 80),
              validFile.approxBytes || savedBlob.fileSizeBytes || Number(d.fileSizeBytes) || 0,
              existingId,
            ]
          );
        } else {
          runStmt(
            db,
            'UPDATE hr_201_documents SET verification_status = ?, remarks = ? WHERE id = ?',
            [status, s(d.remarks, 500), existingId]
          );
        }
      } else {
        const createdIso =
          d.createdAt && !Number.isNaN(Date.parse(d.createdAt))
            ? new Date(d.createdAt).toISOString()
            : nowIso;
        runStmt(
          db,
          `INSERT INTO hr_201_documents (
             employee_key, employee_name, category, document_title, document_number,
             date_issued, expiry_date, file_name, mime_type, file_size_bytes,
             file_data_url, verification_status, remarks, uploaded_by, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            employeeKey,
            employeeName,
            s(d.category, 60) || 'other',
            documentTitle,
            s(d.documentNumber, 100),
            isValidIsoDate(s(d.dateIssued, 20)) ? s(d.dateIssued, 20) : '',
            isValidIsoDate(s(d.expiryDate, 20)) ? s(d.expiryDate, 20) : '',
            sanitizeUploadFileName(s(d.fileName, 140)),
            validFile.mimeType || savedBlob.mimeType || s(d.mimeType, 80),
            savedBlob.blobRef
              ? validFile.approxBytes || savedBlob.fileSizeBytes
              : Number(d.fileSizeBytes) || 0,
            savedBlob.blobRef,
            status,
            s(d.remarks, 500),
            s(d.uploadedBy, 100) || 'Cloud Sync',
            createdIso,
          ]
        );
        const insertedId = Number(oneRow(db, 'SELECT last_insert_rowid() AS id')?.['id'] || 0);
        existingDocByKey.set(syncKey, { id: insertedId, fileDataUrl: savedBlob.blobRef });
      }
      documentsUpserted += 1;
    }

    for (const l of payload.leaves) {
      const controlNo = s(l.controlNo, 60);
      const employeeKey = s(l.employeeKey, 160);
      if (!controlNo || !employeeKey) continue;
      const status = (
        VALID_REQUEST_STATUSES.has(s(l.status, 40)) ? s(l.status, 40) : 'Pending'
      ) as HrRequestStatus;
      const updatedIso =
        l.updatedAt && !Number.isNaN(Date.parse(l.updatedAt))
          ? new Date(l.updatedAt).toISOString()
          : nowIso;
      const existing = oneRow(db, 'SELECT id FROM hr_leave_applications WHERE control_no = ? LIMIT 1', [
        controlNo,
      ]);
      if (existing) {
        runStmt(
          db,
          `UPDATE hr_leave_applications
           SET status = ?, approver_name = ?, approver_remarks = ?, decided_at = ?, posted_to_dtr = ?, updated_at = ?
           WHERE id = ?`,
          [
            status,
            s(l.approverName, 140),
            s(l.approverRemarks, 500),
            s(l.decidedAt, 40),
            l.postedToDtr ? 1 : 0,
            updatedIso,
            Number(existing['id']),
          ]
        );
      } else {
        const createdIso =
          l.createdAt && !Number.isNaN(Date.parse(l.createdAt))
            ? new Date(l.createdAt).toISOString()
            : updatedIso;
        runStmt(
          db,
          `INSERT INTO hr_leave_applications (
             control_no, employee_key, employee_name, emp_no, department, position_title,
             monthly_salary, leave_type_id, leave_type_label, with_pay, date_filed,
             start_date, end_date, working_days, commutation, location_detail,
             leave_detail_option, sick_illness, reason,
             credit_balance_at_filing, status, approver_name, approver_remarks,
             decided_at, posted_to_dtr, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            controlNo,
            employeeKey,
            s(l.employeeName, 180) || employeeKey,
            s(l.empNo, 80),
            s(l.department, 40) || 'JHS',
            s(l.positionTitle, 140),
            Number(l.monthlySalary) || 0,
            s(l.leaveTypeId, 60) || 'sl_paid',
            s(l.leaveTypeLabel, 120) || 'Leave',
            l.withPay ? 1 : 0,
            isValidIsoDate(s(l.dateFiled, 20)) ? s(l.dateFiled, 20) : nowIso.slice(0, 10),
            isValidIsoDate(s(l.startDate, 20)) ? s(l.startDate, 20) : nowIso.slice(0, 10),
            isValidIsoDate(s(l.endDate, 20)) ? s(l.endDate, 20) : nowIso.slice(0, 10),
            Number(l.workingDays) || 1,
            l.commutation === 'Requested' ? 'Requested' : 'Not Requested',
            s(l.locationDetail, 200),
            s(l.leaveDetailOption, 60),
            s(l.sickIllness, 240),
            s(l.reason, 800),
            Number(l.creditBalanceAtFiling) || 0,
            status,
            s(l.approverName, 140),
            s(l.approverRemarks, 500),
            s(l.decidedAt, 40),
            l.postedToDtr ? 1 : 0,
            createdIso,
            updatedIso,
          ]
        );
      }
      leavesUpserted += 1;
    }

    for (const t of payload.travels) {
      const controlNo = s(t.controlNo, 60);
      const employeeKey = s(t.employeeKey, 160);
      if (!controlNo || !employeeKey) continue;
      const status = (
        VALID_REQUEST_STATUSES.has(s(t.status, 40)) ? s(t.status, 40) : 'Pending'
      ) as HrRequestStatus;
      const updatedIso =
        t.updatedAt && !Number.isNaN(Date.parse(t.updatedAt))
          ? new Date(t.updatedAt).toISOString()
          : nowIso;
      const existing = oneRow(db, 'SELECT id FROM hr_travel_authorities WHERE control_no = ? LIMIT 1', [
        controlNo,
      ]);
      if (existing) {
        runStmt(
          db,
          `UPDATE hr_travel_authorities
           SET status = ?, approver_name = ?, approver_remarks = ?, decided_at = ?, posted_to_dtr = ?, updated_at = ?
           WHERE id = ?`,
          [
            status,
            s(t.approverName, 140),
            s(t.approverRemarks, 500),
            s(t.decidedAt, 40),
            t.postedToDtr ? 1 : 0,
            updatedIso,
            Number(existing['id']),
          ]
        );
      } else {
        const accompanying: HrTravelAccompanyingPerson[] = Array.isArray(t.accompanyingPersonnel)
          ? t.accompanyingPersonnel.slice(0, 50).map((p) => ({
              employeeKey: s(p?.employeeKey, 160),
              name: s(p?.name, 180),
              positionTitle: s(p?.positionTitle, 140),
            }))
          : [];
        const createdIso =
          t.createdAt && !Number.isNaN(Date.parse(t.createdAt))
            ? new Date(t.createdAt).toISOString()
            : updatedIso;
        runStmt(
          db,
          `INSERT INTO hr_travel_authorities (
             control_no, employee_key, employee_name, emp_no, department, position_title,
             permanent_station, accompanying_personnel_json, date_filed, travel_scope, travel_type, destination,
             venue, host_of_activity, purpose, memo_reference, start_date, end_date, estimated_days, fund_source,
             estimated_expense, itinerary_notes, recommending_authority, status, approver_name, approver_remarks,
             decided_at, posted_to_dtr, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            controlNo,
            employeeKey,
            s(t.employeeName, 180) || employeeKey,
            s(t.empNo, 80),
            s(t.department, 40) || 'JHS',
            s(t.positionTitle, 140),
            s(t.permanentStation, 180),
            JSON.stringify(accompanying),
            isValidIsoDate(s(t.dateFiled, 20)) ? s(t.dateFiled, 20) : nowIso.slice(0, 10),
            s(t.travelScope, 60) || 'Within Division',
            s(t.travelType, 60) || 'Official Business',
            s(t.destination, 200),
            s(t.venue, 200),
            s(t.hostOfActivity, 180),
            s(t.purpose, 800),
            s(t.memoReference, 140),
            isValidIsoDate(s(t.startDate, 20)) ? s(t.startDate, 20) : nowIso.slice(0, 10),
            isValidIsoDate(s(t.endDate, 20)) ? s(t.endDate, 20) : nowIso.slice(0, 10),
            Number(t.estimatedDays) || 1,
            s(t.fundSource, 80) || 'School MOOE',
            Number(t.estimatedExpense) || 0,
            s(t.itineraryNotes, 600),
            s(t.recommendingAuthority, 140),
            status,
            s(t.approverName, 140),
            s(t.approverRemarks, 500),
            s(t.decidedAt, 40),
            t.postedToDtr ? 1 : 0,
            createdIso,
            updatedIso,
          ]
        );
      }
      travelsUpserted += 1;
    }

    for (const a of payload.accounts) {
      const employeeKey = s(a.employeeKey, 160);
      const username = s(a.username, 60).toLowerCase();
      if (!employeeKey || !username) continue;
      const existing = oneRow(db, 'SELECT id FROM hr_employee_accounts WHERE employee_key = ? LIMIT 1', [
        employeeKey,
      ]);
      if (existing) {
        runStmt(
          db,
          `UPDATE hr_employee_accounts
           SET employee_name = ?, emp_no = ?, department = ?, position_title = ?,
               google_email = ?, active = ?, last_login_at = ?, updated_at = ?
           WHERE id = ?`,
          [
            s(a.employeeName, 180) || employeeKey,
            s(a.empNo, 80),
            s(a.department, 40) || 'JHS',
            s(a.positionTitle, 140),
            s(a.googleEmail, 180).toLowerCase(),
            a.active ? 1 : 0,
            s(a.lastLoginAt, 40),
            nowIso,
            Number(existing['id']),
          ]
        );
      } else {
        const taken = oneRow(db, 'SELECT id FROM hr_employee_accounts WHERE lower(username) = ? LIMIT 1', [
          username,
        ]);
        if (!taken) {
          runStmt(
            db,
            `INSERT INTO hr_employee_accounts (
               employee_key, employee_name, emp_no, department, position_title,
               username, password_hash, google_email, active, must_change_password,
               last_login_at, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?)`,
            [
              employeeKey,
              s(a.employeeName, 180) || employeeKey,
              s(a.empNo, 80),
              s(a.department, 40) || 'JHS',
              s(a.positionTitle, 140),
              username,
              s(a.googleEmail, 180).toLowerCase(),
              a.active ? 1 : 0,
              a.mustChangePassword ? 1 : 0,
              s(a.lastLoginAt, 40),
              nowIso,
              nowIso,
            ]
          );
        }
      }
      accountsUpserted += 1;
    }

    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    for (const ref of createdBlobRefs) {
      deleteBlobRef(ref);
    }
    throw err;
  }

  commitSqliteChanges();
  for (const oldRef of oldBlobRefsToDelete) {
    deleteBlobRef(oldRef);
  }
  return {
    personnelUpserted,
    documentsUpserted,
    leavesUpserted,
    travelsUpserted,
    accountsUpserted,
  };
}

export async function listHrLocatorSlipsSqlite(): Promise<HrLocatorSlip[]> {
  const db = await getSqliteDbHandle();
  const rows = allRows(db, 'SELECT * FROM hr_locator_slips ORDER BY created_at DESC, id DESC');
  return rows.map(mapLocator);
}

export async function listHrLocatorSlipsForEmployeeSqlite(employeeKey: string): Promise<HrLocatorSlip[]> {
  const db = await getSqliteDbHandle();
  const rows = allRows(db, 'SELECT * FROM hr_locator_slips WHERE employee_key = ? ORDER BY created_at DESC, id DESC', [employeeKey]);
  return rows.map(mapLocator);
}

export async function getHrLocatorByIdSqlite(id: number): Promise<HrLocatorSlip | null> {
  const db = await getSqliteDbHandle();
  const row = oneRow(db, 'SELECT * FROM hr_locator_slips WHERE id = ? LIMIT 1', [id]);
  return row ? mapLocator(row) : null;
}

export async function createHrLocatorSlipSqlite(input: {
  employeeKey: string;
  employeeName: string;
  empNo: string;
  department: string;
  positionTitle: string;
  permanentStation: string;
  dateFiled: string;
  locatorDate: string;
  timeRange: string;
  locatorType: HrLocatorType;
  destination: string;
  purpose: string;
}): Promise<HrLocatorSlip> {
  const db = await getSqliteDbHandle();
  const year = Number(input.dateFiled.slice(0, 4)) || new Date().getFullYear();
  const nowIso = new Date().toISOString();
  let insertedId = 0;

  db.run('BEGIN TRANSACTION');
  try {
    runStmt(
      db,
      `INSERT INTO hr_locator_slips (
         control_no, employee_key, employee_name, emp_no, department, position_title,
         permanent_station, date_filed, locator_date, time_range, locator_type,
         destination, purpose, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)`,
      [
        `TMP-LS-${randomUUID()}`,
        input.employeeKey,
        input.employeeName,
        input.empNo,
        input.department || 'JHS',
        input.positionTitle,
        input.permanentStation,
        input.dateFiled,
        input.locatorDate,
        input.timeRange,
        input.locatorType,
        input.destination,
        input.purpose,
        nowIso,
        nowIso,
      ]
    );
    insertedId = Number(oneRow(db, 'SELECT last_insert_rowid() AS id')?.['id'] || 0);
    const schoolId = getConfiguredSchoolIdSqlite(db);
    const existingControlNos = allRows(db, 'SELECT control_no FROM hr_locator_slips WHERE id != ?', [insertedId]).map((r) => str(r['control_no']));
    const seq = computeNextYearlySequence(existingControlNos, ['LS'], year);
    const controlNo = formatControlNumber('LS', year, seq, schoolId);
    runStmt(db, 'UPDATE hr_locator_slips SET control_no = ? WHERE id = ?', [
      controlNo,
      insertedId,
    ]);
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
  commitSqliteChanges();
  const saved = oneRow(db, 'SELECT * FROM hr_locator_slips WHERE id = ?', [insertedId]);
  if (!saved) throw new Error('Failed to load created locator slip.');
  return mapLocator(saved);
}

export async function updateHrLocatorStatusSqlite(
  id: number,
  params: {
    status?: HrRequestStatus;
    approverName?: string;
    approverRemarks?: string;
    postedToDtr?: boolean;
  }
): Promise<HrLocatorSlip | null> {
  const db = await getSqliteDbHandle();
  const existing = oneRow(db, 'SELECT id, control_no, date_filed FROM hr_locator_slips WHERE id = ?', [id]);
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  const sets: string[] = ['updated_at = ?'];
  const vals: (string | number | null)[] = [nowIso];

  if (params.status) {
    sets.push('status = ?');
    vals.push(params.status);
    if (params.status !== 'Pending' && params.status !== 'Endorsed') {
      sets.push('decided_at = ?');
      vals.push(nowIso);
    }
    if ((params.status === 'Approved' || params.status === 'Completed') && !hasOfficialTrackingNumber(str(existing['control_no']))) {
      const year = Number(str(existing['date_filed']).slice(0, 4)) || new Date().getFullYear();
      const schoolId = getConfiguredSchoolIdSqlite(db);
      const existingControlNos = allRows(db, 'SELECT control_no FROM hr_locator_slips WHERE id != ?', [id]).map((r) => str(r['control_no']));
      const seq = computeNextYearlySequence(existingControlNos, ['LS'], year);
      const controlNo = formatControlNumber('LS', year, seq, schoolId);
      sets.push('control_no = ?');
      vals.push(controlNo);
    }
  }
  if (params.approverName !== undefined) {
    sets.push('approver_name = ?');
    vals.push(params.approverName);
  }
  if (params.approverRemarks !== undefined) {
    sets.push('approver_remarks = ?');
    vals.push(params.approverRemarks);
  }
  if (params.postedToDtr !== undefined) {
    sets.push('posted_to_dtr = ?');
    vals.push(params.postedToDtr ? 1 : 0);
  }

  vals.push(id);
  runStmt(db, `UPDATE hr_locator_slips SET ${sets.join(', ')} WHERE id = ?`, vals);
  commitSqliteChanges();
  const updated = oneRow(db, 'SELECT * FROM hr_locator_slips WHERE id = ?', [id]);
  return updated ? mapLocator(updated) : null;
}

export async function deleteHrLocatorSlipSqlite(id: number): Promise<boolean> {
  const db = await getSqliteDbHandle();
  const existing = oneRow(db, 'SELECT id FROM hr_locator_slips WHERE id = ?', [id]);
  if (!existing) return false;
  runStmt(db, 'DELETE FROM hr_locator_slips WHERE id = ?', [id]);
  commitSqliteChanges();
  return true;
}

// ---- HR Document & Certificate Requests ----

const VALID_DOC_REQ_TYPES = new Set<string>(HR_DOC_REQUEST_TYPES);
const VALID_DOC_REQ_STATUSES = new Set<string>([
  'Pending',
  'Processing',
  'Ready',
  'Released',
  'Disapproved',
  'Cancelled',
]);

function mapDocRequest(row: SqlRow): HrDocumentRequest {
  const rawType = str(row['doc_type']);
  const docType: HrDocRequestType = VALID_DOC_REQ_TYPES.has(rawType)
    ? (rawType as HrDocRequestType)
    : 'Others';
  const rawStatus = str(row['status']);
  const status: HrDocRequestStatus = VALID_DOC_REQ_STATUSES.has(rawStatus)
    ? (rawStatus as HrDocRequestStatus)
    : 'Pending';
  const hasAttCol = row['has_attachment'];
  const attUrl = str(row['attachment_data_url']);
  return {
    id: Number(row['id']),
    controlNo: str(row['control_no']),
    employeeKey: str(row['employee_key']),
    employeeName: str(row['employee_name']),
    empNo: str(row['emp_no']),
    department: str(row['department']) || 'JHS',
    positionTitle: str(row['position_title']),
    docType,
    otherDocType: str(row['other_doc_type']),
    purpose: str(row['purpose']),
    firstDayOfService: str(row['first_day_of_service']),
    hasAttachment:
      hasAttCol !== undefined ? Boolean(Number(hasAttCol)) : attUrl.length > 0,
    attachmentFileName: str(row['attachment_file_name']),
    attachmentMimeType: str(row['attachment_mime_type']),
    attachmentSizeBytes: Number(row['attachment_size_bytes'] || 0),
    status,
    hrRemarks: str(row['hr_remarks']),
    processedBy: str(row['processed_by']),
    processedAt: str(row['processed_at']),
    createdAt: str(row['created_at']) || new Date().toISOString(),
    updatedAt: str(row['updated_at']) || new Date().toISOString(),
  };
}

const DOC_REQ_META_COLS = `
  id, control_no, employee_key, employee_name, emp_no, department, position_title,
  doc_type, other_doc_type, purpose, first_day_of_service,
  attachment_file_name, attachment_mime_type, attachment_size_bytes,
  (length(attachment_data_url) > 0) AS has_attachment,
  status, hr_remarks, processed_by, processed_at, created_at, updated_at
`;

export async function listHrDocRequestsSqlite(employeeKey?: string): Promise<HrDocumentRequest[]> {
  const db = await getSqliteDbHandle();
  const rows = employeeKey
    ? allRows(
        db,
        `SELECT ${DOC_REQ_META_COLS} FROM hr_doc_requests WHERE employee_key = ? ORDER BY created_at DESC, id DESC`,
        [employeeKey]
      )
    : allRows(
        db,
        `SELECT ${DOC_REQ_META_COLS} FROM hr_doc_requests ORDER BY created_at DESC, id DESC`
      );
  return rows.map(mapDocRequest);
}

export async function getHrDocRequestByIdSqlite(id: number): Promise<HrDocumentRequest | null> {
  const db = await getSqliteDbHandle();
  const row = oneRow(
    db,
    `SELECT ${DOC_REQ_META_COLS} FROM hr_doc_requests WHERE id = ? LIMIT 1`,
    [id]
  );
  return row ? mapDocRequest(row) : null;
}

export async function getHrDocRequestAttachmentSqlite(id: number): Promise<{
  employeeKey: string;
  fileName: string;
  mimeType: string;
  fileDataUrl: string;
} | null> {
  const db = await getSqliteDbHandle();
  const row = oneRow(
    db,
    `SELECT employee_key, attachment_file_name, attachment_mime_type, attachment_data_url
     FROM hr_doc_requests WHERE id = ? LIMIT 1`,
    [id]
  );
  if (!row) return null;
  return {
    employeeKey: str(row['employee_key']),
    fileName: str(row['attachment_file_name']) || 'attachment',
    mimeType: str(row['attachment_mime_type']) || 'application/octet-stream',
    fileDataUrl: str(row['attachment_data_url']),
  };
}

export async function createHrDocRequestSqlite(input: {
  employeeKey: string;
  employeeName: string;
  empNo: string;
  department: string;
  positionTitle: string;
  docType: HrDocRequestType;
  otherDocType: string;
  purpose: string;
  firstDayOfService: string;
  attachmentFileName: string;
  attachmentMimeType: string;
  attachmentSizeBytes: number;
  attachmentDataUrl: string;
}): Promise<HrDocumentRequest> {
  const db = await getSqliteDbHandle();
  const nowIso = new Date().toISOString();
  const year = Number(nowIso.slice(0, 4)) || new Date().getFullYear();
  let insertedId = 0;

  const savedBlob = saveBlobFromDataUrl('docreq', input.attachmentDataUrl);
  const createdNewBlob = Boolean(savedBlob.blobRef && !isBlobRef(input.attachmentDataUrl));

  db.run('BEGIN TRANSACTION');
  try {
    runStmt(
      db,
      `INSERT INTO hr_doc_requests (
         control_no, employee_key, employee_name, emp_no, department, position_title,
         doc_type, other_doc_type, purpose, first_day_of_service,
         attachment_file_name, attachment_mime_type, attachment_size_bytes, attachment_data_url,
         status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)`,
      [
        `TMP-HR-${randomUUID()}`,
        s(input.employeeKey, 160),
        s(input.employeeName, 180),
        s(input.empNo, 80),
        s(input.department, 40) || 'JHS',
        s(input.positionTitle, 140),
        input.docType,
        s(input.otherDocType, 200),
        s(input.purpose, 800),
        isValidIsoDate(input.firstDayOfService) ? input.firstDayOfService : '',
        savedBlob.blobRef ? sanitizeUploadFileName(input.attachmentFileName) : '',
        s(input.attachmentMimeType, 80) || savedBlob.mimeType,
        Math.max(0, Number(input.attachmentSizeBytes) || savedBlob.fileSizeBytes || 0),
        savedBlob.blobRef,
        nowIso,
        nowIso,
      ]
    );
    insertedId = Number(oneRow(db, 'SELECT last_insert_rowid() AS id')?.['id'] || 0);
    const controlNo = formatControlNumber('HR', year, insertedId);
    runStmt(db, 'UPDATE hr_doc_requests SET control_no = ? WHERE id = ?', [controlNo, insertedId]);
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    if (createdNewBlob) {
      deleteBlobRef(savedBlob.blobRef);
    }
    throw err;
  }
  commitSqliteChanges();
  const saved = oneRow(
    db,
    `SELECT ${DOC_REQ_META_COLS} FROM hr_doc_requests WHERE id = ?`,
    [insertedId]
  );
  if (!saved) throw new Error('Failed to load created document request.');
  return mapDocRequest(saved);
}

export async function updateHrDocRequestStatusSqlite(
  id: number,
  params: {
    status?: HrDocRequestStatus;
    hrRemarks?: string;
    processedBy?: string;
  }
): Promise<HrDocumentRequest | null> {
  const db = await getSqliteDbHandle();
  const existing = oneRow(db, 'SELECT id FROM hr_doc_requests WHERE id = ?', [id]);
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  const sets: string[] = ['updated_at = ?'];
  const vals: (string | number | null)[] = [nowIso];

  if (params.status) {
    sets.push('status = ?');
    vals.push(params.status);
    if (params.status !== 'Pending') {
      sets.push('processed_at = ?');
      vals.push(nowIso);
    }
  }
  if (params.hrRemarks !== undefined) {
    sets.push('hr_remarks = ?');
    vals.push(s(params.hrRemarks, 600));
  }
  if (params.processedBy !== undefined) {
    sets.push('processed_by = ?');
    vals.push(s(params.processedBy, 140));
  }

  vals.push(id);
  runStmt(db, `UPDATE hr_doc_requests SET ${sets.join(', ')} WHERE id = ?`, vals);
  commitSqliteChanges();
  const updated = oneRow(
    db,
    `SELECT ${DOC_REQ_META_COLS} FROM hr_doc_requests WHERE id = ?`,
    [id]
  );
  return updated ? mapDocRequest(updated) : null;
}

export async function deleteHrDocRequestSqlite(id: number): Promise<boolean> {
  const db = await getSqliteDbHandle();
  const existing = oneRow(
    db,
    'SELECT id, attachment_data_url FROM hr_doc_requests WHERE id = ?',
    [id]
  );
  if (!existing) return false;
  const oldBlobRef = str(existing['attachment_data_url']);
  runStmt(db, 'DELETE FROM hr_doc_requests WHERE id = ?', [id]);
  commitSqliteChanges();
  deleteBlobRef(oldBlobRef);
  return true;
}

// ---- Employee Profile Correction Requests ----

const PROFILE_FIELD_TO_SQL_COL: Record<HrProfileUpdateFieldKey, string | null> = {
  email: 'email',
  mobileNumber: 'mobile_number',
  residentialAddress: 'residential_address',
  positionTitle: 'position_title',
  plantillaItemNo: 'plantilla_item_no',
  dateOfOriginalAppointment: 'date_of_original_appointment',
  dateOfLastPromotion: 'date_of_last_promotion',
  tin: 'tin',
  gsisNo: 'gsis_no',
  philhealthNo: 'philhealth_no',
  pagibigNo: 'pagibig_no',
  prcLicenseNo: 'prc_license_no',
  eligibility: 'eligibility',
  highestEducation: 'highest_education',
  other: null,
};

function mapProfileUpdate(row: SqlRow): HrProfileUpdateRequest {
  const rawKey = str(row['field_key']);
  const fieldKey: HrProfileUpdateFieldKey = Object.prototype.hasOwnProperty.call(
    PROFILE_FIELD_TO_SQL_COL,
    rawKey
  )
    ? (rawKey as HrProfileUpdateFieldKey)
    : 'other';
  const rawStatus = str(row['status']);
  const status: HrProfileUpdateStatus =
    rawStatus === 'Approved' || rawStatus === 'Disapproved' ? rawStatus : 'Pending';
  return {
    id: Number(row['id']),
    controlNo: str(row['control_no']),
    employeeKey: str(row['employee_key']),
    employeeName: str(row['employee_name']),
    empNo: str(row['emp_no']),
    fieldKey,
    fieldLabel: str(row['field_label']),
    currentValue: str(row['current_value']),
    newValue: str(row['new_value']),
    remarks: str(row['remarks']),
    status,
    reviewedBy: str(row['reviewed_by']),
    reviewerRemarks: str(row['reviewer_remarks']),
    reviewedAt: str(row['reviewed_at']),
    createdAt: str(row['created_at']) || new Date().toISOString(),
    updatedAt: str(row['updated_at']) || new Date().toISOString(),
  };
}

export async function listHrProfileUpdatesSqlite(
  employeeKey?: string
): Promise<HrProfileUpdateRequest[]> {
  const db = await getSqliteDbHandle();
  const rows = employeeKey
    ? allRows(
        db,
        'SELECT * FROM hr_profile_update_requests WHERE employee_key = ? ORDER BY created_at DESC, id DESC',
        [employeeKey]
      )
    : allRows(db, 'SELECT * FROM hr_profile_update_requests ORDER BY created_at DESC, id DESC');
  return rows.map(mapProfileUpdate);
}

export async function createHrProfileUpdateSqlite(input: {
  employeeKey: string;
  employeeName: string;
  empNo: string;
  fieldKey: HrProfileUpdateFieldKey;
  fieldLabel: string;
  currentValue: string;
  newValue: string;
  remarks: string;
}): Promise<HrProfileUpdateRequest> {
  const db = await getSqliteDbHandle();
  const nowIso = new Date().toISOString();
  const year = Number(nowIso.slice(0, 4)) || new Date().getFullYear();
  let insertedId = 0;

  db.run('BEGIN TRANSACTION');
  try {
    runStmt(
      db,
      `INSERT INTO hr_profile_update_requests (
         control_no, employee_key, employee_name, emp_no, field_key, field_label,
         current_value, new_value, remarks, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)`,
      [
        `TMP-PU-${randomUUID()}`,
        s(input.employeeKey, 160),
        s(input.employeeName, 180),
        s(input.empNo, 80),
        input.fieldKey,
        s(input.fieldLabel, 140),
        s(input.currentValue, 300),
        s(input.newValue, 300),
        s(input.remarks, 600),
        nowIso,
        nowIso,
      ]
    );
    insertedId = Number(oneRow(db, 'SELECT last_insert_rowid() AS id')?.['id'] || 0);
    const controlNo = formatControlNumber('PU', year, insertedId);
    runStmt(db, 'UPDATE hr_profile_update_requests SET control_no = ? WHERE id = ?', [
      controlNo,
      insertedId,
    ]);
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
  commitSqliteChanges();
  const saved = oneRow(db, 'SELECT * FROM hr_profile_update_requests WHERE id = ?', [insertedId]);
  if (!saved) throw new Error('Failed to load created profile update request.');
  return mapProfileUpdate(saved);
}

export async function updateHrProfileUpdateStatusSqlite(
  id: number,
  params: {
    status: HrProfileUpdateStatus;
    reviewedBy?: string;
    reviewerRemarks?: string;
    applyToProfile?: boolean;
  }
): Promise<HrProfileUpdateRequest | null> {
  const db = await getSqliteDbHandle();
  const existingRow = oneRow(db, 'SELECT * FROM hr_profile_update_requests WHERE id = ?', [id]);
  if (!existingRow) return null;

  const existing = mapProfileUpdate(existingRow);
  const nowIso = new Date().toISOString();

  db.run('BEGIN TRANSACTION');
  try {
    runStmt(
      db,
      `UPDATE hr_profile_update_requests
       SET status = ?, reviewed_by = ?, reviewer_remarks = ?, reviewed_at = ?, updated_at = ?
       WHERE id = ?`,
      [
        params.status,
        params.reviewedBy !== undefined ? s(params.reviewedBy, 140) : existing.reviewedBy,
        params.reviewerRemarks !== undefined
          ? s(params.reviewerRemarks, 600)
          : existing.reviewerRemarks,
        params.status === 'Pending' ? '' : nowIso,
        nowIso,
        id,
      ]
    );

    if (params.status === 'Approved' && params.applyToProfile !== false) {
      const targetCol = PROFILE_FIELD_TO_SQL_COL[existing.fieldKey];
      if (targetCol) {
        const cleanVal = s(existing.newValue, 300);
        const isDateCol =
          targetCol === 'date_of_original_appointment' || targetCol === 'date_of_last_promotion';
        if (!isDateCol || !cleanVal || isValidIsoDate(cleanVal)) {
          const personnelExists = oneRow(
            db,
            'SELECT id FROM hr_personnel_records WHERE employee_key = ?',
            [existing.employeeKey]
          );
          if (personnelExists) {
            runStmt(
              db,
              `UPDATE hr_personnel_records SET ${targetCol} = ?, updated_at = ? WHERE employee_key = ?`,
              [cleanVal, nowIso, existing.employeeKey]
            );
          } else {
            runStmt(
              db,
              `INSERT INTO hr_personnel_records (
                 employee_key, emp_no, full_name, department, position_title, ${targetCol}, updated_at
               ) VALUES (?, ?, ?, 'JHS', '', ?, ?)`,
              [existing.employeeKey, existing.empNo, existing.employeeName, cleanVal, nowIso]
            );
          }
          if (targetCol === 'position_title') {
            runStmt(
              db,
              'UPDATE hr_employee_accounts SET position_title = ?, updated_at = ? WHERE employee_key = ?',
              [cleanVal, nowIso, existing.employeeKey]
            );
          }
        }
      }
    }
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }

  commitSqliteChanges();
  const updated = oneRow(db, 'SELECT * FROM hr_profile_update_requests WHERE id = ?', [id]);
  return updated ? mapProfileUpdate(updated) : null;
}

export async function deleteHrProfileUpdateSqlite(id: number): Promise<boolean> {
  const db = await getSqliteDbHandle();
  const existing = oneRow(db, 'SELECT id FROM hr_profile_update_requests WHERE id = ?', [id]);
  if (!existing) return false;
  runStmt(db, 'DELETE FROM hr_profile_update_requests WHERE id = ?', [id]);
  commitSqliteChanges();
  return true;
}

// ---- School Memoranda & Monthly Calendars ----

const MEMO_META_COLS = `
  id, title, memo_number, series, kind, calendar_month, issued_date, description,
  extracted_text, file_name, mime_type, file_size_bytes,
  (length(file_data_url) > 0) AS has_file,
  uploaded_by, created_at, updated_at
`;

function mapSchoolMemo(row: SqlRow): HrSchoolMemoItem {
  const rawKind = str(row['kind']);
  const kind: HrSchoolMemoKind = rawKind === 'calendar' ? 'calendar' : 'memo';
  const hasFileCol = row['has_file'];
  const fileUrl = str(row['file_data_url']);
  return {
    id: Number(row['id']),
    title: str(row['title']),
    memoNumber: str(row['memo_number']),
    series: str(row['series']),
    kind,
    calendarMonth: str(row['calendar_month']),
    issuedDate: str(row['issued_date']),
    description: str(row['description']),
    extractedText: str(row['extracted_text']),
    fileName: str(row['file_name']),
    mimeType: str(row['mime_type']),
    fileSizeBytes: Number(row['file_size_bytes'] || 0),
    hasFile: hasFileCol !== undefined ? Boolean(Number(hasFileCol)) : fileUrl.length > 0,
    uploadedBy: str(row['uploaded_by']),
    createdAt: str(row['created_at']) || new Date().toISOString(),
    updatedAt: str(row['updated_at']) || new Date().toISOString(),
  };
}

export async function listHrSchoolMemosSqlite(kind?: HrSchoolMemoKind): Promise<HrSchoolMemoItem[]> {
  const db = await getSqliteDbHandle();
  const rows = kind
    ? allRows(
        db,
        `SELECT ${MEMO_META_COLS} FROM hr_school_memos WHERE kind = ? ORDER BY issued_date DESC, created_at DESC, id DESC`,
        [kind]
      )
    : allRows(
        db,
        `SELECT ${MEMO_META_COLS} FROM hr_school_memos ORDER BY issued_date DESC, created_at DESC, id DESC`
      );
  return rows.map(mapSchoolMemo);
}

export async function getHrSchoolMemoFileSqlite(id: number): Promise<{
  fileName: string;
  mimeType: string;
  fileDataUrl: string;
} | null> {
  const db = await getSqliteDbHandle();
  const row = oneRow(
    db,
    'SELECT file_name, mime_type, file_data_url FROM hr_school_memos WHERE id = ? LIMIT 1',
    [id]
  );
  if (!row) return null;
  return {
    fileName: str(row['file_name']) || 'memorandum',
    mimeType: str(row['mime_type']) || 'application/pdf',
    fileDataUrl: str(row['file_data_url']),
  };
}

export async function createHrSchoolMemoSqlite(input: {
  title: string;
  memoNumber: string;
  series: string;
  kind: HrSchoolMemoKind;
  calendarMonth: string;
  issuedDate: string;
  description: string;
  extractedText?: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  fileDataUrl: string;
  uploadedBy: string;
}): Promise<HrSchoolMemoItem> {
  const db = await getSqliteDbHandle();
  const nowIso = new Date().toISOString();
  const savedBlob = saveBlobFromDataUrl('memo', input.fileDataUrl);
  const createdNewBlob = Boolean(savedBlob.blobRef && !isBlobRef(input.fileDataUrl));
  let insertedId = 0;
  try {
    runStmt(
      db,
      `INSERT INTO hr_school_memos (
         title, memo_number, series, kind, calendar_month, issued_date, description,
         extracted_text, file_name, mime_type, file_size_bytes, file_data_url, uploaded_by,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        s(input.title, 220),
        s(input.memoNumber, 80),
        s(input.series, 20),
        input.kind === 'calendar' ? 'calendar' : 'memo',
        s(input.calendarMonth, 40),
        isValidIsoDate(input.issuedDate) ? input.issuedDate : nowIso.slice(0, 10),
        s(input.description, 1000),
        s(input.extractedText || '', 25000),
        savedBlob.blobRef ? sanitizeUploadFileName(input.fileName) : '',
        s(input.mimeType, 80) || savedBlob.mimeType,
        Math.max(0, Number(input.fileSizeBytes) || savedBlob.fileSizeBytes || 0),
        savedBlob.blobRef,
        s(input.uploadedBy, 140) || 'HR Administrator',
        nowIso,
        nowIso,
      ]
    );
    insertedId = Number(oneRow(db, 'SELECT last_insert_rowid() AS id')?.['id'] || 0);
  } catch (err) {
    if (createdNewBlob) {
      deleteBlobRef(savedBlob.blobRef);
    }
    throw err;
  }
  commitSqliteChanges();
  const saved = oneRow(db, `SELECT ${MEMO_META_COLS} FROM hr_school_memos WHERE id = ?`, [
    insertedId,
  ]);
  if (!saved) throw new Error('Failed to load created school memo.');
  return mapSchoolMemo(saved);
}

export async function updateHrSchoolMemoSqlite(
  id: number,
  patch: {
    title?: string;
    memoNumber?: string;
    series?: string;
    calendarMonth?: string;
    issuedDate?: string;
    description?: string;
    extractedText?: string;
  }
): Promise<HrSchoolMemoItem | null> {
  const db = await getSqliteDbHandle();
  const existing = oneRow(db, `SELECT ${MEMO_META_COLS} FROM hr_school_memos WHERE id = ?`, [id]);
  if (!existing) return null;
  const current = mapSchoolMemo(existing);
  const nowIso = new Date().toISOString();
  const nextTitle = patch.title !== undefined ? s(patch.title, 220) || current.title : current.title;
  const nextMemoNo = patch.memoNumber !== undefined ? s(patch.memoNumber, 80) : current.memoNumber;
  const nextSeries = patch.series !== undefined ? s(patch.series, 20) : current.series;
  const nextMonth = patch.calendarMonth !== undefined ? s(patch.calendarMonth, 40) : current.calendarMonth;
  const nextDate =
    patch.issuedDate !== undefined && isValidIsoDate(patch.issuedDate)
      ? patch.issuedDate
      : current.issuedDate;
  const nextDesc = patch.description !== undefined ? s(patch.description, 1000) : current.description;
  const nextText =
    patch.extractedText !== undefined ? s(patch.extractedText, 25000) : current.extractedText || '';

  runStmt(
    db,
    `UPDATE hr_school_memos
     SET title = ?, memo_number = ?, series = ?, calendar_month = ?, issued_date = ?,
         description = ?, extracted_text = ?, updated_at = ?
     WHERE id = ?`,
    [nextTitle, nextMemoNo, nextSeries, nextMonth, nextDate, nextDesc, nextText, nowIso, id]
  );
  commitSqliteChanges();
  const saved = oneRow(db, `SELECT ${MEMO_META_COLS} FROM hr_school_memos WHERE id = ?`, [id]);
  return saved ? mapSchoolMemo(saved) : null;
}

export async function deleteHrSchoolMemoSqlite(id: number): Promise<boolean> {
  const db = await getSqliteDbHandle();
  const existing = oneRow(db, 'SELECT id, file_data_url FROM hr_school_memos WHERE id = ?', [id]);
  if (!existing) return false;
  const oldBlobRef = str(existing['file_data_url']);
  runStmt(db, 'DELETE FROM hr_memo_reads WHERE memo_id = ?', [id]);
  runStmt(db, 'DELETE FROM hr_school_memos WHERE id = ?', [id]);
  commitSqliteChanges();
  deleteBlobRef(oldBlobRef);
  return true;
}

export async function acknowledgeHrMemoSqlite(params: {
  memoId: number;
  employeeKey: string;
  employeeName: string;
  department: string;
}): Promise<{ memoId: number; readAt: string }> {
  const db = await getSqliteDbHandle();
  const exists = oneRow(db, 'SELECT id FROM hr_school_memos WHERE id = ?', [params.memoId]);
  if (!exists) {
    throw new Error('School memorandum not found.');
  }
  const existingRead = oneRow(
    db,
    'SELECT read_at FROM hr_memo_reads WHERE memo_id = ? AND employee_key = ?',
    [params.memoId, params.employeeKey]
  );
  if (existingRead && typeof existingRead.read_at === 'string') {
    return { memoId: params.memoId, readAt: existingRead.read_at };
  }
  const nowIso = new Date().toISOString();
  runStmt(
    db,
    `INSERT OR IGNORE INTO hr_memo_reads (memo_id, employee_key, employee_name, department, read_at)
     VALUES (?, ?, ?, ?, ?)`,
    [params.memoId, params.employeeKey, params.employeeName, params.department, nowIso]
  );
  commitSqliteChanges();
  return { memoId: params.memoId, readAt: nowIso };
}

export async function listEmployeeMemoReadsSqlite(
  employeeKey: string
): Promise<Record<number, string>> {
  const db = await getSqliteDbHandle();
  const rows = allRows(
    db,
    'SELECT memo_id, read_at FROM hr_memo_reads WHERE employee_key = ?',
    [employeeKey]
  );
  const map: Record<number, string> = {};
  for (const r of rows) {
    map[Number(r.memo_id)] = String(r.read_at || '');
  }
  return map;
}

export async function listAllHrMemoReadsSqlite(): Promise<
  { memoId: number; employeeKey: string; employeeName: string; department: string; readAt: string }[]
> {
  const db = await getSqliteDbHandle();
  const rows = allRows(
    db,
    'SELECT memo_id, employee_key, employee_name, department, read_at FROM hr_memo_reads ORDER BY read_at DESC'
  );
  return rows.map((r) => ({
    memoId: Number(r.memo_id),
    employeeKey: String(r.employee_key || ''),
    employeeName: String(r.employee_name || ''),
    department: String(r.department || ''),
    readAt: String(r.read_at || ''),
  }));
}

// ---- Filing Overlap Detection & Supersede Helpers ----

export async function findOverlappingFilingsSqlite(params: {
  employeeKey: string;
  startDate: string;
  endDate: string;
  excludeKind?: 'leave' | 'travel' | 'locator';
  excludeId?: number;
}): Promise<FilingConflictItem[]> {
  const db = await getSqliteDbHandle();
  const leaves = allRows(db, 'SELECT * FROM hr_leave_applications WHERE employee_key = ?', [
    params.employeeKey,
  ]).map(mapLeave);
  const travels = allRows(db, 'SELECT * FROM hr_travel_authorities WHERE employee_key = ?', [
    params.employeeKey,
  ]).map(mapTravel);
  const locators = allRows(db, 'SELECT * FROM hr_locator_slips WHERE employee_key = ?', [
    params.employeeKey,
  ]).map(mapLocator);

  return findOverlappingActiveFilings({
    employeeKey: params.employeeKey,
    startDate: params.startDate,
    endDate: params.endDate,
    excludeKind: params.excludeKind,
    excludeId: params.excludeId,
    leaves,
    travels,
    locators,
  });
}

export async function supersedeOverlappingFilingsSqlite(params: {
  employeeKey: string;
  startDate: string;
  endDate: string;
  supersededByControlNo: string;
  supersededByLabel: string;
  excludeKind?: 'leave' | 'travel' | 'locator';
  excludeId?: number;
}): Promise<FilingConflictItem[]> {
  const conflicts = await findOverlappingFilingsSqlite(params);
  if (conflicts.length === 0) return [];

  const db = await getSqliteDbHandle();
  const nowIso = new Date().toISOString();
  const note = `Superseded by ${params.supersededByControlNo}${
    params.supersededByLabel ? ` (${params.supersededByLabel})` : ''
  }`;

  db.run('BEGIN TRANSACTION');
  try {
    for (const c of conflicts) {
      if (c.kind === 'leave') {
        runStmt(
          db,
          `UPDATE hr_leave_applications
           SET status = 'Disapproved', approver_remarks = ?, decided_at = ?, updated_at = ?
           WHERE id = ?`,
          [note, nowIso, nowIso, c.id]
        );
      } else if (c.kind === 'travel') {
        runStmt(
          db,
          `UPDATE hr_travel_authorities
           SET status = 'Disapproved', approver_remarks = ?, decided_at = ?, updated_at = ?
           WHERE id = ?`,
          [note, nowIso, nowIso, c.id]
        );
      } else if (c.kind === 'locator') {
        runStmt(
          db,
          `UPDATE hr_locator_slips
           SET status = 'Disapproved', approver_remarks = ?, decided_at = ?, updated_at = ?
           WHERE id = ?`,
          [note, nowIso, nowIso, c.id]
        );
      }
    }
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
  commitSqliteChanges();
  return conflicts;
}


