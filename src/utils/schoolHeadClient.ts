import type {
  HrLeaveApplication,
  HrLocatorSlip,
  HrTravelAuthority,
  SchoolHeadDashboardPayload,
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
