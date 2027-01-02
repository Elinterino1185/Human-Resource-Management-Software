import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { GoogleAuthProvider, signInWithCredential, signInWithPopup, signOut } from 'firebase/auth';
import { handleFirestoreError, OperationType } from '../lib/firebase';
import {
  getActiveBackupFirebase,
  type ActiveBackupFirebase,
} from './customFirebaseConfig';
import {
  fetchSqliteDatabaseBuffer,
  SqliteDbStats,
  uploadSqliteDatabaseBase64,
} from './sqliteClient';

export const CLOUD_BACKUPS_COLLECTION = 'cloud_backups';
export const CLOUD_BACKUP_CHUNKS_SUBCOLLECTION = 'chunks';

// Volumetric bounds synced verbatim with firebase-blueprint.json and firestore.rules
export const MAX_BACKUP_ID_LEN = 64;
export const MAX_BACKUP_RAW_BYTES = 25 * 1024 * 1024; // 25 MiB (matches /api/db/import-file)
export const MIN_BACKUP_RAW_BYTES = 100;
export const MAX_BACKUP_ENCODED_CHARS = 20_000_000;
export const BACKUP_CHUNK_SIZE = 500_000; // 500 KB per Firestore doc (safely under 1 MiB limit)
export const MAX_BACKUP_CHUNKS = 40;
export const MAX_CLOUD_BACKUP_LIST = 10;
export const MAX_RETAINED_CLOUD_BACKUPS = 3;
export const MAX_BACKUP_SCHOOL_NAME_LEN = 150;
export const MAX_BACKUP_SCHOOL_ID_LEN = 30;
export const MAX_BACKUP_FILENAME_LEN = 64;
export const MAX_BACKUP_SOURCE_HOST_LEN = 120;
export const MAX_BACKUP_NOTE_LEN = 160;

export const BACKUP_ID_PATTERN = /^[a-zA-Z0-9_-]{3,64}$/;
export const CHUNK_ID_PATTERN = /^chunk-[0-9]{3}$/;
export const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/;
export const BASE64_PATTERN = /^[A-Za-z0-9+/=]+$/;
export const SCHOOL_ID_PATTERN = /^([A-Za-z0-9-]+)?$/;

export const AUTO_BACKUP_STORAGE_KEY = 'hr_portal_firestore_autobackup_v1';
export const LAST_BACKUP_HASH_KEY = 'hr_portal_firestore_last_hash_v1';
export const LAST_BACKUP_AT_KEY = 'hr_portal_firestore_last_at_v1';
export const AUTO_BACKUP_MIN_INTERVAL_MS = 15 * 60 * 1000; // 15 min cooldown to stay free

export function getActiveFirestoreDataUrl(): string {
  return getActiveBackupFirebase().dataUrl;
}

export const FIRESTORE_DATA_URL = getActiveBackupFirebase().dataUrl;

export function getActiveBackupAuth() {
  return getActiveBackupFirebase().auth;
}

export function getActiveBackupProjectInfo(): ActiveBackupFirebase {
  return getActiveBackupFirebase();
}

export async function signInToActiveBackupFirebase() {
  const { auth, mode } = getActiveBackupFirebase();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  if (mode === 'default' && typeof window !== 'undefined' && window.desktopApp?.signInWithGoogleDesktop) {
    const res = await window.desktopApp.signInWithGoogleDesktop();
    if (!res?.ok) {
      const err = new Error(
        res?.error || 'Google sign-in was cancelled or failed.'
      ) as Error & { code?: string };
      if (res?.cancelled) err.code = 'auth/popup-closed-by-user';
      throw err;
    }
    const credential = GoogleAuthProvider.credential(
      res.idToken || undefined,
      res.accessToken || undefined
    );
    return signInWithCredential(auth, credential);
  }
  return signInWithPopup(auth, provider);
}

export async function signOutFromActiveBackupFirebase(): Promise<void> {
  const { auth } = getActiveBackupFirebase();
  await signOut(auth);
}

