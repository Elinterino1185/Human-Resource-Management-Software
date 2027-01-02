import { useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  CalendarClock,
  Clock3,
  Database,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  MapPin,
  Plane,
  Printer,
  Search,
} from 'lucide-react';
import type {
  ComputedEmployeeSummary,
  DtrAppSection,
  SchoolEmployee,
  SchoolSettings,
} from '../../types/dtr';
import type {
  Hr201Document,
  HrDocumentRequest,
  HrLeaveApplication,
  HrLocatorSlip,
  HrPersonnelRecord,
  HrProfileUpdateRequest,
  HrTravelAuthority,
} from '../../types/hr';
import { MONTH_NAMES } from '../../utils/dtrEngine';
import {
  compute201Completeness,
  isApprovedForOfficialForm,
  resolveOfficialSchoolName,
} from '../../utils/hrRules';
import { downloadCsvFile, formatIsoTodayLocal } from '../../utils/csvExport';
import { extractIpcrfPeriodKey } from '../../utils/ipcrfMeta';

interface HrReportsExportsViewProps {
  employees: SchoolEmployee[];
  summaries: ComputedEmployeeSummary[];
  settings: SchoolSettings;
  month: number;
  year: number;
  personnelRecords: HrPersonnelRecord[];
  documents: Hr201Document[];
  leaveApplications: HrLeaveApplication[];
  travelAuthorities: HrTravelAuthority[];
  locatorSlips: HrLocatorSlip[];
  docRequests: HrDocumentRequest[];
  profileUpdates: HrProfileUpdateRequest[];
  onNavigate: (section: DtrAppSection) => void;
  onExportAllReportsPdf: () => void;
  onExportAllReportsExcel: () => void;
  onExportForm7AndMpwrs: () => void;
  onExportWorkbook: () => void;
  onDownloadDataSetTemplate: () => void;
  onDownloadSqliteDb: () => void;
  onToast: (message: string) => void;
}

