import { authFetch } from './adminAuth';
import type {
  Hr201CategoryId,
  Hr201Document,
  HrEmployeeAccount,
  HrLeaveApplication,
  HrLocatorSlip,
  HrLocatorType,
  HrPersonnelRecord,
  HrRequestStatus,
  HrSummaryPayload,
  HrTravelAccompanyingPerson,
  HrTravelAuthority,
  HrTravelFundSource,
  HrTravelScope,
  HrTravelType,
} from '../types/hr';
import type { HrSyncCounts, HrSyncSnapshotPayload } from './hrSyncRules';

async function readJson<T>(res: Response, fallback: string): Promise<T> {
  let payload: (T & { error?: string }) | null = null;
  try {
    payload = (await res.json()) as T & { error?: string };
  } catch {
    payload = null;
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
  return readJson<{ items: HrPersonnelRecord[]; count: number }>(
    res,
    'Unable to sync personnel records.'
  );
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
  return data.item;
}

export async function deleteHr201Document(id: number): Promise<void> {
  const res = await authFetch(`/api/hr/documents/${id}`, { method: 'DELETE' });
  await readJson<{ ok: boolean }>(res, 'Unable to delete document.');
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
  reason: string;
  creditBalanceAtFiling: number;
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
  return data.item;
}

export async function deleteHrLeaveApplication(id: number): Promise<void> {
  const res = await authFetch(`/api/hr/leaves/${id}`, { method: 'DELETE' });
  await readJson<{ ok: boolean }>(res, 'Unable to delete leave application.');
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
  return data.item;
}

export async function deleteHrTravelAuthority(id: number): Promise<void> {
  const res = await authFetch(`/api/hr/travels/${id}`, { method: 'DELETE' });
  await readJson<{ ok: boolean }>(res, 'Unable to delete authority to travel.');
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
  return data.item;
}

export async function deleteHrEmployeeAccount(employeeKey: string): Promise<void> {
  const res = await authFetch(`/api/hr/accounts/${encodeURIComponent(employeeKey)}`, {
    method: 'DELETE',
  });
  await readJson<{ ok: boolean }>(res, 'Unable to delete employee portal account.');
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
  return data.item;
}

export async function deleteHrLocatorSlip(id: number): Promise<void> {
  const res = await authFetch(`/api/hr/locators/${id}`, { method: 'DELETE' });
  await readJson<{ ok: boolean }>(res, 'Unable to delete locator slip.');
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
  return data.item;
}