export type BackupEncoding = 'gzip-base64' | 'raw-base64';

export interface CloudBackupSummary {
  id: string;
  ownerUid: string;
  schoolName: string;
  schoolId: string;
  dbFileName: string;
  encoding: BackupEncoding;
  rawSizeBytes: number;
  encodedSizeBytes: number;
  chunkCount: number;
  sha256: string;
  monthlyPeriodCount: number;
  snapshotCount: number;
  sourceHost: string;
  note: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface SaveCloudBackupResult {
  skipped: boolean;
  reason?: 'unchanged' | 'not_signed_in' | 'cooldown';
  backup?: CloudBackupSummary;
}

export interface RestoreCloudBackupResult {
  stats: SqliteDbStats;
  backup: CloudBackupSummary;
}

export function sanitizeField(value: unknown, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen);
}

export function sanitizeSchoolIdField(value: unknown): string {
  const cleaned = String(value ?? '')
    .trim()
    .replace(/[^A-Za-z0-9-]/g, '')
    .slice(0, MAX_BACKUP_SCHOOL_ID_LEN);
  return cleaned;
}

export function formatChunkId(index: number): string {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_BACKUP_CHUNKS) {
    throw new Error(`Backup chunk index ${index} is out of bounds.`);
  }
  return `chunk-${String(index).padStart(3, '0')}`;
}

export function buildBackupId(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = [
    now.getUTCFullYear(),
    pad(now.getUTCMonth() + 1),
    pad(now.getUTCDate()),
    '-',
    pad(now.getUTCHours()),
    pad(now.getUTCMinutes()),
    pad(now.getUTCSeconds()),
  ].join('');
  const randBytes = new Uint8Array(2);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(randBytes);
  } else {
    randBytes[0] = Math.floor(Math.random() * 256);
    randBytes[1] = Math.floor(Math.random() * 256);
  }
  const suffix = Array.from(randBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `bkp-${stamp}-${suffix}`;
}

export function splitStringIntoChunks(
  input: string,
  chunkSize: number = BACKUP_CHUNK_SIZE
): string[] {
  if (!input.length) {
    throw new Error('Cannot split empty backup payload.');
  }
  const chunks: string[] = [];
  for (let offset = 0; offset < input.length; offset += chunkSize) {
    chunks.push(input.slice(offset, offset + chunkSize));
  }
  if (chunks.length > MAX_BACKUP_CHUNKS) {
    throw new Error(
      `This backup is too large for free Firestore storage (needs ${chunks.length} chunks, max ${MAX_BACKUP_CHUNKS}). Try removing oversized uploaded PDFs/scans first or keep a local .db file backup.`
    );
  }
  return chunks;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const step = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, i + step);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  if (!clean || !BASE64_PATTERN.test(clean)) {
    throw new Error('Backup chunk data is corrupted or invalid base64.');
  }
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function compressBytesGzip(bytes: Uint8Array): Promise<{
  bytes: Uint8Array;
  encoding: BackupEncoding;
}> {
  if (typeof CompressionStream === 'undefined') {
    return { bytes, encoding: 'raw-base64' };
  }
  try {
    const cs = new CompressionStream('gzip');
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const stream = new Blob([copy]).stream().pipeThrough(cs);
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
    if (compressed.byteLength > 0 && compressed.byteLength < bytes.byteLength) {
      return { bytes: compressed, encoding: 'gzip-base64' };
    }
    return { bytes, encoding: 'raw-base64' };
  } catch {
    return { bytes, encoding: 'raw-base64' };
  }
}

