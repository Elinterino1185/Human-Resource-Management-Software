import { useMemo, useState } from 'react';
import {
  Check,
  ClipboardCheck,
  Download,
  FileCheck2,
  Printer,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { SchoolEmployee, SchoolSettings } from '../../types/dtr';
import type {
  HrDocRequestStatus,
  HrDocumentRequest,
  HrProfileUpdateRequest,
} from '../../types/hr';
import {
  buildSchoolHeaderFromSettings,
  formatShortMonthDate,
  getStatusLabelClass,
} from '../../utils/hrRules';
import {
  deleteHrDocRequest,
  deleteHrProfileUpdate,
  downloadHrDocRequestAttachment,
  updateHrDocRequestStatus,
  updateHrProfileUpdateStatus,
} from '../../utils/hrClient';
import { OfficialHrFormsModal, type OfficialHrFormRecord } from './OfficialHrFormsModal';

interface HrDocRequestsViewProps {
  employees: SchoolEmployee[];
  settings: SchoolSettings;
  docRequests: HrDocumentRequest[];
  profileUpdates: HrProfileUpdateRequest[];
  loading: boolean;
  adminUsername: string;
  onDocRequestUpdated: (item: HrDocumentRequest) => void;
  onDocRequestDeleted: (id: number) => void;
  onProfileUpdateUpdated: (item: HrProfileUpdateRequest) => void;
  onProfileUpdateDeleted: (id: number) => void;
  onPersonnelReloadNeeded?: () => void;
  onToast: (message: string) => void;
}

type AdminSubTab = 'requests' | 'updates';

const DOC_STATUS_TABS: ('All' | HrDocRequestStatus)[] = [
  'All',
  'Pending',
  'Processing',
  'Ready',
  'Released',
  'Disapproved',
];

export function HrDocRequestsView({
  employees,
  settings,
  docRequests,
  profileUpdates,
  loading,
  adminUsername,
  onDocRequestUpdated,
  onDocRequestDeleted,
  onProfileUpdateUpdated,
  onProfileUpdateDeleted,
  onPersonnelReloadNeeded,
  onToast,
}: HrDocRequestsViewProps) {
  const [subTab, setSubTab] = useState<AdminSubTab>('requests');
  const [docStatusFilter, setDocStatusFilter] = useState<'All' | HrDocRequestStatus>('All');
  const [updateFilter, setUpdateFilter] = useState<'All' | 'Pending' | 'Approved' | 'Disapproved'>('All');
  const [search, setSearch] = useState('');

  const [docModal, setDocModal] = useState<{
    item: HrDocumentRequest;
    nextStatus: HrDocRequestStatus;
  } | null>(null);
  const [docRemarks, setDocRemarks] = useState('');
  const [docBusy, setDocBusy] = useState(false);

  const [updateModal, setUpdateModal] = useState<{
    item: HrProfileUpdateRequest;
    action: 'Approved' | 'Disapproved';
  } | null>(null);
  const [updateRemarks, setUpdateRemarks] = useState('');
  const [applyToProfile, setApplyToProfile] = useState(true);
  const [updateBusy, setUpdateBusy] = useState(false);

  const [printRecord, setPrintRecord] = useState<OfficialHrFormRecord | null>(null);
  const schoolHeader = useMemo(() => buildSchoolHeaderFromSettings(settings), [settings]);

  const employeeMatchFor = (reqItem: HrDocumentRequest) =>
    employees.find(
      (e) =>
        e.id === reqItem.employeeKey ||
        (reqItem.empNo && e.empNo && e.empNo.trim() === reqItem.empNo.trim())
    );

  const compensationFor = (reqItem: HrDocumentRequest) => {
    const match = employeeMatchFor(reqItem);
    return match
      ? {
          basicMonthlySalary: match.basicMonthlySalary || 0,
          peraAca: match.peraAca || settings.defaultPeraAca || 2000,
        }
      : undefined;
  };

  const employmentStatusFor = (reqItem: HrDocumentRequest) =>
    employeeMatchFor(reqItem)?.status || undefined;

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return docRequests.filter((item) => {
      if (docStatusFilter !== 'All' && item.status !== docStatusFilter) return false;
      if (!q) return true;
      return (
        item.controlNo.toLowerCase().includes(q) ||
        item.employeeName.toLowerCase().includes(q) ||
        item.docType.toLowerCase().includes(q) ||
        item.otherDocType.toLowerCase().includes(q) ||
        item.purpose.toLowerCase().includes(q)
      );
    });
  }, [docRequests, docStatusFilter, search]);

  const filteredUpdates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profileUpdates.filter((item) => {
      if (updateFilter !== 'All' && item.status !== updateFilter) return false;
      if (!q) return true;
      return (
        item.controlNo.toLowerCase().includes(q) ||
        item.employeeName.toLowerCase().includes(q) ||
        item.fieldLabel.toLowerCase().includes(q) ||
        item.newValue.toLowerCase().includes(q)
      );
    });
  }, [profileUpdates, updateFilter, search]);

  const handleConfirmDocStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docModal) return;
    setDocBusy(true);
    try {
      const updated = await updateHrDocRequestStatus(docModal.item.id, {
        status: docModal.nextStatus,
        hrRemarks: docRemarks.trim(),
        processedBy: adminUsername || settings.hrmoName || 'HR Office',
      });
      onDocRequestUpdated(updated);
      setDocModal(null);
      setDocRemarks('');
      onToast(`${updated.controlNo} updated to ${updated.status}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update document request.');
    } finally {
      setDocBusy(false);
    }
  };

  const handleDeleteDocRequest = async (item: HrDocumentRequest) => {
    try {
      await deleteHrDocRequest(item.id);
      onDocRequestDeleted(item.id);
      onToast(`Deleted ${item.controlNo}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete document request.');
    }
  };

  const handleConfirmUpdateDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!updateModal) return;
    setUpdateBusy(true);
    try {
      const updated = await updateHrProfileUpdateStatus(updateModal.item.id, {
        status: updateModal.action,
        reviewedBy: adminUsername || settings.hrmoName || 'HR Office',
        reviewerRemarks: updateRemarks.trim(),
        applyToProfile: updateModal.action === 'Approved' ? applyToProfile : false,
      });
      onProfileUpdateUpdated(updated);
      if (updateModal.action === 'Approved' && applyToProfile) {
        onPersonnelReloadNeeded?.();
      }
      setUpdateModal(null);
      setUpdateRemarks('');
      onToast(`${updated.controlNo} marked ${updated.status}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update correction request.');
    } finally {
      setUpdateBusy(false);
    }
  };

  const handleDeleteProfileUpdate = async (item: HrProfileUpdateRequest) => {
    try {
      await deleteHrProfileUpdate(item.id);
      onProfileUpdateDeleted(item.id);
      onToast(`Deleted ${item.controlNo}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete correction request.');
    }
  };

  const pendingDocsCount = docRequests.filter(
    (r) => r.status === 'Pending' || r.status === 'Processing'
  ).length;
  const pendingUpdatesCount = profileUpdates.filter((u) => u.status === 'Pending').length;

  return (
    <div className="space-y-6">
      {/* Header Band */}
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--app-border)] pb-5 sm:flex-row sm:items-end">
        <div>
          <div className="text-xs font-medium text-[var(--app-ink-muted)]">
            Human Resources · Certificates &amp; Corrections
          </div>
          <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--app-ink)]">
            Doc Requests &amp; Updates
          </h2>
          <p className="mt-1 text-sm text-[var(--app-ink-secondary)]">
            Process employee certificate requests and approve 201 profile correction requests. School Memos and Calendars are managed separately in the sidebar.
          </p>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--app-surface-muted)] p-1">
          <button
            type="button"
            onClick={() => setSubTab('requests')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors tabular-nums ${
              subTab === 'requests'
                ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
            }`}
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            Document Requests ({pendingDocsCount} open / {docRequests.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('updates')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors tabular-nums ${
              subTab === 'updates'
                ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            201 Corrections ({pendingUpdatesCount} pending / {profileUpdates.length})
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-ink-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search control no., name, title..."
            className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 pr-3 pl-8 text-xs focus:border-teal-600 focus:outline-none"
          />
        </div>
      </div>

      {/* SUB-TAB: DOCUMENT REQUESTS */}
      {subTab === 'requests' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--app-surface-muted)] p-1">
            {DOC_STATUS_TABS.map((s) => {
              const cnt =
                s === 'All'
                  ? docRequests.length
                  : docRequests.filter((r) => r.status === s).length;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setDocStatusFilter(s)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium tabular-nums ${
                    docStatusFilter === s
                      ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                      : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
                  }`}
                >
                  {s} ({cnt})
                </button>
              );
            })}
          </div>

          <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
            {loading ? (
              <div className="p-6 text-xs text-[var(--app-ink-muted)]">Loading document requests...</div>
            ) : !filteredDocs.length ? (
              <div className="px-6 py-14 text-center text-xs text-[var(--app-ink-muted)]">
                No employee document requests found matching the filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-xs">
                  <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Control No.</th>
                      <th className="px-4 py-2.5 font-medium">Employee</th>
                      <th className="px-4 py-2.5 font-medium">Document &amp; Purpose</th>
                      <th className="px-4 py-2.5 font-medium">Filed</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                      <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--app-border)]">
                    {filteredDocs.map((item) => (
                      <tr key={item.id} className="hover:bg-[var(--app-surface-muted)]/40">
                        <td className="px-4 py-3 font-mono font-semibold tabular-nums">
                          {item.controlNo}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold">{item.employeeName}</div>
                          <div className="text-[11px] text-[var(--app-ink-muted)]">
                            {item.department}
                            {item.positionTitle ? ` · ${item.positionTitle}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold">
                            {item.docType === 'Others' && item.otherDocType
                              ? item.otherDocType
                              : item.docType}
                          </div>
                          <div className="text-[11px] text-[var(--app-ink-muted)]">
                            {item.purpose}
                            {item.firstDayOfService
                              ? ` · First Day: ${formatShortMonthDate(item.firstDayOfService)}`
                              : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                          {formatShortMonthDate(item.createdAt)}
                        </td>
                        <td className={`px-4 py-3 font-semibold whitespace-nowrap ${getStatusLabelClass(item.status)}`}>
                          {item.status}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {(item.status === 'Pending' || item.status === 'Processing') && (
                              <>
                                {item.status === 'Pending' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDocRemarks(item.hrRemarks || '');
                                      setDocModal({ item, nextStatus: 'Processing' });
                                    }}
                                    className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium hover:border-teal-600/50"
                                  >
                                    Process
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDocRemarks(item.hrRemarks || '');
                                    setDocModal({ item, nextStatus: 'Ready' });
                                  }}
                                  className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                                >
                                  <Check className="inline h-3 w-3" /> Mark Ready
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDocRemarks(item.hrRemarks || '');
                                    setDocModal({ item, nextStatus: 'Disapproved' });
                                  }}
                                  aria-label={`Disapprove ${item.controlNo}`}
                                  className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-rose-700 hover:border-rose-400 dark:text-rose-300"
                                >
                                  <XCircle className="inline h-3 w-3" />
                                </button>
                              </>
                            )}
                            {item.status === 'Ready' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDocRemarks(item.hrRemarks || '');
                                  setDocModal({ item, nextStatus: 'Released' });
                                }}
                                className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                              >
                                Mark Released
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setPrintRecord({
                                  kind: 'certificate',
                                  data: item,
                                  employeeCompensation: compensationFor(item),
                                  employeeStatus: employmentStatusFor(item),
                                })
                              }
                              title="Open Printable Certificate"
                              className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] hover:border-teal-600/50"
                            >
                              <Printer className="h-3 w-3" />
                            </button>
                            {item.hasAttachment && (
                              <button
                                type="button"
                                onClick={() => void downloadHrDocRequestAttachment(item)}
                                title="Download attached file"
                                className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] hover:border-teal-600/50"
                              >
                                <Download className="h-3 w-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDeleteDocRequest(item)}
                              aria-label={`Delete ${item.controlNo}`}
                              className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-rose-700 hover:border-rose-400 dark:text-rose-300"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB: 201 PROFILE UPDATE REQUESTS */}
      {subTab === 'updates' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--app-surface-muted)] p-1">
            {(['All', 'Pending', 'Approved', 'Disapproved'] as const).map((s) => {
              const cnt =
                s === 'All'
                  ? profileUpdates.length
                  : profileUpdates.filter((u) => u.status === s).length;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setUpdateFilter(s)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium tabular-nums ${
                    updateFilter === s
                      ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                      : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
                  }`}
                >
                  {s} ({cnt})
                </button>
              );
            })}
          </div>

          <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
            {!filteredUpdates.length ? (
              <div className="px-6 py-14 text-center text-xs text-[var(--app-ink-muted)]">
                No 201 correction requests found.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Control No.</th>
                      <th className="px-4 py-2.5 font-medium">Employee &amp; Field</th>
                      <th className="px-4 py-2.5 font-medium">Current vs Requested Value</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                      <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--app-border)]">
                    {filteredUpdates.map((item) => (
                      <tr key={item.id} className="hover:bg-[var(--app-surface-muted)]/40">
                        <td className="px-4 py-3 font-mono font-semibold tabular-nums">
                          {item.controlNo}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold">{item.employeeName}</div>
                          <div className="text-[11px] text-[var(--app-ink-muted)]">
                            {item.fieldLabel}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-[11px] text-[var(--app-ink-muted)]">
                            From: <span className="font-mono">{item.currentValue || '—'}</span>
                          </div>
                          <div className="font-semibold text-teal-800 dark:text-[#7fd4b8]">
                            To: <span className="font-mono">{item.newValue}</span>
                          </div>
                          {item.remarks && (
                            <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)]">
                              Note: {item.remarks}
                            </div>
                          )}
                        </td>
                        <td className={`px-4 py-3 font-semibold whitespace-nowrap ${getStatusLabelClass(item.status)}`}>
                          {item.status}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {item.status === 'Pending' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setUpdateRemarks('');
                                    setApplyToProfile(true);
                                    setUpdateModal({ item, action: 'Approved' });
                                  }}
                                  className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                                >
                                  <Check className="inline h-3 w-3" /> Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setUpdateRemarks('');
                                    setApplyToProfile(false);
                                    setUpdateModal({ item, action: 'Disapproved' });
                                  }}
                                  aria-label={`Disapprove ${item.controlNo}`}
                                  className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-rose-700 hover:border-rose-400 dark:text-rose-300"
                                >
                                  <XCircle className="inline h-3 w-3" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDeleteProfileUpdate(item)}
                              aria-label={`Delete ${item.controlNo}`}
                              className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-rose-700 hover:border-rose-400 dark:text-rose-300"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Document Request Decision Modal */}
      {docModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleConfirmDocStatus}
            className="w-full max-w-md rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold">
                Update {docModal.item.controlNo} → {docModal.nextStatus}
              </h3>
              <button
                type="button"
                onClick={() => setDocModal(null)}
                aria-label="Close"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              <p className="text-[var(--app-ink-secondary)]">
                Employee: <strong className="text-[var(--app-ink)]">{docModal.item.employeeName}</strong>
                <br />
                Document: {docModal.item.docType}
              </p>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                  HR Notes / Pickup Instructions
                </span>
                <textarea
                  rows={2}
                  value={docRemarks}
                  onChange={(e) => setDocRemarks(e.target.value)}
                  className={inputCls}
                  placeholder="Optional instructions or release remarks..."
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setDocModal(null)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={docBusy}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60 ${
                  docModal.nextStatus === 'Disapproved'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600'
                }`}
              >
                {docBusy ? 'Saving...' : `Confirm ${docModal.nextStatus}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 201 Correction Decision Modal */}
      {updateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleConfirmUpdateDecision}
            className="w-full max-w-md rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold">
                {updateModal.action} {updateModal.item.controlNo}
              </h3>
              <button
                type="button"
                onClick={() => setUpdateModal(null)}
                aria-label="Close"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              <p className="text-[var(--app-ink-secondary)]">
                Employee: <strong className="text-[var(--app-ink)]">{updateModal.item.employeeName}</strong>
                <br />
                Field: <strong>{updateModal.item.fieldLabel}</strong> →{' '}
                <strong className="font-mono">{updateModal.item.newValue}</strong>
              </p>
              {updateModal.action === 'Approved' && updateModal.item.fieldKey !== 'other' && (
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={applyToProfile}
                    onChange={(e) => setApplyToProfile(e.target.checked)}
                    className="rounded border-[var(--app-border)]"
                  />
                  Automatically update official 201 personnel record upon approval
                </label>
              )}
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                  Reviewer Remarks
                </span>
                <textarea
                  rows={2}
                  value={updateRemarks}
                  onChange={(e) => setUpdateRemarks(e.target.value)}
                  className={inputCls}
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setUpdateModal(null)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={updateBusy}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60 ${
                  updateModal.action === 'Approved'
                    ? 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600'
                    : 'bg-rose-700 hover:bg-rose-800'
                }`}
              >
                {updateBusy ? 'Saving...' : `Confirm ${updateModal.action}`}
              </button>
            </div>
          </form>
        </div>
      )}

      <OfficialHrFormsModal
        open={Boolean(printRecord)}
        record={printRecord}
        schoolHeader={schoolHeader}
        onClose={() => setPrintRecord(null)}
      />
    </div>
  );
}

const inputCls =
  'w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none';
