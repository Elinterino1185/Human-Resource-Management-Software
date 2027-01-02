import type {
  EmployeeDtrSummaryPayload,
  EmployeeSelfServicePayload,
  EmployeeSessionInfo,
  FilingConflictItem,
  Hr201CategoryId,
  Hr201Document,
  HrDocRequestType,
  HrDocumentRequest,
  HrLeaveApplication,
  HrLocatorSlip,
  HrLocatorType,
  HrPersonnelRecord,
  HrProfileUpdateFieldKey,
  HrProfileUpdateRequest,
  HrTravelAuthority,
  HrTravelFundSource,
  HrTravelScope,
  HrTravelType,
} from '../types/hr';
import { resilientFetch } from './networkError';
import {
  broadcastPortalSync,
  subscribeAuthenticatedSseStream,
  type PortalBroadcastDomain,
} from './portalBroadcast';

// Keep employee session tokens strictly in JS memory (never in localStorage/sessionStorage).
let employeeSessionToken = '';

export class SupersedeConflictError extends Error {
  conflicts: FilingConflictItem[];
  constructor(message: string, conflicts: FilingConflictItem[]) {
    super(message);
    this.name = 'SupersedeConflictError';
    this.conflicts = conflicts;
  }
}

export function clearEmployeeSessionToken(): void {
  employeeSessionToken = '';
}

export function hasEmployeeSessionToken(): boolean {
  return employeeSessionToken.length > 0;
}

async function employeeFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (employeeSessionToken) {
    headers.set('Authorization', `Bearer ${employeeSessionToken}`);
  }
  return resilientFetch(input, { ...init, headers });
}

async function readJson<T>(res: Response, fallback: string): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (res.redirected && !contentType.includes('application/json')) {
    throw new Error(
      'Your web portal hosting session expired or redirected. Refresh this page and sign in again.'
    );
  }
  let payload: (T & { error?: string; code?: string; conflicts?: FilingConflictItem[] }) | null =
    null;
  try {
    payload = (await res.json()) as T & {
      error?: string;
      code?: string;
      conflicts?: FilingConflictItem[];
    };
  } catch {
    payload = null;
  }
  if (
    res.status === 409 &&
    payload?.code === 'SUPERSEDE_CONFIRM_REQUIRED' &&
    Array.isArray(payload.conflicts)
  ) {
    throw new SupersedeConflictError(
      payload.error || 'Conflicting filing found for these dates.',
      payload.conflicts
    );
  }
  if (!res.ok || !payload) {
    if (!payload && contentType.includes('text/html')) {
      throw new Error(
        'The web portal server returned a web page instead of sign-in data. Refresh this page and try again.'
      );
    }
    throw new Error(payload?.error || fallback);
  }
  return payload;
}

export async function loginEmployeePassword(
  username: string,
  password: string
): Promise<EmployeeSessionInfo> {
  const res = await resilientFetch('/api/employee/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = await readJson<{ token: string; session: EmployeeSessionInfo }>(
    res,
    'Unable to sign in.'
  );
  employeeSessionToken = data.token;
  return data.session;
}