export async function decompressBytesGzip(
  bytes: Uint8Array,
  encoding: BackupEncoding
): Promise<Uint8Array> {
  if (encoding === 'raw-base64') {
    return bytes;
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Your browser does not support gzip decompression. Please use a modern Chrome, Edge, or Firefox browser.');
  }
  const ds = new DecompressionStream('gzip');
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new Blob([copy]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function isFirestoreQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /quota exceeded|resource-exhausted|free daily/i.test(msg);
}

function formatPermissionDeniedMessage(): string {
  const active = getActiveBackupFirebase();
  if (active.mode === 'custom') {
    return `Access denied on your custom Firebase project (${active.projectId}). Make sure you published the recommended Firestore Security Rules and signed in with a verified Google account.`;
  }
  return 'This Google account does not have permission on the built-in Firebase project. Use Google Drive Cloud Backup above with your DepEd/Google account, or connect your school\'s own free Firebase project below.';
}

export function formatFriendlyCloudBackupError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (/auth\/unauthorized-domain/i.test(raw)) {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'your domain';
    return `This web address (${host}) is not yet allowed for Google Sign-In. Add it in Firebase Console → Authentication → Settings → Authorized domains, then try again.`;
  }
  if (/auth\/popup-closed-by-user/i.test(raw)) {
    return 'Google sign-in window was closed before finishing.';
  }
  if (isFirestoreQuotaError(err)) {
    return 'Daily free Firestore quota was reached. It resets automatically at midnight Pacific time. Your local database is still safe.';
  }
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed?.error) {
      if (/permission|insufficient/i.test(parsed.error)) {
        return formatPermissionDeniedMessage();
      }
      return parsed.error;
    }
  } catch {
    // Plain error message
  }
  if (/permission|insufficient/i.test(raw)) {
    return formatPermissionDeniedMessage();
  }
  return raw || 'Cloud backup action failed.';
}

function getScopedStorageKey(baseKey: string): string {
  const active = getActiveBackupFirebase();
  return active.mode === 'default' ? baseKey : `${baseKey}:${active.projectId}`;
}

export function readAutoBackupEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(getScopedStorageKey(AUTO_BACKUP_STORAGE_KEY)) === '1';
  } catch {
    return false;
  }
}

export function writeAutoBackupEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getScopedStorageKey(AUTO_BACKUP_STORAGE_KEY), enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

export function readLastBackupMeta(): { hash: string; timestampMs: number } {
  if (typeof window === 'undefined') return { hash: '', timestampMs: 0 };
  try {
    const hash = window.localStorage.getItem(getScopedStorageKey(LAST_BACKUP_HASH_KEY)) || '';
    const tsRaw = Number(window.localStorage.getItem(getScopedStorageKey(LAST_BACKUP_AT_KEY)) || 0);
    return {
      hash,
      timestampMs: Number.isFinite(tsRaw) ? tsRaw : 0,
    };
  } catch {
    return { hash: '', timestampMs: 0 };
  }
}

function writeLastBackupMeta(hash: string, timestampMs: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getScopedStorageKey(LAST_BACKUP_HASH_KEY), hash);
    window.localStorage.setItem(getScopedStorageKey(LAST_BACKUP_AT_KEY), String(timestampMs));
  } catch {
    // Ignore storage errors
  }
}

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return '';
}

function mapDocToSummary(id: string, data: Record<string, unknown>): CloudBackupSummary {
  const encoding: BackupEncoding = data.encoding === 'raw-base64' ? 'raw-base64' : 'gzip-base64';
  return {
    id,
    ownerUid: String(data.ownerUid || ''),
    schoolName: String(data.schoolName || ''),
    schoolId: String(data.schoolId || ''),
    dbFileName: String(data.dbFileName || 'payroll-reports.db'),
    encoding,
    rawSizeBytes: Number(data.rawSizeBytes || 0),
    encodedSizeBytes: Number(data.encodedSizeBytes || 0),
    chunkCount: Number(data.chunkCount || 0),
    sha256: String(data.sha256 || ''),
    monthlyPeriodCount: Number(data.monthlyPeriodCount || 0),
    snapshotCount: Number(data.snapshotCount || 0),
    sourceHost: String(data.sourceHost || ''),
    note: String(data.note || ''),
    createdAtIso: timestampToIso(data.createdAt),
    updatedAtIso: timestampToIso(data.updatedAt),
  };
}

