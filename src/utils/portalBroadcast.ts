export type PortalBroadcastDomain =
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

export interface PortalBroadcastMessage {
  domain: PortalBroadcastDomain;
  employeeKey?: string;
  sourceTabId: string;
  timestamp: number;
}

const CHANNEL_NAME = 'tnhs_hr_portal_sync_v1';
const TAB_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

let sharedChannel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return sharedChannel;
}

export function broadcastPortalSync(
  domain: PortalBroadcastDomain,
  employeeKey?: string
): void {
  const ch = getChannel();
  if (!ch) return;
  try {
    const msg: PortalBroadcastMessage = {
      domain,
      employeeKey,
      sourceTabId: TAB_ID,
      timestamp: Date.now(),
    };
    ch.postMessage(msg);
  } catch {
    // ignore BroadcastChannel failures
  }
}

export function subscribePortalBroadcast(
  onMessage: (msg: PortalBroadcastMessage) => void
): () => void {
  const ch = getChannel();
  if (!ch) return () => {};
  const listener = (evt: MessageEvent<PortalBroadcastMessage>) => {
    const payload = evt.data;
    if (!payload || payload.sourceTabId === TAB_ID) return;
    onMessage(payload);
  };
  ch.addEventListener('message', listener);
  return () => {
    ch.removeEventListener('message', listener);
  };
}

/**
 * Subscribe to a Bearer-authenticated Server-Sent Events (SSE) stream without exposing
 * session tokens in URLs or Web Storage.
 */
export function subscribeAuthenticatedSseStream<T>(options: {
  url: string;
  getToken: () => string | null | undefined;
  onEvent: (data: T) => void;
  onUnauthorized?: () => void;
  retryDelayMs?: number;
}): () => void {
  if (typeof window === 'undefined' || !options.getToken()) {
    return () => {};
  }

  let closed = false;
  let controller: AbortController | null = null;
  let retryTimer: number | null = null;
  const retryDelayMs = options.retryDelayMs ?? 4000;

  const connect = async () => {
    const token = options.getToken();
    if (closed || !token) return;
    controller = new AbortController();
    try {
      const res = await fetch(options.url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
        cache: 'no-store',
      });
      if (res.status === 401) {
        closed = true;
        options.onUnauthorized?.();
        return;
      }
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
            const parsed = JSON.parse(rawJson) as T;
            options.onEvent(parsed);
          } catch {
            // ignore malformed chunk
          }
        }
      }
    } catch {
      // Reconnect quietly unless unmounted
    }
    if (!closed && options.getToken()) {
      retryTimer = window.setTimeout(() => void connect(), retryDelayMs);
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
