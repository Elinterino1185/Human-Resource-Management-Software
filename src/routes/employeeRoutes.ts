import express, { NextFunction, Request, Response } from 'express';
import {
  acknowledgeHrMemo,
  createHr201Document,
  createHrDocRequest,
  createHrLeaveApplication,
  createHrLocatorSlip,
  createHrProfileUpdate,
  createHrTravelAuthority,
  deleteHr201Document,
  findHrPersonnelByEmail,
  findOverlappingFilings,
  getHr201DocumentById,
  getHrDocRequestAttachment,
  getHrDocRequestById,
  getHrEmployeeAccountByGoogleEmail,
  getHrEmployeeAccountByKey,
  getHrEmployeeAccountByLogin,
  getHrLeaveById,
  getHrLocatorById,
  getHrPersonnelByKey,
  getHrSchoolMemoFile,
  getHrTravelById,
  listEmployeeMemoReads,
  listHr201Documents,
  listHrDocRequests,
  listHrLeaveApplicationsForEmployee,
  listHrLocatorSlipsForEmployee,
  listHrProfileUpdates,
  listHrSchoolMemos,
  listHrTravelAuthoritiesForEmployee,
  supersedeOverlappingFilings,
  touchHrEmployeeLastLogin,
  updateHr201DocumentMetadata,
  updateHrDocRequestStatus,
  updateHrEmployeePassword,
  updateHrLeaveStatus,
  updateHrLocatorStatus,
  updateHrPersonnelSelfService,
  updateHrTravelStatus,
} from '../db/hrService.ts';
import { getDtrSourceFileRecord } from '../../serverSqlite.ts';
import { emitSchoolHeadFilingEvent } from './schoolHeadRoutes.ts';
import { attachPortalSseClient, emitPortalSyncEvent } from '../utils/portalSyncBus.ts';
import { sendStoredFileResponse } from '../utils/blobHttp.ts';
import { getMonthKey } from '../utils/dtrEngine.ts';
import {
  computeEmployeePortalBalancesAndMeta,
  getEmployeeDtrSummaryForPeriod,
} from '../utils/employeeDtrServer.ts';
import { validateLeaveFilingRules } from '../utils/cscLeaveRules.ts';
import {
  generateOpaqueSessionToken,
  hashEmployeePassword,
  verifyEmployeePassword,
  verifyFirebaseIdToken,
} from '../utils/employeeAuthServer.ts';
import {
  normalizeLoginIdentifier,
  pickSelfServiceProfileFields,
  validateEmployeePassword,
} from '../utils/employeeAuthRules.ts';
import {
  calculateCalendarDaysInclusive,
  calculateWorkingDaysInclusive,
  HR_201_CHECKLIST,
  HR_DOC_REQUEST_TYPES,
  HR_LOCATOR_TYPES,
  HR_PROFILE_UPDATE_FIELDS,
  HR_TRAVEL_FUND_SOURCES,
  HR_TRAVEL_SCOPES,
  HR_TRAVEL_TYPES,
  isValidIsoDate,
  sanitizeUploadFileName,
  validate201FileDataUrl,
  validateMemoFileDataUrl,
} from '../utils/hrRules.ts';
import type {
  EmployeeSessionInfo,
  HrDocRequestType,
  HrLocatorType,
  HrProfileUpdateFieldKey,
  HrTravelFundSource,
  HrTravelScope,
  HrTravelType,
} from '../types/hr.ts';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 8;
const VALID_201_CATEGORIES = new Set<string>(HR_201_CHECKLIST.map((c) => c.id));

interface EmployeeSessionRecord extends EmployeeSessionInfo {
  token: string;
  expiresAt: number;
}

const employeeSessions = new Map<string, EmployeeSessionRecord>();
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function str(val: unknown, maxLen = 400): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function parsePositiveInt(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function extractBearer(req: Request): string {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) return '';
  return authHeader.slice(7).trim();
}

function cleanupExpiredSessions(): void {
  const now = Date.now();
  for (const [token, rec] of employeeSessions.entries()) {
    if (rec.expiresAt <= now) employeeSessions.delete(token);
  }
}

export function revokeEmployeeSessions(employeeKey: string): void {
  for (const [token, rec] of employeeSessions.entries()) {
    if (rec.employeeKey === employeeKey) {
      employeeSessions.delete(token);
    }
  }
}

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_LOGIN_ATTEMPTS) return false;
  entry.count += 1;
  return true;
}

function clearRateLimit(key: string): void {
  loginAttempts.delete(key);
}

type EmployeeRequest = Request & { employeeSession?: EmployeeSessionRecord };

function requireEmployeeAuth(req: EmployeeRequest, res: Response, next: NextFunction): void {
  cleanupExpiredSessions();
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Employee sign-in required.' });
    return;
  }
  const session = employeeSessions.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    if (token) employeeSessions.delete(token);
    res.status(401).json({ error: 'Your employee session has expired. Please sign in again.' });
    return;
  }
  req.employeeSession = session;
  next();
}

export interface SchoolHeaderProvider {
  (): Promise<{
    schoolName: string;
    regionDivision: string;
    hrmoName: string;
    hrmoTitle: string;
    certifiedByName: string;
    certifiedByTitle?: string;
    preparedByName?: string;
    preparedByTitle?: string;
    approvedByName: string;
    approvedByTitle: string;
  }>;
}

