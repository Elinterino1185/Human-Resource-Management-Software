import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarPlus,
  Check,
  Printer,
  Search,
  Send,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { ComputedEmployeeSummary, SchoolEmployee, SchoolSettings } from '../../types/dtr';
import type { HrLeaveApplication, HrPersonnelRecord, HrRequestStatus } from '../../types/hr';
import {
  CSC_LEAVE_TYPES,
  getEligibleLeavesForEmployee,
} from '../../utils/cscLeaveRules';
import {
  calculateWorkingDaysInclusive,
  formatPeso,
  formatShortDateRange,
  getStatusLabelClass,
} from '../../utils/hrRules';
import {
  createHrLeaveApplication,
  deleteHrLeaveApplication,
  updateHrLeaveStatus,
} from '../../utils/hrClient';

interface HrLeaveApplicationsViewProps {
  employees: SchoolEmployee[];
  summaries: ComputedEmployeeSummary[];
  personnelRecords: HrPersonnelRecord[];
  settings: SchoolSettings;
  leaveApplications: HrLeaveApplication[];
  loading: boolean;
  onLeaveCreated: (item: HrLeaveApplication) => void;
  onLeaveUpdated: (item: HrLeaveApplication) => void;
  onLeaveDeleted: (id: number) => void;
  onPostLeaveToDtr: (leave: HrLeaveApplication) => Promise<void>;
  onToast: (message: string) => void;
}

const STATUS_TABS: ('All' | HrRequestStatus)[] = [
  'All',
  'Pending',
  'Approved',
  'Disapproved',
  'Cancelled',
];

