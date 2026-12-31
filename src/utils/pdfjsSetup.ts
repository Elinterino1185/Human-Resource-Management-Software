import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

const isBrowser =
  typeof window !== 'undefined' && typeof document !== 'undefined';

function getDefaultWorkerUrl(): string {
  return new URL(
    'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
    import.meta.url
  ).href;
}

if (isBrowser) {
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = getDefaultWorkerUrl();
  } catch {
    // Fallback will be resolved lazily inside ensurePdfJsReady
  }
}

export class PdfWorkerInitError extends Error {
  readonly code: 'stale-deploy' | 'network';

  constructor(message: string, code: 'stale-deploy' | 'network') {
    super(message);
    this.name = 'PdfWorkerInitError';
    this.code = code;
  }
}

export function isPdfWorkerInitError(err: unknown): err is PdfWorkerInitError {
  return (
    err instanceof PdfWorkerInitError ||
    (typeof err === 'object' &&
      err !== null &&
      (err as { name?: string }).name === 'PdfWorkerInitError')
  );
}

let cachedBlobWorkerUrl: string | null = null;
let readyPromise: Promise<void> | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWorkerScriptWithRetry(workerUrl: string): Promise<string> {
  const backoffs = [0, 400, 1000];
  let lastError: unknown = null;

  for (let attempt = 0; attempt < backoffs.length; attempt++) {
    if (backoffs[attempt] > 0) {
      await sleep(backoffs[attempt]);
    }
    try {
      const res = await fetch(workerUrl, {
        cache: attempt === 0 ? 'default' : 'reload',
      });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();

      if (res.status === 404 || contentType.includes('text/html')) {
        throw new PdfWorkerInitError(
          'The app was recently updated. Please refresh the page (or restart the desktop app) and upload your DTRs again.',
          'stale-deploy'
        );
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} while loading PDF reader module`);
      }

      const code = await res.text();
      if (!code || code.length < 50_000 || /^\s*</.test(code)) {
        throw new PdfWorkerInitError(
          'The app was recently updated. Please refresh the page (or restart the desktop app) and upload your DTRs again.',
          'stale-deploy'
        );
      }

      return code;
    } catch (err) {
      if (isPdfWorkerInitError(err) && err.code === 'stale-deploy') {
        throw err;
      }
      lastError = err;
    }
  }

  const detail =
    lastError instanceof Error ? lastError.message : String(lastError || 'unknown error');
  throw new PdfWorkerInitError(
    `Could not load the PDF reader (${detail}). Please check your internet connection, refresh the page, and try again.`,
    'network'
  );
}

/**
 * Loads the PDF.js worker script once into an in-memory Blob URL so parallel
 * DTR imports never race against the server or permanently poison pdf.js's
 * internal fake-worker promise cache after a transient network drop.
 */
export async function ensurePdfJsReady(): Promise<void> {
  if (!isBrowser || typeof fetch === 'undefined') return;
  if (cachedBlobWorkerUrl) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = cachedBlobWorkerUrl;
    return;
  }
  if (readyPromise) {
    return readyPromise;
  }

  readyPromise = (async () => {
    const workerUrl = getDefaultWorkerUrl();
    const code = await fetchWorkerScriptWithRetry(workerUrl);

    try {
      const blob = new Blob([code], { type: 'text/javascript' });
      cachedBlobWorkerUrl = URL.createObjectURL(blob);
      pdfjsLib.GlobalWorkerOptions.workerSrc = cachedBlobWorkerUrl;
    } catch {
      // Fallback to direct URL if Blob URLs are unavailable in this runtime
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
    }
  })().catch((err) => {
    // Never cache a failed promise — let the next upload retry cleanly
    readyPromise = null;
    throw err;
  });

  return readyPromise;
}

export { pdfjsLib };
