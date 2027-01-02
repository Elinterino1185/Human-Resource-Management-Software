import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  HrDocumentRequest,
  HrLocatorSlip,
  HrTravelAuthority,
  SchoolHeaderInfo,
} from '../types/hr.ts';
import {
  buildCertificatePdfDoc,
  buildCertificatePdfFilename,
  buildLocatorSlipPdfDoc,
  buildLocatorSlipPdfFilename,
  buildTravelAuthorityPdfDoc,
  buildTravelAuthorityPdfFilename,
} from './officialTravelPdf.ts';
import { escapeCsvCell } from '../components/hr/SchoolHeadOversightPanels.tsx';
import { buildCsvContent } from './csvExport.ts';

const SAMPLE_HEADER: SchoolHeaderInfo = {
  schoolName: 'TINAWAGAN NATIONAL HIGH SCHOOL',
  regionDivision: 'REHIYON V-BICOL',
  divisionHeaderLine: 'TANGGAPAN NG MGA PAARALANG PANSANGAY NG CAMARINES SUR',
  schoolAddress: 'PUROK 5, TINAWAGAN, TIGAON, CAMARINES SUR',
  schoolMotto: 'TNHS: Building Character, Cultivating Success.',
  schoolEmail: '302029@deped.gov.ph',
  schoolPhone: '09209441419',
  schoolFacebook: 'https://www.facebook.com/TinawaganNationalHighSchool',
  hrmoName: 'ADMINISTRATIVE OFFICER',
  hrmoTitle: 'Administrative Officer IV',
  certifiedByName: 'NERWIN R. IBARRIENTOS, PhD',
  certifiedByTitle: 'Secondary School Principal II',
  approvedByName: 'NERWIN R. IBARRIENTOS, PhD',
  approvedByTitle: 'Secondary School Principal II',
};

const SAMPLE_LOCATOR: HrLocatorSlip = {
  id: 1,
  controlNo: '302029-LS-2027-001',
  employeeKey: 'emp-1',
  employeeName: 'DELA CRUZ, JUAN P.',
  empNo: '123456',
  department: 'SHS',
  positionTitle: 'Teacher III',
  permanentStation: 'TINAWAGAN NATIONAL HIGH SCHOOL',
  dateFiled: '2027-01-02',
  locatorDate: '2027-01-05',
  timeRange: '08:00 AM – 12:00 PM',
  locatorType: 'On Official Business',
  destination: 'DepEd Division Office, Pili',
  purpose: 'Submit monthly DTR and payroll reports.',
  status: 'Approved',
  approverName: 'NERWIN R. IBARRIENTOS, PhD',
  approverRemarks: '',
  decidedAt: '2027-01-02T09:00:00Z',
  postedToDtr: false,
  createdAt: '2027-01-02T08:00:00Z',
  updatedAt: '2027-01-02T09:00:00Z',
};

const SAMPLE_TRAVEL: HrTravelAuthority = {
  id: 2,
  controlNo: '302029-AT-2027-001',
  employeeKey: 'emp-1',
  employeeName: 'DELA CRUZ, JUAN P.',
  empNo: '123456',
  department: 'SHS',
  positionTitle: 'Teacher III',
  permanentStation: 'TINAWAGAN NATIONAL HIGH SCHOOL',
  accompanyingPersonnel: [],
  dateFiled: '2027-01-02',
  travelScope: 'Within Division',
  travelType: 'Official Business',
  destination: 'Pili, Camarines Sur',
  venue: 'Division Office Hall',
  hostOfActivity: 'SDO Camarines Sur',
  purpose: 'Attend Division HR Training.',
  memoReference: 'DM No. 01, s. 2027',
  startDate: '2027-01-10',
  endDate: '2027-01-12',
  estimatedDays: 3,
  fundSource: 'School MOOE',
  estimatedExpense: 1500,
  itineraryNotes: '',
  status: 'Approved',
  approverName: 'NERWIN R. IBARRIENTOS',
  approverRemarks: '',
  decidedAt: '2027-01-02T10:00:00Z',
  postedToDtr: false,
  createdAt: '2027-01-02T08:30:00Z',
  updatedAt: '2027-01-02T10:00:00Z',
};

