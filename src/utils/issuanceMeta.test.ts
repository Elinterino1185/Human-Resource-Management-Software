import assert from 'node:assert/strict';
import test from 'node:test';
import { humanizeFileName, inferIssuanceMetadataFromText } from './issuanceMeta';

test('humanizeFileName strips extension and cleans separators', () => {
  assert.equal(humanizeFileName('SM-042_INSET_Schedule_2026.pdf'), 'SM 042 INSET Schedule 2026');
});

test('inferIssuanceMetadataFromText parses DepEd School Memorandum headers and SUBJECT line', () => {
  const sample = `
    Republic of the Philippines
    Department of Education
    Schools Division Office
    School Memorandum No. 042, s. 2026
    December 15, 2026
    SUBJECT: Schedule of Mid-Year INSET and Classroom Preparation
    All teaching and non-teaching personnel are advised to attend on January 5, 2027.
  `;
  const result = inferIssuanceMetadataFromText('sm-042.pdf', sample, 'memo', '2026-12-30');
  assert.equal(result.memoNumber, 'No. 042, s. 2026');
  assert.equal(result.series, '2026');
  assert.equal(result.issuedDate, '2026-12-15');
  assert.match(result.title, /Schedule of Mid-Year INSET/i);
  assert.ok(result.description.length > 20);
  assert.ok(result.extractedText.includes('teaching and non-teaching'));
});

test('inferIssuanceMetadataFromText detects calendar month and school year', () => {
  const sample = `
    Monthly Calendar of Activities
    January 2027
    Jan 4 - Resumption of Classes
    Jan 15 - Faculty Conference
  `;
  const result = inferIssuanceMetadataFromText('calendar_jan_2027.pdf', sample, 'calendar', '2026-12-30');
  assert.equal(result.calendarMonth, 'January 2027');
  assert.equal(result.series, '2027');
  assert.match(result.title, /Calendar/i);
});
