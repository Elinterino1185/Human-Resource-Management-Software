import type {
  Hr201Document,
  HrLeaveApplication,
  HrLocatorSlip,
  HrMemoReadSummary,
  HrProfileUpdateRequest,
  HrTravelAuthority,
  SchoolHeadDashboardPayload,
  SchoolHeadDtrOverviewPayload,
  SchoolHeadPendingItem,
  SchoolHeadRequestKind,
  SchoolHeadSessionInfo,
} from '../types/hr';
import { resilientFetch } from './networkError';
import {
  broadcastPortalSync,
  subscribeAuthenticatedSseStream,
  type PortalBroadcastDomain,
} from './portalBroadcast';

// Keep School Head session tokens strictly in JS memory (never in localStorage/sessionStorage).
let schoolHeadSessionToken = '';

export interface SchoolHeadAuthStatus {
  needsSetup: boolean;
  configuredViaEnv: boolean;
  hasSecurityQuestions: boolean;
  authenticated: boolean;
  username: string;
  displayName: string;
  title: string;
  defaultSignatoryName: string;
  defaultSignatoryTitle: string;
}

export interface SchoolHeadFilingEvent {
  type: 'filing_created' | 'filing_updated' | 'heartbeat';
  kind?: SchoolHeadRequestKind;
  id?: number;
  controlNo?: string;
  employeeName?: string;
  status?: string;
  timestamp: string;
}

export function clearSchoolHeadSessionToken(): void {
  schoolHeadSessionToken = '';
}

export function hasSchoolHeadSessionToken(): boolean {
  return schoolHeadSessionToken.length > 0;
}

async function schoolHeadFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (schoolHeadSessionToken) {
    headers.set('Authorization', `Bearer ${schoolHeadSessionToken}`);
  }
  return resilientFetch(input, { ...init, headers });
}

async function readJson<T>(res: Response, fallback: string): Promise<T> {
  let payload: (T & { error?: string }) | null = null;
  try {
    payload = (await res.json()) as T & { error?: string };
  } catch {
    payload = null;
  }
  if (!res.ok || !payload) {
    throw new Error(payload?.error || fallback);
  }
  return payload;
}

export async function fetchSchoolHeadAuthStatus(): Promise<SchoolHeadAuthStatus> {
  const res = await schoolHeadFetch('/api/school-head/auth/status', { cache: 'no-store' });
  return readJson<SchoolHeadAuthStatus>(res, 'Unable to check School Head portal status.');
}

export async function setupSchoolHeadAccount(input: {
  username: string;
  displayName: string;
  title: string;
  password: string;
  securityQuestions: { question: string; answer: string }[];
}): Promise<SchoolHeadSessionInfo> {
  const res = await resilientFetch('/api/school-head/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ token: string; session: SchoolHeadSessionInfo }>(
    res,
    'Unable to set up School Head account.'
  );
  schoolHeadSessionToken = data.token;
  return data.session;
}

export async function loginSchoolHead(
  username: string,
  password: string
): Promise<SchoolHeadSessionInfo> {
  const res = await resilientFetch('/api/school-head/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = await readJson<{ token: string; session: SchoolHeadSessionInfo }>(
    res,
    'Unable to sign in as School Head.'
  );
  schoolHeadSessionToken = data.token;
  return data.session;
}

export async function logoutSchoolHead(): Promise<void> {
  try {
    if (schoolHeadSessionToken) {
      await schoolHeadFetch('/api/school-head/auth/logout', { method: 'POST' });
    }
  } finally {
    schoolHeadSessionToken = '';
  }
}

export async function fetchSchoolHeadForgotQuestions(
  username: string
): Promise<{ username: string; questions: string[] }> {
  const res = await resilientFetch('/api/school-head/auth/forgot-password/questions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
  });
  return readJson<{ username: string; questions: string[] }>(
    res,
    'Unable to load security questions.'
  );
}

