import { randomUUID } from 'node:crypto';
import { and, desc, eq, or, sql } from 'drizzle-orm';
import { db, isCloudSqlConfigured } from './index.ts';
import {
  hr201Documents,
  hrEmployeeAccounts,
  hrLeaveApplications,
  hrPersonnelRecords,
  hrTravelAuthorities,
} from './schema.ts';
import {
  compute201Completeness,
  computeNextYearlySequence,
  formatControlNumber,
  sanitizeTrackingSchoolId,
} from '../utils/hrRules.ts';
import {
  bulkUpsertHrPersonnelSqlite,
  createHr201DocumentSqlite,
  createHrLeaveApplicationSqlite,
  createHrTravelAuthoritySqlite,
  deleteHr201DocumentSqlite,
  deleteHrEmployeeAccountSqlite,
  deleteHrLeaveApplicationSqlite,
  deleteHrTravelAuthoritySqlite,
  findHrPersonnelByEmailSqlite,
  getHr201DocumentByIdSqlite,
  getHr201DocumentFileSqlite,
  getHrEmployeeAccountByGoogleEmailSqlite,
  getHrEmployeeAccountByKeySqlite,
  getHrEmployeeAccountByLoginSqlite,
  getHrLeaveByIdSqlite,
  getHrPersonnelByKeySqlite,
  getHrSummarySqlite,
  getHrTravelByIdSqlite,
  listHr201DocumentsSqlite,
  listHrEmployeeAccountsSqlite,
  listHrLeaveApplicationsForEmployeeSqlite,
  listHrLeaveApplicationsSqlite,
  listHrPersonnelSqlite,
  listHrTravelAuthoritiesForEmployeeSqlite,
  listHrTravelAuthoritiesSqlite,
  touchHrEmployeeLastLoginSqlite,
  updateHr201DocumentMetadataSqlite,
  updateHr201DocumentStatusSqlite,
  updateHrEmployeePasswordSqlite,
  updateHrLeaveStatusSqlite,
  updateHrLocatorStatusSqlite,
  updateHrPersonnelSelfServiceSqlite,
  updateHrTravelStatusSqlite,
  upsertHrEmployeeAccountSqlite,
  upsertHrPersonnelSqlite,
  createHrLocatorSlipSqlite,
  deleteHrLocatorSlipSqlite,
  getHrLocatorByIdSqlite,
  listHrLocatorSlipsForEmployeeSqlite,
  listHrLocatorSlipsSqlite,
  listHrDocRequestsSqlite,
  getHrDocRequestByIdSqlite,
  getHrDocRequestAttachmentSqlite,
  createHrDocRequestSqlite,
  updateHrDocRequestStatusSqlite,
  deleteHrDocRequestSqlite,
  listHrProfileUpdatesSqlite,
  createHrProfileUpdateSqlite,
  updateHrProfileUpdateStatusSqlite,
  deleteHrProfileUpdateSqlite,
  listHrSchoolMemosSqlite,
  getHrSchoolMemoFileSqlite,
  createHrSchoolMemoSqlite,
  updateHrSchoolMemoSqlite,
  deleteHrSchoolMemoSqlite,
  acknowledgeHrMemoSqlite,
  listEmployeeMemoReadsSqlite,
  listAllHrMemoReadsSqlite,
  findOverlappingFilingsSqlite,
  supersedeOverlappingFilingsSqlite,
} from './hrSqliteStore.ts';
import type {
  FilingConflictItem,
  Hr201Document,
  HrDocumentRequest,
  HrEmployeeAccount,
  HrLeaveApplication,
  HrLocatorSlip,
  HrLocatorType,
  HrPersonnelRecord,
  HrProfileUpdateRequest,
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

function wrapDbError(context: string, error: unknown): never {
  console.error(`HR database error (${context}):`, error);
  throw new Error('Database operation failed. Please try again later.', { cause: error });
}

function mapDocRow(row: {
  id: number;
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
  hasFile?: boolean;
  fileDataUrl?: string;
  verificationStatus: string;
  remarks: string;
  uploadedBy: string;
  createdAt: Date;
}): Hr201Document {
  return {
    id: row.id,
    employeeKey: row.employeeKey,
    employeeName: row.employeeName,
    category: row.category as Hr201Document['category'],
    documentTitle: row.documentTitle,
    documentNumber: row.documentNumber,
    dateIssued: row.dateIssued,
    expiryDate: row.expiryDate,
    fileName: row.fileName,
    mimeType: row.mimeType,
    fileSizeBytes: row.fileSizeBytes,
    hasFile: typeof row.hasFile === 'boolean' ? row.hasFile : Boolean(row.fileDataUrl && row.fileDataUrl.length > 0),
    verificationStatus: (['Pending', 'Verified', 'Needs Renewal'].includes(row.verificationStatus)
      ? row.verificationStatus
      : 'Pending') as Hr201Document['verificationStatus'],
    remarks: row.remarks,
    uploadedBy: row.uploadedBy,
    createdAt: row.createdAt ? row.createdAt.toISOString() : new Date().toISOString(),
  };
}

function mapPersonnelRow(row: typeof hrPersonnelRecords.$inferSelect): HrPersonnelRecord {
  return {
    ...row,
    gender: (['male', 'female', 'unspecified'].includes(row.gender)
      ? row.gender
      : 'unspecified') as HrPersonnelRecord['gender'],
    civilStatus: (['single', 'married', 'widowed', 'separated', 'unspecified'].includes(
      row.civilStatus
    )
      ? row.civilStatus
      : 'unspecified') as HrPersonnelRecord['civilStatus'],
    isSoloParent: Boolean(row.isSoloParent),
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : undefined,
  };
}

function mapLeaveRow(row: typeof hrLeaveApplications.$inferSelect): HrLeaveApplication {
  return {
    id: row.id,
    controlNo: row.controlNo,
    employeeKey: row.employeeKey,
    employeeName: row.employeeName,
    empNo: row.empNo,
    department: row.department,
    positionTitle: row.positionTitle,
    monthlySalary: row.monthlySalary,
    leaveTypeId: row.leaveTypeId,
    leaveTypeLabel: row.leaveTypeLabel,
    withPay: row.withPay,
    dateFiled: row.dateFiled,
    startDate: row.startDate,
    endDate: row.endDate,
    workingDays: row.workingDays,
    commutation: row.commutation === 'Requested' ? 'Requested' : 'Not Requested',
    locationDetail: row.locationDetail,
    leaveDetailOption: row.leaveDetailOption || '',
    sickIllness: row.sickIllness || '',
    reason: row.reason,
    creditBalanceAtFiling: row.creditBalanceAtFiling,
    status: row.status as HrRequestStatus,
    approverName: row.approverName,
    approverRemarks: row.approverRemarks,
    decidedAt: row.decidedAt,
    postedToDtr: row.postedToDtr,
    createdAt: row.createdAt ? row.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : new Date().toISOString(),
  };
}

function mapTravelRow(row: typeof hrTravelAuthorities.$inferSelect): HrTravelAuthority {
  const accompanying = Array.isArray(row.accompanyingPersonnel)
    ? (row.accompanyingPersonnel as HrTravelAccompanyingPerson[])
    : [];
  return {
    id: row.id,
    controlNo: row.controlNo,
    employeeKey: row.employeeKey,
    employeeName: row.employeeName,
    empNo: row.empNo,
    department: row.department,
    positionTitle: row.positionTitle,
    permanentStation: row.permanentStation || '',
    accompanyingPersonnel: accompanying,
    dateFiled: row.dateFiled,
    travelScope: row.travelScope as HrTravelScope,
    travelType: row.travelType as HrTravelType,
    destination: row.destination,
    venue: row.venue,
    hostOfActivity: row.hostOfActivity || '',
    purpose: row.purpose,
    memoReference: row.memoReference,
    startDate: row.startDate,
    endDate: row.endDate,
    estimatedDays: row.estimatedDays,
    fundSource: row.fundSource as HrTravelFundSource,
    estimatedExpense: row.estimatedExpense,
    itineraryNotes: row.itineraryNotes,
    recommendingAuthority: row.recommendingAuthority || '',
    recommendedAt: row.recommendedAt || '',
    status: row.status as HrRequestStatus,
    approverName: row.approverName,
    approverRemarks: row.approverRemarks,
    decidedAt: row.decidedAt,
    postedToDtr: row.postedToDtr,
    createdAt: row.createdAt ? row.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : new Date().toISOString(),
  };
}

export async function getHrSummary(): Promise<HrSummaryPayload> {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrSummarySqlite();
    } catch (err) {
      wrapDbError('getHrSummary:sqlite', err);
    }
  }
  try {
    const [personnelRows, docCats, leaves, travels] = await Promise.all([
      db.select({ employeeKey: hrPersonnelRecords.employeeKey }).from(hrPersonnelRecords),
      db
        .select({
          employeeKey: hr201Documents.employeeKey,
          category: hr201Documents.category,
          verificationStatus: hr201Documents.verificationStatus,
        })
        .from(hr201Documents),
      db.select({ status: hrLeaveApplications.status }).from(hrLeaveApplications),
      db.select({ status: hrTravelAuthorities.status }).from(hrTravelAuthorities),
    ]);

    const docsByEmp = new Map<string, { category: Hr201Document['category'] }[]>();
    let verifiedDocuments = 0;
    for (const d of docCats) {
      if (d.verificationStatus === 'Verified') verifiedDocuments += 1;
      const list = docsByEmp.get(d.employeeKey) || [];
      list.push({ category: d.category as Hr201Document['category'] });
      docsByEmp.set(d.employeeKey, list);
    }

    const allKeys = new Set<string>([
      ...personnelRows.map((p) => p.employeeKey),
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
      pendingLeaves: leaves.filter((l) => l.status === 'Pending' || l.status === 'Endorsed').length,
      approvedLeaves: leaves.filter((l) => l.status === 'Approved').length,
      pendingTravels: travels.filter((t) => t.status === 'Pending' || t.status === 'Endorsed').length,
      approvedTravels: travels.filter((t) => t.status === 'Approved' || t.status === 'Completed').length,
    };
  } catch (err) {
    wrapDbError('getHrSummary', err);
  }
}

