import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanOcrTextLines,
  extractRecordFromLines,
  groupSpansIntoLines,
  inferIdentityFromFileName,
} from './offlineDtrPdfParser.ts';

test('inferIdentityFromFileName parses DepEd biometric PDF filenames', () => {
  const info = inferIdentityFromFileName(
    'ABELLON, RAMIL BUENA_2612017442_December 2026.pdf',
    1,
    2025
  );
  assert.equal(info.employeeName, 'ABELLON, RAMIL BUENA');
  assert.equal(info.empNo, '2612017442');
  assert.equal(info.month, 12);
  assert.equal(info.year, 2026);
});

test('groupSpansIntoLines joins split digit spans into intact timestamps', () => {
  const lines = groupSpansIntoLines([
    { x: 10, y: 100, w: 6, h: 10, str: '1' },
    { x: 40, y: 100, w: 6, h: 10, str: '0' },
    { x: 46, y: 100, w: 6, h: 10, str: '7' },
    { x: 52, y: 100, w: 3, h: 10, str: ':' },
    { x: 55, y: 100, w: 6, h: 10, str: '2' },
    { x: 61, y: 100, w: 6, h: 10, str: '9' },
    { x: 100, y: 100, w: 28, h: 10, str: '12:01' },
    { x: 150, y: 100, w: 28, h: 10, str: '13:00' },
    { x: 200, y: 100, w: 28, h: 10, str: '17:02' },
  ]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0], '1 07:29 12:01 13:00 17:02');
});

test('extractRecordFromLines handles date-prefixed rows, spaced colons, and A/P suffixes', () => {
  const rec = extractRecordFromLines(
    [
      'Daily Time Record',
      'For the month of December 2026',
      '2026-12-01 07 : 30 AM 12:00 PM 1:00 PM 5:02P',
      '12/02 7:28A 12:03 1:02 5:01',
      'Thu 03 07:35 12:00 13:00 17:00',
    ],
    12,
    2026,
    'ADAYO, MANUEL DELA VEGA JR._5811542_December 2026.pdf'
  );
  assert.ok(rec);
  assert.equal(rec.employeeName, 'ADAYO, MANUEL DELA VEGA JR.');
  assert.equal(rec.empNo, '5811542');
  assert.equal(rec.month, 12);
  assert.equal(rec.year, 2026);
  assert.equal(rec.entries.length, 3);
  assert.equal(rec.entries[0].day, 1);
  assert.equal(rec.entries[0].amIn, '07:30');
  assert.equal(rec.entries[0].pmOut, '17:02');
  assert.equal(rec.entries[1].day, 2);
  assert.equal(rec.entries[1].amIn, '07:28');
  assert.equal(rec.entries[1].pmOut, '17:01');
  assert.equal(rec.entries[2].day, 3);
  assert.equal(rec.entries[2].amIn, '07:35');
});

test('cleanOcrTextLines repairs misread days, punctuation, letters, and merged timestamps', () => {
  const cleaned = cleanOcrTextLines(
    [
      '| I | O7;29 l2:OO 13,01 17:02 |',
      'll 07291201 13:00 17:0l',
      'S 07:3O 12:01 13:00 1705',
    ].join('\n')
  );
  assert.equal(cleaned[0], '1 07:29 12:00 13:01 17:02');
  assert.equal(cleaned[1], '11 07:29 12:01 13:00 17:01');
  assert.equal(cleaned[2], '5 07:30 12:01 13:00 17:05');
});

test('extractRecordFromLines collapses doubled two-up Form 48 employee names', () => {
  const rec = extractRecordFromLines(
    [
      'Daily Time Record',
      'For the month of December 2026',
      'Name: ABUNDABAR, RENE BELLEZA II ABUNDABAR. RENE BELLEZA II',
      '1 07:29 12:01 13:00 17:02',
    ],
    12,
    2026
  );
  assert.ok(rec);
  assert.equal(rec.employeeName, 'ABUNDABAR, RENE BELLEZA II');
});
