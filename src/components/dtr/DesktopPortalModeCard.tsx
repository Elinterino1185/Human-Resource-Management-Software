import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Globe, HardDrive, Loader2 } from 'lucide-react';
import { DEFAULT_CLOUD_PORTAL_URL, validateSyncServerUrl } from '../../utils/hrSyncRules';

interface DesktopPortalModeCardProps {
  onToast?: (message: string) => void;
}

export function DesktopPortalModeCard({ onToast }: DesktopPortalModeCardProps) {
  const [mode, setMode] = useState<'local' | 'cloud'>('local');
  const [cloudUrl, setCloudUrl] = useState(DEFAULT_CLOUD_PORTAL_URL);
  const [isViewingCloud, setIsViewingCloud] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!window.desktopApp?.getPortalConfig) return;
    void window.desktopApp.getPortalConfig().then((cfg) => {
      if (!cfg) return;
      setMode(cfg.mode);
      setCloudUrl(cfg.cloudUrl || DEFAULT_CLOUD_PORTAL_URL);
      setIsViewingCloud(Boolean(cfg.isViewingCloud));
    });
  }, []);

  if (typeof window === 'undefined' || !window.desktopApp?.isDesktop || !window.desktopApp.openPortalMode) {
    return null;
  }

  const handleApply = async (targetMode: 'local' | 'cloud') => {
    setNotice(null);
    const check = validateSyncServerUrl(cloudUrl);
    if (targetMode === 'cloud' && !check.ok) {
      setNotice({ type: 'err', text: check.error || 'Enter a valid HTTPS web portal URL.' });
      return;
    }
    setBusy(true);
    try {
      const res = await window.desktopApp!.openPortalMode!({
        mode: targetMode,
        cloudUrl: check.ok ? check.origin : cloudUrl,
      });
      if (!res.ok) {
        setNotice({ type: 'err', text: res.error || 'Unable to switch desktop portal mode.' });
        return;
      }
      setMode(targetMode);
      setNotice({
        type: 'ok',
        text:
          targetMode === 'cloud'
            ? 'Switched desktop app to Live Cloud Portal.'
            : 'Switched desktop app to Local Offline mode.',
      });
      onToast?.(
        targetMode === 'cloud'
          ? 'Desktop app set to Live Cloud Portal.'
          : 'Desktop app set to Local Offline mode.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-700 dark:bg-[#1e352d] dark:text-[#7fd4b8]">
            {isViewingCloud ? <Globe className="h-5 w-5" /> : <HardDrive className="h-5 w-5" />}
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[var(--app-ink)]">
              Desktop Window Portal Mode
            </h3>
            <p className="mt-0.5 text-xs text-[var(--app-ink-muted)]">
              Run this Windows app directly against your live hosted HR portal so employee uploads appear instantly, or keep it in Local Offline mode and pull updates using Sync Portal.
            </p>
          </div>
        </div>
        <div className="inline-flex shrink-0 items-center rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] p-0.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleApply('local')}
            aria-pressed={mode === 'local'}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'local'
                ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-sm'
                : 'text-[var(--app-ink-secondary)] hover:text-[var(--app-ink)]'
            }`}
          >
            <HardDrive className="h-3.5 w-3.5" />
            Local Offline
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleApply('cloud')}
            aria-pressed={mode === 'cloud'}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'cloud'
                ? 'bg-teal-700 text-white dark:bg-teal-600'
                : 'text-[var(--app-ink-secondary)] hover:text-[var(--app-ink)]'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            Live Cloud Portal
          </button>
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label
            htmlFor="desktop-cloud-url"
            className="mb-1 block text-[11px] font-medium text-[var(--app-ink-secondary)]"
          >
            Hosted Web Portal URL (HTTPS)
          </label>
          <input
            id="desktop-cloud-url"
            type="url"
            value={cloudUrl}
            onChange={(e) => setCloudUrl(e.target.value)}
            placeholder="https://human-resource-management-software.onrender.com"
            className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] px-3 py-2 text-xs text-[var(--app-ink)] outline-none focus:border-teal-600"
          />
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleApply(mode)}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/60 disabled:opacity-60"
        >
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Save &amp; Reload Mode
        </button>
      </div>

      {notice && (
        <div
          className={`mt-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
            notice.type === 'ok'
              ? 'border-teal-200 bg-teal-50/80 text-teal-900 dark:border-teal-800 dark:bg-[#193028] dark:text-[#b7e8d6]'
              : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
          }`}
        >
          {notice.type === 'ok' ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}
    </div>
  );
}