export async function listHrPersonnel(): Promise<HrPersonnelRecord[]> {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrPersonnelSqlite();
    } catch (err) {
      wrapDbError('listHrPersonnel:sqlite', err);
    }
  }
  try {
    const rows = await db
      .select()
      .from(hrPersonnelRecords)
      .orderBy(hrPersonnelRecords.fullName);
    return rows.map((r) => mapPersonnelRow(r));
  } catch (err) {
    wrapDbError('listHrPersonnel', err);
  }
}

export async function upsertHrPersonnel(
  record: Omit<HrPersonnelRecord, 'id' | 'updatedAt'>
): Promise<HrPersonnelRecord> {
  if (!isCloudSqlConfigured()) {
    try {
      return await upsertHrPersonnelSqlite(record);
    } catch (err) {
      wrapDbError('upsertHrPersonnel:sqlite', err);
    }
  }
  try {
    const now = new Date();
    const [saved] = await db
      .insert(hrPersonnelRecords)
      .values({
        employeeKey: record.employeeKey,
        empNo: record.empNo,
        fullName: record.fullName,
        department: record.department,
        positionTitle: record.positionTitle,
        plantillaItemNo: record.plantillaItemNo,
        employmentStatus: record.employmentStatus,
        salaryGrade: record.salaryGrade,
        stepIncrement: record.stepIncrement,
        dateOfOriginalAppointment: record.dateOfOriginalAppointment,
        dateOfLastPromotion: record.dateOfLastPromotion,
        tin: record.tin,
        gsisNo: record.gsisNo,
        philhealthNo: record.philhealthNo,
        pagibigNo: record.pagibigNo,
        prcLicenseNo: record.prcLicenseNo,
        prcExpiryDate: record.prcExpiryDate,
        highestEducation: record.highestEducation,
        eligibility: record.eligibility,
        bloodType: record.bloodType,
        mobileNumber: record.mobileNumber,
        email: record.email,
        residentialAddress: record.residentialAddress,
        emergencyContactName: record.emergencyContactName,
        emergencyContactRelation: record.emergencyContactRelation,
        emergencyContactPhone: record.emergencyContactPhone,
        notes: record.notes,
        gender: record.gender || 'unspecified',
        civilStatus: record.civilStatus || 'unspecified',
        isSoloParent: Boolean(record.isSoloParent),
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: hrPersonnelRecords.employeeKey,
        set: {
          empNo: record.empNo,
          fullName: record.fullName,
          department: record.department,
          positionTitle: record.positionTitle,
          plantillaItemNo: record.plantillaItemNo,
          employmentStatus: record.employmentStatus,
          salaryGrade: record.salaryGrade,
          stepIncrement: record.stepIncrement,
          dateOfOriginalAppointment: record.dateOfOriginalAppointment,
          dateOfLastPromotion: record.dateOfLastPromotion,
          tin: record.tin,
          gsisNo: record.gsisNo,
          philhealthNo: record.philhealthNo,
          pagibigNo: record.pagibigNo,
          prcLicenseNo: record.prcLicenseNo,
          prcExpiryDate: record.prcExpiryDate,
          highestEducation: record.highestEducation,
          eligibility: record.eligibility,
          bloodType: record.bloodType,
          mobileNumber: record.mobileNumber,
          email: record.email,
          residentialAddress: record.residentialAddress,
          emergencyContactName: record.emergencyContactName,
          emergencyContactRelation: record.emergencyContactRelation,
          emergencyContactPhone: record.emergencyContactPhone,
          notes: record.notes,
          gender: record.gender || 'unspecified',
          civilStatus: record.civilStatus || 'unspecified',
          isSoloParent: Boolean(record.isSoloParent),
          updatedAt: now,
        },
      })
      .returning();

    return mapPersonnelRow(saved);
  } catch (err) {
    wrapDbError('upsertHrPersonnel', err);
  }
}