export function HrLeaveApplicationsView({
  employees,
  summaries,
  personnelRecords,
  settings,
  leaveApplications,
  loading,
  onLeaveCreated,
  onLeaveUpdated,
  onLeaveDeleted,
  onPostLeaveToDtr,
  onToast,
}: HrLeaveApplicationsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'All' | HrRequestStatus>('All');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [printTarget, setPrintTarget] = useState<HrLeaveApplication | null>(null);
  const [decisionTarget, setDecisionTarget] = useState<{
    item: HrLeaveApplication;
    action: 'Approved' | 'Disapproved';
  } | null>(null);
  const [decisionRemarks, setDecisionRemarks] = useState('');

  const todayIso = new Date().toISOString().slice(0, 10);

  const staffOptions = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        name: string;
        empNo: string;
        department: 'JHS' | 'SHS' | 'NTP';
        positionTitle: string;
        salary: number;
        employee?: SchoolEmployee;
      }
    >();
    for (const e of employees) {
      map.set(e.id, {
        key: e.id,
        name: e.name,
        empNo: e.empNo || '',
        department: e.department,
        positionTitle: e.positionTitle || '',
        salary: e.basicMonthlySalary || 0,
        employee: e,
      });
    }
    for (const p of personnelRecords) {
      if (!map.has(p.employeeKey)) {
        map.set(p.employeeKey, {
          key: p.employeeKey,
          name: p.fullName,
          empNo: p.empNo || '',
          department: (['JHS', 'SHS', 'NTP'].includes(p.department)
            ? p.department
            : 'JHS') as 'JHS' | 'SHS' | 'NTP',
          positionTitle: p.positionTitle || '',
          salary: 0,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [employees, personnelRecords]);

  const holidayIsoSet = useMemo(() => {
    const set = new Set<string>();
    for (const [ym, list] of Object.entries(settings.holidaysByMonth || {})) {
      for (const h of list) {
        set.add(`${ym}-${String(h.day).padStart(2, '0')}`);
      }
    }
    return set;
  }, [settings.holidaysByMonth]);

  const [form, setForm] = useState({
    employeeKey: '',
    manualName: '',
    manualPosition: '',
    manualDept: 'JHS',
    leaveTypeId: 'sl_paid',
    startDate: todayIso,
    endDate: todayIso,
    commutation: 'Not Requested' as 'Not Requested' | 'Requested',
    locationDetail: 'Within the Philippines',
    reason: '',
  });

  const selectedStaff = useMemo(
    () => staffOptions.find((s) => s.key === form.employeeKey) || null,
    [staffOptions, form.employeeKey]
  );

  const eligibleLeaveDefs = useMemo(() => {
    if (selectedStaff?.employee) {
      return getEligibleLeavesForEmployee(selectedStaff.employee).map((r) => r.leave);
    }
    return CSC_LEAVE_TYPES;
  }, [selectedStaff]);

  const selectedLeaveDef = useMemo(
    () =>
      eligibleLeaveDefs.find((l) => l.id === form.leaveTypeId) ||
      CSC_LEAVE_TYPES.find((l) => l.id === form.leaveTypeId) ||
      eligibleLeaveDefs[0],
    [eligibleLeaveDefs, form.leaveTypeId]
  );

  const workingDays = useMemo(
    () => calculateWorkingDaysInclusive(form.startDate, form.endDate, holidayIsoSet),
    [form.startDate, form.endDate, holidayIsoSet]
  );

  const availableCredit = useMemo(() => {
    if (!selectedStaff || !selectedLeaveDef) return 0;
    const summary = summaries.find((s) => s.employee.id === selectedStaff.key);
    if (!summary) return 0;
    const c = summary.leaveCredits;
    if (selectedLeaveDef.id === 'sl_paid') {
      return (c.category === 'teaching' ? c.vsc.remaining : c.sl.remaining) ?? 0;
    }
    if (selectedLeaveDef.id === 'vl_paid' || selectedLeaveDef.id === 'fl') {
      return c.vl.remaining ?? 0;
    }
    if (selectedLeaveDef.id === 'wellness') return c.wellness.remaining ?? 0;
    if (selectedLeaveDef.id === 'spl') return c.spl.remaining ?? 0;
    if (selectedLeaveDef.id === 'solo_parent') return c.soloParent.remaining ?? 0;
    return 0;
  }, [selectedStaff, selectedLeaveDef, summaries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leaveApplications.filter((item) => {
      if (statusFilter !== 'All' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.controlNo.toLowerCase().includes(q) ||
        item.employeeName.toLowerCase().includes(q) ||
        item.leaveTypeLabel.toLowerCase().includes(q)
      );
    });
  }, [leaveApplications, statusFilter, search]);

  const openNewModal = () => {
    setFormError(null);
    setForm({
      employeeKey: staffOptions[0]?.key || '__manual__',
      manualName: '',
      manualPosition: '',
      manualDept: 'JHS',
      leaveTypeId: 'sl_paid',
      startDate: todayIso,
      endDate: todayIso,
      commutation: 'Not Requested',
      locationDetail: 'Within the Philippines',
      reason: '',
    });
    setModalOpen(true);
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const isManual = form.employeeKey === '__manual__' || staffOptions.length === 0;
    const employeeName = isManual ? form.manualName.trim() : selectedStaff?.name || '';
    const employeeKey = isManual
      ? `ext_${employeeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`
      : selectedStaff?.key || '';
    if (!employeeName) {
      setFormError('Select an employee or enter the applicant name.');
      return;
    }
    if (!selectedLeaveDef) {
      setFormError('Select a leave type.');
      return;
    }
    if (workingDays <= 0) {
      setFormError('Selected inclusive dates contain zero working weekdays.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createHrLeaveApplication({
        employeeKey,
        employeeName,
        empNo: isManual ? '' : selectedStaff?.empNo || '',
        department: isManual ? form.manualDept : selectedStaff?.department || 'JHS',
        positionTitle: isManual ? form.manualPosition.trim() : selectedStaff?.positionTitle || '',
        monthlySalary: isManual ? 0 : selectedStaff?.salary || 0,
        leaveTypeId: selectedLeaveDef.id,
        leaveTypeLabel: selectedLeaveDef.label,
        withPay: selectedLeaveDef.withPay,
        dateFiled: todayIso,
        startDate: form.startDate,
        endDate: form.endDate,
        workingDays,
        commutation: form.commutation,
        locationDetail: form.locationDetail.trim(),
        reason: form.reason.trim(),
        creditBalanceAtFiling: availableCredit,
      });
      onLeaveCreated(created);
      setModalOpen(false);
      onToast(`Filed leave application ${created.controlNo}`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to file leave application.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionTarget) return;
    try {
      const updated = await updateHrLeaveStatus(decisionTarget.item.id, {
        status: decisionTarget.action,
        approverName: settings.approvedByName || settings.certifiedByName || 'School Head',
        approverRemarks: decisionRemarks.trim(),
      });
      onLeaveUpdated(updated);
      setDecisionTarget(null);
      setDecisionRemarks('');
      onToast(`${updated.controlNo} marked ${updated.status}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update leave status.');
    }
  };

  const handleCancel = async (item: HrLeaveApplication) => {
    try {
      const updated = await updateHrLeaveStatus(item.id, { status: 'Cancelled' });
      onLeaveUpdated(updated);
      onToast(`Cancelled ${updated.controlNo}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to cancel leave.');
    }
  };

  const handleDelete = async (item: HrLeaveApplication) => {
    try {
      await deleteHrLeaveApplication(item.id);
      onLeaveDeleted(item.id);
      onToast(`Deleted ${item.controlNo}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete leave.');
    }
  };

  return (
    <div className="space-y-6">
      <div className={printTarget ? 'space-y-6 print:hidden' : 'space-y-6'}>
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--app-border)] pb-5 sm:flex-row sm:items-end">
        <div>
          <div className="text-xs font-medium text-[var(--app-ink-muted)]">
            Human Resources · Civil Service Form No. 6
          </div>
          <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--app-ink)]">
            Leave Applications
          </h2>
          <p className="mt-1 text-sm text-[var(--app-ink-secondary)]">
            File, evaluate, print, and post approved CSC leaves directly into employee DTR worksheets.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewModal}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-[#f3faf7] transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap"
        >
          <CalendarPlus className="h-3.5 w-3.5" />
          File Leave Application
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--app-surface-muted)] p-1">
          {STATUS_TABS.map((tab) => {
            const count =
              tab === 'All'
                ? leaveApplications.length
                : leaveApplications.filter((l) => l.status === tab).length;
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
            placeholder="Search control no., name, leave..."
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
              No leave applications found
            </p>
            <p className="mt-1 text-xs text-[var(--app-ink-muted)]">
              {leaveApplications.length === 0
                ? 'Submit your first CS Form No. 6 leave application to start tracking approvals.'
                : 'Try adjusting your status filter or search query.'}
            </p>
            <button
              type="button"
              onClick={openNewModal}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              File Leave Application
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Control No.</th>
                  <th className="px-4 py-2.5 font-medium">Employee</th>
                  <th className="px-4 py-2.5 font-medium">Leave Type</th>
                  <th className="px-4 py-2.5 font-medium">Inclusive Dates</th>
                  <th className="px-4 py-2.5 text-right font-medium">Days</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border)]">
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    className="transition-colors hover:bg-[var(--app-surface-muted)]/40"
                  >
                    <td className="px-4 py-3 font-mono font-medium text-[var(--app-ink)] whitespace-nowrap tabular-nums">
                      {item.controlNo}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[var(--app-ink)]">{item.employeeName}</div>
                      <div className="text-[11px] text-[var(--app-ink-muted)]">
                        {item.department}
                        {item.positionTitle ? ` · ${item.positionTitle}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-[var(--app-ink)]">{item.leaveTypeLabel}</div>
                      <div className="text-[11px] text-[var(--app-ink-muted)]">
                        {item.withPay ? 'With pay' : 'Without pay'}
                        {item.postedToDtr ? ' · Posted to DTR' : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[var(--app-ink-secondary)] whitespace-nowrap tabular-nums">
                      {formatShortDateRange(item.startDate, item.endDate)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-[var(--app-ink)] tabular-nums">
                      {item.workingDays}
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
                                setDecisionRemarks('');
                                setDecisionTarget({ item, action: 'Approved' });
                              }}
                              title="Approve leave"
                              aria-label={`Approve ${item.controlNo}`}
                              className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                            >
                              <Check className="inline h-3 w-3" /> Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDecisionRemarks('');
                                setDecisionTarget({ item, action: 'Disapproved' });
                              }}
                              title="Disapprove leave"
                              aria-label={`Disapprove ${item.controlNo}`}
                              className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-rose-700 hover:border-rose-400 dark:text-rose-300"
                            >
                              <XCircle className="inline h-3 w-3" />
                            </button>
                          </>
                        )}
                        {item.status === 'Approved' && !item.postedToDtr && employees.some((e) => e.id === item.employeeKey) && (
                          <button
                            type="button"
                            onClick={() => void onPostLeaveToDtr(item)}
                            title="Apply leave remark to employee DTR worksheet"
                            className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                          >
                            <Send className="inline h-3 w-3" /> Post DTR
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPrintTarget(item)}
                          title="Print CS Form No. 6"
                          aria-label={`Print ${item.controlNo}`}
                          className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-[var(--app-ink-secondary)] hover:border-teal-600/50"
                        >
                          <Printer className="h-3 w-3" />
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
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* File Leave Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSubmitLeave}
            className="w-full max-w-xl overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-[var(--app-ink)]">File Leave Application</h3>
                <p className="text-xs text-[var(--app-ink-muted)]">Civil Service Form No. 6 (Revised 2020)</p>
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
                      placeholder="DELA CRUZ, MARIA S."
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
                    <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Position Title</span>
                    <input
                      value={form.manualPosition}
                      onChange={(e) => setForm({ ...form, manualPosition: e.target.value })}
                      className={inputCls}
                    />
                  </label>
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Type of Leave *</span>
                <select
                  value={form.leaveTypeId}
                  onChange={(e) => setForm({ ...form, leaveTypeId: e.target.value })}
                  className={inputCls}
                >
                  {eligibleLeaveDefs.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label} ({l.shortCode})
                    </option>
                  ))}
                </select>
                {selectedLeaveDef && (
                  <p className="text-[11px] text-[var(--app-ink-muted)]">
                    {selectedLeaveDef.ruleHint}
                    {availableCredit > 0 ? ` · Available balance: ${availableCredit} day(s)` : ''}
                  </p>
                )}
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Start Date *</span>
                  <input
                    type="date"
                    required
                    value={form.startDate}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setForm({
                        ...form,
                        startDate: nextStart,
                        endDate: form.endDate < nextStart ? nextStart : form.endDate,
                      });
                    }}
                    className={inputCls}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">End Date *</span>
                  <input
                    type="date"
                    required
                    min={form.startDate}
                    value={form.endDate}
                    onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                    className={inputCls}
                  />
                </label>
                <div className="space-y-1">
                  <span className="block text-[11px] font-medium text-[var(--app-ink-secondary)]">Working Days</span>
                  <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 px-3 py-1.5 font-mono text-xs font-bold text-[var(--app-ink)] tabular-nums">
                    {workingDays} day{workingDays === 1 ? '' : 's'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Details of Leave (Location / Illness)</span>
                  <input
                    value={form.locationDetail}
                    onChange={(e) => setForm({ ...form, locationDetail: e.target.value })}
                    className={inputCls}
                    placeholder="Within the Philippines / Outpatient"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Commutation</span>
                  <select
                    value={form.commutation}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        commutation: e.target.value as 'Not Requested' | 'Requested',
                      })
                    }
                    className={inputCls}
                  >
                    <option value="Not Requested">Not Requested</option>
                    <option value="Requested">Requested</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Reason / Supporting Details</span>
                <textarea
                  rows={2}
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  className={inputCls}
                  placeholder="Optional details or reference to medical certificate..."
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
                {submitting ? 'Filing...' : 'Submit Application'}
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
                {decisionTarget.action === 'Approved' ? 'Approve' : 'Disapprove'} {decisionTarget.item.controlNo}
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
              <p className="text-[var(--app-ink-secondary)]">
                Applicant: <strong className="text-[var(--app-ink)]">{decisionTarget.item.employeeName}</strong>
                <br />
                {decisionTarget.item.leaveTypeLabel} · {formatShortDateRange(decisionTarget.item.startDate, decisionTarget.item.endDate)} ({decisionTarget.item.workingDays} day(s))
              </p>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                  Approver Remarks {decisionTarget.action === 'Disapproved' ? '(Recommended)' : '(Optional)'}
                </span>
                <textarea
                  rows={2}
                  value={decisionRemarks}
                  onChange={(e) => setDecisionRemarks(e.target.value)}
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
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white ${
                  decisionTarget.action === 'Approved'
                    ? 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600'
                    : 'bg-rose-700 hover:bg-rose-800'
                }`}
              >
                Confirm {decisionTarget.action}
              </button>
            </div>
          </form>
        </div>
      )}

      </div>

      {/* Printable CS Form No. 6 Preview */}
      {printTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-[2px] print:static print:inset-auto print:block print:overflow-visible print:bg-white print:p-0 print:backdrop-blur-none">
          <div className="hr-print-sheet w-full max-w-2xl rounded-xl border border-[var(--app-border)] bg-white text-slate-900 shadow-2xl">
            <div className="no-print flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <span className="text-xs font-semibold text-slate-700">
                Print Preview — CS Form No. 6 ({printTarget.controlNo})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => setPrintTarget(null)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="space-y-4 p-8 text-xs">
              <div className="text-center">
                <div className="text-[11px] font-medium">Republic of the Philippines · Department of Education</div>
                <div className="text-xs font-semibold">{settings.regionDivision || 'Schools Division Office'}</div>
                <div className="text-sm font-bold">{settings.schoolName || 'School Name'}</div>
                <h4 className="mt-3 text-base font-bold tracking-wide uppercase">
                  Application for Leave
                </h4>
                <div className="font-mono text-[11px] text-slate-600">
                  Control No. {printTarget.controlNo} · Civil Service Form No. 6
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 border-y border-slate-300 py-3">
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Office / Department</span>
                  <div className="font-semibold">{printTarget.department}</div>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Date of Filing</span>
                  <div className="font-mono font-semibold">{printTarget.dateFiled}</div>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Name</span>
                  <div className="font-semibold">{printTarget.employeeName}</div>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Position</span>
                  <div className="font-semibold">{printTarget.positionTitle || '—'}</div>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Monthly Salary</span>
                  <div className="font-mono font-semibold">
                    {printTarget.monthlySalary > 0 ? formatPeso(printTarget.monthlySalary) : '—'}
                  </div>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Employee No.</span>
                  <div className="font-mono font-semibold">{printTarget.empNo || '—'}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 border-b border-slate-300 pb-3">
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Type of Leave Availed Of</span>
                  <div className="font-semibold">
                    {printTarget.leaveTypeLabel} ({printTarget.withPay ? 'With Pay' : 'Without Pay'})
                  </div>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Details / Location</span>
                  <div>{printTarget.locationDetail || '—'}</div>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Inclusive Dates</span>
                  <div className="font-semibold">
                    {formatShortDateRange(printTarget.startDate, printTarget.endDate)}
                  </div>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Number of Working Days</span>
                  <div className="font-mono font-semibold">{printTarget.workingDays} day(s)</div>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Commutation</span>
                  <div>{printTarget.commutation}</div>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Status</span>
                  <div className="font-semibold">{printTarget.status}</div>
                </div>
                {printTarget.reason && (
                  <div className="col-span-2">
                    <span className="text-[10px] uppercase text-slate-500">Reason / Remarks</span>
                    <div>{printTarget.reason}</div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-8 pt-6 text-center">
                <div>
                  <div className="border-b border-slate-700 pb-1 font-semibold">
                    {settings.hrmoName || settings.certifiedByName || '_______________________'}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-600">
                    {settings.hrmoTitle || 'Administrative Officer / HRMO'}
                  </div>
                </div>
                <div>
                  <div className="border-b border-slate-700 pb-1 font-semibold">
                    {printTarget.approverName || settings.approvedByName || '_______________________'}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-600">
                    {settings.approvedByTitle || 'School Principal / Authorized Official'}
                  </div>
                </div>
              </div>
              {printTarget.approverRemarks && (
                <div className="rounded border border-slate-200 bg-slate-50 p-2.5 text-[11px]">
                  <strong>Approver Remarks:</strong> {printTarget.approverRemarks}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const inputCls =
  'w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none';
