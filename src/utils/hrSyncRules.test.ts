import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDocumentSyncKey,
  formatSyncSummary,
  isPrivateOrLoopbackIp,
  mergeLeaveRecords,
  mergePersonnelRecords,
  mergeTravelRecords,
  validateSyncServerUrl,
  validateSyncSnapshotPayload,
} from './hrSyncRules';
import type { HrLeaveApplication, HrPersonnelRecord, HrTravelAuthority } from '../types/hr';

test('validateSyncServerUrl accepts valid public HTTPS URL and returns clean origin', () => {
  const res = validateSyncServerUrl('https://my-school-hr.run.app/hr?foo=1#bar');
  assert.equal(res.ok, true);
  assert.equal(res.origin, 'https://my-school-hr.run.app');
});

test('validateSyncServerUrl rejects HTTP, credentials, localhost, and private IPs', () => {
  assert.equal(validateSyncServerUrl('http://my-school-hr.run.app').ok, false);
  assert.equal(validateSyncServerUrl('https://user:pass@my-school-hr.run.app').ok, false);
  assert.equal(validateSyncServerUrl('https://localhost:3000').ok, false);
  assert.equal(validateSyncServerUrl('https://127.0.0.1').ok, false);
  assert.equal(validateSyncServerUrl('https://169.254.169.254').ok, false);
  assert.equal(validateSyncServerUrl('https://192.168.1.50').ok, false);
  assert.equal(validateSyncServerUrl('https://10.0.0.5').ok, false);
  assert.equal(validateSyncServerUrl('https://[::1]').ok, false);
  assert.equal(validateSyncServerUrl('javascript:alert(1)').ok, false);
});

test('isPrivateOrLoopbackIp catches IPv4 and IPv6 internal ranges', () => {
  assert.equal(isPrivateOrLoopbackIp('10.20.30.40'), true);
  assert.equal(isPrivateOrLoopbackIp('172.16.0.1'), true);
  assert.equal(isPrivateOrLoopbackIp('172.31.255.254'), true);
  assert.equal(isPrivateOrLoopbackIp('172.32.0.1'), false);
  assert.equal(isPrivateOrLoopbackIp('8.8.8.8'), false);
  assert.equal(isPrivateOrLoopbackIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrLoopbackIp('fe80::1'), true);
  assert.equal(isPrivateOrLoopbackIp('2606:4700:4700::1111'), false);
});