export async function bulkUpsertHrPersonnel(
  records: Omit<HrPersonnelRecord, 'id' | 'updatedAt'>[]
): Promise<HrPersonnelRecord[]> {
  if (records.length === 0) return [];
  if (!isCloudSqlConfigured()) {
    try {
      return await bulkUpsertHrPersonnelSqlite(records);
    } catch (err) {
      wrapDbError('bulkUpsertHrPersonnel:sqlite', err);
    }
  }
  try {
    const savedItems: HrPersonnelRecord[] = [];
    for (const record of records) {
      const saved = await upsertHrPersonnel(record);
      savedItems.push(saved);
    }
    return savedItems;
  } catch (err) {
    wrapDbError('bulkUpsertHrPersonnel', err);
  }
}

export async function listHr201Documents(employeeKey?: string): Promise<Hr201Document[]> {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHr201DocumentsSqlite(employeeKey);
    } catch (err) {
      wrapDbError('listHr201Documents:sqlite', err);
    }
  }
  try {
    const query = db
      .select({
        id: hr201Documents.id,
        employeeKey: hr201Documents.employeeKey,
        employeeName: hr201Documents.employeeName,
        category: hr201Documents.category,
        documentTitle: hr201Documents.documentTitle,
        documentNumber: hr201Documents.documentNumber,
        dateIssued: hr201Documents.dateIssued,
        expiryDate: hr201Documents.expiryDate,
        fileName: hr201Documents.fileName,
        mimeType: hr201Documents.mimeType,
        fileSizeBytes: hr201Documents.fileSizeBytes,
        hasFile: sql<boolean>`length(${hr201Documents.fileDataUrl}) > 0`,
        verificationStatus: hr201Documents.verificationStatus,
        remarks: hr201Documents.remarks,
        uploadedBy: hr201Documents.uploadedBy,
        createdAt: hr201Documents.createdAt,
      })
      .from(hr201Documents);

    const rows = employeeKey
      ? await query
          .where(eq(hr201Documents.employeeKey, employeeKey))
          .orderBy(desc(hr201Documents.createdAt))
      : await query.orderBy(desc(hr201Documents.createdAt));

    return rows.map((r) => mapDocRow(r));
  } catch (err) {
    wrapDbError('listHr201Documents', err);
  }
}

export async function createHr201Document(input: {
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
  if (!isCloudSqlConfigured()) {
    try {
      return await createHr201DocumentSqlite(input);
    } catch (err) {
      wrapDbError('createHr201Document:sqlite', err);
    }
  }
  try {
    const [inserted] = await db
      .insert(hr201Documents)
      .values({
        employeeKey: input.employeeKey,
        employeeName: input.employeeName,
        category: input.category,
        documentTitle: input.documentTitle,
        documentNumber: input.documentNumber,
        dateIssued: input.dateIssued,
        expiryDate: input.expiryDate,
        fileName: input.fileName,
        mimeType: input.mimeType,
        fileSizeBytes: input.fileSizeBytes,
        fileDataUrl: input.fileDataUrl,
        verificationStatus: 'Pending',
        remarks: input.remarks,
        uploadedBy: input.uploadedBy,
      })
      .returning();
    return mapDocRow(inserted);
  } catch (err) {
    wrapDbError('createHr201Document', err);
  }
}

export async function getHr201DocumentFile(id: number): Promise<{
  fileName: string;
  mimeType: string;
  fileDataUrl: string;
} | null> {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHr201DocumentFileSqlite(id);
    } catch (err) {
      wrapDbError('getHr201DocumentFile:sqlite', err);
    }
  }
  try {
    const [row] = await db
      .select({
        fileName: hr201Documents.fileName,
        mimeType: hr201Documents.mimeType,
        fileDataUrl: hr201Documents.fileDataUrl,
      })
      .from(hr201Documents)
      .where(eq(hr201Documents.id, id))
      .limit(1);
    return row || null;
  } catch (err) {
    wrapDbError('getHr201DocumentFile', err);
  }
}

export async function updateHr201DocumentStatus(
  id: number,
  verificationStatus: 'Pending' | 'Verified' | 'Needs Renewal',
  remarks?: string
): Promise<Hr201Document | null> {
  if (!isCloudSqlConfigured()) {
    try {
      return await updateHr201DocumentStatusSqlite(id, verificationStatus, remarks);
    } catch (err) {
      wrapDbError('updateHr201DocumentStatus:sqlite', err);
    }
  }
  try {
    const [updated] = await db
      .update(hr201Documents)
      .set({
        verificationStatus,
        ...(remarks !== undefined ? { remarks } : {}),
      })
      .where(eq(hr201Documents.id, id))
      .returning();
    return updated ? mapDocRow(updated) : null;
  } catch (err) {
    wrapDbError('updateHr201DocumentStatus', err);
  }
}

