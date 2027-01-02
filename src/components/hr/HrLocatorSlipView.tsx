import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Lock,
  MapPin,
  Printer,
  Search,
  Send,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { SchoolEmployee, SchoolSettings } from '../../types/dtr';
import type {
  FilingConflictItem,
  HrLocatorSlip,
  HrLocatorType,
  HrPersonnelRecord,
  HrRequestStatus,
} from '../../types/hr';
import {
  buildSchoolHeaderFromSettings,
  formatShortDateRange,
  getStatusLabelClass,
  hasOfficialTrackingNumber,
  HR_LOCATOR_TYPES,
  isApprovedForOfficialForm,
  resolveOfficialSchoolName,
  validateDecisionPayload,
} from '../../utils/hrRules';
import { downloadCsvFile, formatIsoTodayLocal } from '../../utils/csvExport';
import {
  checkHrFilingOverlap,
  createHrLocatorSlip,
  deleteHrLocatorSlip,
  HrSupersedeConflictError,
  updateHrLocatorStatus,
} from '../../utils/hrClient';
import { OfficialHrFormsModal } from './OfficialHrFormsModal';

interface HrLocatorSlipViewProps {
  employees: SchoolEmployee[];
  personnelRecords: HrPersonnelRecord[];
  settings: SchoolSettings;
  locatorSlips: HrLocatorSlip[];
  loading: boolean;
  onLocatorCreated: (item: HrLocatorSlip) => void;
  onLocatorUpdated: (item: HrLocatorSlip) => void;
  onLocatorDeleted: (id: number) => void;
  onPostLocatorToDtr: (locator: HrLocatorSlip) => Promise<void>;
  onToast: (message: string) => void;
}

const STATUS_TABS: ('All' | HrRequestStatus)[] = [
  'All',
  'Pending',
  'Approved',
  'Completed',
  'Disapproved',
  'Cancelled',
];

