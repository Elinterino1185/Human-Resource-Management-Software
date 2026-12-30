/**
 * Wraps browser fetch calls so network drops, closed local desktop ports,
 * and cross-origin hosting auth redirects produce actionable error messages
 * instead of Chromium's bare "Failed to fetch".
 */

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
}

export async function resilientFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (err) {
    if (typeof window === 'undefined') {
      throw err;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error(
        'You appear to be offline. Connect to the internet and try signing in again.'
      );
    }

    if (isLoopbackHost(window.location.hostname)) {
      let localReachable = false;
      try {
        const probe = await fetch('/api/health', { cache: 'no-store' });
        localReachable = probe.ok;
      } catch {
        localReachable = false;
      }

      if (!localReachable) {
        throw new Error(
          `Cannot reach the local HR server at ${window.location.origin}. If you opened this link from the Desktop App, that temporary local address stops working when the Desktop App closes or restarts — reopen the Desktop App or use your hosted HTTPS Web Portal link.`
        );
      }
    } else {
      try {
        const probe = await fetch('/api/health', {
          method: 'GET',
          redirect: 'manual',
          cache: 'no-store',
        });
        if (probe.type === 'opaqueredirect') {
          throw new Error(
            'Your web portal hosting session expired or requires signing in first. Refresh this page to reconnect, then try again.'
          );
        }
      } catch (probeErr) {
        if (
          probeErr instanceof Error &&
          probeErr.message.includes('hosting session expired')
        ) {
          throw probeErr;
        }
      }
    }

    throw new Error(
      'Unable to reach the portal server. Check your internet connection or refresh the page and try again.'
    );
  }
}
