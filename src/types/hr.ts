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
  reason: string;
  creditBalanceAtFiling: number;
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
  accompanyingPersonnel: HrTravelAccompanyingPerson[];
  dateFiled: string;
  travelScope: HrTravelScope;
  travelType: HrTravelType;
  destination: string;
  venue: string;
  purpose: string;
  memoReference: string;
  startDate: string;
  endDate: string;
  estimatedDays: number;
  fundSource: HrTravelFundSource;
  estimatedExpense: number;
  itineraryNotes: string;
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

export interface EmployeeSelfServicePayload {
  session: EmployeeSessionInfo;
  profile: HrPersonnelRecord | null;
  documents: Hr201Document[];
  leaveApplications: HrLeaveApplication[];
  travelAuthorities: HrTravelAuthority[];
  schoolHeader: {
    schoolName: string;
    regionDivision: string;
    hrmoName: string;
    hrmoTitle: string;
    certifiedByName: string;
    approvedByName: string;
    approvedByTitle: string;
  };
}

