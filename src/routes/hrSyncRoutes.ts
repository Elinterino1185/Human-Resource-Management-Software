import dns from 'node:dns/promises';
import express, { Request, Response } from 'express';
import {
  listHr201Documents,
  listHrEmployeeAccounts,
  listHrLeaveApplications,
  listHrPersonnel,
  listHrTravelAuthorities,
} from '../db/hrService.ts';
import { applySyncSnapshotToDb } from '../db/hrSyncHelpers.ts';
import {
  isPrivateOrLoopbackIp,
  validateSyncServerUrl,
  validateSyncSnapshotPayload,
} from '../utils/hrSyncRules.ts';
import { MAX_201_FILE_BYTES } from '../utils/hrRules.ts';
import { emitPortalSyncEvent } from '../utils/portalSyncBus.ts';
import type {
  Hr201Document,
  HrEmployeeAccount,
  HrLeaveApplication,
  HrPersonnelRecord,
  HrSummaryPayload,
  HrTravelAuthority,
} from '../types/hr.ts';

const SYNC_TIMEOUT_MS = 20_000;
const MAX_DOWNLOAD_FILES = 30;
const MAX_SINGLE_FILE_BYTES = MAX_201_FILE_BYTES;

async function assertPublicHost(origin: string): Promise<void> {
  const parsed = new URL(origin);
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  let addresses: { address: string }[] = [];
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch {
    throw new Error('Could not reach the portal hostname. Check the URL and internet connection.');
  }
  if (!addresses.length) {
    throw new Error('Could not resolve the portal hostname.');
  }
  for (const entry of addresses) {
    if (isPrivateOrLoopbackIp(entry.address)) {
      throw new Error('Portal URL resolved to an internal/private network address and was blocked.');
    }
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = SYNC_TIMEOUT_MS
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      redirect: 'manual',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function loginRemoteAdmin(
  origin: string,
  username: string,
  password: string
): Promise<string> {
  const res = await fetchWithTimeout(`${origin}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  let body: { token?: string; error?: string } = {};
  try {
    body = (await res.json()) as { token?: string; error?: string };
  } catch {
    body = {};
  }
  if (!res.ok || !body.token) {
    throw new Error(
      res.status === 401
        ? 'Invalid administrator username or password on the hosted portal.'
        : body.error || `Remote portal sign-in failed (HTTP ${res.status}).`
    );
  }
  return body.token;
}

async function logoutRemoteAdmin(origin: string, token: string): Promise<void> {
  try {
    await fetchWithTimeout(
      `${origin}/api/auth/logout`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      },
      5000
    );
  } catch {
    // Best-effort remote session cleanup
  }
}

async function fetchRemoteJson<T>(origin: string, path: string, token: string): Promise<T> {
  const res = await fetchWithTimeout(`${origin}${path}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) {
    let errMsg = `Remote request failed (${path}, HTTP ${res.status}).`;
    try {
      const b = (await res.json()) as { error?: string };
      if (b.error) errMsg = b.error;
    } catch {
      // ignore
    }
    throw new Error(errMsg);
  }
  return (await res.json()) as T;
}

function getLocalOriginHint(req: Request): string {
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  const host = req.get('x-forwarded-host') || req.get('host') || '';
  return `${proto}://${host}`.toLowerCase();
}

export function createHrSyncRouter(
  requireAdminAuth: express.RequestHandler,
  largeJsonParser: express.RequestHandler
): express.Router {
  const router = express.Router();
  router.use(requireAdminAuth);

  // Test connection to hosted portal (transient login + summary + logout)
  router.post('/test', async (req: Request, res: Response) => {
    try {
      const b = (req.body || {}) as Record<string, unknown>;
      const urlCheck = validateSyncServerUrl(String(b.serverUrl || ''));
      if (!urlCheck.ok) {
        res.status(400).json({ error: urlCheck.error });
        return;
      }
      if (urlCheck.origin.toLowerCase() === getLocalOriginHint(req)) {
        res.status(400).json({ error: 'You are already viewing this portal directly — no sync is needed.' });
        return;
      }
      const username = String(b.username || '').trim();
      const password = String(b.password || '');
      if (!username || !password) {
        res.status(400).json({ error: 'Enter the hosted portal administrator username and password.' });
        return;
      }
      await assertPublicHost(urlCheck.origin);
      const token = await loginRemoteAdmin(urlCheck.origin, username, password);
      try {
        const summary = await fetchRemoteJson<HrSummaryPayload>(
          urlCheck.origin,
          '/api/hr/summary',
          token
        );
        res.json({ ok: true, origin: urlCheck.origin, summary });
      } finally {
        await logoutRemoteAdmin(urlCheck.origin, token);
      }
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to connect to the hosted portal.',
      });
    }
  });

  // Pull HR data from hosted portal into local Cloud SQL (or return snapshot if DB unavailable)
  router.post('/pull', async (req: Request, res: Response) => {
    try {
      const b = (req.body || {}) as Record<string, unknown>;
      const urlCheck = validateSyncServerUrl(String(b.serverUrl || ''));
      if (!urlCheck.ok) {
        res.status(400).json({ error: urlCheck.error });
        return;
      }
      if (urlCheck.origin.toLowerCase() === getLocalOriginHint(req)) {
        res.status(400).json({ error: 'You are already viewing this portal directly — records are already live.' });
        return;
      }
      const username = String(b.username || '').trim();
      const password = String(b.password || '');
      const includeFiles = b.includeFiles !== false;
      if (!username || !password) {
        res.status(400).json({ error: 'Enter the hosted portal administrator username and password.' });
        return;
      }

      await assertPublicHost(urlCheck.origin);
      const token = await loginRemoteAdmin(urlCheck.origin, username, password);

      let snapshot: {
        schemaVersion: 1;
        exportedAt: string;
        sourceUrl: string;
        personnel: HrPersonnelRecord[];
        documents: (Hr201Document & { fileDataUrl?: string })[];
        leaves: HrLeaveApplication[];
        travels: HrTravelAuthority[];
        accounts: HrEmployeeAccount[];
      };
      let filesDownloaded = 0;

      try {
        const [pRes, dRes, lRes, tRes, aRes] = await Promise.all([
          fetchRemoteJson<{ items: HrPersonnelRecord[] }>(urlCheck.origin, '/api/hr/personnel', token),
          fetchRemoteJson<{ items: Hr201Document[] }>(urlCheck.origin, '/api/hr/documents', token),
          fetchRemoteJson<{ items: HrLeaveApplication[] }>(urlCheck.origin, '/api/hr/leaves', token),
          fetchRemoteJson<{ items: HrTravelAuthority[] }>(urlCheck.origin, '/api/hr/travels', token),
          fetchRemoteJson<{ items: HrEmployeeAccount[] }>(urlCheck.origin, '/api/hr/accounts', token),
        ]);

        const docs: (Hr201Document & { fileDataUrl?: string })[] = Array.isArray(dRes.items)
          ? dRes.items.map((d) => ({ ...d }))
          : [];

        if (includeFiles) {
          for (const doc of docs) {
            if (filesDownloaded >= MAX_DOWNLOAD_FILES) break;
            if (!doc.hasFile || !doc.id) continue;
            if (doc.fileSizeBytes && doc.fileSizeBytes > MAX_SINGLE_FILE_BYTES) continue;
            try {
              const fileRes = await fetchWithTimeout(
                `${urlCheck.origin}/api/hr/documents/${encodeURIComponent(String(doc.id))}/download`,
                {
                  method: 'GET',
                  headers: { Authorization: `Bearer ${token}` },
                  cache: 'no-store',
                }
              );
              if (!fileRes.ok) continue;
              const arrBuf = await fileRes.arrayBuffer();
              if (arrBuf.byteLength === 0 || arrBuf.byteLength > MAX_SINGLE_FILE_BYTES) continue;
              const mime = (fileRes.headers.get('content-type') || doc.mimeType || 'application/pdf').split(';')[0].trim();
              doc.fileDataUrl = `data:${mime};base64,${Buffer.from(arrBuf).toString('base64')}`;
              filesDownloaded += 1;
            } catch {
              // Skip individual scan failures without blocking record sync
            }
          }
        }

        snapshot = {
          schemaVersion: 1,
          exportedAt: new Date().toISOString(),
          sourceUrl: urlCheck.origin,
          personnel: Array.isArray(pRes.items) ? pRes.items : [],
          documents: docs,
          leaves: Array.isArray(lRes.items) ? lRes.items : [],
          travels: Array.isArray(tRes.items) ? tRes.items : [],
          accounts: Array.isArray(aRes.items) ? aRes.items : [],
        };
      } finally {
        await logoutRemoteAdmin(urlCheck.origin, token);
      }

      let persistedToDatabase = false;
      try {
        await applySyncSnapshotToDb(snapshot);
        persistedToDatabase = true;
        emitPortalSyncEvent({ domain: 'all', action: 'synced', sourcePortal: 'admin' });
      } catch (dbErr) {
        console.warn('HR sync could not persist to local database (returning snapshot for offline view):', dbErr);
      }

      res.json({
        ok: true,
        counts: {
          personnel: snapshot.personnel.length,
          documents: snapshot.documents.length,
          filesDownloaded,
          leaves: snapshot.leaves.length,
          travels: snapshot.travels.length,
          accounts: snapshot.accounts.length,
          persistedToDatabase,
        },
        snapshot: {
          ...snapshot,
          // Avoid sending huge base64 scans back to browser unless running offline without DB
          documents: persistedToDatabase
            ? snapshot.documents.map(({ fileDataUrl: _drop, ...meta }) => meta)
            : snapshot.documents,
        },
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to sync from hosted portal.',
      });
    }
  });

  // Export local HR records as a portable snapshot JSON (zero password hashes or secrets)
  router.get('/export', async (_req: Request, res: Response) => {
    try {
      const [personnel, documents, leaves, travels, accounts] = await Promise.all([
        listHrPersonnel(),
        listHr201Documents(),
        listHrLeaveApplications(),
        listHrTravelAuthorities(),
        listHrEmployeeAccounts(),
      ]);
      res.json({
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        personnel,
        documents,
        leaves,
        travels,
        accounts,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to export HR snapshot.',
      });
    }
  });

  // Import a portable snapshot JSON into local Cloud SQL (strictly validated)
  router.post('/import', largeJsonParser, async (req: Request, res: Response) => {
    try {
      const check = validateSyncSnapshotPayload(req.body);
      if (!check.ok || !check.snapshot) {
        res.status(400).json({ error: check.error || 'Invalid snapshot file.' });
        return;
      }
      const counts = await applySyncSnapshotToDb(check.snapshot);
      emitPortalSyncEvent({ domain: 'all', action: 'synced', sourcePortal: 'admin' });
      res.json({
        ok: true,
        counts: {
          personnel: counts.personnelUpserted,
          documents: counts.documentsUpserted,
          filesDownloaded: 0,
          leaves: counts.leavesUpserted,
          travels: counts.travelsUpserted,
          accounts: counts.accountsUpserted,
          persistedToDatabase: true,
        },
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to import HR snapshot.',
      });
    }
  });

  return router;
}