export async function updateHr201DocumentMetadata(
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
  if (!isCloudSqlConfigured()) {
    try {
      return await updateHr201DocumentMetadataSqlite(id, patch);
    } catch (err) {
      wrapDbError('updateHr201DocumentMetadata:sqlite', err);
    }
  }
  try {
    const sets: Partial<typeof hr201Documents.$inferInsert> = {};
    if (patch.employeeKey !== undefined) sets.employeeKey = patch.employeeKey;
    if (patch.employeeName !== undefined) sets.employeeName = patch.employeeName;
    if (patch.documentTitle !== undefined) sets.documentTitle = patch.documentTitle;
    if (patch.documentNumber !== undefined) sets.documentNumber = patch.documentNumber;
    if (patch.dateIssued !== undefined) sets.dateIssued = patch.dateIssued;
    if (patch.expiryDate !== undefined) sets.expiryDate = patch.expiryDate;
    if (patch.remarks !== undefined) sets.remarks = patch.remarks;

    if (Object.keys(sets).length === 0) {
      const [existing] = await db
        .select()
        .from(hr201Documents)
        .where(eq(hr201Documents.id, id))
        .limit(1);
      return existing ? mapDocRow(existing) : null;
    }

    const [updated] = await db
      .update(hr201Documents)
      .set(sets)
      .where(eq(hr201Documents.id, id))
      .returning();
    return updated ? mapDocRow(updated) : null;
  } catch (err) {
    wrapDbError('updateHr201DocumentMetadata', err);
  }
}

export async function deleteHr201Document(id: number): Promise<boolean> {
  if (!isCloudSqlConfigured()) {
    try {
      return await deleteHr201DocumentSqlite(id);
    } catch (err) {
      wrapDbError('deleteHr201Document:sqlite', err);
    }
  }
  try {
    const deleted = await db
      .delete(hr201Documents)
      .where(eq(hr201Documents.id, id))
      .returning({ id: hr201Documents.id });
    return deleted.length > 0;
  } catch (err) {
    wrapDbError('deleteHr201Document', err);
  }
}

export async function listHrLeaveApplications(): Promise<HrLeaveApplication[]> {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrLeaveApplicationsSqlite();
    } catch (err) {
      wrapDbError('listHrLeaveApplications:sqlite', err);
    }
  }
  try {
    const rows = await db
      .select()
      .from(hrLeaveApplications)
      .orderBy(desc(hrLeaveApplications.createdAt));
    return rows.map(mapLeaveRow);
  } catch (err) {
    wrapDbError('listHrLeaveApplications', err);
  }
}

export async function createHrLeaveApplication(input: {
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
  if (!isCloudSqlConfigured()) {
    try {
      return await createHrLeaveApplicationSqlite(input);
    } catch (err) {
      wrapDbError('createHrLeaveApplication:sqlite', err);
    }
  }
  try {
    const year = Number(input.dateFiled.slice(0, 4)) || new Date().getFullYear();
    const updated = await db.transaction(async (tx) => {
      const tempControl = `TMP-AL-${randomUUID()}`;
      const [inserted] = await tx
        .insert(hrLeaveApplications)
        .values({
          controlNo: tempControl,
          ...input,
          status: 'Pending',
        })
        .returning();
      const existing = await tx
        .select({ controlNo: hrLeaveApplications.controlNo })
        .from(hrLeaveApplications)
        .where(sql`${hrLeaveApplications.id} != ${inserted.id}`);
      const seq = computeNextYearlySequence(
        existing.map((r) => r.controlNo),
        ['AL', 'LA'],
        year
      );
      const schoolId = sanitizeTrackingSchoolId(process.env.SCHOOL_ID || '');
      const controlNo = formatControlNumber('AL', year, seq, schoolId);
      const [finalized] = await tx
        .update(hrLeaveApplications)
        .set({ controlNo })
        .where(eq(hrLeaveApplications.id, inserted.id))
        .returning();
      return finalized;
    });
    return mapLeaveRow(updated);
  } catch (err) {
    wrapDbError('createHrLeaveApplication', err);
  }
}

export async function updateHrLeaveStatus(
  id: number,
  params: {
    status?: HrRequestStatus;
    approverName?: string;
    approverRemarks?: string;
    postedToDtr?: boolean;
  }
): Promise<HrLeaveApplication | null> {
  if (!isCloudSqlConfigured()) {
    try {
      return await updateHrLeaveStatusSqlite(id, params);
    } catch (err) {
      wrapDbError('updateHrLeaveStatus:sqlite', err);
    }
  }
  try {
    const now = new Date();
    const updates: Partial<typeof hrLeaveApplications.$inferInsert> = {
      updatedAt: now,
    };
    if (params.status) {
      updates.status = params.status;
      if (params.status !== 'Pending') {
        updates.decidedAt = now.toISOString();
      }
    }
    if (params.approverName !== undefined) updates.approverName = params.approverName;
    if (params.approverRemarks !== undefined) updates.approverRemarks = params.approverRemarks;
    if (params.postedToDtr !== undefined) updates.postedToDtr = params.postedToDtr;

    const [updated] = await db
      .update(hrLeaveApplications)
      .set(updates)
      .where(eq(hrLeaveApplications.id, id))
      .returning();
    return updated ? mapLeaveRow(updated) : null;
  } catch (err) {
    wrapDbError('updateHrLeaveStatus', err);
  }
}

export async function deleteHrLeaveApplication(id: number): Promise<boolean> {
  if (!isCloudSqlConfigured()) {
    try {
      return await deleteHrLeaveApplicationSqlite(id);
    } catch (err) {
      wrapDbError('deleteHrLeaveApplication:sqlite', err);
    }
  }
  try {
    const deleted = await db
      .delete(hrLeaveApplications)
      .where(eq(hrLeaveApplications.id, id))
      .returning({ id: hrLeaveApplications.id });
    return deleted.length > 0;
  } catch (err) {
    wrapDbError('deleteHrLeaveApplication', err);
  }
}

export async function listHrTravelAuthorities(): Promise<HrTravelAuthority[]> {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrTravelAuthoritiesSqlite();
    } catch (err) {
      wrapDbError('listHrTravelAuthorities:sqlite', err);
    }
  }
  try {
    const rows = await db
      .select()
      .from(hrTravelAuthorities)
      .orderBy(desc(hrTravelAuthorities.createdAt));
    return rows.map(mapTravelRow);
  } catch (err) {
    wrapDbError('listHrTravelAuthorities', err);
  }
}

