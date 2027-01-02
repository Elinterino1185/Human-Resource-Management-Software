import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Plane,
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
  HrPersonnelRecord,
  HrRequestStatus,
  HrTravelAccompanyingPerson,
  HrTravelAuthority,
  HrTravelFundSource,
  HrTravelScope,
  HrTravelType,
} from '../../types/hr';
import {
  buildSchoolHeaderFromSettings,
  calculateCalendarDaysInclusive,
  formatShortDateRange,
  getStatusLabelClass,
  HR_TRAVEL_FUND_SOURCES,
  HR_TRAVEL_SCOPES,
  HR_TRAVEL_TYPES,
  resolveOfficialSchoolName,
} from '../../utils/hrRules';
import { downloadCsvFile, formatIsoTodayLocal } from '../../utils/csvExport';
import {
  checkHrFilingOverlap,
  createHrTravelAuthority,
  deleteHrTravelAuthority,
  HrSupersedeConflictError,
  updateHrTravelStatus,
} from '../../utils/hrClient';
import { OfficialHrFormsModal } from './OfficialHrFormsModal';

interface HrTravelAuthorityViewProps {
  employees: SchoolEmployee[];
  personnelRecords: HrPersonnelRecord[];
  settings: SchoolSettings;
  travelAuthorities: HrTravelAuthority[];
  loading: boolean;
  onTravelCreated: (item: HrTravelAuthority) => void;
  onTravelUpdated: (item: HrTravelAuthority) => void;
  onTravelDeleted: (id: number) => void;
  onPostTravelToDtr: (travel: HrTravelAuthority) => Promise<void>;
  onToast: (message: string) => void;
}

const STATUS_TABS: ('All' | HrRequestStatus)[] = [
  'All',
  'Pending',
  'Endorsed',
  'Approved',
  'Completed',
  'Disapproved',
];

