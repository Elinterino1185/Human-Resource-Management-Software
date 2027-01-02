import {
  EmployeeMonthlySheet,
  ReportHistorySnapshot,
  SchoolEmployee,
  SchoolSettings,
} from '../types/dtr';
import { authFetch } from './adminAuth';
import { decodeSafeDtrSourceFile } from './dtrFileStore';
import { broadcastPortalSync } from './portalBroadcast';

export interface SqliteDbStats {
  dbEngine: 'sqlite';
  dbFileName: string;
  sizeBytes: number;
  snapshotCount: number;
  monthlyPeriodCount: number;
}

export interface SqliteStatePayload {
  hasData: boolean;
  dbStats: SqliteDbStats;
  employees: SchoolEmployee[] | null;
  settings: Partial<SchoolSettings> | null;
  dataSetStartRow: number | null;
  dataSetEndRow: number | null;
  sheetsByMonth: Record<string, Record<string, EmployeeMonthlySheet>>;
  history: ReportHistorySnapshot[];
}

async function parseResponseJson<T>(res: Response, fallbackError: string): Promise<T> {
  let data: (T & { error?: string }) | null = null;
  try {
    data = (await res.json()) as T & { error?: string };
  } catch {
    data = null;
  }
  if (!res.ok || !data) {
    throw new Error(data?.error || fallbackError);
  }
  return data;
}

export async function fetchSqliteState(): Promise<SqliteStatePayload> {
  const res = await authFetch('/api/db/state', { cache: 'no-store' });
  return parseResponseJson<SqliteStatePayload>(
    res,
    'Could not load payroll database.'
  );
}

export async function syncWorkspaceToSqlite(params: {
  employees?: SchoolEmployee[];
  settings?: SchoolSettings;
  dataSetStartRow?: number;
  dataSetEndRow?: number | null;
}): Promise<SqliteDbStats> {
  const res = await authFetch('/api/db/workspace', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseResponseJson<{ ok: boolean; dbStats: SqliteDbStats }>(
    res,
    'Could not save workspace to SQLite.'
  );
  broadcastPortalSync('dtr_workspace');
  return data.dbStats;
}

function stripSourceDataUrlFromMonth(
  monthSheets: Record<string, EmployeeMonthlySheet>
): Record<string, EmployeeMonthlySheet> {
  const light: Record<string, EmployeeMonthlySheet> = {};
  for (const [empId, sheet] of Object.entries(monthSheets || {})) {
    if (sheet && sheet.sourceFileDataUrl) {
      const { sourceFileDataUrl: _drop, ...rest } = sheet;
      light[empId] = rest;
    } else {
      light[empId] = sheet;
    }
  }
  return light;
}

export async function syncMonthSheetsToSqlite(
  monthKey: string,
  monthSheets: Record<string, EmployeeMonthlySheet>
): Promise<SqliteDbStats> {
  const lightweight = stripSourceDataUrlFromMonth(monthSheets);
  const res = await authFetch('/api/db/sheets', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ monthKey, monthSheets: lightweight }),
  });
  const data = await parseResponseJson<{ ok: boolean; dbStats: SqliteDbStats }>(
    res,
    'Could not save monthly attendance sheets to SQLite.'
  );
  broadcastPortalSync('dtr_workspace');
  return data.dbStats;
}

export async function syncAllSheetsToSqlite(
  sheetsByMonth: Record<string, Record<string, EmployeeMonthlySheet>>
): Promise<SqliteDbStats> {
  const lightweight: Record<string, Record<string, EmployeeMonthlySheet>> = {};
  for (const [mKey, mSheets] of Object.entries(sheetsByMonth || {})) {
    lightweight[mKey] = stripSourceDataUrlFromMonth(mSheets);
  }
  const res = await authFetch('/api/db/sheets', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sheetsByMonth: lightweight }),
  });
  const data = await parseResponseJson<{ ok: boolean; dbStats: SqliteDbStats }>(
    res,
    'Could not sync attendance sheets to SQLite.'
  );
  broadcastPortalSync('dtr_workspace');
  return data.dbStats;
}

export async function saveHistorySnapshotToSqlite(
  snapshot: ReportHistorySnapshot
): Promise<SqliteDbStats> {
  const lightSnapshot: ReportHistorySnapshot = snapshot.monthSheets
    ? {
        ...snapshot,
        monthSheets: stripSourceDataUrlFromMonth(snapshot.monthSheets),
      }
    : snapshot;
  const res = await authFetch('/api/db/history', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ snapshot: lightSnapshot }),
  });
  const data = await parseResponseJson<{ ok: boolean; dbStats: SqliteDbStats }>(
    res,
    'Could not save history snapshot to SQLite.'
  );
  return data.dbStats;
}