export async function createHrTravelAuthority(input: {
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
  if (!isCloudSqlConfigured()) {
    try {
      return await createHrTravelAuthoritySqlite(input);
    } catch (err) {
      wrapDbError('createHrTravelAuthority:sqlite', err);
    }
  }
  try {
    const year = Number(input.dateFiled.slice(0, 4)) || new Date().getFullYear();
    const updated = await db.transaction(async (tx) => {
      const tempControl = `TMP-AT-${randomUUID()}`;
      const [inserted] = await tx
        .insert(hrTravelAuthorities)
        .values({
          controlNo: tempControl,
          ...input,
          status: 'Pending',
        })
        .returning();
      const existing = await tx
        .select({ controlNo: hrTravelAuthorities.controlNo })
        .from(hrTravelAuthorities)
        .where(sql`${hrTravelAuthorities.id} != ${inserted.id}`);
      const seq = computeNextYearlySequence(
        existing.map((r) => r.controlNo),
        ['AT'],
        year
      );
      const schoolId = sanitizeTrackingSchoolId(process.env.SCHOOL_ID || '');
      const controlNo = formatControlNumber('AT', year, seq, schoolId);
      const [finalized] = await tx
        .update(hrTravelAuthorities)
        .set({ controlNo })
        .where(eq(hrTravelAuthorities.id, inserted.id))
        .returning();
      return finalized;
    });
    return mapTravelRow(updated);
  } catch (err) {
    wrapDbError('createHrTravelAuthority', err);
  }
}

export async function updateHrTravelStatus(
  id: number,
  params: {
    status?: HrRequestStatus;
    approverName?: string;
    approverRemarks?: string;
    postedToDtr?: boolean;
  }
): Promise<HrTravelAuthority | null> {
  if (!isCloudSqlConfigured()) {
    try {
      return await updateHrTravelStatusSqlite(id, params);
    } catch (err) {
      wrapDbError('updateHrTravelStatus:sqlite', err);
    }
  }
  try {
    const now = new Date();
    const updates: Partial<typeof hrTravelAuthorities.$inferInsert> = {
      updatedAt: now,
    };
    if (params.status) {
      updates.status = params.status;
      if (params.status !== 'Pending') {
        updates.decidedAt = now.toISOString();
      }
    }
    if (params.approverName !== undefined) updates.approverName = params.approverName;
    if (params.approverRemarks !== undefined) updates.approverRemarks = params.approverRemarks;
    if (params.postedToDtr !== undefined) updates.postedToDtr = params.postedToDtr;

    const [updated] = await db
      .update(hrTravelAuthorities)
      .set(updates)
      .where(eq(hrTravelAuthorities.id, id))
      .returning();
    return updated ? mapTravelRow(updated) : null;
  } catch (err) {
    wrapDbError('updateHrTravelStatus', err);
  }
}

export async function deleteHrTravelAuthority(id: number): Promise<boolean> {
  if (!isCloudSqlConfigured()) {
    try {
      return await deleteHrTravelAuthoritySqlite(id);
    } catch (err) {
      wrapDbError('deleteHrTravelAuthority:sqlite', err);
    }
  }
  try {
    const deleted = await db
      .delete(hrTravelAuthorities)
      .where(eq(hrTravelAuthorities.id, id))
      .returning({ id: hrTravelAuthorities.id });
    return deleted.length > 0;
  } catch (err) {
    wrapDbError('deleteHrTravelAuthority', err);
  }
}

// ---- Employee Self-Service Accounts & Scoped Queries ----

function mapAccountRow(row: typeof hrEmployeeAccounts.$inferSelect): HrEmployeeAccount {
  return {
    id: row.id,
    employeeKey: row.employeeKey,
    employeeName: row.employeeName,
    empNo: row.empNo,
    department: row.department,
    positionTitle: row.positionTitle,
    username: row.username,
    hasPassword: Boolean(row.passwordHash && row.passwordHash.length > 0),
    googleEmail: row.googleEmail,
    active: row.active,
    mustChangePassword: row.mustChangePassword,
    lastLoginAt: row.lastLoginAt,
    createdAt: row.createdAt ? row.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : new Date().toISOString(),
  };
}

export async function getHrPersonnelByKey(employeeKey: string): Promise<HrPersonnelRecord | null> {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrPersonnelByKeySqlite(employeeKey);
    } catch (err) {
      wrapDbError('getHrPersonnelByKey:sqlite', err);
    }
  }
  try {
    const [row] = await db
      .select()
      .from(hrPersonnelRecords)
      .where(eq(hrPersonnelRecords.employeeKey, employeeKey))
      .limit(1);
    if (!row) return null;
    return mapPersonnelRow(row);
  } catch (err) {
    wrapDbError('getHrPersonnelByKey', err);
  }
}

export async function findHrPersonnelByEmail(email: string): Promise<HrPersonnelRecord[]> {
  if (!isCloudSqlConfigured()) {
    try {
      return await findHrPersonnelByEmailSqlite(email);
    } catch (err) {
      wrapDbError('findHrPersonnelByEmail:sqlite', err);
    }
  }
  try {
    const clean = email.trim().toLowerCase();
    if (!clean) return [];
    const rows = await db
      .select()
      .from(hrPersonnelRecords)
      .where(sql`lower(${hrPersonnelRecords.email}) = ${clean}`);
    return rows.map((row) => mapPersonnelRow(row));
  } catch (err) {
    wrapDbError('findHrPersonnelByEmail', err);
  }
}

export async function updateHrPersonnelSelfService(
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
  if (!isCloudSqlConfigured()) {
    try {
      return await updateHrPersonnelSelfServiceSqlite(employeeKey, fallbackMeta, updates);
    } catch (err) {
      wrapDbError('updateHrPersonnelSelfService:sqlite', err);
    }
  }
  try {
    const now = new Date();
    const existing = await getHrPersonnelByKey(employeeKey);
    if (existing) {
      const [saved] = await db
        .update(hrPersonnelRecords)
        .set({ ...updates, updatedAt: now })
        .where(eq(hrPersonnelRecords.employeeKey, employeeKey))
        .returning();
      return mapPersonnelRow(saved);
    }
    const [inserted] = await db
      .insert(hrPersonnelRecords)
      .values({
        employeeKey,
        empNo: fallbackMeta.empNo,
        fullName: fallbackMeta.fullName,
        department: fallbackMeta.department || 'JHS',
        positionTitle: fallbackMeta.positionTitle,
        ...updates,
        updatedAt: now,
      })
      .returning();
    return mapPersonnelRow(inserted);
  } catch (err) {
    wrapDbError('updateHrPersonnelSelfService', err);
  }
}

