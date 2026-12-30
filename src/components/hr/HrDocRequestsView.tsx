import { useEffect, useMemo, useState } from 'react';
import { FileDropzone } from '../ui/FileDropzone';
import {
  AlertCircle,
  Calendar,
  Check,
  ClipboardCheck,
  Download,
  Eye,
  FileCheck2,
  Megaphone,
  Plus,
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
  HrSchoolMemoItem,
  HrSchoolMemoKind,
} from '../../types/hr';
import {
  buildSchoolHeaderFromSettings,
  formatShortMonthDate,
  getStatusLabelClass,
  validateMemoFileDataUrl,
} from '../../utils/hrRules';
import {
  createHrSchoolMemo,
  deleteHrDocRequest,
  deleteHrProfileUpdate,
  deleteHrSchoolMemo,
  downloadHrDocRequestAttachment,
  downloadHrMemoFile,
  fetchHrMemoBlobUrl,
  updateHrDocRequestStatus,
  updateHrProfileUpdateStatus,
} from '../../utils/hrClient';
import { OfficialHrFormsModal, type OfficialHrFormRecord } from './OfficialHrFormsModal';

interface HrDocRequestsViewProps {
  employees: SchoolEmployee[];
  settings: SchoolSettings;
  docRequests: HrDocumentRequest[];
  profileUpdates: HrProfileUpdateRequest[];
  schoolMemos: HrSchoolMemoItem[];
  loading: boolean;
  adminUsername: string;
  onDocRequestUpdated: (item: HrDocumentRequest) => void;
  onDocRequestDeleted: (id: number) => void;
  onProfileUpdateUpdated: (item: HrProfileUpdateRequest) => void;
  onProfileUpdateDeleted: (id: number) => void;
  onMemoCreated: (item: HrSchoolMemoItem) => void;
  onMemoDeleted: (id: number) => void;
  onPersonnelReloadNeeded?: () => void;
  onToast: (message: string) => void;
}

