import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudUpload,
  ExternalLink,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { auth, logOut, signInWithGoogle } from '../../lib/firebase';
import { formatDbSize, SqliteDbStats } from '../../utils/sqliteClient';
import {
  CloudBackupSummary,
  deleteCloudBackup,
  FIRESTORE_DATA_URL,
  formatFriendlyCloudBackupError,
  isFirestoreQuotaError,
  listCloudBackups,
  readAutoBackupEnabled,
  readLastBackupMeta,
  restoreSqliteBackupFromFirestore,
  saveSqliteBackupToFirestore,
  writeAutoBackupEnabled,
} from '../../utils/cloudBackup';

interface CloudBackupCardProps {
  schoolName: string;
  schoolId: string;
  dbStats?: SqliteDbStats | null;
  effectiveOnline?: boolean;
  onBackupRestored?: (stats: SqliteDbStats, backup: CloudBackupSummary) => Promise<void> | void;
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

export function CloudBackupCard({
  schoolName,
  schoolId,
  dbStats,
  effectiveOnline = true,
  onBackupRestored,
}: CloudBackupCardProps) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [backups, setBackups] = useState<CloudBackupSummary[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [progressText, setProgressText] = useState('');
  const [autoBackup, setAutoBackup] = useState<boolean>(() => readAutoBackupEnabled());
  const [lastBackupTs, setLastBackupTs] = useState<number>(() => readLastBackupMeta().timestampMs);
  const [notice, setNotice] = useState<{
    type: 'ok' | 'warn' | 'err';
    text: string;
    showQuotaLink?: boolean;
  } | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const refreshBackups = useCallback(async () => {
    if (!auth.currentUser || !effectiveOnline) return;
    setLoadingList(true);
    try {
      const items = await listCloudBackups();
      setBackups(items);
    } catch (err) {
      setNotice({
        type: 'err',
        text: formatFriendlyCloudBackupError(err),
        showQuotaLink: isFirestoreQuotaError(err),
      });
    } finally {
      setLoadingList(false);
    }
  }, [effectiveOnline]);

  useEffect(() => {
    if (authReady && firebaseUser && effectiveOnline) {
      void refreshBackups();
    } else if (!firebaseUser) {
      setBackups([]);
    }
  }, [authReady, firebaseUser, effectiveOnline, refreshBackups]);

  const handleSignIn = async () => {
    setSigningIn(true);
    setNotice(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setNotice({
        type: 'err',
        text: formatFriendlyCloudBackupError(err),
      });
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setNotice(null);
    try {
      await logOut();
      setBackups([]);
    } catch (err) {
      setNotice({
        type: 'err',
        text: formatFriendlyCloudBackupError(err),
      });
    }
  };

  const handleToggleAutoBackup = (next: boolean) => {
    setAutoBackup(next);
    writeAutoBackupEnabled(next);
    setNotice({
      type: 'ok',
      text: next
        ? 'Auto-Backup turned on. Changes save quietly in the background (at most once every 15 minutes) to keep usage free.'
        : 'Auto-Backup turned off. You can still click Back Up Now anytime.',
    });
  };

  const handleBackupNow = async () => {
    if (!firebaseUser) return;
    setBackingUp(true);
    setNotice(null);
    setProgressText('Starting cloud backup...');
    try {
      const result = await saveSqliteBackupToFirestore({
        schoolName,
        schoolId,
        monthlyPeriodCount: dbStats?.monthlyPeriodCount || 0,
        snapshotCount: dbStats?.snapshotCount || 0,
        force: true,
        onProgress: setProgressText,
      });
      if (result.backup) {
        setLastBackupTs(Date.now());
        setNotice({
          type: 'ok',
          text: `Saved free cloud backup (${formatDbSize(result.backup.encodedSizeBytes)} compressed in ${result.backup.chunkCount} part${result.backup.chunkCount === 1 ? '' : 's'}).`,
        });
        await refreshBackups();
      }
    } catch (err) {
      setNotice({
        type: 'err',
        text: formatFriendlyCloudBackupError(err),
        showQuotaLink: isFirestoreQuotaError(err),
      });
    } finally {
      setBackingUp(false);
      setProgressText('');
    }
  };

  const handleConfirmRestore = async (backupId: string) => {
    setRestoringId(backupId);
    setConfirmRestoreId(null);
    setNotice(null);
    setProgressText('Preparing restore...');
    try {
      const { stats, backup } = await restoreSqliteBackupFromFirestore(backupId, setProgressText);
      if (onBackupRestored) {
        await onBackupRestored(stats, backup);
      }
      setLastBackupTs(Date.now());
      setNotice({
        type: 'ok',
        text: `Restored "${backup.schoolName || backup.dbFileName}" from ${formatBackupDate(backup.updatedAtIso || backup.createdAtIso)} (${stats.monthlyPeriodCount} month(s), ${stats.snapshotCount} snapshot(s)).`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: formatFriendlyCloudBackupError(err),
        showQuotaLink: isFirestoreQuotaError(err),
      });
    } finally {
      setRestoringId(null);
      setProgressText('');
    }
  };

  const handleConfirmDelete = async (backupId: string) => {
    setDeletingId(backupId);
    setConfirmDeleteId(null);
    setNotice(null);
    try {
      await deleteCloudBackup(backupId);
      setBackups((prev) => prev.filter((item) => item.id !== backupId));
      setNotice({
        type: 'ok',
        text: 'Cloud backup deleted.',
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: formatFriendlyCloudBackupError(err),
        showQuotaLink: isFirestoreQuotaError(err),
      });
    } finally {
      setDeletingId(null);
    }
  };

  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const isHostedNonLocal =
    Boolean(currentHost) &&
    currentHost !== 'localhost' &&
    currentHost !== '127.0.0.1';
  const busy = backingUp || Boolean(restoringId) || Boolean(deletingId) || signingIn;

  return (
    <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-700 dark:bg-[#1e352d] dark:text-[#7fd4b8]">
            <Cloud className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[var(--app-ink)]">
                Firebase Firestore Cloud Backup
              </h2>
              <span className="font-mono text-[11px] font-semibold text-teal-700 dark:text-[#7fd4b8]">
                Free Tier ($0/mo)
              </span>
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--app-ink-secondary)]">
              Save a compressed copy of your entire school database (settings, personnel, DTRs, HR records, memos, calendars, and employee accounts) to Firebase Firestore so free Render restarts or redeploys never erase your work.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!authReady ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--app-ink-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Checking sign-in...
            </span>
          ) : !firebaseUser ? (
            <button
              type="button"
              disabled={busy || !effectiveOnline}
              onClick={() => void handleSignIn()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-[#f3faf7] hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap"
            >
              {signingIn ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LogIn className="h-3.5 w-3.5" />
              )}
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
                {backingUp ? 'Backing up...' : 'Back Up Now'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3 py-2 text-xs font-medium text-[var(--app-ink-secondary)] hover:text-[var(--app-ink)] disabled:opacity-60 whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </>
          )}
        </div>
      </div>

      {!firebaseUser && authReady && (
        <div className="mt-4 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3.5 py-2.5 text-xs text-[var(--app-ink-secondary)]">
          Sign in with your authorized owner Google account to save or restore encrypted-in-transit backups.
          {isHostedNonLocal && (
            <span className="mt-1 block text-[11px] text-[var(--app-ink-muted)]">
              First time on this site? If Google Sign-In says unauthorized domain, add{' '}
              <span className="font-mono font-semibold text-[var(--app-ink)]">{currentHost}</span>{' '}
              in Firebase Console → Authentication → Settings → Authorized domains.
            </span>
          )}
        </div>
      )}

      {firebaseUser && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-col justify-between gap-2.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] px-3.5 py-2.5 text-xs sm:flex-row sm:items-center">
            <div className="min-w-0 text-[var(--app-ink-secondary)]">
              Connected as{' '}
              <strong className="font-medium text-[var(--app-ink)]">
                {firebaseUser.email || firebaseUser.uid}
              </strong>
              {lastBackupTs > 0 && (
                <span className="ml-2 text-[11px] text-[var(--app-ink-muted)]">
                  · Last backup: {formatBackupDate(new Date(lastBackupTs).toISOString())}
                </span>
              )}
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--app-ink)] shrink-0">
              <input
                type="checkbox"
                checked={autoBackup}
                onChange={(e) => handleToggleAutoBackup(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-[var(--app-border-strong)] accent-teal-700"
              />
              Auto-Backup (every 15 min when changed)
            </label>
          </div>

          {progressText && (
            <div className="flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50/70 px-3.5 py-2 text-xs text-teal-900 dark:border-teal-800 dark:bg-[#193028] dark:text-[#b7e8d6]">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              <span>{progressText}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--app-ink-muted)]">
              Saved Cloud Backups ({backups.length})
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
              Loading saved cloud backups...
            </div>
          ) : backups.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--app-border)] px-3.5 py-4 text-center text-xs text-[var(--app-ink-muted)]">
              No cloud backups saved yet. Click <strong>Back Up Now</strong> to protect your school data for free.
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
                            {formatBackupDate(item.updatedAtIso || item.createdAtIso)}
                          </span>
                          {item.schoolName && (
                            <span className="text-[var(--app-ink-secondary)]">
                              · {item.schoolName}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)]">
                          {formatDbSize(item.encodedSizeBytes)} stored ({formatDbSize(item.rawSizeBytes)} full DB) · {item.monthlyPeriodCount} month(s) · {item.snapshotCount} snapshot(s) · {item.chunkCount} part(s)
                          {item.sourceHost ? ` · ${item.sourceHost}` : ''}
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
                          title="Delete this cloud backup"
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
                        <span>Replace the current school database with this backup?</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleConfirmRestore(item.id)}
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
                        <span>Delete this backup from Firebase Firestore?</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleConfirmDelete(item.id)}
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
            Free tier limits reset daily at midnight Pacific (50,000 reads · 40,000 writes). Old backups are cleaned up automatically — only your 3 newest backups are kept to stay well within free storage.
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
            <span>
              {notice.text}
              {notice.showQuotaLink && (
                <a
                  href={FIRESTORE_DATA_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-1.5 inline-flex items-center gap-0.5 font-semibold underline"
                >
                  Open Firestore Console
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </span>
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
