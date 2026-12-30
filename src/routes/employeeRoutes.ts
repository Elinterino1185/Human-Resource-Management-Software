import express, { NextFunction, Request, Response } from 'express';
import {
  createHr201Document,
  createHrLeaveApplication,
  createHrLocatorSlip,
  createHrTravelAuthority,
  deleteHr201Document,
  findHrPersonnelByEmail,
  getHr201DocumentById,
  getHrEmployeeAccountByGoogleEmail,
  getHrEmployeeAccountByKey,
  getHrEmployeeAccountByLogin,
  getHrLeaveById,
  getHrLocatorById,
  getHrPersonnelByKey,
  getHrTravelById,
  listHr201Documents,
  listHrLeaveApplicationsForEmployee,
  listHrLocatorSlipsForEmployee,
  listHrTravelAuthoritiesForEmployee,
  touchHrEmployeeLastLogin,
  updateHrEmployeePassword,
  updateHrLeaveStatus,
  updateHrLocatorStatus,
  updateHrPersonnelSelfService,
  updateHrTravelStatus,
} from '../db/hrService.ts';
import { emitSchoolHeadFilingEvent } from './schoolHeadRoutes.ts';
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
  HR_LOCATOR_TYPES,
  HR_TRAVEL_FUND_SOURCES,
  HR_TRAVEL_SCOPES,
  HR_TRAVEL_TYPES,
  isValidIsoDate,
  sanitizeUploadFileName,
  validate201FileDataUrl,
} from '../utils/hrRules.ts';
import type {
  EmployeeSessionInfo,
  HrLocatorType,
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
    approvedByName: string;
    approvedByTitle: string;
  }>;
}

export function createEmployeeRouter(
  largeJsonParser: express.RequestHandler,
  getSchoolHeader: SchoolHeaderProvider
): express.Router {
  const router = express.Router();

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
      const [profile, documents, leaveApplications, travelAuthorities, locatorSlips, schoolHeader] =
        await Promise.all([
          getHrPersonnelByKey(s.employeeKey),
          listHr201Documents(s.employeeKey),
          listHrLeaveApplicationsForEmployee(s.employeeKey),
          listHrTravelAuthoritiesForEmployee(s.employeeKey),
          listHrLocatorSlipsForEmployee(s.employeeKey),
          getSchoolHeader(),
        ]);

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
        schoolHeader,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load your employee portal.',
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

        res.status(201).json({ item: created });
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
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to delete document.',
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

      if (!leaveTypeId || !leaveTypeLabel) {
        res.status(400).json({ error: 'Select a leave type.' });
        return;
      }
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
        res.status(400).json({ error: 'Enter valid inclusive start and end dates.' });
        return;
      }

      const workingDays = calculateWorkingDaysInclusive(startDate, endDate);
      if (workingDays <= 0 || workingDays > 365) {
        res.status(400).json({
          error: 'Selected dates must include at least one working weekday (Mon–Fri).',
        });
        return;
      }

      const profile = await getHrPersonnelByKey(s.employeeKey);
      const created = await createHrLeaveApplication({
        employeeKey: s.employeeKey,
        employeeName: profile?.fullName || s.employeeName,
        empNo: profile?.empNo || s.empNo,
        department: profile?.department || s.department || 'JHS',
        positionTitle: profile?.positionTitle || s.positionTitle,
        monthlySalary: 0,
        leaveTypeId,
        leaveTypeLabel,
        withPay: Boolean(b.withPay),
        dateFiled: new Date().toISOString().slice(0, 10),
        startDate,
        endDate,
        workingDays,
        commutation: b.commutation === 'Requested' ? 'Requested' : 'Not Requested',
        locationDetail: str(b.locationDetail, 240),
        reason: str(b.reason, 800),
        creditBalanceAtFiling: 0,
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

      if (!destination || !purpose) {
        res.status(400).json({ error: 'Destination and purpose of travel are required.' });
        return;
      }
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
        res.status(400).json({ error: 'Enter valid inclusive departure and return dates.' });
        return;
      }
      const estimatedDays = calculateCalendarDaysInclusive(startDate, endDate);
      if (estimatedDays <= 0 || estimatedDays > 365) {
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

      const rawExpense = Number(b.estimatedExpense || 0);
      const profile = await getHrPersonnelByKey(s.employeeKey);

      const created = await createHrTravelAuthority({
        employeeKey: s.employeeKey,
        employeeName: profile?.fullName || s.employeeName,
        empNo: profile?.empNo || s.empNo,
        department: profile?.department || s.department || 'JHS',
        positionTitle: profile?.positionTitle || s.positionTitle,
        accompanyingPersonnel: [],
        dateFiled: new Date().toISOString().slice(0, 10),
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
        estimatedExpense: Number.isFinite(rawExpense) && rawExpense >= 0 ? rawExpense : 0,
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
      if (!isValidIsoDate(locatorDate) || !destination || !purpose) {
        res.status(400).json({ error: 'Valid date, destination, and purpose are required.' });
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
        dateFiled: new Date().toISOString().slice(0, 10),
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
        res.json({ item: updated });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to cancel locator slip.',
        });
      }
    }
  );

  return router;
}
