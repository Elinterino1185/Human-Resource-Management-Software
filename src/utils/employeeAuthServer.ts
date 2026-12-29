import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRYPT_KEY_LEN = 64;
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;
let cachedFirebaseProjectId: string | null = null;

function getFirebaseProjectId(): string {
  if (cachedFirebaseProjectId) return cachedFirebaseProjectId;
  try {
    const currentFile =
      typeof __filename === 'string' && __filename
        ? __filename
        : fileURLToPath(import.meta.url);
    const currentDir = path.dirname(currentFile);
    const candidates = [
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
      path.resolve(currentDir, '../../firebase-applet-config.json'),
      path.resolve(currentDir, '../firebase-applet-config.json'),
    ];
    for (const file of candidates) {
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { projectId?: string };
        if (parsed.projectId) {
          cachedFirebaseProjectId = parsed.projectId;
          return parsed.projectId;
        }
      }
    }
  } catch {
    // fall through
  }
  return process.env.FIREBASE_PROJECT_ID || '';
}

export function hashEmployeePassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyEmployeePassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const expected = Buffer.from(hexHash, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function generateOpaqueSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }
  const res = await fetch(FIREBASE_CERTS_URL);
  if (!res.ok) {
    throw new Error('Unable to fetch Google signing certificates.');
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600 * 1000;
  cachedCerts = { certs, expiresAt: now + ttlMs };
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as T;
}

export interface VerifiedFirebaseIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

/**
 * Verifies a Firebase Auth ID token cryptographically using Google's official public
 * X.509 certificates (RS256). Works without IAM or a service account private key.
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseIdentity> {
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error('Google sign-in is not configured on the server.');
  }
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid Google sign-in token format.');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Google sign-in token algorithm.');
  }

  const certs = await fetchGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Google sign-in certificate not recognized.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigNorm = signatureB64.replace(/-/g, '+').replace(/_/g, '/');
  const sigBuf = Buffer.from(sigNorm + '='.repeat((4 - (sigNorm.length % 4)) % 4), 'base64');
  if (!verifier.verify(certPem, sigBuf)) {
    throw new Error('Google sign-in token signature is invalid.');
  }

  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  }>(payloadB64);

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${projectId}`;
  if (payload.aud !== projectId) {
    throw new Error('Google sign-in token audience mismatch.');
  }
  if (payload.iss !== expectedIss) {
    throw new Error('Google sign-in token issuer mismatch.');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Google sign-in token is missing subject.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 60) {
    throw new Error('Google sign-in token has expired. Please try again.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Google sign-in token issued-at time is invalid.');
  }
  const email = String(payload.email || '').trim().toLowerCase();
  if (!email || payload.email_verified !== true) {
    throw new Error('Please use a verified Google email address.');
  }

  return {
    uid: payload.sub,
    email,
    emailVerified: true,
    name: String(payload.name || '').trim(),
  };
}