export async function loginEmployeeGoogle(idToken: string): Promise<EmployeeSessionInfo> {
  const res = await resilientFetch('/api/employee/auth/google', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  const data = await readJson<{ token: string; session: EmployeeSessionInfo }>(
    res,
    'Unable to verify Google sign-in.'
  );
  employeeSessionToken = data.token;
  return data.session;
}

export async function logoutEmployee(): Promise<void> {
  try {
    if (employeeSessionToken) {
      await employeeFetch('/api/employee/auth/logout', { method: 'POST' });
    }
  } finally {
    employeeSessionToken = '';
  }
}

export async function changeEmployeePassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const res = await employeeFetch('/api/employee/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  await readJson<{ ok: boolean }>(res, 'Unable to change password.');
}

export async function fetchEmployeeMe(): Promise<EmployeeSelfServicePayload> {
  const res = await employeeFetch('/api/employee/me', { cache: 'no-store' });
  return readJson<EmployeeSelfServicePayload>(res, 'Unable to load your employee portal.');
}

export async function updateEmployeeProfile(
  updates: Partial<
    Pick<
      HrPersonnelRecord,
      | 'bloodType'
      | 'mobileNumber'
      | 'email'
      | 'residentialAddress'
      | 'emergencyContactName'
      | 'emergencyContactRelation'
      | 'emergencyContactPhone'
    >
  >
): Promise<HrPersonnelRecord> {
  const res = await employeeFetch('/api/employee/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  const data = await readJson<{ profile: HrPersonnelRecord }>(
    res,
    'Unable to save contact details.'
  );
  broadcastPortalSync('personnel', data.profile.employeeKey);
  return data.profile;
}

export async function uploadEmployeeDocument(input: {
  category: Hr201CategoryId;
  documentTitle: string;
  documentNumber?: string;
  dateIssued?: string;
  expiryDate?: string;
  fileName: string;
  fileDataUrl: string;
  remarks?: string;
}): Promise<Hr201Document> {
  const res = await employeeFetch('/api/employee/documents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ item: Hr201Document }>(
    res,
    'Unable to upload 201 document.'
  );
  broadcastPortalSync('documents', data.item.employeeKey);
  return data.item;
}

export async function downloadEmployeeDocument(doc: Hr201Document): Promise<void> {
  const res = await employeeFetch(`/api/employee/documents/${doc.id}/download`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    let msg = 'Unable to download document.';
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = doc.fileName || `${doc.documentTitle}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function fetchEmployeeDocumentBlobUrl(
  doc: Hr201Document
): Promise<{ url: string; mimeType: string }> {
  const res = await employeeFetch(`/api/employee/documents/${doc.id}/download?inline=1`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    let msg = 'Unable to load document preview.';
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  return {
    url: URL.createObjectURL(blob),
    mimeType: blob.type || res.headers.get('content-type') || doc.mimeType || 'application/pdf',
  };
}

export async function fetchEmployeeDocumentArrayBuffer(doc: Hr201Document): Promise<ArrayBuffer> {
  const res = await employeeFetch(`/api/employee/documents/${doc.id}/download?inline=1`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Unable to read stored PDF file.');
  }
  return res.arrayBuffer();
}

export async function updateEmployeeDocument(
  id: number,
  patch: {
    documentTitle?: string;
    documentNumber?: string;
    dateIssued?: string;
    remarks?: string;
  }
): Promise<Hr201Document> {
  const res = await employeeFetch(`/api/employee/documents/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await readJson<{ item: Hr201Document }>(
    res,
    'Unable to update document details.'
  );
  broadcastPortalSync('documents', data.item.employeeKey);
  return data.item;
}

export async function deleteEmployeeDocument(id: number): Promise<void> {
  const res = await employeeFetch(`/api/employee/documents/${id}`, { method: 'DELETE' });
  await readJson<{ ok: boolean }>(res, 'Unable to delete document.');
  broadcastPortalSync('documents');
}

export async function submitEmployeeLeave(input: {
  leaveTypeId: string;
  leaveTypeLabel: string;
  withPay: boolean;
  startDate: string;
  endDate: string;
  commutation: 'Not Requested' | 'Requested';
  locationDetail: string;
  leaveDetailOption?: string;
  sickIllness?: string;
  reason: string;
  confirmSupersede?: boolean;
}): Promise<HrLeaveApplication> {
  const res = await employeeFetch('/api/employee/leaves', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ item: HrLeaveApplication }>(
    res,
    'Unable to submit leave application.'
  );
  broadcastPortalSync('leaves', data.item.employeeKey);
  return data.item;
}

export async function cancelEmployeeLeave(id: number): Promise<HrLeaveApplication> {
  const res = await employeeFetch(`/api/employee/leaves/${id}/cancel`, { method: 'POST' });
  const data = await readJson<{ item: HrLeaveApplication }>(
    res,
    'Unable to cancel leave application.'
  );
  broadcastPortalSync('leaves', data.item.employeeKey);
  return data.item;
}

export async function submitEmployeeTravel(input: {
  travelScope: HrTravelScope;
  travelType: HrTravelType;
  permanentStation?: string;
  destination: string;
  venue: string;
  hostOfActivity?: string;
  purpose: string;
  memoReference: string;
  startDate: string;
  endDate: string;
  fundSource: HrTravelFundSource;
  estimatedExpense: number;
  itineraryNotes: string;
  confirmSupersede?: boolean;
}): Promise<HrTravelAuthority> {
  const res = await employeeFetch('/api/employee/travels', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ item: HrTravelAuthority }>(
    res,
    'Unable to submit travel request.'
  );
  broadcastPortalSync('travels', data.item.employeeKey);
  return data.item;
}

export async function cancelEmployeeTravel(id: number): Promise<HrTravelAuthority> {
  const res = await employeeFetch(`/api/employee/travels/${id}/cancel`, { method: 'POST' });
  const data = await readJson<{ item: HrTravelAuthority }>(
    res,
    'Unable to cancel travel request.'
  );
  broadcastPortalSync('travels', data.item.employeeKey);
  return data.item;
}

export async function submitEmployeeLocator(input: {
  locatorType: HrLocatorType;
  locatorDate: string;
  timeRange: string;
  destination: string;
  permanentStation: string;
  purpose: string;
  confirmSupersede?: boolean;
}): Promise<HrLocatorSlip> {
  const res = await employeeFetch('/api/employee/locators', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ item: HrLocatorSlip }>(
    res,
    'Unable to submit locator slip.'
  );
  broadcastPortalSync('locators', data.item.employeeKey);
  return data.item;
}

export async function cancelEmployeeLocator(id: number): Promise<HrLocatorSlip> {
  const res = await employeeFetch(`/api/employee/locators/${id}/cancel`, { method: 'POST' });
  const data = await readJson<{ item: HrLocatorSlip }>(
    res,
    'Unable to cancel locator slip.'
  );
  broadcastPortalSync('locators', data.item.employeeKey);
  return data.item;
}

export async function fetchEmployeeMonthlyDtr(
  month: number,
  year: number
): Promise<EmployeeDtrSummaryPayload> {
  const res = await employeeFetch(
    `/api/employee/dtr?month=${encodeURIComponent(String(month))}&year=${encodeURIComponent(String(year))}`,
    { cache: 'no-store' }
  );
  return readJson<EmployeeDtrSummaryPayload>(res, 'Unable to load monthly DTR.');
}

export async function checkEmployeeFilingOverlap(input: {
  startDate: string;
  endDate: string;
  excludeKind?: 'leave' | 'travel' | 'locator';
  excludeId?: number;
}): Promise<FilingConflictItem[]> {
  const res = await employeeFetch('/api/employee/check-overlap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ conflicts: FilingConflictItem[] }>(
    res,
    'Unable to check filing overlaps.'
  );
  return data.conflicts;
}

export async function submitEmployeeDocRequest(input: {
  docType: HrDocRequestType;
  otherDocType?: string;
  purpose: string;
  firstDayOfService?: string;
  attachmentFileName?: string;
  attachmentDataUrl?: string;
}): Promise<HrDocumentRequest> {
  const res = await employeeFetch('/api/employee/doc-requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ item: HrDocumentRequest }>(
    res,
    'Unable to submit document request.'
  );
  broadcastPortalSync('doc_requests', data.item.employeeKey);
  return data.item;
}

export async function cancelEmployeeDocRequest(id: number): Promise<HrDocumentRequest> {
  const res = await employeeFetch(`/api/employee/doc-requests/${id}/cancel`, {
    method: 'POST',
  });
  const data = await readJson<{ item: HrDocumentRequest }>(
    res,
    'Unable to cancel document request.'
  );
  broadcastPortalSync('doc_requests', data.item.employeeKey);
  return data.item;
}

export async function downloadEmployeeDocRequestAttachment(
  reqItem: HrDocumentRequest
): Promise<void> {
  const res = await employeeFetch(`/api/employee/doc-requests/${reqItem.id}/attachment`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Unable to download attachment.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = reqItem.attachmentFileName || `${reqItem.controlNo}-attachment.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function submitEmployeeProfileUpdate(input: {
  fieldKey: HrProfileUpdateFieldKey;
  newValue: string;
  currentValue?: string;
  remarks?: string;
}): Promise<HrProfileUpdateRequest> {
  const res = await employeeFetch('/api/employee/profile-updates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ item: HrProfileUpdateRequest }>(
    res,
    'Unable to submit profile correction.'
  );
  broadcastPortalSync('profile_updates', data.item.employeeKey);
  return data.item;
}

export async function fetchEmployeeMemoBlobUrl(
  id: number
): Promise<{ url: string; mimeType: string }> {
  const res = await employeeFetch(`/api/employee/memos/${id}/file`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error('Unable to load school memorandum file.');
  }
  const blob = await res.blob();
  return {
    url: URL.createObjectURL(blob),
    mimeType: blob.type || res.headers.get('Content-Type') || 'application/pdf',
  };
}

export async function downloadEmployeeMemoFile(id: number, fileName: string): Promise<void> {
  const res = await employeeFetch(`/api/employee/memos/${id}/file?download=1`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Unable to download school memorandum.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName || 'school-memorandum.pdf';
  a.click();
  URL.revokeObjectURL(url);
}

export async function acknowledgeEmployeeMemo(
  id: number
): Promise<{ memoId: number; readAt: string }> {
  const res = await employeeFetch(`/api/employee/memos/${id}/acknowledge`, {
    method: 'POST',
  });
  const receipt = await readJson<{ memoId: number; readAt: string }>(
    res,
    'Unable to record read confirmation.'
  );
  broadcastPortalSync('memos');
  return receipt;
}

export async function fetchEmployeeDtrFileBlobUrl(
  month: number,
  year: number
): Promise<{ url: string; mimeType: string }> {
  const res = await employeeFetch(
    `/api/employee/dtr/file?month=${encodeURIComponent(String(month))}&year=${encodeURIComponent(String(year))}`,
    { cache: 'no-store' }
  );
  if (!res.ok) {
    throw new Error('Unable to load uploaded DTR PDF.');
  }
  const blob = await res.blob();
  return {
    url: URL.createObjectURL(blob),
    mimeType: blob.type || res.headers.get('Content-Type') || 'application/pdf',
  };
}

export async function downloadEmployeeDtrFile(
  month: number,
  year: number,
  fileName?: string
): Promise<void> {
  const res = await employeeFetch(
    `/api/employee/dtr/file?month=${encodeURIComponent(String(month))}&year=${encodeURIComponent(String(year))}&download=1`,
    { cache: 'no-store' }
  );
  if (!res.ok) {
    throw new Error('Unable to download uploaded DTR file.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName || 'DTR.pdf';
  a.click();
  URL.revokeObjectURL(url);
}

export interface EmployeePortalSyncEvent {
  type: 'sync_update' | 'heartbeat';
  domain?: PortalBroadcastDomain;
  action?: string;
  employeeKey?: string;
  id?: number | string;
  sourcePortal?: string;
  timestamp: string;
}

export function subscribeEmployeePortalStream(handlers: {
  onSyncEvent: (evt: EmployeePortalSyncEvent) => void;
}): () => void {
  return subscribeAuthenticatedSseStream<EmployeePortalSyncEvent>({
    url: '/api/employee/events',
    getToken: () => employeeSessionToken,
    onEvent: (evt) => {
      if (evt.type === 'sync_update') {
        handlers.onSyncEvent(evt);
      }
    },
  });
}
