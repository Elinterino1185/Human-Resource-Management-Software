import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import {
  getHr201DocumentFile,
  getHrLeaveById,
  getHrLocatorById,
  getHrSchoolMemoFile,
  getHrTravelById,
  listAllHrMemoReads,
  listHr201Documents,
  listHrDocRequests,
  listHrLeaveApplications,
  listHrLocatorSlips,
  listHrPersonnel,
  listHrProfileUpdates,
  listHrSchoolMemos,
  listHrTravelAuthorities,
  updateHr201DocumentStatus,
  updateHrLeaveStatus,
  updateHrLocatorStatus,
  updateHrProfileUpdateStatus,
  updateHrTravelStatus,
} from '../db/hrService.ts';
import {
  getDtrSourceFileRecord,
  listStoredDtrSourceKeys,
  loadAllSqliteState,
  readSchoolHeadAuthKv,
  writeSchoolHeadAuthKv,
} from '../../serverSqlite.ts';
import { DEFAULT_SCHOOL_SETTINGS } from '../data/schoolData.ts';
import { sendStoredFileResponse } from '../utils/blobHttp.ts';
import { computeEmployeeAttendance, getMonthKey } from '../utils/dtrEngine.ts';
import {
  attachPortalSseClient,
  broadcastRawToSchoolHeadClients,
  emitPortalSyncEvent,
} from '../utils/portalSyncBus.ts';
import {
  formatEmployeeScheduleSummary,
  formatShortDateRange,
  isPrincipalOrSchoolHeadApplicant,
  validate201FileDataUrl,
  validateDecisionPayload,
  validateMemoFileDataUrl,
} from '../utils/hrRules.ts';
import type {
  EmployeeMonthlySheet,
  SchoolEmployee,
  SchoolSettings,
} from '../types/dtr.ts';
import type {
  HrLeaveApplication,
  HrLocatorSlip,
  HrProfileUpdateStatus,
  HrTravelAuthority,
  SchoolHeadDashboardPayload,
  SchoolHeadDtrOverviewPayload,
  SchoolHeadDtrRow,
  SchoolHeadPendingItem,
  SchoolHeadRequestKind,
  SchoolHeadSessionInfo,
  SchoolHeaderInfo,
} from '../types/hr.ts';

const VALID_DOC_VERIFY_STATUSES = new Set<string>(['Verified', 'Needs Renewal']);
const VALID_PROFILE_DECISIONS = new Set<string>(['Approved', 'Disapproved']);
const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 6;
const SCRYPT_KEYLEN = 64;

interface StoredSecurityQuestion {
  question: string;
  salt: string;
  hash: string;
}

interface StoredSchoolHeadCredential {
  username: string;
  displayName: string;
  title: string;
  salt: string;
  hash: string;
  updatedAt: string;
  securityQuestions?: StoredSecurityQuestion[];
}

interface SchoolHeadSessionRecord extends SchoolHeadSessionInfo {
  token: string;
  expiresAt: number;
}

export interface SchoolHeadFilingBroadcast {
  type: 'filing_created' | 'filing_updated';
  kind: SchoolHeadRequestKind;
  id: number;
  controlNo: string;
  employeeName: string;
  status: string;
  timestamp: string;
}

const schoolHeadSessions = new Map<string, SchoolHeadSessionRecord>();
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

export function emitSchoolHeadFilingEvent(event: Omit<SchoolHeadFilingBroadcast, 'timestamp'>): void {
  broadcastRawToSchoolHeadClients({
    ...event,
    timestamp: new Date().toISOString(),
  });
}

