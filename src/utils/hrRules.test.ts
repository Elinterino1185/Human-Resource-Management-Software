import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPendingFilingRef,
  calculateCalendarDaysInclusive,
  calculateTimeDurationLabel,
  calculateWorkingDaysInclusive,
  compute201Completeness,
  computeNextYearlySequence,
  computeProfileCompleteness,
  daysUntilDate,
  detectSupportedFileMimeFromHeader,
  findOverlappingActiveFilings,
  formatControlNumber,
  formatShortDateRange,
  formatShortMonthDate,
  formatTimeRange12h,
  hasOfficialTrackingNumber,
  listWeekdaysInRange,
  MAX_201_FILE_MB,
  MAX_MEMO_FILE_MB,
  sanitizeUploadFileName,
  validate201FileDataUrl,
  validateMemoFileDataUrl,
} from './hrRules';
import { validateLeaveFilingRules } from './cscLeaveRules';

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

test('formatControlNumber pads sequences cleanly with School ID convention', () => {
  assert.equal(formatControlNumber('AL', 2026, 1, '303646'), '303646-AL-2026-001');
  assert.equal(formatControlNumber('AT', 2026, 12, '303646'), '303646-AT-2026-012');
  assert.equal(formatControlNumber('LS', 2026, 123, ' 303646 '), '303646-LS-2026-123');
  assert.equal(formatControlNumber('AL', 2026, 7), 'AL-2026-007');
  assert.equal(formatControlNumber('HR', 2026, 12), 'HR-2026-0012');
  assert.equal(formatControlNumber('PU', 2026, 3), 'PU-2026-0003');
  assert.equal(buildPendingFilingRef('AL', 5, '303646'), `REQ-303646-AL-${new Date().getFullYear()}-005`);
  assert.equal(hasOfficialTrackingNumber('303646-AL-2026-001'), true);
  assert.equal(hasOfficialTrackingNumber('303646-AT-2026-012'), true);
  assert.equal(hasOfficialTrackingNumber('303646-LS-2026-123'), true);
  assert.equal(hasOfficialTrackingNumber('LA-2026-0007'), true);
  assert.equal(hasOfficialTrackingNumber('REQ-303646-AL-2026-001'), false);
  assert.equal(hasOfficialTrackingNumber('TMP-AL-abc-123'), false);
  assert.equal(
    computeNextYearlySequence(
      ['303646-AL-2026-001', 'LA-2026-0004', '303646-AL-2025-099', 'REQ-303646-AL-2026-050'],
      ['AL', 'LA'],
      2026
    ),
    5
  );
});

test('formatShortMonthDate and formatTimeRange12h match DepEd form date style', () => {
  assert.equal(formatShortMonthDate('2026-12-04'), 'Dec. 4, 2026');
  assert.equal(formatShortMonthDate('2026-05-04'), 'May 4, 2026');
  assert.equal(formatShortDateRange('2026-12-04', '2026-12-04'), 'Dec. 4, 2026');
  assert.equal(formatShortDateRange('2026-12-04', '2026-12-06'), 'Dec. 4, 2026 – Dec. 6, 2026');
  assert.equal(calculateTimeDurationLabel('08:30', '11:00'), '2 hrs 30 mins');
  assert.equal(calculateTimeDurationLabel('14:00', '13:00'), '');
  assert.equal(formatTimeRange12h('08:30', '13:15'), '08:30 AM - 01:15 PM');
});

test('sanitizeUploadFileName removes path traversal and unsafe characters', () => {
  assert.equal(sanitizeUploadFileName('../../secret/file:name?.pdf'), 'file_name_.pdf');
});

test('validate201FileDataUrl and validateMemoFileDataUrl enforce safe formats and updated size limits', () => {
  assert.equal(validate201FileDataUrl('').ok, true);
  assert.equal(validate201FileDataUrl('data:application/pdf;base64,JVBERi0xLjQK').ok, true);
  assert.equal(validate201FileDataUrl('data:image/svg+xml;base64,PHN2Zz4=').ok, false);
  assert.equal(validate201FileDataUrl('javascript:alert(1)').ok, false);
  assert.equal(validateMemoFileDataUrl('data:image/png;base64,iVBORw0KGgo=').ok, true);
  assert.equal(validateMemoFileDataUrl('data:text/html;base64,PGh0bWw+').ok, false);

  assert.equal(MAX_201_FILE_MB, 15);
  assert.equal(MAX_MEMO_FILE_MB, 50);

  // 6 MB passes 15 MB 201 limit; >15 MB fails
  const sixMbPdf = `data:application/pdf;base64,${'AAAA'.repeat(2 * 1024 * 1024)}`;
  assert.equal(validate201FileDataUrl(sixMbPdf).ok, true);
  const sixteenMbPdf = `data:application/pdf;base64,${'AAAA'.repeat(5_500_000)}`;
  assert.equal(validate201FileDataUrl(sixteenMbPdf).ok, false);

  // 16 MB passes 50 MB School Memo/Calendar limit; >50 MB fails
  assert.equal(validateMemoFileDataUrl(sixteenMbPdf).ok, true);
  const fiftyOneMbPdf = `data:application/pdf;base64,${'AAAA'.repeat(17_500_000)}`;
  assert.equal(validateMemoFileDataUrl(fiftyOneMbPdf).ok, false);
});