export async function getHr201DocumentById(id: number): Promise<{
  id: number;
  employeeKey: string;
  fileName: string;
  mimeType: string;
  fileDataUrl: string;
  verificationStatus: string;
} | null> {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHr201DocumentByIdSqlite(id);
    } catch (err) {
      wrapDbError('getHr201DocumentById:sqlite', err);
    }
  }
  try {
    const [row] = await db
      .select({
        id: hr201Documents.id,
        employeeKey: hr201Documents.employeeKey,
        fileName: hr201Documents.fileName,
        mimeType: hr201Documents.mimeType,
        fileDataUrl: hr201Documents.fileDataUrl,
        verificationStatus: hr201Documents.verificationStatus,
      })
      .from(hr201Documents)
      .where(eq(hr201Documents.id, id))
      .limit(1);
    return row || null;
  } catch (err) {
    wrapDbError('getHr201DocumentById', err);
  }
}

export async function listHrLeaveApplicationsForEmployee(
  employeeKey: string
): Promise<HrLeaveApplication[]> {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrLeaveApplicationsForEmployeeSqlite(employeeKey);
    } catch (err) {
      wrapDbError('listHrLeaveApplicationsForEmployee:sqlite', err);
    }
  }
  try {
    const rows = await db
      .select()
      .from(hrLeaveApplications)
      .where(eq(hrLeaveApplications.employeeKey, employeeKey))
      .orderBy(desc(hrLeaveApplications.createdAt));
    return rows.map(mapLeaveRow);
  } catch (err) {
    wrapDbError('listHrLeaveApplicationsForEmployee', err);
  }
}

export async function getHrLeaveById(id: number): Promise<HrLeaveApplication | null> {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrLeaveByIdSqlite(id);
    } catch (err) {
      wrapDbError('getHrLeaveById:sqlite', err);
    }
  }
  try {
    const [row] = await db
      .select()
      .from(hrLeaveApplications)
      .where(eq(hrLeaveApplications.id, id))
      .limit(1);
    return row ? mapLeaveRow(row) : null;
  } catch (err) {
    wrapDbError('getHrLeaveById', err);
  }
}

export async function listHrTravelAuthoritiesForEmployee(
  employeeKey: string
): Promise<HrTravelAuthority[]> {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrTravelAuthoritiesForEmployeeSqlite(employeeKey);
    } catch (err) {
      wrapDbError('listHrTravelAuthoritiesForEmployee:sqlite', err);
    }
  }
  try {
    const rows = await db
      .select()
      .from(hrTravelAuthorities)
      .where(eq(hrTravelAuthorities.employeeKey, employeeKey))
      .orderBy(desc(hrTravelAuthorities.createdAt));
    return rows.map(mapTravelRow);
  } catch (err) {
    wrapDbError('listHrTravelAuthoritiesForEmployee', err);
  }
}

export async function getHrTravelById(id: number): Promise<HrTravelAuthority | null> {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrTravelByIdSqlite(id);
    } catch (err) {
      wrapDbError('getHrTravelById:sqlite', err);
    }
  }
  try {
    const [row] = await db
      .select()
      .from(hrTravelAuthorities)
      .where(eq(hrTravelAuthorities.id, id))
      .limit(1);
    return row ? mapTravelRow(row) : null;
  } catch (err) {
    wrapDbError('getHrTravelById', err);
  }
}

export async function listHrEmployeeAccounts(): Promise<HrEmployeeAccount[]> {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrEmployeeAccountsSqlite();
    } catch (err) {
      wrapDbError('listHrEmployeeAccounts:sqlite', err);
    }
  }
  try {
    const rows = await db
      .select()
      .from(hrEmployeeAccounts)
      .orderBy(hrEmployeeAccounts.employeeName);
    return rows.map(mapAccountRow);
  } catch (err) {
    wrapDbError('listHrEmployeeAccounts', err);
  }
}

export async function getHrEmployeeAccountByKey(
  employeeKey: string
): Promise<(typeof hrEmployeeAccounts.$inferSelect) | null> {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrEmployeeAccountByKeySqlite(employeeKey);
    } catch (err) {
      wrapDbError('getHrEmployeeAccountByKey:sqlite', err);
    }
  }
  try {
    const [row] = await db
      .select()
      .from(hrEmployeeAccounts)
      .where(eq(hrEmployeeAccounts.employeeKey, employeeKey))
      .limit(1);
    return row || null;
  } catch (err) {
    wrapDbError('getHrEmployeeAccountByKey', err);
  }
}

export async function getHrEmployeeAccountByLogin(
  identifier: string
): Promise<(typeof hrEmployeeAccounts.$inferSelect) | null> {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrEmployeeAccountByLoginSqlite(identifier);
    } catch (err) {
      wrapDbError('getHrEmployeeAccountByLogin:sqlite', err);
    }
  }
  try {
    const clean = identifier.trim().toLowerCase();
    if (!clean) return null;
    const [row] = await db
      .select()
      .from(hrEmployeeAccounts)
      .where(
        or(
          sql`lower(${hrEmployeeAccounts.username}) = ${clean}`,
          and(
            sql`length(${hrEmployeeAccounts.empNo}) > 0`,
            sql`lower(${hrEmployeeAccounts.empNo}) = ${clean}`
          )
        )
      )
      .limit(1);
    return row || null;
  } catch (err) {
    wrapDbError('getHrEmployeeAccountByLogin', err);
  }
}

export async function getHrEmployeeAccountByGoogleEmail(
  email: string
): Promise<(typeof hrEmployeeAccounts.$inferSelect) | null> {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrEmployeeAccountByGoogleEmailSqlite(email);
    } catch (err) {
      wrapDbError('getHrEmployeeAccountByGoogleEmail:sqlite', err);
    }
  }
  try {
    const clean = email.trim().toLowerCase();
    if (!clean) return null;
    const [row] = await db
      .select()
      .from(hrEmployeeAccounts)
      .where(
        and(
          sql`length(${hrEmployeeAccounts.googleEmail}) > 0`,
          sql`lower(${hrEmployeeAccounts.googleEmail}) = ${clean}`
        )
      )
      .limit(1);
    return row || null;
  } catch (err) {
    wrapDbError('getHrEmployeeAccountByGoogleEmail', err);
  }
}

