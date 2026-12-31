import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import {
  getHrLeaveById,
  getHrLocatorById,
  getHrTravelById,
  listHrLeaveApplications,
  listHrLocatorSlips,
  listHrPersonnel,
  listHrTravelAuthorities,
  updateHrLeaveStatus,
  updateHrLocatorStatus,
  updateHrTravelStatus,
} from '../db/hrService.ts';
import {
  formatShortDateRange,
  validateDecisionPayload,
} from '../utils/hrRules.ts';
import type {
  HrLeaveApplication,
  HrLocatorSlip,
  HrTravelAuthority,
  SchoolHeadDashboardPayload,
  SchoolHeadPendingItem,
  SchoolHeadRequestKind,
  SchoolHeadSessionInfo,
  SchoolHeaderInfo,
} from '../types/hr.ts';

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
const sseClients = new Set<Response>();

export function emitSchoolHeadFilingEvent(event: Omit<SchoolHeadFilingBroadcast, 'timestamp'>): void {
  const payload = JSON.stringify({
    ...event,
    timestamp: new Date().toISOString(),
  });
  for (const client of sseClients) {
    try {
      client.write(`data: ${payload}\n\n`);
    } catch {
      sseClients.delete(client);
    }
  }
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

  const loadCred = (): StoredSchoolHeadCredential | null => {
    try {
      if (!fs.existsSync(authFile)) return null;
      const parsed = JSON.parse(fs.readFileSync(authFile, 'utf8')) as StoredSchoolHeadCredential;
      if (!parsed?.username || !parsed?.salt || !parsed?.hash) return null;
      return parsed;
    } catch {
      return null;
    }
  };

  const saveCred = (cred: StoredSchoolHeadCredential): void => {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmpPath = `${authFile}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(cred, null, 2), 'utf8');
    fs.renameSync(tmpPath, authFile);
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
    const stored = loadCred();
    const header = await getSchoolHeader().catch(() => null);
    const token = extractBearer(req);
    const session = token ? schoolHeadSessions.get(token) : undefined;
    const isAuth = Boolean(session && session.expiresAt > Date.now());

    res.json({
      needsSetup: !envCred && !stored,
      configuredViaEnv: Boolean(envCred),
      hasSecurityQuestions: Boolean(stored?.securityQuestions?.length === 2),
      authenticated: isAuth,
      username: isAuth ? session!.username : '',
      displayName: isAuth ? session!.displayName : '',
      title: isAuth ? session!.title : '',
      defaultSignatoryName: stored?.displayName || envCred?.displayName || header?.approvedByName || '',
      defaultSignatoryTitle:
        stored?.title || envCred?.title || header?.approvedByTitle || 'School Principal',
    });
  });

  router.post('/auth/setup', (req: Request, res: Response) => {
    const envCred = getEnvCred();
    if (envCred || loadCred()) {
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
    saveCred(cred);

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
    const stored = loadCred();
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

  router.post('/auth/forgot-password/questions', (req: Request, res: Response) => {
    const stored = loadCred();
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

  router.post('/auth/forgot-password/reset', (req: Request, res: Response) => {
    const stored = loadCred();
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
    saveCred({
      ...stored,
      salt: hashedPw.salt,
      hash: hashedPw.hash,
      updatedAt: new Date().toISOString(),
    });
    res.json({ ok: true });
  });

  router.get('/events', requireSchoolHeadAuth, (req: SchoolHeadRequest, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    sseClients.add(res);
    res.write(`data: ${JSON.stringify({ type: 'heartbeat', timestamp: new Date().toISOString() })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(`data: ${JSON.stringify({ type: 'heartbeat', timestamp: new Date().toISOString() })}\n\n`);
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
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

  router.get('/dashboard', requireSchoolHeadAuth, async (req: SchoolHeadRequest, res: Response) => {
    try {
      const [leaves, travels, locators, personnel, schoolHeader] = await Promise.all([
        listHrLeaveApplications(),
        listHrTravelAuthorities(),
        listHrLocatorSlips(),
        listHrPersonnel(),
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
        .slice(0, 30);

      const { token: _t, expiresAt: _e, ...publicSession } = req.schoolHeadSession!;
      const payload: SchoolHeadDashboardPayload = {
        session: publicSession,
        pendingItems,
        recentHistory,
        leaves,
        travels,
        locators,
        personnel,
        schoolHeader,
        pendingCount: pendingItems.length,
        counts: {
          pendingLeaves: pendingItems.filter((i) => i.kind === 'leave').length,
          pendingTravels: pendingItems.filter((i) => i.kind === 'travel').length,
          pendingLocators: pendingItems.filter((i) => i.kind === 'locator').length,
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

      let updated: HrLeaveApplication | HrTravelAuthority | HrLocatorSlip | null = null;
      if (kind === 'leave') {
        const existing = await getHrLeaveById(id);
        if (!existing) {
          res.status(404).json({ error: 'Leave application not found.' });
          return;
        }
        updated = await updateHrLeaveStatus(id, {
          status: decision,
          approverName,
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
          approverName,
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
          approverName,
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
