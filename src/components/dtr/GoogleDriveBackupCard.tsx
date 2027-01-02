import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CloudUpload,
  FolderOpen,
  HardDrive,
  Loader2,
  LogOut,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { formatDbSize, type SqliteDbStats } from '../../utils/sqliteClient';
import {
  connectGoogleDrive,
  deleteGoogleDriveBackup,
  disconnectGoogleDrive,
  DRIVE_BACKUP_FOLDER_NAME,
  formatFriendlyDriveError,
  getGoogleDriveConnection,
  listGoogleDriveBackups,
  restoreSqliteBackupFromGoogleDrive,
  saveSqliteBackupToGoogleDrive,
  subscribeGoogleDriveConnection,
  type DriveBackupItem,
} from '../../utils/googleDriveBackup';

interface GoogleDriveBackupCardProps {
  schoolName: string;
  schoolId: string;
  dbStats?: SqliteDbStats | null;
  effectiveOnline?: boolean;
  onBackupRestored?: (stats: SqliteDbStats, backup: DriveBackupItem) => Promise<void> | void;
}

function formatBackupDate(iso: string): string {
  if (!iso) return 'Just now';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function GoogleIcon() {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="h-4 w-4 shrink-0"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
      <path fill="none" d="M0 0h48v48H0z" />
    </svg>
  );
}

