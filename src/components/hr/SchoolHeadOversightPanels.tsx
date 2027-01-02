import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Bell,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Download,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  MapPin,
  Megaphone,
  Plane,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  Hr201Document,
  HrDocumentRequest,
  HrLeaveApplication,
  HrLocatorSlip,
  HrMemoReadReceipt,
  HrPersonnelRecord,
  HrProfileUpdateRequest,
  HrSchoolMemoItem,
  HrTravelAuthority,
  SchoolHeadDtrOverviewPayload,
  SchoolHeadDtrRow,
  SchoolHeadPendingItem,
} from '../../types/hr';
import { MONTH_NAMES } from '../../utils/dtrEngine';
import {
  formatPeso,
  formatShortDateRange,
  formatShortMonthDate,
  getHr201CategoryLabel,
  getStatusLabelClass,
  isApprovedForOfficialForm,
} from '../../utils/hrRules';

/**
 * Neutralize spreadsheet formula injection (leading =, +, -, @, tab, CR) and quote per RFC 4180.
 */
export function escapeCsvCell(raw: unknown): string {
  const s = String(raw ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function downloadCsvFile(filename: string, headers: string[], rows: unknown[][]): void {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function daysUntilDate(iso: string): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  const target = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
}

function formatIsoToday(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(iso: string, days: number): string {
  const dt = new Date(`${iso}T00:00:00`);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// =============================================================================
// 1. EXECUTIVE OVERVIEW
// =============================================================================

interface OverviewProps {
  loading: boolean;
  personnel: HrPersonnelRecord[];
  documents: Hr201Document[];
  leaves: HrLeaveApplication[];
  travels: HrTravelAuthority[];
  locators: HrLocatorSlip[];
  profileUpdates: HrProfileUpdateRequest[];
  docRequests: HrDocumentRequest[];
  pendingItems: SchoolHeadPendingItem[];
  recentHistory: SchoolHeadPendingItem[];
  onNavigate: (tab: string) => void;
  onOpenPopup: () => void;
}

export function SchoolHeadOverviewPanel({
  loading,
  personnel,
  documents,
  leaves,
  travels,
  locators,
  profileUpdates,
  docRequests,
  pendingItems,
  recentHistory,
  onNavigate,
  onOpenPopup,
}: OverviewProps) {
  const todayIso = formatIsoToday();
  const nextWeekIso = addDaysIso(todayIso, 7);

  const stats = useMemo(() => {
    const deptCounts = new Map<string, number>();
    for (const p of personnel) {
      const dept = (p.department || 'Unassigned').trim();
      deptCounts.set(dept, (deptCounts.get(dept) || 0) + 1);
    }

    const activeOut: {
      key: string;
      employeeName: string;
      department: string;
      kind: string;
      detail: string;
      range: string;
      isToday: boolean;
    }[] = [];

    for (const l of leaves) {
      if (!isApprovedForOfficialForm(l.status)) continue;
      if (l.endDate >= todayIso && l.startDate <= nextWeekIso) {
        activeOut.push({
          key: `l-${l.id}`,
          employeeName: l.employeeName,
          department: l.department,
          kind: 'Leave',
          detail: l.leaveTypeLabel,
          range: formatShortDateRange(l.startDate, l.endDate),
          isToday: l.startDate <= todayIso && l.endDate >= todayIso,
        });
      }
    }
    for (const t of travels) {
      if (!isApprovedForOfficialForm(t.status)) continue;
      if (t.endDate >= todayIso && t.startDate <= nextWeekIso) {
        activeOut.push({
          key: `t-${t.id}`,
          employeeName: t.employeeName,
          department: t.department,
          kind: 'Travel',
          detail: t.destination,
          range: formatShortDateRange(t.startDate, t.endDate),
          isToday: t.startDate <= todayIso && t.endDate >= todayIso,
        });
      }
    }
    for (const loc of locators) {
      if (!isApprovedForOfficialForm(loc.status)) continue;
      if (loc.locatorDate >= todayIso && loc.locatorDate <= nextWeekIso) {
        activeOut.push({
          key: `loc-${loc.id}`,
          employeeName: loc.employeeName,
          department: loc.department,
          kind: 'Locator',
          detail: loc.destination,
          range: `${loc.locatorDate}${loc.timeRange ? ` (${loc.timeRange})` : ''}`,
          isToday: loc.locatorDate === todayIso,
        });
      }
    }
    activeOut.sort((a, b) => Number(b.isToday) - Number(a.isToday));

    const alerts: { key: string; name: string; label: string; date: string; days: number }[] = [];
    for (const p of personnel) {
      if (p.prcExpiryDate) {
        const d = daysUntilDate(p.prcExpiryDate);
        if (d !== null && d <= 90) {
          alerts.push({
            key: `prc-${p.employeeKey}`,
            name: p.fullName,
            label: d < 0 ? 'PRC License expired' : 'PRC License expiring soon',
            date: p.prcExpiryDate,
            days: d,
          });
        }
      }
      if (p.dateOfOriginalAppointment && /^\d{4}-\d{2}-\d{2}/.test(p.dateOfOriginalAppointment)) {
        const base = new Date(`${p.dateOfOriginalAppointment.slice(0, 10)}T00:00:00`);
        if (!Number.isNaN(base.getTime())) {
          for (const yrs of [10, 15, 20, 25, 30, 35, 40]) {
            const milestone = new Date(base);
            milestone.setFullYear(base.getFullYear() + yrs);
            const iso = `${milestone.getFullYear()}-${String(milestone.getMonth() + 1).padStart(
              2,
              '0'
            )}-${String(milestone.getDate()).padStart(2, '0')}`;
            const d = daysUntilDate(iso);
            if (d !== null && d >= -14 && d <= 90) {
              alerts.push({
                key: `loyalty-${p.employeeKey}-${yrs}`,
                name: p.fullName,
                label: `${yrs}-Year Loyalty Award milestone`,
                date: iso,
                days: d,
              });
            }
          }
        }
      }
      const stepBaseIso = p.dateOfLastPromotion || p.dateOfOriginalAppointment;
      if (stepBaseIso && /^\d{4}-\d{2}-\d{2}/.test(stepBaseIso)) {
        const base = new Date(`${stepBaseIso.slice(0, 10)}T00:00:00`);
        if (!Number.isNaN(base.getTime())) {
          const next = new Date(base);
          next.setFullYear(base.getFullYear() + 3);
          const iso = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(
            next.getDate()
          ).padStart(2, '0')}`;
          const d = daysUntilDate(iso);
          if (d !== null && d >= -30 && d <= 90) {
            alerts.push({
              key: `step-${p.employeeKey}`,
              name: p.fullName,
              label: `Step Increment due (${p.stepIncrement || 'Step 1'})`,
              date: iso,
              days: d,
            });
          }
        }
      }
    }
    for (const doc of documents) {
      if (doc.expiryDate) {
        const d = daysUntilDate(doc.expiryDate);
        if (d !== null && d <= 60) {
          alerts.push({
            key: `doc-${doc.id}`,
            name: doc.employeeName,
            label: d < 0 ? `${doc.documentTitle} expired` : `${doc.documentTitle} expiring`,
            date: doc.expiryDate,
            days: d,
          });
        }
      }
    }
    alerts.sort((a, b) => a.days - b.days);

    const pendingUpdatesCount = profileUpdates.filter((u) => u.status === 'Pending').length;
    const pendingDocsCount = documents.filter((d) => d.verificationStatus === 'Pending').length;
    const pendingDocReqCount = docRequests.filter(
      (r) => r.status === 'Pending' || r.status === 'Processing'
    ).length;
    const verifiedIpcrfCount = documents.filter(
      (d) => d.category === 'ipcrf' && d.verificationStatus === 'Verified'
    ).length;
    const staffWithDocs = new Set(documents.map((d) => d.employeeKey)).size;

    return {
      departments: Array.from(deptCounts.entries()).sort((a, b) => b[1] - a[1]),
      activeOut,
      alerts: alerts.slice(0, 10),
      pendingUpdatesCount,
      pendingDocsCount,
      pendingDocReqCount,
      verifiedIpcrfCount,
      staffWithDocs,
    };
  }, [personnel, documents, leaves, travels, locators, profileUpdates, docRequests, todayIso, nextWeekIso]);

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <button
          type="button"
          onClick={() => onNavigate('queue')}
          className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 text-left transition-colors hover:border-amber-500/60"
        >
          <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
            <span>Awaiting Approval</span>
            <Bell className="h-4 w-4 text-amber-600 dark:text-amber-300" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
            {loading ? '—' : pendingItems.length}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)]">
            Leaves, Travels &amp; Locators
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('personnel')}
          className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 text-left transition-colors hover:border-teal-600/50"
        >
          <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
            <span>School Personnel</span>
            <Users className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
            {loading ? '—' : personnel.length}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)] tabular-nums">
            {stats.staffWithDocs} with 201 files · {stats.verifiedIpcrfCount} IPCRF verified
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('profile_updates')}
          className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 text-left transition-colors hover:border-teal-600/50"
        >
          <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
            <span>201 &amp; Profile Reviews</span>
            <UserCheck className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
            {loading ? '—' : stats.pendingUpdatesCount + stats.pendingDocsCount}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)] tabular-nums">
            {stats.pendingUpdatesCount} corrections · {stats.pendingDocsCount} unverified files
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('doc_requests')}
          className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 text-left transition-colors hover:border-teal-600/50"
        >
          <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
            <span>Out Today / Next 7 Days</span>
            <CalendarClock className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
            {loading ? '—' : stats.activeOut.length}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)] tabular-nums">
            {stats.activeOut.filter((x) => x.isToday).length} away today · {stats.pendingDocReqCount} cert. pending
          </div>
        </button>
      </div>

      {/* Action Banner if Pending */}
      {pendingItems.length > 0 && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-300/70 bg-amber-50/80 px-5 py-4 sm:flex-row sm:items-center dark:border-amber-700/60 dark:bg-amber-950/30">
          <div className="flex items-start gap-3">
            <Bell className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
            <div>
              <div className="text-sm font-bold text-amber-950 dark:text-amber-100">
                {pendingItems.length} request{pendingItems.length === 1 ? '' : 's'} awaiting School Head action
              </div>
              <div className="text-xs text-amber-800/90 dark:text-amber-200/80">
                Approving automatically assigns the official tracking number and unlocks the printable form.
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onOpenPopup}
              className="rounded-lg bg-amber-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 whitespace-nowrap"
            >
              Open Approval Pop-Up
            </button>
            <button
              type="button"
              onClick={() => onNavigate('queue')}
              className="rounded-lg border border-amber-700/40 bg-white/70 px-3.5 py-1.5 text-xs font-semibold text-amber-950 hover:bg-white dark:bg-amber-900/40 dark:text-amber-100 whitespace-nowrap"
            >
              View Queue
            </button>
          </div>
        </div>
      )}

      {/* Middle 2-col Grid: Staff Out + Executive Alerts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
              <CalendarClock className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
              Approved Staff Out (Today &amp; Next 7 Days)
            </h3>
            <span className="font-mono text-xs text-[var(--app-ink-muted)] tabular-nums">
              {stats.activeOut.length}
            </span>
          </div>
          {stats.activeOut.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--app-ink-muted)]">
              All staff are currently scheduled on-site for the next 7 days.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[var(--app-border)]">
              {stats.activeOut.slice(0, 8).map((row) => (
                <div key={row.key} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[var(--app-ink)]">
                      {row.employeeName}
                    </div>
                    <div className="truncate text-[11px] text-[var(--app-ink-muted)]">
                      {row.kind} · {row.detail} · {row.department}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div
                      className={`text-[11px] font-semibold ${
                        row.isToday
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-[var(--app-ink-secondary)]'
                      }`}
                    >
                      {row.isToday ? 'Today' : 'Upcoming'}
                    </div>
                    <div className="font-mono text-[10.5px] text-[var(--app-ink-muted)] tabular-nums">
                      {row.range}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
              <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-300" />
              HR Executive Alerts &amp; Milestones
            </h3>
            <span className="font-mono text-xs text-[var(--app-ink-muted)] tabular-nums">
              {stats.alerts.length}
            </span>
          </div>
          {stats.alerts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center text-xs text-[var(--app-ink-muted)]">
              <CheckCircle2 className="mb-1.5 h-6 w-6 text-teal-700 dark:text-[#7fd4b8]" />
              No PRC renewals, 201 expiries, step increments, or loyalty awards due within 90 days.
            </div>
          ) : (
            <div className="mt-3 divide-y divide-[var(--app-border)]">
              {stats.alerts.map((alert) => (
                <div key={alert.key} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[var(--app-ink)]">{alert.name}</div>
                    <div className="truncate text-[11px] text-[var(--app-ink-muted)]">{alert.label}</div>
                  </div>
                  <div className="shrink-0 text-right font-mono text-[11px] tabular-nums">
                    <div
                      className={
                        alert.days < 0
                          ? 'font-semibold text-rose-700 dark:text-rose-300'
                          : 'font-semibold text-amber-700 dark:text-amber-300'
                      }
                    >
                      {alert.days < 0 ? `${Math.abs(alert.days)}d overdue` : `in ${alert.days}d`}
                    </div>
                    <div className="text-[10.5px] text-[var(--app-ink-muted)]">{alert.date}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom 2-col Grid: Department Breakdown + Recent Decisions */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
          <h3 className="text-sm font-bold text-[var(--app-ink)]">Personnel by Department</h3>
          <div className="mt-3 space-y-2.5">
            {stats.departments.length === 0 ? (
              <p className="text-xs text-[var(--app-ink-muted)]">No personnel roster synced yet.</p>
            ) : (
              stats.departments.map(([dept, count]) => {
                const pct = personnel.length ? Math.round((count / personnel.length) * 100) : 0;
                return (
                  <div key={dept} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[var(--app-ink)]">{dept}</span>
                      <span className="font-mono text-[11px] text-[var(--app-ink-muted)] tabular-nums">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--app-surface-muted)]">
                      <div
                        className="h-full rounded-full bg-teal-700 dark:bg-[#5eb99d]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[var(--app-border)] pt-3">
            <button
              type="button"
              onClick={() => onNavigate('dtr')}
              className="rounded-lg border border-[var(--app-border)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--app-ink)] hover:border-teal-600/50"
            >
              Monthly DTR
            </button>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="rounded-lg border border-[var(--app-border)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--app-ink)] hover:border-teal-600/50"
            >
              Export Reports
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[var(--app-ink)]">Recent Decisions Log</h3>
            <span className="text-[11px] text-[var(--app-ink-muted)]">Latest {Math.min(8, recentHistory.length)}</span>
          </div>
          {recentHistory.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--app-ink-muted)]">
              No completed approval decisions recorded yet.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[var(--app-border)]">
              {recentHistory.slice(0, 8).map((item) => (
                <div
                  key={`${item.kind}-${item.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-[var(--app-ink-muted)]">
                        {item.controlNo}
                      </span>
                      <span className="truncate font-semibold text-[var(--app-ink)]">
                        {item.employeeName}
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-[var(--app-ink-muted)]">
                      {item.kind === 'leave'
                        ? 'Leave'
                        : item.kind === 'travel'
                        ? 'Travel Authority'
                        : 'Locator Slip'}{' '}
                      · {item.summary} · {item.dateLabel}
                    </div>
                  </div>
                  <span className={`shrink-0 text-[11px] font-semibold ${getStatusLabelClass(item.status)}`}>
                    {item.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// 2. PERSONNEL & 201 FILES (READ-ONLY PROFILE + VIEW PDF + VERIFY/FLAG)
// =============================================================================

interface PersonnelPanelProps {
  personnel: HrPersonnelRecord[];
  documents: Hr201Document[];
  onViewDoc: (doc: Hr201Document) => void;
  onDownloadDoc: (doc: Hr201Document) => void;
  onVerifyDoc: (doc: Hr201Document, status: 'Verified' | 'Needs Renewal') => void;
}

export function SchoolHeadPersonnelPanel({
  personnel,
  documents,
  onViewDoc,
  onDownloadDoc,
  onVerifyDoc,
}: PersonnelPanelProps) {
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const p of personnel) {
      if (p.department?.trim()) set.add(p.department.trim());
    }
    return Array.from(set).sort();
  }, [personnel]);

  const docsByEmployee = useMemo(() => {
    const map = new Map<string, Hr201Document[]>();
    for (const doc of documents) {
      const list = map.get(doc.employeeKey) || [];
      list.push(doc);
      map.set(doc.employeeKey, list);
    }
    return map;
  }, [documents]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return personnel.filter((p) => {
      if (deptFilter !== 'ALL' && (p.department || '').trim() !== deptFilter) return false;
      if (!q) return true;
      return (
        p.fullName.toLowerCase().includes(q) ||
        p.empNo.toLowerCase().includes(q) ||
        p.positionTitle.toLowerCase().includes(q) ||
        p.department.toLowerCase().includes(q)
      );
    });
  }, [personnel, query, deptFilter]);

  const selectedPerson = useMemo(
    () => personnel.find((p) => p.employeeKey === selectedKey) || null,
    [personnel, selectedKey]
  );
  const selectedDocs = selectedPerson ? docsByEmployee.get(selectedPerson.employeeKey) || [] : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-ink-muted)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, ID, position..."
              className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 pr-3 pl-8 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none"
            />
          </div>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filter department"
            className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)] focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
        <div className="text-[11px] text-[var(--app-ink-muted)]">
          Read-only roster · Click any staff member to inspect 201 files &amp; verify IPCRF
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Employee Name</th>
                <th className="px-4 py-2.5 font-medium">Emp No.</th>
                <th className="px-4 py-2.5 font-medium">Dept</th>
                <th className="px-4 py-2.5 font-medium">Position / SG</th>
                <th className="px-4 py-2.5 font-medium">201 &amp; IPCRF</th>
                <th className="px-4 py-2.5 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--app-border)]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[var(--app-ink-muted)]">
                    No matching personnel records found.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const empDocs = docsByEmployee.get(p.employeeKey) || [];
                  const ipcrfCount = empDocs.filter((d) => d.category === 'ipcrf').length;
                  const pendingDocs = empDocs.filter((d) => d.verificationStatus === 'Pending').length;
                  return (
                    <tr key={p.employeeKey} className="hover:bg-[var(--app-surface-muted)]/40">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-[var(--app-ink)]">{p.fullName}</div>
                        <div className="text-[11px] text-[var(--app-ink-muted)]">
                          {p.employmentStatus || 'Active'}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums">{p.empNo || '—'}</td>
                      <td className="px-4 py-2.5">{p.department || '—'}</td>
                      <td className="px-4 py-2.5">
                        {p.positionTitle || '—'}
                        {p.salaryGrade ? ` · ${p.salaryGrade}` : ''}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums">
                        <div className="font-medium">
                          {empDocs.length} file{empDocs.length === 1 ? '' : 's'}
                          {ipcrfCount > 0 ? ` · ${ipcrfCount} IPCRF` : ''}
                        </div>
                        {pendingDocs > 0 && (
                          <div className="text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
                            {pendingDocs} awaiting review
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedKey(p.employeeKey)}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--app-border)] px-2.5 py-1 text-[11px] font-semibold text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                        >
                          <FolderOpen className="h-3 w-3" />
                          Inspect 201
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Read-only 201 & IPCRF Dossier Modal */}
      {selectedPerson && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--app-border)] px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-[var(--app-ink)]">{selectedPerson.fullName}</h3>
                <p className="text-xs text-[var(--app-ink-muted)]">
                  {selectedPerson.department || 'Personnel'}
                  {selectedPerson.empNo ? ` · ID ${selectedPerson.empNo}` : ''}
                  {selectedPerson.positionTitle ? ` · ${selectedPerson.positionTitle}` : ''}
                  {selectedPerson.salaryGrade ? ` (${selectedPerson.salaryGrade})` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedKey(null)}
                aria-label="Close dossier"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 text-xs">
              {/* Read-only Profile Grid */}
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/35 p-4 sm:grid-cols-3">
                <div>
                  <div className="text-[10.5px] text-[var(--app-ink-muted)]">Employment Status</div>
                  <div className="font-medium">{selectedPerson.employmentStatus || '—'}</div>
                </div>
                <div>
                  <div className="text-[10.5px] text-[var(--app-ink-muted)]">Original Appointment</div>
                  <div className="font-mono">{selectedPerson.dateOfOriginalAppointment || '—'}</div>
                </div>
                <div>
                  <div className="text-[10.5px] text-[var(--app-ink-muted)]">Last Promotion</div>
                  <div className="font-mono">{selectedPerson.dateOfLastPromotion || '—'}</div>
                </div>
                <div>
                  <div className="text-[10.5px] text-[var(--app-ink-muted)]">PRC License / Expiry</div>
                  <div className="font-mono">
                    {selectedPerson.prcLicenseNo || '—'}
                    {selectedPerson.prcExpiryDate ? ` (exp. ${selectedPerson.prcExpiryDate})` : ''}
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] text-[var(--app-ink-muted)]">Eligibility</div>
                  <div className="font-medium">{selectedPerson.eligibility || '—'}</div>
                </div>
                <div>
                  <div className="text-[10.5px] text-[var(--app-ink-muted)]">Highest Education</div>
                  <div className="font-medium">{selectedPerson.highestEducation || '—'}</div>
                </div>
                <div>
                  <div className="text-[10.5px] text-[var(--app-ink-muted)]">Email</div>
                  <div className="truncate font-medium">{selectedPerson.email || '—'}</div>
                </div>
                <div>
                  <div className="text-[10.5px] text-[var(--app-ink-muted)]">Mobile</div>
                  <div className="font-mono">{selectedPerson.mobileNumber || '—'}</div>
                </div>
                <div>
                  <div className="text-[10.5px] text-[var(--app-ink-muted)]">Emergency Contact</div>
                  <div className="font-medium">
                    {selectedPerson.emergencyContactName || '—'}
                    {selectedPerson.emergencyContactPhone ? ` (${selectedPerson.emergencyContactPhone})` : ''}
                  </div>
                </div>
              </div>

              {/* 201 Files & IPCRF List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="flex items-center gap-1.5 text-sm font-bold text-[var(--app-ink)]">
                    <ShieldCheck className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
                    201 Files &amp; IPCRF ({selectedDocs.length})
                  </h4>
                  <span className="text-[11px] text-[var(--app-ink-muted)]">
                    Verify or flag for renewal · Deletion reserved for HR Admin
                  </span>
                </div>

                {selectedDocs.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[var(--app-border)] py-8 text-center text-[var(--app-ink-muted)]">
                    No 201 documents or IPCRF files uploaded for this employee yet.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--app-border)] rounded-lg border border-[var(--app-border)]">
                    {selectedDocs.map((doc) => {
                      const isIpcrf = doc.category === 'ipcrf';
                      return (
                        <div
                          key={doc.id}
                          className="flex flex-col justify-between gap-3 px-4 py-3 sm:flex-row sm:items-center"
                        >
                          <div className="flex min-w-0 items-start gap-2.5">
                            {isIpcrf ? (
                              <Award className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
                            ) : (
                              <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[var(--app-ink-muted)]" />
                            )}
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-[var(--app-ink)]">
                                {doc.documentTitle}
                              </div>
                              <div className="text-[11px] text-[var(--app-ink-muted)]">
                                {getHr201CategoryLabel(doc.category)}
                                {doc.dateIssued ? ` · Issued ${formatShortMonthDate(doc.dateIssued)}` : ''}
                                {doc.expiryDate ? ` · Exp. ${doc.expiryDate}` : ''}
                                {doc.hasFile ? ` · ${formatFileSize(doc.fileSizeBytes)}` : ' · No attachment'}
                              </div>
                              <div
                                className={`mt-0.5 text-[11px] font-semibold ${
                                  doc.verificationStatus === 'Verified'
                                    ? 'text-teal-700 dark:text-[#7fd4b8]'
                                    : doc.verificationStatus === 'Needs Renewal'
                                    ? 'text-rose-700 dark:text-rose-300'
                                    : 'text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {doc.verificationStatus}
                                {doc.remarks ? ` — ${doc.remarks}` : ''}
                              </div>
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            {doc.hasFile && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onViewDoc(doc)}
                                  className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                                >
                                  <Eye className="h-3 w-3" />
                                  View PDF
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDownloadDoc(doc)}
                                  title="Download file"
                                  className="rounded-md border border-[var(--app-border)] p-1 text-[var(--app-ink-secondary)] hover:border-teal-600/50"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                            {doc.verificationStatus !== 'Verified' && (
                              <button
                                type="button"
                                onClick={() => onVerifyDoc(doc, 'Verified')}
                                className="inline-flex items-center gap-1 rounded-md border border-teal-600/50 px-2 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-50 dark:text-[#7fd4b8] dark:hover:bg-teal-950/40"
                              >
                                <FileCheck2 className="h-3 w-3" />
                                Verify
                              </button>
                            )}
                            {doc.verificationStatus !== 'Needs Renewal' && (
                              <button
                                type="button"
                                onClick={() => onVerifyDoc(doc, 'Needs Renewal')}
                                className="rounded-md border border-rose-300 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/30"
                              >
                                Flag Renewal
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// =============================================================================
// 3. READ-ONLY MONTHLY DTR OVERSIGHT (EXACT UPLOADED DTR PDF + CS FORM 48)
// =============================================================================

interface DtrPanelProps {
  month: number;
  year: number;
  overview: SchoolHeadDtrOverviewPayload | null;
  loading: boolean;
  error: string | null;
  onChangePeriod: (month: number, year: number) => void;
  onRefresh: () => void;
  onViewDtr: (row: SchoolHeadDtrRow) => void;
}

export function SchoolHeadDtrPanel({
  month,
  year,
  overview,
  loading,
  error,
  onChangePeriod,
  onRefresh,
  onViewDtr,
}: DtrPanelProps) {
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (overview?.rows || []).filter((r) => {
      if (deptFilter !== 'ALL' && r.department !== deptFilter) return false;
      if (!q) return true;
      return (
        r.employeeName.toLowerCase().includes(q) ||
        r.empNo.toLowerCase().includes(q) ||
        r.positionTitle.toLowerCase().includes(q)
      );
    });
  }, [overview, query, deptFilter]);

  const yearOptions = useMemo(() => {
    const current = new Date().getFullYear();
    return [current - 2, current - 1, current, current + 1];
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={month}
            onChange={(e) => onChangePeriod(Number(e.target.value), year)}
            aria-label="Select month"
            className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-medium text-[var(--app-ink)]"
          >
            {MONTH_NAMES.map((name, idx) => (
              <option key={name} value={idx + 1}>
                {name}
              </option>
            ))}
          </select>
          <select
            value={year}
            onChange={(e) => onChangePeriod(month, Number(e.target.value))}
            aria-label="Select year"
            className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-medium text-[var(--app-ink)]"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filter department"
            className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)]"
          >
            <option value="ALL">All Departments</option>
            <option value="JHS">JHS</option>
            <option value="SHS">SHS</option>
            <option value="NTP">NTP</option>
          </select>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--app-ink-secondary)] hover:border-teal-600/50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-ink-muted)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search employee..."
            className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 pr-3 pl-8 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none"
          />
        </div>
      </div>

      {/* Period Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3.5">
          <div className="text-[11px] text-[var(--app-ink-muted)]">Staff on Roster</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums">
            {overview ? overview.staffCount : '—'}
          </div>
          <div className="text-[10.5px] text-[var(--app-ink-muted)] tabular-nums">
            {overview ? `${overview.dtrsWithLogs} with DTR logs` : ''}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3.5">
          <div className="text-[11px] text-[var(--app-ink-muted)]">Uploaded DTR PDFs</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-teal-700 dark:text-[#7fd4b8]">
            {overview ? overview.uploadedPdfCount : '—'}
          </div>
          <div className="text-[10.5px] text-[var(--app-ink-muted)]">Exact PDF viewer ready</div>
        </div>
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3.5">
          <div className="text-[11px] text-[var(--app-ink-muted)]">Total Absent Days</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums">
            {overview ? overview.totalAbsentDays : '—'}
          </div>
          <div className="text-[10.5px] text-[var(--app-ink-muted)]">
            {MONTH_NAMES[month - 1]} {year}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3.5">
          <div className="text-[11px] text-[var(--app-ink-muted)]">Est. Salary Deductions</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-rose-700 dark:text-rose-300">
            {overview ? formatPeso(overview.totalEstimatedDeduction) : '—'}
          </div>
          <div className="text-[10.5px] text-[var(--app-ink-muted)]">Read-only executive view</div>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Employee</th>
                <th className="px-4 py-2.5 font-medium">Dept</th>
                <th className="px-4 py-2.5 font-medium text-right">Present</th>
                <th className="px-4 py-2.5 font-medium text-right">Absent</th>
                <th className="px-4 py-2.5 font-medium text-right">Late / UT</th>
                <th className="px-4 py-2.5 font-medium text-right">Form 7 Total</th>
                <th className="px-4 py-2.5 font-medium">Source File</th>
                <th className="px-4 py-2.5 text-right font-medium">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--app-border)]">
              {loading && !overview ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[var(--app-ink-muted)]">
                    Loading {MONTH_NAMES[month - 1]} {year} attendance...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[var(--app-ink-muted)]">
                    No DTR roster entries found for this filter.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.employeeId} className="hover:bg-[var(--app-surface-muted)]/40">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-[var(--app-ink)]">{row.employeeName}</div>
                      <div className="text-[11px] text-[var(--app-ink-muted)]">
                        {row.positionTitle || '—'}
                        {row.empNo ? ` · ID ${row.empNo}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">{row.department}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{row.presentDays}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {row.absentDays > 0 ? (
                        <span className="font-semibold text-rose-700 dark:text-rose-300">
                          {row.absentDays}
                        </span>
                      ) : (
                        0
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {row.lateMinutes + row.undertimeMinutes}m
                      {row.incompleteDays > 0 ? (
                        <div className="text-[10px] text-amber-700 dark:text-amber-300">
                          {row.incompleteDays} inc.
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{row.form7Total}</td>
                    <td className="px-4 py-2.5">
                      {row.hasUploadedFile ? (
                        <span className="text-[11px] font-semibold text-teal-700 dark:text-[#7fd4b8]">
                          PDF Ready
                        </span>
                      ) : (
                        <span className="text-[11px] text-[var(--app-ink-muted)]">CS Form 48</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onViewDtr(row)}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--app-border)] px-2.5 py-1 text-[11px] font-semibold text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                      >
                        <Eye className="h-3 w-3" />
                        View DTR
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// 4. SCHOOL MEMOS & SCHOOL CALENDARS (READ-ONLY PDF + READ CONFIRMATIONS)
// =============================================================================

interface MemosPanelProps {
  kind: 'memo' | 'calendar';
  items: HrSchoolMemoItem[];
  memoReads: HrMemoReadReceipt[];
  totalPersonnel: number;
  onRead: (item: HrSchoolMemoItem) => void;
  onDownload: (item: HrSchoolMemoItem) => void;
  onInspectReads: (item: HrSchoolMemoItem) => void;
}

export function SchoolHeadMemosPanel({
  kind,
  items,
  memoReads,
  totalPersonnel,
  onRead,
  onDownload,
  onInspectReads,
}: MemosPanelProps) {
  const [query, setQuery] = useState('');
  const [seriesFilter, setSeriesFilter] = useState('ALL');

  const readsCountMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const r of memoReads) {
      map.set(r.memoId, (map.get(r.memoId) || 0) + 1);
    }
    return map;
  }, [memoReads]);

  const seriesOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      if (item.kind === kind && item.series?.trim()) set.add(item.series.trim());
    }
    return Array.from(set).sort().reverse();
  }, [items, kind]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (item.kind !== kind) return false;
      if (seriesFilter !== 'ALL' && item.series !== seriesFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.memoNumber.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.calendarMonth.toLowerCase().includes(q)
      );
    });
  }, [items, kind, seriesFilter, query]);

  const isCalendar = kind === 'calendar';
  const Icon = isCalendar ? Calendar : Megaphone;

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-ink-muted)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isCalendar ? 'Search calendar month or title...' : 'Search memo no. or title...'}
              className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 pr-3 pl-8 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none"
            />
          </div>
          {seriesOptions.length > 0 && (
            <select
              value={seriesFilter}
              onChange={(e) => setSeriesFilter(e.target.value)}
              aria-label="Filter series"
              className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)]"
            >
              <option value="ALL">All Series</option>
              {seriesOptions.map((s) => (
                <option key={s} value={s}>
                  s. {s}
                </option>
              ))}
            </select>
          )}
        </div>
        <span className="text-[11px] text-[var(--app-ink-muted)]">
          Read-only oversight · Uploading &amp; archiving managed by HR Admin
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] py-12 text-center text-xs text-[var(--app-ink-muted)]">
          No {isCalendar ? 'school calendars' : 'school memoranda'} found.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filtered.map((item) => {
            const readCount = readsCountMap.get(item.id) || 0;
            return (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 text-[11px] font-semibold text-teal-700 dark:text-[#7fd4b8]">
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {item.memoNumber || (isCalendar ? 'School Calendar' : 'Memorandum')}
                        {item.series ? ` · s. ${item.series}` : ''}
                        {item.calendarMonth ? ` · ${item.calendarMonth}` : ''}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[10.5px] text-[var(--app-ink-muted)]">
                      {item.issuedDate ? formatShortMonthDate(item.issuedDate) : ''}
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-[var(--app-ink)]">{item.title}</h4>
                  {item.description && (
                    <p className="line-clamp-2 text-xs text-[var(--app-ink-secondary)]">
                      {item.description}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--app-border)] pt-3">
                  <button
                    type="button"
                    onClick={() => onInspectReads(item)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--app-ink-muted)] hover:text-[var(--app-ink)] tabular-nums"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                    {readCount}
                    {totalPersonnel > 0 ? ` / ${totalPersonnel}` : ''} confirmed read
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onRead(item)}
                      className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                    >
                      <Eye className="h-3 w-3" />
                      Read PDF
                    </button>
                    {item.hasFile && (
                      <button
                        type="button"
                        onClick={() => onDownload(item)}
                        title="Download file"
                        className="rounded-md border border-[var(--app-border)] p-1 text-[var(--app-ink-secondary)] hover:border-teal-600/50"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// =============================================================================
// 5. EXECUTIVE REPORTS & SAFE CSV EXPORTS
// =============================================================================

interface ReportsPanelProps {
  leaves: HrLeaveApplication[];
  travels: HrTravelAuthority[];
  locators: HrLocatorSlip[];
  dtrOverview: SchoolHeadDtrOverviewPayload | null;
  onLoadDtr: () => void;
  onToast: (msg: string) => void;
}

export function SchoolHeadReportsPanel({
  leaves,
  travels,
  locators,
  dtrOverview,
  onLoadDtr,
  onToast,
}: ReportsPanelProps) {
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filterByStatus = <T extends { status: string }>(list: T[]) =>
    statusFilter === 'ALL' ? list : list.filter((i) => i.status === statusFilter);

  const exportLeaves = () => {
    const filtered = filterByStatus(leaves);
    downloadCsvFile(
      `Leave_Register_${formatIsoToday()}.csv`,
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
        l.status,
        l.approverName,
        l.approverRemarks,
      ])
    );
    onToast(`Exported ${filtered.length} leave record(s) to CSV.`);
  };

  const exportTravels = () => {
    const filtered = filterByStatus(travels);
    downloadCsvFile(
      `Travel_Authority_Register_${formatIsoToday()}.csv`,
      [
        'Tracking No.',
        'Employee Name',
        'Department',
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
  };

  const exportLocators = () => {
    const filtered = filterByStatus(locators);
    downloadCsvFile(
      `Locator_Slip_Register_${formatIsoToday()}.csv`,
      [
        'Tracking No.',
        'Employee Name',
        'Department',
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
  };

  const exportDtr = () => {
    if (!dtrOverview) {
      onLoadDtr();
      return;
    }
    downloadCsvFile(
      `DTR_Summary_${dtrOverview.monthKey}.csv`,
      [
        'Employee Name',
        'Emp No.',
        'Department',
        'Position',
        'Present Days',
        'Absent Days',
        'Late (mins)',
        'Undertime (mins)',
        'Incomplete Days',
        'Form 7 Total',
        'Est. Deduction (PHP)',
        'Uploaded PDF',
      ],
      dtrOverview.rows.map((r) => [
        r.employeeName,
        r.empNo,
        r.department,
        r.positionTitle,
        r.presentDays,
        r.absentDays,
        r.lateMinutes,
        r.undertimeMinutes,
        r.incompleteDays,
        r.form7Total,
        r.estimatedDeduction.toFixed(2),
        r.hasUploadedFile ? 'Yes' : 'No',
      ])
    );
    onToast(`Exported ${dtrOverview.rows.length} DTR summary row(s) to CSV.`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-3">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-medium text-[var(--app-ink-secondary)]">Filing Export Filter:</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter export status"
            className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1 text-xs text-[var(--app-ink)]"
          >
            <option value="ALL">All Statuses</option>
            <option value="Approved">Approved Only</option>
            <option value="Pending">Pending Only</option>
            <option value="Disapproved">Disapproved Only</option>
          </select>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] px-3 py-1.5 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/50 print:hidden"
        >
          <Printer className="h-3.5 w-3.5" />
          Print Summary
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
          <div className="flex items-start justify-between">
            <div>
              <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
                <CalendarClock className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
                Leave Applications Register
              </h4>
              <p className="mt-1 text-xs text-[var(--app-ink-muted)] tabular-nums">
                {filterByStatus(leaves).length} record(s) match filter ·{' '}
                {leaves.filter((l) => l.status === 'Approved').length} approved overall
              </p>
            </div>
            <FileSpreadsheet className="h-5 w-5 text-[var(--app-ink-muted)]" />
          </div>
          <button
            type="button"
            onClick={exportLeaves}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
          >
            <Download className="h-3.5 w-3.5" />
            Export Leaves CSV
          </button>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
          <div className="flex items-start justify-between">
            <div>
              <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
                <Plane className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
                Authority to Travel Register
              </h4>
              <p className="mt-1 text-xs text-[var(--app-ink-muted)] tabular-nums">
                {filterByStatus(travels).length} record(s) match filter ·{' '}
                {travels.filter((t) => isApprovedForOfficialForm(t.status)).length} cleared overall
              </p>
            </div>
            <FileSpreadsheet className="h-5 w-5 text-[var(--app-ink-muted)]" />
          </div>
          <button
            type="button"
            onClick={exportTravels}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
          >
            <Download className="h-3.5 w-3.5" />
            Export Travels CSV
          </button>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
          <div className="flex items-start justify-between">
            <div>
              <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
                <MapPin className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
                Locator Slips Register
              </h4>
              <p className="mt-1 text-xs text-[var(--app-ink-muted)] tabular-nums">
                {filterByStatus(locators).length} record(s) match filter ·{' '}
                {locators.filter((l) => isApprovedForOfficialForm(l.status)).length} cleared overall
              </p>
            </div>
            <FileSpreadsheet className="h-5 w-5 text-[var(--app-ink-muted)]" />
          </div>
          <button
            type="button"
            onClick={exportLocators}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
          >
            <Download className="h-3.5 w-3.5" />
            Export Locator Slips CSV
          </button>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
          <div className="flex items-start justify-between">
            <div>
              <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
                <Clock3 className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
                Monthly DTR Attendance Summary
              </h4>
              <p className="mt-1 text-xs text-[var(--app-ink-muted)] tabular-nums">
                {dtrOverview
                  ? `${MONTH_NAMES[dtrOverview.month - 1]} ${dtrOverview.year} · ${dtrOverview.rows.length} staff`
                  : 'Open Monthly DTR or click below to load summary'}
              </p>
            </div>
            <FileSpreadsheet className="h-5 w-5 text-[var(--app-ink-muted)]" />
          </div>
          <button
            type="button"
            onClick={exportDtr}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
          >
            <Download className="h-3.5 w-3.5" />
            {dtrOverview ? 'Export Monthly DTR CSV' : 'Load DTR Summary'}
          </button>
        </div>
      </div>
    </div>
  );
}