export async function upsertHrEmployeeAccount(input: {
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
  if (!isCloudSqlConfigured()) {
    try {
      return await upsertHrEmployeeAccountSqlite(input);
    } catch (err) {
      if (err instanceof Error && /already assigned/i.test(err.message)) {
        throw err;
      }
      wrapDbError('upsertHrEmployeeAccount:sqlite', err);
    }
  }
  try {
    const now = new Date();
    const existing = await getHrEmployeeAccountByKey(input.employeeKey);
    if (existing) {
      const [updated] = await db
        .update(hrEmployeeAccounts)
        .set({
          employeeName: input.employeeName,
          empNo: input.empNo,
          department: input.department || 'JHS',
          positionTitle: input.positionTitle,
          username: input.username.toLowerCase(),
          ...(input.passwordHash !== undefined ? { passwordHash: input.passwordHash } : {}),
          googleEmail: input.googleEmail.toLowerCase(),
          active: input.active,
          ...(input.mustChangePassword !== undefined
            ? { mustChangePassword: input.mustChangePassword }
            : {}),
          updatedAt: now,
        })
        .where(eq(hrEmployeeAccounts.employeeKey, input.employeeKey))
        .returning();
      return mapAccountRow(updated);
    }

    const [inserted] = await db
      .insert(hrEmployeeAccounts)
      .values({
        employeeKey: input.employeeKey,
        employeeName: input.employeeName,
        empNo: input.empNo,
        department: input.department || 'JHS',
        positionTitle: input.positionTitle,
        username: input.username.toLowerCase(),
        passwordHash: input.passwordHash || '',
        googleEmail: input.googleEmail.toLowerCase(),
        active: input.active,
        mustChangePassword: Boolean(input.mustChangePassword),
        updatedAt: now,
      })
      .returning();
    return mapAccountRow(inserted);
  } catch (err) {
    const pgErr = err as { code?: string; cause?: { code?: string } };
    const code = pgErr?.code || pgErr?.cause?.code;
    if (code === '23505') {
      throw new Error('That login username is already assigned to another employee.');
    }
    wrapDbError('upsertHrEmployeeAccount', err);
  }
}

export async function updateHrEmployeePassword(
  employeeKey: string,
  passwordHash: string,
  mustChangePassword = false
): Promise<boolean> {
  if (!isCloudSqlConfigured()) {
    try {
      return await updateHrEmployeePasswordSqlite(employeeKey, passwordHash, mustChangePassword);
    } catch (err) {
      wrapDbError('updateHrEmployeePassword:sqlite', err);
    }
  }
  try {
    const updated = await db
      .update(hrEmployeeAccounts)
      .set({
        passwordHash,
        mustChangePassword,
        updatedAt: new Date(),
      })
      .where(eq(hrEmployeeAccounts.employeeKey, employeeKey))
      .returning({ id: hrEmployeeAccounts.id });
    return updated.length > 0;
  } catch (err) {
    wrapDbError('updateHrEmployeePassword', err);
  }
}

export async function touchHrEmployeeLastLogin(employeeKey: string): Promise<void> {
  if (!isCloudSqlConfigured()) {
    await touchHrEmployeeLastLoginSqlite(employeeKey);
    return;
  }
  try {
    await db
      .update(hrEmployeeAccounts)
      .set({ lastLoginAt: new Date().toISOString() })
      .where(eq(hrEmployeeAccounts.employeeKey, employeeKey));
  } catch (err) {
    console.error('Unable to update employee last login:', err);
  }
}

export async function deleteHrEmployeeAccount(employeeKey: string): Promise<boolean> {
  if (!isCloudSqlConfigured()) {
    try {
      return await deleteHrEmployeeAccountSqlite(employeeKey);
    } catch (err) {
      wrapDbError('deleteHrEmployeeAccount:sqlite', err);
    }
  }
  try {
    const deleted = await db
      .delete(hrEmployeeAccounts)
      .where(eq(hrEmployeeAccounts.employeeKey, employeeKey))
      .returning({ id: hrEmployeeAccounts.id });
    return deleted.length > 0;
  } catch (err) {
    wrapDbError('deleteHrEmployeeAccount', err);
  }
}

export async function listHrLocatorSlips(): Promise<HrLocatorSlip[]> {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrLocatorSlipsSqlite();
    } catch (err) {
      wrapDbError('listHrLocatorSlips:sqlite', err);
    }
  }
  return await listHrLocatorSlipsSqlite();
}

export async function listHrLocatorSlipsForEmployee(employeeKey: string): Promise<HrLocatorSlip[]> {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrLocatorSlipsForEmployeeSqlite(employeeKey);
    } catch (err) {
      wrapDbError('listHrLocatorSlipsForEmployee:sqlite', err);
    }
  }
  return await listHrLocatorSlipsForEmployeeSqlite(employeeKey);
}

export async function getHrLocatorById(id: number): Promise<HrLocatorSlip | null> {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrLocatorByIdSqlite(id);
    } catch (err) {
      wrapDbError('getHrLocatorById:sqlite', err);
    }
  }
  return await getHrLocatorByIdSqlite(id);
}

export async function createHrLocatorSlip(input: Parameters<typeof createHrLocatorSlipSqlite>[0]): Promise<HrLocatorSlip> {
  if (!isCloudSqlConfigured()) {
    try {
      return await createHrLocatorSlipSqlite(input);
    } catch (err) {
      wrapDbError('createHrLocatorSlip:sqlite', err);
    }
  }
  return await createHrLocatorSlipSqlite(input);
}

export async function updateHrLocatorStatus(
  id: number,
  payload: Parameters<typeof updateHrLocatorStatusSqlite>[1]
): Promise<HrLocatorSlip | null> {
  if (!isCloudSqlConfigured()) {
    try {
      return await updateHrLocatorStatusSqlite(id, payload);
    } catch (err) {
      wrapDbError('updateHrLocatorStatus:sqlite', err);
    }
  }
  return await updateHrLocatorStatusSqlite(id, payload);
}

