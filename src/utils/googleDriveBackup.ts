import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { auth as defaultAuth } from '../lib/firebase';
import {
  computeSha256Hex,
  compressBytesGzip,
  decompressBytesGzip,
  MAX_BACKUP_RAW_BYTES,
  MIN_BACKUP_RAW_BYTES,
  type BackupEncoding,
} from './cloudBackup';
import {
  fetchSqliteDatabaseBuffer,
  uploadSqliteDatabaseBase64,
  type SqliteDbStats,
} from './sqliteClient';

// Strictly least-privilege Drive scope: app can ONLY access files & folders it creates.
export const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DRIVE_BACKUP_FOLDER_NAME = 'DepEd HR Portal Backups';
export const DRIVE_APP_TAG = 'deped-hr-portal';
export const DRIVE_FOLDER_KIND = 'backup-folder';
export const DRIVE_BACKUP_KIND = 'sqlite-backup';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const MAX_DRIVE_BACKUP_LIST = 20;

// Strictly in-memory OAuth access token cache (never localStorage or sessionStorage).
let cachedDriveToken: string | null = null;
let cachedDriveEmail: string | null = null;
let isDriveSigningIn = false;
let authListenerBound = false;

const stateListeners = new Set<() => void>();

function notifyStateListeners(): void {
  stateListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore subscriber errors
    }
  });
}

export interface DriveConnectionState {
  connected: boolean;
  email: string | null;
}

export interface DriveBackupItem {
  id: string;
  name: string;
  createdTime: string;
  modifiedTime: string;
  sizeBytes: number;
  rawSizeBytes: number;
  encoding: BackupEncoding;
  sha256: string;
  schoolName: string;
  schoolId: string;
  monthlyPeriodCount: number;
  snapshotCount: number;
  sourceHost: string;
}

export interface SaveDriveBackupResult {
  backup: DriveBackupItem;
}

export interface RestoreDriveBackupResult {
  stats: SqliteDbStats;
  backup: DriveBackupItem;
}

export function getGoogleDriveConnection(): DriveConnectionState {
  return {
    connected: Boolean(cachedDriveToken),
    email: cachedDriveEmail,
  };
}

export function clearGoogleDriveToken(): void {
  if (!cachedDriveToken && !cachedDriveEmail) return;
  cachedDriveToken = null;
  cachedDriveEmail = null;
  notifyStateListeners();
}

export function subscribeGoogleDriveConnection(cb: () => void): () => void {
  if (!authListenerBound && typeof window !== 'undefined') {
    authListenerBound = true;
    onAuthStateChanged(defaultAuth, (user: User | null) => {
      if (!user && !isDriveSigningIn) {
        clearGoogleDriveToken();
      }
    });
  }
  stateListeners.add(cb);
  return () => {
    stateListeners.delete(cb);
  };
}

export function formatFriendlyDriveError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (/auth\/popup-blocked/i.test(raw)) {
    return 'The Google sign-in window was blocked by your browser. Please allow pop-ups and try again.';
  }
  if (/auth\/popup-closed-by-user|auth\/cancelled-popup-request/i.test(raw)) {
    return 'Google sign-in was cancelled before finishing. Click Sign in with Google to try again.';
  }
  if (/auth\/unauthorized-domain/i.test(raw)) {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this address';
    return `This web address (${host}) is not yet allowed for Google Sign-In.`;
  }
  if (/access_denied|admin_policy_enforced|org_internal|blocked/i.test(raw)) {
    return 'Your DepEd/Google organization administrator restricted third-party Drive access on this account. You can still use Download Database (.db) above and upload it manually to Google Drive.';
  }
  if (/insufficient.*permission|insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(raw)) {
    return 'Google Drive permission was not granted. Click Sign in with Google again and allow access to app-created Drive files.';
  }
  if (/storageQuotaExceeded|quota/i.test(raw)) {
    return 'This Google Drive account does not have enough free storage space left for a new backup.';
  }
  return raw || 'Google Drive backup action failed.';
}

