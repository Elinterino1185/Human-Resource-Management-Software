import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCalendarDaysInclusive,
  calculateWorkingDaysInclusive,
  compute201Completeness,
  computeProfileCompleteness,
  daysUntilDate,
  formatControlNumber,
  listWeekdaysInRange,
  sanitizeUploadFileName,
  validate201FileDataUrl,
} from './hrRules';

test('calculateWorkingDaysInclusive excludes weekends and holidays', () => {
  // Dec 2026: 1=Tue, 2=Wed, 3=Thu, 4=Fri, 5=Sat, 6=Sun, 7=Mon
  assert.equal(calculateWorkingDaysInclusive('2026-12-01', '2026-12-07'), 5);
  assert.equal(
    calculateWorkingDaysInclusive('2026-12-01', '2026-12-07', new Set(['2026-12-02'])),
    4
  );
  // End before start returns 0
  assert.equal(calculateWorkingDaysInclusive('2026-12-10', '2026-12-05'), 0);
});

test('calculateCalendarDaysInclusive counts all days including weekends', () => {
  assert.equal(calculateCalendarDaysInclusive('2026-12-04', '2026-12-07'), 4);
  assert.equal(calculateCalendarDaysInclusive('2026-12-04', '2026-12-04'), 1);
});

test('listWeekdaysInRange returns only Mon-Fri entries', () => {
  const days = listWeekdaysInRange('2026-12-04', '2026-12-07');
  assert.deepEqual(
    days.map((d) => d.iso),
    ['2026-12-04', '2026-12-07']
  );
});

test('compute201Completeness tracks required categories', () => {
  const empty = compute201Completeness([]);
  assert.equal(empty.presentRequired, 0);
  assert.equal(empty.totalRequired, 8);
  assert.equal(empty.percentage, 0);

  const partial = compute201Completeness([
    { category: 'pds' },
    { category: 'appointment' },
    { category: 'other' }, // optional, does not raise required count
  ]);
  assert.equal(partial.presentRequired, 2);
  assert.equal(partial.percentage, 25);
});

test('computeProfileCompleteness computes filled ratio cleanly', () => {
  assert.equal(computeProfileCompleteness(null).percentage, 0);
  const res = computeProfileCompleteness({
    plantillaItemNo: 'TCH1-1234',
    tin: '123-456-789',
  });
  assert.equal(res.filled, 2);
  assert.ok(res.percentage > 0 && res.percentage < 100);
});

test('daysUntilDate calculates day delta reliably', () => {
  assert.equal(daysUntilDate('2026-12-31', '2026-12-01'), 30);
  assert.equal(daysUntilDate('2026-11-30', '2026-12-01'), -1);
  assert.equal(daysUntilDate('invalid', '2026-12-01'), null);
});

test('formatControlNumber pads sequences cleanly', () => {
  assert.equal(formatControlNumber('LA', 2026, 7), 'LA-2026-0007');
  assert.equal(formatControlNumber('AT', 2026, 123), 'AT-2026-0123');
});

test('sanitizeUploadFileName removes path traversal and unsafe characters', () => {
  assert.equal(sanitizeUploadFileName('../../secret/file:name?.pdf'), 'file_name_.pdf');
});

test('validate201FileDataUrl accepts safe PDFs and blocks SVG/HTML', () => {
  assert.equal(validate201FileDataUrl('').ok, true);
  assert.equal(validate201FileDataUrl('data:application/pdf;base64,JVBERi0xLjQK').ok, true);
  assert.equal(validate201FileDataUrl('data:image/svg+xml;base64,PHN2Zz4=').ok, false);
  assert.equal(validate201FileDataUrl('javascript:alert(1)').ok, false);
});
