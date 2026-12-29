import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeEmail,
  normalizeLoginIdentifier,
  pickSelfServiceProfileFields,
  suggestEmployeeUsername,
  validateEmployeePassword,
  validateEmployeeUsername,
} from './employeeAuthRules';

test('normalizeLoginIdentifier lowercases and trims', () => {
  assert.equal(normalizeLoginIdentifier('  EMP-5015080  '), 'emp-5015080');
});

test('normalizeEmail accepts valid emails and rejects invalid ones', () => {
  assert.equal(normalizeEmail(' Teacher.One@DepEd.Gov.PH '), 'teacher.one@deped.gov.ph');
  assert.equal(normalizeEmail('not-an-email'), '');
  assert.equal(normalizeEmail(''), '');
});

test('suggestEmployeeUsername prefers empNo then fullName', () => {
  assert.equal(suggestEmployeeUsername('5015080', 'Maria Santos', 'key_1'), '5015080');
  assert.equal(suggestEmployeeUsername('', 'Maria C. Santos', 'key_1'), 'maria.c.santos');
});

test('validateEmployeeUsername checks length and safe characters', () => {
  assert.equal(validateEmployeeUsername('emp_01').ok, true);
  assert.equal(validateEmployeeUsername('ab').ok, false);
  assert.equal(validateEmployeeUsername('bad name!').ok, false);
});

test('validateEmployeePassword enforces minimum 8 characters', () => {
  assert.equal(validateEmployeePassword('short').ok, false);
  assert.equal(validateEmployeePassword('SafePass123').ok, true);
});

test('pickSelfServiceProfileFields strips privileged HR fields', () => {
  const picked = pickSelfServiceProfileFields({
    mobileNumber: ' 09171234567 ',
    email: ' STAFF@SCHOOL.PH ',
    salaryGrade: 'SG-30',
    plantillaItemNo: 'FAKE',
    employmentStatus: 'Permanent',
    bloodType: 'O+',
  });
  assert.deepEqual(picked, {
    mobileNumber: '09171234567',
    email: 'staff@school.ph',
    bloodType: 'O+',
  });
});