export async function resetSchoolHeadPassword(input: {
  username: string;
  answers: [string, string];
  newPassword: string;
}): Promise<void> {
  const res = await resilientFetch('/api/school-head/auth/forgot-password/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  await readJson<{ ok: boolean }>(res, 'Unable to reset School Head password.');
}

export async function fetchSchoolHeadDashboard(): Promise<SchoolHeadDashboardPayload> {
  const res = await schoolHeadFetch('/api/school-head/dashboard', { cache: 'no-store' });
  return readJson<SchoolHeadDashboardPayload>(res, 'Unable to load School Head portal.');
}

export async function fetchSchoolHeadPending(): Promise<{
  pendingItems: SchoolHeadPendingItem[];
  pendingCount: number;
}> {
  const res = await schoolHeadFetch('/api/school-head/pending', { cache: 'no-store' });
  return readJson<{ pendingItems: SchoolHeadPendingItem[]; pendingCount: number }>(
    res,
    'Unable to load pending approvals.'
  );
}

export async function decideSchoolHeadRequest(input: {
  kind: SchoolHeadRequestKind;
  id: number;
  decision: 'Approved' | 'Disapproved';
  remarks: string;
}): Promise<{
  item: HrLeaveApplication | HrTravelAuthority | HrLocatorSlip;
  pendingItems: SchoolHeadPendingItem[];
  pendingCount: number;
}> {
  const res = await schoolHeadFetch('/api/school-head/decide', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{
    item: HrLeaveApplication | HrTravelAuthority | HrLocatorSlip;
    pendingItems: SchoolHeadPendingItem[];
    pendingCount: number;
  }>(res, 'Unable to save School Head decision.');
  broadcastPortalSync(
    input.kind === 'leave' ? 'leaves' : input.kind === 'travel' ? 'travels' : 'locators',
    data.item.employeeKey
  );
  return data;
}

export async function changeSchoolHeadPassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  const res = await schoolHeadFetch('/api/school-head/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  await readJson<{ ok: boolean }>(res, 'Unable to change School Head password.');
}

export async function verifySchoolHeadDocument(
  id: number,
  verificationStatus: 'Verified' | 'Needs Renewal',
  remarks?: string
): Promise<Hr201Document> {
  const res = await schoolHeadFetch(`/api/school-head/documents/${id}/verify`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ verificationStatus, remarks }),
  });
  const data = await readJson<{ item: Hr201Document }>(
    res,
    'Unable to update document verification status.'
  );
  broadcastPortalSync('documents', data.item.employeeKey);
  return data.item;
}

export async function decideSchoolHeadProfileUpdate(
  id: number,
  input: { status: 'Approved' | 'Disapproved'; reviewerRemarks: string }
): Promise<HrProfileUpdateRequest> {
  const res = await schoolHeadFetch(`/api/school-head/profile-updates/${id}/decision`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ item: HrProfileUpdateRequest }>(
    res,
    'Unable to save profile correction decision.'
  );
  broadcastPortalSync('profile_updates', data.item.employeeKey);
  if (input.status === 'Approved') {
    broadcastPortalSync('personnel', data.item.employeeKey);
  }
  return data.item;
}

