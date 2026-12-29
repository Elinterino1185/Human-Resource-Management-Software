import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  Lock,
  LogOut,
  MapPin,
  Moon,
  Plane,
  Printer,
  RefreshCw,
  Search,
  Sun,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { AppThemeId, isDarkTheme, switchThemeMode } from '../../utils/themes';
import type {
  HrLeaveApplication,
  HrLocatorSlip,
  HrTravelAuthority,
  SchoolHeadDashboardPayload,
  SchoolHeadPendingItem,
  SchoolHeadSessionInfo,
} from '../../types/hr';
import {
  decideSchoolHeadRequest,
  fetchSchoolHeadDashboard,
  fetchSchoolHeadPending,
  logoutSchoolHead,
  subscribeSchoolHeadStream,
} from '../../utils/schoolHeadClient';
import {
  formatShortDateRange,
  getStatusLabelClass,
  hasOfficialTrackingNumber,
  isApprovedForOfficialForm,
  validateDecisionPayload,
} from '../../utils/hrRules';
import { OfficialHrFormsModal, OfficialHrFormRecord } from './OfficialHrFormsModal';
import { SchoolHeadApprovalPopup } from './SchoolHeadApprovalPopup';

interface SchoolHeadPortalViewProps {
  session: SchoolHeadSessionInfo;
  theme: AppThemeId;
  onChangeTheme: (theme: AppThemeId) => void;
  onSignedOut: () => void;
  onToast: (message: string) => void;
}

type SchoolHeadTab = 'queue' | 'leaves' | 'travels' | 'locators' | 'personnel';

