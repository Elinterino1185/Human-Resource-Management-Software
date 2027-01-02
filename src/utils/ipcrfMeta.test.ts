import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractIpcrfPeriodKey,
  matchIpcrfEmployee,
  parseIpcrfMetadataFromText,
} from './ipcrfMeta';

test('parseIpcrfMetadataFromText extracts DepEd IPCRF fields and leaves blank Date of Review empty', () => {
  const sampleText = `
    INDIVIDUAL PERFORMANCE COMMITMENT AND REVIEW FORM (IPCRF)
    Name of Employee: INTERINO, LINO III D.
    Position: Administrative Assistant II
    Bureau/Center/Service/Division: DepEd Camarines Sur - Tinawagan National High School
    Name of Rater: IBARRIENTOS, NERWIN R.
    Review Period: August 2022 - July 2023
    Date of Review: _____________________
    TO BE FILLED OUT DURING PLANNING
    Published on 2025-01-15 for reference only
  `;

  const parsed = parseIpcrfMetadataFromText(sampleText, 'IPCRF_Sample.pdf');
  assert.equal(parsed.employeeName, 'INTERINO, LINO III D.');
  assert.equal(parsed.raterName, 'IBARRIENTOS, NERWIN R.');
  assert.equal(parsed.positionTitle, 'Administrative Assistant II');
  assert.equal(parsed.reviewPeriod, 'August 2022 – July 2023');
  assert.equal(parsed.schoolYear, 'SY 2022-2023');
  assert.equal(parsed.dateReviewed, '');
  assert.equal(parsed.documentTitle, 'IPCRF August 2022 – July 2023');
  assert.equal(parsed.documentNumber, 'SY 2022-2023');
  assert.equal(parsed.periodKey, 'SY 2022-2023');
});

test('parseIpcrfMetadataFromText parses valid Date of Review when filled in', () => {
  const sampleText = `
    Name of Employee: Dela Cruz, Juan P.
    Position: Teacher III
    Name of Rater: Ibarrientos, Nerwin R.
    Review Period: SY 2023-2024
    Date of Review: July 12, 2024
  `;

  const parsed = parseIpcrfMetadataFromText(sampleText, 'Juan_IPCRF.pdf');
  assert.equal(parsed.dateReviewed, '2024-07-12');
  assert.equal(parsed.schoolYear, 'SY 2023-2024');
  assert.equal(parsed.periodKey, 'SY 2023-2024');
});

test('extractIpcrfPeriodKey derives school year or year cleanly', () => {
  assert.equal(
    extractIpcrfPeriodKey({
      documentTitle: 'IPCRF August 2022 – July 2023',
      documentNumber: 'SY 2022-2023',
    }),
    'SY 2022-2023'
  );
  assert.equal(
    extractIpcrfPeriodKey({
      documentTitle: 'IPCRF 2025',
    }),
    '2025'
  );
  assert.equal(
    extractIpcrfPeriodKey({
      documentTitle: 'IPCRF Record',
      dateIssued: '2024-06-30',
    }),
    '2024'
  );
});

test('matchIpcrfEmployee matches First Last III, Last First, and Employee Number cleanly', () => {
  const roster = [
    {
      employeeKey: 'emp-1',
      fullName: 'INTERINO, LINO III D.',
      empNo: '5814261',
      department: 'SHS',
      positionTitle: 'Admin. Assistant II',
    },
    {
      employeeKey: 'emp-2',
      fullName: 'SANTOS, MARIA CLARA R.',
      empNo: '4901234',
      department: 'JHS',
      positionTitle: 'Teacher I',
    },
  ];

  assert.equal(
    matchIpcrfEmployee('Lino Interino III', 'upload.pdf', roster)?.employeeKey,
    'emp-1'
  );
  assert.equal(
    matchIpcrfEmployee('INTERINO, LINO III D.', 'upload.pdf', roster)?.employeeKey,
    'emp-1'
  );
  assert.equal(
    matchIpcrfEmployee('', '4901234_SANTOS_IPCRF.pdf', roster)?.employeeKey,
    'emp-2'
  );
});
