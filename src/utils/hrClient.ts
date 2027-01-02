import { authFetch, getAdminToken } from './adminAuth';
import {
  broadcastPortalSync,
  subscribeAuthenticatedSseStream,
  type PortalBroadcastDomain,
} from './portalBroadcast';
import type {
  FilingConflictItem,
  Hr201CategoryId,
  Hr201Document,
  HrDocRequestStatus,
  HrDocumentRequest,
  HrEmployeeAccount,
  HrLeaveApplication,
  HrLocatorSlip,
  HrLocatorType,
  HrPersonnelRecord,
  HrProfileUpdateRequest,
  HrProfileUpdateStatus,
  HrRequestStatus,
  HrSchoolMemoItem,
  HrSchoolMemoKind,
  HrSummaryPayload,
  HrTravelAccompanyingPerson,
  HrTravelAuthority,
  HrTravelFundSource,
  HrTravelScope,
  HrTravelType,
} from '../types/hr';
import type { HrSyncCounts, HrSyncSnapshotPayload } from './hrSyncRules';

export class HrSupersedeConflictError extends Error {
  conflicts: FilingConflictItem[];
  constructor(message: string, conflicts: FilingConflictItem[]) {
    super(message);
    this.name = 'HrSupersedeConflictError';
    this.conflicts = conflicts;
  }
}

async function readJson<T>(res: Response, fallback: string): Promise<T> {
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
    throw new HrSupersedeConflictError(
      payload.error || 'Conflicting filing found for these dates.',
      payload.conflicts
    );
  }
  if (!res.ok || !payload) {
    throw new Error(payload?.error || fallback);
  }
  return payload;
}

export async function fetchHrSummary(): Promise<HrSummaryPayload> {
  const res = await authFetch('/api/hr/summary', { cache: 'no-store' });
  return readJson<HrSummaryPayload>(res, 'Unable to load HR overview.');
}

export async function fetchHrPersonnel(): Promise<HrPersonnelRecord[]> {
  const res = await authFetch('/api/hr/personnel', { cache: 'no-store' });
  const data = await readJson<{ items: HrPersonnelRecord[] }>(
    res,
    'Unable to load personnel records.'
  );
  return data.items;
}

