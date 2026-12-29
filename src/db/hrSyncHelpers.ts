import { and, eq } from 'drizzle-orm';
import { db, isCloudSqlConfigured } from './index.ts';
import {
  hr201Documents,
  hrEmployeeAccounts,
  hrLeaveApplications,
  hrTravelAuthorities,
} from './schema.ts';
import { upsertHrPersonnel } from './hrService.ts';
import { applySyncSnapshotToSqlite } from './hrSqliteStore.ts';
import { isValidIsoDate, sanitizeUploadFileName, validate201FileDataUrl } from '../utils/hrRules.ts';
import { buildDocumentSyncKey } from '../utils/hrSyncRules.ts';
import type {
  Hr201Document,
  HrEmployeeAccount,
  HrLeaveApplication,
  HrPersonnelRecord,
  HrRequestStatus,
  HrTravelAccompanyingPerson,
  HrTravelAuthority,
} from '../types/hr.ts';

const VALID_REQUEST_STATUSES = new Set<string>([
  'Pending',
  'Endorsed',
  'Approved',
  'Disapproved',
  'Cancelled',
  'Completed',
]);

const VALID_DOC_STATUSES = new Set<string>(['Pending', 'Verified', 'Needs Renewal']);

function s(v: unknown, max = 400): string {
  return String(v ?? '').trim().slice(0, max);
}

