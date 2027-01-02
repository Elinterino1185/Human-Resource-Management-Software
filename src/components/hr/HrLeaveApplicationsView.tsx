import { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarPlus,
  Check,
  Download,
  Printer,
  Search,
  Send,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { ComputedEmployeeSummary, SchoolEmployee, SchoolSettings } from '../../types/dtr';
import type {
  FilingConflictItem,
  HrLeaveApplication,
  HrPersonnelRecord,
  HrRequestStatus,
} from '../../types/hr';
import {
  CSC_LEAVE_TYPES,
  getEligibleLeavesForEmployee,
  getLeaveRuleGuide,
  validateLeaveFilingRules,
} from '../../utils/cscLeaveRules';
import {
  buildSchoolHeaderFromSettings,
  calculateWorkingDaysInclusive,
  formatShortDateRange,
  getStatusLabelClass,
} from '../../utils/hrRules';
import { downloadCsvFile, formatIsoTodayLocal } from '../../utils/csvExport';
import {
  checkHrFilingOverlap,
  createHrLeaveApplication,
  deleteHrLeaveApplication,
  HrSupersedeConflictError,
  updateHrLeaveStatus,
} from '../../utils/hrClient';
import { OfficialHrFormsModal } from './OfficialHrFormsModal';
import { LeaveCreditLedgerModal } from './LeaveCreditLedgerModal';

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
  const [ledgerOpen, setLedgerOpen] = useState(false);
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
  const [conflictPrompt, setConflictPrompt] = useState<{
    conflicts: FilingConflictItem[];
  } | null>(null);
  const schoolHeader = useMemo(() => buildSchoolHeaderFromSettings(settings), [settings]);

  const todayIso = new Date().toISOString().slice(0, 10);

  const staffOptions = useMemo(() => {
    const hrMap = new Map<string, HrPersonnelRecord>();
    for (const p of personnelRecords) {
      hrMap.set(p.employeeKey, p);
    }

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
      const hr = hrMap.get(e.id);
      const mergedGender =
        hr?.gender && hr.gender !== 'unspecified'
          ? hr.gender
          : e.gender || 'unspecified';
      const mergedCivilStatus =
        hr?.civilStatus && hr.civilStatus !== 'unspecified'
          ? hr.civilStatus
          : e.civilStatus || 'unspecified';
      const mergedSoloParent = Boolean(hr?.isSoloParent || e.isSoloParent);
      map.set(e.id, {
        key: e.id,
        name: hr?.fullName || e.name,
        empNo: hr?.empNo || e.empNo || '',
        department: (['JHS', 'SHS', 'NTP'].includes(hr?.department || '')
          ? hr!.department
          : e.department) as 'JHS' | 'SHS' | 'NTP',
        positionTitle: hr?.positionTitle || e.positionTitle || '',
        salary: e.basicMonthlySalary || 0,
        employee: {
          ...e,
          department: (['JHS', 'SHS', 'NTP'].includes(hr?.department || '')
            ? hr!.department
            : e.department) as 'JHS' | 'SHS' | 'NTP',
          positionTitle: hr?.positionTitle || e.positionTitle || '',
          gender: mergedGender,
          civilStatus: mergedCivilStatus,
          isSoloParent: mergedSoloParent,
        },
      });
    }
    for (const p of personnelRecords) {
      if (!map.has(p.employeeKey)) {
        const dept = (['JHS', 'SHS', 'NTP'].includes(p.department)
          ? p.department
          : 'JHS') as 'JHS' | 'SHS' | 'NTP';
        map.set(p.employeeKey, {
          key: p.employeeKey,
          name: p.fullName,
          empNo: p.empNo || '',
          department: dept,
          positionTitle: p.positionTitle || '',
          salary: 0,
          employee: {
            id: p.employeeKey,
            sheetTabName: p.fullName.split(',')[0]?.trim() || p.fullName,
            name: p.fullName,
            empNo: p.empNo || '',
            positionTitle: p.positionTitle || '',
            department: dept,
            gender: p.gender || 'unspecified',
            civilStatus: p.civilStatus || 'unspecified',
            isSoloParent: Boolean(p.isSoloParent),
            status: p.employmentStatus || 'Permanent',
            basicMonthlySalary: 0,
            peraAca: 0,
            dob: '',
            email: p.email || '',
            schedule: {
              mon: { amIn: '08:00', amOut: '12:00', pmIn: '13:00', pmOut: '17:00' },
              tue: { amIn: '08:00', amOut: '12:00', pmIn: '13:00', pmOut: '17:00' },
              wed: { amIn: '08:00', amOut: '12:00', pmIn: '13:00', pmOut: '17:00' },
              thu: { amIn: '08:00', amOut: '12:00', pmIn: '13:00', pmOut: '17:00' },
              fri: { amIn: '08:00', amOut: '12:00', pmIn: '13:00', pmOut: '17:00' },
            },
          },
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
    leaveDetailOption: '',
    locationDetail: '',
    sickIllness: '',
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

  const selectedSummary = useMemo(
    () => (selectedStaff ? summaries.find((s) => s.employee.id === selectedStaff.key) || null : null),
    [selectedStaff, summaries]
  );

  const availableCredit = useMemo(() => {
    if (!selectedSummary || !selectedLeaveDef) return 0;
    const c = selectedSummary.leaveCredits;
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
  }, [selectedSummary, selectedLeaveDef]);

  const ruleGuide = useMemo(
    () => (selectedLeaveDef ? getLeaveRuleGuide(selectedLeaveDef.id) : null),
    [selectedLeaveDef]
  );

  const liveValidation = useMemo(() => {
    if (!selectedLeaveDef) return null;
    const c = selectedSummary?.leaveCredits;
    const staffKey = selectedStaff?.key;
    return validateLeaveFilingRules({
      leaveTypeId: selectedLeaveDef.id,
      startDate: form.startDate,
      endDate: form.endDate,
      workingDays,
      todayIso,
      allowBackdated: true,
      employee: selectedStaff?.employee,
      existingLeaves: staffKey
        ? leaveApplications.filter((l) => l.employeeKey === staffKey)
        : [],
      availableCredits: c
        ? {
            vlRemaining: c.vl.remaining ?? undefined,
            wellnessRemaining: c.wellness.remaining ?? undefined,
            splRemaining: c.spl.remaining ?? undefined,
          }
        : undefined,
    });
  }, [selectedLeaveDef, selectedSummary, selectedStaff, form.startDate, form.endDate, workingDays, todayIso, leaveApplications]);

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
    setConflictPrompt(null);
    const firstStaff = staffOptions[0];
    const firstEligible = firstStaff?.employee
      ? getEligibleLeavesForEmployee(firstStaff.employee).map((r) => r.leave)
      : CSC_LEAVE_TYPES;
    setForm({
      employeeKey: firstStaff?.key || '__manual__',
      manualName: '',
      manualPosition: '',
      manualDept: 'JHS',
      leaveTypeId: firstEligible[0]?.id || 'sl_paid',
      startDate: todayIso,
      endDate: todayIso,
      commutation: 'Not Requested',
      leaveDetailOption: '',
      locationDetail: '',
      sickIllness: '',
      reason: '',
    });
    setModalOpen(true);
  };

  const submitLeavePayload = async (confirmSupersede: boolean) => {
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
    if (liveValidation && !liveValidation.ok && liveValidation.error) {
      setFormError(liveValidation.error);
      return;
    }

    setSubmitting(true);
    try {
      if (!confirmSupersede) {
        const conflicts = await checkHrFilingOverlap({
          employeeKey,
          startDate: form.startDate,
          endDate: form.endDate,
        }).catch(() => [] as FilingConflictItem[]);
        if (conflicts.length > 0) {
          setConflictPrompt({ conflicts });
          return;
        }
      }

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
        leaveDetailOption: form.leaveDetailOption.trim(),
        sickIllness: form.sickIllness.trim(),
        reason: form.reason.trim(),
        creditBalanceAtFiling: availableCredit,
        confirmSupersede,
      });
      onLeaveCreated(created);
      setConflictPrompt(null);
      setModalOpen(false);
      onToast(`Filed leave application ${created.controlNo}`);
    } catch (err) {
      if (err instanceof HrSupersedeConflictError) {
        setConflictPrompt({ conflicts: err.conflicts });
        return;
      }
      setFormError(err instanceof Error ? err.message : 'Unable to file leave application.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitLeavePayload(false);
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
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              downloadCsvFile(
                `Leave_Register_${formatIsoTodayLocal()}.csv`,
                [
                  'Tracking No.',
                  'Employee Name',
                  'Emp No.',
                  'Department',
                  'Position',
                  'Leave Type',
                  'Start Date',
                  'End Date',
                  'Working Days',
                  'With Pay',
                  'Location Detail',
                  'Status',
                  'Approver',
                  'Remarks',
                ],
                filtered.map((l) => [
                  l.controlNo,
                  l.employeeName,
                  l.empNo,
                  l.department,
                  l.positionTitle,
                  l.leaveTypeLabel,
                  l.startDate,
                  l.endDate,
                  l.workingDays,
                  l.withPay ? 'Yes' : 'No',
                  l.locationDetail || '',
                  l.status,
                  l.approverName,
                  l.approverRemarks,
                ])
              );
              onToast(`Exported ${filtered.length} leave record(s) to CSV.`);
            }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-ink)] transition-colors hover:border-teal-600/60 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setLedgerOpen(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-ink)] transition-colors hover:border-teal-600/60 whitespace-nowrap"
          >
            <BookOpen className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
            Leave Credit Card
          </button>
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-[#f3faf7] transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap"
          >
            <CalendarPlus className="h-3.5 w-3.5" />
            File Leave Application
          </button>
        </div>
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
                    onChange={(e) => {
                      const nextKey = e.target.value;
                      const nextStaff = staffOptions.find((s) => s.key === nextKey);
                      const nextEligible = nextStaff?.employee
                        ? getEligibleLeavesForEmployee(nextStaff.employee).map((r) => r.leave)
                        : CSC_LEAVE_TYPES;
                      const keepType = nextEligible.some((l) => l.id === form.leaveTypeId);
                      setForm({
                        ...form,
                        employeeKey: nextKey,
                        leaveTypeId: keepType ? form.leaveTypeId : nextEligible[0]?.id || 'sl_paid',
                      });
                    }}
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
                  value={selectedLeaveDef?.id || form.leaveTypeId}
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

              {ruleGuide && (
                <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 p-3 text-[11px]">
                  <div className="font-semibold text-[var(--app-ink)]">
                    {ruleGuide.title} · <span className="font-normal text-[var(--app-ink-muted)]">{ruleGuide.legalBasis}</span>
                  </div>
                  <div className="mt-1 text-[var(--app-ink-secondary)]">{ruleGuide.notes}</div>
                  {ruleGuide.requirements.length > 0 && (
                    <div className="mt-1 text-[var(--app-ink-muted)]">
                      Required: {ruleGuide.requirements.join('; ')}
                    </div>
                  )}
                </div>
              )}

              {liveValidation && !liveValidation.ok && liveValidation.error && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{liveValidation.error}</span>
                </div>
              )}

              {liveValidation?.ok && liveValidation.warning && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{liveValidation.warning}</span>
                </div>
              )}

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
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">CS Form 6 Option (6.B)</span>
                  <select
                    value={form.leaveDetailOption}
                    onChange={(e) => setForm({ ...form, leaveDetailOption: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">Auto-detect from Leave Type</option>
                    <option value="within_ph">Within the Philippines</option>
                    <option value="abroad">Abroad (Specify)</option>
                    <option value="in_hospital">Sick: In Hospital</option>
                    <option value="out_patient">Sick: Out Patient</option>
                    <option value="women_special">Special Leave Benefits for Women</option>
                    <option value="masters">Study: Completion of Master&apos;s Degree</option>
                    <option value="bar_board">Study: BAR/Board Examination Review</option>
                    <option value="monetization">Monetization of Leave Credits</option>
                    <option value="terminal">Terminal Leave</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Specify Location (6.B)</span>
                  <input
                    value={form.locationDetail}
                    onChange={(e) => setForm({ ...form, locationDetail: e.target.value })}
                    className={inputCls}
                    placeholder="Optional: e.g. Manila, Philippines or Abroad"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Illness (if Sick / Women&apos;s Leave)</span>
                  <input
                    value={form.sickIllness}
                    onChange={(e) => setForm({ ...form, sickIllness: e.target.value })}
                    className={inputCls}
                    placeholder="Specify illness if applicable"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Commutation (6.D)</span>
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
                disabled={submitting || Boolean(liveValidation && !liveValidation.ok)}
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
                An existing active filing overlaps with these dates. Submitting now will supersede the existing filing(s) below:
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
                onClick={() => void submitLeavePayload(true)}
                className="rounded-lg bg-amber-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
              >
                {submitting ? 'Submitting...' : 'Supersede & Submit'}
              </button>
            </div>
          </div>
        </div>
      )}

      </div>

      <OfficialHrFormsModal
        open={Boolean(printTarget)}
        record={printTarget ? { kind: 'leave', data: printTarget } : null}
        schoolHeader={schoolHeader}
        onClose={() => setPrintTarget(null)}
      />

      <LeaveCreditLedgerModal
        open={ledgerOpen}
        onClose={() => setLedgerOpen(false)}
        employees={employees}
        summariesByEmpId={Object.fromEntries(summaries.map((s) => [s.employee.id, s]))}
        leaveApplications={leaveApplications}
        settings={settings}
      />
    </div>
  );
}

const inputCls =
  'w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none';