type AdminSubTab = 'requests' | 'updates' | 'memos';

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
  schoolMemos,
  loading,
  adminUsername,
  onDocRequestUpdated,
  onDocRequestDeleted,
  onProfileUpdateUpdated,
  onProfileUpdateDeleted,
  onMemoCreated,
  onMemoDeleted,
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

  const [memoModalOpen, setMemoModalOpen] = useState(false);
  const [memoBusy, setMemoBusy] = useState(false);
  const [memoError, setMemoError] = useState<string | null>(null);
  const [memoForm, setMemoForm] = useState({
    kind: 'memo' as HrSchoolMemoKind,
    title: '',
    memoNumber: '',
    series: String(new Date().getFullYear()),
    calendarMonth: '',
    issuedDate: new Date().toISOString().slice(0, 10),
    description: '',
    fileName: '',
    fileDataUrl: '',
  });

  const [memoPreview, setMemoPreview] = useState<{
    memo: HrSchoolMemoItem;
    blobUrl: string;
    mimeType: string;
  } | null>(null);

  const [printRecord, setPrintRecord] = useState<OfficialHrFormRecord | null>(null);
  const schoolHeader = useMemo(() => buildSchoolHeaderFromSettings(settings), [settings]);

  useEffect(() => {
    return () => {
      if (memoPreview?.blobUrl) {
        URL.revokeObjectURL(memoPreview.blobUrl);
      }
    };
  }, [memoPreview]);

  const compensationFor = (reqItem: HrDocumentRequest) => {
    const match = employees.find(
      (e) =>
        e.id === reqItem.employeeKey ||
        (reqItem.empNo && e.empNo && e.empNo.trim() === reqItem.empNo.trim())
    );
    return match
      ? {
          basicMonthlySalary: match.basicMonthlySalary || 0,
          peraAca: match.peraAca || settings.defaultPeraAca || 2000,
        }
      : undefined;
  };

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

  const filteredMemos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return schoolMemos.filter((m) => {
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.memoNumber.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.calendarMonth.toLowerCase().includes(q)
      );
    });
  }, [schoolMemos, search]);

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

  const handleMemoFileSelected = (file: File | undefined) => {
    setMemoError(null);
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setMemoError('File exceeds the 10 MB upload limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const check = validateMemoFileDataUrl(result);
      if (!check.ok) {
        setMemoError(check.error || 'Unsupported file format.');
        return;
      }
      setMemoForm((prev) => ({ ...prev, fileName: file.name, fileDataUrl: result }));
    };
    reader.readAsDataURL(file);
  };

  const handleCreateMemo = async (e: React.FormEvent) => {
    e.preventDefault();
    setMemoError(null);
    if (!memoForm.title.trim()) {
      setMemoError('Title is required.');
      return;
    }
    setMemoBusy(true);
    try {
      const item = await createHrSchoolMemo({
        kind: memoForm.kind,
        title: memoForm.title.trim(),
        memoNumber: memoForm.memoNumber.trim(),
        series: memoForm.series.trim(),
        calendarMonth: memoForm.calendarMonth.trim(),
        issuedDate: memoForm.issuedDate,
        description: memoForm.description.trim(),
        fileName: memoForm.fileName,
        fileDataUrl: memoForm.fileDataUrl,
      });
      onMemoCreated(item);
      setMemoModalOpen(false);
      onToast(`Published "${item.title}" to Employee Self-Service portal.`);
    } catch (err) {
      setMemoError(err instanceof Error ? err.message : 'Unable to publish issuance.');
    } finally {
      setMemoBusy(false);
    }
  };

  const handlePreviewMemo = async (memo: HrSchoolMemoItem) => {
    if (!memo.hasFile) return;
    try {
      const res = await fetchHrMemoBlobUrl(memo.id);
      setMemoPreview((prev) => {
        if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
        return { memo, blobUrl: res.url, mimeType: res.mimeType };
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to preview document.');
    }
  };

  const handleDeleteMemo = async (memo: HrSchoolMemoItem) => {
    try {
      await deleteHrSchoolMemo(memo.id);
      onMemoDeleted(memo.id);
      onToast(`Removed "${memo.title}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete issuance.');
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
            Human Resources · Certificates, Corrections &amp; Issuances
          </div>
          <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--app-ink)]">
            Docs, Memos &amp; Updates
          </h2>
          <p className="mt-1 text-sm text-[var(--app-ink-secondary)]">
            Process employee certificate requests, approve 201 profile corrections, and publish School Memoranda &amp; Monthly Calendars.
          </p>
        </div>
        {subTab === 'memos' && (
          <button
            type="button"
            onClick={() => {
              setMemoError(null);
              setMemoForm({
                kind: 'memo',
                title: '',
                memoNumber: '',
                series: String(new Date().getFullYear()),
                calendarMonth: '',
                issuedDate: new Date().toISOString().slice(0, 10),
                description: '',
                fileName: '',
                fileDataUrl: '',
              });
              setMemoModalOpen(true);
            }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
          >
            <Plus className="h-3.5 w-3.5" />
            Publish Memo / Calendar
          </button>
        )}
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
          <button
            type="button"
            onClick={() => setSubTab('memos')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors tabular-nums ${
              subTab === 'memos'
                ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
            }`}
          >
            <Megaphone className="h-3.5 w-3.5" />
            Memos &amp; Calendars ({schoolMemos.length})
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

      {/* SUB-TAB: SCHOOL MEMOS & MONTHLY CALENDAR */}
      {subTab === 'memos' && (
        <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
          {!filteredMemos.length ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-semibold">No School Memoranda or Calendars published yet</p>
              <p className="mt-1 text-xs text-[var(--app-ink-muted)]">
                Upload PDFs or image circulars here to broadcast them directly into the Employee Self-Service portal.
              </p>
              <button
                type="button"
                onClick={() => setMemoModalOpen(true)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
              >
                <Plus className="h-3.5 w-3.5" />
                Publish Memo / Calendar
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Type &amp; Ref No.</th>
                    <th className="px-4 py-2.5 font-medium">Title &amp; Summary</th>
                    <th className="px-4 py-2.5 font-medium">Issued Date</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--app-border)]">
                  {filteredMemos.map((memo) => (
                    <tr key={memo.id} className="hover:bg-[var(--app-surface-muted)]/40">
                      <td className="px-4 py-3 tabular-nums">
                        <div className="flex items-center gap-1.5 font-mono font-semibold">
                          {memo.kind === 'calendar' ? (
                            <Calendar className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                          ) : (
                            <Megaphone className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                          )}
                          {memo.memoNumber || (memo.kind === 'calendar' ? 'CALENDAR' : 'MEMO')}
                        </div>
                        <div className="text-[11px] text-[var(--app-ink-muted)]">
                          {memo.kind === 'calendar'
                            ? `Calendar ${memo.calendarMonth || ''}`
                            : `Memo${memo.series ? ` · s. ${memo.series}` : ''}`}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold">{memo.title}</div>
                        {memo.description && (
                          <div className="line-clamp-2 text-[11px] text-[var(--app-ink-muted)]">
                            {memo.description}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                        {formatShortMonthDate(memo.issuedDate)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {memo.hasFile && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handlePreviewMemo(memo)}
                                className="inline-flex items-center gap-1 rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] hover:border-teal-600/50"
                              >
                                <Eye className="h-3 w-3" />
                                View
                              </button>
                              <button
                                type="button"
                                onClick={() => void downloadHrMemoFile(memo.id, memo.fileName)}
                                aria-label={`Download ${memo.title}`}
                                className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] hover:border-teal-600/50"
                              >
                                <Download className="h-3 w-3" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteMemo(memo)}
                            aria-label={`Delete ${memo.title}`}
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

      {/* Publish School Memo / Calendar Modal */}
      {memoModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleCreateMemo}
            className="w-full max-w-lg rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold">Publish School Memorandum / Calendar</h3>
              <button
                type="button"
                onClick={() => setMemoModalOpen(false)}
                aria-label="Close"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[75vh] space-y-3 overflow-y-auto p-5">
              {memoError && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {memoError}
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Kind *</span>
                  <select
                    value={memoForm.kind}
                    onChange={(e) =>
                      setMemoForm({ ...memoForm, kind: e.target.value as HrSchoolMemoKind })
                    }
                    className={inputCls}
                  >
                    <option value="memo">School Memorandum</option>
                    <option value="calendar">Monthly Calendar of Activities</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Issued Date</span>
                  <input
                    type="date"
                    value={memoForm.issuedDate}
                    onChange={(e) => setMemoForm({ ...memoForm, issuedDate: e.target.value })}
                    className={inputCls}
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Title *</span>
                <input
                  required
                  value={memoForm.title}
                  onChange={(e) => setMemoForm({ ...memoForm, title: e.target.value })}
                  className={inputCls}
                  placeholder="e.g. School Memorandum No. 042 — INSET Schedule"
                />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Memo No.</span>
                  <input
                    value={memoForm.memoNumber}
                    onChange={(e) => setMemoForm({ ...memoForm, memoNumber: e.target.value })}
                    className={inputCls}
                    placeholder="SM-042"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Series</span>
                  <input
                    value={memoForm.series}
                    onChange={(e) => setMemoForm({ ...memoForm, series: e.target.value })}
                    className={inputCls}
                    placeholder="2026"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Calendar Month</span>
                  <input
                    value={memoForm.calendarMonth}
                    onChange={(e) => setMemoForm({ ...memoForm, calendarMonth: e.target.value })}
                    className={inputCls}
                    placeholder="December 2026"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Description</span>
                <textarea
                  rows={2}
                  value={memoForm.description}
                  onChange={(e) => setMemoForm({ ...memoForm, description: e.target.value })}
                  className={inputCls}
                />
              </label>
              <div className="space-y-1">
                <span className="block text-[11px] font-medium text-[var(--app-ink-secondary)]">
                  Attachment (PDF or Image · max 10 MB)
                </span>
                <FileDropzone
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  title="Drop PDF or image scan here, or click to browse"
                  subtitle="PDF, JPG, PNG, or WebP up to 10 MB"
                  fileName={memoForm.fileName}
                  onFilesSelected={(files) => handleMemoFileSelected(files[0])}
                  onClear={() => setMemoForm({ ...memoForm, fileName: '', fileDataUrl: '' })}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setMemoModalOpen(false)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={memoBusy}
                className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
              >
                {memoBusy ? 'Publishing...' : 'Publish Issuance'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Memo Preview Modal */}
      {memoPreview && (
        <div className="fixed inset-0 z-[75] flex flex-col bg-slate-950/75 backdrop-blur-[2px]">
          <div className="flex items-center justify-between border-b border-white/10 bg-slate-900 px-5 py-3 text-white">
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold">{memoPreview.memo.title}</h3>
              <p className="text-[11px] text-slate-300">{memoPreview.memo.fileName}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void downloadHrMemoFile(memoPreview.memo.id, memoPreview.memo.fileName)
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-500"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </button>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(memoPreview.blobUrl);
                  setMemoPreview(null);
                }}
                aria-label="Close preview"
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-auto p-4 sm:p-6">
            <div className="mx-auto max-w-4xl rounded-lg bg-white p-2 shadow-2xl">
              {memoPreview.mimeType.startsWith('image/') ? (
                <img
                  src={memoPreview.blobUrl}
                  alt={memoPreview.memo.title}
                  className="mx-auto max-h-[82vh] w-auto object-contain"
                />
              ) : (
                <iframe
                  src={memoPreview.blobUrl}
                  title={memoPreview.memo.title}
                  className="h-[82vh] w-full rounded border border-slate-200"
                />
              )}
            </div>
          </div>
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