export function createEmployeeRouter(
  largeJsonParser: express.RequestHandler,
  getSchoolHeader: SchoolHeaderProvider
): express.Router {
  const router = express.Router();

  router.get('/events', requireEmployeeAuth, (req: EmployeeRequest, res: Response) => {
    attachPortalSseClient(res, req, {
      role: 'employee',
      employeeKey: req.employeeSession!.employeeKey,
    });
  });

  // ---- Password Sign-In ----
  router.post('/auth/login', async (req: Request, res: Response) => {
    try {
      const b = (req.body || {}) as Record<string, unknown>;
      const identifier = normalizeLoginIdentifier(String(b.username || ''));
      const password = String(b.password || '');
      if (!identifier || !password) {
        res.status(400).json({ error: 'Enter your username / employee number and password.' });
        return;
      }

      const rateKey = `${req.ip || 'ip'}:${identifier}`;
      if (!checkRateLimit(rateKey)) {
        res.status(429).json({
          error: 'Too many sign-in attempts. Please wait a few minutes and try again.',
        });
        return;
      }

      const account = await getHrEmployeeAccountByLogin(identifier);
      if (!account || !account.active) {
        res.status(401).json({ error: 'Invalid credentials or account is disabled.' });
        return;
      }
      if (!account.passwordHash || !verifyEmployeePassword(password, account.passwordHash)) {
        res.status(401).json({ error: 'Invalid credentials or account is disabled.' });
        return;
      }

      clearRateLimit(rateKey);
      const token = generateOpaqueSessionToken();
      const session: EmployeeSessionRecord = {
        token,
        expiresAt: Date.now() + SESSION_TTL_MS,
        employeeKey: account.employeeKey,
        employeeName: account.employeeName,
        empNo: account.empNo,
        department: account.department,
        positionTitle: account.positionTitle,
        username: account.username,
        googleEmail: account.googleEmail,
        authMethod: 'password',
        hasPassword: true,
        mustChangePassword: account.mustChangePassword,
      };
      employeeSessions.set(token, session);
      void touchHrEmployeeLastLogin(account.employeeKey);

      const { token: _t, expiresAt: _e, ...publicSession } = session;
      res.json({ token, session: publicSession });
    } catch (err) {
      console.error('Employee password login error:', err);
      res.status(500).json({ error: 'Unable to complete sign-in right now.' });
    }
  });

  // ---- Google Sign-In (Firebase ID Token verified server-side) ----
  router.post('/auth/google', async (req: Request, res: Response) => {
    try {
      const b = (req.body || {}) as Record<string, unknown>;
      const idToken = String(b.idToken || '').trim();
      if (!idToken) {
        res.status(400).json({ error: 'Google sign-in token is missing.' });
        return;
      }

      const identity = await verifyFirebaseIdToken(idToken);
      const verifiedEmail = identity.email.toLowerCase();

      // 1. Check explicit employee account linked to this Google email
      const account = await getHrEmployeeAccountByGoogleEmail(verifiedEmail);
      if (account) {
        if (!account.active) {
          res.status(403).json({
            error: 'Your employee portal account has been disabled. Please contact your HR office.',
          });
          return;
        }
        const token = generateOpaqueSessionToken();
        const session: EmployeeSessionRecord = {
          token,
          expiresAt: Date.now() + SESSION_TTL_MS,
          employeeKey: account.employeeKey,
          employeeName: account.employeeName,
          empNo: account.empNo,
          department: account.department,
          positionTitle: account.positionTitle,
          username: account.username,
          googleEmail: account.googleEmail || verifiedEmail,
          authMethod: 'google',
          hasPassword: Boolean(account.passwordHash),
          mustChangePassword: false,
        };
        employeeSessions.set(token, session);
        void touchHrEmployeeLastLogin(account.employeeKey);
        const { token: _t, expiresAt: _e, ...publicSession } = session;
        res.json({ token, session: publicSession });
        return;
      }

      // 2. Fallback: match unique personnel record email saved by HR
      const matchingRecords = await findHrPersonnelByEmail(verifiedEmail);
      if (matchingRecords.length === 1) {
        const rec = matchingRecords[0];
        const linkedAcct = await getHrEmployeeAccountByKey(rec.employeeKey);
        if (linkedAcct && !linkedAcct.active) {
          res.status(403).json({
            error: 'Your employee portal account has been disabled. Please contact your HR office.',
          });
          return;
        }
        const token = generateOpaqueSessionToken();
        const session: EmployeeSessionRecord = {
          token,
          expiresAt: Date.now() + SESSION_TTL_MS,
          employeeKey: rec.employeeKey,
          employeeName: rec.fullName,
          empNo: rec.empNo,
          department: rec.department,
          positionTitle: rec.positionTitle,
          username: linkedAcct?.username || rec.empNo || verifiedEmail,
          googleEmail: verifiedEmail,
          authMethod: 'google',
          hasPassword: Boolean(linkedAcct?.passwordHash),
          mustChangePassword: false,
        };
        employeeSessions.set(token, session);
        if (linkedAcct) void touchHrEmployeeLastLogin(rec.employeeKey);
        const { token: _t, expiresAt: _e, ...publicSession } = session;
        res.json({ token, session: publicSession });
        return;
      }

      res.status(403).json({
        error:
          matchingRecords.length > 1
            ? 'Multiple personnel records share this email. Ask HR to link your Google email under Portal Access.'
            : `No active employee record matches ${verifiedEmail}. Ask your HR office to link this email or issue a login password.`,
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to verify Google sign-in.',
      });
    }
  });

  router.post('/auth/logout', (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (token) employeeSessions.delete(token);
    res.json({ ok: true });
  });

  // ---- Protected Self-Service Endpoints ----
  router.get('/auth/me', requireEmployeeAuth, (req: EmployeeRequest, res: Response) => {
    const s = req.employeeSession!;
    const { token: _t, expiresAt: _e, ...publicSession } = s;
    res.json({ session: publicSession });
  });

  router.post(
    '/auth/change-password',
    requireEmployeeAuth,
    async (req: EmployeeRequest, res: Response) => {
      try {
        const s = req.employeeSession!;
        const account = await getHrEmployeeAccountByKey(s.employeeKey);
        if (!account) {
          res.status(404).json({
            error: 'No password account is linked to your profile yet. Ask HR to enable password access.',
          });
          return;
        }
        const b = (req.body || {}) as Record<string, unknown>;
        const currentPassword = String(b.currentPassword || '');
        const newPassword = String(b.newPassword || '');

        if (!s.mustChangePassword && account.passwordHash) {
          if (!verifyEmployeePassword(currentPassword, account.passwordHash)) {
            res.status(400).json({ error: 'Current password is incorrect.' });
            return;
          }
        }
        const check = validateEmployeePassword(newPassword);
        if (!check.ok) {
          res.status(400).json({ error: check.error });
          return;
        }
        await updateHrEmployeePassword(s.employeeKey, hashEmployeePassword(newPassword), false);
        s.mustChangePassword = false;
        s.hasPassword = true;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to update password.',
        });
      }
    }
  );

  router.get('/me', requireEmployeeAuth, async (req: EmployeeRequest, res: Response) => {
    try {
      const s = req.employeeSession!;
      const [
        profile,
        documents,
        leaveApplications,
        travelAuthorities,
        locatorSlips,
        hrRequests,
        profileUpdateRequests,
        schoolMemos,
        memoReads,
        schoolHeader,
      ] = await Promise.all([
        getHrPersonnelByKey(s.employeeKey),
        listHr201Documents(s.employeeKey),
        listHrLeaveApplicationsForEmployee(s.employeeKey),
        listHrTravelAuthoritiesForEmployee(s.employeeKey),
        listHrLocatorSlipsForEmployee(s.employeeKey),
        listHrDocRequests(s.employeeKey),
        listHrProfileUpdates(s.employeeKey),
        listHrSchoolMemos(),
        listEmployeeMemoReads(s.employeeKey),
        getSchoolHeader(),
      ]);

      const { balances, employeeCompensation, employeeEligibility } =
        await computeEmployeePortalBalancesAndMeta({
          employeeKey: s.employeeKey,
          empNo: profile?.empNo || s.empNo,
          fullName: profile?.fullName || s.employeeName,
          department: profile?.department || s.department,
          positionTitle: profile?.positionTitle || s.positionTitle,
          leaveApplications,
          profile,
        });

      const hasAppointment201 = documents.some(
        (d) => d.category === 'appointment' && d.hasFile
      );

      const { token: _t, expiresAt: _e, ...publicSession } = s;
      res.json({
        session: {
          ...publicSession,
          employeeName: profile?.fullName || publicSession.employeeName,
          empNo: profile?.empNo || publicSession.empNo,
          department: profile?.department || publicSession.department,
          positionTitle: profile?.positionTitle || publicSession.positionTitle,
        },
        profile,
        documents,
        leaveApplications,
        travelAuthorities,
        locatorSlips,
        hrRequests,
        profileUpdateRequests,
        schoolMemos,
        memoReads,
        balances,
        hasAppointment201,
        employeeCompensation,
        employeeEligibility,
        schoolHeader,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load your employee portal.',
      });
    }
  });

  // ---- Monthly CS Form 48 DTR View ----
  router.get('/dtr', requireEmployeeAuth, async (req: EmployeeRequest, res: Response) => {
    try {
      const s = req.employeeSession!;
      const now = new Date();
      const rawMonth = Number(req.query.month || now.getMonth() + 1);
      const rawYear = Number(req.query.year || now.getFullYear());
      const month = Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12
        ? rawMonth
        : now.getMonth() + 1;
      const year = Number.isInteger(rawYear) && rawYear >= 2000 && rawYear <= 2100
        ? rawYear
        : now.getFullYear();

      const profile = await getHrPersonnelByKey(s.employeeKey);
      const payload = await getEmployeeDtrSummaryForPeriod({
        employeeKey: s.employeeKey,
        empNo: profile?.empNo || s.empNo,
        fullName: profile?.fullName || s.employeeName,
        month,
        year,
      });
      res.json(payload);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load your monthly DTR.',
      });
    }
  });

  // ---- Stream Exact Uploaded DTR PDF / Image ----
  router.get('/dtr/file', requireEmployeeAuth, async (req: EmployeeRequest, res: Response) => {
    try {
      const s = req.employeeSession!;
      const now = new Date();
      const rawMonth = Number(req.query.month || now.getMonth() + 1);
      const rawYear = Number(req.query.year || now.getFullYear());
      const month = Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12
        ? rawMonth
        : now.getMonth() + 1;
      const year = Number.isInteger(rawYear) && rawYear >= 2000 && rawYear <= 2100
        ? rawYear
        : now.getFullYear();

      const profile = await getHrPersonnelByKey(s.employeeKey);
      const dtrPayload = await getEmployeeDtrSummaryForPeriod({
        employeeKey: s.employeeKey,
        empNo: profile?.empNo || s.empNo,
        fullName: profile?.fullName || s.employeeName,
        month,
        year,
      });

      const empId = dtrPayload.summary?.employee?.id;
      if (!dtrPayload.matched || !empId) {
        res.status(404).json({ error: 'Employee DTR record is not matched yet.' });
        return;
      }

      const monthKey = getMonthKey(year, month);
      const sourceRecord = await getDtrSourceFileRecord(monthKey, empId);
      if (!sourceRecord) {
        res.status(404).json({ error: 'No uploaded DTR file is stored for this month yet.' });
        return;
      }

      const isDownload = String(req.query.download || '') === '1';
      sendStoredFileResponse(res, {
        storedRef: sourceRecord.blobRef,
        fileName: sourceRecord.fileName || 'DTR.pdf',
        mimeType: sourceRecord.mimeType || 'application/pdf',
        inline: !isDownload,
        notFoundMessage: 'No uploaded DTR file is stored for this month yet.',
        validateDataUrl: validateMemoFileDataUrl,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load your uploaded DTR file.',
      });
    }
  });

  // ---- Pre-Submit Filing Overlap Check ----
  router.post('/check-overlap', requireEmployeeAuth, async (req: EmployeeRequest, res: Response) => {
    try {
      const s = req.employeeSession!;
      const b = (req.body || {}) as Record<string, unknown>;
      const startDate = str(b.startDate, 20);
      const endDate = str(b.endDate || b.startDate, 20);
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
        res.status(400).json({ error: 'Enter valid start and end dates.' });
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
        employeeKey: s.employeeKey,
        startDate,
        endDate,
        excludeKind,
        excludeId,
      });
      res.json({ conflicts });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to check filing schedule.',
      });
    }
  });

  router.patch('/profile', requireEmployeeAuth, async (req: EmployeeRequest, res: Response) => {
    try {
      const s = req.employeeSession!;
      const updates = pickSelfServiceProfileFields((req.body || {}) as Record<string, unknown>);
      const saved = await updateHrPersonnelSelfService(
        s.employeeKey,
        {
          fullName: s.employeeName,
          empNo: s.empNo,
          department: s.department,
          positionTitle: s.positionTitle,
        },
        updates
      );
      emitPortalSyncEvent({
        domain: 'personnel',
        action: 'updated',
        employeeKey: s.employeeKey,
        sourcePortal: 'employee',
      });
      res.json({ profile: saved });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update contact details.',
      });
    }
  });

  // ---- Employee 201 Uploads (Strictly own employeeKey, Pending verification) ----
  router.post(
    '/documents',
    requireEmployeeAuth,
    largeJsonParser,
    async (req: EmployeeRequest, res: Response) => {
      try {
        const s = req.employeeSession!;
        const b = (req.body || {}) as Record<string, unknown>;
        try {
          const category = str(b.category, 60);
          const documentTitle = str(b.documentTitle, 180);
          if (!VALID_201_CATEGORIES.has(category)) {
            res.status(400).json({ error: 'Invalid 201 document category.' });
            return;
          }
          if (!documentTitle) {
            res.status(400).json({ error: 'Document title is required.' });
            return;
          }

          const rawDataUrl = typeof b.fileDataUrl === 'string' ? b.fileDataUrl.trim() : '';
          if (!rawDataUrl) {
            res.status(400).json({ error: 'Attach a PDF, JPEG, PNG, or WebP scan to upload.' });
            return;
          }
          const fileCheck = validate201FileDataUrl(rawDataUrl);
          if (!fileCheck.ok) {
            res.status(400).json({ error: fileCheck.error || 'Invalid attachment file.' });
            return;
          }

          const profile = await getHrPersonnelByKey(s.employeeKey);
          const created = await createHr201Document({
            employeeKey: s.employeeKey,
            employeeName: profile?.fullName || s.employeeName,
            category,
            documentTitle,
            documentNumber: str(b.documentNumber, 100),
            dateIssued: isValidIsoDate(str(b.dateIssued, 20)) ? str(b.dateIssued, 20) : '',
            expiryDate: isValidIsoDate(str(b.expiryDate, 20)) ? str(b.expiryDate, 20) : '',
            fileName: sanitizeUploadFileName(str(b.fileName, 140)),
            mimeType: fileCheck.mimeType,
            fileSizeBytes: fileCheck.approxBytes,
            fileDataUrl: rawDataUrl,
            remarks: str(b.remarks, 500),
            uploadedBy: `${profile?.fullName || s.employeeName} (Self-Service)`,
          });

          emitPortalSyncEvent({
            domain: 'documents',
            action: 'created',
            employeeKey: s.employeeKey,
            id: created.id,
            sourcePortal: 'employee',
          });
          res.status(201).json({ item: created });
        } finally {
          b.fileDataUrl = undefined;
        }
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to upload 201 document.',
        });
      }
    }
  );

  router.get(
    '/documents/:id/download',
    requireEmployeeAuth,
    async (req: EmployeeRequest, res: Response) => {
      try {
        const s = req.employeeSession!;
        const id = parsePositiveInt(String(req.params.id || ''));
        if (!id) {
          res.status(400).json({ error: 'Invalid document ID.' });
          return;
        }
        const doc = await getHr201DocumentById(id);
        if (!doc || doc.employeeKey !== s.employeeKey || !doc.fileDataUrl) {
          res.status(404).json({ error: 'Document not found.' });
          return;
        }
        const isInline = String(req.query.inline || '') === '1';
        sendStoredFileResponse(res, {
          storedRef: doc.fileDataUrl,
          fileName: doc.fileName || 'document',
          mimeType: doc.mimeType,
          inline: isInline,
          notFoundMessage: 'Document not found.',
          validateDataUrl: validate201FileDataUrl,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to download document.',
        });
      }
    }
  );

  router.delete(
    '/documents/:id',
    requireEmployeeAuth,
    async (req: EmployeeRequest, res: Response) => {
      try {
        const s = req.employeeSession!;
        const id = parsePositiveInt(String(req.params.id || ''));
        if (!id) {
          res.status(400).json({ error: 'Invalid document ID.' });
          return;
        }
        const doc = await getHr201DocumentById(id);
        if (!doc || doc.employeeKey !== s.employeeKey) {
          res.status(404).json({ error: 'Document not found.' });
          return;
        }
        if (doc.verificationStatus !== 'Pending') {
          res.status(403).json({
            error: 'Verified or reviewed documents can only be removed by your HR office.',
          });
          return;
        }
        await deleteHr201Document(id);
        emitPortalSyncEvent({
          domain: 'documents',
          action: 'deleted',
          employeeKey: s.employeeKey,
          id,
          sourcePortal: 'employee',
        });
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to delete document.',
        });
      }
    }
  );

  router.patch(
    '/documents/:id',
    requireEmployeeAuth,
    async (req: EmployeeRequest, res: Response) => {
      try {
        const s = req.employeeSession!;
        const id = parsePositiveInt(String(req.params.id || ''));
        if (!id) {
          res.status(400).json({ error: 'Invalid document ID.' });
          return;
        }
        const doc = await getHr201DocumentById(id);
        if (!doc || doc.employeeKey !== s.employeeKey) {
          res.status(404).json({ error: 'Document not found.' });
          return;
        }
        if (doc.verificationStatus !== 'Pending') {
          res.status(403).json({
            error: 'Verified or reviewed documents can only be edited by your HR office.',
          });
          return;
        }
        const b = (req.body || {}) as Record<string, unknown>;
        const patch: {
          documentTitle?: string;
          documentNumber?: string;
          dateIssued?: string;
          remarks?: string;
        } = {};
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
        if (b.remarks !== undefined) patch.remarks = str(b.remarks, 500);

        const updated = await updateHr201DocumentMetadata(id, patch);
        if (!updated) {
          res.status(404).json({ error: 'Document not found.' });
          return;
        }
        emitPortalSyncEvent({
          domain: 'documents',
          action: 'updated',
          employeeKey: s.employeeKey,
          id: updated.id,
          sourcePortal: 'employee',
        });
        res.json({ item: updated });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to update document details.',
        });
      }
    }
  );

  // ---- Employee Leave Filings ----
  router.post('/leaves', requireEmployeeAuth, async (req: EmployeeRequest, res: Response) => {
    try {
      const s = req.employeeSession!;
      const b = (req.body || {}) as Record<string, unknown>;
      const leaveTypeId = str(b.leaveTypeId, 60);
      const leaveTypeLabel = str(b.leaveTypeLabel, 140);
      const startDate = str(b.startDate, 20);
      const endDate = str(b.endDate, 20);
      const todayIso = new Date().toISOString().slice(0, 10);

      if (!leaveTypeId || !leaveTypeLabel) {
        res.status(400).json({ error: 'Select a leave type.' });
        return;
      }
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
        res.status(400).json({ error: 'Enter valid inclusive start and end dates.' });
        return;
      }

      const workingDays = calculateWorkingDaysInclusive(startDate, endDate);
      const [profile, existingLeaves] = await Promise.all([
        getHrPersonnelByKey(s.employeeKey),
        listHrLeaveApplicationsForEmployee(s.employeeKey),
      ]);
      const { balances, matchedEmployee, employeeCompensation, employeeEligibility } =
        await computeEmployeePortalBalancesAndMeta({
          employeeKey: s.employeeKey,
          empNo: profile?.empNo || s.empNo,
          fullName: profile?.fullName || s.employeeName,
          department: profile?.department || s.department,
          positionTitle: profile?.positionTitle || s.positionTitle,
          leaveApplications: existingLeaves,
          profile,
          year: Number(startDate.slice(0, 4)) || undefined,
        });

      const ruleCheck = validateLeaveFilingRules({
        leaveTypeId,
        startDate,
        endDate,
        workingDays,
        todayIso,
        allowBackdated: false,
        employee: matchedEmployee || {
          department: ((profile?.department || s.department || 'JHS') as 'JHS' | 'SHS' | 'NTP'),
          positionTitle: profile?.positionTitle || s.positionTitle,
          gender: employeeEligibility.gender,
          civilStatus: employeeEligibility.civilStatus,
          isSoloParent: employeeEligibility.isSoloParent,
        },
        existingLeaves,
        availableCredits: {
          vlRemaining: balances.vlAvailable,
          wellnessRemaining: balances.wellnessRemaining,
          splRemaining: balances.splRemaining,
        },
      });
      if (!ruleCheck.ok) {
        res.status(400).json({ error: ruleCheck.error });
        return;
      }

      const conflicts = await findOverlappingFilings({
        employeeKey: s.employeeKey,
        startDate,
        endDate,
      });
      if (conflicts.length > 0 && b.confirmSupersede !== true) {
        res.status(409).json({
          code: 'SUPERSEDE_CONFIRM_REQUIRED',
          error:
            'You already have an active leave, travel, or locator filing covering these dates.',
          conflicts,
        });
        return;
      }

      const balanceAtFiling =
        leaveTypeId === 'wellness'
          ? balances.wellnessRemaining
          : leaveTypeId === 'spl'
          ? balances.splRemaining
          : leaveTypeId === 'vl_paid' || leaveTypeId === 'fl'
          ? balances.vlAvailable
          : leaveTypeId === 'sl_paid'
          ? balances.category === 'teaching'
            ? balances.vscAvailable
            : balances.slAvailable
          : leaveTypeId === 'solo_parent'
          ? balances.soloParentRemaining
          : 0;

      const created = await createHrLeaveApplication({
        employeeKey: s.employeeKey,
        employeeName: profile?.fullName || s.employeeName,
        empNo: profile?.empNo || s.empNo,
        department: profile?.department || s.department || 'JHS',
        positionTitle: profile?.positionTitle || s.positionTitle,
        monthlySalary: employeeCompensation.basicMonthlySalary,
        leaveTypeId,
        leaveTypeLabel,
        withPay: ruleCheck.paidDays === 0 ? false : Boolean(b.withPay),
        dateFiled: todayIso,
        startDate,
        endDate,
        workingDays,
        commutation: b.commutation === 'Requested' ? 'Requested' : 'Not Requested',
        locationDetail: str(b.locationDetail, 240),
        leaveDetailOption: str(b.leaveDetailOption, 60),
        sickIllness: str(b.sickIllness, 240),
        reason: str(b.reason, 800),
        creditBalanceAtFiling: balanceAtFiling,
      });

      let superseded: Awaited<ReturnType<typeof supersedeOverlappingFilings>> = [];
      if (conflicts.length > 0 && b.confirmSupersede === true) {
        superseded = await supersedeOverlappingFilings({
          employeeKey: s.employeeKey,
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
        employeeKey: s.employeeKey,
        id: created.id,
        sourcePortal: 'employee',
      });

      res.status(201).json({
        item: created,
        warning: ruleCheck.warning,
        superseded,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to submit leave application.',
      });
    }
  });

  router.post(
    '/leaves/:id/cancel',
    requireEmployeeAuth,
    async (req: EmployeeRequest, res: Response) => {
      try {
        const s = req.employeeSession!;
        const id = parsePositiveInt(String(req.params.id || ''));
        if (!id) {
          res.status(400).json({ error: 'Invalid leave application ID.' });
          return;
        }
        const existing = await getHrLeaveById(id);
        if (!existing || existing.employeeKey !== s.employeeKey) {
          res.status(404).json({ error: 'Leave application not found.' });
          return;
        }
        if (existing.status !== 'Pending') {
          res.status(403).json({
            error: 'Only pending leave applications can be cancelled by the employee.',
          });
          return;
        }
        const updated = await updateHrLeaveStatus(id, { status: 'Cancelled' });
        emitPortalSyncEvent({
          domain: 'leaves',
          action: 'updated',
          employeeKey: s.employeeKey,
          id,
          sourcePortal: 'employee',
        });
        res.json({ item: updated });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to cancel leave application.',
        });
      }
    }
  );

  // ---- Employee Authority to Travel Filings ----
  router.post('/travels', requireEmployeeAuth, async (req: EmployeeRequest, res: Response) => {
    try {
      const s = req.employeeSession!;
      const b = (req.body || {}) as Record<string, unknown>;
      const destination = str(b.destination, 200);
      const purpose = str(b.purpose, 800);
      const startDate = str(b.startDate, 20);
      const endDate = str(b.endDate, 20);
      const todayIso = new Date().toISOString().slice(0, 10);

      if (!destination || !purpose) {
        res.status(400).json({ error: 'Destination and purpose of travel are required.' });
        return;
      }
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
        res.status(400).json({ error: 'Enter valid inclusive departure and return dates.' });
        return;
      }
      if (startDate < todayIso) {
        res.status(400).json({
          error: `Backdated Authority to Travel filing is not allowed (${startDate} is earlier than ${todayIso}).`,
        });
        return;
      }
      const estimatedDays = calculateCalendarDaysInclusive(startDate, endDate);
      if (estimatedDays <= 0 || estimatedDays > 365) {
        res.status(400).json({ error: 'Travel duration must be between 1 and 365 days.' });
        return;
      }

      const conflicts = await findOverlappingFilings({
        employeeKey: s.employeeKey,
        startDate,
        endDate,
      });
      if (conflicts.length > 0 && b.confirmSupersede !== true) {
        res.status(409).json({
          code: 'SUPERSEDE_CONFIRM_REQUIRED',
          error:
            'You already have an active leave, travel, or locator filing covering these dates.',
          conflicts,
        });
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

      const rawExpense = Number(b.estimatedExpense || 0);
      const profile = await getHrPersonnelByKey(s.employeeKey);

      const created = await createHrTravelAuthority({
        employeeKey: s.employeeKey,
        employeeName: profile?.fullName || s.employeeName,
        empNo: profile?.empNo || s.empNo,
        department: profile?.department || s.department || 'JHS',
        positionTitle: profile?.positionTitle || s.positionTitle,
        permanentStation: str(b.permanentStation, 180),
        accompanyingPersonnel: [],
        dateFiled: todayIso,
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
        estimatedExpense: Number.isFinite(rawExpense) && rawExpense >= 0 ? rawExpense : 0,
        itineraryNotes: str(b.itineraryNotes, 1000),
      });

      let superseded: Awaited<ReturnType<typeof supersedeOverlappingFilings>> = [];
      if (conflicts.length > 0 && b.confirmSupersede === true) {
        superseded = await supersedeOverlappingFilings({
          employeeKey: s.employeeKey,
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
        employeeKey: s.employeeKey,
        id: created.id,
        sourcePortal: 'employee',
      });

      res.status(201).json({ item: created, superseded });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to submit travel request.',
      });
    }
  });

  router.post(
    '/travels/:id/cancel',
    requireEmployeeAuth,
    async (req: EmployeeRequest, res: Response) => {
      try {
        const s = req.employeeSession!;
        const id = parsePositiveInt(String(req.params.id || ''));
        if (!id) {
          res.status(400).json({ error: 'Invalid travel authority ID.' });
          return;
        }
        const existing = await getHrTravelById(id);
        if (!existing || existing.employeeKey !== s.employeeKey) {
          res.status(404).json({ error: 'Travel authority not found.' });
          return;
        }
        if (existing.status !== 'Pending') {
          res.status(403).json({
            error: 'Only pending travel requests can be cancelled by the employee.',
          });
          return;
        }
        const updated = await updateHrTravelStatus(id, { status: 'Cancelled' });
        emitPortalSyncEvent({
          domain: 'travels',
          action: 'updated',
          employeeKey: s.employeeKey,
          id,
          sourcePortal: 'employee',
        });
        res.json({ item: updated });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to cancel travel request.',
        });
      }
    }
  );

  router.post('/locators', requireEmployeeAuth, async (req: EmployeeRequest, res: Response) => {
    try {
      const s = req.employeeSession!;
      const b = (req.body || {}) as Record<string, unknown>;
      const locatorDate = str(b.locatorDate, 20);
      const destination = str(b.destination, 240);
      const purpose = str(b.purpose, 600);
      const todayIso = new Date().toISOString().slice(0, 10);

      if (!isValidIsoDate(locatorDate) || !destination || !purpose) {
        res.status(400).json({ error: 'Valid date, destination, and purpose are required.' });
        return;
      }
      if (locatorDate < todayIso) {
        res.status(400).json({
          error: `Backdated Locator Slip filing is not allowed (${locatorDate} is earlier than ${todayIso}).`,
        });
        return;
      }

      const conflicts = await findOverlappingFilings({
        employeeKey: s.employeeKey,
        startDate: locatorDate,
        endDate: locatorDate,
      });
      if (conflicts.length > 0 && b.confirmSupersede !== true) {
        res.status(409).json({
          code: 'SUPERSEDE_CONFIRM_REQUIRED',
          error:
            'You already have an active leave, travel, or locator filing covering this date.',
          conflicts,
        });
        return;
      }

      const rawType = str(b.locatorType, 40);
      const locatorType = (HR_LOCATOR_TYPES as readonly string[]).includes(rawType)
        ? (rawType as HrLocatorType)
        : 'On Official Business';

      const profile = await getHrPersonnelByKey(s.employeeKey);
      const created = await createHrLocatorSlip({
        employeeKey: s.employeeKey,
        employeeName: profile?.fullName || s.employeeName,
        empNo: profile?.empNo || s.empNo,
        department: profile?.department || s.department || 'JHS',
        positionTitle: profile?.positionTitle || s.positionTitle,
        permanentStation: str(b.permanentStation, 180),
        dateFiled: todayIso,
        locatorDate,
        timeRange: str(b.timeRange, 100),
        locatorType,
        destination,
        purpose,
      });

      let superseded: Awaited<ReturnType<typeof supersedeOverlappingFilings>> = [];
      if (conflicts.length > 0 && b.confirmSupersede === true) {
        superseded = await supersedeOverlappingFilings({
          employeeKey: s.employeeKey,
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
        employeeKey: s.employeeKey,
        id: created.id,
        sourcePortal: 'employee',
      });

      res.status(201).json({ item: created, superseded });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to submit locator slip.',
      });
    }
  });

  router.post(
    '/locators/:id/cancel',
    requireEmployeeAuth,
    async (req: EmployeeRequest, res: Response) => {
      try {
        const s = req.employeeSession!;
        const id = parsePositiveInt(String(req.params.id || ''));
        if (!id) {
          res.status(400).json({ error: 'Invalid locator slip ID.' });
          return;
        }
        const existing = await getHrLocatorById(id);
        if (!existing || existing.employeeKey !== s.employeeKey) {
          res.status(404).json({ error: 'Locator slip not found.' });
          return;
        }
        if (existing.status !== 'Pending') {
          res.status(403).json({
            error: 'Only pending locator slips can be cancelled by the employee.',
          });
          return;
        }
        const updated = await updateHrLocatorStatus(id, { status: 'Cancelled' });
        emitPortalSyncEvent({
          domain: 'locators',
          action: 'updated',
          employeeKey: s.employeeKey,
          id,
          sourcePortal: 'employee',
        });
        res.json({ item: updated });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to cancel locator slip.',
        });
      }
    }
  );

  // ---- Employee HR Document / Certificate Requests ----
  router.post(
    '/doc-requests',
    requireEmployeeAuth,
    largeJsonParser,
    async (req: EmployeeRequest, res: Response) => {
      try {
        const s = req.employeeSession!;
        const b = (req.body || {}) as Record<string, unknown>;
        try {
          const rawType = str(b.docType, 100);
          if (!(HR_DOC_REQUEST_TYPES as readonly string[]).includes(rawType)) {
            res.status(400).json({ error: 'Select a valid document request type.' });
            return;
          }
          const docType = rawType as HrDocRequestType;
          const otherDocType = str(b.otherDocType, 200);
          if (docType === 'Others' && !otherDocType) {
            res.status(400).json({ error: 'Specify the requested document name.' });
            return;
          }
          const purpose = str(b.purpose, 800);
          if (!purpose) {
            res.status(400).json({ error: 'State the purpose of your request.' });
            return;
          }
          const firstDayRaw = str(b.firstDayOfService, 20);
          const firstDayOfService = isValidIsoDate(firstDayRaw) ? firstDayRaw : '';

          const rawAtt = typeof b.attachmentDataUrl === 'string' ? b.attachmentDataUrl.trim() : '';
          const attCheck = validateMemoFileDataUrl(rawAtt);
          if (!attCheck.ok) {
            res.status(400).json({ error: attCheck.error || 'Invalid attachment.' });
            return;
          }

          const profile = await getHrPersonnelByKey(s.employeeKey);
          const created = await createHrDocRequest({
            employeeKey: s.employeeKey,
            employeeName: profile?.fullName || s.employeeName,
            empNo: profile?.empNo || s.empNo,
            department: profile?.department || s.department || 'JHS',
            positionTitle: profile?.positionTitle || s.positionTitle,
            docType,
            otherDocType,
            purpose,
            firstDayOfService,
            attachmentFileName: rawAtt ? sanitizeUploadFileName(str(b.attachmentFileName, 140)) : '',
            attachmentMimeType: attCheck.mimeType,
            attachmentSizeBytes: attCheck.approxBytes,
            attachmentDataUrl: rawAtt,
          });
          emitPortalSyncEvent({
            domain: 'doc_requests',
            action: 'created',
            employeeKey: s.employeeKey,
            id: created.id,
            sourcePortal: 'employee',
          });
          res.status(201).json({ item: created });
        } finally {
          b.attachmentDataUrl = undefined;
        }
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to submit document request.',
        });
      }
    }
  );

  router.get(
    '/doc-requests/:id/attachment',
    requireEmployeeAuth,
    async (req: EmployeeRequest, res: Response) => {
      try {
        const s = req.employeeSession!;
        const id = parsePositiveInt(String(req.params.id || ''));
        if (!id) {
          res.status(400).json({ error: 'Invalid request ID.' });
          return;
        }
        const att = await getHrDocRequestAttachment(id);
        if (!att || att.employeeKey !== s.employeeKey || !att.fileDataUrl) {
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
    }
  );

  router.post(
    '/doc-requests/:id/cancel',
    requireEmployeeAuth,
    async (req: EmployeeRequest, res: Response) => {
      try {
        const s = req.employeeSession!;
        const id = parsePositiveInt(String(req.params.id || ''));
        if (!id) {
          res.status(400).json({ error: 'Invalid request ID.' });
          return;
        }
        const existing = await getHrDocRequestById(id);
        if (!existing || existing.employeeKey !== s.employeeKey) {
          res.status(404).json({ error: 'Document request not found.' });
          return;
        }
        if (existing.status !== 'Pending') {
          res.status(403).json({
            error: 'Only pending document requests can be cancelled.',
          });
          return;
        }
        const updated = await updateHrDocRequestStatus(id, { status: 'Cancelled' });
        emitPortalSyncEvent({
          domain: 'doc_requests',
          action: 'updated',
          employeeKey: s.employeeKey,
          id,
          sourcePortal: 'employee',
        });
        res.json({ item: updated });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to cancel document request.',
        });
      }
    }
  );

  // ---- Employee 201 Profile Correction Requests ----
  router.post(
    '/profile-updates',
    requireEmployeeAuth,
    async (req: EmployeeRequest, res: Response) => {
      try {
        const s = req.employeeSession!;
        const b = (req.body || {}) as Record<string, unknown>;
        const rawKey = str(b.fieldKey, 60);
        const fieldDef = HR_PROFILE_UPDATE_FIELDS.find((f) => f.key === rawKey);
        if (!fieldDef) {
          res.status(400).json({ error: 'Select a valid profile field to update.' });
          return;
        }
        const newValue = str(b.newValue, 300);
        if (!newValue) {
          res.status(400).json({ error: 'Enter the requested new value.' });
          return;
        }
        const profile = await getHrPersonnelByKey(s.employeeKey);
        const currentFromProfile =
          profile && fieldDef.key !== 'other'
            ? String(
                (profile as unknown as Record<string, unknown>)[fieldDef.key] ?? ''
              )
            : '';

        const created = await createHrProfileUpdate({
          employeeKey: s.employeeKey,
          employeeName: profile?.fullName || s.employeeName,
          empNo: profile?.empNo || s.empNo,
          fieldKey: fieldDef.key as HrProfileUpdateFieldKey,
          fieldLabel: fieldDef.label,
          currentValue: currentFromProfile || str(b.currentValue, 300),
          newValue,
          remarks: str(b.remarks, 600),
        });
        emitPortalSyncEvent({
          domain: 'profile_updates',
          action: 'created',
          employeeKey: s.employeeKey,
          id: created.id,
          sourcePortal: 'employee',
        });
        res.status(201).json({ item: created });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to submit profile correction.',
        });
      }
    }
  );

  // ---- School Memoranda & Monthly Calendar Files (Read-Only for Signed-In Employees) ----
  router.get('/memos/:id/file', requireEmployeeAuth, async (req: EmployeeRequest, res: Response) => {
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

  router.post(
    '/memos/:id/acknowledge',
    requireEmployeeAuth,
    async (req: EmployeeRequest, res: Response) => {
      try {
        const s = req.employeeSession!;
        const id = parsePositiveInt(String(req.params.id || ''));
        if (!id) {
          res.status(400).json({ error: 'Invalid memo ID.' });
          return;
        }
        const receipt = await acknowledgeHrMemo({
          memoId: id,
          employeeKey: s.employeeKey,
          employeeName: s.employeeName,
          department: s.department,
        });
        emitPortalSyncEvent({
          domain: 'memos',
          action: 'updated',
          employeeKey: s.employeeKey,
          id,
          sourcePortal: 'employee',
        });
        res.json({ ok: true, ...receipt });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to record read confirmation.';
        res.status(message.includes('not found') ? 404 : 500).json({ error: message });
      }
    }
  );

  return router;
}