function str(val: unknown, maxLen = 400): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function parsePositiveInt(raw: unknown): number | null {
  const s = String(raw ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function extractBearer(req: Request): string {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) return '';
  return authHeader.slice(7).trim();
}

function hashPasswordScrypt(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex ? Buffer.from(saltHex, 'hex') : crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  return { salt: salt.toString('hex'), hash: derived.toString('hex') };
}

function verifyPasswordScrypt(password: string, saltHex: string, expectedHashHex: string): boolean {
  try {
    const { hash } = hashPasswordScrypt(password, saltHex);
    const actual = Buffer.from(hash, 'hex');
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeAnswer(answer: string): string {
  return String(answer || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function cleanupExpiredSessions(): void {
  const now = Date.now();
  for (const [token, rec] of schoolHeadSessions.entries()) {
    if (rec.expiresAt <= now) schoolHeadSessions.delete(token);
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

export function buildPendingItems(
  leaves: HrLeaveApplication[],
  travels: HrTravelAuthority[],
  locators: HrLocatorSlip[]
): SchoolHeadPendingItem[] {
  const items: SchoolHeadPendingItem[] = [];

  for (const l of leaves) {
    if (l.status !== 'Pending' && l.status !== 'Endorsed') continue;
    items.push({
      kind: 'leave',
      id: l.id,
      controlNo: l.controlNo,
      employeeKey: l.employeeKey,
      employeeName: l.employeeName,
      empNo: l.empNo,
      department: l.department,
      positionTitle: l.positionTitle,
      dateFiled: l.dateFiled,
      summary: `${l.leaveTypeLabel} • ${l.workingDays} working day${l.workingDays === 1 ? '' : 's'}${l.withPay ? ' (With Pay)' : ''}`,
      dateLabel: formatShortDateRange(l.startDate, l.endDate),
      startDate: l.startDate,
      endDate: l.endDate,
      status: l.status,
      createdAt: l.createdAt,
      raw: l,
      rawItem: l,
    });
  }

  for (const t of travels) {
    if (t.status !== 'Pending' && t.status !== 'Endorsed') continue;
    items.push({
      kind: 'travel',
      id: t.id,
      controlNo: t.controlNo,
      employeeKey: t.employeeKey,
      employeeName: t.employeeName,
      empNo: t.empNo,
      department: t.department,
      positionTitle: t.positionTitle,
      dateFiled: t.dateFiled,
      summary: `Travel Authority (${t.travelType}) — ${t.destination}`,
      dateLabel: formatShortDateRange(t.startDate, t.endDate),
      startDate: t.startDate,
      endDate: t.endDate,
      status: t.status,
      createdAt: t.createdAt,
      raw: t,
      rawItem: t,
    });
  }

  for (const loc of locators) {
    if (loc.status !== 'Pending' && loc.status !== 'Endorsed') continue;
    items.push({
      kind: 'locator',
      id: loc.id,
      controlNo: loc.controlNo,
      employeeKey: loc.employeeKey,
      employeeName: loc.employeeName,
      empNo: loc.empNo,
      department: loc.department,
      positionTitle: loc.positionTitle,
      dateFiled: loc.dateFiled,
      summary: `Locator Slip (${loc.locatorType}) — ${loc.destination}`,
      dateLabel: `${loc.locatorDate}${loc.timeRange ? ` (${loc.timeRange})` : ''}`,
      startDate: loc.locatorDate,
      endDate: loc.locatorDate,
      status: loc.status,
      createdAt: loc.createdAt,
      raw: loc,
      rawItem: loc,
    });
  }

  items.sort((a, b) => (b.createdAt || b.dateFiled).localeCompare(a.createdAt || a.dateFiled));
  return items;
}

type SchoolHeadRequest = Request & { schoolHeadSession?: SchoolHeadSessionRecord };

export function createSchoolHeadRouter(
  dataDir: string,
  getSchoolHeader: () => Promise<SchoolHeaderInfo>
): express.Router {
  const router = express.Router();
  const authFile = path.join(dataDir, 'school-head-auth.json');
  let kvSynced = false;

  const isValidStoredCred = (val: unknown): val is StoredSchoolHeadCredential => {
    const parsed = val as StoredSchoolHeadCredential | null;
    return Boolean(parsed && typeof parsed.username === 'string' && parsed.username && parsed.salt && parsed.hash);
  };

  const writeAuthFileAtomic = (cred: StoredSchoolHeadCredential): void => {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmpPath = `${authFile}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(cred, null, 2), 'utf8');
    fs.renameSync(tmpPath, authFile);
  };

  const loadCred = async (): Promise<StoredSchoolHeadCredential | null> => {
    let diskCred: StoredSchoolHeadCredential | null = null;
    try {
      if (fs.existsSync(authFile)) {
        const parsed = JSON.parse(fs.readFileSync(authFile, 'utf8'));
        if (isValidStoredCred(parsed)) {
          diskCred = parsed;
        }
      }
    } catch {
      diskCred = null;
    }

    if (diskCred) {
      if (!kvSynced) {
        try {
          const kvExisting = await readSchoolHeadAuthKv<StoredSchoolHeadCredential>();
          if (!isValidStoredCred(kvExisting)) {
            await writeSchoolHeadAuthKv(diskCred);
          }
          kvSynced = true;
        } catch {
          // SQLite backup optional during isolated startup
        }
      }
      return diskCred;
    }

    try {
      const kvCred = await readSchoolHeadAuthKv<StoredSchoolHeadCredential>();
      if (isValidStoredCred(kvCred)) {
        try {
          writeAuthFileAtomic(kvCred);
        } catch {
          // Non-fatal if disk write fails; keep returning SQLite copy
        }
        kvSynced = true;
        return kvCred;
      }
    } catch {
      // SQLite store not ready or unavailable
    }

    return null;
  };

  const saveCred = async (cred: StoredSchoolHeadCredential): Promise<void> => {
    writeAuthFileAtomic(cred);
    try {
      await writeSchoolHeadAuthKv(cred);
      kvSynced = true;
    } catch {
      kvSynced = false;
    }
  };

  const getEnvCred = () => {
    const pw = (process.env.SCHOOL_HEAD_PASSWORD || '').trim();
    if (!pw) return null;
    return {
      username: (process.env.SCHOOL_HEAD_USERNAME || 'principal').trim(),
      password: pw,
      displayName: (process.env.SCHOOL_HEAD_NAME || '').trim(),
      title: (process.env.SCHOOL_HEAD_TITLE || 'School Principal').trim(),
    };
  };

  const requireSchoolHeadAuth = (req: SchoolHeadRequest, res: Response, next: NextFunction): void => {
    cleanupExpiredSessions();
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'School Head sign-in required.' });
      return;
    }
    const session = schoolHeadSessions.get(token);
    if (!session || session.expiresAt <= Date.now()) {
      res.status(401).json({ error: 'Your School Head session has expired. Please sign in again.' });
      return;
    }
    req.schoolHeadSession = session;
    next();
  };

  router.get('/auth/status', async (req: Request, res: Response) => {
    cleanupExpiredSessions();
    const envCred = getEnvCred();
    const stored = await loadCred();
    const header = await getSchoolHeader().catch(() => null);
    const token = extractBearer(req);
    const session = token ? schoolHeadSessions.get(token) : undefined;
    const isAuth = Boolean(session && session.expiresAt > Date.now());

    res.json({
      needsSetup: !envCred && !stored,
      configuredViaEnv: Boolean(envCred),
      hasSecurityQuestions: Boolean(!envCred && stored?.securityQuestions?.length === 2),
      authenticated: isAuth,
      username: isAuth ? session!.username : '',
      displayName: isAuth ? session!.displayName : '',
      title: isAuth ? session!.title : '',
      defaultSignatoryName: envCred?.displayName || stored?.displayName || header?.approvedByName || '',
      defaultSignatoryTitle:
        envCred?.title || stored?.title || header?.approvedByTitle || 'School Principal',
    });
  });

  router.post('/auth/setup', async (req: Request, res: Response) => {
    const envCred = getEnvCred();
    if (envCred || (await loadCred())) {
      res.status(409).json({ error: 'School Head account is already configured.' });
      return;
    }
    const b = (req.body || {}) as Record<string, unknown>;
    const username = str(b.username, 60);
    const displayName = str(b.displayName, 140);
    const title = str(b.title, 120) || 'School Principal';
    const password = String(b.password || '');
    const rawQuestions = b.securityQuestions;

    if (username.length < 3 || !/^[a-zA-Z0-9._-]+$/.test(username)) {
      res.status(400).json({ error: 'Username must be at least 3 letters, numbers, dots, or underscores.' });
      return;
    }
    if (!displayName) {
      res.status(400).json({ error: 'Full name of the School Head is required.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }
    if (!Array.isArray(rawQuestions) || rawQuestions.length !== 2) {
      res.status(400).json({ error: 'Please provide 2 distinct security questions and answers.' });
      return;
    }

    const questions: StoredSecurityQuestion[] = [];
    const seen = new Set<string>();
    for (const q of rawQuestions) {
      const qText = str((q as Record<string, unknown>)?.question, 220);
      const aNorm = normalizeAnswer(str((q as Record<string, unknown>)?.answer, 200));
      if (qText.length < 5 || aNorm.length < 2) {
        res.status(400).json({ error: 'Each security question and answer must be filled in.' });
        return;
      }
      if (seen.has(qText.toLowerCase())) {
        res.status(400).json({ error: 'Please pick 2 different security questions.' });
        return;
      }
      seen.add(qText.toLowerCase());
      const hashedAns = hashPasswordScrypt(aNorm);
      questions.push({ question: qText, salt: hashedAns.salt, hash: hashedAns.hash });
    }

    const hashedPw = hashPasswordScrypt(password);
    const cred: StoredSchoolHeadCredential = {
      username,
      displayName,
      title,
      salt: hashedPw.salt,
      hash: hashedPw.hash,
      updatedAt: new Date().toISOString(),
      securityQuestions: questions,
    };
    await saveCred(cred);

    const token = crypto.randomBytes(32).toString('hex');
    const session: SchoolHeadSessionRecord = {
      token,
      username,
      displayName,
      title,
      role: 'school_head',
      expiresAt: Date.now() + SESSION_TTL_MS,
    };
    schoolHeadSessions.set(token, session);
    const { token: _t, expiresAt: _e, ...publicSession } = session;
    res.status(201).json({ token, session: publicSession });
  });

  router.post('/auth/login', async (req: Request, res: Response) => {
    const ipKey = req.ip || 'local';
    if (!checkRateLimit(ipKey)) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes.' });
      return;
    }

    const b = (req.body || {}) as Record<string, unknown>;
    const username = str(b.username, 60);
    const password = String(b.password || '');
    if (!username || !password) {
      res.status(400).json({ error: 'Username and password are required.' });
      return;
    }

    const envCred = getEnvCred();
    const stored = await loadCred();
    const header = await getSchoolHeader().catch(() => null);

    let matched: SchoolHeadSessionInfo | null = null;
    if (envCred && safeEqualStrings(username.toLowerCase(), envCred.username.toLowerCase())) {
      if (safeEqualStrings(password, envCred.password)) {
        matched = {
          username: envCred.username,
          displayName: envCred.displayName || header?.approvedByName || 'School Head',
          title: envCred.title || header?.approvedByTitle || 'School Principal',
          role: 'school_head',
        };
      }
    } else if (stored && safeEqualStrings(username.toLowerCase(), stored.username.toLowerCase())) {
      if (verifyPasswordScrypt(password, stored.salt, stored.hash)) {
        matched = {
          username: stored.username,
          displayName: stored.displayName || header?.approvedByName || 'School Head',
          title: stored.title || header?.approvedByTitle || 'School Principal',
          role: 'school_head',
        };
      }
    }

    if (!matched) {
      res.status(401).json({ error: 'Invalid School Head username or password.' });
      return;
    }

    clearRateLimit(ipKey);
    const token = crypto.randomBytes(32).toString('hex');
    const session: SchoolHeadSessionRecord = {
      ...matched,
      token,
      expiresAt: Date.now() + SESSION_TTL_MS,
    };
    schoolHeadSessions.set(token, session);
    const { token: _t, expiresAt: _e, ...publicSession } = session;
    res.json({ token, session: publicSession });
  });

  router.post('/auth/logout', (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (token) schoolHeadSessions.delete(token);
    res.json({ ok: true });
  });

  router.post('/auth/forgot-password/questions', async (req: Request, res: Response) => {
    const envCred = getEnvCred();
    if (envCred) {
      res.status(400).json({
        error: 'This School Head account is managed via server environment variables. Update SCHOOL_HEAD_PASSWORD in your host settings to reset it.',
      });
      return;
    }
    const stored = await loadCred();
    if (!stored || !stored.securityQuestions || stored.securityQuestions.length !== 2) {
      res.status(404).json({ error: 'Password recovery is not configured for this School Head account.' });
      return;
    }
    const username = str((req.body as Record<string, unknown>)?.username, 60);
    if (!username || username.toLowerCase() !== stored.username.toLowerCase()) {
      res.status(404).json({ error: 'School Head username not found.' });
      return;
    }
    res.json({
      username: stored.username,
      questions: stored.securityQuestions.map((q) => q.question),
    });
  });

  router.post('/auth/forgot-password/reset', async (req: Request, res: Response) => {
    const envCred = getEnvCred();
    if (envCred) {
      res.status(400).json({
        error: 'This School Head account is managed via server environment variables. Update SCHOOL_HEAD_PASSWORD in your host settings to reset it.',
      });
      return;
    }
    const stored = await loadCred();
    if (!stored || !stored.securityQuestions || stored.securityQuestions.length !== 2) {
      res.status(404).json({ error: 'Password recovery is not configured.' });
      return;
    }
    const b = (req.body || {}) as Record<string, unknown>;
    const username = str(b.username, 60);
    const answers = Array.isArray(b.answers) ? b.answers : [];
    const newPassword = String(b.newPassword || '');

    if (username.toLowerCase() !== stored.username.toLowerCase()) {
      res.status(400).json({ error: 'Invalid School Head username.' });
      return;
    }
    if (answers.length !== 2 || newPassword.length < 8) {
      res.status(400).json({ error: 'Answer both questions and provide a password of at least 8 characters.' });
      return;
    }
    for (let i = 0; i < 2; i += 1) {
      const q = stored.securityQuestions[i];
      if (!verifyPasswordScrypt(normalizeAnswer(String(answers[i] || '')), q.salt, q.hash)) {
        res.status(401).json({ error: 'One or more security answers are incorrect.' });
        return;
      }
    }
    const hashedPw = hashPasswordScrypt(newPassword);
    await saveCred({
      ...stored,
      salt: hashedPw.salt,
      hash: hashedPw.hash,
      updatedAt: new Date().toISOString(),
    });
    res.json({ ok: true });
  });

  router.get('/events', requireSchoolHeadAuth, (req: SchoolHeadRequest, res: Response) => {
    attachPortalSseClient(res, req, { role: 'school_head' });
  });

  router.get('/pending', requireSchoolHeadAuth, async (_req: SchoolHeadRequest, res: Response) => {
    try {
      const [leaves, travels, locators] = await Promise.all([
        listHrLeaveApplications(),
        listHrTravelAuthorities(),
        listHrLocatorSlips(),
      ]);
      const pendingItems = buildPendingItems(leaves, travels, locators);
      res.json({ pendingItems, pendingCount: pendingItems.length });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load pending requests.',
      });
    }
  });

  router.post('/auth/change-password', requireSchoolHeadAuth, async (req: SchoolHeadRequest, res: Response) => {
    const envCred = getEnvCred();
    if (envCred) {
      res.status(400).json({
        error: 'This School Head account is managed via server environment variables. Update SCHOOL_HEAD_PASSWORD in your host settings to change it.',
      });
      return;
    }
    const stored = await loadCred();
    if (!stored) {
      res.status(404).json({ error: 'School Head credential record not found.' });
      return;
    }
    const b = (req.body || {}) as Record<string, unknown>;
    const currentPassword = String(b.currentPassword || '');
    const newPassword = String(b.newPassword || '');
    if (!currentPassword || !verifyPasswordScrypt(currentPassword, stored.salt, stored.hash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }
    if (newPassword === currentPassword) {
      res.status(400).json({ error: 'Choose a new password different from your current password.' });
      return;
    }
    const hashed = hashPasswordScrypt(newPassword);
    await saveCred({
      ...stored,
      salt: hashed.salt,
      hash: hashed.hash,
      updatedAt: new Date().toISOString(),
    });
    res.json({ ok: true });
  });

  router.get('/dashboard', requireSchoolHeadAuth, async (req: SchoolHeadRequest, res: Response) => {
    try {
      const [
        leaves,
        travels,
        locators,
        personnel,
        documents,
        docRequests,
        profileUpdates,
        schoolMemos,
        memoReads,
        schoolHeader,
      ] = await Promise.all([
        listHrLeaveApplications(),
        listHrTravelAuthorities(),
        listHrLocatorSlips(),
        listHrPersonnel(),
        listHr201Documents(),
        listHrDocRequests(),
        listHrProfileUpdates(),
        listHrSchoolMemos(),
        listAllHrMemoReads(),
        getSchoolHeader(),
      ]);

      const pendingItems = buildPendingItems(leaves, travels, locators);
      const recentHistory: SchoolHeadPendingItem[] = [
        ...leaves
          .filter((l) => l.status !== 'Pending' && l.status !== 'Endorsed')
          .map((l) => ({
            kind: 'leave' as const,
            id: l.id,
            controlNo: l.controlNo,
            employeeKey: l.employeeKey,
            employeeName: l.employeeName,
            empNo: l.empNo,
            department: l.department,
            positionTitle: l.positionTitle,
            dateFiled: l.dateFiled,
            summary: l.leaveTypeLabel,
            dateLabel: formatShortDateRange(l.startDate, l.endDate),
            status: l.status,
            createdAt: l.decidedAt || l.updatedAt,
            raw: l,
            rawItem: l,
          })),
        ...travels
          .filter((t) => t.status !== 'Pending' && t.status !== 'Endorsed')
          .map((t) => ({
            kind: 'travel' as const,
            id: t.id,
            controlNo: t.controlNo,
            employeeKey: t.employeeKey,
            employeeName: t.employeeName,
            empNo: t.empNo,
            department: t.department,
            positionTitle: t.positionTitle,
            dateFiled: t.dateFiled,
            summary: t.destination,
            dateLabel: formatShortDateRange(t.startDate, t.endDate),
            status: t.status,
            createdAt: t.decidedAt || t.updatedAt,
            raw: t,
            rawItem: t,
          })),
        ...locators
          .filter((loc) => loc.status !== 'Pending' && loc.status !== 'Endorsed')
          .map((loc) => ({
            kind: 'locator' as const,
            id: loc.id,
            controlNo: loc.controlNo,
            employeeKey: loc.employeeKey,
            employeeName: loc.employeeName,
            empNo: loc.empNo,
            department: loc.department,
            positionTitle: loc.positionTitle,
            dateFiled: loc.dateFiled,
            summary: loc.destination,
            dateLabel: loc.locatorDate,
            status: loc.status,
            createdAt: loc.decidedAt || loc.updatedAt,
            raw: loc,
            rawItem: loc,
          })),
      ]
        .sort((a, b) => (b.createdAt || b.dateFiled).localeCompare(a.createdAt || a.dateFiled))
        .slice(0, 40);

      const pendingProfileUpdates = profileUpdates.filter((u) => u.status === 'Pending').length;
      const pendingDocRequests = docRequests.filter(
        (r) => r.status === 'Pending' || r.status === 'Processing'
      ).length;
      const pendingDocuments = documents.filter((d) => d.verificationStatus === 'Pending').length;

      const { token: _t, expiresAt: _e, ...publicSession } = req.schoolHeadSession!;
      const payload: SchoolHeadDashboardPayload = {
        session: publicSession,
        configuredViaEnv: Boolean(getEnvCred()),
        pendingItems,
        recentHistory,
        leaves,
        travels,
        locators,
        personnel,
        documents,
        docRequests,
        profileUpdates,
        schoolMemos,
        memoReads,
        schoolHeader,
        pendingCount: pendingItems.length,
        counts: {
          pendingLeaves: pendingItems.filter((i) => i.kind === 'leave').length,
          pendingTravels: pendingItems.filter((i) => i.kind === 'travel').length,
          pendingLocators: pendingItems.filter((i) => i.kind === 'locator').length,
          pendingProfileUpdates,
          pendingDocRequests,
          pendingDocuments,
          totalPending: pendingItems.length,
        },
      };
      res.json(payload);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load School Head dashboard.',
      });
    }
  });

  // ---- Read-only 201 / IPCRF streaming & executive verification (no delete) ----
  router.get('/documents/:id/download', requireSchoolHeadAuth, async (req: SchoolHeadRequest, res: Response) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid document ID.' });
        return;
      }
      const doc = await getHr201DocumentFile(id);
      if (!doc || !doc.fileDataUrl) {
        res.status(404).json({ error: 'Attachment file not found.' });
        return;
      }
      sendStoredFileResponse(res, {
        storedRef: doc.fileDataUrl,
        fileName: doc.fileName || 'document',
        mimeType: doc.mimeType,
        inline: String(req.query.inline || '') === '1',
        notFoundMessage: 'Attachment file not found.',
        validateDataUrl: validate201FileDataUrl,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load document attachment.',
      });
    }
  });

  router.patch('/documents/:id/verify', requireSchoolHeadAuth, async (req: SchoolHeadRequest, res: Response) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid document ID.' });
        return;
      }
      const b = (req.body || {}) as Record<string, unknown>;
      const status = str(b.verificationStatus, 40);
      if (!VALID_DOC_VERIFY_STATUSES.has(status)) {
        res.status(400).json({ error: 'Verification status must be Verified or Needs Renewal.' });
        return;
      }
      const updated = await updateHr201DocumentStatus(
        id,
        status as 'Verified' | 'Needs Renewal',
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
        sourcePortal: 'school_head',
      });
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update document verification status.',
      });
    }
  });

  // ---- Executive decision on Employee Profile Correction requests (no delete) ----
  router.patch('/profile-updates/:id/decision', requireSchoolHeadAuth, async (req: SchoolHeadRequest, res: Response) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid profile update ID.' });
        return;
      }
      const b = (req.body || {}) as Record<string, unknown>;
      const status = str(b.status, 30);
      if (!VALID_PROFILE_DECISIONS.has(status)) {
        res.status(400).json({ error: 'Decision must be Approved or Disapproved.' });
        return;
      }
      const remarks = str(b.reviewerRemarks, 600);
      if (status === 'Disapproved' && remarks.length < 3) {
        res.status(400).json({ error: 'Please provide a brief reason when disapproving a correction request.' });
        return;
      }
      const session = req.schoolHeadSession!;
      const reviewedBy = session.displayName || 'School Head';
      const updated = await updateHrProfileUpdateStatus(id, {
        status: status as HrProfileUpdateStatus,
        reviewedBy,
        reviewerRemarks: remarks,
        applyToProfile: status === 'Approved',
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
        sourcePortal: 'school_head',
      });
      if (status === 'Approved') {
        emitPortalSyncEvent({
          domain: 'personnel',
          action: 'updated',
          employeeKey: updated.employeeKey,
          sourcePortal: 'school_head',
        });
      }
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save profile correction decision.',
      });
    }
  });

  // ---- Read-only School Memos & Calendars PDF streaming + read acknowledgments ----
  router.get('/memos/:id/file', requireSchoolHeadAuth, async (req: SchoolHeadRequest, res: Response) => {
    try {
      const id = parsePositiveInt(req.params.id);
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
        inline: String(req.query.download || '') !== '1',
        notFoundMessage: 'Memorandum file not found.',
        validateDataUrl: validateMemoFileDataUrl,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load school memorandum.',
      });
    }
  });

  router.get('/memos/:id/reads', requireSchoolHeadAuth, async (req: SchoolHeadRequest, res: Response) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid memo ID.' });
        return;
      }
      const allReads = await listAllHrMemoReads();
      const readers = allReads.filter((r) => r.memoId === id);
      res.json({ memoId: id, count: readers.length, readers });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load memo read confirmations.',
      });
    }
  });

  // ---- Read-only School-Wide Monthly DTR Summary & exact uploaded PDF streaming ----
  router.get('/dtr/summary', requireSchoolHeadAuth, async (req: SchoolHeadRequest, res: Response) => {
    try {
      const now = new Date();
      const rawMonth = Number(req.query.month);
      const rawYear = Number(req.query.year);
      const month = Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12
        ? rawMonth
        : now.getMonth() + 1;
      const year = Number.isInteger(rawYear) && rawYear >= 2000 && rawYear <= 2100
        ? rawYear
        : now.getFullYear();
      const monthKey = getMonthKey(year, month);

      const [state, storedSourceKeys] = await Promise.all([
        loadAllSqliteState(),
        listStoredDtrSourceKeys(),
      ]);
      const employees = Array.isArray(state.employees)
        ? (state.employees as SchoolEmployee[])
        : [];
      const settings: SchoolSettings = {
        ...DEFAULT_SCHOOL_SETTINGS,
        ...((state.settings || {}) as Partial<SchoolSettings>),
        holidaysByMonth:
          ((state.settings as Partial<SchoolSettings> | null)?.holidaysByMonth) || {},
      };
      const sheetsByMonth = (state.sheetsByMonth || {}) as Record<
        string,
        Record<string, EmployeeMonthlySheet>
      >;
      const sourceKeySet = new Set(storedSourceKeys);

      const rows: SchoolHeadDtrRow[] = await Promise.all(
        employees
          .slice()
          .sort((a, b) => a.name.localeCompare(b.name))
          .map(async (emp) => {
            const sheet = sheetsByMonth[monthKey]?.[emp.id];
            const summary = computeEmployeeAttendance(
              emp,
              sheet,
              month,
              year,
              settings,
              sheetsByMonth
            );
            // Strip any legacy inline sourceFileDataUrl before returning JSON
            const { sourceFileDataUrl: _omit, ...safeSummary } = summary;
            const hasKey = sourceKeySet.has(`${monthKey}::${emp.id}`);
            const uploaded = hasKey ? await getDtrSourceFileRecord(monthKey, emp.id) : null;
            const presentDays = safeSummary.days.filter(
              (d) =>
                d.status === 'full_present' ||
                d.status === 'late_or_ut' ||
                d.status === 'half_day_absent'
            ).length;
            return {
              employeeId: emp.id,
              empNo: emp.empNo || '',
              employeeName: emp.name,
              department: emp.department,
              positionTitle: emp.positionTitle || '',
              scheduleSummary: formatEmployeeScheduleSummary(emp),
              hasUploadedFile: Boolean(uploaded),
              uploadedFileName: uploaded?.fileName,
              uploadedFileMimeType: uploaded?.mimeType,
              presentDays,
              absentDays: safeSummary.totalAbsentDaysCount,
              lateMinutes: safeSummary.totalLateMins,
              undertimeMinutes: safeSummary.totalUtMins,
              incompleteDays: safeSummary.incompleteDates.length,
              form7Total: safeSummary.form7DyHrMi,
              estimatedDeduction: safeSummary.estimatedSalaryDeduction,
              summary: safeSummary,
            };
          })
      );

      const payload: SchoolHeadDtrOverviewPayload = {
        month,
        year,
        monthKey,
        staffCount: rows.length,
        dtrsWithLogs: rows.filter((r) => r.summary.hasAnyDtrLog).length,
        uploadedPdfCount: rows.filter((r) => r.hasUploadedFile).length,
        totalAbsentDays: rows.reduce((sum, r) => sum + r.absentDays, 0),
        totalEstimatedDeduction: rows.reduce((sum, r) => sum + r.estimatedDeduction, 0),
        rows,
      };
      res.json(payload);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load monthly DTR overview.',
      });
    }
  });

  router.get('/dtr/file/:monthKey/:employeeId', requireSchoolHeadAuth, async (req: SchoolHeadRequest, res: Response) => {
    try {
      const monthKey = str(req.params.monthKey, 10);
      const employeeId = str(req.params.employeeId, 160);
      if (!MONTH_KEY_RE.test(monthKey) || !employeeId || employeeId.includes('..') || employeeId.includes('/')) {
        res.status(400).json({ error: 'Invalid DTR period or employee ID.' });
        return;
      }
      const sourceRecord = await getDtrSourceFileRecord(monthKey, employeeId);
      if (!sourceRecord) {
        res.status(404).json({ error: 'No uploaded DTR file is stored for this employee and month.' });
        return;
      }
      sendStoredFileResponse(res, {
        storedRef: sourceRecord.blobRef,
        fileName: sourceRecord.fileName || 'DTR.pdf',
        mimeType: sourceRecord.mimeType || 'application/pdf',
        inline: String(req.query.download || '') !== '1',
        notFoundMessage: 'No uploaded DTR file is stored for this employee and month.',
        validateDataUrl: validateMemoFileDataUrl,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load uploaded DTR file.',
      });
    }
  });

  router.post('/decide', requireSchoolHeadAuth, async (req: SchoolHeadRequest, res: Response) => {
    try {
      const b = (req.body || {}) as Record<string, unknown>;
      const kind = str(b.kind, 20) as SchoolHeadRequestKind;
      const id = parsePositiveInt(b.id);
      if ((kind !== 'leave' && kind !== 'travel' && kind !== 'locator') || !id) {
        res.status(400).json({ error: 'Valid request kind and ID are required.' });
        return;
      }
      const decision = str(b.decision, 30);
      if (decision !== 'Approved' && decision !== 'Disapproved') {
        res.status(400).json({ error: 'Decision must be Approved or Disapproved.' });
        return;
      }
      const remarksCheck = validateDecisionPayload(decision, str(b.remarks, 600));
      if (!remarksCheck.ok) {
        res.status(400).json({ error: remarksCheck.error });
        return;
      }

      const schoolHeader = await getSchoolHeader().catch(() => null);
      const session = req.schoolHeadSession!;
      const approverName =
        session.displayName && session.displayName !== 'School Head'
          ? session.displayName
          : schoolHeader?.approvedByName || session.displayName || 'School Head';

      const resolveDecisionApproverName = (
        itemKind: 'leave' | 'travel' | 'locator',
        item: { positionTitle?: string; employeeName?: string }
      ): string => {
        const principalFiling = isPrincipalOrSchoolHeadApplicant(
          item,
          schoolHeader || undefined
        );
        if (!principalFiling) return approverName;
        const actingIsPrincipal = isPrincipalOrSchoolHeadApplicant(
          { employeeName: approverName, positionTitle: session.title },
          schoolHeader || undefined
        );
        if (!actingIsPrincipal) return approverName;
        if (itemKind === 'locator') return schoolHeader?.psdsName || '';
        return schoolHeader?.approvedByName || '';
      };

      let updated: HrLeaveApplication | HrTravelAuthority | HrLocatorSlip | null = null;
      if (kind === 'leave') {
        const existing = await getHrLeaveById(id);
        if (!existing) {
          res.status(404).json({ error: 'Leave application not found.' });
          return;
        }
        updated = await updateHrLeaveStatus(id, {
          status: decision,
          approverName: resolveDecisionApproverName('leave', existing),
          approverRemarks: remarksCheck.remarks || '',
        });
      } else if (kind === 'travel') {
        const existing = await getHrTravelById(id);
        if (!existing) {
          res.status(404).json({ error: 'Travel authority not found.' });
          return;
        }
        updated = await updateHrTravelStatus(id, {
          status: decision,
          approverName: resolveDecisionApproverName('travel', existing),
          approverRemarks: remarksCheck.remarks || '',
        });
      } else {
        const existing = await getHrLocatorById(id);
        if (!existing) {
          res.status(404).json({ error: 'Locator slip not found.' });
          return;
        }
        updated = await updateHrLocatorStatus(id, {
          status: decision,
          approverName: resolveDecisionApproverName('locator', existing),
          approverRemarks: remarksCheck.remarks || '',
        });
      }

      if (!updated) {
        res.status(404).json({ error: 'Request could not be updated.' });
        return;
      }

      emitSchoolHeadFilingEvent({
        type: 'filing_updated',
        kind,
        id: updated.id,
        controlNo: updated.controlNo,
        employeeName: updated.employeeName,
        status: updated.status,
      });
      emitPortalSyncEvent({
        domain: kind === 'leave' ? 'leaves' : kind === 'travel' ? 'travels' : 'locators',
        action: 'updated',
        employeeKey: updated.employeeKey,
        id: updated.id,
        sourcePortal: 'school_head',
      });

      const [leaves, travels, locators] = await Promise.all([
        listHrLeaveApplications(),
        listHrTravelAuthorities(),
        listHrLocatorSlips(),
      ]);
      const pendingItems = buildPendingItems(leaves, travels, locators);
      res.json({
        item: updated,
        pendingItems,
        pendingCount: pendingItems.length,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save decision.',
      });
    }
  });

  return router;
}