export function GoogleDriveBackupCard({
  schoolName,
  schoolId,
  dbStats,
  effectiveOnline = true,
  onBackupRestored,
}: GoogleDriveBackupCardProps) {
  const [conn, setConn] = useState(() => getGoogleDriveConnection());
  const [backups, setBackups] = useState<DriveBackupItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [progressText, setProgressText] = useState('');
  const [notice, setNotice] = useState<{
    type: 'ok' | 'warn' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    return subscribeGoogleDriveConnection(() => {
      setConn(getGoogleDriveConnection());
    });
  }, []);

  const refreshBackups = useCallback(async () => {
    if (!getGoogleDriveConnection().connected || !effectiveOnline) return;
    setLoadingList(true);
    try {
      const items = await listGoogleDriveBackups();
      setBackups(items);
    } catch (err) {
      setNotice({
        type: 'err',
        text: formatFriendlyDriveError(err),
      });
    } finally {
      setLoadingList(false);
    }
  }, [effectiveOnline]);

  useEffect(() => {
    if (conn.connected && effectiveOnline) {
      void refreshBackups();
    } else if (!conn.connected) {
      setBackups([]);
    }
  }, [conn.connected, effectiveOnline, refreshBackups]);

  const handleSignIn = async () => {
    setSigningIn(true);
    setNotice(null);
    try {
      const next = await connectGoogleDrive();
      setConn(next);
      setNotice({
        type: 'ok',
        text: `Connected to Google Drive as ${next.email || 'your Google account'}. Backups are stored privately inside "${DRIVE_BACKUP_FOLDER_NAME}".`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: formatFriendlyDriveError(err),
      });
    } finally {
      setSigningIn(false);
    }
  };

  const handleDisconnect = () => {
    disconnectGoogleDrive();
    setBackups([]);
    setConfirmRestoreId(null);
    setConfirmDeleteId(null);
    setNotice(null);
  };

  const handleBackupNow = async () => {
    if (!conn.connected) return;
    setBackingUp(true);
    setNotice(null);
    setProgressText('Starting Google Drive backup...');
    try {
      const { backup } = await saveSqliteBackupToGoogleDrive({
        schoolName,
        schoolId,
        monthlyPeriodCount: dbStats?.monthlyPeriodCount || 0,
        snapshotCount: dbStats?.snapshotCount || 0,
        onProgress: setProgressText,
      });
      setNotice({
        type: 'ok',
        text: `Saved "${backup.name}" (${formatDbSize(backup.sizeBytes)}) to your Google Drive folder "${DRIVE_BACKUP_FOLDER_NAME}".`,
      });
      await refreshBackups();
    } catch (err) {
      setNotice({
        type: 'err',
        text: formatFriendlyDriveError(err),
      });
    } finally {
      setBackingUp(false);
      setProgressText('');
    }
  };

  const handleConfirmRestore = async (backup: DriveBackupItem) => {
    setRestoringId(backup.id);
    setConfirmRestoreId(null);
    setNotice(null);
    setProgressText('Preparing restore...');
    try {
      const { stats } = await restoreSqliteBackupFromGoogleDrive(backup, setProgressText);
      if (onBackupRestored) {
        await onBackupRestored(stats, backup);
      }
      setNotice({
        type: 'ok',
        text: `Restored "${backup.name}" (${stats.monthlyPeriodCount} month(s), ${stats.snapshotCount} snapshot(s)).`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: formatFriendlyDriveError(err),
      });
    } finally {
      setRestoringId(null);
      setProgressText('');
    }
  };

  const handleConfirmDelete = async (backup: DriveBackupItem) => {
    setDeletingId(backup.id);
    setConfirmDeleteId(null);
    setNotice(null);
    try {
      await deleteGoogleDriveBackup(backup.id);
      setBackups((prev) => prev.filter((item) => item.id !== backup.id));
      setNotice({
        type: 'ok',
        text: `Deleted "${backup.name}" from your Google Drive.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: formatFriendlyDriveError(err),
      });
    } finally {
      setDeletingId(null);
    }
  };

  const busy = backingUp || Boolean(restoringId) || Boolean(deletingId) || signingIn;

  return (
    <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-700 dark:bg-[#162936] dark:text-[#7bc7f5]">
            <HardDrive className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[var(--app-ink)]">
                Google Drive Cloud Backup
              </h2>
              <span className="font-mono text-[11px] font-semibold text-sky-700 dark:text-[#7bc7f5]">
                Recommended for Schools
              </span>
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--app-ink-secondary)]">
              Save compressed school backups directly to each school&apos;s own Google Drive or DepEd Google account (<span className="font-mono">@deped.gov.ph</span>). Only files created by this app are accessed — your other Drive files stay completely private.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!conn.connected ? (
            <button
              type="button"
              disabled={busy || !effectiveOnline}
              onClick={() => void handleSignIn()}
              className="inline-flex items-center gap-2 rounded-lg border border-[#747775]/40 bg-white px-3.5 py-2 text-xs font-medium text-[#1f1f1f] shadow-xs hover:bg-[#f8f9fa] disabled:opacity-60 dark:border-[#8e918f]/50 dark:bg-[#131314] dark:text-[#e3e3e3] dark:hover:bg-[#1f1f1f] whitespace-nowrap"
            >
              {signingIn ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleIcon />}
              Sign in with Google
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busy || !effectiveOnline || !dbStats}
                onClick={() => void handleBackupNow()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-[#f3faf7] hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap"
              >
                {backingUp ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="h-3.5 w-3.5" />
                )}
                {backingUp ? 'Saving...' : 'Back Up to Drive'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDisconnect}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3 py-2 text-xs font-medium text-[var(--app-ink-secondary)] hover:text-[var(--app-ink)] disabled:opacity-60 whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5" />
                Disconnect
              </button>
            </>
          )}
        </div>
      </div>

      {!conn.connected && (
        <div className="mt-4 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3.5 py-2.5 text-xs text-[var(--app-ink-secondary)]">
          Connect any DepEd or personal Google account to save and restore backups in your own Drive folder (<span className="font-medium text-[var(--app-ink)]">{DRIVE_BACKUP_FOLDER_NAME}</span>) — zero setup required and uses none of the developer&apos;s cloud quota.
          <span className="mt-1 block text-[11px] text-[var(--app-ink-muted)]">
            Note: Some DepEd organization domains restrict external apps from connecting to Drive. If blocked, use Download Database (.db) above and upload it to Drive manually.
          </span>
        </div>
      )}

      {conn.connected && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-col justify-between gap-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3.5 py-2.5 text-xs sm:flex-row sm:items-center">
            <div className="min-w-0 text-[var(--app-ink-secondary)]">
              Connected as{' '}
              <strong className="font-medium text-[var(--app-ink)]">
                {conn.email || 'Google Drive User'}
              </strong>
            </div>
            <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--app-ink-muted)] shrink-0">
              <FolderOpen className="h-3.5 w-3.5" />
              Folder: <span className="font-medium text-[var(--app-ink)]">{DRIVE_BACKUP_FOLDER_NAME}</span>
            </div>
          </div>

          {progressText && (
            <div className="flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2 text-xs text-sky-900 dark:border-sky-800 dark:bg-[#162936] dark:text-[#b8e2fc]">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              <span>{progressText}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--app-ink-muted)]">
              Saved Drive Backups ({backups.length})
            </h3>
            <button
              type="button"
              disabled={loadingList || !effectiveOnline}
              onClick={() => void refreshBackups()}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--app-ink-secondary)] hover:bg-[var(--app-surface-alt)] hover:text-[var(--app-ink)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${loadingList ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {loadingList && backups.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--app-border)] px-3.5 py-4 text-center text-xs text-[var(--app-ink-muted)]">
              Loading backups from your Google Drive...
            </div>
          ) : backups.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--app-border)] px-3.5 py-4 text-center text-xs text-[var(--app-ink-muted)]">
              No app backups found in your Drive yet. Click <strong>Back Up to Drive</strong> to save your first copy.
            </div>
          ) : (
            <div className="divide-y divide-[var(--app-border)] rounded-lg border border-[var(--app-border)]">
              {backups.map((item) => {
                const isConfirmRestore = confirmRestoreId === item.id;
                const isConfirmDelete = confirmDeleteId === item.id;
                const isRestoring = restoringId === item.id;
                const isDeleting = deletingId === item.id;
                return (
                  <div key={item.id} className="px-3.5 py-3 text-xs">
                    <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[var(--app-ink)]">
                            {formatBackupDate(item.modifiedTime || item.createdTime)}
                          </span>
                          {item.schoolName && (
                            <span className="text-[var(--app-ink-secondary)]">
                              · {item.schoolName}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)] break-all">
                          {item.name} · {formatDbSize(item.sizeBytes)} stored ({formatDbSize(item.rawSizeBytes)} full DB) · {item.monthlyPeriodCount} month(s) · {item.snapshotCount} snapshot(s)
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busy || !effectiveOnline}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            setConfirmRestoreId(isConfirmRestore ? null : item.id);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--app-border-strong)] bg-[var(--app-surface)] px-2.5 py-1.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50 dark:text-[#7fd4b8] dark:hover:bg-[#193028]"
                        >
                          {isRestoring ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RotateCcw className="h-3 w-3" />
                          )}
                          {isRestoring ? 'Restoring...' : 'Restore'}
                        </button>
                        <button
                          type="button"
                          disabled={busy || !effectiveOnline}
                          onClick={() => {
                            setConfirmRestoreId(null);
                            setConfirmDeleteId(isConfirmDelete ? null : item.id);
                          }}
                          title="Delete this backup from Google Drive"
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-2 py-1.5 text-[11px] font-medium text-[var(--app-ink-muted)] hover:border-rose-300 hover:text-rose-700 disabled:opacity-50 dark:hover:border-rose-800 dark:hover:text-[#f0b4ba]"
                        >
                          {isDeleting ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Trash2 className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    </div>

                    {isConfirmRestore && (
                      <div className="mt-2.5 flex flex-col justify-between gap-2 rounded-md border border-amber-300 bg-amber-50/90 px-3 py-2 text-[11px] text-amber-950 sm:flex-row sm:items-center dark:border-amber-800 dark:bg-[#2c2516] dark:text-[#ebd090]">
                        <span>
                          Replace the current school database with <strong>{item.name}</strong>?
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleConfirmRestore(item)}
                            className="rounded bg-teal-700 px-2.5 py-1 font-semibold text-white hover:bg-teal-800"
                          >
                            Confirm Restore
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRestoreId(null)}
                            className="rounded border border-amber-400 bg-white/80 px-2 py-1 font-medium text-amber-950 hover:bg-white dark:border-amber-700 dark:bg-black/25 dark:text-[#ebd090]"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {isConfirmDelete && (
                      <div className="mt-2.5 flex flex-col justify-between gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-900 sm:flex-row sm:items-center dark:border-rose-900 dark:bg-[#311c20] dark:text-[#f0b4ba]">
                        <span>
                          Permanently delete <strong>{item.name}</strong> from your Google Drive?
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleConfirmDelete(item)}
                            className="rounded bg-rose-700 px-2.5 py-1 font-semibold text-white hover:bg-rose-800"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded border border-rose-300 bg-white/80 px-2 py-1 font-medium text-rose-900 hover:bg-white dark:border-rose-800 dark:bg-black/25 dark:text-[#f0b4ba]"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <p className="text-[11px] text-[var(--app-ink-muted)]">
            Google Drive sessions stay in memory only and expire after about 1 hour (sign in again anytime). Backups are never auto-deleted without your confirmation.
          </p>
        </div>
      )}

      {notice && (
        <div
          className={`mt-3 flex items-start justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
            notice.type === 'ok'
              ? 'border-teal-200 bg-teal-50/80 text-teal-900 dark:border-teal-800 dark:bg-[#193028] dark:text-[#b7e8d6]'
              : notice.type === 'warn'
              ? 'border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-800 dark:bg-[#2c2516] dark:text-[#ebd090]'
              : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-[#311c20] dark:text-[#f0b4ba]'
          }`}
        >
          <span className="flex items-start gap-2">
            {notice.type === 'ok' ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
            ) : (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            )}
            <span>{notice.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[11px] font-medium opacity-75 hover:opacity-100 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