export async function listCloudBackups(): Promise<CloudBackupSummary[]> {
  const { auth, db, mode } = getActiveBackupFirebase();
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return [];

  try {
    const q =
      mode === 'custom'
        ? query(
            collection(db, CLOUD_BACKUPS_COLLECTION),
            where('ownerUid', '==', user.uid),
            limit(MAX_CLOUD_BACKUP_LIST)
          )
        : query(
            collection(db, CLOUD_BACKUPS_COLLECTION),
            orderBy('updatedAt', 'desc'),
            limit(MAX_CLOUD_BACKUP_LIST)
          );
    const snap = await getDocs(q);
    const items = snap.docs.map((docSnap) =>
      mapDocToSummary(docSnap.id, docSnap.data() as Record<string, unknown>)
    );
    if (mode === 'custom') {
      items.sort((a, b) => (b.updatedAtIso || b.createdAtIso).localeCompare(a.updatedAtIso || a.createdAtIso));
    }
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, CLOUD_BACKUPS_COLLECTION);
  }
}

export async function saveSqliteBackupToFirestore(options: {
  schoolName?: string;
  schoolId?: string;
  monthlyPeriodCount?: number;
  snapshotCount?: number;
  note?: string;
  force?: boolean;
  respectCooldown?: boolean;
  onProgress?: (message: string) => void;
}): Promise<SaveCloudBackupResult> {
  const { auth, db } = getActiveBackupFirebase();
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    return { skipped: true, reason: 'not_signed_in' };
  }

  if (options.respectCooldown && !options.force) {
    const last = readLastBackupMeta();
    if (last.timestampMs > 0 && Date.now() - last.timestampMs < AUTO_BACKUP_MIN_INTERVAL_MS) {
      return { skipped: true, reason: 'cooldown' };
    }
  }

  options.onProgress?.('Reading school database...');
  const { bytes: rawBytes, fileName } = await fetchSqliteDatabaseBuffer();
  if (rawBytes.byteLength < MIN_BACKUP_RAW_BYTES) {
    throw new Error('Database file is empty or too small to back up.');
  }
  if (rawBytes.byteLength > MAX_BACKUP_RAW_BYTES) {
    throw new Error('Database file exceeds the 25 MB backup limit.');
  }

  const sha256 = await computeSha256Hex(rawBytes);
  if (!SHA256_HEX_PATTERN.test(sha256)) {
    throw new Error('Could not compute database checksum.');
  }

  const last = readLastBackupMeta();
  if (!options.force && last.hash && last.hash === sha256) {
    return { skipped: true, reason: 'unchanged' };
  }

  options.onProgress?.('Compressing backup for free storage...');
  const compressed = await compressBytesGzip(rawBytes);
  const encodedBase64 = bytesToBase64(compressed.bytes);
  if (encodedBase64.length > MAX_BACKUP_ENCODED_CHARS) {
    throw new Error('Compressed backup is still too large for free Firestore storage.');
  }

  const chunks = splitStringIntoChunks(encodedBase64, BACKUP_CHUNK_SIZE);
  const backupId = buildBackupId(new Date());
  if (!BACKUP_ID_PATTERN.test(backupId)) {
    throw new Error('Generated backup ID is invalid.');
  }

  const sourceHost =
    typeof window !== 'undefined'
      ? sanitizeField(window.location.hostname, MAX_BACKUP_SOURCE_HOST_LEN)
      : '';
  const schoolName = sanitizeField(options.schoolName, MAX_BACKUP_SCHOOL_NAME_LEN);
  const schoolId = sanitizeSchoolIdField(options.schoolId);
  const dbFileName = sanitizeField(fileName || 'payroll-reports.db', MAX_BACKUP_FILENAME_LEN);
  const note = sanitizeField(options.note, MAX_BACKUP_NOTE_LEN);
  const monthlyPeriodCount = Math.min(10000, Math.max(0, Math.floor(Number(options.monthlyPeriodCount || 0))));
  const snapshotCount = Math.min(10000, Math.max(0, Math.floor(Number(options.snapshotCount || 0))));

  options.onProgress?.(
    `Saving to Firebase Firestore (${chunks.length} part${chunks.length === 1 ? '' : 's'})...`
  );

  const backupRef = doc(db, CLOUD_BACKUPS_COLLECTION, backupId);
  const backupPath = `${CLOUD_BACKUPS_COLLECTION}/${backupId}`;

  try {
    const batch = writeBatch(db);
    batch.set(backupRef, {
      id: backupId,
      ownerUid: user.uid,
      schoolName,
      schoolId,
      dbFileName,
      encoding: compressed.encoding,
      rawSizeBytes: rawBytes.byteLength,
      encodedSizeBytes: encodedBase64.length,
      chunkCount: chunks.length,
      sha256,
      monthlyPeriodCount,
      snapshotCount,
      sourceHost,
      note,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    chunks.forEach((chunkData, idx) => {
      const chunkId = formatChunkId(idx);
      const chunkRef = doc(
        db,
        CLOUD_BACKUPS_COLLECTION,
        backupId,
        CLOUD_BACKUP_CHUNKS_SUBCOLLECTION,
        chunkId
      );
      batch.set(chunkRef, {
        backupId,
        index: idx,
        data: chunkData,
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
      });
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, backupPath);
  }

  const nowMs = Date.now();
  writeLastBackupMeta(sha256, nowMs);

  // Best-effort auto-cleanup so free Firestore storage stays well under the limit
  let prunedCount = 0;
  try {
    prunedCount = await pruneOldCloudBackups(MAX_RETAINED_CLOUD_BACKUPS);
  } catch {
    prunedCount = 0;
  }

  const nowIso = new Date(nowMs).toISOString();
  return {
    skipped: false,
    backup: {
      id: backupId,
      ownerUid: user.uid,
      schoolName,
      schoolId,
      dbFileName,
      encoding: compressed.encoding,
      rawSizeBytes: rawBytes.byteLength,
      encodedSizeBytes: encodedBase64.length,
      chunkCount: chunks.length,
      sha256,
      monthlyPeriodCount,
      snapshotCount,
      sourceHost,
      note: prunedCount > 0 ? `${note ? `${note} · ` : ''}cleaned ${prunedCount} old` : note,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    },
  };
}

export async function pruneOldCloudBackups(
  keepCount: number = MAX_RETAINED_CLOUD_BACKUPS
): Promise<number> {
  const safeKeep = Math.max(1, Math.min(10, Math.floor(keepCount)));
  const items = await listCloudBackups();
  if (items.length <= safeKeep) return 0;
  const toDelete = items.slice(safeKeep);
  let deleted = 0;
  for (const old of toDelete) {
    try {
      await deleteCloudBackup(old.id);
      deleted += 1;
    } catch {
      // Stop if quota or permission interrupts cleanup
      break;
    }
  }
  return deleted;
}

export async function restoreSqliteBackupFromFirestore(
  backupId: string,
  onProgress?: (message: string) => void
): Promise<RestoreCloudBackupResult> {
  if (!BACKUP_ID_PATTERN.test(backupId)) {
    throw new Error('Invalid backup identifier.');
  }
  const { auth, db, mode } = getActiveBackupFirebase();
  await auth.authStateReady();
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Sign in with your authorized Google account first.');
  }

  const backupPath = `${CLOUD_BACKUPS_COLLECTION}/${backupId}`;
  const chunksPath = `${backupPath}/${CLOUD_BACKUP_CHUNKS_SUBCOLLECTION}`;

  onProgress?.('Downloading backup details...');
  let summary: CloudBackupSummary;
  try {
    const metaSnap = await getDoc(doc(db, CLOUD_BACKUPS_COLLECTION, backupId));
    if (!metaSnap.exists()) {
      throw new Error('That cloud backup could not be found.');
    }
    summary = mapDocToSummary(metaSnap.id, metaSnap.data() as Record<string, unknown>);
  } catch (err) {
    if (err instanceof Error && err.message === 'That cloud backup could not be found.') {
      throw err;
    }
    handleFirestoreError(err, OperationType.GET, backupPath);
  }

  onProgress?.(`Downloading ${summary.chunkCount} backup part${summary.chunkCount === 1 ? '' : 's'}...`);
  let chunkDocs: { index: number; data: string }[];
  try {
    const q =
      mode === 'custom'
        ? query(
            collection(db, CLOUD_BACKUPS_COLLECTION, backupId, CLOUD_BACKUP_CHUNKS_SUBCOLLECTION),
            where('ownerUid', '==', currentUser.uid),
            limit(MAX_BACKUP_CHUNKS)
          )
        : query(
            collection(db, CLOUD_BACKUPS_COLLECTION, backupId, CLOUD_BACKUP_CHUNKS_SUBCOLLECTION),
            orderBy('index', 'asc'),
            limit(MAX_BACKUP_CHUNKS)
          );
    const snap = await getDocs(q);
    chunkDocs = snap.docs
      .map((d) => {
        const raw = d.data() as Record<string, unknown>;
        return {
          index: Number(raw.index),
          data: String(raw.data || ''),
        };
      })
      .sort((a, b) => a.index - b.index);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, chunksPath);
  }

  if (chunkDocs.length !== summary.chunkCount) {
    throw new Error(
      `Backup is incomplete (found ${chunkDocs.length} of ${summary.chunkCount} parts). Try another backup.`
    );
  }

  onProgress?.('Verifying integrity and decompressing...');
  const encodedBase64 = chunkDocs.map((c) => c.data).join('');
  const compressedBytes = base64ToBytes(encodedBase64);
  const rawBytes = await decompressBytesGzip(compressedBytes, summary.encoding);
  const computedHash = await computeSha256Hex(rawBytes);
  if (summary.sha256 && computedHash !== summary.sha256) {
    throw new Error('Backup integrity check failed (checksum mismatch). Restore was cancelled to protect your data.');
  }

  onProgress?.('Restoring school database...');
  const rawBase64 = bytesToBase64(rawBytes);
  const stats = await uploadSqliteDatabaseBase64(rawBase64);
  writeLastBackupMeta(computedHash, Date.now());

  return { stats, backup: summary };
}