export function HrLocatorSlipView({
  employees,
  personnelRecords,
  settings,
  locatorSlips,
  loading,
  onLocatorCreated,
  onLocatorUpdated,
  onLocatorDeleted,
  onPostLocatorToDtr,
  onToast,
}: HrLocatorSlipViewProps) {
  const [statusFilter, setStatusFilter] = useState<'All' | HrRequestStatus>('All');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [printTarget, setPrintTarget] = useState<HrLocatorSlip | null>(null);
  const [decisionTarget, setDecisionTarget] = useState<{
    item: HrLocatorSlip;
    action: 'Approved' | 'Disapproved' | 'Completed';
  } | null>(null);
  const [decisionRemarks, setDecisionRemarks] = useState('');
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [conflictPrompt, setConflictPrompt] = useState<{
    conflicts: FilingConflictItem[];
  } | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);

  const staffOptions = useMemo(() => {
    const map = new Map<
      string,
      { key: string; name: string; empNo: string; department: string; positionTitle: string }
    >();
    for (const e of employees) {
      map.set(e.id, {
        key: e.id,
        name: e.name,
        empNo: e.empNo || '',
        department: e.department,
        positionTitle: e.positionTitle || '',
      });
    }
    for (const p of personnelRecords) {
      if (!map.has(p.employeeKey)) {
        map.set(p.employeeKey, {
          key: p.employeeKey,
          name: p.fullName,
          empNo: p.empNo || '',
          department: p.department || 'JHS',
          positionTitle: p.positionTitle || '',
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [employees, personnelRecords]);

  const [form, setForm] = useState({
    employeeKey: '',
    manualName: '',
    manualPosition: '',
    manualDept: 'JHS',
    permanentStation: resolveOfficialSchoolName(settings.schoolName),
    locatorType: 'On Official Business' as HrLocatorType,
    locatorDate: todayIso,
    timeRange: '8:00 AM - 5:00 PM',
    destination: '',
    purpose: '',
  });

  const selectedStaff = useMemo(
    () => staffOptions.find((s) => s.key === form.employeeKey) || null,
    [staffOptions, form.employeeKey]
  );

  const schoolHeader = useMemo(() => buildSchoolHeaderFromSettings(settings), [settings]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return locatorSlips.filter((item) => {
      if (statusFilter !== 'All' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.controlNo.toLowerCase().includes(q) ||
        item.employeeName.toLowerCase().includes(q) ||
        item.destination.toLowerCase().includes(q) ||
        item.purpose.toLowerCase().includes(q)
      );
    });
  }, [locatorSlips, statusFilter, search]);

  const openNewModal = () => {
    setFormError(null);
    setConflictPrompt(null);
    setForm({
      employeeKey: staffOptions[0]?.key || '__manual__',
      manualName: '',
      manualPosition: '',
      manualDept: 'JHS',
      permanentStation: resolveOfficialSchoolName(settings.schoolName),
      locatorType: 'On Official Business',
      locatorDate: todayIso,
      timeRange: '8:00 AM - 5:00 PM',
      destination: '',
      purpose: '',
    });
    setModalOpen(true);
  };

  const submitLocatorPayload = async (confirmSupersede: boolean) => {
    setFormError(null);
    const isManual = form.employeeKey === '__manual__' || staffOptions.length === 0;
    const employeeName = isManual ? form.manualName.trim() : selectedStaff?.name || '';
    const employeeKey = isManual
      ? `ext_${employeeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`
      : selectedStaff?.key || '';
    if (!employeeName) {
      setFormError('Select or enter the requesting employee.');
      return;
    }
    if (!form.locatorDate) {
      setFormError('Select the date of the locator slip.');
      return;
    }
    if (!form.destination.trim() || !form.purpose.trim()) {
      setFormError('Destination and purpose of travel are required.');
      return;
    }

    setSubmitting(true);
    try {
      if (!confirmSupersede) {
        const conflicts = await checkHrFilingOverlap({
          employeeKey,
          startDate: form.locatorDate,
          endDate: form.locatorDate,
        }).catch(() => [] as FilingConflictItem[]);
        if (conflicts.length > 0) {
          setConflictPrompt({ conflicts });
          return;
        }
      }

      const created = await createHrLocatorSlip({
        employeeKey,
        employeeName,
        empNo: isManual ? '' : selectedStaff?.empNo || '',
        department: isManual ? form.manualDept : selectedStaff?.department || 'JHS',
        positionTitle: isManual ? form.manualPosition.trim() : selectedStaff?.positionTitle || '',
        permanentStation:
          form.permanentStation.trim() || resolveOfficialSchoolName(settings.schoolName),
        dateFiled: todayIso,
        locatorDate: form.locatorDate,
        timeRange: form.timeRange.trim() || 'Whole Day',
        locatorType: form.locatorType,
        destination: form.destination.trim(),
        purpose: form.purpose.trim(),
        confirmSupersede,
      });
      onLocatorCreated(created);
      setConflictPrompt(null);
      setModalOpen(false);
      onToast(`Submitted Locator Slip ${created.controlNo} for School Head approval.`);
    } catch (err) {
      if (err instanceof HrSupersedeConflictError) {
        setConflictPrompt({ conflicts: err.conflicts });
        return;
      }
      setFormError(err instanceof Error ? err.message : 'Unable to submit locator slip.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitLocatorPayload(false);
  };

  const handleConfirmDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionTarget) return;
    setDecisionError(null);
    const check = validateDecisionPayload(decisionTarget.action, decisionRemarks);
    if (!check.ok) {
      setDecisionError(check.error || 'Please fill in required fields.');
      return;
    }
    setDecisionBusy(true);
    try {
      const updated = await updateHrLocatorStatus(decisionTarget.item.id, {
        status: decisionTarget.action,
        approverName: settings.approvedByName || settings.certifiedByName || 'School Head',
        approverRemarks: check.remarks,
      });
      onLocatorUpdated(updated);
      setDecisionTarget(null);
      setDecisionRemarks('');
      onToast(`${updated.controlNo} marked ${updated.status}`);
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Unable to update locator slip.');
    } finally {
      setDecisionBusy(false);
    }
  };

  const handleCancel = async (item: HrLocatorSlip) => {
    try {
      const updated = await updateHrLocatorStatus(item.id, { status: 'Cancelled' });
      onLocatorUpdated(updated);
      onToast(`Cancelled ${updated.controlNo}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to cancel locator slip.');
    }
  };

  const handleDelete = async (item: HrLocatorSlip) => {
    try {
      await deleteHrLocatorSlip(item.id);
      onLocatorDeleted(item.id);
      onToast(`Deleted ${item.controlNo}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete locator slip.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--app-border)] pb-5 sm:flex-row sm:items-end">
        <div>
          <div className="text-xs font-medium text-[var(--app-ink-muted)]">
            Human Resources · Official Field Movement &amp; Certification
          </div>
          <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--app-ink)]">
            Locator Slips
          </h2>
          <p className="mt-1 text-sm text-[var(--app-ink-secondary)]">
            Log same-day official business or official time dispatches. Official tracking numbers and printable slips unlock upon School Head approval.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              downloadCsvFile(
                `Locator_Slip_Register_${formatIsoTodayLocal()}.csv`,
                [
                  'Tracking No.',
                  'Employee Name',
                  'Department',
                  'Position',
                  'Date',
                  'Time Range',
                  'Type',
                  'Destination',
                  'Purpose',
                  'Status',
                  'Approver',
                ],
                filtered.map((loc) => [
                  loc.controlNo,
                  loc.employeeName,
                  loc.department,
                  loc.positionTitle,
                  loc.locatorDate,
                  loc.timeRange,
                  loc.locatorType,
                  loc.destination,
                  loc.purpose,
                  loc.status,
                  loc.approverName,
                ])
              );
              onToast(`Exported ${filtered.length} locator slip record(s) to CSV.`);
            }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-ink)] transition-colors hover:border-teal-600/60 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-[#f3faf7] transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap"
          >
            <MapPin className="h-3.5 w-3.5" />
            New Locator Slip
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--app-surface-muted)] p-1">
          {STATUS_TABS.map((tab) => {
            const count =
              tab === 'All'
                ? locatorSlips.length
                : locatorSlips.filter((l) => l.status === tab).length;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                  statusFilter === tab
                    ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                    : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
                }`}
              >
                {tab} ({count})
              </button>
            );
          })}
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-ink-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tracking no., name, destination..."
            className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 pr-3 pl-8 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none"
          />
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
        {loading ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-11 animate-pulse rounded-lg bg-[var(--app-surface-muted)]" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <p className="text-sm font-semibold text-[var(--app-ink)]">
              No locator slips found
            </p>
            <p className="mt-1 text-xs text-[var(--app-ink-muted)]">
              {locatorSlips.length === 0
                ? 'Issue your first DepEd Locator Slip for short-term official errands or division office visits.'
                : 'Try adjusting your status filter or search query.'}
            </p>
            <button
              type="button"
              onClick={openNewModal}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
            >
              <MapPin className="h-3.5 w-3.5" />
              New Locator Slip
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-xs">
              <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Tracking No.</th>
                  <th className="px-4 py-2.5 font-medium">Personnel</th>
                  <th className="px-4 py-2.5 font-medium">Destination &amp; Purpose</th>
                  <th className="px-4 py-2.5 font-medium">Date &amp; Time</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border)]">
                {filtered.map((item) => {
                  const hasOfficial = hasOfficialTrackingNumber(item.controlNo);
                  const formUnlocked = isApprovedForOfficialForm(item.status);
                  return (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-[var(--app-surface-muted)]/40"
                    >
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                        {hasOfficial ? (
                          <span className="font-mono font-semibold text-[var(--app-ink)]">
                            {item.controlNo}
                          </span>
                        ) : (
                          <div>
                            <div className="font-semibold text-amber-700 dark:text-amber-300">
                              Pending Approval
                            </div>
                            <div className="font-mono text-[10px] text-[var(--app-ink-muted)]">
                              Ref: {item.controlNo}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[var(--app-ink)]">{item.employeeName}</div>
                        <div className="text-[11px] text-[var(--app-ink-muted)]">
                          {item.department}
                          {item.positionTitle ? ` · ${item.positionTitle}` : ''}
                        </div>
                      </td>
                      <td className="max-w-xs px-4 py-3">
                        <div className="truncate font-semibold text-[var(--app-ink)]">
                          {item.destination}
                        </div>
                        <div className="truncate text-[11px] text-[var(--app-ink-muted)]">
                          {item.locatorType} · {item.purpose}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[var(--app-ink-secondary)] whitespace-nowrap tabular-nums">
                        <div className="font-mono">{item.locatorDate}</div>
                        <div className="text-[11px] text-[var(--app-ink-muted)]">
                          {item.timeRange || 'Whole Day'}
                        </div>
                      </td>
                      <td className={`px-4 py-3 font-semibold whitespace-nowrap ${getStatusLabelClass(item.status)}`}>
                        <div>{item.status}</div>
                        {item.postedToDtr && (
                          <div className="text-[10px] font-normal text-[var(--app-ink-muted)]">
                            OB posted to DTR
                          </div>
                        )}
                        {item.status === 'Disapproved' && item.approverRemarks && (
                          <div className="max-w-[180px] truncate text-[10px] font-normal text-rose-700 dark:text-rose-300" title={item.approverRemarks}>
                            {item.approverRemarks}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {item.status === 'Pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setDecisionError(null);
                                  setDecisionRemarks('');
                                  setDecisionTarget({ item, action: 'Approved' });
                                }}
                                aria-label={`Approve ${item.controlNo}`}
                                className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                              >
                                <Check className="inline h-3 w-3" /> Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDecisionError(null);
                                  setDecisionRemarks('');
                                  setDecisionTarget({ item, action: 'Disapproved' });
                                }}
                                aria-label={`Disapprove ${item.controlNo}`}
                                className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-rose-700 hover:border-rose-400 dark:text-rose-300"
                              >
                                <XCircle className="inline h-3 w-3" />
                              </button>
                            </>
                          )}
                          {(item.status === 'Approved' || item.status === 'Completed') &&
                            !item.postedToDtr &&
                            employees.some((e) => e.id === item.employeeKey) && (
                              <button
                                type="button"
                                onClick={() => void onPostLocatorToDtr(item)}
                                className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                              >
                                <Send className="inline h-3 w-3" /> Post OB
                              </button>
                            )}
                          {item.status === 'Approved' && (
                            <button
                              type="button"
                              onClick={() => {
                                setDecisionError(null);
                                setDecisionRemarks('');
                                setDecisionTarget({ item, action: 'Completed' });
                              }}
                              className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-[var(--app-ink-secondary)] hover:border-teal-600/50"
                            >
                              Done
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setPrintTarget(item)}
                            title={formUnlocked ? 'Print Official Locator Slip' : 'Form locked until approved'}
                            aria-label={`Official Form ${item.controlNo}`}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-[var(--app-ink-secondary)] hover:border-teal-600/50"
                          >
                            {formUnlocked ? <Printer className="h-3 w-3" /> : <Lock className="h-3 w-3 text-amber-600" />}
                          </button>
                          {item.status === 'Pending' && (
                            <button
                              type="button"
                              onClick={() => void handleCancel(item)}
                              className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]"
                            >
                              Cancel
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDelete(item)}
                            aria-label={`Delete ${item.controlNo}`}
                            className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-rose-700 hover:border-rose-400 dark:text-rose-300"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* New Locator Slip Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-xl overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-[var(--app-ink)]">New Locator Slip</h3>
                <p className="text-xs text-[var(--app-ink-muted)]">DepEd Official Field Dispatch Request</p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[72vh] space-y-3.5 overflow-y-auto p-5">
              {formError && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {formError}
                </div>
              )}

              {staffOptions.length > 0 && (
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Employee *</span>
                  <select
                    value={form.employeeKey}
                    onChange={(e) => setForm({ ...form, employeeKey: e.target.value })}
                    className={inputCls}
                  >
                    {staffOptions.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.name} ({s.department}{s.positionTitle ? ` · ${s.positionTitle}` : ''})
                      </option>
                    ))}
                    <option value="__manual__">— Enter personnel name manually —</option>
                  </select>
                </label>
              )}

              {(staffOptions.length === 0 || form.employeeKey === '__manual__') && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Full Name *</span>
                    <input
                      required
                      value={form.manualName}
                      onChange={(e) => setForm({ ...form, manualName: e.target.value })}
                      className={inputCls}
                      placeholder="DELA CRUZ, JUAN A."
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Department</span>
                    <select
                      value={form.manualDept}
                      onChange={(e) => setForm({ ...form, manualDept: e.target.value })}
                      className={inputCls}
                    >
                      <option value="JHS">JHS</option>
                      <option value="SHS">SHS</option>
                      <option value="NTP">NTP</option>
                    </select>
                  </label>
                  <label className="block space-y-1 sm:col-span-3">
                    <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Position / Designation</span>
                    <input
                      value={form.manualPosition}
                      onChange={(e) => setForm({ ...form, manualPosition: e.target.value })}
                      className={inputCls}
                    />
                  </label>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Permanent Station</span>
                  <input
                    value={form.permanentStation}
                    onChange={(e) => setForm({ ...form, permanentStation: e.target.value })}
                    className={inputCls}
                    placeholder="School / Station Name"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Type *</span>
                  <select
                    value={form.locatorType}
                    onChange={(e) => setForm({ ...form, locatorType: e.target.value as HrLocatorType })}
                    className={inputCls}
                  >
                    {HR_LOCATOR_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Date *</span>
                  <input
                    type="date"
                    required
                    value={form.locatorDate}
                    onChange={(e) => setForm({ ...form, locatorDate: e.target.value })}
                    className={inputCls}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Time Window</span>
                  <input
                    value={form.timeRange}
                    onChange={(e) => setForm({ ...form, timeRange: e.target.value })}
                    className={inputCls}
                    placeholder="e.g., 8:00 AM - 5:00 PM or Whole Day"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Destination *</span>
                <input
                  required
                  value={form.destination}
                  onChange={(e) => setForm({ ...form, destination: e.target.value })}
                  className={inputCls}
                  placeholder="e.g., Division Office HR, Pili, Camarines Sur"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Purpose of Travel *</span>
                <textarea
                  required
                  rows={2}
                  value={form.purpose}
                  onChange={(e) => setForm({ ...form, purpose: e.target.value })}
                  className={inputCls}
                  placeholder="Submit and Retrieve Documents..."
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--app-ink-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
              >
                {submitting ? 'Submitting...' : 'Submit Locator Slip'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Decision Modal */}
      {decisionTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleConfirmDecision}
            className="w-full max-w-md rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold text-[var(--app-ink)]">
                Mark {decisionTarget.item.controlNo} as {decisionTarget.action}
              </h3>
              <button
                type="button"
                onClick={() => setDecisionTarget(null)}
                aria-label="Close modal"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              {decisionError && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {decisionError}
                </div>
              )}
              <p className="text-[var(--app-ink-secondary)]">
                Personnel: <strong className="text-[var(--app-ink)]">{decisionTarget.item.employeeName}</strong>
                <br />
                {decisionTarget.item.destination} · {decisionTarget.item.locatorDate}
              </p>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                  {decisionTarget.action === 'Disapproved'
                    ? 'Reason for Disapproval *'
                    : 'Approver Remarks (Optional)'}
                </span>
                <textarea
                  rows={2}
                  required={decisionTarget.action === 'Disapproved'}
                  value={decisionRemarks}
                  onChange={(e) => setDecisionRemarks(e.target.value)}
                  placeholder={
                    decisionTarget.action === 'Disapproved'
                      ? 'State the reason for disapproval...'
                      : 'Optional note...'
                  }
                  className={inputCls}
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setDecisionTarget(null)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--app-ink-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={decisionBusy}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60 ${
                  decisionTarget.action === 'Disapproved'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600'
                }`}
              >
                {decisionBusy ? 'Saving...' : `Confirm ${decisionTarget.action}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Supersede Conflict Confirmation Modal */}
      {conflictPrompt && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold text-[var(--app-ink)]">
                Conflicting Filing Detected
              </h3>
              <button
                type="button"
                onClick={() => setConflictPrompt(null)}
                aria-label="Close modal"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              <p className="text-[var(--app-ink-secondary)]">
                An existing active filing overlaps with this locator slip date. Submitting now will supersede the existing filing(s) below:
              </p>
              <div className="space-y-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 p-3">
                {conflictPrompt.conflicts.map((c) => (
                  <div key={`${c.kind}-${c.id}`} className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold text-[var(--app-ink)]">{c.controlNo}</span>
                      <span className="ml-2 text-[var(--app-ink-secondary)]">{c.label}</span>
                    </div>
                    <span className="font-mono text-[11px] text-[var(--app-ink-muted)] tabular-nums">
                      {formatShortDateRange(c.startDate, c.endDate)} · {c.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setConflictPrompt(null)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--app-ink-secondary)]"
              >
                Go Back
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitLocatorPayload(true)}
                className="rounded-lg bg-amber-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
              >
                {submitting ? 'Submitting...' : 'Supersede & Submit'}
              </button>
            </div>
          </div>
        </div>
      )}

      <OfficialHrFormsModal
        open={Boolean(printTarget)}
        record={printTarget ? { kind: 'locator', data: printTarget } : null}
        schoolHeader={schoolHeader}
        onClose={() => setPrintTarget(null)}
      />
    </div>
  );
}

const inputCls =
  'w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none';
