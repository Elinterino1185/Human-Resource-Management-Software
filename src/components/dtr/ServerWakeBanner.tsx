import { useEffect, useState } from 'react';
import { Loader2, Server } from 'lucide-react';

interface ServerWakeBannerProps {
  active: boolean;
  onRetry?: () => void;
}

/**
 * Displays a reassuring message when Render Free takes 30–50 seconds
 * to wake up from sleep on the first visit of a session.
 */
export function ServerWakeBanner({ active, onRetry }: ServerWakeBannerProps) {
  const [show, setShow] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!active) {
      setShow(false);
      setElapsed(0);
      return;
    }
    const delayTimer = window.setTimeout(() => setShow(true), 2200);
    const tick = window.setInterval(() => setElapsed((prev) => prev + 1), 1000);
    return () => {
      window.clearTimeout(delayTimer);
      window.clearInterval(tick);
    };
  }, [active]);

  if (!active || !show) return null;

  return (
    <div className="fixed inset-x-0 bottom-5 z-50 mx-auto max-w-md px-4 print:hidden">
      <div className="flex items-start gap-3 rounded-xl border border-teal-700/25 bg-[var(--app-surface)] p-4 text-xs shadow-xl">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-100 text-teal-700 dark:bg-[#1e352d] dark:text-[#7fd4b8]">
          <Server className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 font-semibold text-[var(--app-ink)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-700 dark:text-[#7fd4b8]" />
            Waking up your school server…
          </div>
          <p className="mt-1 leading-relaxed text-[var(--app-ink-secondary)]">
            Free hosting pauses when idle and can take 30–50 seconds to wake up on the first visit ({elapsed}s). Please keep this page open.
          </p>
          {elapsed >= 35 && onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-2 rounded-md border border-[var(--app-border)] px-2.5 py-1 text-[11px] font-semibold text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
            >
              Retry Connection
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