export async function deleteHistorySnapshotFromSqlite(
  id: string
): Promise<SqliteDbStats> {
  const res = await authFetch(`/api/db/history/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const data = await parseResponseJson<{ ok: boolean; dbStats: SqliteDbStats }>(
    res,
    'Could not remove history snapshot from SQLite.'
  );
  return data.dbStats;
}

export async function downloadSqliteDatabaseFile(): Promise<void> {
  const res = await authFetch('/api/db/export-file', { cache: 'no-store' });
  if (!res.ok) {
    let message = 'Could not download SQLite database file.';
    try {
      const errData = (await res.json()) as { error?: string };
      if (errData.error) message = errData.error;
    } catch {
      // Ignore parse error
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `payroll-reports-${new Date().toISOString().slice(0, 10)}.db`;
  a.click();
  URL.revokeObjectURL(url);
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export async function fetchSqliteDatabaseBuffer(): Promise<{
  bytes: Uint8Array;
  fileName: string;
}> {
  const res = await authFetch('/api/db/export-file', { cache: 'no-store' });
  if (!res.ok) {
    let message = 'Could not export SQLite database.';
    try {
      const errData = (await res.json()) as { error?: string };
      if (errData.error) message = errData.error;
    } catch {
      // Ignore parse error
    }
    throw new Error(message);
  }
  const buf = await res.arrayBuffer();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  return {
    bytes: new Uint8Array(buf),
    fileName: match?.[1] || 'payroll-reports.db',
  };
}

export async function uploadSqliteDatabaseBase64(
  fileBase64: string
): Promise<SqliteDbStats> {
  const res = await authFetch('/api/db/import-file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileBase64 }),
  });
  const data = await parseResponseJson<{ ok: boolean; dbStats: SqliteDbStats }>(
    res,
    'Could not restore that SQLite database backup.'
  );
  broadcastPortalSync('all');
  return data.dbStats;
}

export async function uploadSqliteDatabaseFile(
  file: File
): Promise<SqliteDbStats> {
  const buf = await file.arrayBuffer();
  const fileBase64 = arrayBufferToBase64(buf);
  return uploadSqliteDatabaseBase64(fileBase64);
}

export function formatDbSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function fetchUploadedDtrSourceKeys(): Promise<string[]> {
  const res = await authFetch('/api/db/dtr-source-files', { cache: 'no-store' });
  const data = await parseResponseJson<{ keys?: string[] }>(
    res,
    'Could not load uploaded DTR file index.'
  );
  return Array.isArray(data.keys) ? data.keys : [];
}

export async function uploadDtrSourceFileToServer(
  fileOrBlob: Blob,
  fileName: string,
  entries: { monthKey: string; employeeId: string; fileName?: string }[]
): Promise<number> {
  if (entries.length === 0) return 0;
  const uploadRes = await authFetch('/api/db/dtr-source-files/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(fileName || 'DTR.pdf'),
    },
    body: fileOrBlob,
  });
  const uploaded = await parseResponseJson<{ uploadToken: string }>(
    uploadRes,
    'Could not upload DTR source file.'
  );
  const linkRes = await authFetch('/api/db/dtr-source-files/link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      uploadToken: uploaded.uploadToken,
      entries,
    }),
  });
  const linked = await parseResponseJson<{ ok: boolean; updated?: number }>(
    linkRes,
    'Could not link DTR source file.'
  );
  broadcastPortalSync('dtr_workspace');
  return Number(linked.updated || entries.length);
}

export async function syncDtrSourceFilesToServer(
  items: { monthKey: string; employeeId: string; fileName: string; dataUrl: string }[]
): Promise<void> {
  if (!Array.isArray(items) || items.length === 0) return;

  const grouped = new Map<
    string,
    {
      fileName: string;
      dataUrl: string;
      entries: { monthKey: string; employeeId: string; fileName: string }[];
    }
  >();

  for (const item of items) {
    if (!item.monthKey || !item.employeeId || !item.dataUrl) continue;
    const fName = item.fileName || 'DTR.pdf';
    const sig = `${fName}::${item.dataUrl.length}::${item.dataUrl.slice(0, 64)}::${item.dataUrl.slice(-32)}`;
    const existing = grouped.get(sig);
    const entry = {
      monthKey: item.monthKey,
      employeeId: item.employeeId,
      fileName: fName,
    };
    if (existing) {
      if (!existing.entries.some((e) => e.monthKey === entry.monthKey && e.employeeId === entry.employeeId)) {
        existing.entries.push(entry);
      }
    } else {
      grouped.set(sig, {
        fileName: fName,
        dataUrl: item.dataUrl,
        entries: [entry],
      });
    }
  }

  for (const group of grouped.values()) {
    const decoded = decodeSafeDtrSourceFile(group.dataUrl);
    if (!decoded) continue;
    const blob = new Blob([decoded.bytes.slice().buffer], { type: decoded.mimeType });
    try {
      await uploadDtrSourceFileToServer(blob, group.fileName, group.entries);
    } catch {
      // Non-fatal background sync: local IndexedDB still holds the file
    }
  }
}
