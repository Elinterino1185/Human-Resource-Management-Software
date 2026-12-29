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

export interface SchoolHeadDashboardPayload {
  session: SchoolHeadSessionInfo;
  pendingItems: SchoolHeadPendingItem[];
  recentHistory: SchoolHeadPendingItem[];
  leaves: HrLeaveApplication[];
  travels: HrTravelAuthority[];
  locators: HrLocatorSlip[];
  personnel: HrPersonnelRecord[];
  schoolHeader: SchoolHeaderInfo;
  pendingCount: number;
  counts: {
    pendingLeaves: number;
    pendingTravels: number;
    pendingLocators: number;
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
  approvedByName: string;
  approvedByTitle: string;
}

export interface EmployeeSelfServicePayload {
  session: EmployeeSessionInfo;
  profile: HrPersonnelRecord | null;
  documents: Hr201Document[];
  leaveApplications: HrLeaveApplication[];
  travelAuthorities: HrTravelAuthority[];
  locatorSlips: HrLocatorSlip[];
  schoolHeader: SchoolHeaderInfo;
}



