import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Calendar,
  CalendarClock,
  CheckCircle2,
  CloudDownload,
  Download,
  FileCheck2,
  FilePlus2,
  FileSpreadsheet,
  FolderOpen,
  Megaphone,
  Pencil,
  Plane,
  UserPlus,
  Users,
} from 'lucide-react';
import { FileDropzone } from '../ui/FileDropzone';
import type { DtrAppSection, SchoolEmployee, SchoolSettings } from '../../types/dtr';
import type {
  Hr201Document,
  HrDocumentRequest,
  HrLeaveApplication,
  HrLocatorSlip,
  HrPersonnelRecord,
  HrProfileUpdateRequest,
  HrSchoolMemoItem,
  HrTravelAuthority,
} from '../../types/hr';
import {
  compute201Completeness,
  daysUntilDate,
  formatShortDateRange,
  getStatusLabelClass,
} from '../../utils/hrRules';

interface HrOverviewViewProps {
  employees: SchoolEmployee[];
  settings: SchoolSettings;
  personnelRecords: HrPersonnelRecord[];
  documents: Hr201Document[];
  leaveApplications: HrLeaveApplication[];
  travelAuthorities: HrTravelAuthority[];
  locatorSlips?: HrLocatorSlip[];
  docRequests?: HrDocumentRequest[];
  profileUpdates?: HrProfileUpdateRequest[];
  schoolMemos?: HrSchoolMemoItem[];
  loading: boolean;
  error: string | null;
  onNavigate: (section: DtrAppSection) => void;
  onRetry: () => void;
  onOpenSync?: () => void;
  onImportDataSet?: () => void;
  onImportDataSetFile?: (file: File) => void;
  onDownloadDataSetTemplate?: () => void;
}

