import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  AlertCircle,
  CloudDownload,
  Loader2,
  LogIn,
  X,
} from 'lucide-react';
import {
  CloudBackupSummary,
  formatFriendlyCloudBackupError,
  getActiveBackupAuth,
  listCloudBackups,
  restoreSqliteBackupFromFirestore,
  signInToActiveBackupFirebase,
} from '../../utils/cloudBackup';
import { subscribeBackupFirebaseChange } from '../../utils/customFirebaseConfig';
import { formatDbSize, SqliteDbStats } from '../../utils/sqliteClient';

interface CloudRestoreBannerProps {
  visible: boolean;
  onDismiss: () => void;
  onRestored: (stats: SqliteDbStats, backup: CloudBackupSummary) => Promise<void> | void;
}

export function CloudRestoreBanner({
  visible,
  onDismiss,
  onRestored,
}: CloudRestoreBannerProps) {
  const [configVersion, setConfigVersion] = useState(0);
  const [user, setUser] = useState<User | null>(() => getActiveBackupAuth().currentUser);
  const [latestBackup, setLatestBackup] = useState<CloudBackupSummary | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    return subscribeBackupFirebaseChange(() => {
      setConfigVersion((v) => v + 1);
    });
  }, []);

  useEffect(() => {
    const activeAuth = getActiveBackupAuth();
    setUser(activeAuth.currentUser);
    return onAuthStateChanged(activeAuth, (u) => {
      setUser(u);
    });
  }, [configVersion]);

  useEffect(() => {
    if (!visible || !user?.emailVerified) {
      setChecked(false);
      setLatestBackup(null);
      return;
    }
    let cancelled = false;
    setBusy(true);
    setErrorText(null);
    void listCloudBackups()
      .then((items) => {
        if (cancelled) return;
        setLatestBackup(items[0] || null);
        setChecked(true);
      })
      .catch(() => {
        if (cancelled) return;
        setChecked(true);
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, user?.emailVerified, user?.uid, configVersion]);

  if (!visible) return null;

  const handleSignIn = async () => {
    setBusy(true);
    setErrorText(null);
    try {
      await signInToActiveBackupFirebase();
    } catch (err) {
      setErrorText(formatFriendlyCloudBackupError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreLatest = async () => {
    if (!latestBackup) return;
    setBusy(true);
    setErrorText(null);
    setStatusText('Downloading latest cloud backup...');
    try {
      const { stats, backup } = await restoreSqliteBackupFromFirestore(
        latestBackup.id,
        setStatusText
      );
      await onRestored(stats, backup);
      onDismiss();
    } catch (err) {
      setErrorText(formatFriendlyCloudBackupError(err));
    } finally {
      setBusy(false);
      setStatusText('');
    }
  };

  // Signed in and checked, but no backup exists yet — don't nag on brand-new schools
  if (user?.emailVerified && checked && !latestBackup && !errorText) {
    return null;
  }

  return (
    <div className="mb-5 rounded-xl border border-teal-700/30 bg-teal-50/80 px-4 py-3.5 text-xs text-teal-950 dark:border-teal-500/40 dark:bg-[#162a23] dark:text-[#d7f3e8]">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3 min-w-0">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-white">
            <CloudDownload className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm">
              {latestBackup
                ? 'Cloud backup found — restore your school records?'
                : 'New or restarted server detected'}
            </div>
            <p className="mt-0.5 text-[11.5px] leading-relaxed opacity-90">
              {latestBackup ? (
                <>
                  Found backup from{' '}
                  <strong>
                    {latestBackup.updatedAtIso
                      ? new Date(latestBackup.updatedAtIso).toLocaleString()
                      : 'recently'}
                  </strong>
                  {latestBackup.schoolName ? ` · ${latestBackup.schoolName}` : ''} (
                  {formatDbSize(latestBackup.encodedSizeBytes)} compressed ·{' '}
                  {latestBackup.monthlyPeriodCount} month(s)).
                </>
              ) : (
                'This database looks empty (normal after a free Render restart). Sign in with your authorized Google account to check and restore your latest Firebase Firestore backup.'
              )}
            </p>
            {statusText && (
              <div className="mt-1.5 flex items-center gap-1.5 font-medium">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{statusText}</span>
              </div>
            )}
            {errorText && (
              <div className="mt-1.5 flex items-center gap-1.5 text-rose-700 dark:text-rose-300">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{errorText}</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {!user ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSignIn()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap"
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LogIn className="h-3.5 w-3.5" />
              )}
              Check Cloud Backup
            </button>
          ) : latestBackup ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRestoreLatest()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap"
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CloudDownload className="h-3.5 w-3.5" />
              )}
              Restore Latest Backup
            </button>
          ) : null}

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss cloud restore notice"
            className="rounded-lg p-1.5 opacity-70 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