export async function applySyncSnapshotToDb(payload: {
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
  if (!isCloudSqlConfigured()) {
    return applySyncSnapshotToSqlite(payload);
  }
  let personnelUpserted = 0;
  for (const p of payload.personnel) {
    const key = s(p.employeeKey, 160);
    const fullName = s(p.fullName, 180);
    if (!key || !fullName) continue;
    await upsertHrPersonnel({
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
    });
    personnelUpserted += 1;
  }

  // Deduplicate 201 docs by sync key against existing DB rows
  const existingDocs = await db
    .select({
      id: hr201Documents.id,
      employeeKey: hr201Documents.employeeKey,
      category: hr201Documents.category,
      documentTitle: hr201Documents.documentTitle,
      documentNumber: hr201Documents.documentNumber,
      createdAt: hr201Documents.createdAt,
    })
    .from(hr201Documents);
  const existingDocByKey = new Map<string, number>();
  for (const row of existingDocs) {
    existingDocByKey.set(
      buildDocumentSyncKey({
        employeeKey: row.employeeKey,
        category: row.category,
        documentTitle: row.documentTitle,
        documentNumber: row.documentNumber,
        createdAt: row.createdAt ? row.createdAt.toISOString() : '',
      }),
      row.id
    );
  }

  let documentsUpserted = 0;
  for (const d of payload.documents) {
    const employeeKey = s(d.employeeKey, 160);
    const employeeName = s(d.employeeName, 180);
    const documentTitle = s(d.documentTitle, 180);
    if (!employeeKey || !employeeName || !documentTitle) continue;
    const rawDataUrl = typeof d.fileDataUrl === 'string' ? d.fileDataUrl.trim() : '';
    const validFile = rawDataUrl ? validate201FileDataUrl(rawDataUrl) : { ok: true, mimeType: s(d.mimeType, 80), approxBytes: Number(d.fileSizeBytes) || 0 };
    const safeDataUrl = validFile.ok ? rawDataUrl : '';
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
    const existingId = existingDocByKey.get(syncKey);
    if (existingId) {
      await db
        .update(hr201Documents)
        .set({
          verificationStatus: status,
          remarks: s(d.remarks, 500),
          ...(safeDataUrl
            ? {
                fileDataUrl: safeDataUrl,
                mimeType: validFile.mimeType || s(d.mimeType, 80),
                fileSizeBytes: validFile.approxBytes || Number(d.fileSizeBytes) || 0,
              }
            : {}),
        })
        .where(eq(hr201Documents.id, existingId));
    } else {
      const createdAtDate = d.createdAt && !Number.isNaN(Date.parse(d.createdAt))
        ? new Date(d.createdAt)
        : new Date();
      const [inserted] = await db
        .insert(hr201Documents)
        .values({
          employeeKey,
          employeeName,
          category: s(d.category, 60) || 'other',
          documentTitle,
          documentNumber: s(d.documentNumber, 100),
          dateIssued: isValidIsoDate(s(d.dateIssued, 20)) ? s(d.dateIssued, 20) : '',
          expiryDate: isValidIsoDate(s(d.expiryDate, 20)) ? s(d.expiryDate, 20) : '',
          fileName: sanitizeUploadFileName(s(d.fileName, 140)),
          mimeType: validFile.mimeType || s(d.mimeType, 80),
          fileSizeBytes: safeDataUrl ? validFile.approxBytes : Number(d.fileSizeBytes) || 0,
          fileDataUrl: safeDataUrl,
          verificationStatus: status,
          remarks: s(d.remarks, 500),
          uploadedBy: s(d.uploadedBy, 100) || 'Cloud Sync',
          createdAt: createdAtDate,
        })
        .returning({ id: hr201Documents.id });
      existingDocByKey.set(syncKey, inserted.id);
    }
    documentsUpserted += 1;
  }

  let leavesUpserted = 0;
  for (const l of payload.leaves) {
    const controlNo = s(l.controlNo, 60);
    const employeeKey = s(l.employeeKey, 160);
    if (!controlNo || !employeeKey) continue;
    const status = (VALID_REQUEST_STATUSES.has(s(l.status, 40)) ? s(l.status, 40) : 'Pending') as HrRequestStatus;
    const now = l.updatedAt && !Number.isNaN(Date.parse(l.updatedAt)) ? new Date(l.updatedAt) : new Date();
    const existing = await db
      .select({ id: hrLeaveApplications.id })
      .from(hrLeaveApplications)
      .where(eq(hrLeaveApplications.controlNo, controlNo))
      .limit(1);
    if (existing.length > 0) {
      await db
        .update(hrLeaveApplications)
        .set({
          status,
          approverName: s(l.approverName, 140),
          approverRemarks: s(l.approverRemarks, 500),
          decidedAt: s(l.decidedAt, 40),
          postedToDtr: Boolean(l.postedToDtr),
          updatedAt: now,
        })
        .where(eq(hrLeaveApplications.id, existing[0].id));
    } else {
      await db.insert(hrLeaveApplications).values({
        controlNo,
        employeeKey,
        employeeName: s(l.employeeName, 180) || employeeKey,
        empNo: s(l.empNo, 80),
        department: s(l.department, 40) || 'JHS',
        positionTitle: s(l.positionTitle, 140),
        monthlySalary: Number(l.monthlySalary) || 0,
        leaveTypeId: s(l.leaveTypeId, 60) || 'sl_paid',
        leaveTypeLabel: s(l.leaveTypeLabel, 120) || 'Leave',
        withPay: Boolean(l.withPay),
        dateFiled: isValidIsoDate(s(l.dateFiled, 20)) ? s(l.dateFiled, 20) : new Date().toISOString().slice(0, 10),
        startDate: isValidIsoDate(s(l.startDate, 20)) ? s(l.startDate, 20) : new Date().toISOString().slice(0, 10),
        endDate: isValidIsoDate(s(l.endDate, 20)) ? s(l.endDate, 20) : new Date().toISOString().slice(0, 10),
        workingDays: Number(l.workingDays) || 1,
        commutation: l.commutation === 'Requested' ? 'Requested' : 'Not Requested',
        locationDetail: s(l.locationDetail, 200),
        reason: s(l.reason, 800),
        creditBalanceAtFiling: Number(l.creditBalanceAtFiling) || 0,
        status,
        approverName: s(l.approverName, 140),
        approverRemarks: s(l.approverRemarks, 500),
        decidedAt: s(l.decidedAt, 40),
        postedToDtr: Boolean(l.postedToDtr),
        updatedAt: now,
      });
    }
    leavesUpserted += 1;
  }

  let travelsUpserted = 0;
  for (const t of payload.travels) {
    const controlNo = s(t.controlNo, 60);
    const employeeKey = s(t.employeeKey, 160);
    if (!controlNo || !employeeKey) continue;
    const status = (VALID_REQUEST_STATUSES.has(s(t.status, 40)) ? s(t.status, 40) : 'Pending') as HrRequestStatus;
    const now = t.updatedAt && !Number.isNaN(Date.parse(t.updatedAt)) ? new Date(t.updatedAt) : new Date();
    const existing = await db
      .select({ id: hrTravelAuthorities.id })
      .from(hrTravelAuthorities)
      .where(eq(hrTravelAuthorities.controlNo, controlNo))
      .limit(1);
    if (existing.length > 0) {
      await db
        .update(hrTravelAuthorities)
        .set({
          status,
          approverName: s(t.approverName, 140),
          approverRemarks: s(t.approverRemarks, 500),
          decidedAt: s(t.decidedAt, 40),
          postedToDtr: Boolean(t.postedToDtr),
          updatedAt: now,
        })
        .where(eq(hrTravelAuthorities.id, existing[0].id));
    } else {
      const accompanying: HrTravelAccompanyingPerson[] = Array.isArray(t.accompanyingPersonnel)
        ? t.accompanyingPersonnel.slice(0, 50).map((p) => ({
            employeeKey: s(p?.employeeKey, 160),
            name: s(p?.name, 180),
            positionTitle: s(p?.positionTitle, 140),
          }))
        : [];
      await db.insert(hrTravelAuthorities).values({
        controlNo,
        employeeKey,
        employeeName: s(t.employeeName, 180) || employeeKey,
        empNo: s(t.empNo, 80),
        department: s(t.department, 40) || 'JHS',
        positionTitle: s(t.positionTitle, 140),
        accompanyingPersonnel: accompanying,
        dateFiled: isValidIsoDate(s(t.dateFiled, 20)) ? s(t.dateFiled, 20) : new Date().toISOString().slice(0, 10),
        travelScope: s(t.travelScope, 60) || 'Within Division',
        travelType: s(t.travelType, 60) || 'Official Business',
        destination: s(t.destination, 200),
        venue: s(t.venue, 200),
        purpose: s(t.purpose, 800),
        memoReference: s(t.memoReference, 140),
        startDate: isValidIsoDate(s(t.startDate, 20)) ? s(t.startDate, 20) : new Date().toISOString().slice(0, 10),
        endDate: isValidIsoDate(s(t.endDate, 20)) ? s(t.endDate, 20) : new Date().toISOString().slice(0, 10),
        estimatedDays: Number(t.estimatedDays) || 1,
        fundSource: s(t.fundSource, 80) || 'School MOOE',
        estimatedExpense: Number(t.estimatedExpense) || 0,
        itineraryNotes: s(t.itineraryNotes, 600),
        status,
        approverName: s(t.approverName, 140),
        approverRemarks: s(t.approverRemarks, 500),
        decidedAt: s(t.decidedAt, 40),
        postedToDtr: Boolean(t.postedToDtr),
        updatedAt: now,
      });
    }
    travelsUpserted += 1;
  }

  let accountsUpserted = 0;
  for (const a of payload.accounts) {
    const employeeKey = s(a.employeeKey, 160);
    const username = s(a.username, 60).toLowerCase();
    if (!employeeKey || !username) continue;
    const existing = await db
      .select({ id: hrEmployeeAccounts.id })
      .from(hrEmployeeAccounts)
      .where(eq(hrEmployeeAccounts.employeeKey, employeeKey))
      .limit(1);
    if (existing.length > 0) {
      await db
        .update(hrEmployeeAccounts)
        .set({
          employeeName: s(a.employeeName, 180) || employeeKey,
          empNo: s(a.empNo, 80),
          department: s(a.department, 40) || 'JHS',
          positionTitle: s(a.positionTitle, 140),
          googleEmail: s(a.googleEmail, 180).toLowerCase(),
          active: Boolean(a.active),
          lastLoginAt: s(a.lastLoginAt, 40),
          updatedAt: new Date(),
        })
        .where(eq(hrEmployeeAccounts.id, existing[0].id));
    } else {
      const taken = await db
        .select({ id: hrEmployeeAccounts.id })
        .from(hrEmployeeAccounts)
        .where(and(eq(hrEmployeeAccounts.username, username)))
        .limit(1);
      if (taken.length === 0) {
        await db.insert(hrEmployeeAccounts).values({
          employeeKey,
          employeeName: s(a.employeeName, 180) || employeeKey,
          empNo: s(a.empNo, 80),
          department: s(a.department, 40) || 'JHS',
          positionTitle: s(a.positionTitle, 140),
          username,
          passwordHash: '',
          googleEmail: s(a.googleEmail, 180).toLowerCase(),
          active: Boolean(a.active),
          mustChangePassword: Boolean(a.mustChangePassword),
          lastLoginAt: s(a.lastLoginAt, 40),
          updatedAt: new Date(),
        });
      }
    }
    accountsUpserted += 1;
  }

  return {
    personnelUpserted,
    documentsUpserted,
    leavesUpserted,
    travelsUpserted,
    accountsUpserted,
  };
}
