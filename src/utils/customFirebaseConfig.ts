import { initializeApp, getApps, getApp, deleteApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import defaultFirebaseConfig from '../../firebase-applet-config.json';
import { auth as defaultAuth, db as defaultDb } from '../lib/firebase';

export const CUSTOM_FIREBASE_CONFIG_KEY = 'hr_portal_custom_firebase_config_v1';
export const CUSTOM_FIREBASE_APP_NAME = 'school-custom-backup';

export interface SchoolFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  firestoreDatabaseId?: string;
}

export interface ActiveBackupFirebase {
  mode: 'default' | 'custom';
  auth: Auth;
  db: Firestore;
  projectId: string;
  databaseId: string;
  dataUrl: string;
  config: SchoolFirebaseConfig;
}

const PROJECT_ID_RE = /^[a-z][a-z0-9-]{4,29}$/;
const DOMAIN_RE = /^[a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z]{2,}$/;
const DATABASE_ID_RE = /^(\(default\)|[a-z][a-z0-9-]{3,62})$/;

const configListeners = new Set<() => void>();

function notifyConfigListeners(): void {
  configListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function subscribeBackupFirebaseChange(cb: () => void): () => void {
  configListeners.add(cb);
  return () => {
    configListeners.delete(cb);
  };
}

export function buildFirestoreConsoleUrl(projectId: string, databaseId: string): string {
  const safeDb = encodeURIComponent(databaseId || '(default)');
  const safeProj = encodeURIComponent(projectId);
  return `https://console.firebase.google.com/project/${safeProj}/firestore/databases/${safeDb}/data?openUpgradeDialog=true`;
}

export function validateSchoolFirebaseConfig(
  raw: Partial<SchoolFirebaseConfig> | null | undefined
): { ok: true; config: SchoolFirebaseConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Please paste a valid Firebase Web App configuration.' };
  }
  const apiKey = String(raw.apiKey || '').trim();
  const authDomain = String(raw.authDomain || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const projectId = String(raw.projectId || '').trim().toLowerCase();
  const appId = String(raw.appId || '').trim();
  const storageBucket = String(raw.storageBucket || '').trim();
  const messagingSenderId = String(raw.messagingSenderId || '').trim();
  const firestoreDatabaseId = String(raw.firestoreDatabaseId || '').trim() || '(default)';

  if (!apiKey || /\s/.test(apiKey) || apiKey.length < 20 || apiKey.length > 160) {
    return { ok: false, error: 'Missing or invalid apiKey.' };
  }
  if (!PROJECT_ID_RE.test(projectId)) {
    return {
      ok: false,
      error: 'Invalid projectId. Use the lowercase Firebase project ID (letters, digits, hyphens).',
    };
  }
  if (!DOMAIN_RE.test(authDomain)) {
    return {
      ok: false,
      error: 'Invalid authDomain (expected something like your-school.firebaseapp.com).',
    };
  }
  if (!appId || /\s/.test(appId) || appId.length < 10 || appId.length > 160) {
    return { ok: false, error: 'Missing or invalid appId.' };
  }
  if (!DATABASE_ID_RE.test(firestoreDatabaseId)) {
    return {
      ok: false,
      error: 'Invalid firestoreDatabaseId. Leave blank for (default).',
    };
  }

  return {
    ok: true,
    config: {
      apiKey,
      authDomain,
      projectId,
      appId,
      ...(storageBucket ? { storageBucket } : {}),
      ...(messagingSenderId ? { messagingSenderId } : {}),
      firestoreDatabaseId,
    },
  };
}

/**
 * Safely parses either JSON or a pasted `const firebaseConfig = { ... };` snippet
 * from Firebase Console without using eval or Function.
 */
export function parseFirebaseConfigInput(
  rawText: string
): { ok: true; config: SchoolFirebaseConfig } | { ok: false; error: string } {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste your Firebase Web App config JSON or JS snippet first.' };
  }

  const startIdx = trimmed.indexOf('{');
  const endIdx = trimmed.lastIndexOf('}');
  if (startIdx < 0 || endIdx <= startIdx) {
    return {
      ok: false,
      error: 'Could not find a { ... } configuration object in the pasted text.',
    };
  }

  const body = trimmed.slice(startIdx, endIdx + 1);

  // First try strict JSON
  try {
    const parsed = JSON.parse(body) as Partial<SchoolFirebaseConfig>;
    return validateSchoolFirebaseConfig(parsed);
  } catch {
    // Fall back to safe regex extraction for JS object literals (no eval)
  }

  const extracted: Record<string, string> = {};
  const allowedKeys = new Set([
    'apiKey',
    'authDomain',
    'projectId',
    'appId',
    'storageBucket',
    'messagingSenderId',
    'firestoreDatabaseId',
    'databaseId',
  ]);

  const entryRe = /["']?([a-zA-Z0-9_]+)["']?\s*:\s*["']([^"']+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = entryRe.exec(body)) !== null) {
    const key = match[1];
    const value = match[2].trim();
    if (allowedKeys.has(key)) {
      extracted[key === 'databaseId' ? 'firestoreDatabaseId' : key] = value;
    }
  }

  if (!Object.keys(extracted).length) {
    return {
      ok: false,
      error: 'Could not read Firebase fields. Paste the firebaseConfig object from Project Settings.',
    };
  }

  return validateSchoolFirebaseConfig(extracted);
}

export function loadCustomFirebaseConfig(): SchoolFirebaseConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CUSTOM_FIREBASE_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SchoolFirebaseConfig>;
    const validated = validateSchoolFirebaseConfig(parsed);
    return validated.ok ? validated.config : null;
  } catch {
    return null;
  }
}