test('buildLocatorSlipPdfDoc generates a valid single-page A4 portrait PDF', () => {
  const doc = buildLocatorSlipPdfDoc(SAMPLE_LOCATOR, SAMPLE_HEADER);
  assert.equal(doc.getNumberOfPages(), 1);
  assert.ok(Math.abs(doc.internal.pageSize.getWidth() - 595.28) < 1);
  assert.ok(Math.abs(doc.internal.pageSize.getHeight() - 841.89) < 1);
  const output = doc.output('arraybuffer');
  assert.ok(output.byteLength > 1000);
  assert.equal(
    buildLocatorSlipPdfFilename(SAMPLE_LOCATOR),
    'Locator_Slip_DELA_CRUZ_JUAN_P_302029_LS_2027_001.pdf'
  );
});

test('buildTravelAuthorityPdfDoc generates a valid single-page A4 portrait PDF', () => {
  const doc = buildTravelAuthorityPdfDoc(SAMPLE_TRAVEL, SAMPLE_HEADER);
  assert.equal(doc.getNumberOfPages(), 1);
  assert.ok(Math.abs(doc.internal.pageSize.getWidth() - 595.28) < 1);
  assert.ok(Math.abs(doc.internal.pageSize.getHeight() - 841.89) < 1);
  const output = doc.output('arraybuffer');
  assert.ok(output.byteLength > 1000);
  assert.equal(
    buildTravelAuthorityPdfFilename(SAMPLE_TRAVEL),
    'Travel_Authority_DELA_CRUZ_JUAN_P_302029_AT_2027_001.pdf'
  );
});

test('buildCertificatePdfDoc generates valid single-page A4 PDFs for COE and COE With Compensation', () => {
  const sampleCert: HrDocumentRequest = {
    id: 3,
    controlNo: '302029-CERT-2027-001',
    employeeKey: 'emp-1',
    employeeName: 'DELA CRUZ, JUAN P.',
    empNo: '123456',
    department: 'SHS',
    positionTitle: 'Teacher III',
    docType: 'Certificate of Employment',
    otherDocType: '',
    purpose: 'bank loan application',
    firstDayOfService: '2021-06-15',
    hasAttachment: false,
    attachmentFileName: '',
    attachmentMimeType: '',
    attachmentSizeBytes: 0,
    status: 'Ready',
    hrRemarks: '',
    processedBy: 'HR Office',
    processedAt: '2027-01-02T10:00:00Z',
    createdAt: '2027-01-02T08:00:00Z',
    updatedAt: '2027-01-02T10:00:00Z',
  };

  const coeDoc = buildCertificatePdfDoc(sampleCert, SAMPLE_HEADER, { employeeStatus: 'P' });
  assert.equal(coeDoc.getNumberOfPages(), 1);
  assert.ok(Math.abs(coeDoc.internal.pageSize.getWidth() - 595.28) < 1);
  assert.ok(Math.abs(coeDoc.internal.pageSize.getHeight() - 841.89) < 1);
  assert.equal(
    buildCertificatePdfFilename(sampleCert),
    'Certificate_of_Employment_DELA_CRUZ_JUAN_P_302029_CERT_2027_001.pdf'
  );

  const compCert: HrDocumentRequest = {
    ...sampleCert,
    docType: 'Certificate of Employment With Compensation',
  };
  const compDoc = buildCertificatePdfDoc(compCert, SAMPLE_HEADER, {
    employeeStatus: 'C',
    employeeCompensation: { basicMonthlySalary: 32000, peraAca: 2000 },
  });
  assert.equal(compDoc.getNumberOfPages(), 1);
  assert.equal(
    buildCertificatePdfFilename(compCert),
    'COE_With_Compensation_DELA_CRUZ_JUAN_P_302029_CERT_2027_001.pdf'
  );
});

test('escapeCsvCell neutralizes formula injection and quotes RFC 4180 delimiters', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('+1+1'), "'+1+1");
  assert.equal(escapeCsvCell('-cmd'), "'-cmd");
  assert.equal(escapeCsvCell('@evil'), "'@evil");
  assert.equal(escapeCsvCell('Doe, "John"'), '"Doe, ""John"""');
  assert.equal(escapeCsvCell('Plain Text'), 'Plain Text');
  assert.equal(
    buildCsvContent(['Name', 'Note'], [['=bad', 'a,b']]),
    '\uFEFFName,Note\r\n\'=bad,"a,b"'
  );
});