export async function connectGoogleDrive(loginHint?: string): Promise<DriveConnectionState> {
  const provider = new GoogleAuthProvider();
  provider.addScope(GOOGLE_DRIVE_FILE_SCOPE);
  const cleanHint = String(loginHint || '').trim();
  const params: Record<string, string> = { prompt: 'select_account' };
  if (cleanHint && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanHint)) {
    params.login_hint = cleanHint;
  }
  provider.setCustomParameters(params);

  isDriveSigningIn = true;
  try {
    if (typeof window !== 'undefined' && window.desktopApp?.signInWithGoogleDesktop) {
      const res = await window.desktopApp.signInWithGoogleDesktop({
        scopes: [GOOGLE_DRIVE_FILE_SCOPE],
        loginHint: params.login_hint,
      });
      if (!res?.ok) {
        throw new Error(
          res?.cancelled
            ? 'Google sign-in was cancelled before finishing. Click Sign in with Google to try again.'
            : res?.error || 'Google sign-in failed. Please try again.'
        );
      }
      let emailFromAuth = res.email || '';
      if (res.idToken || res.accessToken) {
        const credential = GoogleAuthProvider.credential(
          res.idToken || undefined,
          res.accessToken || undefined
        );
        const result = await signInWithCredential(defaultAuth, credential);
        emailFromAuth = result.user.email || emailFromAuth;
      }
      if (!res.accessToken) {
        throw new Error(
          'Google did not return a Drive access token. Please try signing in again and approve the Google Drive permission.'
        );
      }
      cachedDriveToken = res.accessToken;
      cachedDriveEmail = emailFromAuth || cleanHint || 'Connected Google Account';
      notifyStateListeners();
      return getGoogleDriveConnection();
    }

    const result = await signInWithPopup(defaultAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken || null;
    if (!accessToken) {
      throw new Error(
        'Google did not return a Drive access token. Please try signing in again and approve the Google Drive permission.'
      );
    }
    cachedDriveToken = accessToken;
    cachedDriveEmail = result.user.email || cleanHint || 'Connected Google Account';
    notifyStateListeners();
    return getGoogleDriveConnection();
  } finally {
    isDriveSigningIn = false;
  }
}

export function disconnectGoogleDrive(): void {
  clearGoogleDriveToken();
}

function requireDriveToken(): string {
  if (!cachedDriveToken) {
    throw new Error('Google Drive is not connected. Please click Sign in with Google first.');
  }
  return cachedDriveToken;
}

async function driveFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = requireDriveToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    clearGoogleDriveToken();
    throw new Error('Your Google Drive session expired (about 1 hour). Please sign in with Google again.');
  }
  if (!res.ok) {
    let message = `Google Drive returned HTTP ${res.status}.`;
    try {
      const json = (await res.json()) as { error?: { message?: string; errors?: { reason?: string }[] } };
      const reason = json.error?.errors?.[0]?.reason || '';
      if (json.error?.message) {
        message = reason ? `${json.error.message} (${reason})` : json.error.message;
      }
    } catch {
      // Keep default message
    }
    throw new Error(message);
  }
  return res;
}

async function findOrCreateBackupFolder(): Promise<string> {
  const q = encodeURIComponent(
    `mimeType = 'application/vnd.google-apps.folder' and trashed = false and appProperties has { key='app' and value='${DRIVE_APP_TAG}' } and appProperties has { key='kind' and value='${DRIVE_FOLDER_KIND}' }`
  );
  const listRes = await driveFetch(
    `${DRIVE_API_BASE}/files?q=${q}&pageSize=1&fields=files(id,name)&spaces=drive`
  );
  const listData = (await listRes.json()) as { files?: { id: string; name: string }[] };
  if (listData.files?.[0]?.id) {
    return listData.files[0].id;
  }

  const createRes = await driveFetch(`${DRIVE_API_BASE}/files?fields=id,name`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: DRIVE_BACKUP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
      appProperties: {
        app: DRIVE_APP_TAG,
        kind: DRIVE_FOLDER_KIND,
      },
    }),
  });
  const created = (await createRes.json()) as { id?: string };
  if (!created.id) {
    throw new Error('Could not create the backup folder in Google Drive.');
  }
  return created.id;
}

interface RawDriveFile {
  id?: string;
  name?: string;
  createdTime?: string;
  modifiedTime?: string;
  size?: string;
  appProperties?: Record<string, string>;
}

function mapDriveFile(file: RawDriveFile): DriveBackupItem {
  const props = file.appProperties || {};
  const encoding: BackupEncoding =
    props.encoding === 'raw-base64' ? 'raw-base64' : 'gzip-base64';
  return {
    id: String(file.id || ''),
    name: String(file.name || 'backup.db.gz'),
    createdTime: String(file.createdTime || ''),
    modifiedTime: String(file.modifiedTime || file.createdTime || ''),
    sizeBytes: Number(file.size || 0),
    rawSizeBytes: Number(props.rawSizeBytes || file.size || 0),
    encoding,
    sha256: String(props.sha256 || ''),
    schoolName: String(props.schoolName || ''),
    schoolId: String(props.schoolId || ''),
    monthlyPeriodCount: Number(props.monthlyPeriodCount || 0),
    snapshotCount: Number(props.snapshotCount || 0),
    sourceHost: String(props.sourceHost || ''),
  };
}

function sanitizeProp(value: unknown, maxLen: number): string {
  // Google Drive appProperties limit: max 124 UTF-8 bytes per key+value pair.
  return String(value ?? '').trim().slice(0, maxLen);
}