test('mergePersonnelRecords prefers newer updatedAt by employeeKey', () => {
  const base: HrPersonnelRecord = {
    employeeKey: 'emp1',
    empNo: '100',
    fullName: 'Santos, Maria',
    department: 'JHS',
    positionTitle: 'Teacher III',
    plantillaItemNo: '',
    employmentStatus: 'Permanent',
    salaryGrade: 'SG 13',
    stepIncrement: 'Step 1',
    dateOfOriginalAppointment: '',
    dateOfLastPromotion: '',
    tin: '',
    gsisNo: '',
    philhealthNo: '',
    pagibigNo: '',
    prcLicenseNo: '',
    prcExpiryDate: '',
    highestEducation: '',
    eligibility: '',
    bloodType: 'O+',
    mobileNumber: '0917-000-0001',
    email: '',
    residentialAddress: '',
    emergencyContactName: '',
    emergencyContactRelation: '',
    emergencyContactPhone: '',
    notes: '',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const newer = { ...base, mobileNumber: '0917-999-9999', updatedAt: '2026-12-20T00:00:00.000Z' };
  const older = { ...base, mobileNumber: '0917-111-1111', updatedAt: '2026-11-01T00:00:00.000Z' };
  assert.equal(mergePersonnelRecords([base], [newer])[0].mobileNumber, '0917-999-9999');
  assert.equal(mergePersonnelRecords([base], [older])[0].mobileNumber, '0917-000-0001');
});

test('mergeLeaveRecords and mergeTravelRecords deduplicate by controlNo', () => {
  const leaveLocal: HrLeaveApplication = {
    id: 1,
    controlNo: 'LA-2026-0001',
    employeeKey: 'emp1',
    employeeName: 'Maria Santos',
    empNo: '100',
    department: 'JHS',
    positionTitle: 'Teacher III',
    monthlySalary: 30000,
    leaveTypeId: 'sl_paid',
    leaveTypeLabel: 'Sick Leave With Pay',
    withPay: true,
    dateFiled: '2026-12-20',
    startDate: '2026-12-21',
    endDate: '2026-12-21',
    workingDays: 1,
    commutation: 'Not Requested',
    locationDetail: 'Within the Philippines',
    reason: 'Checkup',
    creditBalanceAtFiling: 5,
    status: 'Pending',
    approverName: '',
    approverRemarks: '',
    decidedAt: '',
    postedToDtr: false,
    createdAt: '2026-12-20T08:00:00.000Z',
    updatedAt: '2026-12-20T08:00:00.000Z',
  };
  const leaveRemote: HrLeaveApplication = {
    ...leaveLocal,
    id: 42,
    status: 'Approved',
    updatedAt: '2026-12-21T08:00:00.000Z',
  };
  const mergedLeaves = mergeLeaveRecords([leaveLocal], [leaveRemote]);
  assert.equal(mergedLeaves.length, 1);
  assert.equal(mergedLeaves[0].status, 'Approved');

  const travel: HrTravelAuthority = {
    id: 1,
    controlNo: 'AT-2026-0001',
    employeeKey: 'emp1',
    employeeName: 'Maria Santos',
    empNo: '100',
    department: 'JHS',
    positionTitle: 'Teacher III',
    accompanyingPersonnel: [],
    dateFiled: '2026-12-20',
    travelScope: 'Within Division',
    travelType: 'Official Business',
    destination: 'Division Office',
    venue: '',
    purpose: 'Meeting',
    memoReference: '',
    startDate: '2026-12-22',
    endDate: '2026-12-22',
    estimatedDays: 1,
    fundSource: 'School MOOE',
    estimatedExpense: 0,
    itineraryNotes: '',
    status: 'Pending',
    approverName: '',
    approverRemarks: '',
    decidedAt: '',
    postedToDtr: false,
    createdAt: '2026-12-20T08:00:00.000Z',
    updatedAt: '2026-12-20T08:00:00.000Z',
  };
  assert.equal(mergeTravelRecords([travel], [travel]).length, 1);
});

test('buildDocumentSyncKey normalizes case and trims fields', () => {
  const k1 = buildDocumentSyncKey({
    employeeKey: 'Emp1 ',
    category: 'PDS',
    documentTitle: 'Personal Data Sheet',
    documentNumber: ' 2026-01 ',
    createdAt: '2026-12-29T08:00:00.123Z',
  });
  const k2 = buildDocumentSyncKey({
    employeeKey: 'emp1',
    category: 'pds',
    documentTitle: 'personal data sheet',
    documentNumber: '2026-01',
    createdAt: '2026-12-29T08:00:00.999Z',
  });
  assert.equal(k1, k2);
});

test('validateSyncSnapshotPayload and formatSyncSummary handle valid and invalid inputs', () => {
  assert.equal(validateSyncSnapshotPayload(null).ok, false);
  assert.equal(validateSyncSnapshotPayload({ schemaVersion: 2 }).ok, false);
  const valid = validateSyncSnapshotPayload({
    schemaVersion: 1,
    exportedAt: '2026-12-29T00:00:00.000Z',
    personnel: [],
    documents: [],
    leaves: [],
    travels: [],
    accounts: [],
  });
  assert.equal(valid.ok, true);
  assert.match(
    formatSyncSummary({
      personnel: 2,
      documents: 3,
      filesDownloaded: 1,
      leaves: 4,
      travels: 1,
      accounts: 2,
      persistedToDatabase: true,
    }),
    /2 personnel, 3 201 docs \(1 scans\), 4 leaves, 1 travel orders, 2 accounts/
  );
});
