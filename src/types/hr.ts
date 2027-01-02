import type { CivilStatus, ComputedEmployeeSummary, Gender, PersonnelCategory } from './dtr';

export interface HrPersonnelRecord {
  id?: number;
  employeeKey: string;
  empNo: string;
  fullName: string;
  department: string;
  positionTitle: string;
  plantillaItemNo: string;
  employmentStatus: string;
  salaryGrade: string;
  stepIncrement: string;
  dateOfOriginalAppointment: string;
  dateOfLastPromotion: string;
  tin: string;
  gsisNo: string;
  philhealthNo: string;
  pagibigNo: string;
  prcLicenseNo: string;
  prcExpiryDate: string;
  highestEducation: string;
  eligibility: string;
  bloodType: string;
  mobileNumber: string;
  email: string;
  residentialAddress: string;
  emergencyContactName: string;
  emergencyContactRelation: string;
  emergencyContactPhone: string;
  notes: string;
  gender?: Gender;
  civilStatus?: CivilStatus;
  isSoloParent?: boolean;
  updatedAt?: string;
}

export type Hr201CategoryId =
  | 'pds'
  | 'appointment'
  | 'service_record'
  | 'prc_license'
  | 'eligibility'
  | 'tor_diploma'
  | 'saln'
  | 'medical'
  | 'nbi_clearance'
  | 'oath_of_office'
  | 'pdf_cert'
  | 'ipcrf'
  | 'other';

export interface Hr201Document {
  id: number;
  employeeKey: string;
  employeeName: string;
  category: Hr201CategoryId;
  documentTitle: string;
  documentNumber: string;
  dateIssued: string;
  expiryDate: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  hasFile: boolean;
  verificationStatus: 'Pending' | 'Verified' | 'Needs Renewal';
  remarks: string;
  uploadedBy: string;
  createdAt: string;
}

export type HrRequestStatus =
  | 'Pending'
  | 'Endorsed'
  | 'Approved'
  | 'Disapproved'
  | 'Cancelled'
  | 'Completed';

