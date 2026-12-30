import express, { Request, Response } from 'express';
import {
  bulkUpsertHrPersonnel,
  createHr201Document,
  createHrLeaveApplication,
  createHrLocatorSlip,
  createHrTravelAuthority,
  deleteHr201Document,
  deleteHrEmployeeAccount,
  deleteHrLeaveApplication,
  deleteHrLocatorSlip,
  deleteHrTravelAuthority,
  getHr201DocumentFile,
  getHrSummary,
  listHr201Documents,
  listHrEmployeeAccounts,
  listHrLeaveApplications,
  listHrLocatorSlips,
  listHrPersonnel,
  listHrTravelAuthorities,
  updateHr201DocumentStatus,
  updateHrLeaveStatus,
  updateHrLocatorStatus,
  updateHrTravelStatus,
  upsertHrEmployeeAccount,
  upsertHrPersonnel,
} from '../db/hrService.ts';
import { emitSchoolHeadFilingEvent } from './schoolHeadRoutes.ts';
import { hashEmployeePassword } from '../utils/employeeAuthServer.ts';
import {
  normalizeEmail,
  validateEmployeePassword,
  validateEmployeeUsername,
} from '../utils/employeeAuthRules.ts';
import {
  HR_201_CHECKLIST,
  HR_LOCATOR_TYPES,
  HR_TRAVEL_FUND_SOURCES,
  HR_TRAVEL_SCOPES,
  HR_TRAVEL_TYPES,
  isValidIsoDate,
  sanitizeUploadFileName,
  validate201FileDataUrl,
} from '../utils/hrRules.ts';
import type {
  HrLocatorType,
  HrRequestStatus,
  HrTravelAccompanyingPerson,
  HrTravelFundSource,
  HrTravelScope,
  HrTravelType,
} from '../types/hr.ts';

const VALID_201_CATEGORIES = new Set<string>(HR_201_CHECKLIST.map((c) => c.id));
const VALID_DOC_STATUSES = new Set<string>(['Pending', 'Verified', 'Needs Renewal']);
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

export function createHrRouter(
  requireAdminAuth: express.RequestHandler,
  largeJsonParser: express.RequestHandler,
  revokeEmployeeSessions?: (employeeKey: string) => void
): express.Router {
  const router = express.Router();
  router.use(requireAdminAuth);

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
    try {
      const b = (req.body || {}) as Record<string, unknown>;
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

      res.status(201).json({ item: created });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save 201 document.',
      });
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
      const fileCheck = validate201FileDataUrl(doc.fileDataUrl);
      if (!fileCheck.ok) {
        res.status(422).json({ error: 'Stored file format is invalid.' });
        return;
      }
      const commaIdx = doc.fileDataUrl.indexOf(',');
      const b64 = commaIdx >= 0 ? doc.fileDataUrl.slice(commaIdx + 1) : '';
      const buffer = Buffer.from(b64, 'base64');
      const safeName = sanitizeUploadFileName(doc.fileName || 'document');
      res.setHeader('Content-Type', fileCheck.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(buffer);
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
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update document status.',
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

      const created = await createHrLeaveApplication({
        employeeKey,
        employeeName,
        empNo: str(b.empNo, 80),
        department: str(b.department, 40) || 'JHS',
        positionTitle: str(b.positionTitle, 140),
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
        reason: str(b.reason, 800),
        creditBalanceAtFiling: Number.isFinite(creditBalanceAtFiling) && creditBalanceAtFiling >= 0
          ? creditBalanceAtFiling
          : 0,
      });

      emitSchoolHeadFilingEvent({
        type: 'filing_created',
        kind: 'leave',
        id: created.id,
        controlNo: created.controlNo,
        employeeName: created.employeeName,
        status: created.status,
      });

      res.status(201).json({ item: created });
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

      const created = await createHrTravelAuthority({
        employeeKey,
        employeeName,
        empNo: str(b.empNo, 80),
        department: str(b.department, 40) || 'JHS',
        positionTitle: str(b.positionTitle, 140),
        accompanyingPersonnel,
        dateFiled,
        travelScope,
        travelType,
        destination,
        venue: str(b.venue, 200),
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
      });

      emitSchoolHeadFilingEvent({
        type: 'filing_created',
        kind: 'travel',
        id: created.id,
        controlNo: created.controlNo,
        employeeName: created.employeeName,
        status: created.status,
      });

      res.status(201).json({ item: created });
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

      emitSchoolHeadFilingEvent({
        type: 'filing_created',
        kind: 'locator',
        id: created.id,
        controlNo: created.controlNo,
        employeeName: created.employeeName,
        status: created.status,
      });

      res.status(201).json({ item: created });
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
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete employee portal account.',
      });
    }
  });

  return router;
}
