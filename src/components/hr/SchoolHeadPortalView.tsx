import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Bell,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock3,
  FileText,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  Moon,
  Plane,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  UserCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { AppThemeId, isDarkTheme, switchThemeMode } from '../../utils/themes';
import type {
  Hr201Document,
  HrDocumentRequest,
  HrLeaveApplication,
  HrLocatorSlip,
  HrMemoReadReceipt,
  HrProfileUpdateRequest,
  HrSchoolMemoItem,
  HrTravelAuthority,
  SchoolHeadDashboardPayload,
  SchoolHeadDtrOverviewPayload,
  SchoolHeadDtrRow,
  SchoolHeadPendingItem,
  SchoolHeadSessionInfo,
} from '../../types/hr';
import {
  changeSchoolHeadPassword,
  decideSchoolHeadProfileUpdate,
  decideSchoolHeadRequest,
  downloadSchoolHeadDocument,
  downloadSchoolHeadDtrFile,
  downloadSchoolHeadMemoFile,
  fetchSchoolHeadDashboard,
  fetchSchoolHeadDocumentBlobUrl,
  fetchSchoolHeadDtrFileBlobUrl,
  fetchSchoolHeadDtrOverview,
  fetchSchoolHeadMemoBlobUrl,
  fetchSchoolHeadMemoReads,
  fetchSchoolHeadPending,
  logoutSchoolHead,
  subscribeSchoolHeadStream,
  verifySchoolHeadDocument,
} from '../../utils/schoolHeadClient';
import { subscribePortalBroadcast } from '../../utils/portalBroadcast';
import {
  formatShortDateRange,
  formatShortMonthDate,
  getStatusLabelClass,
  hasOfficialTrackingNumber,
  isApprovedForOfficialForm,
  validateDecisionPayload,
} from '../../utils/hrRules';
import { DocumentPdfReaderModal } from './DocumentPdfReaderModal';
import { IssuanceReaderModal } from './IssuanceReaderModal';
import { OfficialHrFormsModal, OfficialHrFormRecord } from './OfficialHrFormsModal';
import { SchoolHeadApprovalPopup } from './SchoolHeadApprovalPopup';
import {
  SchoolHeadDtrPanel,
  SchoolHeadMemosPanel,
  SchoolHeadOverviewPanel,
  SchoolHeadPersonnelPanel,
  SchoolHeadReportsPanel,
} from './SchoolHeadOversightPanels';

interface SchoolHeadPortalViewProps {
  session: SchoolHeadSessionInfo;
  theme: AppThemeId;
  onChangeTheme: (theme: AppThemeId) => void;
  onSignedOut: () => void;
  onToast: (message: string) => void;
}

