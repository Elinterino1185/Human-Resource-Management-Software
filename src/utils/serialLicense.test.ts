import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);

const licenseGuard = require('../../desktop/license-guard.cjs') as {
  computeIntegrityHmac: (
    serial: string,
    schoolIdUpper: string,
    fingerprint: string,
    token: string,
    activatedAt: string
  ) => string;
  computeVerifiedHmac: (
    serial: string,
    fingerprint: string,
    token: string,
    lastVerifiedAt: string
  ) => string;
  validateReceiptObject: (receipt: Record<string, unknown> | null, currentFp: string) => boolean;
  evaluateOfflineGrace: (receipt: Record<string, unknown>) => {
    ok: boolean;
    status?: string;
    reason?: string;
  };
  stampLastVerifiedReceipt: (
    receipt: Record<string, unknown>,
    currentFp: string,
    nowIso: string
  ) => Record<string, unknown>;
};

const SAMPLE_FP = 'a'.repeat(64);
const OTHER_FP = 'b'.repeat(64);
const SAMPLE_SERIAL = 'PRG-ABCD-2345-EFGH';
const SAMPLE_SCHOOL_ID = '303646';
const SAMPLE_TOKEN = 'T'.repeat(48);

function makeValidReceipt(activatedAtIso: string): Record<string, unknown> {
  return {
    v: 2,
    serial: SAMPLE_SERIAL,
    schoolName: 'Sample National High School',
    schoolId: SAMPLE_SCHOOL_ID,
    machineFingerprint: SAMPLE_FP,
    activationToken: SAMPLE_TOKEN,
    activatedAt: activatedAtIso,
    integrity: licenseGuard.computeIntegrityHmac(
      SAMPLE_SERIAL,
      SAMPLE_SCHOOL_ID,
      SAMPLE_FP,
      SAMPLE_TOKEN,
      activatedAtIso
    ),
  };
}

test('validateReceiptObject accepts a valid v2 hardware-bound receipt', () => {
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const receipt = makeValidReceipt(nowIso);
  assert.equal(licenseGuard.validateReceiptObject(receipt, SAMPLE_FP), true);
  assert.equal(licenseGuard.validateReceiptObject(receipt, OTHER_FP), false);
});

test('validateReceiptObject rejects tampered receipt fields', () => {
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const base = makeValidReceipt(nowIso);

  assert.equal(
    licenseGuard.validateReceiptObject({ ...base, serial: 'PRG-ZZZZ-9999-XXXX' }, SAMPLE_FP),
    false
  );
  assert.equal(
    licenseGuard.validateReceiptObject({ ...base, schoolId: '999999' }, SAMPLE_FP),
    false
  );
  assert.equal(
    licenseGuard.validateReceiptObject({ ...base, machineFingerprint: OTHER_FP }, SAMPLE_FP),
    false
  );
  assert.equal(
    licenseGuard.validateReceiptObject({ ...base, activationToken: 'X'.repeat(48) }, SAMPLE_FP),
    false
  );
  assert.equal(
    licenseGuard.validateReceiptObject(
      { ...base, activatedAt: '2026-01-01T00:00:00Z' },
      SAMPLE_FP
    ),
    false
  );
  assert.equal(
    licenseGuard.validateReceiptObject({ ...base, activatedAt: 'not-a-date' }, SAMPLE_FP),
    false
  );
  assert.equal(licenseGuard.validateReceiptObject({ ...base, v: 1 }, SAMPLE_FP), false);
});

test('stampLastVerifiedReceipt adds tamper-evident lastVerifiedAt signature', () => {
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const base = makeValidReceipt(nowIso);
  const stamped = licenseGuard.stampLastVerifiedReceipt(base, SAMPLE_FP, nowIso);

  assert.equal(licenseGuard.validateReceiptObject(stamped, SAMPLE_FP), true);
  assert.equal(
    licenseGuard.validateReceiptObject(
      { ...stamped, lastVerifiedAt: '2030-01-01T00:00:00Z' },
      SAMPLE_FP
    ),
    false
  );
  assert.equal(
    licenseGuard.validateReceiptObject(
      { ...stamped, verifiedIntegrity: '' },
      SAMPLE_FP
    ),
    false
  );
  assert.equal(
    licenseGuard.validateReceiptObject(
      { ...stamped, lastVerifiedAt: '' },
      SAMPLE_FP
    ),
    false
  );
});

test('evaluateOfflineGrace allows recent verification, expires past 30 days, and detects clock rollback', () => {
  const now = Date.now();
  const fiveDaysAgo = new Date(now - 5 * 24 * 60 * 60 * 1000).toISOString();
  const fortyDaysAgo = new Date(now - 40 * 24 * 60 * 60 * 1000).toISOString();
  const tenDaysFuture = new Date(now + 10 * 24 * 60 * 60 * 1000).toISOString();

  assert.equal(
    licenseGuard.evaluateOfflineGrace(makeValidReceipt(fiveDaysAgo)).ok,
    true
  );

  const expired = licenseGuard.evaluateOfflineGrace(makeValidReceipt(fortyDaysAgo));
  assert.equal(expired.ok, false);
  assert.equal(expired.status, 'offline_expired');

  const rolledBack = licenseGuard.evaluateOfflineGrace(
    licenseGuard.stampLastVerifiedReceipt(makeValidReceipt(fiveDaysAgo), SAMPLE_FP, tenDaysFuture)
  );
  assert.equal(rolledBack.ok, false);
  assert.equal(rolledBack.status, 'clock_tampered');
});
