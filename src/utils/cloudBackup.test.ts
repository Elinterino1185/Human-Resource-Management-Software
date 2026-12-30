import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BACKUP_ID_PATTERN,
  base64ToBytes,
  buildBackupId,
  bytesToBase64,
  computeSha256Hex,
  formatChunkId,
  sanitizeField,
  sanitizeSchoolIdField,
  SHA256_HEX_PATTERN,
  splitStringIntoChunks,
} from './cloudBackup.ts';

test('buildBackupId produces rule-compliant IDs', () => {
  const id = buildBackupId(new Date('2026-12-30T12:34:56Z'));
  assert.match(id, BACKUP_ID_PATTERN);
  assert.ok(id.startsWith('bkp-20261230-123456-'));
});

test('formatChunkId pads index and rejects out-of-range values', () => {
  assert.equal(formatChunkId(0), 'chunk-000');
  assert.equal(formatChunkId(9), 'chunk-009');
  assert.equal(formatChunkId(39), 'chunk-039');
  assert.throws(() => formatChunkId(-1));
  assert.throws(() => formatChunkId(40));
});

test('splitStringIntoChunks splits cleanly and rejects oversized payloads', () => {
  const chunks = splitStringIntoChunks('abcdefghij', 4);
  assert.deepEqual(chunks, ['abcd', 'efgh', 'ij']);
  assert.throws(() => splitStringIntoChunks('a'.repeat(41), 1));
  assert.throws(() => splitStringIntoChunks('', 10));
});

test('base64 round-trip and SHA-256 checksum work deterministically', async () => {
  const input = new TextEncoder().encode('SQLite format 3\0test-payload');
  const encoded = bytesToBase64(input);
  const decoded = base64ToBytes(encoded);
  assert.deepEqual(decoded, input);

  const hash = await computeSha256Hex(input);
  assert.match(hash, SHA256_HEX_PATTERN);
  assert.throws(() => base64ToBytes('not!valid@base64'));
});

test('field sanitizers enforce blueprint length and pattern bounds', () => {
  assert.equal(sanitizeField('  hello world  ', 5), 'hello');
  assert.equal(sanitizeSchoolIdField('303646 / TNHS!'), '303646TNHS');
});
