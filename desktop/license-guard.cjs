const crypto = require('crypto');
const { execFileSync } = require('child_process');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');

let electronSafeStorage = null;
try {
  ({ safeStorage: electronSafeStorage } = require('electron'));
} catch {
  electronSafeStorage = null;
}

const firebaseAppletConfig = require('../firebase-applet-config.json');

const FIREBASE_PROJECT_ID = String(firebaseAppletConfig.projectId || '').trim();
const FIRESTORE_DB_ID = String(firebaseAppletConfig.firestoreDatabaseId || '(default)').trim();
const FIREBASE_API_KEY = String(firebaseAppletConfig.apiKey || '').trim();
if (!FIREBASE_PROJECT_ID || !FIRESTORE_DB_ID || !FIREBASE_API_KEY) {
  throw new Error('Firebase licensing configuration is incomplete.');
}
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}`;

const SERIAL_REGEX = /^PRG-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const SCHOOL_ID_REGEX = /^[A-Za-z0-9\-]+$/;
const TOKEN_REGEX = /^[A-Za-z0-9]{32,64}$/;
const FP_REGEX = /^[a-f0-9]{64}$/;
const OFFLINE_GRACE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const CLOCK_ROLLBACK_TOLERANCE_MS = 48 * 60 * 60 * 1000; // 48 hours
const VERIFY_PERSIST_INTERVAL_MS = 24 * 60 * 60 * 1000; // persist at most once daily
const SAFE_STORAGE_MAGIC = Buffer.from('PRG-SS-V3\0', 'ascii');
const HANDOFF_MAGIC = Buffer.from('PRG-HO-V3\0', 'ascii');

function getRegExe() {
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  return path.join(sysRoot, 'System32', 'reg.exe');
}

function queryWindowsRegValue(keyPath, valueName, view64 = true) {
  if (process.platform !== 'win32') return '';
  try {
    const args = ['query', keyPath, '/v', valueName];
    if (view64) args.push('/reg:64');
    const out = execFileSync(getRegExe(), args, {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 4000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const escapedName = valueName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`^\\s*${escapedName}\\s+REG_[A-Z_]+\\s+(.+?)\\s*$`, 'im');
    const match = String(out || '').match(re);
    return match ? match[1].trim() : '';
  } catch {
    return '';
  }
}

function getLicenseStoragePaths(app) {
  const dir = app.getPath('userData');
  return {
    appDataDir: dir,
    licenseFile: path.join(dir, 'license.dat'),
  };
}

function deriveSealKey(fingerprint) {
  return crypto
    .createHash('sha256')
    .update(`PRG-SEAL-V2|${fingerprint}|E9F4A7C281B63D50`, 'utf8')
    .digest();
}

function computeIntegrityHmac(serial, schoolIdUpper, fingerprint, token, activatedAt) {
  const sealKey = deriveSealKey(fingerprint);
  const msg = `PRG-V2|${serial}|${schoolIdUpper}|${fingerprint}|${token}|${activatedAt}`;
  return crypto.createHmac('sha256', sealKey).update(msg, 'utf8').digest('hex').toLowerCase();
}

function computeVerifiedHmac(serial, fingerprint, token, lastVerifiedAt) {
  const sealKey = deriveSealKey(fingerprint);
  const msg = `PRG-VER-V2|${serial}|${fingerprint}|${token}|${lastVerifiedAt}`;
  return crypto.createHmac('sha256', sealKey).update(msg, 'utf8').digest('hex').toLowerCase();
}

function timingSafeHexEqual(a, b) {
  const cleanA = String(a || '').toLowerCase();
  const cleanB = String(b || '').toLowerCase();
  if (!cleanA || cleanA.length !== cleanB.length) return false;
  return crypto.timingSafeEqual(Buffer.from(cleanA, 'utf8'), Buffer.from(cleanB, 'utf8'));
}

// Pure read-only hardware fingerprint using built-in reg.exe and Node os APIs (no PowerShell / no WMI scripts)
function getWindowsHardwareFingerprint() {
  if (process.platform !== 'win32') {
    const raw = `PRG-HW-V3|NONWIN|${process.arch}|${process.platform}|${os.hostname()}`;
    return crypto.createHash('sha256').update(raw, 'utf8').digest('hex').toLowerCase();
  }

  const machineGuid = queryWindowsRegValue(
    'HKLM\\SOFTWARE\\Microsoft\\Cryptography',
    'MachineGuid',
    true
  ).toUpperCase();
  const sysMfg = queryWindowsRegValue(
    'HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS',
    'SystemManufacturer',
    true
  ).toUpperCase();
  const sysProd = queryWindowsRegValue(
    'HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS',
    'SystemProductName',
    true
  ).toUpperCase();
  const boardProd = queryWindowsRegValue(
    'HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS',
    'BaseBoardProduct',
    true
  ).toUpperCase();
  const cpuName = queryWindowsRegValue(
    'HKLM\\HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0',
    'ProcessorNameString',
    true
  ).toUpperCase();

  let raw;
  if (machineGuid || sysMfg || sysProd || boardProd || cpuName) {
    raw = `PRG-HW-V3|${machineGuid}|${sysMfg}|${sysProd}|${boardProd}|${cpuName}`;
  } else {
    const host = String(os.hostname() || '').trim().toUpperCase();
    const cpuModel = String(os.cpus()?.[0]?.model || '').trim().toUpperCase();
    raw = `PRG-HW-V3|FALLBACK|${host}|${cpuModel}|${process.arch}`;
  }

  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex').toLowerCase();
}

function getSafeStorage() {
  if (
    electronSafeStorage &&
    typeof electronSafeStorage.isEncryptionAvailable === 'function' &&
    typeof electronSafeStorage.encryptString === 'function' &&
    typeof electronSafeStorage.decryptString === 'function'
  ) {
    return electronSafeStorage;
  }
  return null;
}

// Reads DPAPI-protected license.dat (PRG-SS-V3) or installer handoff receipt (PRG-HO-V3)
// Zero PowerShell used at app runtime.
function readProtectedLicenseBlob(app) {
  const { licenseFile } = getLicenseStoragePaths(app);
  if (!fs.existsSync(licenseFile)) return { receipt: null, needsSealUpgrade: false };

  try {
    const raw = fs.readFileSync(licenseFile);
    if (!raw || raw.length === 0) return { receipt: null, needsSealUpgrade: false };

    if (
      raw.length > SAFE_STORAGE_MAGIC.length &&
      raw.subarray(0, SAFE_STORAGE_MAGIC.length).equals(SAFE_STORAGE_MAGIC)
    ) {
      const ss = getSafeStorage();
      if (!ss || !ss.isEncryptionAvailable()) return { receipt: null, needsSealUpgrade: false };
      const cipherBuf = raw.subarray(SAFE_STORAGE_MAGIC.length);
      const json = ss.decryptString(cipherBuf);
      return { receipt: JSON.parse(json), needsSealUpgrade: false };
    }

    if (
      raw.length > HANDOFF_MAGIC.length &&
      raw.subarray(0, HANDOFF_MAGIC.length).equals(HANDOFF_MAGIC)
    ) {
      const json = raw.subarray(HANDOFF_MAGIC.length).toString('utf8');
      return { receipt: JSON.parse(json), needsSealUpgrade: true };
    }

    return { receipt: null, needsSealUpgrade: false };
  } catch {
    return { receipt: null, needsSealUpgrade: false };
  }
}

// Writes DPAPI-protected license.dat using Electron's native in-process safeStorage (no registry writes, no PowerShell)
function saveProtectedLicenseBlob(app, receipt) {
  const { appDataDir, licenseFile } = getLicenseStoragePaths(app);
  const ss = getSafeStorage();
  if (!ss || !ss.isEncryptionAvailable()) {
    throw new Error('Windows secure storage is unavailable on this PC.');
  }

  const json = JSON.stringify(receipt);
  const cipherBuf = ss.encryptString(json);
  const fileBuf = Buffer.concat([SAFE_STORAGE_MAGIC, cipherBuf]);

  fs.mkdirSync(appDataDir, { recursive: true });
  const tmpFile = `${licenseFile}.tmp`;
  fs.writeFileSync(tmpFile, fileBuf);
  fs.renameSync(tmpFile, licenseFile);
}

function wipeLocalLicense(app) {
  const { licenseFile } = getLicenseStoragePaths(app);
  try {
    if (fs.existsSync(licenseFile)) fs.unlinkSync(licenseFile);
  } catch {
    // Ignore cleanup errors
  }
  try {
    const tmpFile = `${licenseFile}.tmp`;
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  } catch {
    // Ignore cleanup errors
  }
}

function parseValidIsoMs(raw) {
  const str = String(raw || '').trim();
  if (!str) return null;
  const ms = Date.parse(str);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

function validateReceiptObject(receipt, currentFp) {
  if (!receipt || typeof receipt !== 'object') return false;
  if (Number(receipt.v) !== 2) return false;
  const serial = String(receipt.serial || '').trim().toUpperCase();
  const schoolId = String(receipt.schoolId || '').trim().toUpperCase();
  const fp = String(receipt.machineFingerprint || '');
  const token = String(receipt.activationToken || '');
  const activatedAt = String(receipt.activatedAt || '');
  const integrity = String(receipt.integrity || '');

  if (!SERIAL_REGEX.test(serial)) return false;
  if (!schoolId || !SCHOOL_ID_REGEX.test(schoolId)) return false;
  if (!FP_REGEX.test(fp) || fp !== currentFp) return false;
  if (!TOKEN_REGEX.test(token)) return false;
  if (!parseValidIsoMs(activatedAt)) return false;

  const expected = computeIntegrityHmac(serial, schoolId, fp, token, activatedAt);
  if (!timingSafeHexEqual(integrity, expected)) return false;

  if (receipt.lastVerifiedAt || receipt.verifiedIntegrity) {
    const lastVer = String(receipt.lastVerifiedAt || '');
    const verSig = String(receipt.verifiedIntegrity || '');
    if (!parseValidIsoMs(lastVer) || !verSig) return false;
    const expectedVer = computeVerifiedHmac(serial, fp, token, lastVer);
    if (!timingSafeHexEqual(verSig, expectedVer)) return false;
  }

  return true;
}

function verifyLocalLicense(app) {
  const fingerprint = getWindowsHardwareFingerprint();
  const { receipt, needsSealUpgrade } = readProtectedLicenseBlob(app);
  if (!receipt) {
    return {
      valid: false,
      reason: 'No valid single-PC activation was found on this computer. Please activate with an official Serial Number.',
      fingerprint,
    };
  }
  if (!validateReceiptObject(receipt, fingerprint)) {
    return {
      valid: false,
      reason: 'This copy is not bound to this PC hardware or the license record was altered. Please activate with a valid Serial Number.',
      fingerprint,
    };
  }
  // Immediately seal installer handoff receipt inside native Windows DPAPI (Electron safeStorage)
  if (needsSealUpgrade) {
    try {
      saveProtectedLicenseBlob(app, receipt);
    } catch {
      // If safeStorage is unavailable on a non-Windows dev host, keep validated receipt in memory
    }
  }
  return {
    valid: true,
    fingerprint,
    receipt,
  };
}

function httpsJson(method, urlStr, bodyObj = null, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const bodyBuf = bodyObj ? Buffer.from(JSON.stringify(bodyObj), 'utf8') : null;
    const req = https.request(
      {
        hostname: parsed.hostname,
        port: 443,
        path: `${parsed.pathname}${parsed.search}`,
        method,
        timeout: timeoutMs,
        headers: bodyBuf
          ? {
              'Content-Type': 'application/json; charset=utf-8',
              'Content-Length': bodyBuf.length,
            }
          : {},
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode || 0, json, text });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('NETWORK_TIMEOUT'));
    });
    req.on('error', (err) => reject(err));
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

function stampLastVerifiedReceipt(receipt, currentFp, nowIso) {
  const serial = String(receipt.serial || '').trim().toUpperCase();
  const token = String(receipt.activationToken || '');
  return {
    ...receipt,
    lastVerifiedAt: nowIso,
    verifiedIntegrity: computeVerifiedHmac(serial, currentFp, token, nowIso),
  };
}

function evaluateOfflineGrace(receipt) {
  const nowMs = Date.now();
  const referenceMs =
    parseValidIsoMs(receipt.lastVerifiedAt) || parseValidIsoMs(receipt.activatedAt);
  if (!referenceMs) return { ok: true };
  if (nowMs + CLOCK_ROLLBACK_TOLERANCE_MS < referenceMs) {
    return {
      ok: false,
      status: 'clock_tampered',
      reason: 'System date appears to have been rolled back. Connect to the internet and fix your PC clock to verify this license.',
    };
  }
  if (nowMs - referenceMs > OFFLINE_GRACE_MS) {
    return {
      ok: false,
      status: 'offline_expired',
      reason: 'This PC has been offline for more than 30 days. Connect to the internet once to refresh your single-PC activation.',
    };
  }
  return { ok: true };
}

async function verifyLicenseOnline(app, receipt, currentFp) {
  const sn = String(receipt.serial || '').trim().toUpperCase();
  if (!SERIAL_REGEX.test(sn)) {
    wipeLocalLicense(app);
    return { status: 'revoked', reason: 'Invalid serial key format.' };
  }
  try {
    const resp = await httpsJson(
      'GET',
      `${FIRESTORE_BASE}/documents/serial_keys/${encodeURIComponent(sn)}?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      null,
      15000
    );
    if (resp.status === 404) {
      wipeLocalLicense(app);
      return {
        status: 'revoked',
        reason: `Serial Number ${sn} was removed from the license server. This installation has been locked.`,
      };
    }
    if (resp.status !== 200 || !resp.json || !resp.json.fields) {
      const grace = evaluateOfflineGrace(receipt);
      return grace.ok ? { status: 'offline' } : { status: grace.status, reason: grace.reason };
    }
    const fields = resp.json.fields;
    const docStatus = String(fields.status?.stringValue || '');
    const docFp = String(fields.machineFingerprint?.stringValue || '');
    const docToken = String(fields.activationToken?.stringValue || '');
    const docSchoolId = String(fields.schoolId?.stringValue || '').trim().toUpperCase();

    if (docStatus === 'revoked') {
      wipeLocalLicense(app);
      return {
        status: 'revoked',
        reason: `Serial Number ${sn} has been revoked by the software owner.`,
      };
    }
    if (docStatus !== 'used') {
      wipeLocalLicense(app);
      return {
        status: 'revoked',
        reason: `Serial Number ${sn} was reactivated by the software owner. To use it on this PC again, re-enter your Serial Number while online.`,
      };
    }
    if (docFp !== currentFp || docToken !== String(receipt.activationToken || '')) {
      wipeLocalLicense(app);
      return {
        status: 'revoked',
        reason: `Serial Number ${sn} is now active on another PC. Duplicated installations are disabled automatically.`,
      };
    }
    if (docSchoolId !== String(receipt.schoolId || '').trim().toUpperCase()) {
      wipeLocalLicense(app);
      return {
        status: 'revoked',
        reason: `Assigned School ID changed for Serial Number ${sn}. Please reactivate.`,
      };
    }

    const lastVerMs = parseValidIsoMs(receipt.lastVerifiedAt) || 0;
    if (Date.now() - lastVerMs >= VERIFY_PERSIST_INTERVAL_MS) {
      try {
        const refreshed = stampLastVerifiedReceipt(
          receipt,
          currentFp,
          new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
        );
        saveProtectedLicenseBlob(app, refreshed);
        return { status: 'valid', receipt: refreshed };
      } catch {
        // Keep current valid receipt in memory
      }
    }
    return { status: 'valid', receipt };
  } catch {
    const grace = evaluateOfflineGrace(receipt);
    return grace.ok ? { status: 'offline' } : { status: grace.status, reason: grace.reason };
  }
}