export function SchoolHeadPortalView({
  session,
  theme,
  onChangeTheme,
  onSignedOut,
  onToast,
}: SchoolHeadPortalViewProps) {
  const [data, setData] = useState<SchoolHeadDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<SchoolHeadTab>('queue');
  const [search, setSearch] = useState('');

  // Floating/pop-up approval queue state
  const [popupOpen, setPopupOpen] = useState(false);
  const [popupIndex, setPopupIndex] = useState(0);
  const [newArrivalNotice, setNewArrivalNotice] = useState<string | null>(null);
  const initialPopupHandledRef = useRef(false);
  const seenPendingIdsRef = useRef<Set<string>>(new Set());

  // Inline decision modal (for rows inside tables)
  const [inlineDecision, setInlineDecision] = useState<{
    item: SchoolHeadPendingItem;
    decision: 'Approved' | 'Disapproved';
  } | null>(null);
  const [inlineRemarks, setInlineRemarks] = useState('');
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [inlineBusy, setInlineBusy] = useState(false);

  // Official Printable Forms Viewer
  const [formRecord, setFormRecord] = useState<OfficialHrFormRecord | null>(null);

  const loadDashboard = useCallback(
    async (options?: { silent?: boolean; openPopupOnNew?: boolean; arrivalText?: string }) => {
      if (!options?.silent) setLoading(true);
      setLoadError(null);
      try {
        const payload = await fetchSchoolHeadDashboard();
        setData(payload);

        const nextKeys = new Set(payload.pendingItems.map((i) => `${i.kind}:${i.id}`));
        if (!initialPopupHandledRef.current) {
          initialPopupHandledRef.current = true;
          seenPendingIdsRef.current = nextKeys;
          if (payload.pendingItems.length > 0) {
            setPopupIndex(0);
            setPopupOpen(true);
          }
        } else if (options?.openPopupOnNew) {
          const newItemIdx = payload.pendingItems.findIndex(
            (i) => !seenPendingIdsRef.current.has(`${i.kind}:${i.id}`)
          );
          seenPendingIdsRef.current = nextKeys;
          if (payload.pendingItems.length > 0) {
            setPopupIndex(newItemIdx >= 0 ? newItemIdx : 0);
            setNewArrivalNotice(options.arrivalText || 'New employee filing received.');
            setPopupOpen(true);
          }
        } else {
          // Check background discovery of new items
          let newlyDiscoveredIdx = -1;
          payload.pendingItems.forEach((item, idx) => {
            if (!seenPendingIdsRef.current.has(`${item.kind}:${item.id}`) && newlyDiscoveredIdx === -1) {
              newlyDiscoveredIdx = idx;
            }
          });
          seenPendingIdsRef.current = nextKeys;
          if (newlyDiscoveredIdx >= 0) {
            const arrived = payload.pendingItems[newlyDiscoveredIdx];
            setPopupIndex(newlyDiscoveredIdx);
            setNewArrivalNotice(`New ${arrived.kind} request filed by ${arrived.employeeName}`);
            setPopupOpen(true);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load School Head portal.';
        setLoadError(msg);
        if (/expired|sign in/i.test(msg)) {
          await logoutSchoolHead();
          onSignedOut();
        }
      } finally {
        if (!options?.silent) setLoading(false);
      }
    },
    [onSignedOut]
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  // Real-time SSE notifications + periodic fallback polling
  useEffect(() => {
    const unsubscribe = subscribeSchoolHeadStream({
      onFilingEvent: (evt) => {
        if (evt.type === 'filing_created') {
          const kindLabel =
            evt.kind === 'leave'
              ? 'Leave Application'
              : evt.kind === 'travel'
              ? 'Authority to Travel'
              : 'Locator Slip';
          const text = `New ${kindLabel} filed by ${evt.employeeName}`;
          onToast(text);
          if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted'
          ) {
            try {
              new Notification('HR Approval Needed', { body: text });
            } catch {
              // ignore browser notification block
            }
          }
          void loadDashboard({
            silent: true,
            openPopupOnNew: true,
            arrivalText: text,
          });
        } else {
          void loadDashboard({ silent: true });
        }
      },
    });

    const timer = window.setInterval(() => {
      void fetchSchoolHeadPending()
        .then((res) => {
          const hasNew = res.pendingItems.some(
            (item) => !seenPendingIdsRef.current.has(`${item.kind}:${item.id}`)
          );
          if (hasNew || res.pendingCount !== (data?.pendingCount ?? res.pendingCount)) {
            void loadDashboard({ silent: true, openPopupOnNew: hasNew });
          }
        })
        .catch(() => {});
    }, 6000);

    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [loadDashboard, onToast, data?.pendingCount]);

  const isDark = isDarkTheme(theme);
  const toggleTheme = () => {
    onChangeTheme(switchThemeMode(theme, isDark ? 'light' : 'dark'));
  };

  const handleSignOut = async () => {
    await logoutSchoolHead();
    onSignedOut();
  };

  const handleDecide = async (
    item: SchoolHeadPendingItem,
    decision: 'Approved' | 'Disapproved',
    remarks: string
  ) => {
    const res = await decideSchoolHeadRequest({
      kind: item.kind,
      id: item.id,
      decision,
      remarks,
    });
    setNewArrivalNotice(null);
    await loadDashboard({ silent: true });
    if (res.pendingItems.length === 0) {
      setPopupOpen(false);
    } else {
      setPopupIndex((prev) => Math.min(prev, res.pendingItems.length - 1));
    }
    const trackingMsg =
      decision === 'Approved' && hasOfficialTrackingNumber(res.item.controlNo)
        ? `Issued official tracking no. ${res.item.controlNo}`
        : `${item.employeeName}'s request marked ${decision}`;
    onToast(trackingMsg);
  };

  const handleInlineDecisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlineDecision) return;
    setInlineError(null);
    const check = validateDecisionPayload(inlineDecision.decision, inlineRemarks);
    if (!check.ok) {
      setInlineError(check.error || 'Please fill in required fields.');
      return;
    }
    setInlineBusy(true);
    try {
      await handleDecide(inlineDecision.item, inlineDecision.decision, check.remarks || '');
      setInlineDecision(null);
      setInlineRemarks('');
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Unable to save decision.');
    } finally {
      setInlineBusy(false);
    }
  };

  const openPendingForm = (item: SchoolHeadPendingItem) => {
    if (item.kind === 'leave') {
      setFormRecord({ kind: 'leave', data: item.raw as HrLeaveApplication });
    } else if (item.kind === 'travel') {
      setFormRecord({ kind: 'travel', data: item.raw as HrTravelAuthority });
    } else {
      setFormRecord({ kind: 'locator', data: item.raw as HrLocatorSlip });
    }
  };

  const wrapPending = (
    kind: 'leave' | 'travel' | 'locator',
    raw: HrLeaveApplication | HrTravelAuthority | HrLocatorSlip
  ): SchoolHeadPendingItem => ({
    kind,
    id: raw.id,
    controlNo: raw.controlNo,
    employeeName: raw.employeeName,
    empNo: raw.empNo,
    department: raw.department,
    positionTitle: raw.positionTitle,
    dateFiled: raw.dateFiled,
    summary:
      kind === 'leave'
        ? (raw as HrLeaveApplication).leaveTypeLabel
        : kind === 'travel'
        ? (raw as HrTravelAuthority).destination
        : (raw as HrLocatorSlip).destination,
    dateLabel:
      kind === 'leave'
        ? formatShortDateRange((raw as HrLeaveApplication).startDate, (raw as HrLeaveApplication).endDate)
        : kind === 'travel'
        ? formatShortDateRange((raw as HrTravelAuthority).startDate, (raw as HrTravelAuthority).endDate)
        : `${(raw as HrLocatorSlip).locatorDate} ${(raw as HrLocatorSlip).timeRange || ''}`.trim(),
    status: raw.status,
    createdAt: raw.createdAt,
    raw,
  });

  const q = search.trim().toLowerCase();

  const filteredLeaves = useMemo(
    () =>
      (data?.leaves || []).filter(
        (l) =>
          !q ||
          l.controlNo.toLowerCase().includes(q) ||
          l.employeeName.toLowerCase().includes(q) ||
          l.leaveTypeLabel.toLowerCase().includes(q)
      ),
    [data?.leaves, q]
  );

  const filteredTravels = useMemo(
    () =>
      (data?.travels || []).filter(
        (t) =>
          !q ||
          t.controlNo.toLowerCase().includes(q) ||
          t.employeeName.toLowerCase().includes(q) ||
          t.destination.toLowerCase().includes(q)
      ),
    [data?.travels, q]
  );

  const filteredLocators = useMemo(
    () =>
      (data?.locators || []).filter(
        (l) =>
          !q ||
          l.controlNo.toLowerCase().includes(q) ||
          l.employeeName.toLowerCase().includes(q) ||
          l.destination.toLowerCase().includes(q)
      ),
    [data?.locators, q]
  );

  const filteredPersonnel = useMemo(
    () =>
      (data?.personnel || []).filter(
        (p) =>
          !q ||
          p.fullName.toLowerCase().includes(q) ||
          p.empNo.toLowerCase().includes(q) ||
          p.positionTitle.toLowerCase().includes(q) ||
          p.department.toLowerCase().includes(q)
      ),
    [data?.personnel, q]
  );

  const pendingItems = data?.pendingItems || [];
  const schoolHeader = data?.schoolHeader || {
    schoolName: 'School HR Office',
    regionDivision: 'Schools Division Office',
    hrmoName: '',
    hrmoTitle: 'Administrative Officer',
    certifiedByName: '',
    approvedByName: session.displayName,
    approvedByTitle: session.title,
  };

  return (
    <div className="app-canvas-bg min-h-screen text-[var(--app-ink)]">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-[var(--app-border)] bg-[var(--app-topbar)] backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--app-ink)]">
              <span className="truncate">School Head Approval Portal</span>
            </div>
            <div className="truncate text-[11px] text-[var(--app-ink-muted)]">
              {schoolHeader.schoolName || 'HR Management Portal'} · {session.displayName} ({session.title})
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setNewArrivalNotice(null);
                setPopupIndex(0);
                setPopupOpen(true);
              }}
              disabled={pendingItems.length === 0}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                pendingItems.length > 0
                  ? 'bg-amber-600 text-white hover:bg-amber-700'
                  : 'border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-ink-muted)] opacity-70'
              }`}
            >
              <Bell className="h-3.5 w-3.5" />
              <span>Pending ({pendingItems.length})</span>
            </button>
            <button
              type="button"
              onClick={() => void loadDashboard()}
              title="Refresh filings"
              aria-label="Refresh filings"
              className="inline-flex items-center justify-center rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] p-1.5 text-[var(--app-ink-secondary)] hover:border-teal-600/50 hover:text-[var(--app-ink)]"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle Day or Dusk theme"
              className="inline-flex items-center justify-center rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] p-1.5 text-[var(--app-ink-secondary)] hover:border-teal-600/50 hover:text-[var(--app-ink)]"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--app-ink)] hover:border-rose-400/70"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {loadError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {loadError}
            </span>
            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="rounded-md border border-rose-300 px-2.5 py-1 font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {/* Greeting */}
        <div className="flex flex-col justify-between gap-4 border-b border-[var(--app-border)] pb-5 sm:flex-row sm:items-end">
          <div>
            <div className="text-xs font-medium text-[var(--app-ink-muted)]">
              Approving Authority Console · Real-Time Notification Stream Active
            </div>
            <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--app-ink)]">
              Welcome, {session.displayName}
            </h1>
            <p className="mt-1 text-sm text-[var(--app-ink-secondary)]">
              Review and act on Leave Applications, Travel Authorities, and Locator Slips. Approved requests automatically receive official tracking numbers.
            </p>
          </div>
          {pendingItems.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setNewArrivalNotice(null);
                setPopupIndex(0);
                setPopupOpen(true);
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 whitespace-nowrap"
            >
              <Bell className="h-3.5 w-3.5" />
              Review {pendingItems.length} Pending Request{pendingItems.length === 1 ? '' : 's'}
            </button>
          )}
        </div>

        {/* 4 Summary Cards */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4">
            <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
              <span>Awaiting Action</span>
              <Bell className="h-4 w-4 text-amber-600 dark:text-amber-300" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
              {loading ? '—' : pendingItems.length}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)]">
              Across Leaves, Travel &amp; Locator
            </div>
          </div>
          <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4">
            <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
              <span>Leave Applications</span>
              <CalendarClock className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
              {loading ? '—' : (data?.leaves?.length || 0)}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)] tabular-nums">
              {(data?.leaves || []).filter((l) => l.status === 'Approved').length} approved
            </div>
          </div>
          <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4">
            <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
              <span>Travel Orders</span>
              <Plane className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
              {loading ? '—' : (data?.travels?.length || 0)}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)] tabular-nums">
              {(data?.travels || []).filter((t) => isApprovedForOfficialForm(t.status)).length} cleared
            </div>
          </div>
          <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4">
            <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
              <span>Locator Slips</span>
              <MapPin className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
              {loading ? '—' : (data?.locators?.length || 0)}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)] tabular-nums">
              {(data?.locators || []).filter((l) => isApprovedForOfficialForm(l.status)).length} cleared
            </div>
          </div>
        </div>

        {/* Navigation & Search */}
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[var(--app-surface-muted)] p-1">
            {(
              [
                { id: 'queue', label: `Pending Queue (${pendingItems.length})`, icon: Bell },
                { id: 'leaves', label: `Leaves (${data?.leaves?.length || 0})`, icon: CalendarClock },
                { id: 'travels', label: `Travel (${data?.travels?.length || 0})`, icon: Plane },
                { id: 'locators', label: `Locator Slips (${data?.locators?.length || 0})`, icon: MapPin },
                { id: 'personnel', label: `Personnel (${data?.personnel?.length || 0})`, icon: Users },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    tab === item.id
                      ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                      : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {tab !== 'queue' && (
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-ink-muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search employee, ref, destination..."
                className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 pr-3 pl-8 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none"
              />
            </div>
          )}
        </div>

        {/* Tab: Pending Queue */}
        {tab === 'queue' && (
          <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
            {pendingItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <CheckCircle2 className="h-9 w-9 text-teal-700 dark:text-[#7fd4b8]" />
                <p className="mt-3 text-sm font-semibold text-[var(--app-ink)]">
                  All caught up — zero pending filings
                </p>
                <p className="mt-1 max-w-md text-xs text-[var(--app-ink-muted)]">
                  When an employee or Administrative Officer submits a Leave Application, Travel Order, or Locator Slip, a pop-up approval box will appear here automatically.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {pendingItems.map((item, idx) => (
                  <div
                    key={`${item.kind}-${item.id}`}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold uppercase tracking-wide text-teal-700 dark:text-[#7fd4b8]">
                          {item.kind === 'leave'
                            ? 'Leave Application'
                            : item.kind === 'travel'
                            ? 'Authority to Travel'
                            : 'Locator Slip'}
                        </span>
                        <span className="font-mono text-[var(--app-ink-muted)]">
                          Ref: {item.controlNo}
                        </span>
                      </div>
                      <div>
                        <div className="text-sm font-bold text-[var(--app-ink)]">
                          {item.employeeName}
                        </div>
                        <div className="text-xs text-[var(--app-ink-muted)]">
                          {item.department}
                          {item.positionTitle ? ` · ${item.positionTitle}` : ''}
                        </div>
                      </div>
                      <div className="text-xs text-[var(--app-ink-secondary)]">
                        <div>{item.summary}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-[var(--app-ink-muted)] tabular-nums">
                          {item.dateLabel} · Filed {item.dateFiled}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--app-border)] pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          setNewArrivalNotice(null);
                          setPopupIndex(idx);
                          setPopupOpen(true);
                        }}
                        className="text-xs font-medium text-teal-700 hover:underline dark:text-[#7fd4b8]"
                      >
                        Open Pop-Up
                      </button>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setInlineError(null);
                            setInlineRemarks('');
                            setInlineDecision({ item, decision: 'Disapproved' });
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Disapprove
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDecide(item, 'Approved', '')}
                          className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab: Leaves */}
        {tab === 'leaves' && (
          <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Tracking No.</th>
                    <th className="px-4 py-2.5 font-medium">Employee</th>
                    <th className="px-4 py-2.5 font-medium">Leave Type</th>
                    <th className="px-4 py-2.5 font-medium">Inclusive Dates</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--app-border)]">
                  {filteredLeaves.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-[var(--app-ink-muted)]">
                        No leave applications found.
                      </td>
                    </tr>
                  ) : (
                    filteredLeaves.map((item) => {
                      const hasOfficial = hasOfficialTrackingNumber(item.controlNo);
                      const unlocked = isApprovedForOfficialForm(item.status);
                      const canDecide = item.status === 'Pending' || item.status === 'Endorsed';
                      return (
                        <tr key={item.id} className="hover:bg-[var(--app-surface-muted)]/40">
                          <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                            {hasOfficial ? (
                              <span className="font-mono font-semibold">{item.controlNo}</span>
                            ) : (
                              <div>
                                <div className="font-semibold text-amber-700 dark:text-amber-300">Pending Approval</div>
                                <div className="font-mono text-[10px] text-[var(--app-ink-muted)]">Ref: {item.controlNo}</div>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold">{item.employeeName}</div>
                            <div className="text-[11px] text-[var(--app-ink-muted)]">
                              {item.department}{item.positionTitle ? ` · ${item.positionTitle}` : ''}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium">{item.leaveTypeLabel}</div>
                            <div className="text-[11px] text-[var(--app-ink-muted)]">
                              {item.workingDays} working day(s)
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                            {formatShortDateRange(item.startDate, item.endDate)}
                          </td>
                          <td className={`px-4 py-3 font-semibold ${getStatusLabelClass(item.status)}`}>
                            <div>{item.status}</div>
                            {item.approverRemarks && (
                              <div className="max-w-[180px] truncate text-[10px] font-normal text-[var(--app-ink-muted)]">
                                {item.approverRemarks}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {canDecide && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleDecide(wrapPending('leave', item), 'Approved', '')}
                                    className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                                  >
                                    <Check className="inline h-3 w-3" /> Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInlineError(null);
                                      setInlineRemarks('');
                                      setInlineDecision({ item: wrapPending('leave', item), decision: 'Disapproved' });
                                    }}
                                    className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-rose-700 hover:border-rose-400 dark:text-rose-300"
                                  >
                                    <XCircle className="inline h-3 w-3" />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => setFormRecord({ kind: 'leave', data: item })}
                                title={unlocked ? 'Print CS Form 6' : 'Locked until approved'}
                                className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-[var(--app-ink-secondary)]"
                              >
                                {unlocked ? <Printer className="h-3 w-3" /> : <Lock className="h-3 w-3 text-amber-600" />}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab: Travels */}
        {tab === 'travels' && (
          <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Tracking No.</th>
                    <th className="px-4 py-2.5 font-medium">Traveler</th>
                    <th className="px-4 py-2.5 font-medium">Destination &amp; Purpose</th>
                    <th className="px-4 py-2.5 font-medium">Inclusive Dates</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--app-border)]">
                  {filteredTravels.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-[var(--app-ink-muted)]">
                        No travel authority requests found.
                      </td>
                    </tr>
                  ) : (
                    filteredTravels.map((item) => {
                      const hasOfficial = hasOfficialTrackingNumber(item.controlNo);
                      const unlocked = isApprovedForOfficialForm(item.status);
                      const canDecide = item.status === 'Pending' || item.status === 'Endorsed';
                      return (
                        <tr key={item.id} className="hover:bg-[var(--app-surface-muted)]/40">
                          <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                            {hasOfficial ? (
                              <span className="font-mono font-semibold">{item.controlNo}</span>
                            ) : (
                              <div>
                                <div className="font-semibold text-amber-700 dark:text-amber-300">Pending Approval</div>
                                <div className="font-mono text-[10px] text-[var(--app-ink-muted)]">Ref: {item.controlNo}</div>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold">{item.employeeName}</div>
                            <div className="text-[11px] text-[var(--app-ink-muted)]">
                              {item.department}{item.positionTitle ? ` · ${item.positionTitle}` : ''}
                            </div>
                          </td>
                          <td className="max-w-xs px-4 py-3">
                            <div className="truncate font-medium">{item.destination}</div>
                            <div className="truncate text-[11px] text-[var(--app-ink-muted)]">{item.purpose}</div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                            {formatShortDateRange(item.startDate, item.endDate)}
                          </td>
                          <td className={`px-4 py-3 font-semibold ${getStatusLabelClass(item.status)}`}>
                            <div>{item.status}</div>
                            {item.approverRemarks && (
                              <div className="max-w-[180px] truncate text-[10px] font-normal text-[var(--app-ink-muted)]">
                                {item.approverRemarks}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {canDecide && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleDecide(wrapPending('travel', item), 'Approved', '')}
                                    className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                                  >
                                    <Check className="inline h-3 w-3" /> Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInlineError(null);
                                      setInlineRemarks('');
                                      setInlineDecision({ item: wrapPending('travel', item), decision: 'Disapproved' });
                                    }}
                                    className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-rose-700 hover:border-rose-400 dark:text-rose-300"
                                  >
                                    <XCircle className="inline h-3 w-3" />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => setFormRecord({ kind: 'travel', data: item })}
                                title={unlocked ? 'Print Travel Authority' : 'Locked until approved'}
                                className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-[var(--app-ink-secondary)]"
                              >
                                {unlocked ? <Printer className="h-3 w-3" /> : <Lock className="h-3 w-3 text-amber-600" />}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab: Locator Slips */}
        {tab === 'locators' && (
          <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-xs">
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
                  {filteredLocators.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-[var(--app-ink-muted)]">
                        No locator slips found.
                      </td>
                    </tr>
                  ) : (
                    filteredLocators.map((item) => {
                      const hasOfficial = hasOfficialTrackingNumber(item.controlNo);
                      const unlocked = isApprovedForOfficialForm(item.status);
                      const canDecide = item.status === 'Pending' || item.status === 'Endorsed';
                      return (
                        <tr key={item.id} className="hover:bg-[var(--app-surface-muted)]/40">
                          <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                            {hasOfficial ? (
                              <span className="font-mono font-semibold">{item.controlNo}</span>
                            ) : (
                              <div>
                                <div className="font-semibold text-amber-700 dark:text-amber-300">Pending Approval</div>
                                <div className="font-mono text-[10px] text-[var(--app-ink-muted)]">Ref: {item.controlNo}</div>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold">{item.employeeName}</div>
                            <div className="text-[11px] text-[var(--app-ink-muted)]">
                              {item.department}{item.positionTitle ? ` · ${item.positionTitle}` : ''}
                            </div>
                          </td>
                          <td className="max-w-xs px-4 py-3">
                            <div className="truncate font-medium">{item.destination}</div>
                            <div className="truncate text-[11px] text-[var(--app-ink-muted)]">
                              {item.locatorType} · {item.purpose}
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap font-mono tabular-nums">
                            <div>{item.locatorDate}</div>
                            <div className="text-[11px] text-[var(--app-ink-muted)]">{item.timeRange || 'Whole Day'}</div>
                          </td>
                          <td className={`px-4 py-3 font-semibold ${getStatusLabelClass(item.status)}`}>
                            <div>{item.status}</div>
                            {item.approverRemarks && (
                              <div className="max-w-[180px] truncate text-[10px] font-normal text-[var(--app-ink-muted)]">
                                {item.approverRemarks}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {canDecide && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleDecide(wrapPending('locator', item), 'Approved', '')}
                                    className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                                  >
                                    <Check className="inline h-3 w-3" /> Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInlineError(null);
                                      setInlineRemarks('');
                                      setInlineDecision({ item: wrapPending('locator', item), decision: 'Disapproved' });
                                    }}
                                    className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-rose-700 hover:border-rose-400 dark:text-rose-300"
                                  >
                                    <XCircle className="inline h-3 w-3" />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => setFormRecord({ kind: 'locator', data: item })}
                                title={unlocked ? 'Print Locator Slip' : 'Locked until approved'}
                                className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-[var(--app-ink-secondary)]"
                              >
                                {unlocked ? <Printer className="h-3 w-3" /> : <Lock className="h-3 w-3 text-amber-600" />}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab: Personnel Roster */}
        {tab === 'personnel' && (
          <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Employee Name</th>
                    <th className="px-4 py-2.5 font-medium">Emp No.</th>
                    <th className="px-4 py-2.5 font-medium">Department</th>
                    <th className="px-4 py-2.5 font-medium">Position / SG</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--app-border)]">
                  {filteredPersonnel.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-[var(--app-ink-muted)]">
                        No personnel profiles synced yet.
                      </td>
                    </tr>
                  ) : (
                    filteredPersonnel.map((p) => (
                      <tr key={p.employeeKey} className="hover:bg-[var(--app-surface-muted)]/40">
                        <td className="px-4 py-2.5 font-semibold">{p.fullName}</td>
                        <td className="px-4 py-2.5 font-mono tabular-nums">{p.empNo || '—'}</td>
                        <td className="px-4 py-2.5">{p.department || '—'}</td>
                        <td className="px-4 py-2.5">
                          {p.positionTitle || '—'}
                          {p.salaryGrade ? ` · ${p.salaryGrade}` : ''}
                        </td>
                        <td className="px-4 py-2.5 text-[var(--app-ink-secondary)]">
                          {p.employmentStatus || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* Inline Disapprove / Decision Modal */}
      {inlineDecision && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleInlineDecisionSubmit}
            className="w-full max-w-md rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold text-[var(--app-ink)]">
                {inlineDecision.decision} {inlineDecision.item.controlNo}
              </h3>
              <button
                type="button"
                onClick={() => setInlineDecision(null)}
                aria-label="Close modal"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              {inlineError && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {inlineError}
                </div>
              )}
              <p className="text-[var(--app-ink-secondary)]">
                Applicant: <strong className="text-[var(--app-ink)]">{inlineDecision.item.employeeName}</strong>
                <br />
                {inlineDecision.item.summary} · {inlineDecision.item.dateLabel}
              </p>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                  {inlineDecision.decision === 'Disapproved'
                    ? 'Reason for Disapproval *'
                    : 'Approver Remarks (Optional)'}
                </span>
                <textarea
                  rows={2}
                  required={inlineDecision.decision === 'Disapproved'}
                  value={inlineRemarks}
                  onChange={(e) => setInlineRemarks(e.target.value)}
                  placeholder="Enter reason for disapproval..."
                  className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setInlineDecision(null)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--app-ink-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={inlineBusy}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60 ${
                  inlineDecision.decision === 'Disapproved'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600'
                }`}
              >
                {inlineBusy ? 'Saving...' : `Confirm ${inlineDecision.decision}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Floating/Pop-Up Approval Notification Box */}
      <SchoolHeadApprovalPopup
        open={popupOpen}
        items={pendingItems}
        activeIndex={popupIndex}
        newArrivalNotice={newArrivalNotice}
        onSelectIndex={setPopupIndex}
        onDecide={handleDecide}
        onInspectOfficialForm={openPendingForm}
        onDismiss={() => setPopupOpen(false)}
      />

      {/* Official Forms Print / Lock Viewer */}
      <OfficialHrFormsModal
        open={Boolean(formRecord)}
        record={formRecord}
        schoolHeader={schoolHeader}
        onClose={() => setFormRecord(null)}
      />
    </div>
  );
}
