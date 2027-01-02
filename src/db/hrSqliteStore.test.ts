import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getDtrSourceFileRecord,
  initSqliteStore,
  isBlobRef,
  listStoredDtrSourceKeys,
  resolveBlobPath,
  saveBlobFromDataUrl,
  upsertDtrSourceFileLinks,
} from '../../serverSqlite';
import {
  applySyncSnapshotToSqlite,
  bulkUpsertHrPersonnelSqlite,
  createHr201DocumentSqlite,
  createHrDocRequestSqlite,
  createHrLeaveApplicationSqlite,
  createHrLocatorSlipSqlite,
  createHrProfileUpdateSqlite,
  createHrSchoolMemoSqlite,
  updateHrSchoolMemoSqlite,
  createHrTravelAuthoritySqlite,
  deleteHr201DocumentSqlite,
  deleteHrSchoolMemoSqlite,
  findOverlappingFilingsSqlite,
  getHr201DocumentFileSqlite,
  getHrDocRequestAttachmentSqlite,
  getHrEmployeeAccountByLoginSqlite,
  getHrLeaveByIdSqlite,
  getHrPersonnelByKeySqlite,
  getHrSchoolMemoFileSqlite,
  getHrSummarySqlite,
  listHrDocRequestsSqlite,
  listHrLeaveApplicationsSqlite,
  listHrPersonnelSqlite,
  listHrProfileUpdatesSqlite,
  listHrSchoolMemosSqlite,
  listHrTravelAuthoritiesSqlite,
  supersedeOverlappingFilingsSqlite,
  updateHr201DocumentStatusSqlite,
  updateHrDocRequestStatusSqlite,
  updateHrLeaveStatusSqlite,
  updateHrProfileUpdateStatusSqlite,
  upsertHrEmployeeAccountSqlite,
} from './hrSqliteStore';

