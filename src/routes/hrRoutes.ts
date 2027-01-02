import { randomUUID } from 'node:crypto';
import express, { Request, Response } from 'express';
import {
  bulkUpsertHrPersonnel,
  createHr201Document,
  createHrLeaveApplication,
  createHrLocatorSlip,
  createHrSchoolMemo,
  updateHrSchoolMemo,
  createHrTravelAuthority,
  deleteHr201Document,
  deleteHrDocRequest,
  deleteHrEmployeeAccount,
  deleteHrLeaveApplication,
  deleteHrLocatorSlip,
  deleteHrProfileUpdate,
  deleteHrSchoolMemo,
  deleteHrTravelAuthority,
  findOverlappingFilings,
  getHr201DocumentFile,
  getHrDocRequestAttachment,
  getHrPersonnelByKey,
  getHrSchoolMemoFile,
  getHrSummary,
  listAllHrMemoReads,
  listHr201Documents,
  listHrDocRequests,
  listHrEmployeeAccounts,
  listHrLeaveApplications,
  listHrLocatorSlips,
  listHrPersonnel,
  listHrProfileUpdates,
  listHrSchoolMemos,
  listHrTravelAuthorities,
  supersedeOverlappingFilings,
  updateHr201DocumentMetadata,
  updateHr201DocumentStatus,
  updateHrDocRequestStatus,
  updateHrLeaveStatus,
  updateHrLocatorStatus,
  updateHrProfileUpdateStatus,
  updateHrTravelStatus,
  upsertHrEmployeeAccount,
  upsertHrPersonnel,
} from '../db/hrService.ts';
import { emitSchoolHeadFilingEvent } from './schoolHeadRoutes.ts';
import { attachPortalSseClient, emitPortalSyncEvent } from '../utils/portalSyncBus.ts';
import { validateLeaveFilingRules } from '../utils/cscLeaveRules.ts';
import {
  createStagedBlobWriteStream,
  deleteBlobRef,
  deleteStagedBlobFile,
  loadAllSqliteState,
  promoteStagedBlob,
} from '../../serverSqlite.ts';
import { sendStoredFileResponse } from '../utils/blobHttp.ts';
import { matchSchoolEmployeeFromRoster } from '../utils/employeeDtrServer.ts';
import type { CivilStatus, Gender, SchoolEmployee } from '../types/dtr.ts';
import { hashEmployeePassword } from '../utils/employeeAuthServer.ts';
import {
  normalizeEmail,
  validateEmployeePassword,
  validateEmployeeUsername,
} from '../utils/employeeAuthRules.ts';
import {
  detectSupportedFileMimeFromHeader,
  HR_201_CHECKLIST,
  HR_LOCATOR_TYPES,
  HR_TRAVEL_FUND_SOURCES,
  HR_TRAVEL_SCOPES,
  HR_TRAVEL_TYPES,
  isValidIsoDate,
  MAX_MEMO_FILE_BYTES,
  MAX_MEMO_FILE_MB,
  sanitizeUploadFileName,
  validate201FileDataUrl,
  validateMemoFileDataUrl,
} from '../utils/hrRules.ts';
import type {
  HrDocRequestStatus,
  HrLocatorType,
  HrProfileUpdateStatus,
  HrRequestStatus,
  HrSchoolMemoKind,
  HrTravelAccompanyingPerson,
  HrTravelFundSource,
  HrTravelScope,
  HrTravelType,
} from '../types/hr.ts';

const VALID_201_CATEGORIES = new Set<string>(HR_201_CHECKLIST.map((c) => c.id));
const VALID_DOC_STATUSES = new Set<string>(['Pending', 'Verified', 'Needs Renewal']);
const VALID_DOC_REQ_STATUSES = new Set<string>([
  'Pending',
  'Processing',
  'Ready',
  'Released',
  'Disapproved',
  'Cancelled',
]);
const VALID_PROFILE_UPDATE_STATUSES = new Set<string>(['Pending', 'Approved', 'Disapproved']);
const VALID_REQUEST_STATUSES = new Set<string>([
  'Pending',
  'Endorsed',
  'Approved',
  'Disapproved',
  'Cancelled',
  'Completed',
]);

