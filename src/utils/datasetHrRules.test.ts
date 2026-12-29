import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildStableHrEmployeeKey,
  DATASET_HR_COLUMNS,
  DATASET_HR_END_COL,
  DATASET_HR_HEADER_PATTERNS,
  DATASET_HR_START_COL,
  mergeHrPersonnelFromDataSetRow,
  normalizeBloodType,
  normalizeDataSetHrField,
  normalizeEmploymentStatus,
  normalizeHrDateString,
  normalizeSalaryGrade,
  normalizeStepIncrement,
} from './datasetHrRules.ts';
import type { HrPersonnelRecord } from '../types/hr.ts';

test('DATASET_HR_COLUMNS start at AM (39) and are strictly contiguous through BG (59)', () => {
  assert.equal(DATASET_HR_START_COL, 39);
  assert.equal(DATASET_HR_END_COL, 59);
  assert.equal(DATASET_HR_COLUMNS.length, 21);
  DATASET_HR_COLUMNS.forEach((col, i) => {
    assert.equal(col.excelCol, DATASET_HR_START_COL + i);
  });
});

test('every DATASET_HR_COLUMNS header matches its own header regex pattern', () => {
  for (const col of DATASET_HR_COLUMNS) {
    const label = col.header.replace(/\s+/g, ' ').trim().toLowerCase();
    const patterns = DATASET_HR_HEADER_PATTERNS[col.key];
    assert.ok(
      patterns.some((p) => p.test(label)),
      `Header "${col.header}" did not match any pattern for ${col.key}`
    );
  }
});

test('date, status, salary grade, step, and blood type normalizers handle spreadsheet variants', () => {
  assert.equal(normalizeHrDateString('2024-06-15'), '2024-06-15');
  assert.equal(normalizeHrDateString('6/15/2024'), '2024-06-15');
  assert.equal(normalizeHrDateString('2024/06/15'), '2024-06-15');
  assert.equal(normalizeHrDateString('2024-02-30'), '');
  assert.equal(normalizeHrDateString(''), '');

  assert.equal(normalizeEmploymentStatus('permanent'), 'Permanent');
  assert.equal(normalizeEmploymentStatus('Job Order'), 'Job Order / COS');
  assert.equal(normalizeEmploymentStatus('COS'), 'Job Order / COS');
  assert.equal(normalizeEmploymentStatus('Temporary'), 'Provisional');
  assert.equal(normalizeEmploymentStatus(''), '');

  assert.equal(normalizeSalaryGrade('11'), 'SG 11');
  assert.equal(normalizeSalaryGrade('sg-13'), 'SG 13');
  assert.equal(normalizeSalaryGrade(''), '');

  assert.equal(normalizeStepIncrement('3'), 'Step 3');
  assert.equal(normalizeStepIncrement('step 2'), 'Step 2');
  assert.equal(normalizeStepIncrement(''), '');

  assert.equal(normalizeBloodType('o +'), 'O+');
  assert.equal(normalizeDataSetHrField('dateOfOriginalAppointment', '01/05/2019'), '2019-01-05');
});

test('buildStableHrEmployeeKey reuses existing HR key by empNo or normalized name', () => {
  const existingHr = [
    { employeeKey: 'emp_custom_1', empNo: '1234567', fullName: 'DELA CRUZ, JUAN' },
    { employeeKey: 'emp_custom_2', empNo: '', fullName: 'SANTOS, MARIA L.' },
  ];
  assert.equal(buildStableHrEmployeeKey('1234567', 'DIFFERENT NAME', existingHr), 'emp_custom_1');
  assert.equal(buildStableHrEmployeeKey('', '  santos,   maria l. ', existingHr), 'emp_custom_2');
  assert.equal(buildStableHrEmployeeKey('7654321', 'REYES, ANA', existingHr), 'empno_7654321');
  assert.equal(buildStableHrEmployeeKey('', 'REYES, ANA', existingHr), 'hr_reyes_ana');
});

test('mergeHrPersonnelFromDataSetRow preserves existing HR fields when Excel cells are blank', () => {
  const existing: HrPersonnelRecord = {
    id: 10,
    employeeKey: 'empno_1234567',
    empNo: '1234567',
    fullName: 'DELA CRUZ, JUAN',
    department: 'JHS',
    positionTitle: 'Teacher I',
    plantillaItemNo: 'OSEC-DECSB-TCH1-0001',
    employmentStatus: 'Permanent',
    salaryGrade: 'SG 11',
    stepIncrement: 'Step 2',
    dateOfOriginalAppointment: '2020-06-01',
    dateOfLastPromotion: '',
    tin: '123-456-789-000',
    gsisNo: '2000123456',
    philhealthNo: '01-234567890-1',
    pagibigNo: '1234-5678-9012',
    prcLicenseNo: '0987654',
    prcExpiryDate: '2028-05-01',
    highestEducation: 'MAEd',
    eligibility: 'RA 1080 (LET)',
    bloodType: 'O+',
    mobileNumber: '09171234567',
    email: 'juan@deped.gov.ph',
    residentialAddress: 'Sample Street',
    emergencyContactName: 'Maria Dela Cruz',
    emergencyContactRelation: 'Spouse',
    emergencyContactPhone: '09181234567',
    notes: 'Existing note',
  };

  const merged = mergeHrPersonnelFromDataSetRow(
    {
      empNo: '1234567',
      fullName: 'DELA CRUZ, JUAN',
      department: 'JHS',
      positionTitle: 'Teacher III',
      email: '',
      fields: {
        salaryGrade: 'SG 13',
        tin: '',
      },
    },
    'empno_1234567',
    existing
  );

  assert.equal(merged.positionTitle, 'Teacher III');
  assert.equal(merged.salaryGrade, 'SG 13');
  assert.equal(merged.tin, '123-456-789-000');
  assert.equal(merged.plantillaItemNo, 'OSEC-DECSB-TCH1-0001');
  assert.equal(merged.email, 'juan@deped.gov.ph');
  assert.equal(merged.notes, 'Existing note');
});
