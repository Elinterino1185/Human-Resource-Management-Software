import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Maximize2,
  X,
} from 'lucide-react';
import {
  UploadProgressModal,
  type UploadModalSummary,
} from './UploadProgressModal';

export interface BackgroundUploadJob {
  id: string;
  title: string;
  statusText: string;
  countLabel?: string;
  progressRatio?: number;
  isBusy: boolean;
  summary: UploadModalSummary | null;
  minimized: boolean;
}

export interface BackgroundUploadStartOptions {
  title: string;
  statusText: string;
  countLabel?: string;
  progressRatio?: number;
  startMinimized?: boolean;
}

export interface BackgroundUploadUpdatePatch {
  title?: string;
  statusText?: string;
  countLabel?: string;
  progressRatio?: number;
}

export interface BackgroundUploadHandle {
  id: string;
  update: (patch: BackgroundUploadUpdatePatch) => void;
  finish: (summary: UploadModalSummary) => void;
  dismiss: () => void;
}

interface BackgroundUploadContextValue {
  activeJob: BackgroundUploadJob | null;
  isAnyUploadBusy: boolean;
  startUpload: (opts: BackgroundUploadStartOptions) => BackgroundUploadHandle;
  minimize: () => void;
  restore: () => void;
  dismiss: () => void;
}

const BackgroundUploadContext =
  createContext<BackgroundUploadContextValue | null>(null);

let nextUploadSeq = 1;