function str(val: unknown, maxLen = 400): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function parsePositiveInt(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

interface StagedMemoUpload {
  tempPath: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  createdAt: number;
}

const STAGED_UPLOAD_TTL_MS = 15 * 60 * 1000;
const MAX_STAGED_UPLOADS = 30;
const stagedMemoUploads = new Map<string, StagedMemoUpload>();

function pruneStagedMemoUploads(): void {
  const now = Date.now();
  for (const [token, entry] of stagedMemoUploads.entries()) {
    if (now - entry.createdAt > STAGED_UPLOAD_TTL_MS) {
      stagedMemoUploads.delete(token);
      deleteStagedBlobFile(entry.tempPath);
    }
  }
  while (stagedMemoUploads.size >= MAX_STAGED_UPLOADS) {
    const oldestKey = stagedMemoUploads.keys().next().value;
    if (!oldestKey) break;
    const oldest = stagedMemoUploads.get(oldestKey);
    stagedMemoUploads.delete(oldestKey);
    if (oldest) deleteStagedBlobFile(oldest.tempPath);
  }
}

export function createHrRouter(
  requireAdminAuth: express.RequestHandler,
  largeJsonParser: express.RequestHandler,
  revokeEmployeeSessions?: (employeeKey: string) => void
): express.Router {
  const router = express.Router();
  router.use(requireAdminAuth);

  router.get('/events', (req: Request, res: Response) => {
    attachPortalSseClient(res, req, { role: 'admin' });
  });

  router.get('/summary', async (_req: Request, res: Response) => {
    try {
      const summary = await getHrSummary();
      res.json(summary);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load HR summary.',
      });
    }
  });

  router.post('/check-overlap', async (req: Request, res: Response) => {
    try {
      const b = (req.body || {}) as Record<string, unknown>;
      const employeeKey = str(b.employeeKey, 160);
      const startDate = str(b.startDate, 20);
      const endDate = str(b.endDate || b.startDate, 20);
      if (!employeeKey || !isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
        res.status(400).json({ error: 'Select employee and valid start/end dates.' });
        return;
      }
      const excludeKind =
        b.excludeKind === 'leave' || b.excludeKind === 'travel' || b.excludeKind === 'locator'
          ? b.excludeKind
          : undefined;
      const excludeId =
        typeof b.excludeId === 'number' && Number.isSafeInteger(b.excludeId)
          ? b.excludeId
          : undefined;
      const conflicts = await findOverlappingFilings({
        employeeKey,
        startDate,
        endDate,
        excludeKind,
        excludeId,
      });
      res.json({ conflicts });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to check schedule overlaps.',
      });
    }
  });

  // ---- Personnel Extended Records ----
  router.get('/personnel', async (_req: Request, res: Response) => {
    try {
      const items = await listHrPersonnel();
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load personnel records.',
      });
    }
  });

  const sanitizePersonnelPayload = (
    employeeKey: string,
    b: Record<string, unknown>
  ) => ({
    employeeKey,
    empNo: str(b.empNo, 80),
    fullName: str(b.fullName, 180),
    department: str(b.department, 40) || 'JHS',
    positionTitle: str(b.positionTitle, 140),
    plantillaItemNo: str(b.plantillaItemNo, 100),
    employmentStatus: str(b.employmentStatus, 60) || 'Permanent',
    salaryGrade: str(b.salaryGrade, 40),
    stepIncrement: str(b.stepIncrement, 30) || 'Step 1',
    dateOfOriginalAppointment: isValidIsoDate(str(b.dateOfOriginalAppointment, 20))
      ? str(b.dateOfOriginalAppointment, 20)
      : '',
    dateOfLastPromotion: isValidIsoDate(str(b.dateOfLastPromotion, 20))
      ? str(b.dateOfLastPromotion, 20)
      : '',
    tin: str(b.tin, 60),
    gsisNo: str(b.gsisNo, 60),
    philhealthNo: str(b.philhealthNo, 60),
    pagibigNo: str(b.pagibigNo, 60),
    prcLicenseNo: str(b.prcLicenseNo, 60),
    prcExpiryDate: isValidIsoDate(str(b.prcExpiryDate, 20))
      ? str(b.prcExpiryDate, 20)
      : '',
    highestEducation: str(b.highestEducation, 160),
    eligibility: str(b.eligibility, 160),
    bloodType: str(b.bloodType, 20),
    mobileNumber: str(b.mobileNumber, 40),
    email: str(b.email, 160),
    residentialAddress: str(b.residentialAddress, 300),
    emergencyContactName: str(b.emergencyContactName, 140),
    emergencyContactRelation: str(b.emergencyContactRelation, 80),
    emergencyContactPhone: str(b.emergencyContactPhone, 40),
    notes: str(b.notes, 1000),
    gender: (['male', 'female', 'unspecified'].includes(str(b.gender, 20))
      ? str(b.gender, 20)
      : 'unspecified') as Gender,
    civilStatus: (['single', 'married', 'widowed', 'separated', 'unspecified'].includes(
      str(b.civilStatus, 20)
    )
      ? str(b.civilStatus, 20)
      : 'unspecified') as CivilStatus,
    isSoloParent: Boolean(b.isSoloParent),
  });

  router.post('/personnel/bulk', async (req: Request, res: Response) => {
    try {
      const rawItems = (req.body as { items?: unknown } | undefined)?.items;
      if (!Array.isArray(rawItems) || rawItems.length === 0) {
        res.status(400).json({ error: 'Provide at least one personnel record to sync.' });
        return;
      }
      if (rawItems.length > 500) {
        res.status(400).json({ error: 'Bulk sync accepts up to 500 personnel records per batch.' });
        return;
      }

      const sanitized = [];
      for (const entry of rawItems) {
        const b = (entry || {}) as Record<string, unknown>;
        const employeeKey = str(b.employeeKey, 160);
        const fullName = str(b.fullName, 180);
        if (!employeeKey || !fullName) continue;
        sanitized.push(sanitizePersonnelPayload(employeeKey, b));
      }

      if (sanitized.length === 0) {
        res.status(400).json({ error: 'No valid personnel rows found to sync.' });
        return;
      }

      const items = await bulkUpsertHrPersonnel(sanitized);
      emitPortalSyncEvent({ domain: 'personnel', action: 'bulk', sourcePortal: 'admin' });
      res.json({ items, count: items.length });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to sync personnel records.',
      });
    }
  });

  router.put('/personnel/:employeeKey', async (req: Request, res: Response) => {
    try {
      const employeeKey = str(req.params.employeeKey, 160);
      if (!employeeKey) {
        res.status(400).json({ error: 'Employee key is required.' });
        return;
      }
      const b = (req.body || {}) as Record<string, unknown>;
      const fullName = str(b.fullName, 180);
      if (!fullName) {
        res.status(400).json({ error: 'Full name is required.' });
        return;
      }

      const saved = await upsertHrPersonnel(sanitizePersonnelPayload(employeeKey, b));
      emitPortalSyncEvent({
        domain: 'personnel',
        action: 'updated',
        employeeKey,
        sourcePortal: 'admin',
      });

      res.json({ item: saved });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save personnel record.',
      });
    }
  });

  // ---- 201 File Vault ----
  router.get('/documents', async (req: Request, res: Response) => {
    try {
      const empKey = typeof req.query.employeeKey === 'string'
        ? str(req.query.employeeKey, 160)
        : undefined;
      const items = await listHr201Documents(empKey || undefined);
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load 201 file records.',
      });
    }
  });

  router.post('/documents', largeJsonParser, async (req: Request, res: Response) => {
    const b = (req.body || {}) as Record<string, unknown>;
    try {
      const employeeKey = str(b.employeeKey, 160);
      const employeeName = str(b.employeeName, 180);
      const category = str(b.category, 60);
      const documentTitle = str(b.documentTitle, 180);

      if (!employeeKey || !employeeName) {
        res.status(400).json({ error: 'Employee is required.' });
        return;
      }
      if (!VALID_201_CATEGORIES.has(category)) {
        res.status(400).json({ error: 'Invalid 201 document category.' });
        return;
      }
      if (!documentTitle) {
        res.status(400).json({ error: 'Document title is required.' });
        return;
      }

      const rawDataUrl = typeof b.fileDataUrl === 'string' ? b.fileDataUrl.trim() : '';
      const fileCheck = validate201FileDataUrl(rawDataUrl);
      if (!fileCheck.ok) {
        res.status(400).json({ error: fileCheck.error || 'Invalid attachment file.' });
        return;
      }

      const created = await createHr201Document({
        employeeKey,
        employeeName,
        category,
        documentTitle,
        documentNumber: str(b.documentNumber, 100),
        dateIssued: isValidIsoDate(str(b.dateIssued, 20)) ? str(b.dateIssued, 20) : '',
        expiryDate: isValidIsoDate(str(b.expiryDate, 20)) ? str(b.expiryDate, 20) : '',
        fileName: rawDataUrl ? sanitizeUploadFileName(str(b.fileName, 140)) : '',
        mimeType: fileCheck.mimeType,
        fileSizeBytes: fileCheck.approxBytes,
        fileDataUrl: rawDataUrl,
        remarks: str(b.remarks, 500),
        uploadedBy: str(b.uploadedBy, 100) || 'HR Administrator',
      });

      emitPortalSyncEvent({
        domain: 'documents',
        action: 'created',
        employeeKey,
        id: created.id,
        sourcePortal: 'admin',
      });
      res.status(201).json({ item: created });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save 201 document.',
      });
    } finally {
      b.fileDataUrl = undefined;
    }
  });

  router.get('/documents/:id/download', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid document ID.' });
        return;
      }
      const doc = await getHr201DocumentFile(id);
      if (!doc || !doc.fileDataUrl) {
        res.status(404).json({ error: 'Attachment file not found.' });
        return;
      }
      const isInline = String(req.query.inline || '') === '1';
      sendStoredFileResponse(res, {
        storedRef: doc.fileDataUrl,
        fileName: doc.fileName || 'document',
        mimeType: doc.mimeType,
        inline: isInline,
        notFoundMessage: 'Attachment file not found.',
        validateDataUrl: validate201FileDataUrl,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to download file.',
      });
    }
  });

  router.patch('/documents/:id/verify', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid document ID.' });
        return;
      }
      const b = (req.body || {}) as Record<string, unknown>;
      const status = str(b.verificationStatus, 40);
      if (!VALID_DOC_STATUSES.has(status)) {
        res.status(400).json({ error: 'Invalid verification status.' });
        return;
      }
      const updated = await updateHr201DocumentStatus(
        id,
        status as 'Pending' | 'Verified' | 'Needs Renewal',
        b.remarks !== undefined ? str(b.remarks, 500) : undefined
      );
      if (!updated) {
        res.status(404).json({ error: '201 document not found.' });
        return;
      }
      emitPortalSyncEvent({
        domain: 'documents',
        action: 'updated',
        employeeKey: updated.employeeKey,
        id: updated.id,
        sourcePortal: 'admin',
      });
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update document status.',
      });
    }
  });

  router.patch('/documents/:id', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid document ID.' });
        return;
      }
      const b = (req.body || {}) as Record<string, unknown>;
      const patch: {
        employeeKey?: string;
        employeeName?: string;
        documentTitle?: string;
        documentNumber?: string;
        dateIssued?: string;
        expiryDate?: string;
        remarks?: string;
      } = {};
      if (b.employeeKey !== undefined) {
        const key = str(b.employeeKey, 160);
        if (!key) {
          res.status(400).json({ error: 'Employee is required.' });
          return;
        }
        patch.employeeKey = key;
      }
      if (b.employeeName !== undefined) {
        const name = str(b.employeeName, 180);
        if (!name) {
          res.status(400).json({ error: 'Employee name is required.' });
          return;
        }
        patch.employeeName = name;
      }
      if (b.documentTitle !== undefined) {
        const title = str(b.documentTitle, 180);
        if (!title) {
          res.status(400).json({ error: 'Document title is required.' });
          return;
        }
        patch.documentTitle = title;
      }
      if (b.documentNumber !== undefined) patch.documentNumber = str(b.documentNumber, 100);
      if (b.dateIssued !== undefined) {
        const d = str(b.dateIssued, 20);
        patch.dateIssued = isValidIsoDate(d) ? d : '';
      }
      if (b.expiryDate !== undefined) {
        const d = str(b.expiryDate, 20);
        patch.expiryDate = isValidIsoDate(d) ? d : '';
      }
      if (b.remarks !== undefined) patch.remarks = str(b.remarks, 500);

      const updated = await updateHr201DocumentMetadata(id, patch);
      if (!updated) {
        res.status(404).json({ error: '201 document not found.' });
        return;
      }
      emitPortalSyncEvent({
        domain: 'documents',
        action: 'updated',
        employeeKey: updated.employeeKey,
        id: updated.id,
        sourcePortal: 'admin',
      });
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update document details.',
      });
    }
  });

  router.delete('/documents/:id', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid document ID.' });
        return;
      }
      const ok = await deleteHr201Document(id);
      if (!ok) {
        res.status(404).json({ error: '201 document not found.' });
        return;
      }
      emitPortalSyncEvent({
        domain: 'documents',
        action: 'deleted',
        id,
        sourcePortal: 'admin',
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete document.',
      });
    }
  });

  // ---- Leave Applications ----
  router.get('/leaves', async (_req: Request, res: Response) => {
    try {
      const items = await listHrLeaveApplications();
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load leave applications.',
      });
    }
  });

  router.post('/leaves', async (req: Request, res: Response) => {
    try {
      const b = (req.body || {}) as Record<string, unknown>;
      const employeeKey = str(b.employeeKey, 160);
      const employeeName = str(b.employeeName, 180);
      const leaveTypeId = str(b.leaveTypeId, 60);
      const leaveTypeLabel = str(b.leaveTypeLabel, 140);
      const startDate = str(b.startDate, 20);
      const endDate = str(b.endDate, 20);
      const dateFiled = isValidIsoDate(str(b.dateFiled, 20))
        ? str(b.dateFiled, 20)
        : new Date().toISOString().slice(0, 10);
      const workingDays = Number(b.workingDays);
      const monthlySalary = Number(b.monthlySalary || 0);
      const creditBalanceAtFiling = Number(b.creditBalanceAtFiling || 0);

      if (!employeeKey || !employeeName) {
        res.status(400).json({ error: 'Select an employee for the leave application.' });
        return;
      }
      if (!leaveTypeId || !leaveTypeLabel) {
        res.status(400).json({ error: 'Select a CSC leave type.' });
        return;
      }
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
        res.status(400).json({ error: 'Enter valid inclusive start and end dates.' });
        return;
      }
      if (!Number.isFinite(workingDays) || workingDays <= 0 || workingDays > 365) {
        res.status(400).json({ error: 'Working days must be between 0.5 and 365.' });
        return;
      }

      const empNo = str(b.empNo, 80);
      const department = str(b.department, 40) || 'JHS';
      const positionTitle = str(b.positionTitle, 140);

      const [state, allLeaves, hrProfile] = await Promise.all([
        loadAllSqliteState(),
        listHrLeaveApplications(),
        getHrPersonnelByKey(employeeKey),
      ]);
      const roster = Array.isArray(state.employees) ? (state.employees as SchoolEmployee[]) : [];
      const matchedEmp = matchSchoolEmployeeFromRoster(roster, {
        employeeKey,
        empNo,
        fullName: employeeName,
      });
      const existingForEmp = allLeaves.filter((l) => l.employeeKey === employeeKey);
      const effectiveGender: Gender =
        hrProfile?.gender && hrProfile.gender !== 'unspecified'
          ? hrProfile.gender
          : matchedEmp?.gender || 'unspecified';
      const effectiveCivilStatus: CivilStatus =
        hrProfile?.civilStatus && hrProfile.civilStatus !== 'unspecified'
          ? hrProfile.civilStatus
          : matchedEmp?.civilStatus || 'unspecified';
      const effectiveSoloParent = Boolean(hrProfile?.isSoloParent || matchedEmp?.isSoloParent);
      const effectiveDept = ((matchedEmp?.department ||
        hrProfile?.department ||
        (['JHS', 'SHS', 'NTP'].includes(department) ? department : 'JHS')) as 'JHS' | 'SHS' | 'NTP');

      const ruleCheck = validateLeaveFilingRules({
        leaveTypeId,
        startDate,
        endDate,
        workingDays,
        todayIso: new Date().toISOString().slice(0, 10),
        allowBackdated: true,
        employee: matchedEmp
          ? {
              ...matchedEmp,
              gender: effectiveGender,
              civilStatus: effectiveCivilStatus,
              isSoloParent: effectiveSoloParent,
            }
          : {
              department: effectiveDept,
              positionTitle: positionTitle || hrProfile?.positionTitle || '',
              gender: effectiveGender,
              civilStatus: effectiveCivilStatus,
              isSoloParent: effectiveSoloParent,
            },
        existingLeaves: existingForEmp,
      });
      if (!ruleCheck.ok) {
        res.status(400).json({ error: ruleCheck.error });
        return;
      }

      const conflicts = await findOverlappingFilings({
        employeeKey,
        startDate,
        endDate,
      });
      if (conflicts.length > 0 && b.confirmSupersede !== true) {
        res.status(409).json({
          code: 'SUPERSEDE_CONFIRM_REQUIRED',
          error:
            'This employee already has an active leave, travel, or locator filing covering these dates.',
          conflicts,
        });
        return;
      }

      const created = await createHrLeaveApplication({
        employeeKey,
        employeeName,
        empNo,
        department,
        positionTitle,
        monthlySalary: Number.isFinite(monthlySalary) && monthlySalary >= 0 ? monthlySalary : 0,
        leaveTypeId,
        leaveTypeLabel,
        withPay: Boolean(b.withPay),
        dateFiled,
        startDate,
        endDate,
        workingDays,
        commutation: b.commutation === 'Requested' ? 'Requested' : 'Not Requested',
        locationDetail: str(b.locationDetail, 240),
        leaveDetailOption: str(b.leaveDetailOption, 60),
        sickIllness: str(b.sickIllness, 240),
        reason: str(b.reason, 800),
        creditBalanceAtFiling: Number.isFinite(creditBalanceAtFiling) && creditBalanceAtFiling >= 0
          ? creditBalanceAtFiling
          : 0,
      });

      let superseded: Awaited<ReturnType<typeof supersedeOverlappingFilings>> = [];
      if (conflicts.length > 0 && b.confirmSupersede === true) {
        superseded = await supersedeOverlappingFilings({
          employeeKey,
          startDate,
          endDate,
          supersededByControlNo: created.controlNo,
          supersededByLabel: created.leaveTypeLabel,
          excludeKind: 'leave',
          excludeId: created.id,
        });
      }

      emitSchoolHeadFilingEvent({
        type: 'filing_created',
        kind: 'leave',
        id: created.id,
        controlNo: created.controlNo,
        employeeName: created.employeeName,
        status: created.status,
      });
      emitPortalSyncEvent({
        domain: 'leaves',
        action: 'created',
        employeeKey,
        id: created.id,
        sourcePortal: 'admin',
      });

      res.status(201).json({ item: created, warning: ruleCheck.warning, superseded });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to file leave application.',
      });
    }
  });

  router.patch('/leaves/:id/status', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid leave application ID.' });
        return;
      }
      const b = (req.body || {}) as Record<string, unknown>;
      let nextStatus: HrRequestStatus | undefined;
      if (b.status !== undefined) {
        const s = str(b.status, 40);
        if (!VALID_REQUEST_STATUSES.has(s)) {
          res.status(400).json({ error: 'Invalid status value.' });
          return;
        }
        nextStatus = s as HrRequestStatus;
      }
      const updated = await updateHrLeaveStatus(id, {
        status: nextStatus,
        approverName: b.approverName !== undefined ? str(b.approverName, 140) : undefined,
        approverRemarks: b.approverRemarks !== undefined ? str(b.approverRemarks, 600) : undefined,
        postedToDtr: typeof b.postedToDtr === 'boolean' ? b.postedToDtr : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Leave application not found.' });
        return;
      }
      emitSchoolHeadFilingEvent({
        type: 'filing_updated',
        kind: 'leave',
        id: updated.id,
        controlNo: updated.controlNo,
        employeeName: updated.employeeName,
        status: updated.status,
      });
      emitPortalSyncEvent({
        domain: 'leaves',
        action: 'updated',
        employeeKey: updated.employeeKey,
        id: updated.id,
        sourcePortal: 'admin',
      });
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update leave application.',
      });
    }
  });

  router.delete('/leaves/:id', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid leave application ID.' });
        return;
      }
      const ok = await deleteHrLeaveApplication(id);
      if (!ok) {
        res.status(404).json({ error: 'Leave application not found.' });
        return;
      }
      emitPortalSyncEvent({
        domain: 'leaves',
        action: 'deleted',
        id,
        sourcePortal: 'admin',
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete leave application.',
      });
    }
  });

  // ---- Authority to Travel ----
  router.get('/travels', async (_req: Request, res: Response) => {
    try {
      const items = await listHrTravelAuthorities();
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load travel authorities.',
      });
    }
  });

  router.post('/travels', async (req: Request, res: Response) => {
    try {
      const b = (req.body || {}) as Record<string, unknown>;
      const employeeKey = str(b.employeeKey, 160);
      const employeeName = str(b.employeeName, 180);
      const destination = str(b.destination, 200);
      const purpose = str(b.purpose, 800);
      const startDate = str(b.startDate, 20);
      const endDate = str(b.endDate, 20);
      const dateFiled = isValidIsoDate(str(b.dateFiled, 20))
        ? str(b.dateFiled, 20)
        : new Date().toISOString().slice(0, 10);
      const estimatedDays = Number(b.estimatedDays);
      const estimatedExpense = Number(b.estimatedExpense || 0);

      if (!employeeKey || !employeeName) {
        res.status(400).json({ error: 'Select the requesting employee.' });
        return;
      }
      if (!destination || !purpose) {
        res.status(400).json({ error: 'Destination and purpose of travel are required.' });
        return;
      }
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
        res.status(400).json({ error: 'Enter valid inclusive departure and return dates.' });
        return;
      }
      if (!Number.isFinite(estimatedDays) || estimatedDays <= 0 || estimatedDays > 365) {
        res.status(400).json({ error: 'Travel duration must be between 1 and 365 days.' });
        return;
      }

      const rawScope = str(b.travelScope, 60);
      const travelScope = (HR_TRAVEL_SCOPES as readonly string[]).includes(rawScope)
        ? (rawScope as HrTravelScope)
        : 'Within Division';

      const rawType = str(b.travelType, 60);
      const travelType = (HR_TRAVEL_TYPES as readonly string[]).includes(rawType)
        ? (rawType as HrTravelType)
        : 'Official Business';

      const rawFund = str(b.fundSource, 60);
      const fundSource = (HR_TRAVEL_FUND_SOURCES as readonly string[]).includes(rawFund)
        ? (rawFund as HrTravelFundSource)
        : 'School MOOE';

      const accompanyingPersonnel: HrTravelAccompanyingPerson[] = Array.isArray(b.accompanyingPersonnel)
        ? b.accompanyingPersonnel
            .slice(0, 50)
            .map((p) => {
              const obj = (p || {}) as Record<string, unknown>;
              return {
                employeeKey: str(obj.employeeKey, 160),
                name: str(obj.name, 180),
                positionTitle: str(obj.positionTitle, 140),
              };
            })
            .filter((p) => p.name.length > 0)
        : [];

      const conflicts = await findOverlappingFilings({
        employeeKey,
        startDate,
        endDate,
      });
      if (conflicts.length > 0 && b.confirmSupersede !== true) {
        res.status(409).json({
          code: 'SUPERSEDE_CONFIRM_REQUIRED',
          error:
            'This employee already has an active leave, travel, or locator filing covering these dates.',
          conflicts,
        });
        return;
      }

      const created = await createHrTravelAuthority({
        employeeKey,
        employeeName,
        empNo: str(b.empNo, 80),
        department: str(b.department, 40) || 'JHS',
        positionTitle: str(b.positionTitle, 140),
        permanentStation: str(b.permanentStation, 180),
        accompanyingPersonnel,
        dateFiled,
        travelScope,
        travelType,
        destination,
        venue: str(b.venue, 200),
        hostOfActivity: str(b.hostOfActivity, 180),
        purpose,
        memoReference: str(b.memoReference, 180),
        startDate,
        endDate,
        estimatedDays,
        fundSource,
        estimatedExpense: Number.isFinite(estimatedExpense) && estimatedExpense >= 0
          ? estimatedExpense
          : 0,
        itineraryNotes: str(b.itineraryNotes, 1000),
        recommendingAuthority: str(b.recommendingAuthority, 140),
      });

      let superseded: Awaited<ReturnType<typeof supersedeOverlappingFilings>> = [];
      if (conflicts.length > 0 && b.confirmSupersede === true) {
        superseded = await supersedeOverlappingFilings({
          employeeKey,
          startDate,
          endDate,
          supersededByControlNo: created.controlNo,
          supersededByLabel: `Travel to ${created.destination}`,
          excludeKind: 'travel',
          excludeId: created.id,
        });
      }

      emitSchoolHeadFilingEvent({
        type: 'filing_created',
        kind: 'travel',
        id: created.id,
        controlNo: created.controlNo,
        employeeName: created.employeeName,
        status: created.status,
      });
      emitPortalSyncEvent({
        domain: 'travels',
        action: 'created',
        employeeKey,
        id: created.id,
        sourcePortal: 'admin',
      });

      res.status(201).json({ item: created, superseded });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to file authority to travel.',
      });
    }
  });

  router.patch('/travels/:id/status', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid travel authority ID.' });
        return;
      }
      const b = (req.body || {}) as Record<string, unknown>;
      let nextStatus: HrRequestStatus | undefined;
      if (b.status !== undefined) {
        const s = str(b.status, 40);
        if (!VALID_REQUEST_STATUSES.has(s)) {
          res.status(400).json({ error: 'Invalid status value.' });
          return;
        }
        nextStatus = s as HrRequestStatus;
      }
      const updated = await updateHrTravelStatus(id, {
        status: nextStatus,
        approverName: b.approverName !== undefined ? str(b.approverName, 140) : undefined,
        approverRemarks: b.approverRemarks !== undefined ? str(b.approverRemarks, 600) : undefined,
        postedToDtr: typeof b.postedToDtr === 'boolean' ? b.postedToDtr : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Authority to travel not found.' });
        return;
      }
      emitSchoolHeadFilingEvent({
        type: 'filing_updated',
        kind: 'travel',
        id: updated.id,
        controlNo: updated.controlNo,
        employeeName: updated.employeeName,
        status: updated.status,
      });
      emitPortalSyncEvent({
        domain: 'travels',
        action: 'updated',
        employeeKey: updated.employeeKey,
        id: updated.id,
        sourcePortal: 'admin',
      });
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update travel authority.',
      });
    }
  });

  router.delete('/travels/:id', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid travel authority ID.' });
        return;
      }
      const ok = await deleteHrTravelAuthority(id);
      if (!ok) {
        res.status(404).json({ error: 'Authority to travel not found.' });
        return;
      }
      emitPortalSyncEvent({
        domain: 'travels',
        action: 'deleted',
        id,
        sourcePortal: 'admin',
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete travel authority.',
      });
    }
  });

  // ---- Locator Slips ----
  router.get('/locators', async (_req: Request, res: Response) => {
    try {
      const items = await listHrLocatorSlips();
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load locator slips.',
      });
    }
  });

  router.post('/locators', async (req: Request, res: Response) => {
    try {
      const b = (req.body || {}) as Record<string, unknown>;
      const employeeKey = str(b.employeeKey, 160);
      const employeeName = str(b.employeeName, 180);
      const destination = str(b.destination, 240);
      const purpose = str(b.purpose, 600);
      const locatorDate = str(b.locatorDate, 20);
      if (!employeeKey || !employeeName) {
        res.status(400).json({ error: 'Select an employee first.' });
        return;
      }
      if (!destination || !purpose || !isValidIsoDate(locatorDate)) {
        res.status(400).json({ error: 'Valid date, destination, and purpose are required.' });
        return;
      }
      const rawType = str(b.locatorType, 40);
      const locatorType = (HR_LOCATOR_TYPES as readonly string[]).includes(rawType)
        ? (rawType as HrLocatorType)
        : 'On Official Business';

      const conflicts = await findOverlappingFilings({
        employeeKey,
        startDate: locatorDate,
        endDate: locatorDate,
      });
      if (conflicts.length > 0 && b.confirmSupersede !== true) {
        res.status(409).json({
          code: 'SUPERSEDE_CONFIRM_REQUIRED',
          error:
            'This employee already has an active leave, travel, or locator filing covering this date.',
          conflicts,
        });
        return;
      }

      const created = await createHrLocatorSlip({
        employeeKey,
        employeeName,
        empNo: str(b.empNo, 80),
        department: str(b.department, 40) || 'JHS',
        positionTitle: str(b.positionTitle, 140),
        permanentStation: str(b.permanentStation, 180),
        dateFiled: isValidIsoDate(str(b.dateFiled, 20))
          ? str(b.dateFiled, 20)
          : new Date().toISOString().slice(0, 10),
        locatorDate,
        timeRange: str(b.timeRange, 100),
        locatorType,
        destination,
        purpose,
      });

      let superseded: Awaited<ReturnType<typeof supersedeOverlappingFilings>> = [];
      if (conflicts.length > 0 && b.confirmSupersede === true) {
        superseded = await supersedeOverlappingFilings({
          employeeKey,
          startDate: locatorDate,
          endDate: locatorDate,
          supersededByControlNo: created.controlNo,
          supersededByLabel: `Locator: ${created.destination}`,
          excludeKind: 'locator',
          excludeId: created.id,
        });
      }

      emitSchoolHeadFilingEvent({
        type: 'filing_created',
        kind: 'locator',
        id: created.id,
        controlNo: created.controlNo,
        employeeName: created.employeeName,
        status: created.status,
      });
      emitPortalSyncEvent({
        domain: 'locators',
        action: 'created',
        employeeKey,
        id: created.id,
        sourcePortal: 'admin',
      });

      res.status(201).json({ item: created, superseded });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to create locator slip.',
      });
    }
  });

  router.patch('/locators/:id/status', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid locator slip ID.' });
        return;
      }
      const b = (req.body || {}) as Record<string, unknown>;
      let nextStatus: HrRequestStatus | undefined;
      if (b.status !== undefined) {
        const s = str(b.status, 40);
        if (!VALID_REQUEST_STATUSES.has(s)) {
          res.status(400).json({ error: 'Invalid status value.' });
          return;
        }
        nextStatus = s as HrRequestStatus;
      }
      const updated = await updateHrLocatorStatus(id, {
        status: nextStatus,
        approverName: b.approverName !== undefined ? str(b.approverName, 140) : undefined,
        approverRemarks: b.approverRemarks !== undefined ? str(b.approverRemarks, 600) : undefined,
        postedToDtr: typeof b.postedToDtr === 'boolean' ? b.postedToDtr : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Locator slip not found.' });
        return;
      }
      emitSchoolHeadFilingEvent({
        type: 'filing_updated',
        kind: 'locator',
        id: updated.id,
        controlNo: updated.controlNo,
        employeeName: updated.employeeName,
        status: updated.status,
      });
      emitPortalSyncEvent({
        domain: 'locators',
        action: 'updated',
        employeeKey: updated.employeeKey,
        id: updated.id,
        sourcePortal: 'admin',
      });
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update locator slip.',
      });
    }
  });

  router.delete('/locators/:id', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid locator slip ID.' });
        return;
      }
      const ok = await deleteHrLocatorSlip(id);
      if (!ok) {
        res.status(404).json({ error: 'Locator slip not found.' });
        return;
      }
      emitPortalSyncEvent({
        domain: 'locators',
        action: 'deleted',
        id,
        sourcePortal: 'admin',
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete locator slip.',
      });
    }
  });

  // ---- Employee Portal Accounts ----
  router.get('/accounts', async (_req: Request, res: Response) => {
    try {
      const items = await listHrEmployeeAccounts();
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load employee portal accounts.',
      });
    }
  });

  router.put('/accounts/:employeeKey', async (req: Request, res: Response) => {
    try {
      const employeeKey = str(req.params.employeeKey, 160);
      if (!employeeKey) {
        res.status(400).json({ error: 'Employee key is required.' });
        return;
      }
      const b = (req.body || {}) as Record<string, unknown>;
      const employeeName = str(b.employeeName, 180);
      if (!employeeName) {
        res.status(400).json({ error: 'Employee name is required.' });
        return;
      }
      const userCheck = validateEmployeeUsername(str(b.username, 60));
      if (!userCheck.ok) {
        res.status(400).json({ error: userCheck.error });
        return;
      }
      const rawGoogle = str(b.googleEmail, 180);
      const googleEmail = rawGoogle ? normalizeEmail(rawGoogle) : '';
      if (rawGoogle && !googleEmail) {
        res.status(400).json({ error: 'Enter a valid Google email address.' });
        return;
      }

      const rawPassword = typeof b.newPassword === 'string' ? b.newPassword : '';
      let passwordHash: string | undefined;
      let mustChangePassword: boolean | undefined;
      if (rawPassword.trim().length > 0) {
        const pwdCheck = validateEmployeePassword(rawPassword);
        if (!pwdCheck.ok) {
          res.status(400).json({ error: pwdCheck.error });
          return;
        }
        passwordHash = hashEmployeePassword(rawPassword);
        mustChangePassword = b.mustChangePassword !== false;
      }

      const active = b.active !== false;
      const saved = await upsertHrEmployeeAccount({
        employeeKey,
        employeeName,
        empNo: str(b.empNo, 80),
        department: str(b.department, 40) || 'JHS',
        positionTitle: str(b.positionTitle, 140),
        username: userCheck.value,
        passwordHash,
        googleEmail,
        active,
        mustChangePassword,
      });

      if (!active || passwordHash !== undefined) {
        revokeEmployeeSessions?.(employeeKey);
      }
      emitPortalSyncEvent({
        domain: 'accounts',
        action: 'updated',
        employeeKey,
        sourcePortal: 'admin',
      });
      res.json({ item: saved });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save employee portal account.';
      const status = /already assigned/i.test(msg) ? 409 : 500;
      res.status(status).json({ error: msg });
    }
  });

  router.delete('/accounts/:employeeKey', async (req: Request, res: Response) => {
    try {
      const employeeKey = str(req.params.employeeKey, 160);
      if (!employeeKey) {
        res.status(400).json({ error: 'Employee key is required.' });
        return;
      }
      const ok = await deleteHrEmployeeAccount(employeeKey);
      revokeEmployeeSessions?.(employeeKey);
      if (!ok) {
        res.status(404).json({ error: 'Employee portal account not found.' });
        return;
      }
      emitPortalSyncEvent({
        domain: 'accounts',
        action: 'deleted',
        employeeKey,
        sourcePortal: 'admin',
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete employee portal account.',
      });
    }
  });

  // ---- HR Document & Certificate Requests (Admin) ----
  router.get('/doc-requests', async (_req: Request, res: Response) => {
    try {
      const items = await listHrDocRequests();
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load HR document requests.',
      });
    }
  });

  router.get('/doc-requests/:id/attachment', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid request ID.' });
        return;
      }
      const att = await getHrDocRequestAttachment(id);
      if (!att || !att.fileDataUrl) {
        res.status(404).json({ error: 'Attachment not found.' });
        return;
      }
      sendStoredFileResponse(res, {
        storedRef: att.fileDataUrl,
        fileName: att.fileName || 'attachment',
        mimeType: att.mimeType,
        inline: false,
        notFoundMessage: 'Attachment not found.',
        validateDataUrl: validateMemoFileDataUrl,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to download attachment.',
      });
    }
  });

  router.patch('/doc-requests/:id/status', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid request ID.' });
        return;
      }
      const b = (req.body || {}) as Record<string, unknown>;
      let nextStatus: HrDocRequestStatus | undefined;
      if (b.status !== undefined) {
        const s = str(b.status, 40);
        if (!VALID_DOC_REQ_STATUSES.has(s)) {
          res.status(400).json({ error: 'Invalid document request status.' });
          return;
        }
        nextStatus = s as HrDocRequestStatus;
      }
      const updated = await updateHrDocRequestStatus(id, {
        status: nextStatus,
        hrRemarks: b.hrRemarks !== undefined ? str(b.hrRemarks, 600) : undefined,
        processedBy: b.processedBy !== undefined ? str(b.processedBy, 140) : 'HR Administrator',
      });
      if (!updated) {
        res.status(404).json({ error: 'Document request not found.' });
        return;
      }
      emitPortalSyncEvent({
        domain: 'doc_requests',
        action: 'updated',
        employeeKey: updated.employeeKey,
        id: updated.id,
        sourcePortal: 'admin',
      });
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update document request.',
      });
    }
  });

  router.delete('/doc-requests/:id', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid request ID.' });
        return;
      }
      const ok = await deleteHrDocRequest(id);
      if (!ok) {
        res.status(404).json({ error: 'Document request not found.' });
        return;
      }
      emitPortalSyncEvent({
        domain: 'doc_requests',
        action: 'deleted',
        id,
        sourcePortal: 'admin',
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete document request.',
      });
    }
  });

  // ---- Employee Profile Correction Requests (Admin) ----
  router.get('/profile-updates', async (_req: Request, res: Response) => {
    try {
      const items = await listHrProfileUpdates();
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load profile update requests.',
      });
    }
  });

  router.patch('/profile-updates/:id', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid profile update ID.' });
        return;
      }
      const b = (req.body || {}) as Record<string, unknown>;
      const statusStr = str(b.status, 40);
      if (!VALID_PROFILE_UPDATE_STATUSES.has(statusStr)) {
        res.status(400).json({ error: 'Invalid approval status.' });
        return;
      }
      const updated = await updateHrProfileUpdateStatus(id, {
        status: statusStr as HrProfileUpdateStatus,
        reviewedBy: b.reviewedBy !== undefined ? str(b.reviewedBy, 140) : 'HR Administrator',
        reviewerRemarks: b.reviewerRemarks !== undefined ? str(b.reviewerRemarks, 600) : '',
        applyToProfile: b.applyToProfile !== false,
      });
      if (!updated) {
        res.status(404).json({ error: 'Profile correction request not found.' });
        return;
      }
      emitPortalSyncEvent({
        domain: 'profile_updates',
        action: 'updated',
        employeeKey: updated.employeeKey,
        id: updated.id,
        sourcePortal: 'admin',
      });
      if (statusStr === 'Approved') {
        emitPortalSyncEvent({
          domain: 'personnel',
          action: 'updated',
          employeeKey: updated.employeeKey,
          sourcePortal: 'admin',
        });
      }
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update profile request.',
      });
    }
  });

  router.delete('/profile-updates/:id', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid profile update ID.' });
        return;
      }
      const ok = await deleteHrProfileUpdate(id);
      if (!ok) {
        res.status(404).json({ error: 'Profile correction request not found.' });
        return;
      }
      emitPortalSyncEvent({
        domain: 'profile_updates',
        action: 'deleted',
        id,
        sourcePortal: 'admin',
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete profile correction request.',
      });
    }
  });

  // ---- School Memoranda & Monthly Calendars (Admin) ----
  router.get('/memos', async (_req: Request, res: Response) => {
    try {
      const items = await listHrSchoolMemos();
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load school memoranda.',
      });
    }
  });

  router.post('/memos/upload-file', async (req: Request, res: Response) => {
    pruneStagedMemoUploads();
    const contentLength = Number(req.headers['content-length'] || 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_MEMO_FILE_BYTES) {
      req.resume();
      res.status(413).json({
        error: `File size exceeds the ${MAX_MEMO_FILE_MB} MB limit.`,
      });
      return;
    }

    const rawNameHeader = typeof req.headers['x-file-name'] === 'string' ? req.headers['x-file-name'] : '';
    let decodedName = rawNameHeader;
    try {
      decodedName = decodeURIComponent(rawNameHeader);
    } catch {
      decodedName = rawNameHeader;
    }
    const fileName = sanitizeUploadFileName(decodedName || 'memorandum');

    let tempPath = '';
    let stream: ReturnType<typeof createStagedBlobWriteStream>['stream'];
    try {
      const staged = createStagedBlobWriteStream();
      tempPath = staged.tempPath;
      stream = staged.stream;
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to prepare temporary upload storage.',
      });
      return;
    }

    let totalBytes = 0;
    const headerBuf = Buffer.alloc(16);
    let headerCaptured = 0;
    let settled = false;

    const cleanupFailure = (status: number, message: string) => {
      if (settled) return;
      settled = true;
      try {
        req.pause();
        req.unpipe?.();
      } catch {
        // Ignore stream pause error
      }
      try {
        stream.destroy();
      } catch {
        // Ignore destroy error
      }
      deleteStagedBlobFile(tempPath);
      if (!res.headersSent) {
        res.status(status).json({ error: message });
      }
    };

    stream.on('error', () => {
      cleanupFailure(500, 'Unable to save streamed memorandum file.');
    });

    req.on('aborted', () => {
      if (settled) return;
      settled = true;
      try {
        stream.destroy();
      } catch {
        // Ignore
      }
      deleteStagedBlobFile(tempPath);
    });

    req.on('error', () => {
      cleanupFailure(400, 'Upload connection interrupted.');
    });

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_MEMO_FILE_BYTES) {
        cleanupFailure(413, `File size exceeds the ${MAX_MEMO_FILE_MB} MB limit.`);
        return;
      }
      if (headerCaptured < 16) {
        const take = Math.min(16 - headerCaptured, chunk.length);
        chunk.copy(headerBuf, headerCaptured, 0, take);
        headerCaptured += take;
      }
      if (!stream.write(chunk)) {
        req.pause();
        stream.once('drain', () => {
          if (!settled) req.resume();
        });
      }
    });

    req.on('end', () => {
      if (settled) return;
      stream.end(() => {
        if (settled) return;
        if (totalBytes <= 0) {
          cleanupFailure(400, 'Uploaded file is empty.');
          return;
        }
        const headerCheck = detectSupportedFileMimeFromHeader(
          headerBuf.subarray(0, headerCaptured),
          'memo'
        );
        if (!headerCheck.ok) {
          cleanupFailure(400, headerCheck.error || 'Only PDF, JPEG, PNG, and WebP files are accepted.');
          return;
        }
        settled = true;
        const uploadToken = randomUUID();
        stagedMemoUploads.set(uploadToken, {
          tempPath,
          fileName,
          mimeType: headerCheck.mimeType,
          fileSizeBytes: totalBytes,
          createdAt: Date.now(),
        });
        res.status(201).json({
          uploadToken,
          fileName,
          mimeType: headerCheck.mimeType,
          fileSizeBytes: totalBytes,
        });
      });
    });
  });

  router.post('/memos', largeJsonParser, async (req: Request, res: Response) => {
    const b = (req.body || {}) as Record<string, unknown>;
    try {
      const title = str(b.title, 220);
      if (!title) {
        res.status(400).json({ error: 'Enter a memorandum or calendar title.' });
        return;
      }
      const kind: HrSchoolMemoKind = b.kind === 'calendar' ? 'calendar' : 'memo';
      const issuedDateRaw = str(b.issuedDate, 20);
      const uploadToken = typeof b.uploadToken === 'string' ? b.uploadToken.trim() : '';

      if (uploadToken) {
        pruneStagedMemoUploads();
        const staged = stagedMemoUploads.get(uploadToken);
        if (!staged) {
          res.status(400).json({
            error: 'Uploaded file session expired or was not found. Please attach the file again.',
          });
          return;
        }
        stagedMemoUploads.delete(uploadToken);
        const blobRef = promoteStagedBlob(staged.tempPath, 'memo');
        try {
          const created = await createHrSchoolMemo({
            title,
            memoNumber: str(b.memoNumber, 80),
            series: str(b.series, 20) || String(new Date().getFullYear()),
            kind,
            calendarMonth: str(b.calendarMonth, 40),
            issuedDate: isValidIsoDate(issuedDateRaw)
              ? issuedDateRaw
              : new Date().toISOString().slice(0, 10),
            description: str(b.description, 1000),
            extractedText: str(b.extractedText, 25000),
            fileName: sanitizeUploadFileName(staged.fileName || str(b.fileName, 140)),
            mimeType: staged.mimeType,
            fileSizeBytes: staged.fileSizeBytes,
            fileDataUrl: blobRef,
            uploadedBy: str(b.uploadedBy, 140) || 'HR Administrator',
          });
          emitPortalSyncEvent({
            domain: 'memos',
            action: 'created',
            id: created.id,
            sourcePortal: 'admin',
          });
          res.status(201).json({ item: created });
          return;
        } catch (err) {
          deleteBlobRef(blobRef);
          throw err;
        }
      }

      const rawFile = typeof b.fileDataUrl === 'string' ? b.fileDataUrl.trim() : '';
      const check = validateMemoFileDataUrl(rawFile);
      if (!check.ok) {
        res.status(400).json({ error: check.error || 'Invalid attachment.' });
        return;
      }

      const created = await createHrSchoolMemo({
        title,
        memoNumber: str(b.memoNumber, 80),
        series: str(b.series, 20) || String(new Date().getFullYear()),
        kind,
        calendarMonth: str(b.calendarMonth, 40),
        issuedDate: isValidIsoDate(issuedDateRaw)
          ? issuedDateRaw
          : new Date().toISOString().slice(0, 10),
        description: str(b.description, 1000),
        extractedText: str(b.extractedText, 25000),
        fileName: rawFile ? sanitizeUploadFileName(str(b.fileName, 140)) : '',
        mimeType: check.mimeType,
        fileSizeBytes: check.approxBytes,
        fileDataUrl: rawFile,
        uploadedBy: str(b.uploadedBy, 140) || 'HR Administrator',
      });
      emitPortalSyncEvent({
        domain: 'memos',
        action: 'created',
        id: created.id,
        sourcePortal: 'admin',
      });
      res.status(201).json({ item: created });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to publish school memorandum.',
      });
    } finally {
      b.fileDataUrl = undefined;
    }
  });

  router.patch('/memos/:id', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid memo ID.' });
        return;
      }
      const b = (req.body || {}) as Record<string, unknown>;
      const updated = await updateHrSchoolMemo(id, {
        title: typeof b.title === 'string' ? str(b.title, 220) : undefined,
        memoNumber: typeof b.memoNumber === 'string' ? str(b.memoNumber, 80) : undefined,
        series: typeof b.series === 'string' ? str(b.series, 20) : undefined,
        calendarMonth: typeof b.calendarMonth === 'string' ? str(b.calendarMonth, 40) : undefined,
        issuedDate:
          typeof b.issuedDate === 'string' && isValidIsoDate(str(b.issuedDate, 20))
            ? str(b.issuedDate, 20)
            : undefined,
        description: typeof b.description === 'string' ? str(b.description, 1000) : undefined,
        extractedText: typeof b.extractedText === 'string' ? str(b.extractedText, 25000) : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'School memorandum not found.' });
        return;
      }
      emitPortalSyncEvent({
        domain: 'memos',
        action: 'updated',
        id: updated.id,
        sourcePortal: 'admin',
      });
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update school memorandum.',
      });
    }
  });

  router.get('/memos/:id/file', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid memo ID.' });
        return;
      }
      const memo = await getHrSchoolMemoFile(id);
      if (!memo || !memo.fileDataUrl) {
        res.status(404).json({ error: 'Memorandum file not found.' });
        return;
      }
      sendStoredFileResponse(res, {
        storedRef: memo.fileDataUrl,
        fileName: memo.fileName || 'memorandum',
        mimeType: memo.mimeType || 'application/pdf',
        inline: req.query.download !== '1',
        notFoundMessage: 'Memorandum file not found.',
        validateDataUrl: validateMemoFileDataUrl,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load school memorandum.',
      });
    }
  });

  router.get('/memos/reads', async (_req: Request, res: Response) => {
    try {
      const items = await listAllHrMemoReads();
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load memo read confirmations.',
      });
    }
  });

  router.delete('/memos/:id', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(String(req.params.id || ''));
      if (!id) {
        res.status(400).json({ error: 'Invalid memo ID.' });
        return;
      }
      const ok = await deleteHrSchoolMemo(id);
      if (!ok) {
        res.status(404).json({ error: 'School memorandum not found.' });
        return;
      }
      emitPortalSyncEvent({
        domain: 'memos',
        action: 'deleted',
        id,
        sourcePortal: 'admin',
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete school memorandum.',
      });
    }
  });

  return router;
}
