import { useMemo, useState } from 'react';
import { BookOpen, Printer, X } from 'lucide-react';
import type { ComputedEmployeeSummary, SchoolEmployee, SchoolSettings } from '../../types/dtr';
import type { HrLeaveApplication } from '../../types/hr';
import { formatShortDateRange, getStatusLabelClass } from '../../utils/hrRules';

interface LeaveCreditLedgerModalProps {
  open: boolean;
  onClose: () => void;
  employees: SchoolEmployee[];
  summariesByEmpId: Record<string, ComputedEmployeeSummary>;
  leaveApplications: HrLeaveApplication[];
  settings: SchoolSettings;
}

export function LeaveCreditLedgerModal({
  open,
  onClose,
  employees,
  summariesByEmpId,
  leaveApplications,
  settings,
}: LeaveCreditLedgerModalProps) {
  const [selectedEmpId, setSelectedEmpId] = useState<string>(employees[0]?.id || '');

  const activeEmpId = selectedEmpId && employees.some((e) => e.id === selectedEmpId)
    ? selectedEmpId
    : employees[0]?.id || '';

  const selectedEmp = useMemo(
    () => employees.find((e) => e.id === activeEmpId) || null,
    [employees, activeEmpId]
  );

  const empSummary = activeEmpId ? summariesByEmpId[activeEmpId] : undefined;
  const credits = empSummary?.leaveCredits;

  const empLeaves = useMemo(() => {
    if (!selectedEmp) return [];
    return leaveApplications
      .filter(
        (l) =>
          l.employeeKey === selectedEmp.id ||
          (selectedEmp.empNo && l.empNo === selectedEmp.empNo)
      )
      .sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime());
  }, [leaveApplications, selectedEmp]);

  const approvedDaysTotal = useMemo(
    () =>
      empLeaves
        .filter((l) => l.status === 'Approved')
        .reduce((acc, l) => acc + Number(l.workingDays || 0), 0),
    [empLeaves]
  );

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-[2px] print:static print:inset-auto print:bg-white print:p-0">
      <div className="w-full max-w-3xl overflow-hidden rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-2xl print:max-w-none print:rounded-none print:border-0 print:shadow-none">
        {/* Top Controls (hidden on print) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--app-border)] px-5 py-3.5 print:hidden">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
            <h3 className="text-sm font-bold text-[var(--app-ink)]">
              Employee Leave &amp; Service Credit Card
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={activeEmpId}
              onChange={(e) => setSelectedEmpId(e.target.value)}
              aria-label="Select employee"
              className="max-w-[230px] rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] px-2.5 py-1.5 text-xs text-[var(--app-ink)]"
            >
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Card
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close leave card"
              className="rounded-lg p-1.5 text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Ledger Card */}
        <div className="max-h-[78vh] overflow-y-auto p-6 print:max-h-none print:overflow-visible print:p-8">
          <div className="border-b border-[var(--app-border)] pb-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-teal-700 dark:text-[#7fd4b8]">
              {settings.schoolName || 'School HR Office'} · Leave Credit Ledger
            </div>
            <h2 className="mt-1 text-lg font-bold text-[var(--app-ink)]">
              {selectedEmp?.name || 'No Employee Selected'}
            </h2>
            <p className="text-xs text-[var(--app-ink-muted)]">
              {selectedEmp?.positionTitle || '—'}
              {selectedEmp?.department ? ` · ${selectedEmp.department}` : ''}
              {selectedEmp?.empNo ? ` · Emp No. ${selectedEmp.empNo}` : ''}
              {` · As of ${new Date().toLocaleDateString()}`}
            </p>
          </div>

          {/* Current Credit Balances */}
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-3">
              <div className="text-[10.5px] font-medium text-[var(--app-ink-muted)]">
                {credits?.category === 'teaching' ? 'Service Credits (VSC)' : 'Vacation Leave (VL)'}
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-[var(--app-ink)] tabular-nums">
                {credits
                  ? (
                      (credits.category === 'teaching'
                        ? credits.vsc?.remaining
                        : credits.vl?.remaining) ?? 0
                    ).toFixed(3)
                  : '0.000'}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-3">
              <div className="text-[10.5px] font-medium text-[var(--app-ink-muted)]">
                Sick Leave (SL)
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-[var(--app-ink)] tabular-nums">
                {credits && credits.category !== 'teaching'
                  ? (credits.sl?.remaining ?? 0).toFixed(3)
                  : '—'}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-3">
              <div className="text-[10.5px] font-medium text-[var(--app-ink-muted)]">
                SPL / Wellness Left
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-[var(--app-ink)] tabular-nums">
                {credits
                  ? `${credits.spl.remaining} / ${credits.wellness.remaining}`
                  : '3 / 5'}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-3">
              <div className="text-[10.5px] font-medium text-[var(--app-ink-muted)]">
                Approved Leave Days
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-teal-700 dark:text-[#7fd4b8] tabular-nums">
                {approvedDaysTotal.toFixed(1)}
              </div>
            </div>
          </div>

          <p className="mt-3 text-[11px] text-[var(--app-ink-muted)]">
            {credits?.category === 'teaching'
              ? 'Teaching personnel earn DepEd Vacation Service Credits (VSC) for authorized activities; standard VL/SL monthly accrual applies to non-teaching personnel (+1.25 VL / +1.25 SL per month).'
              : 'Non-teaching personnel accrue +1.25 Vacation Leave and +1.25 Sick Leave credits per month of actual service (CSC Omnibus Rules on Leave).'}
          </p>

          {/* Leave Filing History Table */}
          <div className="mt-5 overflow-x-auto rounded-lg border border-[var(--app-border)]">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                <tr>
                  <th className="px-3.5 py-2 font-medium">Control No.</th>
                  <th className="px-3.5 py-2 font-medium">Leave Type</th>
                  <th className="px-3.5 py-2 font-medium">Inclusive Dates</th>
                  <th className="px-3.5 py-2 text-right font-medium">Days</th>
                  <th className="px-3.5 py-2 font-medium">Pay</th>
                  <th className="px-3.5 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border)]">
                {empLeaves.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-[var(--app-ink-muted)]">
                      No leave applications recorded for this employee yet.
                    </td>
                  </tr>
                ) : (
                  empLeaves.map((leave) => (
                    <tr key={leave.id}>
                      <td className="px-3.5 py-2 font-mono text-[11px] whitespace-nowrap">
                        {leave.controlNo}
                      </td>
                      <td className="px-3.5 py-2 font-medium">{leave.leaveTypeLabel}</td>
                      <td className="px-3.5 py-2 whitespace-nowrap tabular-nums">
                        {formatShortDateRange(leave.startDate, leave.endDate)}
                      </td>
                      <td className="px-3.5 py-2 text-right font-mono tabular-nums">
                        {leave.workingDays}
                      </td>
                      <td className="px-3.5 py-2 whitespace-nowrap">
                        {leave.withPay ? 'With Pay' : 'LWOP'}
                      </td>
                      <td className={`px-3.5 py-2 font-semibold whitespace-nowrap ${getStatusLabelClass(leave.status)}`}>
                        {leave.status}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