export async function listGoogleDriveBackups(): Promise<DriveBackupItem[]> {
  if (!cachedDriveToken) return [];
  const q = encodeURIComponent(
    `trashed = false and appProperties has { key='app' and value='${DRIVE_APP_TAG}' } and appProperties has { key='kind' and value='${DRIVE_BACKUP_KIND}' }`
  );
  const fields = encodeURIComponent(
    'files(id,name,createdTime,modifiedTime,size,appProperties)'
  );
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=${MAX_DRIVE_BACKUP_LIST}&fields=${fields}&spaces=drive`
  );
  const data = (await res.json()) as { files?: RawDriveFile[] };
  return (data.files || []).filter((f) => f.id).map(mapDriveFile);
}

function buildBackupFileName(schoolName: string, encoding: BackupEncoding): string {
  const slug = String(schoolName || 'School')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36) || 'School';
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  const ext = encoding === 'gzip-base64' ? 'db.gz' : 'db';
  return `DepEd_HR_Backup_${slug}_${stamp}.${ext}`;
}

export async function saveSqliteBackupToGoogleDrive(options: {
  schoolName?: string;
  schoolId?: string;
  monthlyPeriodCount?: number;
  snapshotCount?: number;
  onProgress?: (message: string) => void;
}): Promise<SaveDriveBackupResult> {
  requireDriveToken();

  options.onProgress?.('Reading school database...');
  const { bytes: rawBytes } = await fetchSqliteDatabaseBuffer();
  if (rawBytes.byteLength < MIN_BACKUP_RAW_BYTES) {
    throw new Error('Database file is empty or too small to back up.');
  }
  if (rawBytes.byteLength > MAX_BACKUP_RAW_BYTES) {
    throw new Error('Database file exceeds the 25 MB backup limit.');
  }

  const sha256 = await computeSha256Hex(rawBytes);

  options.onProgress?.('Compressing backup...');
  const compressed = await compressBytesGzip(rawBytes);

  options.onProgress?.('Preparing Google Drive folder...');
  const folderId = await findOrCreateBackupFolder();

  const schoolName = sanitizeProp(options.schoolName, 60);
  const schoolId = sanitizeProp(options.schoolId, 30);
  const sourceHost =
    typeof window !== 'undefined' ? sanitizeProp(window.location.hostname, 60) : '';
  const fileName = buildBackupFileName(schoolName, compressed.encoding);
  const contentType =
    compressed.encoding === 'gzip-base64' ? 'application/gzip' : 'application/x-sqlite3';

  const metadata = {
    name: fileName,
    parents: [folderId],
    mimeType: contentType,
    appProperties: {
      app: DRIVE_APP_TAG,
      kind: DRIVE_BACKUP_KIND,
      encoding: compressed.encoding,
      rawSizeBytes: String(rawBytes.byteLength),
      sha256,
      schoolName,
      schoolId,
      monthlyPeriodCount: String(Math.max(0, Math.floor(Number(options.monthlyPeriodCount || 0)))),
      snapshotCount: String(Math.max(0, Math.floor(Number(options.snapshotCount || 0)))),
      sourceHost,
    },
  };

  const boundary = `deped_hr_bkp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const metaPart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`;
  const mediaHeader = `--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`;
  const closing = `\r\n--${boundary}--`;

  const enc = new TextEncoder();
  const payloadCopy = new Uint8Array(compressed.bytes.byteLength);
  payloadCopy.set(compressed.bytes);
  const body = new Blob([
    enc.encode(metaPart),
    enc.encode(mediaHeader),
    payloadCopy,
    enc.encode(closing),
  ]);

  options.onProgress?.('Uploading backup to your Google Drive...');
  const fields = encodeURIComponent('id,name,createdTime,modifiedTime,size,appProperties');
  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=${fields}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  const created = (await res.json()) as RawDriveFile;
  if (!created.id) {
    throw new Error('Google Drive did not return the saved backup file.');
  }

  return { backup: mapDriveFile(created) };
}

function uint8ToBase64(bytes: Uint8Array): string {
  const step = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export async function restoreSqliteBackupFromGoogleDrive(
  backup: DriveBackupItem,
  onProgress?: (message: string) => void
): Promise<RestoreDriveBackupResult> {
  requireDriveToken();
  if (!backup?.id || !/^[a-zA-Z0-9_-]{8,128}$/.test(backup.id)) {
    throw new Error('Invalid Google Drive backup identifier.');
  }

  onProgress?.('Downloading backup from Google Drive...');
  const res = await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(backup.id)}?alt=media`);
  const downloadedBytes = new Uint8Array(await res.arrayBuffer());

  onProgress?.('Verifying integrity and decompressing...');
  const rawBytes = await decompressBytesGzip(downloadedBytes, backup.encoding);
  const computedHash = await computeSha256Hex(rawBytes);
  if (backup.sha256 && computedHash !== backup.sha256) {
    throw new Error(
      'Backup integrity check failed (checksum mismatch). Restore was cancelled to protect your data.'
    );
  }

  onProgress?.('Restoring school database...');
  const stats = await uploadSqliteDatabaseBase64(uint8ToBase64(rawBytes));
  return { stats, backup };
}

export async function deleteGoogleDriveBackup(fileId: string): Promise<void> {
  requireDriveToken();
  if (!fileId || !/^[a-zA-Z0-9_-]{8,128}$/.test(fileId)) {
    throw new Error('Invalid Google Drive backup identifier.');
  }
  await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
  });
}