function createActivationToken() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.randomBytes(48);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

async function activateSerialOnThisPc(app, input) {
  const cleanSchoolName = String(input?.schoolName || '').trim().replace(/\s+/g, ' ');
  const cleanSchoolId = String(input?.schoolId || '').trim().replace(/\s+/g, '');
  const sn = String(input?.serialKey || '').trim().toUpperCase().replace(/\s+/g, '');

  if (!cleanSchoolName) {
    return { ok: false, error: 'Please enter your School Name.' };
  }
  if (!cleanSchoolId || !SCHOOL_ID_REGEX.test(cleanSchoolId)) {
    return { ok: false, error: 'Please enter a valid School ID (letters, numbers, or hyphens only).' };
  }
  if (!SERIAL_REGEX.test(sn)) {
    return { ok: false, error: 'Invalid Serial Number format. Expected: PRG-XXXX-XXXX-XXXX.' };
  }

  const currentFp = getWindowsHardwareFingerprint();
  const schoolNameUpper = cleanSchoolName.toUpperCase();
  const schoolIdUpper = cleanSchoolId.toUpperCase();

  let getResp;
  try {
    getResp = await httpsJson(
      'GET',
      `${FIRESTORE_BASE}/documents/serial_keys/${encodeURIComponent(sn)}?key=${FIREBASE_API_KEY}`,
      null,
      20000
    );
  } catch {
    return {
      ok: false,
      error: 'Internet connection is required to verify and bind this PC online.',
    };
  }

  if (getResp.status === 404) {
    return { ok: false, error: `Serial Number '${sn}' was not found.` };
  }
  if (getResp.status !== 200 || !getResp.json || !getResp.json.fields) {
    return { ok: false, error: `License server error (HTTP ${getResp.status}). Please try again.` };
  }

  const doc = getResp.json;
  const fields = doc.fields;
  const status = String(fields.status?.stringValue || '');
  const storedSchoolName = String(fields.schoolName?.stringValue || '').trim().replace(/\s+/g, ' ');
  const storedSchoolId = String(fields.schoolId?.stringValue || '').trim().replace(/\s+/g, '');
  const docFp = String(fields.machineFingerprint?.stringValue || '');
  const docToken = String(fields.activationToken?.stringValue || '');
  const docUsedMachine = String(fields.usedMachine?.stringValue || '');

  if (!storedSchoolName || !storedSchoolId) {
    return {
      ok: false,
      error: 'This Serial Number has not been assigned a School Name and School ID yet.',
    };
  }
  if (
    storedSchoolName.toUpperCase() !== schoolNameUpper ||
    storedSchoolId.toUpperCase() !== schoolIdUpper
  ) {
    return {
      ok: false,
      error: `School Name or School ID does not match Serial Number '${sn}'.`,
    };
  }
  if (status === 'revoked') {
    return { ok: false, error: `Serial Number '${sn}' has been revoked.` };
  }
  if (status === 'used') {
    const { receipt: existingLocal } = readProtectedLicenseBlob(app);
    const sameHardwarePc =
      FP_REGEX.test(docFp) &&
      docFp === currentFp &&
      TOKEN_REGEX.test(docToken);

    if (sameHardwarePc) {
      const preservedAt =
        validateReceiptObject(existingLocal, currentFp) && existingLocal.activatedAt
          ? String(existingLocal.activatedAt)
          : String(fields.usedAt?.timestampValue || '') ||
            new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
      const receipt = stampLastVerifiedReceipt(
        {
          v: 2,
          serial: sn,
          schoolName: storedSchoolName,
          schoolId: schoolIdUpper,
          machineFingerprint: currentFp,
          activationToken: docToken,
          activatedAt: preservedAt,
          integrity: computeIntegrityHmac(sn, schoolIdUpper, currentFp, docToken, preservedAt),
        },
        currentFp,
        nowIso
      );
      saveProtectedLicenseBlob(app, receipt);
      return { ok: true, receipt };
    }
    const hint = docUsedMachine ? `PC '${docUsedMachine}'` : 'another PC';
    return {
      ok: false,
      error: `Serial Number '${sn}' is already locked to ${hint}. Ask the software owner to reactivate it before activating this PC.`,
    };
  }
  if (status !== 'available') {
    return { ok: false, error: `Serial Number '${sn}' is not active for installation.` };
  }

  const currentCount = Number.parseInt(String(fields.activationCount?.integerValue || '0'), 10) || 0;
  const nextCount = currentCount + 1;
  const rawPc = String(process.env.COMPUTERNAME || os.hostname() || 'Windows-PC')
    .replace(/[^a-zA-Z0-9_\-\s]/g, '')
    .trim();
  const pcName = (rawPc || 'Windows-PC').slice(0, 60);
  const activationToken = createActivationToken();
  const activatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  const commitBody = {
    writes: [
      {
        update: {
          name: `projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DB_ID}/documents/serial_keys/${sn}`,
          fields: {
            status: { stringValue: 'used' },
            usedMachine: { stringValue: pcName },
            machineFingerprint: { stringValue: currentFp },
            activationToken: { stringValue: activationToken },
            activationCount: { integerValue: String(nextCount) },
          },
        },
        updateMask: {
          fieldPaths: ['status', 'usedMachine', 'machineFingerprint', 'activationToken', 'activationCount'],
        },
        updateTransforms: [
          { fieldPath: 'usedAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
        currentDocument: {
          updateTime: String(doc.updateTime || ''),
        },
      },
    ],
  };

  let commitResp;
  try {
    commitResp = await httpsJson(
      'POST',
      `${FIRESTORE_BASE}/documents:commit?key=${FIREBASE_API_KEY}`,
      commitBody,
      20000
    );
  } catch {
    return { ok: false, error: 'Unable to reach activation server. Check your internet and try again.' };
  }

  if (commitResp.status === 400 || commitResp.status === 409) {
    return {
      ok: false,
      error: 'This Serial Number was just claimed on another PC or modified. Ask the owner to reactivate it.',
    };
  }
  if (commitResp.status < 200 || commitResp.status >= 300) {
    return {
      ok: false,
      error: `Activation failed (HTTP ${commitResp.status}). Please try again.`,
    };
  }

  const receipt = stampLastVerifiedReceipt(
    {
      v: 2,
      serial: sn,
      schoolName: storedSchoolName,
      schoolId: schoolIdUpper,
      machineFingerprint: currentFp,
      activationToken,
      activatedAt,
      integrity: computeIntegrityHmac(sn, schoolIdUpper, currentFp, activationToken, activatedAt),
    },
    currentFp,
    activatedAt
  );

  saveProtectedLicenseBlob(app, receipt);
  return { ok: true, receipt };
}

function buildLockPageHtml(reason, fingerprint) {
  const safeReason = String(reason || 'Single-PC activation required.')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  const hwShort = String(fingerprint || '').slice(0, 12).toUpperCase() || 'UNKNOWN';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';" />
<title>Human Resource Management Software — Single-PC Activation</title>
<style>
  *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#111d18;color:#eef5f1;padding:24px}
  .card{width:100%;max-width:460px;background:#182923;border:1px solid #2b453c;border-radius:16px;padding:28px;box-shadow:0 24px 60px rgba(0,0,0,.45)}
  .badge{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8de0c4;margin-bottom:8px}
  h1{margin:0 0 8px;font-size:20px;line-height:1.3}
  .reason{font-size:13px;line-height:1.5;color:#f5c2c7;background:rgba(190,45,60,.16);border:1px solid rgba(230,90,105,.35);padding:10px 12px;border-radius:10px;margin:12px 0 18px}
  label{display:block;font-size:12px;font-weight:600;color:#b7cfc6;margin:12px 0 5px}
  input{width:100%;padding:10px 12px;border-radius:9px;border:1px solid #304c42;background:#101c17;color:#f4faf7;font-size:13px;outline:none}
  input:focus{border-color:#2ea384}
  .mono{font-family:Consolas,Monaco,monospace;text-transform:uppercase;letter-spacing:.06em}
  button{margin-top:18px;width:100%;padding:11px 16px;border:0;border-radius:10px;background:#147a63;color:#fff;font-size:13px;font-weight:700;cursor:pointer}
  button:disabled{opacity:.6;cursor:not-allowed}
  button:hover:not(:disabled){background:#116854}
  .err{margin-top:12px;font-size:12px;color:#f7b4ba;min-height:18px}
  .meta{margin-top:16px;padding-top:12px;border-top:1px solid #263d35;display:flex;justify-content:space-between;font-size:11px;color:#8aa69c}
</style>
</head>
<body>
  <div class="card">
    <div class="badge">Single-PC Hardware Lock</div>
    <h1>Activation Required</h1>
    <div class="reason">${safeReason}</div>
    <form id="actForm">
      <label for="schoolName">School Name</label>
      <input id="schoolName" type="text" required placeholder="e.g., Tinambacan National High School" />
      <label for="schoolId">School ID</label>
      <input id="schoolId" type="text" required placeholder="e.g., 303646" />
      <label for="serialKey">Serial Number</label>
      <input id="serialKey" class="mono" type="text" required placeholder="PRG-XXXX-XXXX-XXXX" />
      <button id="submitBtn" type="submit">Verify &amp; Bind to This PC</button>
      <div id="errBox" class="err"></div>
    </form>
    <div class="meta">
      <span>PC Hardware ID: ${hwShort}</span>
      <span>1 PC per Serial Number</span>
    </div>
  </div>
  <script>
    const form = document.getElementById('actForm');
    const btn = document.getElementById('submitBtn');
    const errBox = document.getElementById('errBox');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.textContent = '';
      btn.disabled = true;
      btn.textContent = 'Verifying online...';
      try {
        const res = await window.desktopApp.activateLicense({
          schoolName: document.getElementById('schoolName').value,
          schoolId: document.getElementById('schoolId').value,
          serialKey: document.getElementById('serialKey').value,
        });
        if (!res || !res.ok) {
          errBox.textContent = (res && res.error) || 'Activation failed.';
          btn.disabled = false;
          btn.textContent = 'Verify & Bind to This PC';
          return;
        }
        btn.textContent = 'Verified! Launching app...';
      } catch (err) {
        errBox.textContent = 'Unable to complete activation.';
        btn.disabled = false;
        btn.textContent = 'Verify & Bind to This PC';
      }
    });
  </script>
</body>
</html>`;
}

module.exports = {
  verifyLocalLicense,
  verifyLicenseOnline,
  activateSerialOnThisPc,
  wipeLocalLicense,
  buildLockPageHtml,
  computeIntegrityHmac,
  computeVerifiedHmac,
  validateReceiptObject,
  evaluateOfflineGrace,
  stampLastVerifiedReceipt,
};