export function HrTravelAuthorityView({
  employees,
  personnelRecords,
  settings,
  travelAuthorities,
  loading,
  onTravelCreated,
  onTravelUpdated,
  onTravelDeleted,
  onPostTravelToDtr,
  onToast,
}: HrTravelAuthorityViewProps) {
  const [statusFilter, setStatusFilter] = useState<'All' | HrRequestStatus>('All');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [printTarget, setPrintTarget] = useState<HrTravelAuthority | null>(null);
  const [decisionTarget, setDecisionTarget] = useState<{
    item: HrTravelAuthority;
    action: 'Endorsed' | 'Approved' | 'Disapproved' | 'Completed';
  } | null>(null);
  const [decisionRemarks, setDecisionRemarks] = useState('');
  const [conflictPrompt, setConflictPrompt] = useState<{
    conflicts: FilingConflictItem[];
  } | null>(null);
  const schoolHeader = useMemo(() => buildSchoolHeaderFromSettings(settings), [settings]);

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
    accompanyingKeys: [] as string[],
    travelScope: 'Within Division' as HrTravelScope,
    travelType: 'Official Business' as HrTravelType,
    permanentStation: resolveOfficialSchoolName(settings.schoolName),
    destination: '',
    venue: '',
    hostOfActivity: '',
    purpose: '',
    memoReference: '',
    startDate: todayIso,
    endDate: todayIso,
    fundSource: 'School MOOE' as HrTravelFundSource,
    estimatedExpense: '0',
    itineraryNotes: '',
  });

  const selectedStaff = useMemo(
    () => staffOptions.find((s) => s.key === form.employeeKey) || null,
    [staffOptions, form.employeeKey]
  );

  const estimatedDays = useMemo(
    () => calculateCalendarDaysInclusive(form.startDate, form.endDate),
    [form.startDate, form.endDate]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return travelAuthorities.filter((item) => {
      if (statusFilter !== 'All' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.controlNo.toLowerCase().includes(q) ||
        item.employeeName.toLowerCase().includes(q) ||
        item.destination.toLowerCase().includes(q) ||
        item.purpose.toLowerCase().includes(q)
      );
    });
  }, [travelAuthorities, statusFilter, search]);

  const openNewModal = () => {
    setFormError(null);
    setConflictPrompt(null);
    setForm({
      employeeKey: staffOptions[0]?.key || '__manual__',
      manualName: '',
      manualPosition: '',
      manualDept: 'JHS',
      accompanyingKeys: [],
      travelScope: 'Within Division',
      travelType: 'Official Business',
      permanentStation: resolveOfficialSchoolName(settings.schoolName),
      destination: '',
      venue: '',
      hostOfActivity: '',
      purpose: '',
      memoReference: '',
      startDate: todayIso,
      endDate: todayIso,
      fundSource: 'School MOOE',
      estimatedExpense: '0',
      itineraryNotes: '',
    });
    setModalOpen(true);
  };

  const toggleAccompanying = (key: string) => {
    setForm((prev) => ({
      ...prev,
      accompanyingKeys: prev.accompanyingKeys.includes(key)
        ? prev.accompanyingKeys.filter((k) => k !== key)
        : [...prev.accompanyingKeys, key],
    }));
  };

  const submitTravelPayload = async (confirmSupersede: boolean) => {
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
    if (!form.destination.trim() || !form.purpose.trim()) {
      setFormError('Destination and purpose of travel are required.');
      return;
    }
    if (estimatedDays <= 0) {
      setFormError('Return date must be on or after the departure date.');
      return;
    }

    const accompanyingPersonnel: HrTravelAccompanyingPerson[] = form.accompanyingKeys
      .filter((k) => k !== employeeKey)
      .map((k) => {
        const match = staffOptions.find((s) => s.key === k);
        return match
          ? {
              employeeKey: match.key,
              name: match.name,
              positionTitle: match.positionTitle,
            }
          : null;
      })
      .filter((x): x is HrTravelAccompanyingPerson => Boolean(x));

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

      const created = await createHrTravelAuthority({
        employeeKey,
        employeeName,
        empNo: isManual ? '' : selectedStaff?.empNo || '',
        department: isManual ? form.manualDept : selectedStaff?.department || 'JHS',
        positionTitle: isManual ? form.manualPosition.trim() : selectedStaff?.positionTitle || '',
        permanentStation:
          form.permanentStation.trim() || resolveOfficialSchoolName(settings.schoolName),
        accompanyingPersonnel,
        dateFiled: todayIso,
        travelScope: form.travelScope,
        travelType: form.travelType,
        destination: form.destination.trim(),
        venue: form.venue.trim(),
        hostOfActivity: form.hostOfActivity.trim(),
        purpose: form.purpose.trim(),
        memoReference: form.memoReference.trim(),
        startDate: form.startDate,
        endDate: form.endDate,
        estimatedDays,
        fundSource: form.fundSource,
        estimatedExpense: Math.max(0, Number(form.estimatedExpense) || 0),
        itineraryNotes: form.itineraryNotes.trim(),
        confirmSupersede,
      });
      onTravelCreated(created);
      setConflictPrompt(null);
      setModalOpen(false);
      onToast(`Created Authority to Travel ${created.controlNo}`);
    } catch (err) {
      if (err instanceof HrSupersedeConflictError) {
        setConflictPrompt({ conflicts: err.conflicts });
        return;
      }
      setFormError(err instanceof Error ? err.message : 'Unable to save travel request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitTravelPayload(false);
  };

  const handleConfirmDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionTarget) return;
    try {
      const updated = await updateHrTravelStatus(decisionTarget.item.id, {
        status: decisionTarget.action,
        approverName: settings.approvedByName || settings.certifiedByName || 'School Head',
        approverRemarks: decisionRemarks.trim(),
      });
      onTravelUpdated(updated);
      setDecisionTarget(null);
      setDecisionRemarks('');
      onToast(`${updated.controlNo} marked ${updated.status}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update travel status.');
    }
  };

  const handleDelete = async (item: HrTravelAuthority) => {
    try {
      await deleteHrTravelAuthority(item.id);
      onTravelDeleted(item.id);
      onToast(`Deleted ${item.controlNo}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete travel authority.');
    }
  };

  return (
    <div className="space-y-6">
      <div className={printTarget ? 'space-y-6 print:hidden' : 'space-y-6'}>
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--app-border)] pb-5 sm:flex-row sm:items-end">
        <div>
          <div className="text-xs font-medium text-[var(--app-ink-muted)]">
            Human Resources · DepEd Official Business &amp; Travel Registry
          </div>
          <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--app-ink)]">
            Authority to Travel
          </h2>
          <p className="mt-1 text-sm text-[var(--app-ink-secondary)]">
            Prepare, endorse, approve, print, and post Official Business travel dates to employee DTR worksheets.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              downloadCsvFile(
                `Travel_Authority_Register_${formatIsoTodayLocal()}.csv`,
                [
                  'Tracking No.',
                  'Employee Name',
                  'Department',
                  'Position',
                  'Scope',
                  'Type',
                  'Destination',
                  'Purpose',
                  'Start Date',
                  'End Date',
                  'Fund Source',
                  'Est. Expense',
                  'Status',
                  'Approver',
                ],
                filtered.map((t) => [
                  t.controlNo,
                  t.employeeName,
                  t.department,
                  t.positionTitle,
                  t.travelScope,
                  t.travelType,
                  t.destination,
                  t.purpose,
                  t.startDate,
                  t.endDate,
                  t.fundSource,
                  t.estimatedExpense,
                  t.status,
                  t.approverName,
                ])
              );
              onToast(`Exported ${filtered.length} travel record(s) to CSV.`);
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
            <Plane className="h-3.5 w-3.5" />
            New Travel Request
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--app-surface-muted)] p-1">
          {STATUS_TABS.map((tab) => {
            const count =
              tab === 'All'
                ? travelAuthorities.length
                : travelAuthorities.filter((t) => t.status === tab).length;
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
            placeholder="Search control no., destination..."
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
              No travel authority requests found
            </p>
            <p className="mt-1 text-xs text-[var(--app-ink-muted)]">
              {travelAuthorities.length === 0
                ? 'Issue your first Authority to Travel to track seminars, conferences, and official business.'
                : 'Try adjusting your status filter or search query.'}
            </p>
            <button
              type="button"
              onClick={openNewModal}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
            >
              <Plane className="h-3.5 w-3.5" />
              New Travel Request
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-xs">
              <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Control No.</th>
                  <th className="px-4 py-2.5 font-medium">Traveler(s)</th>
                  <th className="px-4 py-2.5 font-medium">Destination &amp; Purpose</th>
                  <th className="px-4 py-2.5 font-medium">Inclusive Dates</th>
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
                        {item.accompanyingPersonnel.length > 0
                          ? ` · +${item.accompanyingPersonnel.length} accompanying`
                          : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 max-w-xs">
                      <div className="truncate font-semibold text-[var(--app-ink)]">
                        {item.destination}
                      </div>
                      <div className="truncate text-[11px] text-[var(--app-ink-muted)]">
                        {item.travelScope} · {item.travelType} · {item.purpose}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[var(--app-ink-secondary)] whitespace-nowrap tabular-nums">
                      <div>{formatShortDateRange(item.startDate, item.endDate)}</div>
                      <div className="text-[11px] text-[var(--app-ink-muted)]">
                        {item.estimatedDays} day(s) · {item.fundSource}
                      </div>
                    </td>
                    <td className={`px-4 py-3 font-semibold whitespace-nowrap ${getStatusLabelClass(item.status)}`}>
                      <div>{item.status}</div>
                      {item.postedToDtr && (
                        <div className="text-[10px] font-normal text-[var(--app-ink-muted)]">
                          OB posted to DTR
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {item.status === 'Pending' && (
                          <button
                            type="button"
                            onClick={() => {
                              setDecisionRemarks('');
                              setDecisionTarget({ item, action: 'Endorsed' });
                            }}
                            className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-[var(--app-ink)] hover:border-teal-600/50"
                          >
                            Endorse
                          </button>
                        )}
                        {(item.status === 'Pending' || item.status === 'Endorsed') && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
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
                        {item.status === 'Approved' && !item.postedToDtr && employees.some((e) => e.id === item.employeeKey) && (
                          <button
                            type="button"
                            onClick={() => void onPostTravelToDtr(item)}
                            className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                          >
                            <Send className="inline h-3 w-3" /> Post OB
                          </button>
                        )}
                        {item.status === 'Approved' && (
                          <button
                            type="button"
                            onClick={() => {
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
                          title="Print Authority to Travel"
                          aria-label={`Print ${item.controlNo}`}
                          className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-[var(--app-ink-secondary)] hover:border-teal-600/50"
                        >
                          <Printer className="h-3 w-3" />
                        </button>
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

      {/* New Travel Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-2xl overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-[var(--app-ink)]">New Authority to Travel</h3>
                <p className="text-xs text-[var(--app-ink-muted)]">DepEd Official Travel Order Request</p>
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
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Lead Traveler *</span>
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

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Travel Scope</span>
                  <select
                    value={form.travelScope}
                    onChange={(e) => setForm({ ...form, travelScope: e.target.value as HrTravelScope })}
                    className={inputCls}
                  >
                    {HR_TRAVEL_SCOPES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Travel Type</span>
                  <select
                    value={form.travelType}
                    onChange={(e) => setForm({ ...form, travelType: e.target.value as HrTravelType })}
                    className={inputCls}
                  >
                    {HR_TRAVEL_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Destination (City / Province) *</span>
                  <input
                    required
                    value={form.destination}
                    onChange={(e) => setForm({ ...form, destination: e.target.value })}
                    className={inputCls}
                    placeholder="e.g. Schools Division Office, Cebu City"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Specific Venue / Office</span>
                  <input
                    value={form.venue}
                    onChange={(e) => setForm({ ...form, venue: e.target.value })}
                    className={inputCls}
                    placeholder="e.g. Division Conference Hall"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Permanent Station</span>
                  <input
                    value={form.permanentStation}
                    onChange={(e) => setForm({ ...form, permanentStation: e.target.value })}
                    className={inputCls}
                    placeholder={resolveOfficialSchoolName(settings.schoolName)}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Host of Activity</span>
                  <input
                    value={form.hostOfActivity}
                    onChange={(e) => setForm({ ...form, hostOfActivity: e.target.value })}
                    className={inputCls}
                    placeholder="e.g. DepEd Division Office"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Purpose of Travel / Event *</span>
                <textarea
                  required
                  rows={2}
                  value={form.purpose}
                  onChange={(e) => setForm({ ...form, purpose: e.target.value })}
                  className={inputCls}
                  placeholder="Attend Division Rollout Seminar-Workshop on..."
                />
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
                  <span className="block text-[11px] font-medium text-[var(--app-ink-secondary)]">Duration</span>
                  <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 px-3 py-1.5 font-mono text-xs font-bold text-[var(--app-ink)] tabular-nums">
                    {estimatedDays} day{estimatedDays === 1 ? '' : 's'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Source of Fund</span>
                  <select
                    value={form.fundSource}
                    onChange={(e) => setForm({ ...form, fundSource: e.target.value as HrTravelFundSource })}
                    className={inputCls}
                  >
                    {HR_TRAVEL_FUND_SOURCES.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Estimated Expense (PHP)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.estimatedExpense}
                    onChange={(e) => setForm({ ...form, estimatedExpense: e.target.value })}
                    className={inputCls}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Memo / Advisory Ref.</span>
                  <input
                    value={form.memoReference}
                    onChange={(e) => setForm({ ...form, memoReference: e.target.value })}
                    className={inputCls}
                    placeholder="DM No. 2026-..."
                  />
                </label>
              </div>

              {staffOptions.length > 1 && form.employeeKey !== '__manual__' && (
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-medium text-[var(--app-ink-secondary)]">
                    Accompanying Personnel (Optional · {form.accompanyingKeys.length} selected)
                  </span>
                  <div className="max-h-28 overflow-y-auto rounded-lg border border-[var(--app-border)] p-2">
                    <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                      {staffOptions
                        .filter((s) => s.key !== form.employeeKey)
                        .map((s) => (
                          <label key={s.key} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-[var(--app-surface-muted)]/60">
                            <input
                              type="checkbox"
                              checked={form.accompanyingKeys.includes(s.key)}
                              onChange={() => toggleAccompanying(s.key)}
                              className="rounded border-[var(--app-border)] text-teal-700"
                            />
                            <span className="truncate">{s.name}</span>
                          </label>
                        ))}
                    </div>
                  </div>
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Itinerary / Remarks</span>
                <textarea
                  rows={2}
                  value={form.itineraryNotes}
                  onChange={(e) => setForm({ ...form, itineraryNotes: e.target.value })}
                  className={inputCls}
                  placeholder="Departure time, transportation mode, or required deliverables..."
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
                {submitting ? 'Submitting...' : 'Submit Travel Request'}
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
              <p className="text-[var(--app-ink-secondary)]">
                Traveler: <strong className="text-[var(--app-ink)]">{decisionTarget.item.employeeName}</strong>
                <br />
                {decisionTarget.item.destination} · {formatShortDateRange(decisionTarget.item.startDate, decisionTarget.item.endDate)}
              </p>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Remarks (Optional)</span>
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
                  decisionTarget.action === 'Disapproved'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600'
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
                An existing active filing overlaps with these travel dates. Submitting now will supersede the existing filing(s) below:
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
                onClick={() => void submitTravelPayload(true)}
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
        record={printTarget ? { kind: 'travel', data: printTarget } : null}
        schoolHeader={schoolHeader}
        onClose={() => setPrintTarget(null)}
      />
    </div>
  );
}

const inputCls =
  'w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none';
