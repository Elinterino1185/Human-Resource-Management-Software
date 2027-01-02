import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCsForm48PdfBlob,
  buildCsForm48PdfDoc,
  buildCsForm48PdfFilename,
} from './csForm48Pdf';
import { computeEmployeeAttendance } from './dtrEngine';
import type { EmployeeMonthlySheet, SchoolEmployee, SchoolSettings } from '../types/dtr';

const regularDay = {
  amIn: '07:30',
  amOut: '12:00',
  pmIn: '13:00',
  pmOut: '16:30',
};

const sampleEmployee: SchoolEmployee = {
  id: 'emp-001',
  sheetTabName: 'DELA CRUZ',
  name: 'DELA CRUZ, JUAN P.',
  empNo: '5814261',
  positionTitle: 'Teacher II',
  department: 'SHS',
  status: 'P',
  basicMonthlySalary: 29165,
  peraAca: 2000,
  dob: '1990-01-15',
  email: 'juan@deped.gov.ph',
  scheduleType: 'fixed',
  schedule: {
    mon: { ...regularDay },
    tue: { ...regularDay },
    wed: { ...regularDay },
    thu: { ...regularDay },
    fri: { ...regularDay },
  },
};

const sampleSheet: EmployeeMonthlySheet = {
  employeeId: 'emp-001',
  month: 12,
  year: 2026,
  entries: {
    1: {
      day: 1,
      amIn: '07:32',
      amOut: '12:00',
      pmIn: '13:00',
      pmOut: '16:35',
      rawRemark: '',
      excuseType: 'none',
    },
  },
  reasonOverride: 'NONE',
  divisionAction: 'NONE',
};

const sampleSettings: SchoolSettings = {
  schoolName: 'Sample National High School',
  regionDivision: 'Region V',
  stationCode: '123',
  defaultPeraAca: 2000,
  workingDaysPerMonth: 22,
  minutesPerDay: 480,
  graceMinutes: 0,
  halfDayRule: 'scheduled',
  countWeekendsAsRest: true,
  preparedByName: 'Admin Officer',
  preparedByTitle: 'AO II',
  certifiedByName: 'Maria Clara',
  certifiedByTitle: 'Principal I',
  approvedByName: 'Schools Division Superintendent',
  approvedByTitle: 'SDS',
  holidaysByMonth: {},
};

const sampleSummary = computeEmployeeAttendance(
  sampleEmployee,
  sampleSheet,
  12,
  2026,
  sampleSettings
);

test('buildCsForm48PdfDoc produces a valid single-page Letter PDF', () => {
  const doc = buildCsForm48PdfDoc({
    summary: sampleSummary,
    header: {
      schoolName: 'Sample National High School',
      certifiedByName: 'Maria Clara',
      certifiedByTitle: 'Principal I',
    },
    scheduleSummary: 'Fixed (07:30 AM - 04:30 PM)',
  });

  assert.equal(doc.getNumberOfPages(), 1);
  const output = doc.output('arraybuffer');
  const bytes = new Uint8Array(output);
  const magic = String.fromCharCode(...bytes.slice(0, 5));
  assert.equal(magic, '%PDF-');
  assert.ok(bytes.byteLength > 1000);
});

test('buildCsForm48PdfBlob and buildCsForm48PdfFilename return PDF blob and safe filename', async () => {
  const blob = buildCsForm48PdfBlob({ summary: sampleSummary });
  assert.equal(blob.type, 'application/pdf');
  const buf = new Uint8Array(await blob.arrayBuffer());
  assert.equal(String.fromCharCode(...buf.slice(0, 5)), '%PDF-');

  const fileName = buildCsForm48PdfFilename(sampleSummary);
  assert.equal(fileName, 'DELA_CRUZ_JUAN_P_CS_Form_48_December_2026.pdf');
});