export function HrOverviewView({
  employees,
  settings,
  personnelRecords,
  documents,
  leaveApplications,
  travelAuthorities,
  locatorSlips = [],
  docRequests = [],
  profileUpdates = [],
  schoolMemos = [],
  loading,
  error,
  onNavigate,
  onRetry,
  onOpenSync,
  onImportDataSet,
  onImportDataSetFile,
  onDownloadDataSetTemplate,
}: HrOverviewViewProps) {
  const [selectedDsFileName, setSelectedDsFileName] = useState<string>('');
  const handleDataSetFiles = (files: FileList) => {
    const file = files[0];
    if (!file) return;
    setSelectedDsFileName(file.name);
    if (onImportDataSetFile) {
      onImportDataSetFile(file);
    } else if (onImportDataSet) {
      onImportDataSet();
    }
  };
  const stats = useMemo(() => {
    const knownKeys = new Set<string>([
      ...employees.map((e) => e.id),
      ...personnelRecords.map((p) => p.employeeKey),
    ]);
    const totalPersonnel = knownKeys.size;

    const docsByEmp = new Map<string, Hr201Document[]>();
    for (const d of documents) {
      const list = docsByEmp.get(d.employeeKey) || [];
      list.push(d);
      docsByEmp.set(d.employeeKey, list);
    }

    let complete201 = 0;
    let totalPct = 0;
    for (const key of knownKeys) {
      const c = compute201Completeness(docsByEmp.get(key) || []);
      totalPct += c.percentage;
      if (c.percentage === 100) complete201 += 1;
    }
    const avg201Pct = totalPersonnel > 0 ? Math.round(totalPct / totalPersonnel) : 0;

    const pendingLeaves = leaveApplications.filter(
      (l) => l.status === 'Pending' || l.status === 'Endorsed'
    );
    const pendingTravels = travelAuthorities.filter(
      (t) => t.status === 'Pending' || t.status === 'Endorsed'
    );

    const verifiedDocs = documents.filter((d) => d.verificationStatus === 'Verified').length;

    const expiringAlerts: { key: string; name: string; label: string; date: string; days: number }[] = [];
    for (const p of personnelRecords) {
      if (p.prcExpiryDate) {
        const d = daysUntilDate(p.prcExpiryDate);
        if (d !== null && d <= 90) {
          expiringAlerts.push({
            key: `prc-${p.employeeKey}`,
            name: p.fullName,
            label: d < 0 ? 'PRC License expired' : 'PRC License expiring',
            date: p.prcExpiryDate,
            days: d,
          });
        }
      }
    }
    for (const doc of documents) {
      if (doc.expiryDate) {
        const d = daysUntilDate(doc.expiryDate);
        if (d !== null && d <= 60) {
          expiringAlerts.push({
            key: `doc-${doc.id}`,
            name: doc.employeeName,
            label: d < 0 ? `${doc.documentTitle} expired` : `${doc.documentTitle} expiring`,
            date: doc.expiryDate,
            days: d,
          });
        }
      }
    }
    const missing201Employees = Array.from(knownKeys).filter(
      (key) => compute201Completeness(docsByEmp.get(key) || []).percentage < 100
    ).length;

    // Loyalty Awards (10, 15, 20, 25, 30, 35, 40 yrs from original appointment)
    const today = new Date();
    const loyaltyMilestones: { key: string; name: string; label: string; date: string; days: number }[] = [];
    for (const p of personnelRecords) {
      if (p.dateOfOriginalAppointment) {
        const appt = new Date(`${p.dateOfOriginalAppointment}T00:00:00`);
        if (!Number.isNaN(appt.getTime())) {
          for (const yrs of [10, 15, 20, 25, 30, 35, 40]) {
            const milestone = new Date(appt.getFullYear() + yrs, appt.getMonth(), appt.getDate());
            const diffDays = Math.round((milestone.getTime() - today.getTime()) / 86_400_000);
            if (diffDays >= -30 && diffDays <= 120) {
              loyaltyMilestones.push({
                key: `loyalty-${p.employeeKey}-${yrs}`,
                name: p.fullName,
                label: `${yrs}-year Loyalty Award`,
                date: milestone.toISOString().slice(0, 10),
                days: diffDays,
              });
            }
          }
        }
      }
      // Step Increment eligibility (every 3 years from last promotion or original appointment)
      const baseDateStr = p.dateOfLastPromotion || p.dateOfOriginalAppointment;
      if (baseDateStr) {
        const base = new Date(`${baseDateStr}T00:00:00`);
        if (!Number.isNaN(base.getTime())) {
          const nextDue = new Date(base.getFullYear() + 3, base.getMonth(), base.getDate());
          const diffDays = Math.round((nextDue.getTime() - today.getTime()) / 86_400_000);
          if (diffDays >= -60 && diffDays <= 90) {
            loyaltyMilestones.push({
              key: `step-${p.employeeKey}`,
              name: p.fullName,
              label: `Step Increment due (${p.stepIncrement || 'Step 1'})`,
              date: nextDue.toISOString().slice(0, 10),
              days: diffDays,
            });
          }
        }
      }
    }

    const combinedAlerts = [...expiringAlerts, ...loyaltyMilestones].sort((a, b) => a.days - b.days);

    return {
      totalPersonnel,
      complete201,
      missing201Employees,
      avg201Pct,
      verifiedDocs,
      totalDocs: documents.length,
      pendingLeaves,
      pendingTravels,
      expiringAlerts: combinedAlerts.slice(0, 8),
    };
  }, [employees, personnelRecords, documents, leaveApplications, travelAuthorities]);

  const recentFilings = useMemo(() => {
    const items: {
      id: string;
      kind: 'Leave' | 'Travel';
      controlNo: string;
      name: string;
      detail: string;
      dateRange: string;
      status: string;
      createdAt: string;
      target: DtrAppSection;
    }[] = [
      ...leaveApplications.map((l) => ({
        id: `leave-${l.id}`,
        kind: 'Leave' as const,
        controlNo: l.controlNo,
        name: l.employeeName,
        detail: `${l.leaveTypeLabel} · ${l.workingDays} day${l.workingDays === 1 ? '' : 's'}`,
        dateRange: formatShortDateRange(l.startDate, l.endDate),
        status: l.status,
        createdAt: l.createdAt,
        target: 'hr-leave' as DtrAppSection,
      })),
      ...travelAuthorities.map((t) => ({
        id: `travel-${t.id}`,
        kind: 'Travel' as const,
        controlNo: t.controlNo,
        name: t.employeeName,
        detail: `${t.destination} · ${t.travelScope}`,
        dateRange: formatShortDateRange(t.startDate, t.endDate),
        status: t.status,
        createdAt: t.createdAt,
        target: 'hr-travel' as DtrAppSection,
      })),
    ];
    return items
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 8);
  }, [leaveApplications, travelAuthorities]);

  return (
    <div className="space-y-6">
      {/* Header Band */}
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--app-border)] pb-5 xl:flex-row xl:items-end">
        <div className="space-y-1">
          <div className="text-xs font-medium text-[var(--app-ink-muted)]">
            {settings.schoolName || 'School HR Office'} · Human Resource Management
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-[var(--app-ink)]">
            HR Overview
          </h2>
          <p className="max-w-xl text-sm text-[var(--app-ink-secondary)]">
            Central hub for personnel records, Employee 201 Files, CSC leave applications, and authority to travel requests.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('dataset')}
            title="View and edit employee basic data, schedules, classification, and plantilla fields"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-ink)] transition-colors hover:border-teal-600/60 whitespace-nowrap"
          >
            <Pencil className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
            Edit DataSet
          </button>
          {onOpenSync && (
            <button
              type="button"
              onClick={onOpenSync}
              title="Optional: pull employee 201 files, leaves, and travel requests from a hosted website portal"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-ink)] transition-colors hover:border-teal-600/60 whitespace-nowrap"
            >
              <CloudDownload className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
              Cloud Sync
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('hr-reports')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-ink)] transition-colors hover:border-teal-600/60 whitespace-nowrap"
          >
            <BarChart3 className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
            Reports &amp; Exports
          </button>
          <button
            type="button"
            onClick={() => onNavigate('hr-leave')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-ink)] transition-colors hover:border-teal-600/60 whitespace-nowrap"
          >
            <FilePlus2 className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
            File Leave
          </button>
          <button
            type="button"
            onClick={() => onNavigate('hr-travel')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-[#f3faf7] transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap"
          >
            <Plane className="h-3.5 w-3.5" />
            New Travel Request
          </button>
        </div>
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </span>
          <button
            type="button"
            onClick={onRetry}
            className="rounded-md border border-rose-300 px-2.5 py-1 font-semibold hover:bg-rose-100 dark:border-rose-800 dark:hover:bg-rose-900/40"
          >
            Retry
          </button>
        </div>
      )}

      {(onImportDataSetFile || onImportDataSet) && (
        <div
          className={`rounded-xl border px-4 py-3.5 ${
            !loading && stats.totalPersonnel === 0
              ? 'border-teal-700/25 bg-teal-50/55 dark:border-teal-500/30 dark:bg-teal-950/30'
              : 'border-[var(--app-border)] bg-[var(--app-surface)]'
          }`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <FileDropzone
                compact
                accept=".xlsx,.xlsm,.xls,.csv"
                fileName={selectedDsFileName || undefined}
                onClear={selectedDsFileName ? () => setSelectedDsFileName('') : undefined}
                onFilesSelected={handleDataSetFiles}
                icon={<FileSpreadsheet className="h-4 w-4" />}
                title={
                  !loading && stats.totalPersonnel === 0
                    ? 'Drop Employees DataSet Excel here to get started'
                    : 'Upload DataSet Excel (.xlsx, .xls, .csv)'
                }
                subtitle="Drag and drop your filled template or click Browse to load/update basic employee data & 201 profiles"
              />
            </div>
            {(onDownloadDataSetTemplate || (!loading && stats.totalPersonnel === 0)) && (
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {onDownloadDataSetTemplate && (
                  <button
                    type="button"
                    onClick={onDownloadDataSetTemplate}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-xs font-semibold text-[var(--app-ink)] transition-colors hover:border-teal-600/60 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                    Template
                  </button>
                )}
                {!loading && stats.totalPersonnel === 0 && (
                  <button
                    type="button"
                    onClick={() => onNavigate('dataset')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-xs font-semibold text-[var(--app-ink)] transition-colors hover:border-teal-600/60 whitespace-nowrap"
                  >
                    <Pencil className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                    Edit Manually
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Full-Width 4-Column Metric Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('hr-personnel')}
          className="group rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 text-left transition-colors hover:border-teal-600/50"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[var(--app-ink-muted)]">
            <span>Personnel Roster</span>
            <Users className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
          </div>
          <div className="mt-3 font-mono text-2xl font-bold text-[var(--app-ink)] tabular-nums">
            {loading ? '—' : stats.totalPersonnel}
          </div>
          <div className="mt-1 text-xs text-[var(--app-ink-muted)]">
            {personnelRecords.length} extended PDS profile{personnelRecords.length === 1 ? '' : 's'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('hr-personnel')}
          className="group rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 text-left transition-colors hover:border-teal-600/50"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[var(--app-ink-muted)]">
            <span>201 File Readiness</span>
            <FolderOpen className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
          </div>
          <div className="mt-3 font-mono text-2xl font-bold text-[var(--app-ink)] tabular-nums">
            {loading ? '—' : `${stats.avg201Pct}%`}
          </div>
          <div className="mt-1 text-xs text-[var(--app-ink-muted)] tabular-nums">
            {stats.verifiedDocs}/{stats.totalDocs} docs verified · {stats.complete201} complete
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('hr-leave')}
          className="group rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 text-left transition-colors hover:border-teal-600/50"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[var(--app-ink-muted)]">
            <span>Pending Leaves</span>
            <CalendarClock className="h-4 w-4 text-amber-700 dark:text-amber-300" />
          </div>
          <div className="mt-3 font-mono text-2xl font-bold text-[var(--app-ink)] tabular-nums">
            {loading ? '—' : stats.pendingLeaves.length}
          </div>
          <div className="mt-1 text-xs text-[var(--app-ink-muted)] tabular-nums">
            {leaveApplications.length} total filed · {leaveApplications.filter((l) => l.status === 'Approved').length} approved
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('hr-travel')}
          className="group rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 text-left transition-colors hover:border-teal-600/50"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[var(--app-ink-muted)]">
            <span>Pending Travel Orders</span>
            <Plane className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
          </div>
          <div className="mt-3 font-mono text-2xl font-bold text-[var(--app-ink)] tabular-nums">
            {loading ? '—' : stats.pendingTravels.length}
          </div>
          <div className="mt-1 text-xs text-[var(--app-ink-muted)] tabular-nums">
            {travelAuthorities.length} total filed · {travelAuthorities.filter((t) => t.status === 'Approved' || t.status === 'Completed').length} cleared
          </div>
        </button>
      </div>

      {/* Portal Service Queues Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('hr-requests')}
          className="flex items-center justify-between rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] px-5 py-3.5 text-left transition-colors hover:border-teal-600/50"
        >
          <div>
            <div className="text-xs font-medium text-[var(--app-ink-muted)]">Document Requests</div>
            <div className="mt-0.5 font-mono text-lg font-bold tabular-nums">
              {docRequests.filter((r) => r.status === 'Pending' || r.status === 'Processing').length} open
            </div>
          </div>
          <FileCheck2 className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
        </button>
        <button
          type="button"
          onClick={() => onNavigate('hr-requests')}
          className="flex items-center justify-between rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] px-5 py-3.5 text-left transition-colors hover:border-teal-600/50"
        >
          <div>
            <div className="text-xs font-medium text-[var(--app-ink-muted)]">201 Correction Queue</div>
            <div className="mt-0.5 font-mono text-lg font-bold tabular-nums">
              {profileUpdates.filter((u) => u.status === 'Pending').length} pending
            </div>
          </div>
          <Pencil className="h-4 w-4 text-amber-700 dark:text-amber-300" />
        </button>
        <button
          type="button"
          onClick={() => onNavigate('hr-memos')}
          className="flex items-center justify-between rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] px-5 py-3.5 text-left transition-colors hover:border-teal-600/50"
        >
          <div>
            <div className="text-xs font-medium text-[var(--app-ink-muted)]">School Memos</div>
            <div className="mt-0.5 font-mono text-lg font-bold tabular-nums">
              {schoolMemos.filter((m) => m.kind === 'memo').length} published
            </div>
          </div>
          <Megaphone className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
        </button>
        <button
          type="button"
          onClick={() => onNavigate('hr-calendars')}
          className="flex items-center justify-between rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] px-5 py-3.5 text-left transition-colors hover:border-teal-600/50"
        >
          <div>
            <div className="text-xs font-medium text-[var(--app-ink-muted)]">School Calendars</div>
            <div className="mt-0.5 font-mono text-lg font-bold tabular-nums">
              {schoolMemos.filter((m) => m.kind === 'calendar').length} published
            </div>
          </div>
          <Calendar className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
        </button>
      </div>

      {/* Main Two-Column Content */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Recent Leave & Travel Filings */}
        <section className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] lg:col-span-2">
          <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
            <div>
              <h3 className="text-sm font-semibold text-[var(--app-ink)]">
                Recent Leave &amp; Travel Filings
              </h3>
              <p className="text-xs text-[var(--app-ink-muted)]">
                Latest submissions awaiting review or already posted
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-medium">
              <button
                type="button"
                onClick={() => onNavigate('hr-leave')}
                className="text-teal-700 hover:underline dark:text-[#7fd4b8]"
              >
                All Leaves
              </button>
              <span className="text-[var(--app-border)]">·</span>
              <button
                type="button"
                onClick={() => onNavigate('hr-travel')}
                className="text-teal-700 hover:underline dark:text-[#7fd4b8]"
              >
                All Travel
              </button>
            </div>
          </div>

          {loading ? (
            <div className="space-y-3 p-5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-10 animate-pulse rounded-lg bg-[var(--app-surface-muted)]"
                />
              ))}
            </div>
          ) : recentFilings.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <p className="text-sm font-medium text-[var(--app-ink)]">
                No leave or travel filings recorded yet
              </p>
              <p className="mt-1 max-w-sm text-xs text-[var(--app-ink-muted)]">
                Start by filing a CSC Form 6 leave application or a DepEd Authority to Travel request.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('hr-leave')}
                  className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3 py-1.5 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/50"
                >
                  File First Leave
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('hr-travel')}
                  className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                >
                  Create Travel Request
                </button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Control No.</th>
                    <th className="px-4 py-2.5 font-medium">Personnel &amp; Details</th>
                    <th className="px-4 py-2.5 font-medium">Inclusive Dates</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-5 py-2.5 text-right font-medium">Open</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--app-border)]">
                  {recentFilings.map((item) => (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-[var(--app-surface-muted)]/40"
                    >
                      <td className="px-5 py-3 font-mono font-medium text-[var(--app-ink)] whitespace-nowrap tabular-nums">
                        {item.controlNo}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[var(--app-ink)]">{item.name}</div>
                        <div className="text-[var(--app-ink-muted)]">
                          {item.kind} · {item.detail}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[var(--app-ink-secondary)] whitespace-nowrap tabular-nums">
                        {item.dateRange}
                      </td>
                      <td className={`px-4 py-3 font-semibold whitespace-nowrap ${getStatusLabelClass(item.status)}`}>
                        {item.status}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => onNavigate(item.target)}
                          aria-label={`Open ${item.controlNo}`}
                          className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline dark:text-[#7fd4b8]"
                        >
                          View
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Compliance & Quick Actions Column */}
        <div className="space-y-6">
          <section className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
            <div className="flex items-center justify-between border-b border-[var(--app-border)] pb-3">
              <h3 className="text-sm font-semibold text-[var(--app-ink)]">
                Alerts, Step &amp; Loyalty Notices
              </h3>
              <span className="font-mono text-xs text-[var(--app-ink-muted)] tabular-nums">
                {stats.expiringAlerts.length}
              </span>
            </div>

            {stats.missing201Employees > 0 && (
              <div className="mt-3 rounded-lg border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-[11.5px] text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                <strong>{stats.missing201Employees}</strong> employee{stats.missing201Employees === 1 ? '' : 's'} still missing required 201 documents.
              </div>
            )}

            {stats.expiringAlerts.length === 0 ? (
              <div className="flex items-start gap-2.5 py-5 text-xs text-[var(--app-ink-muted)]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
                <span>No PRC renewals, 201 expiries, step increments, or loyalty awards due soon.</span>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--app-border)]">
                {stats.expiringAlerts.map((alert) => (
                  <li key={alert.key} className="py-3 text-xs">
                    <div className="font-semibold text-[var(--app-ink)]">{alert.name}</div>
                    <div className="mt-0.5 text-[var(--app-ink-secondary)]">
                      {alert.label} · {alert.date}
                    </div>
                    <div
                      className={`mt-0.5 font-mono font-medium tabular-nums ${
                        alert.days < 0
                          ? 'text-rose-700 dark:text-rose-300'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {alert.days < 0
                        ? `${Math.abs(alert.days)} day(s) ago / overdue`
                        : `${alert.days} day(s) remaining`}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
            <h3 className="border-b border-[var(--app-border)] pb-3 text-sm font-semibold text-[var(--app-ink)]">
              Quick HR Tasks
            </h3>
            <div className="mt-3 space-y-2">
              {onImportDataSet && (
                <button
                  type="button"
                  onClick={onImportDataSet}
                  className="flex w-full items-center justify-between rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 px-3.5 py-2.5 text-left text-xs font-medium text-[var(--app-ink)] transition-colors hover:border-teal-600/50"
                >
                  <span className="flex items-center gap-2">
                    <FileSpreadsheet className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                    Upload DataSet Excel (.xlsx)
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-[var(--app-ink-muted)]" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('dataset')}
                className="flex w-full items-center justify-between rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 px-3.5 py-2.5 text-left text-xs font-medium text-[var(--app-ink)] transition-colors hover:border-teal-600/50"
              >
                <span className="flex items-center gap-2">
                  <Pencil className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                  Edit Employee DataSet
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[var(--app-ink-muted)]" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('hr-personnel')}
                className="flex w-full items-center justify-between rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 px-3.5 py-2.5 text-left text-xs font-medium text-[var(--app-ink)] transition-colors hover:border-teal-600/50"
              >
                <span className="flex items-center gap-2">
                  <UserPlus className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                  Manage Personnel &amp; 201 Files
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[var(--app-ink-muted)]" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('hr-leave')}
                className="flex w-full items-center justify-between rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 px-3.5 py-2.5 text-left text-xs font-medium text-[var(--app-ink)] transition-colors hover:border-teal-600/50"
              >
                <span className="flex items-center gap-2">
                  <FilePlus2 className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                  Process CSC Form 6 Leaves
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[var(--app-ink-muted)]" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('hr-travel')}
                className="flex w-full items-center justify-between rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 px-3.5 py-2.5 text-left text-xs font-medium text-[var(--app-ink)] transition-colors hover:border-teal-600/50"
              >
                <span className="flex items-center gap-2">
                  <Plane className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                  Issue Authority to Travel
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[var(--app-ink-muted)]" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('hr-requests')}
                className="flex w-full items-center justify-between rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 px-3.5 py-2.5 text-left text-xs font-medium text-[var(--app-ink)] transition-colors hover:border-teal-600/50"
              >
                <span className="flex items-center gap-2">
                  <FileCheck2 className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                  Process Docs &amp; Publish Memos ({locatorSlips.length} locators)
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[var(--app-ink-muted)]" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('hr-reports')}
                className="flex w-full items-center justify-between rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 px-3.5 py-2.5 text-left text-xs font-medium text-[var(--app-ink)] transition-colors hover:border-teal-600/50"
              >
                <span className="flex items-center gap-2">
                  <BarChart3 className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                  HR Reports &amp; CSV Exports
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[var(--app-ink-muted)]" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="flex w-full items-center justify-between rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 px-3.5 py-2.5 text-left text-xs font-medium text-[var(--app-ink)] transition-colors hover:border-teal-600/50"
              >
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[var(--app-ink-muted)]" />
                  Open DTR &amp; Payroll Dashboard
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[var(--app-ink-muted)]" />
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