export function BackgroundUploadProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [job, setJob] = useState<BackgroundUploadJob | null>(null);
  const jobIdRef = useRef<string | null>(null);

  const isAnyUploadBusy = Boolean(job?.isBusy);

  // Warn before closing/refreshing the tab whenever an upload is running,
  // including when minimized to the background.
  useEffect(() => {
    if (!isAnyUploadBusy) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isAnyUploadBusy]);

  const minimize = useCallback(() => {
    setJob((prev) => (prev ? { ...prev, minimized: true } : prev));
  }, []);

  const restore = useCallback(() => {
    setJob((prev) => (prev ? { ...prev, minimized: false } : prev));
  }, []);

  const dismiss = useCallback(() => {
    setJob((prev) => {
      if (!prev || prev.isBusy) return prev;
      jobIdRef.current = null;
      return null;
    });
  }, []);

  const startUpload = useCallback(
    (opts: BackgroundUploadStartOptions): BackgroundUploadHandle => {
      const id = `upload_${Date.now()}_${nextUploadSeq++}`;
      jobIdRef.current = id;
      setJob({
        id,
        title: opts.title,
        statusText: opts.statusText,
        countLabel: opts.countLabel,
        progressRatio: opts.progressRatio,
        isBusy: true,
        summary: null,
        minimized: Boolean(opts.startMinimized),
      });

      return {
        id,
        update: (patch) => {
          setJob((prev) => {
            if (!prev || prev.id !== id) return prev;
            return {
              ...prev,
              ...(patch.title !== undefined ? { title: patch.title } : {}),
              ...(patch.statusText !== undefined
                ? { statusText: patch.statusText }
                : {}),
              ...(patch.countLabel !== undefined
                ? { countLabel: patch.countLabel }
                : {}),
              ...(patch.progressRatio !== undefined
                ? { progressRatio: patch.progressRatio }
                : {}),
            };
          });
        },
        finish: (summary) => {
          setJob((prev) => {
            if (!prev || prev.id !== id) return prev;
            return {
              ...prev,
              isBusy: false,
              summary,
              progressRatio: 1,
            };
          });
        },
        dismiss: () => {
          setJob((prev) => {
            if (!prev || prev.id !== id) return prev;
            jobIdRef.current = null;
            return null;
          });
        },
      };
    },
    []
  );

  const value = useMemo<BackgroundUploadContextValue>(
    () => ({
      activeJob: job,
      isAnyUploadBusy,
      startUpload,
      minimize,
      restore,
      dismiss,
    }),
    [job, isAnyUploadBusy, startUpload, minimize, restore, dismiss]
  );

  const clampedRatio =
    job && typeof job.progressRatio === 'number'
      ? Math.max(0.05, Math.min(1, job.progressRatio))
      : null;

  return (
    <BackgroundUploadContext.Provider value={value}>
      {children}

      {job && (
        <UploadProgressModal
          open={!job.minimized}
          isBusy={job.isBusy}
          title={job.title}
          statusText={job.statusText}
          progressRatio={job.progressRatio}
          countLabel={job.countLabel}
          summary={job.summary}
          suppressBeforeUnload
          onMinimize={job.isBusy ? minimize : undefined}
          onDismiss={dismiss}
        />
      )}

      {job && job.minimized && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-5 right-5 z-[65] w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl transition-all"
        >
          <div className="flex items-start gap-3 px-3.5 py-3">
            <button
              type="button"
              onClick={restore}
              className="flex min-w-0 flex-1 items-start gap-3 text-left"
              title="Open upload details"
            >
              {job.isBusy ? (
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-100 text-teal-700 dark:bg-[#1e352d] dark:text-[#7fd4b8]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
              ) : job.summary?.type === 'success' ? (
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-100 text-teal-700 dark:bg-[#1e352d] dark:text-[#7fd4b8]">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
              ) : job.summary?.type === 'warning' ? (
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-800 dark:bg-[#2c2516] dark:text-[#e2b45d]">
                  <AlertTriangle className="h-4 w-4" />
                </div>
              ) : (
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-100 text-rose-700 dark:bg-[#311c20] dark:text-[#e58c94]">
                  <AlertCircle className="h-4 w-4" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-bold text-[var(--app-ink)]">
                    {job.isBusy
                      ? job.title
                      : job.summary?.type === 'success'
                      ? 'Upload Complete'
                      : job.summary?.type === 'warning'
                      ? 'Upload Finished with Notes'
                      : 'Upload Interrupted'}
                  </span>
                  {job.isBusy && clampedRatio !== null && (
                    <span className="shrink-0 font-mono text-[11px] font-semibold text-teal-700 tabular-nums dark:text-[#7fd4b8]">
                      {Math.round(clampedRatio * 100)}%
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate text-[11px] text-[var(--app-ink-secondary)]">
                  {job.isBusy
                    ? job.countLabel || job.statusText || 'Processing...'
                    : job.summary?.headline || 'Click to view summary.'}
                </p>
              </div>
            </button>

            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={restore}
                title="Expand upload window"
                aria-label="Expand upload window"
                className="rounded-md p-1 text-[var(--app-ink-muted)] transition-colors hover:bg-[var(--app-surface-muted)] hover:text-[var(--app-ink)]"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
              {!job.isBusy && (
                <button
                  type="button"
                  onClick={dismiss}
                  title="Dismiss"
                  aria-label="Dismiss upload summary"
                  className="rounded-md p-1 text-[var(--app-ink-muted)] transition-colors hover:bg-[var(--app-surface-muted)] hover:text-[var(--app-ink)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {job.isBusy && (
            <div className="h-1 w-full overflow-hidden bg-[var(--app-surface-muted)]">
              {clampedRatio !== null ? (
                <div
                  className="h-full origin-left bg-teal-600 transition-transform duration-300 dark:bg-[#5eb89b]"
                  style={{ transform: `scaleX(${clampedRatio})` }}
                />
              ) : (
                <div className="h-full w-1/2 animate-pulse bg-teal-600 dark:bg-[#5eb89b]" />
              )}
            </div>
          )}

          {!job.isBusy && (
            <div className="flex items-center justify-end gap-2 border-t border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2">
              <button
                type="button"
                onClick={restore}
                className="text-[11px] font-semibold text-teal-700 hover:underline dark:text-[#7fd4b8]"
              >
                View Summary
              </button>
            </div>
          )}
        </div>
      )}
    </BackgroundUploadContext.Provider>
  );
}

export function useBackgroundUpload(): BackgroundUploadContextValue {
  const ctx = useContext(BackgroundUploadContext);
  if (!ctx) {
    throw new Error(
      'useBackgroundUpload must be used inside BackgroundUploadProvider'
    );
  }
  return ctx;
}