test('SQLite HR store handles personnel bulk import, 201 docs, leaves, travel, accounts, and sync snapshot offline', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-sqlite-test-'));
  try {
    await initSqliteStore(tempDir);

    const savedRoster = await bulkUpsertHrPersonnelSqlite([
      {
        employeeKey: 'emp-001',
        empNo: '4829103',
        fullName: 'DELA CRUZ, JUAN',
        department: 'JHS',
        positionTitle: 'Teacher III',
        plantillaItemNo: 'TCH3-1234',
        employmentStatus: 'Permanent',
        salaryGrade: 'SG 13',
        stepIncrement: 'Step 2',
        dateOfOriginalAppointment: '2018-06-15',
        dateOfLastPromotion: '2022-07-01',
        tin: '123-456-789',
        gsisNo: 'GSIS-001',
        philhealthNo: 'PH-001',
        pagibigNo: 'HDMF-001',
        prcLicenseNo: 'PRC-001',
        prcExpiryDate: '2027-08-12',
        highestEducation: 'Master of Arts in Education',
        eligibility: 'RA 1080 (LET)',
        bloodType: 'O+',
        mobileNumber: '09171234567',
        email: 'juan.delacruz@deped.gov.ph',
        residentialAddress: 'Quezon City',
        emergencyContactName: 'Maria Dela Cruz',
        emergencyContactRelation: 'Spouse',
        emergencyContactPhone: '09179998888',
        notes: 'Adviser',
      },
      {
        employeeKey: 'emp-002',
        empNo: '4829104',
        fullName: 'SANTOS, ANA',
        department: 'SHS',
        positionTitle: 'Master Teacher I',
        plantillaItemNo: '',
        employmentStatus: 'Permanent',
        salaryGrade: 'SG 18',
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
        bloodType: '',
        mobileNumber: '',
        email: '',
        residentialAddress: '',
        emergencyContactName: '',
        emergencyContactRelation: '',
        emergencyContactPhone: '',
        notes: '',
      },
    ]);

    assert.equal(savedRoster.length, 2);
    const listedPersonnel = await listHrPersonnelSqlite();
    assert.equal(listedPersonnel.length, 2);
    assert.equal(listedPersonnel[0].fullName, 'DELA CRUZ, JUAN');
    assert.equal(listedPersonnel[0].tin, '123-456-789');

    const doc = await createHr201DocumentSqlite({
      employeeKey: 'emp-001',
      employeeName: 'DELA CRUZ, JUAN',
      category: 'pds',
      documentTitle: 'Personal Data Sheet',
      documentNumber: 'PDS-2026',
      dateIssued: '2026-01-10',
      expiryDate: '',
      fileName: 'pds.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 128,
      fileDataUrl: 'data:application/pdf;base64,JVBERi0xLjQK',
      remarks: '',
      uploadedBy: 'admin',
    });
    assert.equal(doc.hasFile, true);
    assert.equal(doc.verificationStatus, 'Pending');

    const verified = await updateHr201DocumentStatusSqlite(doc.id, 'Verified', 'Checked original');
    assert.equal(verified?.verificationStatus, 'Verified');
    const filePayload = await getHr201DocumentFileSqlite(doc.id);
    assert.equal(filePayload?.fileName, 'pds.pdf');
    assert.equal(isBlobRef(filePayload?.fileDataUrl || ''), true);
    const docBlobPath = resolveBlobPath(filePayload?.fileDataUrl || '');
    assert.ok(docBlobPath && fs.existsSync(docBlobPath));

    const leave = await createHrLeaveApplicationSqlite({
      employeeKey: 'emp-001',
      employeeName: 'DELA CRUZ, JUAN',
      empNo: '4829103',
      department: 'JHS',
      positionTitle: 'Teacher III',
      monthlySalary: 34421,
      leaveTypeId: 'vl_paid',
      leaveTypeLabel: 'Vacation Leave',
      withPay: true,
      dateFiled: '2026-12-01',
      startDate: '2026-12-15',
      endDate: '2026-12-16',
      workingDays: 2,
      commutation: 'Not Requested',
      locationDetail: 'Manila',
      reason: 'Personal trip',
      creditBalanceAtFiling: 12.5,
    });
    assert.match(leave.controlNo, /^AL-2026-\d{3}$/);
    const approvedLeave = await updateHrLeaveStatusSqlite(leave.id, {
      status: 'Approved',
      approverName: 'Principal Reyes',
      postedToDtr: true,
    });
    assert.equal(approvedLeave?.status, 'Approved');
    assert.equal(approvedLeave?.postedToDtr, true);

    const travel = await createHrTravelAuthoritySqlite({
      employeeKey: 'emp-001',
      employeeName: 'DELA CRUZ, JUAN',
      empNo: '4829103',
      department: 'JHS',
      positionTitle: 'Teacher III',
      accompanyingPersonnel: [
        { employeeKey: 'emp-002', name: 'SANTOS, ANA', positionTitle: 'Master Teacher I' },
      ],
      dateFiled: '2026-12-02',
      travelScope: 'Outside Division / Regional',
      travelType: 'Official Business',
      destination: 'Cebu City',
      venue: 'Regional Office',
      purpose: 'Curriculum Workshop',
      memoReference: 'RM 123',
      startDate: '2026-12-18',
      endDate: '2026-12-19',
      estimatedDays: 2,
      fundSource: 'School MOOE',
      estimatedExpense: 3500,
      itineraryNotes: 'Flight',
    });
    assert.match(travel.controlNo, /^AT-2026-\d{3}$/);
    assert.equal(travel.accompanyingPersonnel.length, 1);

    await upsertHrEmployeeAccountSqlite({
      employeeKey: 'emp-001',
      employeeName: 'DELA CRUZ, JUAN',
      empNo: '4829103',
      department: 'JHS',
      positionTitle: 'Teacher III',
      username: 'juan.delacruz',
      passwordHash: 'salt:hash',
      googleEmail: 'juan@deped.gov.ph',
      active: true,
      mustChangePassword: true,
    });
    const loginLookup = await getHrEmployeeAccountByLoginSqlite('4829103');
    assert.equal(loginLookup?.username, 'juan.delacruz');

    await assert.rejects(
      () =>
        upsertHrEmployeeAccountSqlite({
          employeeKey: 'emp-002',
          employeeName: 'SANTOS, ANA',
          empNo: '4829104',
          department: 'SHS',
          positionTitle: 'Master Teacher I',
          username: 'juan.delacruz',
          passwordHash: 'salt:hash',
          googleEmail: '',
          active: true,
        }),
      /already assigned/i
    );

    const summary = await getHrSummarySqlite();
    assert.equal(summary.personnelCount, 2);
    assert.equal(summary.totalDocuments, 1);
    assert.equal(summary.verifiedDocuments, 1);
    assert.equal(summary.approvedLeaves, 1);
    assert.equal(summary.pendingTravels, 1);

    const syncCounts = await applySyncSnapshotToSqlite({
      personnel: listedPersonnel,
      documents: [{ ...doc, remarks: 'Synced' }],
      leaves: await listHrLeaveApplicationsSqlite(),
      travels: await listHrTravelAuthoritiesSqlite(),
      accounts: [],
    });
    assert.equal(syncCounts.personnelUpserted, 2);
    assert.equal(syncCounts.leavesUpserted, 1);
    assert.equal(syncCounts.travelsUpserted, 1);

    assert.equal(await deleteHr201DocumentSqlite(doc.id), true);

    // Document Requests CRUD
    const docReq = await createHrDocRequestSqlite({
      employeeKey: 'emp-001',
      employeeName: 'DELA CRUZ, JUAN',
      empNo: '4829103',
      department: 'JHS',
      positionTitle: 'Teacher III',
      docType: 'Certificate of Employment',
      otherDocType: '',
      purpose: 'GSIS Loan Application',
      firstDayOfService: '',
      attachmentFileName: '',
      attachmentMimeType: '',
      attachmentSizeBytes: 0,
      attachmentDataUrl: '',
    });
    assert.match(docReq.controlNo, /^HR-\d{4}-\d{4}$/);
    const readyDocReq = await updateHrDocRequestStatusSqlite(docReq.id, {
      status: 'Ready',
      hrRemarks: 'Signed by Principal',
      processedBy: 'HR Admin',
    });
    assert.equal(readyDocReq?.status, 'Ready');
    assert.equal((await listHrDocRequestsSqlite('emp-001')).length, 1);
    assert.equal((await getHrDocRequestAttachmentSqlite(docReq.id))?.fileDataUrl, '');

    // Profile Update & Apply to Personnel 201
    const pu = await createHrProfileUpdateSqlite({
      employeeKey: 'emp-001',
      employeeName: 'DELA CRUZ, JUAN',
      empNo: '4829103',
      fieldKey: 'mobileNumber',
      fieldLabel: 'Contact Number',
      currentValue: '09171234567',
      newValue: '09180001122',
      remarks: 'Changed SIM',
    });
    assert.match(pu.controlNo, /^PU-\d{4}-\d{4}$/);
    const approvedPu = await updateHrProfileUpdateStatusSqlite(pu.id, {
      status: 'Approved',
      reviewedBy: 'HR Admin',
      reviewerRemarks: 'Verified ID',
      applyToProfile: true,
    });
    assert.equal(approvedPu?.status, 'Approved');
    assert.equal((await getHrPersonnelByKeySqlite('emp-001'))?.mobileNumber, '09180001122');
    assert.equal((await listHrProfileUpdatesSqlite('emp-001')).length, 1);

    // School Memos & Calendars
    const memo = await createHrSchoolMemoSqlite({
      title: 'School Calendar December 2026',
      memoNumber: 'SM-042',
      series: '2026',
      kind: 'calendar',
      calendarMonth: 'December 2026',
      issuedDate: '2026-12-01',
      description: 'Monthly schedule of activities',
      extractedText: 'Jan 4 - Resumption of Classes',
      fileName: 'cal.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 64,
      fileDataUrl: 'data:application/pdf;base64,JVBERi0xLjQK',
      uploadedBy: 'Admin',
    });
    assert.equal(memo.hasFile, true);
    assert.equal(memo.extractedText, 'Jan 4 - Resumption of Classes');
    const updatedMemo = await updateHrSchoolMemoSqlite(memo.id, {
      description: 'Updated monthly schedule',
      extractedText: 'Jan 4 - Resumption\nJan 15 - Faculty Meeting',
    });
    assert.equal(updatedMemo?.description, 'Updated monthly schedule');
    assert.match(updatedMemo?.extractedText || '', /Faculty Meeting/);
    assert.equal((await listHrSchoolMemosSqlite('calendar')).length, 1);
    const memoFilePayload = await getHrSchoolMemoFileSqlite(memo.id);
    assert.equal(memoFilePayload?.fileName, 'cal.pdf');
    assert.equal(isBlobRef(memoFilePayload?.fileDataUrl || ''), true);
    const memoBlobPath = resolveBlobPath(memoFilePayload?.fileDataUrl || '');
    assert.ok(memoBlobPath && fs.existsSync(memoBlobPath));
    assert.equal(await deleteHrSchoolMemoSqlite(memo.id), true);
    assert.equal(Boolean(memoBlobPath && fs.existsSync(memoBlobPath)), false);

    // Filing Overlap Detection & Supersede
    const locator = await createHrLocatorSlipSqlite({
      employeeKey: 'emp-001',
      employeeName: 'DELA CRUZ, JUAN',
      empNo: '4829103',
      department: 'JHS',
      positionTitle: 'Teacher III',
      permanentStation: 'Main Campus',
      dateFiled: '2026-12-10',
      locatorDate: '2026-12-15',
      timeRange: '08:00 AM - 12:00 PM',
      locatorType: 'On Official Business',
      destination: 'SDO',
      purpose: 'Submit forms',
    });
    const conflicts = await findOverlappingFilingsSqlite({
      employeeKey: 'emp-001',
      startDate: '2026-12-15',
      endDate: '2026-12-15',
      excludeKind: 'locator',
      excludeId: locator.id,
    });
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].controlNo, leave.controlNo);

    const superseded = await supersedeOverlappingFilingsSqlite({
      employeeKey: 'emp-001',
      startDate: '2026-12-15',
      endDate: '2026-12-15',
      supersededByControlNo: locator.controlNo,
      supersededByLabel: 'Locator Slip',
      excludeKind: 'locator',
      excludeId: locator.id,
    });
    assert.equal(superseded.length, 1);
    const updatedLeaveAfterSupersede = await getHrLeaveByIdSqlite(leave.id);
    assert.equal(updatedLeaveAfterSupersede?.status, 'Disapproved');
    assert.match(locator.controlNo, /^LS-2026-\d{3}$/);
    assert.match(updatedLeaveAfterSupersede?.approverRemarks || '', /Superseded by LS-/);

    // DTR source PDFs: shared multi-employee blob + orphan cleanup on replacement
    const blobA = saveBlobFromDataUrl(
      'dtr',
      `data:application/pdf;base64,${Buffer.from('%PDF-1.4\nshared-dtr\n').toString('base64')}`
    ).blobRef;
    const blobB = saveBlobFromDataUrl(
      'dtr',
      `data:application/pdf;base64,${Buffer.from('%PDF-1.4\nindividual-dtr\n').toString('base64')}`
    ).blobRef;
    const pathA = resolveBlobPath(blobA);
    const pathB = resolveBlobPath(blobB);
    assert.ok(pathA && fs.existsSync(pathA));
    assert.ok(pathB && fs.existsSync(pathB));

    await upsertDtrSourceFileLinks({
      blobRef: blobA,
      mimeType: 'application/pdf',
      fileSizeBytes: 128,
      defaultFileName: 'Dec-Bulk.pdf',
      entries: [
        { monthKey: '2026-12', employeeId: 'emp-001', fileName: 'Dec-Bulk.pdf' },
        { monthKey: '2026-12', employeeId: 'emp-002', fileName: 'Dec-Bulk.pdf' },
      ],
    });
    const keysAfterShared = await listStoredDtrSourceKeys();
    assert.ok(keysAfterShared.includes('2026-12::emp-001'));
    assert.ok(keysAfterShared.includes('2026-12::emp-002'));

    // Replace emp-001 with blobB: blobA stays on disk because emp-002 still references it
    await upsertDtrSourceFileLinks({
      blobRef: blobB,
      mimeType: 'application/pdf',
      fileSizeBytes: 256,
      defaultFileName: 'Juan-Dec.pdf',
      entries: [{ monthKey: '2026-12', employeeId: 'emp-001', fileName: 'Juan-Dec.pdf' }],
    });
    assert.equal(fs.existsSync(pathA), true);
    const emp1Rec = await getDtrSourceFileRecord('2026-12', 'emp-001');
    assert.equal(emp1Rec?.blobRef, blobB);
    assert.equal(emp1Rec?.fileName, 'Juan-Dec.pdf');

    // Replace emp-002 with blobB as well: now blobA has zero references and is cleaned up
    await upsertDtrSourceFileLinks({
      blobRef: blobB,
      mimeType: 'application/pdf',
      fileSizeBytes: 256,
      defaultFileName: 'Shared-Updated.pdf',
      entries: [{ monthKey: '2026-12', employeeId: 'emp-002', fileName: 'Shared-Updated.pdf' }],
    });
    assert.equal(fs.existsSync(pathA), false);
    assert.equal(fs.existsSync(pathB), true);

    assert.equal(fs.existsSync(path.join(tempDir, 'payroll-reports.db')), true);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