export interface HrLeaveApplication {
  id: number;
  controlNo: string;
  employeeKey: string;
  employeeName: string;
  empNo: string;
  department: string;
  positionTitle: string;
  monthlySalary: number;
  leaveTypeId: string;
  leaveTypeLabel: string;
  withPay: boolean;
  dateFiled: string;
  startDate: string;
  endDate: string;
  workingDays: number;
  commutation: 'Not Requested' | 'Requested';
  locationDetail: string;
  leaveDetailOption?: string;
  sickIllness?: string;
  reason: string;
  creditBalanceAtFiling: number;
  creditsAsOf?: string;
  vlEarned?: number;
  vlLess?: number;
  slEarned?: number;
  slLess?: number;
  endorsedBy?: string;
  endorsedAt?: string;
  status: HrRequestStatus;
  approverName: string;
  approverRemarks: string;
  decidedAt: string;
  postedToDtr: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HrTravelAccompanyingPerson {
  employeeKey: string;
  name: string;
  positionTitle: string;
}

export type HrTravelScope =
  | 'Within Division'
  | 'Outside Division / Regional'
  | 'National / Inter-Region'
  | 'International';

export type HrTravelType = 'Official Business' | 'Official Time Only' | 'Personal';

export type HrTravelFundSource =
  | 'School MOOE'
  | 'Division / Regional Fund'
  | 'Central Office Fund'
  | 'LGU / SEF'
  | 'Personal Expense'
  | 'No Expense';

export interface HrTravelAuthority {
  id: number;
  controlNo: string;
  employeeKey: string;
  employeeName: string;
  empNo: string;
  department: string;
  positionTitle: string;
  permanentStation?: string;
  accompanyingPersonnel: HrTravelAccompanyingPerson[];
  dateFiled: string;
  travelScope: HrTravelScope;
  travelType: HrTravelType;
  destination: string;
  venue: string;
  hostOfActivity?: string;
  purpose: string;
  memoReference: string;
  startDate: string;
  endDate: string;
  estimatedDays: number;
  fundSource: HrTravelFundSource;
  estimatedExpense: number;
  itineraryNotes: string;
  recommendingAuthority?: string;
  recommendedAt?: string;
  status: HrRequestStatus;
  approverName: string;
  approverRemarks: string;
  decidedAt: string;
  postedToDtr: boolean;
  createdAt: string;
  updatedAt: string;
}

export type HrLocatorType =
  | 'On Official Business'
  | 'On Official Time'
  | 'Personal';

export interface HrLocatorSlip {
  id: number;
  controlNo: string;
  employeeKey: string;
  employeeName: string;
  empNo: string;
  department: string;
  positionTitle: string;
  permanentStation: string;
  dateFiled: string;
  locatorDate: string;
  timeRange: string;
  locatorType: HrLocatorType;
  destination: string;
  purpose: string;
  status: HrRequestStatus;
  approverName: string;
  approverRemarks: string;
  decidedAt: string;
  postedToDtr: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HrSummaryPayload {
  personnelCount: number;
  complete201Count: number;
  totalDocuments: number;
  verifiedDocuments: number;
  pendingLeaves: number;
  approvedLeaves: number;
  pendingTravels: number;
  approvedTravels: number;
  pendingLocators?: number;
  approvedLocators?: number;
  pendingDocRequests?: number;
  pendingProfileUpdates?: number;
  schoolMemosCount?: number;
}

export interface HrEmployeeAccount {
  id: number;
  employeeKey: string;
  employeeName: string;
  empNo: string;
  department: string;
  positionTitle: string;
  username: string;
  hasPassword: boolean;
  googleEmail: string;
  active: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeSessionInfo {
  employeeKey: string;
  employeeName: string;
  empNo: string;
  department: string;
  positionTitle: string;
  username: string;
  googleEmail: string;
  authMethod: 'password' | 'google';
  hasPassword: boolean;
  mustChangePassword: boolean;
}

export interface SchoolHeadSessionInfo {
  username: string;
  displayName: string;
  title: string;
  role?: string;
}

export type SchoolHeadRequestKind = 'leave' | 'travel' | 'locator';

export interface SchoolHeadPendingItem {
  kind: SchoolHeadRequestKind;
  id: number;
  controlNo: string;
  employeeKey?: string;
  employeeName: string;
  empNo: string;
  department: string;
  positionTitle: string;
  dateFiled: string;
  titleLabel?: string;
  subtitleLabel?: string;
  startDate?: string;
  endDate?: string;
  status: HrRequestStatus;
  summary?: string;
  dateLabel?: string;
  rawItem?: HrLeaveApplication | HrTravelAuthority | HrLocatorSlip;
  raw?: HrLeaveApplication | HrTravelAuthority | HrLocatorSlip;
  createdAt?: string;
}

export interface SchoolHeadDtrRow {
  employeeId: string;
  empNo: string;
  employeeName: string;
  department: string;
  positionTitle: string;
  scheduleSummary: string;
  hasUploadedFile: boolean;
  uploadedFileName?: string;
  uploadedFileMimeType?: string;
  presentDays: number;
  absentDays: number;
  lateMinutes: number;
  undertimeMinutes: number;
  incompleteDays: number;
  form7Total: string;
  estimatedDeduction: number;
  summary: ComputedEmployeeSummary;
}

export interface SchoolHeadDtrOverviewPayload {
  month: number;
  year: number;
  monthKey: string;
  staffCount: number;
  dtrsWithLogs: number;
  uploadedPdfCount: number;
  totalAbsentDays: number;
  totalEstimatedDeduction: number;
  rows: SchoolHeadDtrRow[];
}

export interface SchoolHeadDashboardPayload {
  session: SchoolHeadSessionInfo;
  configuredViaEnv?: boolean;
  pendingItems: SchoolHeadPendingItem[];
  recentHistory: SchoolHeadPendingItem[];
  leaves: HrLeaveApplication[];
  travels: HrTravelAuthority[];
  locators: HrLocatorSlip[];
  personnel: HrPersonnelRecord[];
  documents?: Hr201Document[];
  docRequests?: HrDocumentRequest[];
  profileUpdates?: HrProfileUpdateRequest[];
  schoolMemos?: HrSchoolMemoItem[];
  memoReads?: HrMemoReadReceipt[];
  schoolHeader: SchoolHeaderInfo;
  pendingCount: number;
  counts: {
    pendingLeaves: number;
    pendingTravels: number;
    pendingLocators: number;
    pendingProfileUpdates?: number;
    pendingDocRequests?: number;
    pendingDocuments?: number;
    totalPending: number;
  };
}

export interface SchoolHeaderInfo {
  schoolName: string;
  regionDivision: string;
  divisionHeaderLine?: string;
  districtName?: string;
  schoolAddress?: string;
  schoolMotto?: string;
  schoolEmail?: string;
  schoolPhone?: string;
  schoolFacebook?: string;
  schoolLogoDataUrl?: string;
  hrmoName: string;
  hrmoTitle: string;
  certifiedByName: string;
  certifiedByTitle?: string;
  preparedByName?: string;
  preparedByTitle?: string;
  approvedByName: string;
  approvedByTitle: string;
  psdsName?: string;
  psdsTitle?: string;
}

export type HrDocRequestType =
  | 'Certificate of First Day of Service'
  | 'Certificate of Employment'
  | 'Certificate of Employment With Compensation'
  | 'Certificate of Authenticated Appointment'
  | 'Certificate of Authenticated Payslip'
  | 'Others';

export type HrDocRequestStatus =
  | 'Pending'
  | 'Processing'
  | 'Ready'
  | 'Released'
  | 'Disapproved'
  | 'Cancelled';

export interface HrDocumentRequest {
  id: number;
  controlNo: string;
  employeeKey: string;
  employeeName: string;
  empNo: string;
  department: string;
  positionTitle: string;
  docType: HrDocRequestType;
  otherDocType: string;
  purpose: string;
  firstDayOfService: string;
  hasAttachment: boolean;
  attachmentFileName: string;
  attachmentMimeType: string;
  attachmentSizeBytes: number;
  status: HrDocRequestStatus;
  hrRemarks: string;
  processedBy: string;
  processedAt: string;
  createdAt: string;
  updatedAt: string;
}

export type HrProfileUpdateStatus = 'Pending' | 'Approved' | 'Disapproved';

export type HrProfileUpdateFieldKey =
  | 'email'
  | 'mobileNumber'
  | 'residentialAddress'
  | 'positionTitle'
  | 'plantillaItemNo'
  | 'dateOfOriginalAppointment'
  | 'dateOfLastPromotion'
  | 'tin'
  | 'gsisNo'
  | 'philhealthNo'
  | 'pagibigNo'
  | 'prcLicenseNo'
  | 'eligibility'
  | 'highestEducation'
  | 'other';

export interface HrProfileUpdateRequest {
  id: number;
  controlNo: string;
  employeeKey: string;
  employeeName: string;
  empNo: string;
  fieldKey: HrProfileUpdateFieldKey;
  fieldLabel: string;
  currentValue: string;
  newValue: string;
  remarks: string;
  status: HrProfileUpdateStatus;
  reviewedBy: string;
  reviewerRemarks: string;
  reviewedAt: string;
  createdAt: string;
  updatedAt: string;
}

export type HrSchoolMemoKind = 'memo' | 'calendar';

export interface HrSchoolMemoItem {
  id: number;
  title: string;
  memoNumber: string;
  series: string;
  kind: HrSchoolMemoKind;
  calendarMonth: string;
  issuedDate: string;
  description: string;
  extractedText?: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  hasFile: boolean;
  uploadedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeWellnessSlot {
  slotIndex: number;
  label: string;
  dateRange: string;
  days: number;
  purpose: string;
  status: string;
  controlNo: string;
}

export interface EmployeePortalBalances {
  category: 'teaching' | 'non_teaching';
  vscAvailable: number;
  vlAvailable: number;
  slAvailable: number;
  wellnessUsed: number;
  wellnessRemaining: number;
  splUsed: number;
  splRemaining: number;
  soloParentRemaining: number;
  creditsAsOf: string;
  wellnessSlots: EmployeeWellnessSlot[];
}

export interface EmployeeDtrSummaryPayload {
  month: number;
  year: number;
  matched: boolean;
  matchedEmployeeName?: string;
  scheduleSummary?: string;
  hasUploadedFile?: boolean;
  uploadedFileName?: string;
  uploadedFileMimeType?: string;
  summary: ComputedEmployeeSummary | null;
}

export interface FilingConflictItem {
  kind: 'leave' | 'travel' | 'locator';
  id: number;
  controlNo: string;
  label: string;
  status: HrRequestStatus;
  startDate: string;
  endDate: string;
  dateRange: string;
}

export interface EmployeeSelfServicePayload {
  session: EmployeeSessionInfo;
  profile: HrPersonnelRecord | null;
  documents: Hr201Document[];
  leaveApplications: HrLeaveApplication[];
  travelAuthorities: HrTravelAuthority[];
  locatorSlips: HrLocatorSlip[];
  schoolHeader: SchoolHeaderInfo;
  hrRequests?: HrDocumentRequest[];
  profileUpdateRequests?: HrProfileUpdateRequest[];
  schoolMemos?: HrSchoolMemoItem[];
  memoReads?: Record<number, string>;
  balances?: EmployeePortalBalances;
  hasAppointment201?: boolean;
  employeeCompensation?: {
    basicMonthlySalary: number;
    peraAca: number;
  };
  employeeEligibility?: {
    gender?: Gender;
    civilStatus?: CivilStatus;
    isSoloParent?: boolean;
    personnelCategory?: PersonnelCategory;
  };
}

export interface HrMemoReadReceipt {
  memoId: number;
  employeeKey: string;
  employeeName: string;
  department: string;
  readAt: string;
}

export interface HrMemoReadSummary {
  memoId: number;
  count: number;
  readers: HrMemoReadReceipt[];
}