export function HrReportsExportsView({
  employees,
  summaries,
  settings,
  month,
  year,
  personnelRecords,
  documents,
  leaveApplications,
  travelAuthorities,
  locatorSlips,
  docRequests,
  profileUpdates,
  onNavigate,
  onExportAllReportsPdf,
  onExportAllReportsExcel,
  onExportForm7AndMpwrs,
  onExportWorkbook,
  onDownloadDataSetTemplate,
  onDownloadSqliteDb,
  onToast,
}: HrReportsExportsViewProps) {
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [query, setQuery] = useState('');

  const periodLabel = `${MONTH_NAMES[month - 1]} ${year}`;
  const periodSlug = `${year}-${String(month).padStart(2, '0')}`;
  const todaySlug = formatIsoTodayLocal();
  const schoolName = resolveOfficialSchoolName(settings.schoolName);

  const deptOptions = useMemo(() => {
    const set = new Set<string>(['JHS', 'SHS', 'NTP']);
    for (const e of employees) {
      if (e.department?.trim()) set.add(e.department.trim());
    }
    for (const p of personnelRecords) {
      if (p.department?.trim()) set.add(p.department.trim());
    }
    return Array.from(set).sort();
  }, [employees, personnelRecords]);

  const normalizedQuery = query.trim().toLowerCase();

  const matchesCommon = (
    item: { department?: string; employeeName?: string; fullName?: string; controlNo?: string; empNo?: string },
    extraText = ''
  ) => {
    const dept = (item.department || '').trim();
    if (deptFilter !== 'ALL' && dept !== deptFilter) return false;
    if (!normalizedQuery) return true;
    const hay = `${item.employeeName || ''} ${item.fullName || ''} ${item.controlNo || ''} ${
      item.empNo || ''
    } ${extraText}`.toLowerCase();
    return hay.includes(normalizedQuery);
  };

  const filteredLeaves = useMemo(
    () =>
      leaveApplications.filter(
        (l) =>
          (statusFilter === 'ALL' || l.status === statusFilter) &&
          matchesCommon(l, `${l.leaveTypeLabel} ${l.reason || ''}`)
      ),
    [leaveApplications, statusFilter, deptFilter, normalizedQuery]
  );

  const filteredTravels = useMemo(
    () =>
      travelAuthorities.filter(
        (t) =>
          (statusFilter === 'ALL' || t.status === statusFilter) &&
          matchesCommon(t, `${t.destination} ${t.purpose}`)
      ),
    [travelAuthorities, statusFilter, deptFilter, normalizedQuery]
  );

  const filteredLocators = useMemo(
    () =>
      locatorSlips.filter(
        (l) =>
          (statusFilter === 'ALL' || l.status === statusFilter) &&
          matchesCommon(l, `${l.destination} ${l.purpose}`)
      ),
    [locatorSlips, statusFilter, deptFilter, normalizedQuery]
  );

  const docsByEmp = useMemo(() => {
    const map = new Map<string, Hr201Document[]>();
    for (const d of documents) {
      const list = map.get(d.employeeKey) || [];
      list.push(d);
      map.set(d.employeeKey, list);
    }
    return map;
  }, [documents]);

  const mergedPersonnel = useMemo(() => {
    const map = new Map<
      string,
      {
        employeeKey: string;
        empNo: string;
        fullName: string;
        department: string;
        positionTitle: string;
        salaryGrade: string;
        gender: string;
        civilStatus: string;
        isSoloParent: boolean;
        employmentStatus: string;
        dateOfOriginalAppointment: string;
        dateOfLastPromotion: string;
        prcLicenseNo: string;
        prcExpiryDate: string;
        email: string;
        mobileNumber: string;
      }
    >();

    for (const e of employees) {
      map.set(e.id, {
        employeeKey: e.id,
        empNo: e.empNo || '',
        fullName: e.name,
        department: e.department || 'JHS',
        positionTitle: e.positionTitle || '',
        salaryGrade: '',
        gender: e.gender || 'unspecified',
        civilStatus: e.civilStatus || 'unspecified',
        isSoloParent: Boolean(e.isSoloParent),
        employmentStatus: e.status || 'Permanent',
        dateOfOriginalAppointment: '',
        dateOfLastPromotion: '',
        prcLicenseNo: '',
        prcExpiryDate: '',
        email: e.email || '',
        mobileNumber: '',
      });
    }

    for (const p of personnelRecords) {
      const existing = map.get(p.employeeKey);
      map.set(p.employeeKey, {
        employeeKey: p.employeeKey,
        empNo: p.empNo || existing?.empNo || '',
        fullName: p.fullName || existing?.fullName || '',
        department: p.department || existing?.department || 'JHS',
        positionTitle: p.positionTitle || existing?.positionTitle || '',
        salaryGrade: p.salaryGrade || '',
        gender: p.gender || existing?.gender || 'unspecified',
        civilStatus: p.civilStatus || existing?.civilStatus || 'unspecified',
        isSoloParent: p.isSoloParent ?? existing?.isSoloParent ?? false,
        employmentStatus: p.employmentStatus || existing?.employmentStatus || 'Permanent',
        dateOfOriginalAppointment: p.dateOfOriginalAppointment || '',
        dateOfLastPromotion: p.dateOfLastPromotion || '',
        prcLicenseNo: p.prcLicenseNo || '',
        prcExpiryDate: p.prcExpiryDate || '',
        email: p.email || existing?.email || '',
        mobileNumber: p.mobileNumber || '',
      });
    }

    return Array.from(map.values())
      .filter((row) => matchesCommon(row, `${row.positionTitle} ${row.salaryGrade}`))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [employees, personnelRecords, deptFilter, normalizedQuery]);

  const deptByEmpKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of mergedPersonnel) {
      map.set(row.employeeKey, row.department);
    }
    return map;
  }, [mergedPersonnel]);

  const filteredIpcrfDocs = useMemo(
    () =>
      documents.filter((d) => {
        if (d.category !== 'ipcrf') return false;
        const dept = deptByEmpKey.get(d.employeeKey) || '';
        return matchesCommon(
          { employeeName: d.employeeName, department: dept },
          `${d.documentTitle} ${d.documentNumber} ${d.remarks || ''}`
        );
      }),
    [documents, deptByEmpKey, deptFilter, normalizedQuery]
  );

  const combinedRequestsCount = useMemo(() => {
    const docsCount = docRequests.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      return matchesCommon(r, `${r.docType} ${r.purpose}`);
    }).length;
    const updCount = profileUpdates.filter((u) => {
      if (statusFilter !== 'ALL' && u.status !== statusFilter) return false;
      const dept = deptByEmpKey.get(u.employeeKey) || '';
      return matchesCommon(
        { employeeName: u.employeeName, empNo: u.empNo, controlNo: u.controlNo, department: dept },
        `${u.fieldLabel} ${u.newValue}`
      );
    }).length;
    return docsCount + updCount;
  }, [docRequests, profileUpdates, statusFilter, deptFilter, normalizedQuery, deptByEmpKey]);

  const filteredSummaries = useMemo(
    () =>
      summaries.filter((s) =>
        matchesCommon(
          {
            employeeName: s.employee.name,
            empNo: s.employee.empNo,
            department: s.employee.department,
          },
          s.employee.positionTitle
        )
      ),
    [summaries, deptFilter, normalizedQuery]
  );

  const exportLeavesCsv = () => {
    downloadCsvFile(
      `Leave_Register_${todaySlug}.csv`,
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
      filteredLeaves.map((l) => [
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
    onToast(`Exported ${filteredLeaves.length} leave record(s) to CSV.`);
  };

  const exportTravelsCsv = () => {
    downloadCsvFile(
      `Travel_Authority_Register_${todaySlug}.csv`,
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
      filteredTravels.map((t) => [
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
    onToast(`Exported ${filteredTravels.length} travel record(s) to CSV.`);
  };

  const exportLocatorsCsv = () => {
    downloadCsvFile(
      `Locator_Slip_Register_${todaySlug}.csv`,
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
      filteredLocators.map((loc) => [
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
    onToast(`Exported ${filteredLocators.length} locator slip record(s) to CSV.`);
  };

  const exportPersonnel201Csv = () => {
    downloadCsvFile(
      `Personnel_201_Roster_${todaySlug}.csv`,
      [
        'Emp No.',
        'Employee Name',
        'Department',
        'Position',
        'Salary Grade',
        'Sex',
        'Civil Status',
        'Solo Parent',
        'Employment Status',
        'Original Appointment',
        'Last Promotion',
        'PRC License No.',
        'PRC Expiry',
        '201 Files',
        '201 Readiness (%)',
        'IPCRF Count',
        'Verified IPCRF',
        'Email',
        'Mobile',
      ],
      mergedPersonnel.map((p) => {
        const docs = docsByEmp.get(p.employeeKey) || [];
        const comp = compute201Completeness(docs);
        const ipcrfs = docs.filter((d) => d.category === 'ipcrf');
        const verifiedIpcrfs = ipcrfs.filter((d) => d.verificationStatus === 'Verified');
        return [
          p.empNo,
          p.fullName,
          p.department,
          p.positionTitle,
          p.salaryGrade,
          p.gender,
          p.civilStatus,
          p.isSoloParent ? 'Yes' : 'No',
          p.employmentStatus,
          p.dateOfOriginalAppointment,
          p.dateOfLastPromotion,
          p.prcLicenseNo,
          p.prcExpiryDate,
          docs.length,
          comp.percentage,
          ipcrfs.length,
          verifiedIpcrfs.length,
          p.email,
          p.mobileNumber,
        ];
      })
    );
    onToast(`Exported ${mergedPersonnel.length} personnel 201 record(s) to CSV.`);
  };

  const exportIpcrfCsv = () => {
    downloadCsvFile(
      `IPCRF_Archive_Register_${todaySlug}.csv`,
      [
        'Employee Name',
        'Department',
        'Period / School Year',
        'Document Title',
        'Date Reviewed',
        'Verification Status',
        'Uploaded By',
        'Remarks',
      ],
      filteredIpcrfDocs.map((d) => [
        d.employeeName,
        deptByEmpKey.get(d.employeeKey) || '',
        extractIpcrfPeriodKey(d) || d.documentNumber || '',
        d.documentTitle,
        d.dateIssued || '',
        d.verificationStatus,
        d.uploadedBy || '',
        d.remarks || '',
      ])
    );
    onToast(`Exported ${filteredIpcrfDocs.length} IPCRF record(s) to CSV.`);
  };

  const exportDocRequestsCsv = () => {
    const reqRows = docRequests
      .filter(
        (r) =>
          (statusFilter === 'ALL' || r.status === statusFilter) &&
          matchesCommon(r, `${r.docType} ${r.purpose}`)
      )
      .map((r) => [
        r.controlNo,
        'Document Request',
        r.employeeName,
        r.department,
        r.docType,
        r.purpose,
        r.createdAt.slice(0, 10),
        r.status,
        r.hrRemarks || '',
      ]);

    const updRows = profileUpdates
      .filter((u) => {
        if (statusFilter !== 'ALL' && u.status !== statusFilter) return false;
        const dept = deptByEmpKey.get(u.employeeKey) || '';
        return matchesCommon(
          { employeeName: u.employeeName, empNo: u.empNo, controlNo: u.controlNo, department: dept },
          `${u.fieldLabel} ${u.newValue}`
        );
      })
      .map((u) => [
        u.controlNo,
        '201 Profile Update',
        u.employeeName,
        deptByEmpKey.get(u.employeeKey) || '',
        u.fieldLabel,
        `${u.currentValue || '—'} → ${u.newValue}`,
        u.createdAt.slice(0, 10),
        u.status,
        u.reviewerRemarks || '',
      ]);

    const rows = [...reqRows, ...updRows];
    downloadCsvFile(
      `HR_Requests_And_Updates_${todaySlug}.csv`,
      [
        'Control No.',
        'Category',
        'Employee Name',
        'Department',
        'Type / Field',
        'Details / Requested Value',
        'Date Filed',
        'Status',
        'Remarks',
      ],
      rows
    );
    onToast(`Exported ${rows.length} HR request/update record(s) to CSV.`);
  };

  const exportMonthlyDtrCsv = () => {
    downloadCsvFile(
      `DTR_Summary_${periodSlug}.csv`,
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
        'Form 7 Total (Dy/Hr/Mi)',
        'Est. Deduction (PHP)',
        'Uploaded DTR File',
      ],
      filteredSummaries.map((s) => {
        const presentDays = s.days.filter(
          (d) =>
            d.status === 'full_present' ||
            d.status === 'late_or_ut' ||
            d.status === 'half_day_absent'
        ).length;
        return [
          s.employee.name,
          s.employee.empNo,
          s.employee.department,
          s.employee.positionTitle,
          presentDays,
          s.totalAbsentDaysCount,
          s.totalLateMins,
          s.totalUtMins,
          s.incompleteDates.length,
          s.form7DyHrMi,
          s.estimatedSalaryDeduction.toFixed(2),
          s.sourceFileName ? 'Yes' : 'No',
        ];
      })
    );
    onToast(`Exported ${filteredSummaries.length} monthly DTR summary row(s) to CSV.`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--app-border)] pb-5 xl:flex-row xl:items-end">
        <div className="space-y-1">
          <div className="text-xs font-medium text-[var(--app-ink-muted)]">
            {schoolName} · Human Resources &amp; Payroll
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-[var(--app-ink)]">
            Reports &amp; Exports
          </h2>
          <p className="max-w-2xl text-sm text-[var(--app-ink-secondary)]">
            Export CSV registers for Leaves, Travels, Locators, 201 Compliance, IPCRF, and Monthly DTR summaries, or generate official Form 7, MPWRS, and Transmittal packages.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-ink)] transition-colors hover:border-teal-600/60 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5 text-[var(--app-ink-muted)]" />
            Print Summary
          </button>
          <button
            type="button"
            onClick={onExportAllReportsPdf}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-ink)] transition-colors hover:border-teal-600/60 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-rose-700 dark:text-[#e58c94]" />
            All Reports PDF
          </button>
          <button
            type="button"
            onClick={onExportAllReportsExcel}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-[#f3faf7] transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            All Reports Excel
          </button>
        </div>
      </div>

      {/* Filter Strip */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-3 sm:flex-row sm:items-center print:hidden">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-[var(--app-ink-secondary)]">Filters:</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter filing status"
            className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs text-[var(--app-ink)] focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            <option value="Approved">Approved Only</option>
            <option value="Pending">Pending Only</option>
            <option value="Endorsed">Endorsed Only</option>
            <option value="Disapproved">Disapproved Only</option>
            <option value="Cancelled">Cancelled Only</option>
          </select>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filter department"
            className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs text-[var(--app-ink)] focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">All Departments</option>
            {deptOptions.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-ink-muted)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter name, ID, tracking no..."
            className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 pr-3 pl-8 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none"
          />
        </div>
      </div>

      {/* Section 1: HR Registers & Compliance CSV Exports */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
            <BarChart3 className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
            HR Registers &amp; 201 Compliance Exports (CSV)
          </h3>
          <span className="text-[11px] text-[var(--app-ink-muted)]">
            Excel-safe UTF-8 CSV exports respect active filters above
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {/* Leaves Register */}
          <div className="flex flex-col justify-between rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
                  <CalendarClock className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
                  Leave Applications Register
                </h4>
                <p className="mt-1 text-xs text-[var(--app-ink-muted)] tabular-nums">
                  {filteredLeaves.length} record(s) match filter ·{' '}
                  {leaveApplications.filter((l) => l.status === 'Approved').length} approved overall
                </p>
              </div>
              <FileSpreadsheet className="h-5 w-5 shrink-0 text-[var(--app-ink-muted)]" />
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--app-border)] pt-3 print:hidden">
              <button
                type="button"
                onClick={exportLeavesCsv}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
              >
                <Download className="h-3.5 w-3.5" />
                Export Leaves CSV
              </button>
              <button
                type="button"
                onClick={() => onNavigate('hr-leave')}
                className="text-xs font-medium text-teal-700 hover:underline dark:text-[#7fd4b8]"
              >
                Open Leaves
              </button>
            </div>
          </div>

          {/* Travel Register */}
          <div className="flex flex-col justify-between rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
                  <Plane className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
                  Authority to Travel Register
                </h4>
                <p className="mt-1 text-xs text-[var(--app-ink-muted)] tabular-nums">
                  {filteredTravels.length} record(s) match filter ·{' '}
                  {travelAuthorities.filter((t) => isApprovedForOfficialForm(t.status)).length} cleared overall
                </p>
              </div>
              <FileSpreadsheet className="h-5 w-5 shrink-0 text-[var(--app-ink-muted)]" />
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--app-border)] pt-3 print:hidden">
              <button
                type="button"
                onClick={exportTravelsCsv}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
              >
                <Download className="h-3.5 w-3.5" />
                Export Travels CSV
              </button>
              <button
                type="button"
                onClick={() => onNavigate('hr-travel')}
                className="text-xs font-medium text-teal-700 hover:underline dark:text-[#7fd4b8]"
              >
                Open Travels
              </button>
            </div>
          </div>

          {/* Locator Slips Register */}
          <div className="flex flex-col justify-between rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
                  <MapPin className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
                  Locator Slips Register
                </h4>
                <p className="mt-1 text-xs text-[var(--app-ink-muted)] tabular-nums">
                  {filteredLocators.length} record(s) match filter ·{' '}
                  {locatorSlips.filter((l) => isApprovedForOfficialForm(l.status)).length} cleared overall
                </p>
              </div>
              <FileSpreadsheet className="h-5 w-5 shrink-0 text-[var(--app-ink-muted)]" />
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--app-border)] pt-3 print:hidden">
              <button
                type="button"
                onClick={exportLocatorsCsv}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
              >
                <Download className="h-3.5 w-3.5" />
                Export Locators CSV
              </button>
              <button
                type="button"
                onClick={() => onNavigate('hr-locator')}
                className="text-xs font-medium text-teal-700 hover:underline dark:text-[#7fd4b8]"
              >
                Open Locators
              </button>
            </div>
          </div>

          {/* Personnel & 201 Compliance Register */}
          <div className="flex flex-col justify-between rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
                  <FolderOpen className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
                  Personnel &amp; 201 Compliance Roster
                </h4>
                <p className="mt-1 text-xs text-[var(--app-ink-muted)] tabular-nums">
                  {mergedPersonnel.length} staff member(s) · includes sex, civil status, PRC &amp; 201 readiness
                </p>
              </div>
              <FileSpreadsheet className="h-5 w-5 shrink-0 text-[var(--app-ink-muted)]" />
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--app-border)] pt-3 print:hidden">
              <button
                type="button"
                onClick={exportPersonnel201Csv}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
              >
                <Download className="h-3.5 w-3.5" />
                Export Personnel CSV
              </button>
              <button
                type="button"
                onClick={() => onNavigate('hr-personnel')}
                className="text-xs font-medium text-teal-700 hover:underline dark:text-[#7fd4b8]"
              >
                Open 201 Files
              </button>
            </div>
          </div>

          {/* IPCRF Register */}
          <div className="flex flex-col justify-between rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
                  <Award className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
                  IPCRF Rating Archive Register
                </h4>
                <p className="mt-1 text-xs text-[var(--app-ink-muted)] tabular-nums">
                  {filteredIpcrfDocs.length} IPCRF record(s) ·{' '}
                  {filteredIpcrfDocs.filter((d) => d.verificationStatus === 'Verified').length} verified
                </p>
              </div>
              <FileSpreadsheet className="h-5 w-5 shrink-0 text-[var(--app-ink-muted)]" />
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--app-border)] pt-3 print:hidden">
              <button
                type="button"
                onClick={exportIpcrfCsv}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
              >
                <Download className="h-3.5 w-3.5" />
                Export IPCRF CSV
              </button>
              <button
                type="button"
                onClick={() => onNavigate('hr-ipcrf')}
                className="text-xs font-medium text-teal-700 hover:underline dark:text-[#7fd4b8]"
              >
                Open IPCRF
              </button>
            </div>
          </div>

          {/* Doc Requests & Profile Updates Register */}
          <div className="flex flex-col justify-between rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
                  <FileCheck2 className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
                  Doc Requests &amp; 201 Updates
                </h4>
                <p className="mt-1 text-xs text-[var(--app-ink-muted)] tabular-nums">
                  {combinedRequestsCount} request(s) match filter (COE, Service Record &amp; corrections)
                </p>
              </div>
              <FileSpreadsheet className="h-5 w-5 shrink-0 text-[var(--app-ink-muted)]" />
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--app-border)] pt-3 print:hidden">
              <button
                type="button"
                onClick={exportDocRequestsCsv}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
              >
                <Download className="h-3.5 w-3.5" />
                Export Requests CSV
              </button>
              <button
                type="button"
                onClick={() => onNavigate('hr-requests')}
                className="text-xs font-medium text-teal-700 hover:underline dark:text-[#7fd4b8]"
              >
                Open Requests
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Section 2: DTR Attendance Summary & Official Payroll Packages */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
            <Clock3 className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
            DTR Attendance &amp; Official Payroll Packages ({periodLabel})
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Monthly DTR Attendance CSV */}
          <div className="flex flex-col justify-between rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-[var(--app-ink)]">
                  Monthly DTR Attendance Summary (CSV)
                </h4>
                <p className="mt-1 text-xs text-[var(--app-ink-muted)] tabular-nums">
                  {periodLabel} · {filteredSummaries.length} staff member(s) matching filters · includes Present/Absent days, Late/Undertime, Form 7 Dy/Hr/Mi &amp; Estimated Deduction
                </p>
              </div>
              <Clock3 className="h-5 w-5 shrink-0 text-[var(--app-ink-muted)]" />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--app-border)] pt-3 print:hidden">
              <button
                type="button"
                onClick={exportMonthlyDtrCsv}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
              >
                <Download className="h-3.5 w-3.5" />
                Export Monthly DTR CSV
              </button>
              <button
                type="button"
                onClick={() => onNavigate('worksheets')}
                className="rounded-lg border border-[var(--app-border)] px-3 py-1.5 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/50"
              >
                Open Worksheets
              </button>
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="rounded-lg border border-[var(--app-border)] px-3 py-1.5 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/50"
              >
                DTR Dashboard
              </button>
            </div>
          </div>

          {/* Official Payroll / DataSet / Backup Packages */}
          <div className="flex flex-col justify-between rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
            <div>
              <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
                <Database className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
                Official DepEd Payroll Reports, Template &amp; Backup
              </h4>
              <p className="mt-1 text-xs text-[var(--app-ink-muted)]">
                One-click generation for {periodLabel} Form 7, MPWRS, JHS/SHS Transmittals, Staff DataSet Template, and full database backup.
              </p>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--app-border)] pt-3 print:hidden">
              <button
                type="button"
                onClick={onExportAllReportsPdf}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/60"
              >
                <FileText className="h-3.5 w-3.5 text-rose-700 dark:text-[#e58c94]" />
                All Reports PDF
              </button>
              <button
                type="button"
                onClick={onExportAllReportsExcel}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/60"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                All Reports Excel
              </button>
              <button
                type="button"
                onClick={onExportForm7AndMpwrs}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/60"
              >
                <Download className="h-3.5 w-3.5 text-[var(--app-ink-muted)]" />
                Form 7 &amp; MPWRS
              </button>
              <button
                type="button"
                onClick={onExportWorkbook}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/60"
              >
                <Download className="h-3.5 w-3.5 text-[var(--app-ink-muted)]" />
                Full Workbook
              </button>
              <button
                type="button"
                onClick={onDownloadDataSetTemplate}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/60"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--app-ink-muted)]" />
                DataSet Template
              </button>
              <button
                type="button"
                onClick={onDownloadSqliteDb}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/60"
              >
                <Database className="h-3.5 w-3.5 text-[var(--app-ink-muted)]" />
                SQLite Backup (.db)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
