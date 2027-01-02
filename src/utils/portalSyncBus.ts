import type { Request, Response } from 'express';

export type PortalSyncDomain =
  | 'all'
  | 'personnel'
  | 'documents'
  | 'leaves'
  | 'travels'
  | 'locators'
  | 'doc_requests'
  | 'profile_updates'
  | 'memos'
  | 'accounts'
  | 'dtr_workspace';

export type PortalSourceName = 'admin' | 'employee' | 'school_head' | 'system';

export interface PortalSyncEvent {
  type: 'sync_update';
  domain: PortalSyncDomain;
  action: 'created' | 'updated' | 'deleted' | 'bulk' | 'synced';
  employeeKey?: string;
  id?: number | string;
  sourcePortal?: PortalSourceName;
  timestamp: string;
}

export interface PortalHeartbeatEvent {
  type: 'heartbeat';
  timestamp: string;
}

export type PortalSseTarget =
  | { role: 'admin' }
  | { role: 'school_head' }
  | { role: 'employee'; employeeKey: string };

const adminClients = new Set<Response>();
const schoolHeadClients = new Set<Response>();
const employeeClients = new Map<string, Set<Response>>();

const SCHOOL_HEAD_DOMAINS = new Set<PortalSyncDomain>([
  'all',
  'personnel',
  'documents',
  'leaves',
  'travels',
  'locators',
  'doc_requests',
  'profile_updates',
  'memos',
  'dtr_workspace',
]);

function safeWriteChunk(res: Response, chunk: string): boolean {
  try {
    if (res.writableEnded || res.destroyed) return false;
    res.write(chunk);
    return true;
  } catch {
    return false;
  }
}

export function attachPortalSseClient(
  res: Response,
  req: Request,
  target: PortalSseTarget
): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let bucket: Set<Response>;
  if (target.role === 'admin') {
    bucket = adminClients;
  } else if (target.role === 'school_head') {
    bucket = schoolHeadClients;
  } else {
    const key = String(target.employeeKey || '').trim();
    let empSet = employeeClients.get(key);
    if (!empSet) {
      empSet = new Set<Response>();
      employeeClients.set(key, empSet);
    }
    bucket = empSet;
  }

  bucket.add(res);

  const cleanup = () => {
    clearInterval(keepAlive);
    bucket.delete(res);
    if (target.role === 'employee') {
      const key = String(target.employeeKey || '').trim();
      const empSet = employeeClients.get(key);
      if (empSet && empSet.size === 0) {
        employeeClients.delete(key);
      }
    }
  };

  safeWriteChunk(
    res,
    `data: ${JSON.stringify({ type: 'heartbeat', timestamp: new Date().toISOString() } satisfies PortalHeartbeatEvent)}\n\n`
  );

  const keepAlive = setInterval(() => {
    const ok = safeWriteChunk(
      res,
      `data: ${JSON.stringify({ type: 'heartbeat', timestamp: new Date().toISOString() } satisfies PortalHeartbeatEvent)}\n\n`
    );
    if (!ok) cleanup();
  }, 25_000);

  req.on('close', cleanup);
  req.on('error', cleanup);
}

export function broadcastRawToSchoolHeadClients(payload: unknown): void {
  const chunk = `data: ${JSON.stringify(payload)}\n\n`;
  for (const client of Array.from(schoolHeadClients)) {
    if (!safeWriteChunk(client, chunk)) {
      schoolHeadClients.delete(client);
    }
  }
}

export function emitPortalSyncEvent(
  event: Omit<PortalSyncEvent, 'type' | 'timestamp'>
): void {
  const fullEvent: PortalSyncEvent = {
    type: 'sync_update',
    ...event,
    timestamp: new Date().toISOString(),
  };
  const chunk = `data: ${JSON.stringify(fullEvent)}\n\n`;

  for (const client of Array.from(adminClients)) {
    if (!safeWriteChunk(client, chunk)) {
      adminClients.delete(client);
    }
  }

  if (SCHOOL_HEAD_DOMAINS.has(fullEvent.domain)) {
    for (const client of Array.from(schoolHeadClients)) {
      if (!safeWriteChunk(client, chunk)) {
        schoolHeadClients.delete(client);
      }
    }
  }

  const targetEmpKey = String(fullEvent.employeeKey || '').trim();
  if (targetEmpKey) {
    const empSet = employeeClients.get(targetEmpKey);
    if (empSet) {
      for (const client of Array.from(empSet)) {
        if (!safeWriteChunk(client, chunk)) {
          empSet.delete(client);
        }
      }
      if (empSet.size === 0) {
        employeeClients.delete(targetEmpKey);
      }
    }
  } else {
    for (const [empKey, empSet] of Array.from(employeeClients.entries())) {
      for (const client of Array.from(empSet)) {
        if (!safeWriteChunk(client, chunk)) {
          empSet.delete(client);
        }
      }
      if (empSet.size === 0) {
        employeeClients.delete(empKey);
      }
    }
  }
}
