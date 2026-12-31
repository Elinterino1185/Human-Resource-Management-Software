import type {
  Hr201Document,
  HrEmployeeAccount,
  HrLeaveApplication,
  HrLocatorSlip,
  HrPersonnelRecord,
  HrTravelAuthority,
} from '../types/hr.ts';

export const DEFAULT_CLOUD_PORTAL_URL =
  'https://human-resource-management-software.onrender.com';

export interface HrSyncSnapshotPayload {
  schemaVersion: 1;
  exportedAt: string;
  sourceUrl?: string;
  personnel: HrPersonnelRecord[];
  documents: (Hr201Document & { fileDataUrl?: string })[];
  leaves: HrLeaveApplication[];
  travels: HrTravelAuthority[];
  locators: HrLocatorSlip[];
  accounts: HrEmployeeAccount[];
}

export interface HrSyncCounts {
  personnel: number;
  documents: number;
  filesDownloaded: number;
  leaves: number;
  travels: number;
  accounts: number;
  persistedToDatabase: boolean;
}

const PRIVATE_HOSTNAME_RE =
  /^(localhost|.*\.localhost|.*\.local|metadata\.google\.internal|metadata\.internal|0\.0\.0\.0|\[?::1\]?|\[?::\]?)$/i;

export function isPrivateOrLoopbackIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function isPrivateOrLoopbackIpv6(ip: string): boolean {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (lower === '::1' || lower === '::' || lower === '0:0:0:0:0:0:0:1') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
  if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true;
  }
  if (lower.startsWith('::ffff:')) {
    const mappedV4 = lower.slice(7);
    if (isPrivateOrLoopbackIpv4(mappedV4)) return true;
  }
  return false;
}

export function isPrivateOrLoopbackIp(ip: string): boolean {
  if (!ip) return true;
  return ip.includes(':') ? isPrivateOrLoopbackIpv6(ip) : isPrivateOrLoopbackIpv4(ip);
}

/**
 * Validates a hosted Cloud Portal URL (HTTPS only, public host, no credentials/query/hash).
 */
export function validateSyncServerUrl(raw: string): {
  ok: boolean;
  origin: string;
  error?: string;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { ok: false, origin: '', error: 'Enter the hosted web portal URL (starting with https://).' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, origin: '', error: 'Enter a valid web portal URL (for example, https://human-resource-management-software.onrender.com).' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, origin: '', error: 'Portal URL must use HTTPS (https://) to protect credentials and employee records.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, origin: '', error: 'Remove any embedded username or password from the URL.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || PRIVATE_HOSTNAME_RE.test(host)) {
    return { ok: false, origin: '', error: 'Localhost or internal network URLs are not allowed for remote portal sync.' };
  }
  if (isPrivateOrLoopbackIp(host)) {
    return { ok: false, origin: '', error: 'Private or loopback IP addresses are not allowed for remote portal sync.' };
  }
  return { ok: true, origin: parsed.origin };
}

function getTimeMs(iso?: string): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function buildDocumentSyncKey(doc: {
  employeeKey: string;
  category: string;
  documentTitle: string;
  documentNumber?: string;
  createdAt?: string;
}): string {
  return [
    doc.employeeKey.trim().toLowerCase(),
    doc.category.trim().toLowerCase(),
    doc.documentTitle.trim().toLowerCase(),
    String(doc.documentNumber || '').trim().toLowerCase(),
    String(doc.createdAt || '').slice(0, 19),
  ].join('|');
}

