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
  return readJson<{
    item: HrLeaveApplication | HrTravelAuthority | HrLocatorSlip;
    pendingItems: SchoolHeadPendingItem[];
    pendingCount: number;
  }>(res, 'Unable to save School Head decision.');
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

/**
 * Subscribe to real-time School Head filing notifications via Server-Sent Events (SSE).
 * Uses fetch streaming so the Bearer token never appears in URLs.
 */
export function subscribeSchoolHeadStream(handlers: {
  onFilingEvent: (evt: SchoolHeadFilingEvent) => void;
}): () => void {
  if (typeof window === 'undefined' || !schoolHeadSessionToken) {
    return () => {};
  }

  let closed = false;
  let controller: AbortController | null = null;
  let retryTimer: number | null = null;

  const connect = async () => {
    if (closed || !schoolHeadSessionToken) return;
    controller = new AbortController();
    try {
      const res = await fetch('/api/school-head/events', {
        headers: {
          Authorization: `Bearer ${schoolHeadSessionToken}`,
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!res.ok || !res.body) {
        throw new Error(`SSE status ${res.status}`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!closed) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const chunk of parts) {
          const dataLine = chunk
            .split('\n')
            .find((line) => line.startsWith('data:'));
          if (!dataLine) continue;
          const rawJson = dataLine.slice(5).trim();
          if (!rawJson) continue;
          try {
            const parsed = JSON.parse(rawJson) as SchoolHeadFilingEvent;
            if (parsed.type === 'filing_created' || parsed.type === 'filing_updated') {
              handlers.onFilingEvent(parsed);
            }
          } catch {
            // ignore malformed event chunks
          }
        }
      }
    } catch {
      // Reconnect quietly unless unmounted
    }
    if (!closed && schoolHeadSessionToken) {
      retryTimer = window.setTimeout(() => void connect(), 5000);
    }
  };

  void connect();

  return () => {
    closed = true;
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
    }
    controller?.abort();
  };
}
