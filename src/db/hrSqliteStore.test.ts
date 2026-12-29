import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initSqliteStore } from '../../serverSqlite';
import {
  applySyncSnapshotToSqlite,
  bulkUpsertHrPersonnelSqlite,
  createHr201DocumentSqlite,
  createHrLeaveApplicationSqlite,
  createHrTravelAuthoritySqlite,
  deleteHr201DocumentSqlite,
  getHr201DocumentFileSqlite,
  getHrEmployeeAccountByLoginSqlite,
  getHrSummarySqlite,
  listHrLeaveApplicationsSqlite,
  listHrPersonnelSqlite,
  listHrTravelAuthoritiesSqlite,
  updateHr201DocumentStatusSqlite,
  updateHrLeaveStatusSqlite,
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
    assert.match(leave.controlNo, /^LA-2026-\d{4}$/);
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
    assert.match(travel.controlNo, /^AT-2026-\d{4}$/);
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
    assert.equal(fs.existsSync(path.join(tempDir, 'payroll-reports.db')), true);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