async function fetchBlobObjectUrl(
  url: string,
  fallbackError: string
): Promise<{ blobUrl: string; mimeType: string }> {
  const res = await schoolHeadFetch(url, { cache: 'no-store' });
  if (!res.ok) {
    let msg = fallbackError;
    try {
      const payload = (await res.json()) as { error?: string };
      if (payload?.error) msg = payload.error;
    } catch {
      // keep fallback
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const mimeType = blob.type || res.headers.get('Content-Type') || 'application/pdf';
  return { blobUrl: URL.createObjectURL(blob), mimeType };
}

function triggerBrowserDownload(blobUrl: string, fileName: string): void {
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = fileName || 'document';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
}

export async function fetchSchoolHeadDocumentBlobUrl(
  id: number
): Promise<{ blobUrl: string; mimeType: string }> {
  return fetchBlobObjectUrl(
    `/api/school-head/documents/${id}/download?inline=1`,
    'Unable to preview 201 document.'
  );
}

export async function downloadSchoolHeadDocument(id: number, fileName?: string): Promise<void> {
  const { blobUrl } = await fetchBlobObjectUrl(
    `/api/school-head/documents/${id}/download`,
    'Unable to download 201 document.'
  );
  triggerBrowserDownload(blobUrl, fileName || '201-document.pdf');
}

export async function fetchSchoolHeadMemoBlobUrl(
  id: number
): Promise<{ blobUrl: string; mimeType: string }> {
  return fetchBlobObjectUrl(
    `/api/school-head/memos/${id}/file`,
    'Unable to preview school issuance.'
  );
}

export async function downloadSchoolHeadMemoFile(id: number, fileName?: string): Promise<void> {
  const { blobUrl } = await fetchBlobObjectUrl(
    `/api/school-head/memos/${id}/file?download=1`,
    'Unable to download school issuance.'
  );
  triggerBrowserDownload(blobUrl, fileName || 'school-memo.pdf');
}

export async function fetchSchoolHeadMemoReads(id: number): Promise<HrMemoReadSummary> {
  const res = await schoolHeadFetch(`/api/school-head/memos/${id}/reads`, { cache: 'no-store' });
  return readJson<HrMemoReadSummary>(res, 'Unable to load memo read confirmations.');
}

export async function fetchSchoolHeadDtrOverview(
  month: number,
  year: number
): Promise<SchoolHeadDtrOverviewPayload> {
  const res = await schoolHeadFetch(
    `/api/school-head/dtr/summary?month=${encodeURIComponent(String(month))}&year=${encodeURIComponent(String(year))}`,
    { cache: 'no-store' }
  );
  return readJson<SchoolHeadDtrOverviewPayload>(res, 'Unable to load monthly DTR overview.');
}

export async function fetchSchoolHeadDtrFileBlobUrl(
  monthKey: string,
  employeeId: string
): Promise<{ blobUrl: string; mimeType: string }> {
  return fetchBlobObjectUrl(
    `/api/school-head/dtr/file/${encodeURIComponent(monthKey)}/${encodeURIComponent(employeeId)}`,
    'Unable to preview uploaded DTR file.'
  );
}

export async function downloadSchoolHeadDtrFile(
  monthKey: string,
  employeeId: string,
  fileName?: string
): Promise<void> {
  const { blobUrl } = await fetchBlobObjectUrl(
    `/api/school-head/dtr/file/${encodeURIComponent(monthKey)}/${encodeURIComponent(employeeId)}?download=1`,
    'Unable to download uploaded DTR file.'
  );
  triggerBrowserDownload(blobUrl, fileName || `DTR_${monthKey}.pdf`);
}

export interface SchoolHeadSyncEvent {
  type: 'sync_update';
  domain: PortalBroadcastDomain;
  action?: string;
  employeeKey?: string;
  id?: number | string;
  sourcePortal?: string;
  timestamp: string;
}

/**
 * Subscribe to real-time School Head filing notifications and cross-portal updates via SSE.
 * Uses fetch streaming so the Bearer token never appears in URLs.
 */
export function subscribeSchoolHeadStream(handlers: {
  onFilingEvent: (evt: SchoolHeadFilingEvent) => void;
  onSyncEvent?: (evt: SchoolHeadSyncEvent) => void;
}): () => void {
  return subscribeAuthenticatedSseStream<SchoolHeadFilingEvent | SchoolHeadSyncEvent>({
    url: '/api/school-head/events',
    getToken: () => schoolHeadSessionToken,
    retryDelayMs: 5000,
    onEvent: (parsed) => {
      if (parsed.type === 'filing_created' || parsed.type === 'filing_updated') {
        handlers.onFilingEvent(parsed);
      } else if (parsed.type === 'sync_update') {
        handlers.onSyncEvent?.(parsed);
      }
    },
  });
}