test('detectSupportedFileMimeFromHeader validates PDF, PNG, JPEG, WebP without base64 conversion', () => {
  assert.deepEqual(
    detectSupportedFileMimeFromHeader(Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]), 'memo'),
    { ok: true, mimeType: 'application/pdf' }
  );
  assert.deepEqual(
    detectSupportedFileMimeFromHeader(
      Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      'memo'
    ),
    { ok: true, mimeType: 'image/png' }
  );
  assert.deepEqual(
    detectSupportedFileMimeFromHeader(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]), '201'),
    { ok: true, mimeType: 'image/jpeg' }
  );
  assert.deepEqual(
    detectSupportedFileMimeFromHeader(
      Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]),
      'memo'
    ),
    { ok: true, mimeType: 'image/webp' }
  );
  assert.equal(
    detectSupportedFileMimeFromHeader(Uint8Array.from([0x3c, 0x73, 0x76, 0x67, 0x3e]), 'memo').ok,
    false
  );
});

test('validateLeaveFilingRules enforces non-backdating, Wellness caps, SPL cap, teaching rules, and VL LWOP warning', () => {
  // Non-backdating
  assert.equal(
    validateLeaveFilingRules({
      leaveTypeId: 'sl_paid',
      startDate: '2026-12-01',
      endDate: '2026-12-01',
      workingDays: 1,
      todayIso: '2026-12-10',
    }).ok,
    false
  );

  // Wellness Leave max 3 consecutive days
  assert.equal(
    validateLeaveFilingRules({
      leaveTypeId: 'wellness',
      startDate: '2026-12-14',
      endDate: '2026-12-17',
      workingDays: 4,
      todayIso: '2026-12-10',
    }).ok,
    false
  );

  // Wellness Leave 5-day yearly cap
  assert.equal(
    validateLeaveFilingRules({
      leaveTypeId: 'wellness',
      startDate: '2026-12-14',
      endDate: '2026-12-16',
      workingDays: 3,
      todayIso: '2026-12-10',
      existingLeaves: [
        { leaveTypeId: 'wellness', startDate: '2026-06-01', workingDays: 3, status: 'Approved' },
      ],
    }).ok,
    false
  );

  // SPL 3-day yearly cap & non-teaching restriction
  assert.equal(
    validateLeaveFilingRules({
      leaveTypeId: 'spl',
      startDate: '2026-12-14',
      endDate: '2026-12-15',
      workingDays: 2,
      todayIso: '2026-12-10',
      employee: { department: 'JHS', positionTitle: 'Teacher I', personnelCategory: 'teaching' },
    }).ok,
    false
  );

  // VL insufficient credits returns ok=true with LWOP warning
  const vlWarn = validateLeaveFilingRules({
    leaveTypeId: 'vl_paid',
    startDate: '2026-12-14',
    endDate: '2026-12-18',
    workingDays: 5,
    todayIso: '2026-12-10',
    employee: { department: 'NTP', positionTitle: 'ADAS II', personnelCategory: 'non_teaching' },
    availableCredits: { vlRemaining: 2 },
  });
  assert.equal(vlWarn.ok, true);
  assert.equal(vlWarn.paidDays, 2);
  assert.equal(vlWarn.lwopDays, 3);
  assert.ok(vlWarn.warning && vlWarn.warning.includes('LWOP'));
});

test('findOverlappingActiveFilings detects overlapping active leaves, travels, and locators only', () => {
  const conflicts = findOverlappingActiveFilings({
    employeeKey: 'emp-1',
    startDate: '2026-12-15',
    endDate: '2026-12-16',
    leaves: [
      {
        id: 1,
        controlNo: 'LA-2026-0001',
        employeeKey: 'emp-1',
        employeeName: 'A',
        empNo: '1',
        department: 'JHS',
        positionTitle: 'T1',
        monthlySalary: 0,
        leaveTypeId: 'wellness',
        leaveTypeLabel: 'Wellness Leave',
        withPay: true,
        dateFiled: '2026-12-10',
        startDate: '2026-12-15',
        endDate: '2026-12-15',
        workingDays: 1,
        commutation: 'Not Requested',
        locationDetail: '',
        reason: '',
        creditBalanceAtFiling: 5,
        status: 'Approved',
        approverName: '',
        approverRemarks: '',
        decidedAt: '',
        postedToDtr: false,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 2,
        controlNo: 'LA-2026-0002',
        employeeKey: 'emp-1',
        employeeName: 'A',
        empNo: '1',
        department: 'JHS',
        positionTitle: 'T1',
        monthlySalary: 0,
        leaveTypeId: 'wellness',
        leaveTypeLabel: 'Wellness Leave',
        withPay: true,
        dateFiled: '2026-12-10',
        startDate: '2026-12-15',
        endDate: '2026-12-16',
        workingDays: 2,
        commutation: 'Not Requested',
        locationDetail: '',
        reason: '',
        creditBalanceAtFiling: 5,
        status: 'Cancelled',
        approverName: '',
        approverRemarks: '',
        decidedAt: '',
        postedToDtr: false,
        createdAt: '',
        updatedAt: '',
      },
    ],
    locators: [
      {
        id: 9,
        controlNo: 'LS-2026-0009',
        employeeKey: 'emp-1',
        employeeName: 'A',
        empNo: '1',
        department: 'JHS',
        positionTitle: 'T1',
        permanentStation: '',
        dateFiled: '2026-12-10',
        locatorDate: '2026-12-16',
        timeRange: '08:00 AM - 12:00 PM',
        locatorType: 'On Official Business',
        destination: 'Division Office',
        purpose: 'Submit report',
        status: 'Pending',
        approverName: '',
        approverRemarks: '',
        decidedAt: '',
        postedToDtr: false,
        createdAt: '',
        updatedAt: '',
      },
    ],
  });
  assert.equal(conflicts.length, 2);
  assert.deepEqual(
    conflicts.map((c) => c.controlNo),
    ['LA-2026-0001', 'LS-2026-0009']
  );
});