export async function saveHrPersonnel(
  employeeKey: string,
  record: Omit<HrPersonnelRecord, 'id' | 'updatedAt' | 'employeeKey'>
): Promise<HrPersonnelRecord> {
  const res = await authFetch(`/api/hr/personnel/${encodeURIComponent(employeeKey)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(record),
  });
  const data = await readJson<{ item: HrPersonnelRecord }>(
    res,
    'Unable to save personnel record.'
  );
  broadcastPortalSync('personnel', employeeKey);
  return data.item;
}

export async function saveHrPersonnelBulk(
  records: Omit<HrPersonnelRecord, 'id' | 'updatedAt'>[]
): Promise<{ items: HrPersonnelRecord[]; count: number }> {
  const res = await authFetch('/api/hr/personnel/bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: records }),
  });
  const data = await readJson<{ items: HrPersonnelRecord[]; count: number }>(
    res,
    'Unable to sync personnel records.'
  );
  broadcastPortalSync('personnel');
  return data;
}

export async function fetchHr201Documents(employeeKey?: string): Promise<Hr201Document[]> {
  const qs = employeeKey ? `?employeeKey=${encodeURIComponent(employeeKey)}` : '';
  const res = await authFetch(`/api/hr/documents${qs}`, { cache: 'no-store' });
  const data = await readJson<{ items: Hr201Document[] }>(
    res,
    'Unable to load 201 file records.'
  );
  return data.items;
}

export async function uploadHr201Document(input: {
  employeeKey: string;
  employeeName: string;
  category: Hr201CategoryId;
  documentTitle: string;
  documentNumber?: string;
  dateIssued?: string;
  expiryDate?: string;
  fileName?: string;
  fileDataUrl?: string;
  remarks?: string;
  uploadedBy?: string;
}): Promise<Hr201Document> {
  const res = await authFetch('/api/hr/documents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ item: Hr201Document }>(
    res,
    'Unable to save 201 document.'
  );
  broadcastPortalSync('documents', input.employeeKey);
  return data.item;
}

export async function verifyHr201Document(
  id: number,
  verificationStatus: 'Pending' | 'Verified' | 'Needs Renewal',
  remarks?: string
): Promise<Hr201Document> {
  const res = await authFetch(`/api/hr/documents/${id}/verify`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ verificationStatus, remarks }),
  });
  const data = await readJson<{ item: Hr201Document }>(
    res,
    'Unable to update verification status.'
  );
  broadcastPortalSync('documents', data.item.employeeKey);
  return data.item;
}

export async function updateHr201Document(
  id: number,
  patch: {
    employeeKey?: string;
    employeeName?: string;
    documentTitle?: string;
    documentNumber?: string;
    dateIssued?: string;
    expiryDate?: string;
    remarks?: string;
  }
): Promise<Hr201Document> {
  const res = await authFetch(`/api/hr/documents/${id}`, {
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

export async function deleteHr201Document(id: number): Promise<void> {
  const res = await authFetch(`/api/hr/documents/${id}`, { method: 'DELETE' });
  await readJson<{ ok: boolean }>(res, 'Unable to delete document.');
  broadcastPortalSync('documents');
}

export async function downloadHr201DocumentFile(doc: Hr201Document): Promise<void> {
  const res = await authFetch(`/api/hr/documents/${doc.id}/download`, { cache: 'no-store' });
  if (!res.ok) {
    let msg = 'Unable to download attached file.';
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

export async function fetchHr201DocumentBlobUrl(
  doc: Hr201Document
): Promise<{ url: string; mimeType: string }> {
  const res = await authFetch(`/api/hr/documents/${doc.id}/download?inline=1`, {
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

export async function fetchHr201DocumentArrayBuffer(doc: Hr201Document): Promise<ArrayBuffer> {
  const res = await authFetch(`/api/hr/documents/${doc.id}/download?inline=1`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Unable to read stored PDF file.');
  }
  return res.arrayBuffer();
}

export async function fetchHrLeaveApplications(): Promise<HrLeaveApplication[]> {
  const res = await authFetch('/api/hr/leaves', { cache: 'no-store' });
  const data = await readJson<{ items: HrLeaveApplication[] }>(
    res,
    'Unable to load leave applications.'
  );
  return data.items;
}

export async function createHrLeaveApplication(input: {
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
  confirmSupersede?: boolean;
}): Promise<HrLeaveApplication> {
  const res = await authFetch('/api/hr/leaves', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ item: HrLeaveApplication }>(
    res,
    'Unable to file leave application.'
  );
  broadcastPortalSync('leaves', input.employeeKey);
  return data.item;
}

export async function updateHrLeaveStatus(
  id: number,
  payload: {
    status?: HrRequestStatus;
    approverName?: string;
    approverRemarks?: string;
    postedToDtr?: boolean;
  }
): Promise<HrLeaveApplication> {
  const res = await authFetch(`/api/hr/leaves/${id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJson<{ item: HrLeaveApplication }>(
    res,
    'Unable to update leave status.'
  );
  broadcastPortalSync('leaves', data.item.employeeKey);
  return data.item;
}

export async function deleteHrLeaveApplication(id: number): Promise<void> {
  const res = await authFetch(`/api/hr/leaves/${id}`, { method: 'DELETE' });
  await readJson<{ ok: boolean }>(res, 'Unable to delete leave application.');
  broadcastPortalSync('leaves');
}

export async function fetchHrTravelAuthorities(): Promise<HrTravelAuthority[]> {
  const res = await authFetch('/api/hr/travels', { cache: 'no-store' });
  const data = await readJson<{ items: HrTravelAuthority[] }>(
    res,
    'Unable to load travel authorities.'
  );
  return data.items;
}

export async function createHrTravelAuthority(input: {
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
  confirmSupersede?: boolean;
}): Promise<HrTravelAuthority> {
  const res = await authFetch('/api/hr/travels', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ item: HrTravelAuthority }>(
    res,
    'Unable to file authority to travel.'
  );
  broadcastPortalSync('travels', input.employeeKey);
  return data.item;
}

export async function updateHrTravelStatus(
  id: number,
  payload: {
    status?: HrRequestStatus;
    approverName?: string;
    approverRemarks?: string;
    postedToDtr?: boolean;
  }
): Promise<HrTravelAuthority> {
  const res = await authFetch(`/api/hr/travels/${id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJson<{ item: HrTravelAuthority }>(
    res,
    'Unable to update authority to travel.'
  );
  broadcastPortalSync('travels', data.item.employeeKey);
  return data.item;
}

export async function deleteHrTravelAuthority(id: number): Promise<void> {
  const res = await authFetch(`/api/hr/travels/${id}`, { method: 'DELETE' });
  await readJson<{ ok: boolean }>(res, 'Unable to delete authority to travel.');
  broadcastPortalSync('travels');
}

export async function fetchHrEmployeeAccounts(): Promise<HrEmployeeAccount[]> {
  const res = await authFetch('/api/hr/accounts', { cache: 'no-store' });
  const data = await readJson<{ items: HrEmployeeAccount[] }>(
    res,
    'Unable to load employee portal accounts.'
  );
  return data.items;
}

export async function saveHrEmployeeAccount(
  employeeKey: string,
  payload: {
    employeeName: string;
    empNo: string;
    department: string;
    positionTitle: string;
    username: string;
    googleEmail: string;
    newPassword?: string;
    active: boolean;
    mustChangePassword?: boolean;
  }
): Promise<HrEmployeeAccount> {
  const res = await authFetch(`/api/hr/accounts/${encodeURIComponent(employeeKey)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJson<{ item: HrEmployeeAccount }>(
    res,
    'Unable to save employee portal account.'
  );
  broadcastPortalSync('accounts', employeeKey);
  return data.item;
}

export async function deleteHrEmployeeAccount(employeeKey: string): Promise<void> {
  const res = await authFetch(`/api/hr/accounts/${encodeURIComponent(employeeKey)}`, {
    method: 'DELETE',
  });
  await readJson<{ ok: boolean }>(res, 'Unable to delete employee portal account.');
  broadcastPortalSync('accounts', employeeKey);
}

export async function testRemotePortalSync(input: {
  serverUrl: string;
  username: string;
  password: string;
}): Promise<{ ok: true; origin: string; summary: HrSummaryPayload }> {
  const res = await authFetch('/api/hr/sync/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return readJson<{ ok: true; origin: string; summary: HrSummaryPayload }>(
    res,
    'Unable to connect to the hosted portal.'
  );
}

export async function pullFromRemotePortal(input: {
  serverUrl: string;
  username: string;
  password: string;
  includeFiles: boolean;
}): Promise<{ ok: true; counts: HrSyncCounts; snapshot: HrSyncSnapshotPayload }> {
  const res = await authFetch('/api/hr/sync/pull', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return readJson<{ ok: true; counts: HrSyncCounts; snapshot: HrSyncSnapshotPayload }>(
    res,
    'Unable to sync records from the hosted portal.'
  );
}

export async function exportHrSyncSnapshot(): Promise<HrSyncSnapshotPayload> {
  const res = await authFetch('/api/hr/sync/export', { cache: 'no-store' });
  return readJson<HrSyncSnapshotPayload>(res, 'Unable to export HR snapshot.');
}

export async function importHrSyncSnapshot(
  snapshot: HrSyncSnapshotPayload
): Promise<{ ok: true; counts: HrSyncCounts }> {
  const res = await authFetch('/api/hr/sync/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(snapshot),
  });
  return readJson<{ ok: true; counts: HrSyncCounts }>(
    res,
    'Unable to import HR snapshot.'
  );
}

export async function fetchHrLocatorSlips(): Promise<HrLocatorSlip[]> {
  const res = await authFetch('/api/hr/locators', { cache: 'no-store' });
  const data = await readJson<{ items: HrLocatorSlip[] }>(
    res,
    'Unable to load locator slips.'
  );
  return data.items;
}

export async function createHrLocatorSlip(input: {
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
  confirmSupersede?: boolean;
}): Promise<HrLocatorSlip> {
  const res = await authFetch('/api/hr/locators', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ item: HrLocatorSlip }>(
    res,
    'Unable to create locator slip.'
  );
  broadcastPortalSync('locators', input.employeeKey);
  return data.item;
}

export async function deleteHrLocatorSlip(id: number): Promise<void> {
  const res = await authFetch(`/api/hr/locators/${id}`, { method: 'DELETE' });
  await readJson<{ ok: boolean }>(res, 'Unable to delete locator slip.');
  broadcastPortalSync('locators');
}

export async function updateHrLocatorStatus(
  id: number,
  payload: {
    status?: HrRequestStatus;
    approverName?: string;
    approverRemarks?: string;
    postedToDtr?: boolean;
  }
): Promise<HrLocatorSlip> {
  const res = await authFetch(`/api/hr/locators/${id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJson<{ item: HrLocatorSlip }>(
    res,
    'Unable to update locator status.'
  );
  broadcastPortalSync('locators', data.item.employeeKey);
  return data.item;
}

export async function checkHrFilingOverlap(input: {
  employeeKey: string;
  startDate: string;
  endDate: string;
  excludeKind?: 'leave' | 'travel' | 'locator';
  excludeId?: number;
}): Promise<FilingConflictItem[]> {
  const res = await authFetch('/api/hr/check-overlap', {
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

export async function fetchHrDocRequests(): Promise<HrDocumentRequest[]> {
  const res = await authFetch('/api/hr/doc-requests', { cache: 'no-store' });
  const data = await readJson<{ items: HrDocumentRequest[] }>(
    res,
    'Unable to load HR document requests.'
  );
  return data.items;
}

export async function updateHrDocRequestStatus(
  id: number,
  payload: {
    status?: HrDocRequestStatus;
    hrRemarks?: string;
    processedBy?: string;
  }
): Promise<HrDocumentRequest> {
  const res = await authFetch(`/api/hr/doc-requests/${id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJson<{ item: HrDocumentRequest }>(
    res,
    'Unable to update document request.'
  );
  broadcastPortalSync('doc_requests', data.item.employeeKey);
  return data.item;
}

export async function deleteHrDocRequest(id: number): Promise<void> {
  const res = await authFetch(`/api/hr/doc-requests/${id}`, { method: 'DELETE' });
  await readJson<{ ok: boolean }>(res, 'Unable to delete document request.');
  broadcastPortalSync('doc_requests');
}

export async function downloadHrDocRequestAttachment(
  reqItem: HrDocumentRequest
): Promise<void> {
  const res = await authFetch(`/api/hr/doc-requests/${reqItem.id}/attachment`, {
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

export async function fetchHrProfileUpdates(): Promise<HrProfileUpdateRequest[]> {
  const res = await authFetch('/api/hr/profile-updates', { cache: 'no-store' });
  const data = await readJson<{ items: HrProfileUpdateRequest[] }>(
    res,
    'Unable to load profile correction requests.'
  );
  return data.items;
}

export async function updateHrProfileUpdateStatus(
  id: number,
  payload: {
    status: HrProfileUpdateStatus;
    reviewedBy?: string;
    reviewerRemarks?: string;
    applyToProfile?: boolean;
  }
): Promise<HrProfileUpdateRequest> {
  const res = await authFetch(`/api/hr/profile-updates/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJson<{ item: HrProfileUpdateRequest }>(
    res,
    'Unable to update profile correction request.'
  );
  broadcastPortalSync('profile_updates', data.item.employeeKey);
  if (payload.status === 'Approved') {
    broadcastPortalSync('personnel', data.item.employeeKey);
  }
  return data.item;
}

export async function deleteHrProfileUpdate(id: number): Promise<void> {
  const res = await authFetch(`/api/hr/profile-updates/${id}`, { method: 'DELETE' });
  await readJson<{ ok: boolean }>(res, 'Unable to delete profile correction request.');
  broadcastPortalSync('profile_updates');
}

export async function fetchHrSchoolMemos(): Promise<HrSchoolMemoItem[]> {
  const res = await authFetch('/api/hr/memos', { cache: 'no-store' });
  const data = await readJson<{ items: HrSchoolMemoItem[] }>(
    res,
    'Unable to load school memoranda.'
  );
  return data.items;
}

export async function createHrSchoolMemo(input: {
  title: string;
  memoNumber?: string;
  series?: string;
  kind: HrSchoolMemoKind;
  calendarMonth?: string;
  issuedDate?: string;
  description?: string;
  extractedText?: string;
  fileName?: string;
  fileDataUrl?: string;
  file?: File | null;
}): Promise<HrSchoolMemoItem> {
  const { file, ...rest } = input;
  let uploadToken: string | undefined;

  if (file) {
    const uploadRes = await authFetch('/api/hr/memos/upload-file', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name || rest.fileName || 'memorandum'),
      },
      body: file,
    });
    const uploaded = await readJson<{
      uploadToken: string;
      fileName: string;
      mimeType: string;
      fileSizeBytes: number;
    }>(uploadRes, 'Unable to upload memorandum attachment.');
    uploadToken = uploaded.uploadToken;
  }

  const payload = uploadToken
    ? {
        ...rest,
        fileDataUrl: undefined,
        uploadToken,
        fileName: rest.fileName || file?.name || '',
      }
    : rest;

  const res = await authFetch('/api/hr/memos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJson<{ item: HrSchoolMemoItem }>(
    res,
    'Unable to publish school memorandum.'
  );
  broadcastPortalSync('memos');
  return data.item;
}

export async function updateHrSchoolMemo(
  id: number,
  patch: {
    title?: string;
    memoNumber?: string;
    series?: string;
    calendarMonth?: string;
    issuedDate?: string;
    description?: string;
    extractedText?: string;
  }
): Promise<HrSchoolMemoItem> {
  const res = await authFetch(`/api/hr/memos/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await readJson<{ item: HrSchoolMemoItem }>(
    res,
    'Unable to update school issuance.'
  );
  broadcastPortalSync('memos');
  return data.item;
}

export async function deleteHrSchoolMemo(id: number): Promise<void> {
  const res = await authFetch(`/api/hr/memos/${id}`, { method: 'DELETE' });
  await readJson<{ ok: boolean }>(res, 'Unable to delete school memorandum.');
  broadcastPortalSync('memos');
}

export async function fetchHrMemoBlobUrl(
  id: number
): Promise<{ url: string; mimeType: string }> {
  const res = await authFetch(`/api/hr/memos/${id}/file`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error('Unable to load school memorandum file.');
  }
  const blob = await res.blob();
  return {
    url: URL.createObjectURL(blob),
    mimeType: blob.type || res.headers.get('Content-Type') || 'application/pdf',
  };
}

export async function downloadHrMemoFile(id: number, fileName: string): Promise<void> {
  const res = await authFetch(`/api/hr/memos/${id}/file?download=1`, {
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

export async function fetchHrMemoReads(): Promise<
  { memoId: number; employeeKey: string; employeeName: string; department: string; readAt: string }[]
> {
  const res = await authFetch('/api/hr/memos/reads', { cache: 'no-store' });
  const data = await readJson<{
    items: { memoId: number; employeeKey: string; employeeName: string; department: string; readAt: string }[];
  }>(res, 'Unable to load memo read confirmations.');
  return data.items || [];
}

export interface HrPortalSyncEvent {
  type: 'sync_update' | 'heartbeat';
  domain?: PortalBroadcastDomain;
  action?: string;
  employeeKey?: string;
  id?: number | string;
  sourcePortal?: string;
  timestamp: string;
}

export function subscribeHrPortalStream(handlers: {
  onSyncEvent: (evt: HrPortalSyncEvent) => void;
}): () => void {
  return subscribeAuthenticatedSseStream<HrPortalSyncEvent>({
    url: '/api/hr/events',
    getToken: getAdminToken,
    onEvent: (evt) => {
      if (evt.type === 'sync_update') {
        handlers.onSyncEvent(evt);
      }
    },
  });
}