type SchoolHeadTab =
  | 'overview'
  | 'queue'
  | 'leaves'
  | 'travels'
  | 'locators'
  | 'profile_updates'
  | 'doc_requests'
  | 'personnel'
  | 'dtr'
  | 'memos'
  | 'calendars'
  | 'reports';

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
  const [tab, setTab] = useState<SchoolHeadTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Filters for filing tables
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');

  // Floating/pop-up approval queue state
  const [popupOpen, setPopupOpen] = useState(false);
  const [popupIndex, setPopupIndex] = useState(0);
  const [newArrivalNotice, setNewArrivalNotice] = useState<string | null>(null);
  const initialPopupHandledRef = useRef(false);
  const seenPendingIdsRef = useRef<Set<string>>(new Set());

  // Inline decision modal (Leaves / Travels / Locators)
  const [inlineDecision, setInlineDecision] = useState<{
    item: SchoolHeadPendingItem;
    decision: 'Approved' | 'Disapproved';
  } | null>(null);
  const [inlineRemarks, setInlineRemarks] = useState('');
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [inlineBusy, setInlineBusy] = useState(false);

  // Profile correction decision modal
  const [profileDecision, setProfileDecision] = useState<{
    req: HrProfileUpdateRequest;
    status: 'Approved' | 'Disapproved';
  } | null>(null);
  const [profileRemarks, setProfileRemarks] = useState('');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);

  // Official Printable / Downloadable Forms Viewer (includes CS Form 6, Travel, Locator, Cert, DTR)
  const [formRecord, setFormRecord] = useState<OfficialHrFormRecord | null>(null);
  const dtrBlobUrlRef = useRef<string | null>(null);

  // 201 / IPCRF Inline PDF Reader
  const [activeDoc, setActiveDoc] = useState<Hr201Document | null>(null);
  const [activeDocBlob, setActiveDocBlob] = useState<{ url: string; mimeType: string } | null>(null);
  const [activeDocLoading, setActiveDocLoading] = useState(false);

  // School Memo / Calendar Inline PDF Reader + Read confirmations modal
  const [activeMemo, setActiveMemo] = useState<HrSchoolMemoItem | null>(null);
  const [activeMemoBlob, setActiveMemoBlob] = useState<{ url: string; mimeType: string } | null>(null);
  const [activeMemoLoading, setActiveMemoLoading] = useState(false);
  const [memoReadsModal, setMemoReadsModal] = useState<{
    memo: HrSchoolMemoItem;
    readers: HrMemoReadReceipt[];
    loading: boolean;
  } | null>(null);

  // Monthly DTR Overview (read-only)
  const nowRef = useMemo(() => new Date(), []);
  const [dtrMonth, setDtrMonth] = useState(nowRef.getMonth() + 1);
  const [dtrYear, setDtrYear] = useState(nowRef.getFullYear());
  const [dtrOverview, setDtrOverview] = useState<SchoolHeadDtrOverviewPayload | null>(null);
  const [dtrLoading, setDtrLoading] = useState(false);
  const [dtrError, setDtrError] = useState<string | null>(null);

  // Change Password modal
  const [pwdOpen, setPwdOpen] = useState(false);
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdBusy, setPwdBusy] = useState(false);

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
          let newlyDiscoveredIdx = -1;
          payload.pendingItems.forEach((item, idx) => {
            if (
              !seenPendingIdsRef.current.has(`${item.kind}:${item.id}`) &&
              newlyDiscoveredIdx === -1
            ) {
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

  const loadDtrOverview = useCallback(
    async (m: number, y: number, options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setDtrLoading(true);
        setDtrError(null);
      }
      try {
        const payload = await fetchSchoolHeadDtrOverview(m, y);
        setDtrOverview(payload);
        setDtrError(null);
      } catch (err) {
        if (!options?.silent) {
          setDtrError(err instanceof Error ? err.message : 'Unable to load monthly DTR overview.');
        }
      } finally {
        if (!options?.silent) {
          setDtrLoading(false);
        }
      }
    },
    []
  );

  const liveTabRef = useRef(tab);
  const liveDtrPeriodRef = useRef({ month: dtrMonth, year: dtrYear });
  liveTabRef.current = tab;
  liveDtrPeriodRef.current = { month: dtrMonth, year: dtrYear };

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (tab === 'dtr' && !dtrOverview && !dtrLoading) {
      void loadDtrOverview(dtrMonth, dtrYear);
    }
  }, [tab, dtrOverview, dtrLoading, dtrMonth, dtrYear, loadDtrOverview]);

  // Revoke any dangling object URLs on unmount
  useEffect(() => {
    return () => {
      if (dtrBlobUrlRef.current) URL.revokeObjectURL(dtrBlobUrlRef.current);
      if (activeDocBlob?.url) URL.revokeObjectURL(activeDocBlob.url);
      if (activeMemoBlob?.url) URL.revokeObjectURL(activeMemoBlob.url);
    };
  }, [activeDocBlob?.url, activeMemoBlob?.url]);

  // Real-time SSE notifications + BroadcastChannel + focus + periodic fallback polling
  useEffect(() => {
    let syncTimer: number | null = null;
    let lastFocusSyncAt = Date.now();

    const triggerDomainSync = (domain?: string) => {
      if (syncTimer !== null) {
        window.clearTimeout(syncTimer);
      }
      syncTimer = window.setTimeout(() => {
        syncTimer = null;
        if (domain !== 'dtr_workspace') {
          void loadDashboard({ silent: true });
        }
        if (
          liveTabRef.current === 'dtr' &&
          (!domain ||
            domain === 'dtr_workspace' ||
            domain === 'leaves' ||
            domain === 'travels' ||
            domain === 'locators' ||
            domain === 'all')
        ) {
          const { month: m, year: y } = liveDtrPeriodRef.current;
          void loadDtrOverview(m, y, { silent: true });
        }
      }, 220);
    };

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
      onSyncEvent: (evt) => {
        triggerDomainSync(evt.domain);
      },
    });

    const unsubBroadcast = subscribePortalBroadcast((msg) => {
      triggerDomainSync(msg.domain);
    });

    const handleFocusSync = () => {
      if (document.visibilityState === 'hidden') return;
      const nowMs = Date.now();
      if (nowMs - lastFocusSyncAt < 4000) return;
      lastFocusSyncAt = nowMs;
      triggerDomainSync();
    };

    window.addEventListener('focus', handleFocusSync);
    document.addEventListener('visibilitychange', handleFocusSync);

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
    }, 10000);

    return () => {
      if (syncTimer !== null) window.clearTimeout(syncTimer);
      unsubscribe();
      unsubBroadcast();
      window.removeEventListener('focus', handleFocusSync);
      document.removeEventListener('visibilitychange', handleFocusSync);
      window.clearInterval(timer);
    };
  }, [loadDashboard, loadDtrOverview, onToast, data?.pendingCount]);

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

  const handleProfileDecisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileDecision) return;
    setProfileError(null);
    if (profileDecision.status === 'Disapproved' && profileRemarks.trim().length < 3) {
      setProfileError('Please enter a brief reason when disapproving.');
      return;
    }
    setProfileBusy(true);
    try {
      await decideSchoolHeadProfileUpdate(profileDecision.req.id, {
        status: profileDecision.status,
        reviewerRemarks: profileRemarks.trim(),
      });
      setProfileDecision(null);
      setProfileRemarks('');
      await loadDashboard({ silent: true });
      onToast(
        `${profileDecision.req.employeeName}'s correction marked ${profileDecision.status}.`
      );
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to save decision.');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleOpenDoc = async (doc: Hr201Document) => {
    if (activeDocBlob?.url) URL.revokeObjectURL(activeDocBlob.url);
    setActiveDocBlob(null);
    setActiveDoc(doc);
    setActiveDocLoading(true);
    try {
      const res = await fetchSchoolHeadDocumentBlobUrl(doc.id);
      setActiveDocBlob({ url: res.blobUrl, mimeType: res.mimeType });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to preview document.');
      setActiveDoc(null);
    } finally {
      setActiveDocLoading(false);
    }
  };

  const handleCloseDoc = () => {
    if (activeDocBlob?.url) URL.revokeObjectURL(activeDocBlob.url);
    setActiveDocBlob(null);
    setActiveDoc(null);
  };

  const handleDownloadDoc = (doc: Hr201Document) => {
    void downloadSchoolHeadDocument(doc.id, doc.fileName).catch((err) =>
      onToast(err instanceof Error ? err.message : 'Unable to download document.')
    );
  };

  const handleVerifyDoc = async (doc: Hr201Document, status: 'Verified' | 'Needs Renewal') => {
    try {
      const updated = await verifySchoolHeadDocument(doc.id, status);
      setData((prev) =>
        prev
          ? {
              ...prev,
              documents: (prev.documents || []).map((d) => (d.id === updated.id ? updated : d)),
            }
          : prev
      );
      if (activeDoc?.id === updated.id) setActiveDoc(updated);
      onToast(`${doc.documentTitle} marked ${status}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update verification status.');
    }
  };

  const handleOpenMemo = async (memo: HrSchoolMemoItem) => {
    if (activeMemoBlob?.url) URL.revokeObjectURL(activeMemoBlob.url);
    setActiveMemoBlob(null);
    setActiveMemo(memo);
    if (!memo.hasFile) {
      setActiveMemoLoading(false);
      return;
    }
    setActiveMemoLoading(true);
    try {
      const res = await fetchSchoolHeadMemoBlobUrl(memo.id);
      setActiveMemoBlob({ url: res.blobUrl, mimeType: res.mimeType });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to preview school issuance.');
    } finally {
      setActiveMemoLoading(false);
    }
  };

  const handleCloseMemo = () => {
    if (activeMemoBlob?.url) URL.revokeObjectURL(activeMemoBlob.url);
    setActiveMemoBlob(null);
    setActiveMemo(null);
  };

  const handleDownloadMemo = (memo: HrSchoolMemoItem) => {
    void downloadSchoolHeadMemoFile(memo.id, memo.fileName).catch((err) =>
      onToast(err instanceof Error ? err.message : 'Unable to download file.')
    );
  };

  const handleInspectMemoReads = async (memo: HrSchoolMemoItem) => {
    setMemoReadsModal({ memo, readers: [], loading: true });
    try {
      const res = await fetchSchoolHeadMemoReads(memo.id);
      setMemoReadsModal({ memo, readers: res.readers, loading: false });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load read confirmations.');
      setMemoReadsModal(null);
    }
  };

  const handleViewEmployeeDtr = async (row: SchoolHeadDtrRow) => {
    if (dtrBlobUrlRef.current) {
      URL.revokeObjectURL(dtrBlobUrlRef.current);
      dtrBlobUrlRef.current = null;
    }
    const monthKey = dtrOverview?.monthKey || `${dtrYear}-${String(dtrMonth).padStart(2, '0')}`;
    const baseRecord: OfficialHrFormRecord = {
      kind: 'dtr',
      data: row.summary,
      scheduleSummary: row.scheduleSummary,
      hasUploadedFile: row.hasUploadedFile,
      uploadedFileUrl: null,
      uploadedFileName: row.uploadedFileName,
      uploadedFileMimeType: row.uploadedFileMimeType,
      loadingUploadedFile: row.hasUploadedFile,
      onDownloadUploadedFile: () => {
        void downloadSchoolHeadDtrFile(monthKey, row.employeeId, row.uploadedFileName).catch((err) =>
          onToast(err instanceof Error ? err.message : 'Unable to download uploaded DTR.')
        );
      },
    };
    setFormRecord(baseRecord);
    if (row.hasUploadedFile) {
      try {
        const res = await fetchSchoolHeadDtrFileBlobUrl(monthKey, row.employeeId);
        dtrBlobUrlRef.current = res.blobUrl;
        setFormRecord((prev) =>
          prev && prev.kind === 'dtr' && prev.data.employee.id === row.employeeId
            ? {
                ...prev,
                uploadedFileUrl: res.blobUrl,
                uploadedFileMimeType: res.mimeType,
                loadingUploadedFile: false,
              }
            : prev
        );
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to load uploaded DTR PDF.');
        setFormRecord((prev) =>
          prev && prev.kind === 'dtr' ? { ...prev, loadingUploadedFile: false } : prev
        );
      }
    }
  };

  const closeFormRecord = () => {
    if (dtrBlobUrlRef.current) {
      URL.revokeObjectURL(dtrBlobUrlRef.current);
      dtrBlobUrlRef.current = null;
    }
    setFormRecord(null);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    if (newPwd.length < 8) {
      setPwdError('New password must be at least 8 characters long.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError('New passwords do not match.');
      return;
    }
    setPwdBusy(true);
    try {
      await changeSchoolHeadPassword({ currentPassword: currentPwd, newPassword: newPwd });
      setPwdOpen(false);
      setCurrentPwd('');
      setNewPwd('');
      setConfirmPwd('');
      onToast('School Head password updated successfully.');
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setPwdBusy(false);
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
        ? formatShortDateRange(
            (raw as HrLeaveApplication).startDate,
            (raw as HrLeaveApplication).endDate
          )
        : kind === 'travel'
        ? formatShortDateRange(
            (raw as HrTravelAuthority).startDate,
            (raw as HrTravelAuthority).endDate
          )
        : `${(raw as HrLocatorSlip).locatorDate} ${(raw as HrLocatorSlip).timeRange || ''}`.trim(),
    status: raw.status,
    createdAt: raw.createdAt,
    raw,
  });

  const pendingItems = data?.pendingItems || [];
  const leaves = data?.leaves || [];
  const travels = data?.travels || [];
  const locators = data?.locators || [];
  const personnel = data?.personnel || [];
  const documents = data?.documents || [];
  const docRequests = data?.docRequests || [];
  const profileUpdates = data?.profileUpdates || [];
  const schoolMemos = data?.schoolMemos || [];
  const memoReads = data?.memoReads || [];
  const memosCount = schoolMemos.filter((m) => m.kind === 'memo').length;
  const calendarsCount = schoolMemos.filter((m) => m.kind === 'calendar').length;
  const pendingProfileCount = profileUpdates.filter((u) => u.status === 'Pending').length;

  const schoolHeader = data?.schoolHeader || {
    schoolName: 'School HR Office',
    regionDivision: 'Schools Division Office',
    hrmoName: '',
    hrmoTitle: 'Administrative Officer',
    certifiedByName: '',
    approvedByName: session.displayName,
    approvedByTitle: session.title,
  };

  const q = search.trim().toLowerCase();
  const filterFiling = <
    T extends { status: string; department: string; controlNo: string; employeeName: string }
  >(
    list: T[],
    extraText: (item: T) => string
  ) =>
    list.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (deptFilter !== 'ALL' && item.department !== deptFilter) return false;
      if (!q) return true;
      return (
        item.controlNo.toLowerCase().includes(q) ||
        item.employeeName.toLowerCase().includes(q) ||
        extraText(item).toLowerCase().includes(q)
      );
    });

  const filteredLeaves = useMemo(
    () => filterFiling(leaves, (l) => l.leaveTypeLabel),
    [leaves, q, statusFilter, deptFilter]
  );
  const filteredTravels = useMemo(
    () => filterFiling(travels, (t) => `${t.destination} ${t.purpose}`),
    [travels, q, statusFilter, deptFilter]
  );
  const filteredLocators = useMemo(
    () => filterFiling(locators, (l) => `${l.destination} ${l.purpose}`),
    [locators, q, statusFilter, deptFilter]
  );
  const filteredDocRequests = useMemo(
    () =>
      docRequests.filter(
        (r) =>
          !q ||
          r.controlNo.toLowerCase().includes(q) ||
          r.employeeName.toLowerCase().includes(q) ||
          r.docType.toLowerCase().includes(q)
      ),
    [docRequests, q]
  );
  const filteredProfileUpdates = useMemo(
    () =>
      profileUpdates.filter(
        (u) =>
          !q ||
          u.controlNo.toLowerCase().includes(q) ||
          u.employeeName.toLowerCase().includes(q) ||
          u.fieldLabel.toLowerCase().includes(q)
      ),
    [profileUpdates, q]
  );

  const navGroups: {
    title: string;
    items: { id: SchoolHeadTab; label: string; icon: typeof Bell; count?: number; warn?: boolean }[];
  }[] = [
    {
      title: 'Executive',
      items: [
        { id: 'overview', label: 'Overview', icon: LayoutDashboard },
        {
          id: 'queue',
          label: 'Pending Queue',
          icon: Bell,
          count: pendingItems.length,
          warn: pendingItems.length > 0,
        },
      ],
    },
    {
      title: 'Approvals & Requests',
      items: [
        { id: 'leaves', label: 'Leave Applications', icon: CalendarClock, count: leaves.length },
        { id: 'travels', label: 'Authority to Travel', icon: Plane, count: travels.length },
        { id: 'locators', label: 'Locator Slips', icon: MapPin, count: locators.length },
        {
          id: 'profile_updates',
          label: 'Profile Corrections',
          icon: UserCheck,
          count: pendingProfileCount > 0 ? pendingProfileCount : profileUpdates.length,
          warn: pendingProfileCount > 0,
        },
        {
          id: 'doc_requests',
          label: 'Document Requests',
          icon: FileText,
          count: docRequests.length,
        },
      ],
    },
    {
      title: 'School Oversight',
      items: [
        { id: 'personnel', label: 'Personnel & 201', icon: Users, count: personnel.length },
        { id: 'dtr', label: 'Monthly DTR', icon: Clock3 },
        { id: 'memos', label: 'School Memos', icon: Megaphone, count: memosCount },
        { id: 'calendars', label: 'School Calendars', icon: Calendar, count: calendarsCount },
        { id: 'reports', label: 'Reports & Exports', icon: BarChart3 },
      ],
    },
  ];

  const activeNavLabel =
    navGroups.flatMap((g) => g.items).find((i) => i.id === tab)?.label || 'Overview';

  const departmentOptions = useMemo(() => {
    const set = new Set<string>(['JHS', 'SHS', 'NTP']);
    for (const p of personnel) {
      if (p.department?.trim()) set.add(p.department.trim());
    }
    return Array.from(set).sort();
  }, [personnel]);

  const showFilingToolbar =
    tab === 'leaves' || tab === 'travels' || tab === 'locators';

  return (
    <div className="app-canvas-bg flex h-screen overflow-hidden text-[var(--app-ink)] print:block print:h-auto print:overflow-visible">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-[1px] lg:hidden print:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar (matches Admin & Employee Portals) */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 flex-col border-r border-[var(--app-sidebar-border)] bg-[var(--app-sidebar)] transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--app-sidebar-border)] px-4">
          <button
            type="button"
            onClick={() => {
              setTab('overview');
              setMobileMenuOpen(false);
            }}
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2e6b59] text-[#eef7f3] shadow-xs">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[13.5px] font-bold tracking-tight text-[#f2f7f4]">
                School Head Portal
              </div>
              <div className="truncate text-[10.5px] font-medium text-[var(--app-sidebar-muted)]">
                {schoolHeader.schoolName || 'HR Management Portal'}
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation"
            className="rounded-md p-1 text-[var(--app-sidebar-muted)] hover:bg-[var(--app-sidebar-hover)] hover:text-[#f2f7f4] lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Role / Identity Strip */}
        <div className="shrink-0 border-b border-[var(--app-sidebar-border)] bg-black/15 px-4 py-2.5">
          <div className="truncate text-[11.5px] font-bold leading-snug text-[#eef7f3]">
            {session.displayName}
          </div>
          <div className="mt-0.5 truncate text-[10.5px] text-[var(--app-sidebar-muted)]">
            {session.title} · Approving Authority
          </div>
        </div>

        {/* Grouped Navigation */}
        <nav className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
          {navGroups.map((group) => (
            <div key={group.title}>
              <div className="mb-1 px-3 text-[10px] font-semibold tracking-wider text-[var(--app-sidebar-muted)] uppercase">
                {group.title}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setTab(item.id);
                        setSearch('');
                        setStatusFilter('ALL');
                        setDeptFilter('ALL');
                        setMobileMenuOpen(false);
                      }}
                      className={`group flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-[12.5px] transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[var(--app-sidebar-active)] font-semibold text-[var(--app-sidebar-ink-active)]'
                          : 'font-medium text-[var(--app-sidebar-ink)] hover:bg-[var(--app-sidebar-hover)] hover:text-[#f2f7f4]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 transition-colors ${
                            active
                              ? 'text-[#7fd4b8]'
                              : 'text-[var(--app-sidebar-muted)] group-hover:text-[#c7ded5]'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.count === 'number' && (
                        <span
                          className={`shrink-0 font-mono text-[11px] tabular-nums ${
                            item.warn
                              ? 'font-bold text-amber-300'
                              : active
                              ? 'text-[#9ce0ca]'
                              : 'text-[var(--app-sidebar-muted)]'
                          }`}
                        >
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Sidebar Footer Controls */}
        <div className="shrink-0 space-y-2 border-t border-[var(--app-sidebar-border)] bg-black/15 px-4 py-2.5 text-xs">
          <div className="text-[10px] leading-snug text-[var(--app-sidebar-muted)]">
            Executive oversight &amp; approvals only. Roster, deletions &amp; credentials stay with HR Admin.
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] font-medium text-[var(--app-sidebar-muted)]">
              Appearance
            </span>
            <div className="inline-flex items-center rounded-lg bg-black/25 p-0.5">
              <button
                type="button"
                onClick={() => onChangeTheme(switchThemeMode(theme, 'light'))}
                aria-pressed={!isDark}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  !isDark
                    ? 'bg-[var(--app-sidebar-active)] text-[#f2f7f4]'
                    : 'text-[var(--app-sidebar-muted)] hover:text-[#d7e6df]'
                }`}
              >
                <Sun className="h-3 w-3" />
                Day
              </button>
              <button
                type="button"
                onClick={() => onChangeTheme(switchThemeMode(theme, 'dark'))}
                aria-pressed={isDark}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  isDark
                    ? 'bg-[var(--app-sidebar-active)] text-[#f2f7f4]'
                    : 'text-[var(--app-sidebar-muted)] hover:text-[#d7e6df]'
                }`}
              >
                <Moon className="h-3 w-3" />
                Dusk
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2">
            {!data?.configuredViaEnv ? (
              <button
                type="button"
                onClick={() => {
                  setPwdError(null);
                  setPwdOpen(true);
                  setMobileMenuOpen(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-[#dceae3] hover:bg-[var(--app-sidebar-hover)] hover:text-white whitespace-nowrap"
              >
                <KeyRound className="h-3 w-3" />
                Password
              </button>
            ) : (
              <span className="truncate text-[10.5px] text-[var(--app-sidebar-muted)]">
                Env-managed
              </span>
            )}
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-[#dceae3] hover:bg-rose-900/50 hover:text-white whitespace-nowrap"
            >
              <LogOut className="h-3 w-3" />
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Workspace Shell */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden print:overflow-visible">
        {/* Top Bar */}
        <header className="no-print flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--app-border)] bg-[var(--app-topbar)] px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="rounded-md p-1.5 text-[var(--app-ink-secondary)] hover:bg-slate-200/70 lg:hidden dark:hover:bg-white/10"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm whitespace-nowrap">
              <span className="hidden text-[var(--app-ink-muted)] sm:inline">
                School Head Portal
              </span>
              <span className="hidden text-[var(--app-ink-muted)] opacity-50 sm:inline">/</span>
              <h2 className="truncate font-semibold text-[var(--app-ink)]">{activeNavLabel}</h2>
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
              title="Refresh data"
              aria-label="Refresh data"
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
          </div>
        </header>

        {/* Scrollable Content */}
        <main className="min-h-0 flex-1 overflow-y-auto print:overflow-visible">
          <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6">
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

            {/* Page Title Strip */}
            <div className="border-b border-[var(--app-border)] pb-4">
              <div className="text-[11px] font-medium text-[var(--app-ink-muted)]">
                Approving Authority Console · {schoolHeader.schoolName || 'DepEd School'}
              </div>
              <h1 className="mt-0.5 text-xl font-bold tracking-tight text-[var(--app-ink)] sm:text-2xl">
                {tab === 'overview' ? `Welcome, ${session.displayName}` : activeNavLabel}
              </h1>
            </div>

            {/* Filters for Leave / Travel / Locator Tables */}
            {showFilingToolbar && (
              <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
                <div className="flex flex-wrap items-center gap-2">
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
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    aria-label="Filter status"
                    className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs text-[var(--app-ink)]"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="Pending">Pending</option>
                    <option value="Endorsed">Endorsed</option>
                    <option value="Approved">Approved</option>
                    <option value="Disapproved">Disapproved</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                  <select
                    value={deptFilter}
                    onChange={(e) => setDeptFilter(e.target.value)}
                    aria-label="Filter department"
                    className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs text-[var(--app-ink)]"
                  >
                    <option value="ALL">All Departments</option>
                    {departmentOptions.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* 1. Overview */}
            {tab === 'overview' && (
              <SchoolHeadOverviewPanel
                loading={loading}
                personnel={personnel}
                documents={documents}
                leaves={leaves}
                travels={travels}
                locators={locators}
                profileUpdates={profileUpdates}
                docRequests={docRequests}
                pendingItems={pendingItems}
                recentHistory={data?.recentHistory || []}
                onNavigate={(next) => setTab(next as SchoolHeadTab)}
                onOpenPopup={() => {
                  setNewArrivalNotice(null);
                  setPopupIndex(0);
                  setPopupOpen(true);
                }}
              />
            )}

            {/* 2. Pending Queue */}
            {tab === 'queue' && (
              <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
                {pendingItems.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <CheckCircle2 className="h-9 w-9 text-teal-700 dark:text-[#7fd4b8]" />
                    <p className="mt-3 text-sm font-semibold text-[var(--app-ink)]">
                      All caught up — zero pending filings
                    </p>
                    <p className="mt-1 max-w-md text-xs text-[var(--app-ink-muted)]">
                      New Leave Applications, Travel Authorities, and Locator Slips appear here and trigger an instant approval pop-up automatically.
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
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => openPendingForm(item)}
                              className="text-xs font-medium text-[var(--app-ink-secondary)] hover:text-[var(--app-ink)] hover:underline"
                            >
                              Preview Form
                            </button>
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
                          </div>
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

            {/* 3. Leaves */}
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
                                <div className="font-semibold">{item.employeeName}</div>
                                <div className="text-[11px] text-[var(--app-ink-muted)]">
                                  {item.department}
                                  {item.positionTitle ? ` · ${item.positionTitle}` : ''}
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
                                        onClick={() =>
                                          void handleDecide(wrapPending('leave', item), 'Approved', '')
                                        }
                                        className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                                      >
                                        <Check className="inline h-3 w-3" /> Approve
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setInlineError(null);
                                          setInlineRemarks('');
                                          setInlineDecision({
                                            item: wrapPending('leave', item),
                                            decision: 'Disapproved',
                                          });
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
                                    {unlocked ? (
                                      <Printer className="h-3 w-3" />
                                    ) : (
                                      <Lock className="h-3 w-3 text-amber-600" />
                                    )}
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

            {/* 4. Travels */}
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
                                <div className="font-semibold">{item.employeeName}</div>
                                <div className="text-[11px] text-[var(--app-ink-muted)]">
                                  {item.department}
                                  {item.positionTitle ? ` · ${item.positionTitle}` : ''}
                                </div>
                              </td>
                              <td className="max-w-xs px-4 py-3">
                                <div className="truncate font-medium">{item.destination}</div>
                                <div className="truncate text-[11px] text-[var(--app-ink-muted)]">
                                  {item.purpose}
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
                                        onClick={() =>
                                          void handleDecide(wrapPending('travel', item), 'Approved', '')
                                        }
                                        className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                                      >
                                        <Check className="inline h-3 w-3" /> Approve
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setInlineError(null);
                                          setInlineRemarks('');
                                          setInlineDecision({
                                            item: wrapPending('travel', item),
                                            decision: 'Disapproved',
                                          });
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
                                    title={unlocked ? 'Download / Print Travel Authority' : 'Locked until approved'}
                                    className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-[var(--app-ink-secondary)]"
                                  >
                                    {unlocked ? (
                                      <Printer className="h-3 w-3" />
                                    ) : (
                                      <Lock className="h-3 w-3 text-amber-600" />
                                    )}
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

            {/* 5. Locator Slips */}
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
                                <div className="font-semibold">{item.employeeName}</div>
                                <div className="text-[11px] text-[var(--app-ink-muted)]">
                                  {item.department}
                                  {item.positionTitle ? ` · ${item.positionTitle}` : ''}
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
                                <div className="text-[11px] text-[var(--app-ink-muted)]">
                                  {item.timeRange || 'Whole Day'}
                                </div>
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
                                        onClick={() =>
                                          void handleDecide(wrapPending('locator', item), 'Approved', '')
                                        }
                                        className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/60 dark:text-[#7fd4b8]"
                                      >
                                        <Check className="inline h-3 w-3" /> Approve
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setInlineError(null);
                                          setInlineRemarks('');
                                          setInlineDecision({
                                            item: wrapPending('locator', item),
                                            decision: 'Disapproved',
                                          });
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
                                    title={unlocked ? 'Download / Print Locator Slip' : 'Locked until approved'}
                                    className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-[var(--app-ink-secondary)]"
                                  >
                                    {unlocked ? (
                                      <Printer className="h-3 w-3" />
                                    ) : (
                                      <Lock className="h-3 w-3 text-amber-600" />
                                    )}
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

            {/* 6. Profile Correction Requests (Approve / Disapprove) */}
            {tab === 'profile_updates' && (
              <div className="space-y-3">
                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-ink-muted)]" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search employee or field..."
                    className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 pr-3 pl-8 text-xs text-[var(--app-ink)]"
                  />
                </div>
                <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left text-xs">
                      <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">Employee</th>
                          <th className="px-4 py-2.5 font-medium">Field</th>
                          <th className="px-4 py-2.5 font-medium">Current → Requested</th>
                          <th className="px-4 py-2.5 font-medium">Status</th>
                          <th className="px-4 py-2.5 text-right font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--app-border)]">
                        {filteredProfileUpdates.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-10 text-center text-[var(--app-ink-muted)]">
                              No profile correction requests found.
                            </td>
                          </tr>
                        ) : (
                          filteredProfileUpdates.map((req) => (
                            <tr key={req.id} className="hover:bg-[var(--app-surface-muted)]/40">
                              <td className="px-4 py-3">
                                <div className="font-semibold">{req.employeeName}</div>
                                <div className="font-mono text-[10.5px] text-[var(--app-ink-muted)]">
                                  {req.controlNo}
                                </div>
                              </td>
                              <td className="px-4 py-3 font-medium">{req.fieldLabel}</td>
                              <td className="max-w-sm px-4 py-3">
                                <div className="text-[11px] text-[var(--app-ink-muted)] line-through">
                                  {req.currentValue || '(blank)'}
                                </div>
                                <div className="font-semibold text-[var(--app-ink)]">
                                  {req.newValue}
                                </div>
                                {req.remarks && (
                                  <div className="mt-0.5 text-[10.5px] text-[var(--app-ink-muted)]">
                                    Note: {req.remarks}
                                  </div>
                                )}
                              </td>
                              <td className={`px-4 py-3 font-semibold ${getStatusLabelClass(req.status)}`}>
                                <div>{req.status}</div>
                                {req.reviewerRemarks && (
                                  <div className="max-w-[160px] truncate text-[10px] font-normal text-[var(--app-ink-muted)]">
                                    {req.reviewerRemarks}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                {req.status === 'Pending' ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setProfileError(null);
                                        setProfileRemarks('');
                                        setProfileDecision({ req, status: 'Approved' });
                                      }}
                                      className="rounded-md border border-teal-600/50 px-2.5 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-50 dark:text-[#7fd4b8]"
                                    >
                                      Approve
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setProfileError(null);
                                        setProfileRemarks('');
                                        setProfileDecision({ req, status: 'Disapproved' });
                                      }}
                                      className="rounded-md border border-rose-300 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
                                    >
                                      Disapprove
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-[var(--app-ink-muted)]">
                                    {req.reviewedBy || 'Reviewed'}
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* 7. Document Requests (Read-only oversight + print ready certs) */}
            {tab === 'doc_requests' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative w-full sm:w-72">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-ink-muted)]" />
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search employee or certificate..."
                      className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 pr-3 pl-8 text-xs text-[var(--app-ink)]"
                    />
                  </div>
                  <span className="text-[11px] text-[var(--app-ink-muted)]">
                    Read-only tracking · Ready certificates can be previewed &amp; printed
                  </span>
                </div>
                <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] text-left text-xs">
                      <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">Ref. No.</th>
                          <th className="px-4 py-2.5 font-medium">Employee</th>
                          <th className="px-4 py-2.5 font-medium">Requested Certificate</th>
                          <th className="px-4 py-2.5 font-medium">Status</th>
                          <th className="px-4 py-2.5 text-right font-medium">Preview</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--app-border)]">
                        {filteredDocRequests.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-10 text-center text-[var(--app-ink-muted)]">
                              No document requests found.
                            </td>
                          </tr>
                        ) : (
                          filteredDocRequests.map((req: HrDocumentRequest) => {
                            const ready = req.status === 'Ready' || req.status === 'Released';
                            return (
                              <tr key={req.id} className="hover:bg-[var(--app-surface-muted)]/40">
                                <td className="px-4 py-3 font-mono font-semibold whitespace-nowrap">
                                  {req.controlNo}
                                </td>
                                <td className="px-4 py-3">
                                  <div className="font-semibold">{req.employeeName}</div>
                                  <div className="text-[11px] text-[var(--app-ink-muted)]">
                                    {req.department}
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  <div className="font-medium">
                                    {req.docType === 'Others' && req.otherDocType
                                      ? req.otherDocType
                                      : req.docType}
                                  </div>
                                  <div className="text-[11px] text-[var(--app-ink-muted)]">
                                    {req.purpose || '—'}
                                  </div>
                                </td>
                                <td className={`px-4 py-3 font-semibold ${getStatusLabelClass(req.status)}`}>
                                  {req.status}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => setFormRecord({ kind: 'certificate', data: req })}
                                    className="inline-flex items-center gap-1 rounded-md border border-[var(--app-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--app-ink-secondary)] hover:border-teal-600/50"
                                  >
                                    {ready ? (
                                      <>
                                        <Printer className="h-3 w-3" /> Print
                                      </>
                                    ) : (
                                      <>
                                        <Lock className="h-3 w-3 text-amber-600" /> Draft
                                      </>
                                    )}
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
              </div>
            )}

            {/* 8. Personnel & 201 Files */}
            {tab === 'personnel' && (
              <SchoolHeadPersonnelPanel
                personnel={personnel}
                documents={documents}
                onViewDoc={(doc) => void handleOpenDoc(doc)}
                onDownloadDoc={handleDownloadDoc}
                onVerifyDoc={(doc, status) => void handleVerifyDoc(doc, status)}
              />
            )}

            {/* 9. Monthly DTR Oversight */}
            {tab === 'dtr' && (
              <SchoolHeadDtrPanel
                month={dtrMonth}
                year={dtrYear}
                overview={dtrOverview}
                loading={dtrLoading}
                error={dtrError}
                onChangePeriod={(m, y) => {
                  setDtrMonth(m);
                  setDtrYear(y);
                  void loadDtrOverview(m, y);
                }}
                onRefresh={() => void loadDtrOverview(dtrMonth, dtrYear)}
                onViewDtr={(row) => void handleViewEmployeeDtr(row)}
              />
            )}

            {/* 10. School Memos */}
            {tab === 'memos' && (
              <SchoolHeadMemosPanel
                kind="memo"
                items={schoolMemos}
                memoReads={memoReads}
                totalPersonnel={personnel.length}
                onRead={(m) => void handleOpenMemo(m)}
                onDownload={handleDownloadMemo}
                onInspectReads={(m) => void handleInspectMemoReads(m)}
              />
            )}

            {/* 11. School Calendars */}
            {tab === 'calendars' && (
              <SchoolHeadMemosPanel
                kind="calendar"
                items={schoolMemos}
                memoReads={memoReads}
                totalPersonnel={personnel.length}
                onRead={(m) => void handleOpenMemo(m)}
                onDownload={handleDownloadMemo}
                onInspectReads={(m) => void handleInspectMemoReads(m)}
              />
            )}

            {/* 12. Reports & Exports */}
            {tab === 'reports' && (
              <SchoolHeadReportsPanel
                leaves={leaves}
                travels={travels}
                locators={locators}
                dtrOverview={dtrOverview}
                onLoadDtr={() => void loadDtrOverview(dtrMonth, dtrYear)}
                onToast={onToast}
              />
            )}
          </div>
        </main>
      </div>

      {/* Inline Decision Modal (Leaves / Travels / Locators) */}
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
                  placeholder="Enter reason or remarks..."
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

      {/* Profile Correction Decision Modal */}
      {profileDecision && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleProfileDecisionSubmit}
            className="w-full max-w-md rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold text-[var(--app-ink)]">
                {profileDecision.status} Profile Correction
              </h3>
              <button
                type="button"
                onClick={() => setProfileDecision(null)}
                aria-label="Close modal"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              {profileError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {profileError}
                </div>
              )}
              <p className="text-[var(--app-ink-secondary)]">
                <strong>{profileDecision.req.employeeName}</strong> requests updating{' '}
                <strong>{profileDecision.req.fieldLabel}</strong> to{' '}
                <strong>{profileDecision.req.newValue}</strong>.
              </p>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                  {profileDecision.status === 'Disapproved'
                    ? 'Reason for Disapproval *'
                    : 'Remarks (Optional)'}
                </span>
                <textarea
                  rows={2}
                  required={profileDecision.status === 'Disapproved'}
                  value={profileRemarks}
                  onChange={(e) => setProfileRemarks(e.target.value)}
                  className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)]"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setProfileDecision(null)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={profileBusy}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60 ${
                  profileDecision.status === 'Disapproved'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600'
                }`}
              >
                {profileBusy ? 'Saving...' : `Confirm ${profileDecision.status}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Memo Read Confirmations Modal */}
      {memoReadsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl">
            <div className="flex items-start justify-between gap-2 border-b border-[var(--app-border)] px-5 py-3.5">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-[var(--app-ink)]">
                  Read Confirmations
                </h3>
                <p className="truncate text-[11px] text-[var(--app-ink-muted)]">
                  {memoReadsModal.memo.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMemoReadsModal(null)}
                aria-label="Close modal"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-5 text-xs">
              {memoReadsModal.loading ? (
                <p className="py-6 text-center text-[var(--app-ink-muted)]">Loading confirmations...</p>
              ) : memoReadsModal.readers.length === 0 ? (
                <p className="py-6 text-center text-[var(--app-ink-muted)]">
                  No staff have confirmed reading this issuance yet.
                </p>
              ) : (
                <div className="divide-y divide-[var(--app-border)]">
                  {memoReadsModal.readers.map((r) => (
                    <div key={r.employeeKey} className="flex items-center justify-between gap-2 py-2.5">
                      <div>
                        <div className="font-semibold text-[var(--app-ink)]">{r.employeeName}</div>
                        <div className="text-[10.5px] text-[var(--app-ink-muted)]">
                          {r.department || 'Personnel'}
                        </div>
                      </div>
                      <span className="font-mono text-[10.5px] text-[var(--app-ink-muted)]">
                        {formatShortMonthDate(r.readAt.slice(0, 10))}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {pwdOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleChangePassword}
            className="w-full max-w-sm rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold text-[var(--app-ink)]">Change School Head Password</h3>
              <button
                type="button"
                onClick={() => setPwdOpen(false)}
                aria-label="Close modal"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              {pwdError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {pwdError}
                </div>
              )}
              <label className="block space-y-1">
                <span className="font-medium">Current Password</span>
                <input
                  type="password"
                  required
                  value={currentPwd}
                  onChange={(e) => setCurrentPwd(e.target.value)}
                  className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium">New Password (min. 8 chars)</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Confirm New Password</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setPwdOpen(false)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={pwdBusy}
                className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
              >
                {pwdBusy ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Real-Time Approval Pop-Up */}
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

      {/* Official Forms Print / Direct PDF Download Viewer */}
      <OfficialHrFormsModal
        open={Boolean(formRecord)}
        record={formRecord}
        schoolHeader={schoolHeader}
        onClose={closeFormRecord}
      />

      {/* 201 & IPCRF Inline PDF Reader */}
      <DocumentPdfReaderModal
        doc={activeDoc}
        blobUrl={activeDocBlob?.url || null}
        mimeType={activeDocBlob?.mimeType || ''}
        loadingFile={activeDocLoading}
        onClose={handleCloseDoc}
        onDownload={handleDownloadDoc}
        onVerify={(doc, status) => void handleVerifyDoc(doc, status)}
      />

      {/* School Memos & Calendars Inline PDF Reader */}
      <IssuanceReaderModal
        memo={activeMemo}
        blobUrl={activeMemoBlob?.url || null}
        mimeType={activeMemoBlob?.mimeType || ''}
        loadingFile={activeMemoLoading}
        onClose={handleCloseMemo}
        onDownload={handleDownloadMemo}
      />
    </div>
  );
}