let cachedCustomKey = '';
let cachedCustomApp: FirebaseApp | null = null;
let cachedCustomAuth: Auth | null = null;
let cachedCustomDb: Firestore | null = null;

function disposeCustomInstance(): void {
  const existing = getApps().find((a) => a.name === CUSTOM_FIREBASE_APP_NAME) || cachedCustomApp;
  cachedCustomApp = null;
  cachedCustomAuth = null;
  cachedCustomDb = null;
  cachedCustomKey = '';
  if (existing) {
    void deleteApp(existing).catch(() => {});
  }
}

function getOrCreateCustomInstance(config: SchoolFirebaseConfig): {
  auth: Auth;
  db: Firestore;
} {
  const fingerprint = JSON.stringify(config);
  if (cachedCustomApp && cachedCustomAuth && cachedCustomDb && cachedCustomKey === fingerprint) {
    return { auth: cachedCustomAuth, db: cachedCustomDb };
  }

  const existing = getApps().find((a) => a.name === CUSTOM_FIREBASE_APP_NAME);
  if (existing && cachedCustomKey !== fingerprint) {
    void deleteApp(existing).catch(() => {});
  }

  const app =
    existing && cachedCustomKey === fingerprint
      ? getApp(CUSTOM_FIREBASE_APP_NAME)
      : initializeApp(
          {
            apiKey: config.apiKey,
            authDomain: config.authDomain,
            projectId: config.projectId,
            appId: config.appId,
            ...(config.storageBucket ? { storageBucket: config.storageBucket } : {}),
            ...(config.messagingSenderId ? { messagingSenderId: config.messagingSenderId } : {}),
          },
          CUSTOM_FIREBASE_APP_NAME
        );

  const auth = getAuth(app);
  const databaseId = config.firestoreDatabaseId || '(default)';
  const db = databaseId === '(default)' ? getFirestore(app) : getFirestore(app, databaseId);

  cachedCustomApp = app;
  cachedCustomAuth = auth;
  cachedCustomDb = db;
  cachedCustomKey = fingerprint;

  return { auth, db };
}

export function getActiveBackupFirebase(): ActiveBackupFirebase {
  const custom = loadCustomFirebaseConfig();
  if (custom) {
    const databaseId = custom.firestoreDatabaseId || '(default)';
    const { auth, db } = getOrCreateCustomInstance(custom);
    return {
      mode: 'custom',
      auth,
      db,
      projectId: custom.projectId,
      databaseId,
      dataUrl: buildFirestoreConsoleUrl(custom.projectId, databaseId),
      config: custom,
    };
  }

  const defaultDbId = defaultFirebaseConfig.firestoreDatabaseId || '(default)';
  return {
    mode: 'default',
    auth: defaultAuth,
    db: defaultDb,
    projectId: defaultFirebaseConfig.projectId,
    databaseId: defaultDbId,
    dataUrl: buildFirestoreConsoleUrl(defaultFirebaseConfig.projectId, defaultDbId),
    config: {
      apiKey: defaultFirebaseConfig.apiKey,
      authDomain: defaultFirebaseConfig.authDomain,
      projectId: defaultFirebaseConfig.projectId,
      appId: defaultFirebaseConfig.appId,
      storageBucket: defaultFirebaseConfig.storageBucket,
      messagingSenderId: defaultFirebaseConfig.messagingSenderId,
      firestoreDatabaseId: defaultDbId,
    },
  };
}

export function saveCustomFirebaseConfig(config: SchoolFirebaseConfig): void {
  const validated = validateSchoolFirebaseConfig(config);
  if (!validated.ok) {
    throw new Error(validated.error);
  }
  disposeCustomInstance();
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(CUSTOM_FIREBASE_CONFIG_KEY, JSON.stringify(validated.config));
  }
  notifyConfigListeners();
}

export function clearCustomFirebaseConfig(): void {
  disposeCustomInstance();
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(CUSTOM_FIREBASE_CONFIG_KEY);
  }
  notifyConfigListeners();
}

export const RECOMMENDED_SCHOOL_FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isOwner(uid) {
      return request.auth != null
        && request.auth.token.email_verified == true
        && request.auth.uid == uid;
    }

    match /cloud_backups/{backupId} {
      allow read, delete: if isOwner(resource.data.ownerUid);
      allow create, update: if isOwner(request.resource.data.ownerUid)
        && request.resource.data.id == backupId;

      match /chunks/{chunkId} {
        allow read, delete: if isOwner(resource.data.ownerUid);
        allow create, update: if isOwner(request.resource.data.ownerUid)
          && request.resource.data.backupId == backupId;
      }
    }
  }
}`;