export async function deleteCloudBackup(backupId: string): Promise<void> {
  if (!BACKUP_ID_PATTERN.test(backupId)) {
    throw new Error('Invalid backup identifier.');
  }
  const { auth, db, mode } = getActiveBackupFirebase();
  await auth.authStateReady();
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Sign in with your authorized Google account first.');
  }

  const backupPath = `${CLOUD_BACKUPS_COLLECTION}/${backupId}`;
  const chunksPath = `${backupPath}/${CLOUD_BACKUP_CHUNKS_SUBCOLLECTION}`;

  let chunkDocRefs: ReturnType<typeof doc>[];
  try {
    const q =
      mode === 'custom'
        ? query(
            collection(db, CLOUD_BACKUPS_COLLECTION, backupId, CLOUD_BACKUP_CHUNKS_SUBCOLLECTION),
            where('ownerUid', '==', currentUser.uid),
            limit(MAX_BACKUP_CHUNKS)
          )
        : query(
            collection(db, CLOUD_BACKUPS_COLLECTION, backupId, CLOUD_BACKUP_CHUNKS_SUBCOLLECTION),
            limit(MAX_BACKUP_CHUNKS)
          );
    const snap = await getDocs(q);
    chunkDocRefs = snap.docs.map((d) => d.ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, chunksPath);
  }

  try {
    const batch = writeBatch(db);
    for (const ref of chunkDocRefs) {
      batch.delete(ref);
    }
    batch.delete(doc(db, CLOUD_BACKUPS_COLLECTION, backupId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, backupPath);
  }
}
