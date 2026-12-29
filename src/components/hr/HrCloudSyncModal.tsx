import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CloudDownload,
  Download,
  Globe,
  HardDrive,
  Loader2,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import type { HrSummaryPayload } from '../../types/hr';
import {
  DEFAULT_CLOUD_PORTAL_URL,
  formatSyncSummary,
  type HrSyncCounts,
  type HrSyncSnapshotPayload,
  validateSyncServerUrl,
  validateSyncSnapshotPayload,
} from '../../utils/hrSyncRules';
import {
  exportHrSyncSnapshot,
  importHrSyncSnapshot,
  pullFromRemotePortal,
  testRemotePortalSync,
} from '../../utils/hrClient';

const STORAGE_REMOTE_URL = 'hr_portal_remote_sync_url_v1';

interface HrCloudSyncModalProps {
  open: boolean;
  defaultUsername?: string;
  onClose: () => void;
  onSyncedSnapshot: (snapshot: HrSyncSnapshotPayload, counts: HrSyncCounts) => void;
  onRefreshFromDb: () => Promise<void>;
  onToast: (message: string) => void;
}

type SyncTab = 'cloud' | 'snapshot';

export function HrCloudSyncModal({
  open,
  defaultUsername = '',
  onClose,
  onSyncedSnapshot,
  onRefreshFromDb,
  onToast,
}: HrCloudSyncModalProps) {
  const [tab, setTab] = useState<SyncTab>('cloud');
  const [serverUrl, setServerUrl] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_REMOTE_URL);
      return saved || DEFAULT_CLOUD_PORTAL_URL;
    } catch {
      return DEFAULT_CLOUD_PORTAL_URL;
    }
  });
  const [username, setUsername] = useState(defaultUsername);
  const [password, setPassword] = useState('');
  const [includeFiles, setIncludeFiles] = useState(true);
  const [busy, setBusy] = useState<'test' | 'pull' | 'export' | 'import' | 'switch' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remoteSummary, setRemoteSummary] = useState<{ origin: string; summary: HrSummaryPayload } | null>(null);
  const [lastCounts, setLastCounts] = useState<HrSyncCounts | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const isDesktop = typeof window !== 'undefined' && Boolean(window.desktopApp?.isDesktop);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPassword('');
    if (defaultUsername && !username) setUsername(defaultUsername);
    if (isDesktop && window.desktopApp?.getPortalConfig) {
      void window.desktopApp.getPortalConfig().then((cfg) => {
        if (cfg?.cloudUrl) setServerUrl(cfg.cloudUrl);
      });
    }
  }, [open, defaultUsername, isDesktop]);

  if (!open) return null;

  const rememberUrl = (origin: string) => {
    try {
      localStorage.setItem(STORAGE_REMOTE_URL, origin);
    } catch {
      // Ignore storage errors
    }
  };

  const handleTest = async () => {
    setError(null);
    setRemoteSummary(null);
    const check = validateSyncServerUrl(serverUrl);
    if (!check.ok) {
      setError(check.error || 'Enter a valid HTTPS portal URL.');
      return;
    }
    if (!username.trim() || !password) {
      setError('Enter the hosted portal administrator username and password.');
      return;
    }
    setBusy('test');
    try {
      const res = await testRemotePortalSync({
        serverUrl: check.origin,
        username: username.trim(),
        password,
      });
      rememberUrl(res.origin);
      setServerUrl(res.origin);
      setRemoteSummary({ origin: res.origin, summary: res.summary });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach hosted portal.');
    } finally {
      setBusy(null);
    }
  };

  const handlePull = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLastCounts(null);
    const check = validateSyncServerUrl(serverUrl);
    if (!check.ok) {
      setError(check.error || 'Enter a valid HTTPS portal URL.');
      return;
    }
    if (!username.trim() || !password) {
      setError('Enter the hosted portal administrator username and password.');
      return;
    }
    setBusy('pull');
    try {
      const res = await pullFromRemotePortal({
        serverUrl: check.origin,
        username: username.trim(),
        password,
        includeFiles,
      });
      rememberUrl(check.origin);
      setPassword('');
      setLastCounts(res.counts);
      if (res.counts.persistedToDatabase) {
        await onRefreshFromDb();
        onToast(`Synced from web portal: ${formatSyncSummary(res.counts)}.`);
      } else {
        onSyncedSnapshot(res.snapshot, res.counts);
        onToast(`Loaded offline snapshot from web portal: ${formatSyncSummary(res.counts)}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync from hosted portal.');
    } finally {
      setBusy(null);
    }
  };

  const handleExportSnapshot = async () => {
    setError(null);
    setBusy('export');
    try {
      const snapshot = await exportHrSyncSnapshot();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hr-portal-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onToast('Exported portable HR snapshot file.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export HR snapshot.');
    } finally {
      setBusy(null);
    }
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 40 * 1024 * 1024) {
      setError('Snapshot file exceeds the 40 MB limit.');
      return;
    }
    setBusy('import');
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}')) as unknown;
        const check = validateSyncSnapshotPayload(parsed);
        if (!check.ok || !check.snapshot) {
          setError(check.error || 'Invalid HR snapshot file.');
          return;
        }
        try {
          const res = await importHrSyncSnapshot(check.snapshot);
          setLastCounts(res.counts);
          await onRefreshFromDb();
          onToast(`Imported snapshot: ${formatSyncSummary(res.counts)}.`);
        } catch {
          const counts: HrSyncCounts = {
            personnel: check.snapshot.personnel.length,
            documents: check.snapshot.documents.length,
            filesDownloaded: 0,
            leaves: check.snapshot.leaves.length,
            travels: check.snapshot.travels.length,
            accounts: check.snapshot.accounts.length,
            persistedToDatabase: false,
          };
          setLastCounts(counts);
          onSyncedSnapshot(check.snapshot, counts);
          onToast(`Loaded snapshot into workspace: ${formatSyncSummary(counts)}.`);
        }
      } catch {
        setError('Could not read snapshot file. Choose a valid JSON snapshot exported from this portal.');
      } finally {
        setBusy(null);
      }
    };
    reader.readAsText(file);
  };

  const handleSwitchDesktopToCloud = async () => {
    if (!window.desktopApp?.openPortalMode) return;
    setError(null);
    const check = validateSyncServerUrl(serverUrl);
    if (!check.ok) {
      setError(check.error || 'Enter a valid HTTPS portal URL.');
      return;
    }
    setBusy('switch');
    try {
      const res = await window.desktopApp.openPortalMode({ mode: 'cloud', cloudUrl: check.origin });
      if (!res.ok) {
        setError(res.error || 'Unable to switch desktop window to Live Cloud Portal.');
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hr-cloud-sync-title"
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--app-border)] px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-700 dark:bg-[#1e352d] dark:text-[#7fd4b8]">
              <CloudDownload className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 id="hr-cloud-sync-title" className="text-base font-bold text-[var(--app-ink)]">
                Sync from Web Portal
              </h3>
              <p className="mt-0.5 text-xs text-[var(--app-ink-muted)]">
                Pull employee 201 files, leaves, and travel requests from your hosted browser portal, or exchange an offline snapshot file.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)] hover:text-[var(--app-ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 px-5 pt-2">
          <button
            type="button"
            onClick={() => {
              setTab('cloud');
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-t-lg border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
              tab === 'cloud'
                ? 'border-teal-700 text-teal-800 dark:border-[#7fd4b8] dark:text-[#b7e8d6]'
                : 'border-transparent text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            Pull from Hosted Portal
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('snapshot');
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-t-lg border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
              tab === 'snapshot'
                ? 'border-teal-700 text-teal-800 dark:border-[#7fd4b8] dark:text-[#b7e8d6]'
                : 'border-transparent text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
            }`}
          >
            <HardDrive className="h-3.5 w-3.5" />
            Offline Snapshot File
          </button>
        </div>

        <div className="space-y-4 p-5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {lastCounts && (
            <div className="flex items-start gap-2 rounded-xl border border-teal-200 bg-teal-50/80 px-3.5 py-2.5 text-xs text-teal-900 dark:border-teal-800 dark:bg-[#193028] dark:text-[#b7e8d6]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">
                  {lastCounts.persistedToDatabase
                    ? 'Sync completed and saved to your HR database.'
                    : 'Snapshot loaded into your current workspace.'}
                </div>
                <div className="mt-0.5 opacity-90">{formatSyncSummary(lastCounts)}</div>
              </div>
            </div>
          )}

          {tab === 'cloud' ? (
            <form onSubmit={handlePull} className="space-y-3.5">
              <div>
                <label
                  htmlFor="sync-server-url"
                  className="mb-1 block text-xs font-medium text-[var(--app-ink-secondary)]"
                >
                  Hosted Web Portal URL (HTTPS)
                </label>
                <input
                  id="sync-server-url"
                  type="url"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="https://your-portal.run.app"
                  required
                  className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] px-3 py-2 text-xs text-[var(--app-ink)] outline-none focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="sync-admin-user"
                    className="mb-1 block text-xs font-medium text-[var(--app-ink-secondary)]"
                  >
                    Portal Admin Username
                  </label>
                  <input
                    id="sync-admin-user"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="admin"
                    autoComplete="username"
                    required
                    className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] px-3 py-2 text-xs text-[var(--app-ink)] outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="sync-admin-password"
                    className="mb-1 block text-xs font-medium text-[var(--app-ink-secondary)]"
                  >
                    Portal Admin Password
                  </label>
                  <input
                    id="sync-admin-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Used once, never stored"
                    autoComplete="current-password"
                    required
                    className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] px-3 py-2 text-xs text-[var(--app-ink)] outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[var(--app-ink-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeFiles}
                  onChange={(e) => setIncludeFiles(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-[var(--app-border)] accent-teal-700"
                />
                Include uploaded 201 file scans (PDF / image attachments up to 5 MB each)
              </label>

              {remoteSummary && (
                <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 px-3.5 py-2.5 text-xs text-[var(--app-ink-secondary)]">
                  <div className="font-semibold text-[var(--app-ink)]">
                    Connected to {remoteSummary.origin}
                  </div>
                  <div className="mt-1 tabular-nums">
                    {remoteSummary.summary.personnelCount} personnel ·{' '}
                    {remoteSummary.summary.totalDocuments} 201 docs ·{' '}
                    {remoteSummary.summary.pendingLeaves} pending leaves ·{' '}
                    {remoteSummary.summary.pendingTravels} pending travel
                  </div>
                </div>
              )}

              <p className="text-[11px] text-[var(--app-ink-muted)]">
                Your portal password is only used once over HTTPS to read the latest HR records and immediately signs out afterward.
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {isDesktop && window.desktopApp?.openPortalMode ? (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void handleSwitchDesktopToCloud()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700/30 bg-teal-50/70 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100/70 disabled:opacity-60 dark:border-teal-700/60 dark:bg-[#193028] dark:text-[#b7e8d6]"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    {busy === 'switch' ? 'Switching...' : 'Open Live Cloud in App'}
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void handleTest()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/60 disabled:opacity-60"
                  >
                    {busy === 'test' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                    Test Connection
                  </button>
                  <button
                    type="submit"
                    disabled={busy !== null}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-[#f3faf7] hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
                  >
                    {busy === 'pull' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CloudDownload className="h-3.5 w-3.5" />}
                    {busy === 'pull' ? 'Syncing...' : 'Sync Now'}
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFile}
                className="hidden"
              />
              <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-4">
                <div className="text-xs font-semibold text-[var(--app-ink)]">
                  Export Portable HR Snapshot
                </div>
                <p className="mt-1 text-xs text-[var(--app-ink-muted)]">
                  Downloads personnel records, 201 file metadata, leave applications, travel orders, and employee account mappings as JSON (no passwords or sign-in keys included).
                </p>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleExportSnapshot()}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/60 disabled:opacity-60"
                >
                  {busy === 'export' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  Download Snapshot (.json)
                </button>
              </div>

              <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-4">
                <div className="text-xs font-semibold text-[var(--app-ink)]">
                  Import HR Snapshot File
                </div>
                <p className="mt-1 text-xs text-[var(--app-ink-muted)]">
                  Bring a snapshot exported from your hosted web portal (for example via USB drive) and merge it safely without overwriting newer records.
                </p>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => fileRef.current?.click()}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-[#f3faf7] hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
                >
                  {busy === 'import' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  Choose Snapshot File
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