export function mergePersonnelRecords(
  local: HrPersonnelRecord[],
  remote: HrPersonnelRecord[]
): HrPersonnelRecord[] {
  const map = new Map<string, HrPersonnelRecord>();
  for (const item of local) {
    map.set(item.employeeKey, item);
  }
  for (const item of remote) {
    const existing = map.get(item.employeeKey);
    if (!existing || getTimeMs(item.updatedAt) >= getTimeMs(existing.updatedAt)) {
      map.set(item.employeeKey, item);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export function mergeLeaveRecords(
  local: HrLeaveApplication[],
  remote: HrLeaveApplication[]
): HrLeaveApplication[] {
  const map = new Map<string, HrLeaveApplication>();
  for (const item of local) {
    map.set(item.controlNo, item);
  }
  for (const item of remote) {
    const existing = map.get(item.controlNo);
    if (!existing || getTimeMs(item.updatedAt) >= getTimeMs(existing.updatedAt)) {
      map.set(item.controlNo, item);
    }
  }
  return Array.from(map.values()).sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
}

export function mergeTravelRecords(
  local: HrTravelAuthority[],
  remote: HrTravelAuthority[]
): HrTravelAuthority[] {
  const map = new Map<string, HrTravelAuthority>();
  for (const item of local) {
    map.set(item.controlNo, item);
  }
  for (const item of remote) {
    const existing = map.get(item.controlNo);
    if (!existing || getTimeMs(item.updatedAt) >= getTimeMs(existing.updatedAt)) {
      map.set(item.controlNo, item);
    }
  }
  return Array.from(map.values()).sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
}

export function mergeLocatorRecords(
  local: HrLocatorSlip[],
  remote: HrLocatorSlip[]
): HrLocatorSlip[] {
  const map = new Map<string, HrLocatorSlip>();
  for (const item of local) {
    map.set(item.controlNo, item);
  }
  for (const item of remote) {
    const existing = map.get(item.controlNo);
    if (!existing || getTimeMs(item.updatedAt) >= getTimeMs(existing.updatedAt)) {
      map.set(item.controlNo, item);
    }
  }
  return Array.from(map.values()).sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
}

export function mergeDocumentRecords<T extends Hr201Document>(
  local: T[],
  remote: T[]
): T[] {
  const map = new Map<string, T>();
  for (const item of local) {
    map.set(buildDocumentSyncKey(item), item);
  }
  for (const item of remote) {
    const key = buildDocumentSyncKey(item);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, item);
    } else {
      map.set(key, {
        ...existing,
        ...item,
        hasFile: Boolean(item.hasFile || existing.hasFile),
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
}

export function mergeAccountRecords(
  local: HrEmployeeAccount[],
  remote: HrEmployeeAccount[]
): HrEmployeeAccount[] {
  const map = new Map<string, HrEmployeeAccount>();
  for (const item of local) {
    map.set(item.employeeKey, item);
  }
  for (const item of remote) {
    const existing = map.get(item.employeeKey);
    if (!existing || getTimeMs(item.updatedAt) >= getTimeMs(existing.updatedAt)) {
      map.set(item.employeeKey, item);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.employeeName.localeCompare(b.employeeName));
}

export function validateSyncSnapshotPayload(input: unknown): {
  ok: boolean;
  snapshot?: HrSyncSnapshotPayload;
  error?: string;
} {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'Snapshot file must be a JSON object.' };
  }
  const obj = input as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    return { ok: false, error: 'Unsupported HR sync snapshot version.' };
  }
  const personnel = Array.isArray(obj.personnel) ? obj.personnel : null;
  const documents = Array.isArray(obj.documents) ? obj.documents : null;
  const leaves = Array.isArray(obj.leaves) ? obj.leaves : null;
  const travels = Array.isArray(obj.travels) ? obj.travels : null;
  const locators = Array.isArray(obj.locators) ? obj.locators : [];
  const accounts = Array.isArray(obj.accounts) ? obj.accounts : null;
  if (!personnel || !documents || !leaves || !travels || !accounts) {
    return { ok: false, error: 'Snapshot file is missing required HR record collections.' };
  }
  return {
    ok: true,
    snapshot: {
      schemaVersion: 1,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      sourceUrl: typeof obj.sourceUrl === 'string' ? obj.sourceUrl.slice(0, 300) : undefined,
      personnel: personnel as HrPersonnelRecord[],
      documents: documents as (Hr201Document & { fileDataUrl?: string })[],
      leaves: leaves as HrLeaveApplication[],
      travels: travels as HrTravelAuthority[],
      locators: locators as HrLocatorSlip[],
      accounts: accounts as HrEmployeeAccount[],
    },
  };
}

export function formatSyncSummary(counts: HrSyncCounts): string {
  const parts = [
    `${counts.personnel} personnel`,
    `${counts.documents} 201 docs${counts.filesDownloaded > 0 ? ` (${counts.filesDownloaded} scans)` : ''}`,
    `${counts.leaves} leaves`,
    `${counts.travels} travel orders`,
    `${counts.accounts} accounts`,
  ];
  return parts.join(', ');
}