export async function deleteHrLocatorSlip(id: number): Promise<boolean> {
  if (!isCloudSqlConfigured()) {
    try {
      return await deleteHrLocatorSlipSqlite(id);
    } catch (err) {
      wrapDbError('deleteHrLocatorSlip:sqlite', err);
    }
  }
  return await deleteHrLocatorSlipSqlite(id);
}

// ---- HR Document Requests, Profile Corrections, School Memos & Overlap Helpers ----

export async function listHrDocRequests(employeeKey?: string): Promise<HrDocumentRequest[]> {
  try {
    return await listHrDocRequestsSqlite(employeeKey);
  } catch (err) {
    wrapDbError('listHrDocRequests:sqlite', err);
  }
}

export async function getHrDocRequestById(id: number): Promise<HrDocumentRequest | null> {
  try {
    return await getHrDocRequestByIdSqlite(id);
  } catch (err) {
    wrapDbError('getHrDocRequestById:sqlite', err);
  }
}

export async function getHrDocRequestAttachment(id: number) {
  try {
    return await getHrDocRequestAttachmentSqlite(id);
  } catch (err) {
    wrapDbError('getHrDocRequestAttachment:sqlite', err);
  }
}

export async function createHrDocRequest(
  input: Parameters<typeof createHrDocRequestSqlite>[0]
): Promise<HrDocumentRequest> {
  try {
    return await createHrDocRequestSqlite(input);
  } catch (err) {
    wrapDbError('createHrDocRequest:sqlite', err);
  }
}

export async function updateHrDocRequestStatus(
  id: number,
  params: Parameters<typeof updateHrDocRequestStatusSqlite>[1]
): Promise<HrDocumentRequest | null> {
  try {
    return await updateHrDocRequestStatusSqlite(id, params);
  } catch (err) {
    wrapDbError('updateHrDocRequestStatus:sqlite', err);
  }
}

export async function deleteHrDocRequest(id: number): Promise<boolean> {
  try {
    return await deleteHrDocRequestSqlite(id);
  } catch (err) {
    wrapDbError('deleteHrDocRequest:sqlite', err);
  }
}

export async function listHrProfileUpdates(employeeKey?: string): Promise<HrProfileUpdateRequest[]> {
  try {
    return await listHrProfileUpdatesSqlite(employeeKey);
  } catch (err) {
    wrapDbError('listHrProfileUpdates:sqlite', err);
  }
}

export async function createHrProfileUpdate(
  input: Parameters<typeof createHrProfileUpdateSqlite>[0]
): Promise<HrProfileUpdateRequest> {
  try {
    return await createHrProfileUpdateSqlite(input);
  } catch (err) {
    wrapDbError('createHrProfileUpdate:sqlite', err);
  }
}

export async function updateHrProfileUpdateStatus(
  id: number,
  params: Parameters<typeof updateHrProfileUpdateStatusSqlite>[1]
): Promise<HrProfileUpdateRequest | null> {
  try {
    return await updateHrProfileUpdateStatusSqlite(id, params);
  } catch (err) {
    wrapDbError('updateHrProfileUpdateStatus:sqlite', err);
  }
}

export async function deleteHrProfileUpdate(id: number): Promise<boolean> {
  try {
    return await deleteHrProfileUpdateSqlite(id);
  } catch (err) {
    wrapDbError('deleteHrProfileUpdate:sqlite', err);
  }
}

export async function listHrSchoolMemos(kind?: HrSchoolMemoKind): Promise<HrSchoolMemoItem[]> {
  try {
    return await listHrSchoolMemosSqlite(kind);
  } catch (err) {
    wrapDbError('listHrSchoolMemos:sqlite', err);
  }
}

export async function getHrSchoolMemoFile(id: number) {
  try {
    return await getHrSchoolMemoFileSqlite(id);
  } catch (err) {
    wrapDbError('getHrSchoolMemoFile:sqlite', err);
  }
}

export async function createHrSchoolMemo(
  input: Parameters<typeof createHrSchoolMemoSqlite>[0]
): Promise<HrSchoolMemoItem> {
  try {
    return await createHrSchoolMemoSqlite(input);
  } catch (err) {
    wrapDbError('createHrSchoolMemo:sqlite', err);
  }
}

export async function updateHrSchoolMemo(
  id: number,
  patch: Parameters<typeof updateHrSchoolMemoSqlite>[1]
): Promise<HrSchoolMemoItem | null> {
  try {
    return await updateHrSchoolMemoSqlite(id, patch);
  } catch (err) {
    wrapDbError('updateHrSchoolMemo:sqlite', err);
  }
}

export async function deleteHrSchoolMemo(id: number): Promise<boolean> {
  try {
    return await deleteHrSchoolMemoSqlite(id);
  } catch (err) {
    wrapDbError('deleteHrSchoolMemo:sqlite', err);
  }
}

export async function acknowledgeHrMemo(
  params: Parameters<typeof acknowledgeHrMemoSqlite>[0]
) {
  try {
    return await acknowledgeHrMemoSqlite(params);
  } catch (err) {
    wrapDbError('acknowledgeHrMemo:sqlite', err);
  }
}

export async function listEmployeeMemoReads(employeeKey: string) {
  try {
    return await listEmployeeMemoReadsSqlite(employeeKey);
  } catch (err) {
    wrapDbError('listEmployeeMemoReads:sqlite', err);
  }
}

export async function listAllHrMemoReads() {
  try {
    return await listAllHrMemoReadsSqlite();
  } catch (err) {
    wrapDbError('listAllHrMemoReads:sqlite', err);
  }
}

export async function findOverlappingFilings(
  params: Parameters<typeof findOverlappingFilingsSqlite>[0]
): Promise<FilingConflictItem[]> {
  try {
    return await findOverlappingFilingsSqlite(params);
  } catch (err) {
    wrapDbError('findOverlappingFilings:sqlite', err);
  }
}

export async function supersedeOverlappingFilings(
  params: Parameters<typeof supersedeOverlappingFilingsSqlite>[0]
): Promise<FilingConflictItem[]> {
  try {
    return await supersedeOverlappingFilingsSqlite(params);
  } catch (err) {
    wrapDbError('supersedeOverlappingFilings:sqlite', err);
  }
}



