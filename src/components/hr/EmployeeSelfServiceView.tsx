import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileDropzone } from '../ui/FileDropzone';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  Calendar,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Eye,
  FileCheck2,
  FileText,
  FolderOpen,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  Moon,
  Pencil,
  Plane,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Sun,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { AppThemeId, isDarkTheme, switchThemeMode } from '../../utils/themes';
import type { Department } from '../../types/dtr';
import type {
  EmployeeDtrSummaryPayload,
  EmployeeSelfServicePayload,
  FilingConflictItem,
  Hr201CategoryId,
  Hr201Document,
  HrDocRequestType,
  HrDocumentRequest,
  HrLeaveApplication,
  HrLocatorSlip,
  HrLocatorType,
  HrPersonnelRecord,
  HrProfileUpdateFieldKey,
  HrSchoolMemoItem,
  HrTravelAuthority,
  HrTravelFundSource,
  HrTravelScope,
  HrTravelType,
} from '../../types/hr';
import {
  CSC_LEAVE_TYPES,
  getEligibleLeavesForEmployee,
  getLeaveRuleGuide,
  validateLeaveFilingRules,
} from '../../utils/cscLeaveRules';
import { MONTH_NAMES } from '../../utils/dtrEngine';
import {
  calculateCalendarDaysInclusive,
  calculateTimeDurationLabel,
  calculateWorkingDaysInclusive,
  compute201Completeness,
  formatShortDateRange,
  formatShortMonthDate,
  formatTime12hSimple,
  formatTimeRange12h,
  getHr201CategoryLabel,
  getStatusLabelClass,
  hasOfficialTrackingNumber,
  HR_201_CHECKLIST,
  HR_DOC_REQUEST_TYPES,
  HR_LOCATOR_TYPES,
  HR_PROFILE_UPDATE_FIELDS,
  HR_TRAVEL_FUND_SOURCES,
  HR_TRAVEL_SCOPES,
  HR_TRAVEL_TYPES,
  isApprovedForOfficialForm,
  MAX_201_FILE_BYTES,
  MAX_201_FILE_MB,
  resolveOfficialSchoolName,
  validate201FileDataUrl,
} from '../../utils/hrRules';
import {
  cancelEmployeeDocRequest,
  acknowledgeEmployeeMemo,
  cancelEmployeeLeave,
  cancelEmployeeLocator,
  cancelEmployeeTravel,
  changeEmployeePassword,
  checkEmployeeFilingOverlap,
  deleteEmployeeDocument,
  downloadEmployeeDocRequestAttachment,
  downloadEmployeeDocument,
  downloadEmployeeDtrFile,
  downloadEmployeeMemoFile,
  fetchEmployeeDocumentArrayBuffer,
  fetchEmployeeDocumentBlobUrl,
  fetchEmployeeDtrFileBlobUrl,
  fetchEmployeeMe,
  fetchEmployeeMemoBlobUrl,
  fetchEmployeeMonthlyDtr,
  logoutEmployee,
  submitEmployeeDocRequest,
  submitEmployeeLeave,
  submitEmployeeLocator,
  submitEmployeeProfileUpdate,
  submitEmployeeTravel,
  subscribeEmployeePortalStream,
  SupersedeConflictError,
  updateEmployeeDocument,
  updateEmployeeProfile,
  uploadEmployeeDocument,
} from '../../utils/employeeClient';
import { subscribePortalBroadcast } from '../../utils/portalBroadcast';
import { OfficialHrFormsModal, type OfficialHrFormRecord } from './OfficialHrFormsModal';
import { IssuanceReaderModal } from './IssuanceReaderModal';
import { DocumentPdfReaderModal } from './DocumentPdfReaderModal';
import { extractIpcrfPeriodKey } from '../../utils/ipcrfMeta';
import { readIpcrfBuffer, readIpcrfFile } from '../../utils/ipcrfReader';

interface EmployeeSelfServiceViewProps {
  theme: AppThemeId;
  onChangeTheme: (theme: AppThemeId) => void;
  onSignedOut: () => void;
  onToast: (message: string) => void;
}

type PortalTab =
  | 'vault'
  | 'ipcrf'
  | 'dtr'
  | 'credits'
  | 'leaves'
  | 'travels'
  | 'locators'
  | 'requests'
  | 'memos'
  | 'calendars'
  | 'profile';

interface PendingSupersedePrompt {
  title: string;
  conflicts: FilingConflictItem[];
  onConfirm: () => Promise<void>;
}

const PROFILE_FIELD_READERS: Record<
  HrProfileUpdateFieldKey,
  (p: HrPersonnelRecord | null, fallbackEmail: string, fallbackPos: string) => string
> = {
  email: (p, email) => p?.email || email || '',
  mobileNumber: (p) => p?.mobileNumber || '',
  residentialAddress: (p) => p?.residentialAddress || '',
  positionTitle: (p, _e, pos) => p?.positionTitle || pos || '',
  plantillaItemNo: (p) => p?.plantillaItemNo || '',
  dateOfOriginalAppointment: (p) => p?.dateOfOriginalAppointment || '',
  dateOfLastPromotion: (p) => p?.dateOfLastPromotion || '',
  tin: (p) => p?.tin || '',
  gsisNo: (p) => p?.gsisNo || '',
  philhealthNo: (p) => p?.philhealthNo || '',
  pagibigNo: (p) => p?.pagibigNo || '',
  prcLicenseNo: (p) => p?.prcLicenseNo || '',
  eligibility: (p) => p?.eligibility || '',
  highestEducation: (p) => p?.highestEducation || '',
  other: () => '',
};

export function EmployeeSelfServiceView({
  theme,
  onChangeTheme,
  onSignedOut,
  onToast,
}: EmployeeSelfServiceViewProps) {
  const [data, setData] = useState<EmployeeSelfServicePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<PortalTab>('vault');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const hasLoadedRef = useRef(false);

  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);

  // DTR viewer state
  const [dtrMonth, setDtrMonth] = useState(now.getMonth() + 1);
  const [dtrYear, setDtrYear] = useState(now.getFullYear());
  const [dtrPayload, setDtrPayload] = useState<EmployeeDtrSummaryPayload | null>(null);
  const [dtrLoading, setDtrLoading] = useState(false);
  const [dtrError, setDtrError] = useState<string | null>(null);

  // Upload 201 modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadCategory, setUploadCategory] = useState<Hr201CategoryId>('pds');
  const [uploadTitle, setUploadTitle] = useState(getHr201CategoryLabel('pds'));
  const [uploadDocNo, setUploadDocNo] = useState('');
  const [uploadDateIssued, setUploadDateIssued] = useState('');
  const [uploadExpiryDate, setUploadExpiryDate] = useState('');
  const [uploadRemarks, setUploadRemarks] = useState('');
  const [uploadFileName, setUploadFileName] = useState('');
  const [uploadFileDataUrl, setUploadFileDataUrl] = useState('');

  // Leave modal
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [leaveForm, setLeaveForm] = useState({
    leaveTypeId: 'sl_paid',
    startDate: todayIso,
    endDate: todayIso,
    commutation: 'Not Requested' as 'Not Requested' | 'Requested',
    locationDetail: '',
    leaveDetailOption: '',
    sickIllness: '',
    reason: '',
  });

  // Travel modal
  const [travelModalOpen, setTravelModalOpen] = useState(false);
  const [travelBusy, setTravelBusy] = useState(false);
  const [travelError, setTravelError] = useState<string | null>(null);
  const [travelForm, setTravelForm] = useState({
    travelScope: 'Within Division' as HrTravelScope,
    travelType: 'Official Business' as HrTravelType,
    destination: '',
    venue: '',
    permanentStation: '',
    hostOfActivity: '',
    purpose: '',
    memoReference: '',
    startDate: todayIso,
    endDate: todayIso,
    fundSource: 'School MOOE' as HrTravelFundSource,
    estimatedExpense: '0',
    itineraryNotes: '',
  });

  // Locator slip modal (uses Start/End time pickers)
  const [locatorModalOpen, setLocatorModalOpen] = useState(false);
  const [locatorBusy, setLocatorBusy] = useState(false);
  const [locatorError, setLocatorError] = useState<string | null>(null);
  const [locatorForm, setLocatorForm] = useState({
    locatorType: 'On Official Business' as HrLocatorType,
    locatorDate: todayIso,
    startTime: '08:00',
    endTime: '17:00',
    destination: '',
    permanentStation: '',
    purpose: '',
  });

  // Conflict Supersede Modal
  const [supersedePrompt, setSupersedePrompt] = useState<PendingSupersedePrompt | null>(null);
  const [supersedeBusy, setSupersedeBusy] = useState(false);

  // HR Document Request form state
  const [docReqType, setDocReqType] = useState<HrDocRequestType>('Certificate of Employment');
  const [docReqOther, setDocReqOther] = useState('');
  const [docReqPurpose, setDocReqPurpose] = useState('');
  const [docReqFirstDay, setDocReqFirstDay] = useState('');
  const [docReqFileName, setDocReqFileName] = useState('');
  const [docReqFileDataUrl, setDocReqFileDataUrl] = useState('');
  const [docReqBusy, setDocReqBusy] = useState(false);
  const [docReqError, setDocReqError] = useState<string | null>(null);

  // School Memos & Calendars filters + shared reader state
  const [memoSeriesFilter, setMemoSeriesFilter] = useState('All');
  const [memoSearch, setMemoSearch] = useState('');
  const [calendarSeriesFilter, setCalendarSeriesFilter] = useState('All');
  const [calendarSearch, setCalendarSearch] = useState('');
  const [memoPreview, setMemoPreview] = useState<{
    memo: HrSchoolMemoItem;
    blobUrl: string;
    mimeType: string;
  } | null>(null);
  const [memoPreviewLoading, setMemoPreviewLoading] = useState(false);

  // Formal 201 Correction Request state
  const [corrFieldKey, setCorrFieldKey] = useState<HrProfileUpdateFieldKey>('positionTitle');
  const [corrNewValue, setCorrNewValue] = useState('');
  const [corrRemarks, setCorrRemarks] = useState('');
  const [corrBusy, setCorrBusy] = useState(false);
  const [corrError, setCorrError] = useState<string | null>(null);

  const [printRecord, setPrintRecord] = useState<OfficialHrFormRecord | null>(null);
  const dtrFileReqRef = useRef(0);
  const activeDtrUrlRef = useRef<string | null>(null);

  // 201 Document PDF reader + quick IPCRF dropzone state
  const [docPreview, setDocPreview] = useState<{
    doc: Hr201Document;
    blobUrl: string;
    mimeType: string;
  } | null>(null);
  const [docPreviewLoading, setDocPreviewLoading] = useState(false);
  const docPreviewReqRef = useRef(0);

  const [ipcrfPeriodFilter, setIpcrfPeriodFilter] = useState('All');
  const [ipcrfSearch, setIpcrfSearch] = useState('');
  const [ipcrfUploadOpen, setIpcrfUploadOpen] = useState(false);
  const [ipcrfTitle, setIpcrfTitle] = useState('IPCRF / Performance Rating');
  const [ipcrfDocNo, setIpcrfDocNo] = useState('');
  const [ipcrfDateIssued, setIpcrfDateIssued] = useState('');
  const [ipcrfFileName, setIpcrfFileName] = useState('');
  const [ipcrfFileDataUrl, setIpcrfFileDataUrl] = useState('');
  const [ipcrfReading, setIpcrfReading] = useState(false);
  const [ipcrfBusy, setIpcrfBusy] = useState(false);
  const [ipcrfError, setIpcrfError] = useState<string | null>(null);
  const [ipcrfRereadingId, setIpcrfRereadingId] = useState<number | null>(null);
  const [ipcrfEditDoc, setIpcrfEditDoc] = useState<Hr201Document | null>(null);
  const [ipcrfEditTitle, setIpcrfEditTitle] = useState('');
  const [ipcrfEditDocNo, setIpcrfEditDocNo] = useState('');
  const [ipcrfEditDate, setIpcrfEditDate] = useState('');
  const [ipcrfEditBusy, setIpcrfEditBusy] = useState(false);
  const [ipcrfEditError, setIpcrfEditError] = useState<string | null>(null);

  // Profile self-service form
  const [profileForm, setProfileForm] = useState({
    bloodType: '',
    mobileNumber: '',
    email: '',
    residentialAddress: '',
    emergencyContactName: '',
    emergencyContactRelation: '',
    emergencyContactPhone: '',
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const profileDirtyRef = useRef(false);
  const portalRefreshInFlightRef = useRef(false);
  const liveTabRef = useRef(tab);
  const liveDtrPeriodRef = useRef({ month: dtrMonth, year: dtrYear });
  liveTabRef.current = tab;
  liveDtrPeriodRef.current = { month: dtrMonth, year: dtrYear };

  // Password change modal
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const loadPortal = useCallback(async (options?: { silent?: boolean }) => {
    if (options?.silent && portalRefreshInFlightRef.current) return;
    portalRefreshInFlightRef.current = true;
    if (!hasLoadedRef.current && !options?.silent) {
      setLoading(true);
    }
    if (!options?.silent) {
      setLoadError(null);
    }
    try {
      const payload = await fetchEmployeeMe();
      hasLoadedRef.current = true;
      setData(payload);
      setLoadError(null);
      if (!profileDirtyRef.current) {
        setProfileForm({
          bloodType: payload.profile?.bloodType || '',
          mobileNumber: payload.profile?.mobileNumber || '',
          email: payload.profile?.email || payload.session.googleEmail || '',
          residentialAddress: payload.profile?.residentialAddress || '',
          emergencyContactName: payload.profile?.emergencyContactName || '',
          emergencyContactRelation: payload.profile?.emergencyContactRelation || '',
          emergencyContactPhone: payload.profile?.emergencyContactPhone || '',
        });
      }
      if (payload.profile?.dateOfOriginalAppointment && !docReqFirstDay) {
        setDocReqFirstDay(payload.profile.dateOfOriginalAppointment);
      }
      if (payload.session.mustChangePassword) {
        setPwdOpen(true);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load your portal.';
      if (!options?.silent) {
        setLoadError(msg);
      }
      if (/session has expired|sign-in required/i.test(msg)) {
        await logoutEmployee();
        onSignedOut();
      }
    } finally {
      portalRefreshInFlightRef.current = false;
      setLoading(false);
    }
  }, [onSignedOut, docReqFirstDay]);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  // Clean up memo preview, 201 document preview, and uploaded DTR object URLs on unmount or replacement
  useEffect(() => {
    return () => {
      if (memoPreview?.blobUrl) {
        URL.revokeObjectURL(memoPreview.blobUrl);
      }
    };
  }, [memoPreview]);

  useEffect(() => {
    return () => {
      if (docPreview?.blobUrl) {
        URL.revokeObjectURL(docPreview.blobUrl);
      }
    };
  }, [docPreview]);

  useEffect(() => {
    return () => {
      if (activeDtrUrlRef.current) {
        URL.revokeObjectURL(activeDtrUrlRef.current);
        activeDtrUrlRef.current = null;
      }
    };
  }, []);

  const loadMonthlyDtr = useCallback(
    async (m: number, y: number, options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setDtrLoading(true);
        setDtrError(null);
      }
      try {
        const result = await fetchEmployeeMonthlyDtr(m, y);
        setDtrPayload(result);
        setDtrError(null);
      } catch (err) {
        if (!options?.silent) {
          setDtrError(err instanceof Error ? err.message : 'Unable to load monthly DTR.');
        }
      } finally {
        if (!options?.silent) {
          setDtrLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (tab === 'dtr' && data) {
      void loadMonthlyDtr(dtrMonth, dtrYear);
    }
  }, [tab, dtrMonth, dtrYear, data?.session.employeeKey, loadMonthlyDtr]);

  // Seamless cross-portal synchronization for Employee Portal (SSE + BroadcastChannel + focus + poll)
  useEffect(() => {
    let timer: number | null = null;
    let lastFocusSyncAt = Date.now();

    const triggerSilentSync = (domain?: string) => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(() => {
        timer = null;
        void loadPortal({ silent: true });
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
          void loadMonthlyDtr(m, y, { silent: true });
        }
      }, 220);
    };

    const unsubSse = subscribeEmployeePortalStream({
      onSyncEvent: (evt) => triggerSilentSync(evt.domain),
    });

    const unsubBroadcast = subscribePortalBroadcast((msg) => {
      const currentKey = data?.session.employeeKey;
      if (msg.employeeKey && currentKey && msg.employeeKey !== currentKey) return;
      triggerSilentSync(msg.domain);
    });

    const handleFocusSync = () => {
      if (document.visibilityState === 'hidden') return;
      const nowMs = Date.now();
      if (nowMs - lastFocusSyncAt < 4000) return;
      lastFocusSyncAt = nowMs;
      triggerSilentSync();
    };

    window.addEventListener('focus', handleFocusSync);
    document.addEventListener('visibilitychange', handleFocusSync);
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        void loadPortal({ silent: true });
      }
    }, 25_000);

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.clearInterval(pollTimer);
      window.removeEventListener('focus', handleFocusSync);
      document.removeEventListener('visibilitychange', handleFocusSync);
      unsubSse();
      unsubBroadcast();
    };
  }, [loadPortal, loadMonthlyDtr, data?.session.employeeKey]);

  const isDark = isDarkTheme(theme);
  const toggleTheme = () => {
    onChangeTheme(switchThemeMode(theme, isDark ? 'light' : 'dark'));
  };

  const docStats = useMemo(
    () => compute201Completeness(data?.documents || []),
    [data?.documents]
  );

  const employeeDescriptor = useMemo(() => {
    const dept = (data?.session.department || 'JHS') as Department;
    const category = data?.balances?.category || data?.employeeEligibility?.personnelCategory;
    const profileGender =
      data?.profile?.gender && data.profile.gender !== 'unspecified'
        ? data.profile.gender
        : data?.employeeEligibility?.gender || 'unspecified';
    const profileCivilStatus =
      data?.profile?.civilStatus && data.profile.civilStatus !== 'unspecified'
        ? data.profile.civilStatus
        : data?.employeeEligibility?.civilStatus || 'unspecified';
    const profileSoloParent = Boolean(
      data?.profile?.isSoloParent || data?.employeeEligibility?.isSoloParent
    );
    return {
      department: dept === 'NTP' || category === 'non_teaching' ? ('NTP' as Department) : dept,
      positionTitle: data?.profile?.positionTitle || data?.session.positionTitle || '',
      personnelCategory: category,
      gender: profileGender,
      civilStatus: profileCivilStatus,
      isSoloParent: profileSoloParent,
    };
  }, [data]);

  const eligibleLeaves = useMemo(
    () => getEligibleLeavesForEmployee(employeeDescriptor),
    [employeeDescriptor]
  );

  const selectedLeaveDef = useMemo(
    () =>
      eligibleLeaves.find((r) => r.leave.id === leaveForm.leaveTypeId)?.leave ||
      CSC_LEAVE_TYPES.find((l) => l.id === leaveForm.leaveTypeId) ||
      eligibleLeaves[0]?.leave ||
      CSC_LEAVE_TYPES[0],
    [eligibleLeaves, leaveForm.leaveTypeId]
  );

  const leaveRuleGuide = useMemo(
    () => getLeaveRuleGuide(selectedLeaveDef.id),
    [selectedLeaveDef.id]
  );

  const leaveWorkingDays = useMemo(
    () => calculateWorkingDaysInclusive(leaveForm.startDate, leaveForm.endDate),
    [leaveForm.startDate, leaveForm.endDate]
  );

  const liveLeaveValidation = useMemo(
    () =>
      validateLeaveFilingRules({
        leaveTypeId: selectedLeaveDef.id,
        startDate: leaveForm.startDate,
        endDate: leaveForm.endDate,
        workingDays: leaveWorkingDays,
        todayIso,
        allowBackdated: false,
        employee: employeeDescriptor,
        existingLeaves: data?.leaveApplications,
        availableCredits: data?.balances
          ? {
              vlRemaining: data.balances.vlAvailable,
              wellnessRemaining: data.balances.wellnessRemaining,
              splRemaining: data.balances.splRemaining,
            }
          : undefined,
      }),
    [
      selectedLeaveDef.id,
      leaveForm.startDate,
      leaveForm.endDate,
      leaveWorkingDays,
      todayIso,
      employeeDescriptor,
      data?.leaveApplications,
      data?.balances,
    ]
  );

  const travelDays = useMemo(
    () => calculateCalendarDaysInclusive(travelForm.startDate, travelForm.endDate),
    [travelForm.startDate, travelForm.endDate]
  );

  const locatorDurationLabel = useMemo(
    () => calculateTimeDurationLabel(locatorForm.startTime, locatorForm.endTime),
    [locatorForm.startTime, locatorForm.endTime]
  );

  const locatorFormattedTimeRange = useMemo(
    () => formatTimeRange12h(locatorForm.startTime, locatorForm.endTime),
    [locatorForm.startTime, locatorForm.endTime]
  );

  const schoolMemoItems = useMemo(
    () => (data?.schoolMemos || []).filter((m) => m.kind === 'memo'),
    [data?.schoolMemos]
  );

  const schoolCalendarItems = useMemo(
    () => (data?.schoolMemos || []).filter((m) => m.kind === 'calendar'),
    [data?.schoolMemos]
  );

  const memoSeriesOptions = useMemo(() => {
    const set = new Set<string>();
    for (const m of schoolMemoItems) {
      if (m.series) set.add(m.series);
    }
    return ['All', ...Array.from(set).sort((a, b) => b.localeCompare(a))];
  }, [schoolMemoItems]);

  const calendarSeriesOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of schoolCalendarItems) {
      if (c.series) set.add(c.series);
    }
    return ['All', ...Array.from(set).sort((a, b) => b.localeCompare(a))];
  }, [schoolCalendarItems]);

  const latestCalendarMemo = useMemo(
    () => schoolCalendarItems[0] || null,
    [schoolCalendarItems]
  );

  const filteredMemos = useMemo(() => {
    const q = memoSearch.trim().toLowerCase();
    return schoolMemoItems.filter((m) => {
      if (memoSeriesFilter !== 'All' && m.series !== memoSeriesFilter) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.memoNumber.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        (m.extractedText || '').toLowerCase().includes(q)
      );
    });
  }, [schoolMemoItems, memoSeriesFilter, memoSearch]);

  const filteredCalendars = useMemo(() => {
    const q = calendarSearch.trim().toLowerCase();
    return schoolCalendarItems.filter((c) => {
      if (calendarSeriesFilter !== 'All' && c.series !== calendarSeriesFilter) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.calendarMonth.toLowerCase().includes(q) ||
        c.memoNumber.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        (c.extractedText || '').toLowerCase().includes(q)
      );
    });
  }, [schoolCalendarItems, calendarSeriesFilter, calendarSearch]);

  const ipcrfDocs = useMemo(
    () =>
      (data?.documents || [])
        .filter((d) => d.category === 'ipcrf')
        .sort((a, b) => (b.dateIssued || b.createdAt || '').localeCompare(a.dateIssued || a.createdAt || '')),
    [data?.documents]
  );

  const getIpcrfPeriodKey = (doc: Hr201Document): string => extractIpcrfPeriodKey(doc);

  const ipcrfPeriodOptions = useMemo(() => {
    const set = new Set<string>();
    for (const d of ipcrfDocs) {
      const p = getIpcrfPeriodKey(d);
      if (p) set.add(p);
    }
    return ['All', ...Array.from(set).sort((a, b) => b.localeCompare(a))];
  }, [ipcrfDocs]);

  const filteredIpcrfDocs = useMemo(() => {
    const q = ipcrfSearch.trim().toLowerCase();
    return ipcrfDocs.filter((d) => {
      if (ipcrfPeriodFilter !== 'All' && getIpcrfPeriodKey(d) !== ipcrfPeriodFilter) return false;
      if (!q) return true;
      return (
        d.documentTitle.toLowerCase().includes(q) ||
        d.documentNumber.toLowerCase().includes(q) ||
        (d.fileName || '').toLowerCase().includes(q) ||
        d.verificationStatus.toLowerCase().includes(q)
      );
    });
  }, [ipcrfDocs, ipcrfPeriodFilter, ipcrfSearch]);

  const corrCurrentValue = useMemo(() => {
    const reader = PROFILE_FIELD_READERS[corrFieldKey];
    return reader(
      data?.profile || null,
      data?.session.googleEmail || '',
      data?.session.positionTitle || ''
    );
  }, [corrFieldKey, data]);

  const openLeaveModalWithType = (leaveTypeId?: string) => {
    setLeaveError(null);
    if (leaveTypeId) {
      setLeaveForm((prev) => ({
        ...prev,
        leaveTypeId,
        startDate: prev.startDate < todayIso ? todayIso : prev.startDate,
        endDate: prev.endDate < todayIso ? todayIso : prev.endDate,
      }));
    }
    setLeaveModalOpen(true);
  };

  const openUploadForCategory = (cat: Hr201CategoryId) => {
    setUploadError(null);
    setUploadCategory(cat);
    setUploadTitle(getHr201CategoryLabel(cat));
    setUploadDocNo('');
    setUploadDateIssued('');
    setUploadExpiryDate('');
    setUploadRemarks('');
    setUploadFileName('');
    setUploadFileDataUrl('');
    setUploadOpen(true);
  };

  const handle201FileSelected = (file: File | undefined) => {
    setUploadError(null);
    if (!file) return;
    if (file.size > MAX_201_FILE_BYTES) {
      setUploadError(`File exceeds the ${MAX_201_FILE_MB} MB upload limit.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const check = validate201FileDataUrl(result);
      if (!check.ok) {
        setUploadError(check.error || 'Unsupported file format.');
        return;
      }
      setUploadFileName(file.name);
      setUploadFileDataUrl(result);
    };
    reader.readAsDataURL(file);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    if (!uploadTitle.trim()) {
      setUploadError('Enter a document title.');
      return;
    }
    if (!uploadFileDataUrl) {
      setUploadError('Choose a PDF, JPEG, PNG, or WebP file to upload.');
      return;
    }
    setUploadBusy(true);
    try {
      const item = await uploadEmployeeDocument({
        category: uploadCategory,
        documentTitle: uploadTitle.trim(),
        documentNumber: uploadDocNo.trim(),
        dateIssued: uploadDateIssued,
        expiryDate: uploadExpiryDate,
        fileName: uploadFileName,
        fileDataUrl: uploadFileDataUrl,
        remarks: uploadRemarks.trim(),
      });
      setData((prev) => (prev ? { ...prev, documents: [item, ...prev.documents] } : prev));
      setUploadOpen(false);
      onToast('Document uploaded and sent to HR for verification.');
      void loadPortal();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to upload file.');
    } finally {
      setUploadBusy(false);
    }
  };

  const handleDeleteDoc = async (doc: Hr201Document) => {
    try {
      await deleteEmployeeDocument(doc.id);
      setData((prev) =>
        prev ? { ...prev, documents: prev.documents.filter((d) => d.id !== doc.id) } : prev
      );
      onToast('Removed pending upload.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete document.');
    }
  };

  const handleDownloadDoc = async (doc: Hr201Document) => {
    try {
      await downloadEmployeeDocument(doc);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to download document.');
    }
  };

  const handleOpenDocPreview = async (doc: Hr201Document) => {
    if (!doc.hasFile) return;
    if (docPreview?.blobUrl) {
      URL.revokeObjectURL(docPreview.blobUrl);
    }
    const reqId = ++docPreviewReqRef.current;
    setDocPreview({ doc, blobUrl: '', mimeType: doc.mimeType || 'application/pdf' });
    setDocPreviewLoading(true);
    try {
      const result = await fetchEmployeeDocumentBlobUrl(doc);
      if (docPreviewReqRef.current !== reqId) {
        URL.revokeObjectURL(result.url);
        return;
      }
      setDocPreview({ doc, blobUrl: result.url, mimeType: result.mimeType });
    } catch (err) {
      if (docPreviewReqRef.current === reqId) {
        setDocPreview(null);
      }
      onToast(err instanceof Error ? err.message : 'Unable to preview document.');
    } finally {
      if (docPreviewReqRef.current === reqId) {
        setDocPreviewLoading(false);
      }
    }
  };

  const handleIpcrfFileSelected = async (file: File | undefined) => {
    setIpcrfError(null);
    if (!file) return;
    if (file.size > MAX_201_FILE_BYTES) {
      setIpcrfError(`File exceeds the ${MAX_201_FILE_MB} MB upload limit.`);
      return;
    }
    setIpcrfReading(true);
    try {
      const parsed = await readIpcrfFile(file, [], {
        fallbackTitle: 'IPCRF / Performance Rating',
      });
      setIpcrfFileName(parsed.fileName);
      setIpcrfFileDataUrl(parsed.fileDataUrl);
      if (parsed.documentTitle) setIpcrfTitle(parsed.documentTitle);
      setIpcrfDocNo(parsed.documentNumber || '');
      setIpcrfDateIssued(parsed.dateReviewed || '');
    } catch (err) {
      setIpcrfError(err instanceof Error ? err.message : 'Unsupported file format.');
    } finally {
      setIpcrfReading(false);
    }
  };

  const handleIpcrfSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIpcrfError(null);
    if (!ipcrfTitle.trim()) {
      setIpcrfError('Enter an IPCRF rating period or document title.');
      return;
    }
    if (!ipcrfFileDataUrl) {
      setIpcrfError('Drop or select an IPCRF PDF or image file.');
      return;
    }
    setIpcrfBusy(true);
    try {
      const item = await uploadEmployeeDocument({
        category: 'ipcrf',
        documentTitle: ipcrfTitle.trim(),
        documentNumber: ipcrfDocNo.trim(),
        dateIssued: ipcrfDateIssued,
        fileName: ipcrfFileName,
        fileDataUrl: ipcrfFileDataUrl,
      });
      setData((prev) => (prev ? { ...prev, documents: [item, ...prev.documents] } : prev));
      setIpcrfTitle('IPCRF / Performance Rating');
      setIpcrfDocNo('');
      setIpcrfDateIssued('');
      setIpcrfFileName('');
      setIpcrfFileDataUrl('');
      setIpcrfUploadOpen(false);
      onToast('IPCRF uploaded and sent to HR for verification.');
      void loadPortal();
    } catch (err) {
      setIpcrfError(err instanceof Error ? err.message : 'Unable to upload IPCRF.');
    } finally {
      setIpcrfBusy(false);
    }
  };

  const handleRereadPendingIpcrf = async (doc: Hr201Document) => {
    if (!doc.hasFile || doc.verificationStatus !== 'Pending') return;
    setIpcrfRereadingId(doc.id);
    try {
      const buffer = await fetchEmployeeDocumentArrayBuffer(doc);
      const { meta, readMethod } = await readIpcrfBuffer(buffer, doc.fileName, [], doc.documentTitle);
      if (readMethod !== 'pdf-text') {
        onToast(`No readable PDF text layer found in ${doc.fileName}. Use Edit to update manually.`);
        return;
      }
      const updated = await updateEmployeeDocument(doc.id, {
        documentTitle: meta.documentTitle || doc.documentTitle,
        documentNumber: meta.documentNumber,
        dateIssued: meta.dateReviewed,
      });
      setData((prev) =>
        prev
          ? { ...prev, documents: prev.documents.map((d) => (d.id === updated.id ? updated : d)) }
          : prev
      );
      onToast(
        `Corrected from PDF: ${updated.documentTitle}${updated.dateIssued ? ` · Rated ${updated.dateIssued}` : ' · Date of Review blank'}`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to re-read IPCRF PDF.');
    } finally {
      setIpcrfRereadingId(null);
    }
  };

  const openIpcrfEdit = (doc: Hr201Document) => {
    setIpcrfEditError(null);
    setIpcrfEditDoc(doc);
    setIpcrfEditTitle(doc.documentTitle);
    setIpcrfEditDocNo(doc.documentNumber);
    setIpcrfEditDate(doc.dateIssued);
  };

  const handleSaveIpcrfEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ipcrfEditDoc) return;
    setIpcrfEditError(null);
    if (!ipcrfEditTitle.trim()) {
      setIpcrfEditError('Rating period / title is required.');
      return;
    }
    setIpcrfEditBusy(true);
    try {
      const updated = await updateEmployeeDocument(ipcrfEditDoc.id, {
        documentTitle: ipcrfEditTitle.trim(),
        documentNumber: ipcrfEditDocNo.trim(),
        dateIssued: ipcrfEditDate.trim(),
      });
      setData((prev) =>
        prev
          ? { ...prev, documents: prev.documents.map((d) => (d.id === updated.id ? updated : d)) }
          : prev
      );
      setIpcrfEditDoc(null);
      onToast('Updated IPCRF details.');
    } catch (err) {
      setIpcrfEditError(err instanceof Error ? err.message : 'Unable to update IPCRF details.');
    } finally {
      setIpcrfEditBusy(false);
    }
  };

  const handleClosePrintRecord = useCallback(() => {
    dtrFileReqRef.current += 1;
    if (activeDtrUrlRef.current) {
      URL.revokeObjectURL(activeDtrUrlRef.current);
      activeDtrUrlRef.current = null;
    }
    setPrintRecord(null);
  }, []);

  const handleOpenDtrPreview = async () => {
    if (!dtrPayload?.summary) return;
    const summary = dtrPayload.summary;
    const hasUploaded = Boolean(dtrPayload.hasUploadedFile);
    const reqId = ++dtrFileReqRef.current;
    if (activeDtrUrlRef.current) {
      URL.revokeObjectURL(activeDtrUrlRef.current);
      activeDtrUrlRef.current = null;
    }

    setPrintRecord({
      kind: 'dtr',
      data: summary,
      scheduleSummary: dtrPayload.scheduleSummary,
      hasUploadedFile: hasUploaded,
      uploadedFileUrl: null,
      uploadedFileName: dtrPayload.uploadedFileName,
      uploadedFileMimeType: dtrPayload.uploadedFileMimeType,
      loadingUploadedFile: hasUploaded,
      onDownloadUploadedFile: () => {
        void downloadEmployeeDtrFile(
          summary.month,
          summary.year,
          dtrPayload.uploadedFileName || 'DTR.pdf'
        ).catch((err) => {
          onToast(err instanceof Error ? err.message : 'Unable to download uploaded DTR.');
        });
      },
    });

    if (!hasUploaded) return;
    try {
      const result = await fetchEmployeeDtrFileBlobUrl(summary.month, summary.year);
      if (dtrFileReqRef.current !== reqId) {
        URL.revokeObjectURL(result.url);
        return;
      }
      activeDtrUrlRef.current = result.url;
      setPrintRecord((prev) =>
        prev && prev.kind === 'dtr'
          ? {
              ...prev,
              uploadedFileUrl: result.url,
              uploadedFileMimeType: result.mimeType,
              loadingUploadedFile: false,
            }
          : prev
      );
    } catch (err) {
      if (dtrFileReqRef.current === reqId) {
        setPrintRecord((prev) =>
          prev && prev.kind === 'dtr'
            ? { ...prev, hasUploadedFile: false, loadingUploadedFile: false }
            : prev
        );
        onToast(err instanceof Error ? err.message : 'Unable to load uploaded DTR PDF.');
      }
    }
  };

  const performLeaveSubmit = async (confirmSupersede: boolean) => {
    const item = await submitEmployeeLeave({
      leaveTypeId: selectedLeaveDef.id,
      leaveTypeLabel: selectedLeaveDef.label,
      withPay: selectedLeaveDef.withPay,
      startDate: leaveForm.startDate,
      endDate: leaveForm.endDate,
      commutation: leaveForm.commutation,
      locationDetail: leaveForm.locationDetail.trim(),
      leaveDetailOption: leaveForm.leaveDetailOption.trim(),
      sickIllness: leaveForm.sickIllness.trim(),
      reason: leaveForm.reason.trim(),
      confirmSupersede,
    });
    setLeaveModalOpen(false);
    setSupersedePrompt(null);
    setTab('leaves');
    onToast(`Submitted leave request (${item.controlNo}) for School Head approval.`);
    await loadPortal();
  };

  const handleLeaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeaveError(null);
    if (!liveLeaveValidation.ok) {
      setLeaveError(liveLeaveValidation.error || 'Leave application violates CSC filing rules.');
      return;
    }
    setLeaveBusy(true);
    try {
      const conflicts = await checkEmployeeFilingOverlap({
        startDate: leaveForm.startDate,
        endDate: leaveForm.endDate,
      });
      if (conflicts.length > 0) {
        setSupersedePrompt({
          title: 'Conflicting Active Filings Detected',
          conflicts,
          onConfirm: () => performLeaveSubmit(true),
        });
        return;
      }
      await performLeaveSubmit(false);
    } catch (err) {
      if (err instanceof SupersedeConflictError) {
        setSupersedePrompt({
          title: 'Conflicting Active Filings Detected',
          conflicts: err.conflicts,
          onConfirm: () => performLeaveSubmit(true),
        });
      } else {
        setLeaveError(err instanceof Error ? err.message : 'Unable to submit leave request.');
      }
    } finally {
      setLeaveBusy(false);
    }
  };

  const handleCancelLeave = async (item: HrLeaveApplication) => {
    try {
      const updated = await cancelEmployeeLeave(item.id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              leaveApplications: prev.leaveApplications.map((l) =>
                l.id === updated.id ? updated : l
              ),
            }
          : prev
      );
      onToast(`Cancelled ${item.controlNo}`);
      void loadPortal();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to cancel leave.');
    }
  };

  const performTravelSubmit = async (confirmSupersede: boolean) => {
    const item = await submitEmployeeTravel({
      travelScope: travelForm.travelScope,
      travelType: travelForm.travelType,
      destination: travelForm.destination.trim(),
      venue: travelForm.venue.trim(),
      permanentStation:
        travelForm.permanentStation.trim() ||
        resolveOfficialSchoolName(data?.schoolHeader.schoolName),
      hostOfActivity: travelForm.hostOfActivity.trim(),
      purpose: travelForm.purpose.trim(),
      memoReference: travelForm.memoReference.trim(),
      startDate: travelForm.startDate,
      endDate: travelForm.endDate,
      fundSource: travelForm.fundSource,
      estimatedExpense: Math.max(0, Number(travelForm.estimatedExpense) || 0),
      itineraryNotes: travelForm.itineraryNotes.trim(),
      confirmSupersede,
    });
    setTravelModalOpen(false);
    setSupersedePrompt(null);
    setTab('travels');
    onToast(`Submitted travel request (${item.controlNo}) for School Head approval.`);
    await loadPortal();
  };

  const handleTravelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTravelError(null);
    if (travelForm.startDate < todayIso) {
      setTravelError(`Backdated Authority to Travel is not allowed (${travelForm.startDate} < ${todayIso}).`);
      return;
    }
    if (!travelForm.destination.trim() || !travelForm.purpose.trim()) {
      setTravelError('Destination and purpose are required.');
      return;
    }
    if (travelDays <= 0) {
      setTravelError('Return date must be on or after the departure date.');
      return;
    }
    setTravelBusy(true);
    try {
      const conflicts = await checkEmployeeFilingOverlap({
        startDate: travelForm.startDate,
        endDate: travelForm.endDate,
      });
      if (conflicts.length > 0) {
        setSupersedePrompt({
          title: 'Conflicting Active Filings Detected',
          conflicts,
          onConfirm: () => performTravelSubmit(true),
        });
        return;
      }
      await performTravelSubmit(false);
    } catch (err) {
      if (err instanceof SupersedeConflictError) {
        setSupersedePrompt({
          title: 'Conflicting Active Filings Detected',
          conflicts: err.conflicts,
          onConfirm: () => performTravelSubmit(true),
        });
      } else {
        setTravelError(err instanceof Error ? err.message : 'Unable to submit travel request.');
      }
    } finally {
      setTravelBusy(false);
    }
  };

  const handleCancelTravel = async (item: HrTravelAuthority) => {
    try {
      const updated = await cancelEmployeeTravel(item.id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              travelAuthorities: prev.travelAuthorities.map((t) =>
                t.id === updated.id ? updated : t
              ),
            }
          : prev
      );
      onToast(`Cancelled ${item.controlNo}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to cancel travel request.');
    }
  };

  const performLocatorSubmit = async (confirmSupersede: boolean) => {
    const item = await submitEmployeeLocator({
      locatorType: locatorForm.locatorType,
      locatorDate: locatorForm.locatorDate,
      timeRange: locatorFormattedTimeRange || 'Whole Day',
      destination: locatorForm.destination.trim(),
      permanentStation:
        locatorForm.permanentStation.trim() ||
        resolveOfficialSchoolName(data?.schoolHeader.schoolName),
      purpose: locatorForm.purpose.trim(),
      confirmSupersede,
    });
    setLocatorModalOpen(false);
    setSupersedePrompt(null);
    setTab('locators');
    onToast(`Submitted Locator Slip (${item.controlNo}) for School Head approval.`);
    await loadPortal();
  };

  const handleLocatorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocatorError(null);
    if (locatorForm.locatorDate < todayIso) {
      setLocatorError(`Backdated Locator Slip is not allowed (${locatorForm.locatorDate} < ${todayIso}).`);
      return;
    }
    if (!locatorDurationLabel) {
      setLocatorError('End time must be later than start time.');
      return;
    }
    if (!locatorForm.locatorDate || !locatorForm.destination.trim() || !locatorForm.purpose.trim()) {
      setLocatorError('Date, destination, and purpose of travel are required.');
      return;
    }
    setLocatorBusy(true);
    try {
      const conflicts = await checkEmployeeFilingOverlap({
        startDate: locatorForm.locatorDate,
        endDate: locatorForm.locatorDate,
      });
      if (conflicts.length > 0) {
        setSupersedePrompt({
          title: 'Conflicting Active Filings Detected',
          conflicts,
          onConfirm: () => performLocatorSubmit(true),
        });
        return;
      }
      await performLocatorSubmit(false);
    } catch (err) {
      if (err instanceof SupersedeConflictError) {
        setSupersedePrompt({
          title: 'Conflicting Active Filings Detected',
          conflicts: err.conflicts,
          onConfirm: () => performLocatorSubmit(true),
        });
      } else {
        setLocatorError(err instanceof Error ? err.message : 'Unable to submit locator slip.');
      }
    } finally {
      setLocatorBusy(false);
    }
  };

  const handleCancelLocator = async (item: HrLocatorSlip) => {
    try {
      const updated = await cancelEmployeeLocator(item.id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              locatorSlips: (prev.locatorSlips || []).map((l) =>
                l.id === updated.id ? updated : l
              ),
            }
          : prev
      );
      onToast(`Cancelled ${item.controlNo}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to cancel locator slip.');
    }
  };

  const handleDocReqFileSelected = (file: File | undefined) => {
    setDocReqError(null);
    if (!file) return;
    if (file.size > MAX_201_FILE_BYTES) {
      setDocReqError(`Attachment exceeds the ${MAX_201_FILE_MB} MB upload limit.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const check = validate201FileDataUrl(result);
      if (!check.ok) {
        setDocReqError(check.error || 'Unsupported file format.');
        return;
      }
      setDocReqFileName(file.name);
      setDocReqFileDataUrl(result);
    };
    reader.readAsDataURL(file);
  };

  const handleDocRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDocReqError(null);
    if (!docReqPurpose.trim()) {
      setDocReqError('Enter the purpose for this document request.');
      return;
    }
    if (docReqType === 'Certificate of First Day of Service' && !docReqFirstDay) {
      setDocReqError('First Day of Service date is required.');
      return;
    }
    if (docReqType === 'Others' && !docReqOther.trim()) {
      setDocReqError('Specify the requested document type.');
      return;
    }
    setDocReqBusy(true);
    try {
      const item = await submitEmployeeDocRequest({
        docType: docReqType,
        otherDocType: docReqType === 'Others' ? docReqOther.trim() : '',
        purpose: docReqPurpose.trim(),
        firstDayOfService: docReqFirstDay,
        attachmentFileName: docReqFileName,
        attachmentDataUrl: docReqFileDataUrl,
      });
      setData((prev) =>
        prev ? { ...prev, hrRequests: [item, ...(prev.hrRequests || [])] } : prev
      );
      setDocReqPurpose('');
      setDocReqOther('');
      setDocReqFileName('');
      setDocReqFileDataUrl('');
      onToast(`Submitted HR document request (${item.controlNo}).`);
    } catch (err) {
      setDocReqError(err instanceof Error ? err.message : 'Unable to submit document request.');
    } finally {
      setDocReqBusy(false);
    }
  };

  const handleCancelDocRequest = async (reqItem: HrDocumentRequest) => {
    try {
      const updated = await cancelEmployeeDocRequest(reqItem.id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              hrRequests: (prev.hrRequests || []).map((r) =>
                r.id === updated.id ? updated : r
              ),
            }
          : prev
      );
      onToast(`Cancelled ${reqItem.controlNo}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to cancel request.');
    }
  };

  const handleOpenMemoPreview = async (memo: HrSchoolMemoItem) => {
    if (memoPreview?.blobUrl) {
      URL.revokeObjectURL(memoPreview.blobUrl);
    }
    if (!memo.hasFile) {
      setMemoPreview({ memo, blobUrl: '', mimeType: 'text/plain' });
      return;
    }
    setMemoPreview({ memo, blobUrl: '', mimeType: memo.mimeType || 'application/pdf' });
    setMemoPreviewLoading(true);
    try {
      const result = await fetchEmployeeMemoBlobUrl(memo.id);
      setMemoPreview({ memo, blobUrl: result.url, mimeType: result.mimeType });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to preview document.');
    } finally {
      setMemoPreviewLoading(false);
    }
  };

  const [memoAckBusyId, setMemoAckBusyId] = useState<number | null>(null);
  const handleAcknowledgeMemo = async (memo: HrSchoolMemoItem) => {
    setMemoAckBusyId(memo.id);
    try {
      const receipt = await acknowledgeEmployeeMemo(memo.id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              memoReads: {
                ...(prev.memoReads || {}),
                [receipt.memoId]: receipt.readAt,
              },
            }
          : prev
      );
      onToast(`Marked "${memo.title}" as read.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to confirm read receipt.');
    } finally {
      setMemoAckBusyId(null);
    }
  };

  const handleProfileUpdateRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCorrError(null);
    if (!corrNewValue.trim()) {
      setCorrError('Enter the corrected / updated value.');
      return;
    }
    setCorrBusy(true);
    try {
      const item = await submitEmployeeProfileUpdate({
        fieldKey: corrFieldKey,
        currentValue: corrCurrentValue,
        newValue: corrNewValue.trim(),
        remarks: corrRemarks.trim(),
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              profileUpdateRequests: [item, ...(prev.profileUpdateRequests || [])],
            }
          : prev
      );
      setCorrNewValue('');
      setCorrRemarks('');
      onToast(`Submitted 201 correction request (${item.controlNo}) for HR approval.`);
    } catch (err) {
      setCorrError(err instanceof Error ? err.message : 'Unable to submit correction request.');
    } finally {
      setCorrBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const updated = await updateEmployeeProfile(profileForm);
      profileDirtyRef.current = false;
      setData((prev) => (prev ? { ...prev, profile: updated } : prev));
      onToast('Contact details updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update contact details.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    if (newPassword.length < 8) {
      setPwdError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('New passwords do not match.');
      return;
    }
    setPwdBusy(true);
    try {
      await changeEmployeePassword(currentPassword, newPassword);
      setData((prev) =>
        prev
          ? {
              ...prev,
              session: { ...prev.session, mustChangePassword: false, hasPassword: true },
            }
          : prev
      );
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwdOpen(false);
      onToast('Password updated successfully.');
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setPwdBusy(false);
    }
  };

  const handleSignOut = async () => {
    await logoutEmployee();
    onSignedOut();
  };

  const pendingLeaves = (data?.leaveApplications || []).filter(
    (l) => l.status === 'Pending' || l.status === 'Endorsed'
  ).length;
  const pendingTravels = (data?.travelAuthorities || []).filter(
    (t) => t.status === 'Pending' || t.status === 'Endorsed'
  ).length;
  const pendingLocators = (data?.locatorSlips || []).filter(
    (l) => l.status === 'Pending' || l.status === 'Endorsed'
  ).length;
  const pendingDocRequests = (data?.hrRequests || []).filter(
    (r) => r.status === 'Pending' || r.status === 'Processing'
  ).length;
  const balances = data?.balances;

  const navGroups: Array<{
    title: string;
    items: Array<{
      id: PortalTab;
      label: string;
      icon: typeof FolderOpen;
      count?: number;
    }>;
  }> = [
    {
      title: 'Records & Time',
      items: [
        { id: 'vault', label: '201 Files', icon: FolderOpen, count: data?.documents.length || 0 },
        { id: 'ipcrf', label: 'IPCRF', icon: ClipboardCheck, count: ipcrfDocs.length },
        { id: 'dtr', label: 'My DTR', icon: Clock },
        { id: 'credits', label: 'Credits & Wellness', icon: Award },
      ],
    },
    {
      title: 'Filings & Requests',
      items: [
        {
          id: 'leaves',
          label: 'Leaves',
          icon: CalendarPlus,
          count: data?.leaveApplications.length || 0,
        },
        {
          id: 'travels',
          label: 'Travels',
          icon: Plane,
          count: data?.travelAuthorities.length || 0,
        },
        {
          id: 'locators',
          label: 'Locators',
          icon: MapPin,
          count: data?.locatorSlips?.length || 0,
        },
        {
          id: 'requests',
          label: 'HR Requests',
          icon: FileCheck2,
          count: data?.hrRequests?.length || 0,
        },
      ],
    },
    {
      title: 'School & Account',
      items: [
        {
          id: 'memos',
          label: 'School Memos',
          icon: Megaphone,
          count: schoolMemoItems.length,
        },
        {
          id: 'calendars',
          label: 'School Calendars',
          icon: Calendar,
          count: schoolCalendarItems.length,
        },
        { id: 'profile', label: 'My Profile', icon: User },
      ],
    },
  ];

  const activeNavItem =
    navGroups.flatMap((g) => g.items).find((item) => item.id === tab) || navGroups[0].items[0];

  return (
    <div className="app-canvas-bg flex h-screen overflow-hidden text-[var(--app-ink)] print:h-auto print:overflow-visible">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="no-print fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Employee Self-Service Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 flex h-full w-72 shrink-0 flex-col border-r border-[var(--app-sidebar-border)] bg-[var(--app-sidebar)] text-[var(--app-sidebar-ink)] transition-transform duration-200 lg:static lg:w-[268px] lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--app-sidebar-border)] px-4">
          <button
            type="button"
            onClick={() => {
              setTab('vault');
              setMobileMenuOpen(false);
            }}
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2e6b59] text-[#eef7f3] shadow-xs">
              <User className="h-4 w-4" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[13.5px] font-bold tracking-tight text-[#f2f7f4]">
                Employee Portal
              </div>
              <div className="truncate text-[10.5px] font-medium text-[var(--app-sidebar-muted)]">
                {data?.schoolHeader.schoolName || 'HR Management Portal'}
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-md p-1 text-[var(--app-sidebar-muted)] hover:bg-[var(--app-sidebar-hover)] hover:text-[#f2f7f4] lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Logged-in Employee Context Strip */}
        <button
          type="button"
          onClick={() => {
            setTab('profile');
            setMobileMenuOpen(false);
          }}
          title="View My Profile"
          className="shrink-0 border-b border-[var(--app-sidebar-border)] bg-black/15 px-4 py-2.5 text-left transition-colors hover:bg-black/25"
        >
          <div className="truncate text-[11.5px] font-bold leading-snug text-[#eef7f3]">
            {loading ? 'Loading profile...' : data?.session.employeeName || 'Employee'}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-[var(--app-sidebar-muted)]">
            {data?.session.department || 'Personnel'}
            {data?.session.empNo ? ` · ID ${data.session.empNo}` : ''}
          </div>
        </button>

        {/* Grouped Navigation Items */}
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
                            active ? 'text-[#9ce0ca]' : 'text-[var(--app-sidebar-muted)]'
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
          <div className="flex items-center justify-between gap-2">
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
            {data?.session.hasPassword ? (
              <button
                type="button"
                onClick={() => {
                  setPwdError(null);
                  setPwdOpen(true);
                  setMobileMenuOpen(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-[#dceae3] transition-colors hover:bg-[var(--app-sidebar-hover)] hover:text-white whitespace-nowrap"
              >
                <KeyRound className="h-3 w-3" />
                Password
              </button>
            ) : (
              <span className="truncate text-[11px] text-[var(--app-sidebar-muted)]">
                Self-Service
              </span>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-[#dceae3] transition-colors hover:bg-rose-900/50 hover:text-white whitespace-nowrap"
            >
              <LogOut className="h-3 w-3" />
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden print:overflow-visible">
        {/* Top Bar */}
        <header className="no-print flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--app-border)] bg-[var(--app-topbar)] px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md p-1.5 text-[var(--app-ink-secondary)] hover:bg-slate-200/70 dark:hover:bg-white/10 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm whitespace-nowrap">
              <span className="hidden text-[var(--app-ink-muted)] sm:inline">
                Employee Self-Service
              </span>
              <span className="hidden text-[var(--app-ink-muted)] opacity-50 sm:inline">/</span>
              <h2 className="truncate font-semibold text-[var(--app-ink)]">
                {activeNavItem.label}
              </h2>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {data?.session.hasPassword && (
              <button
                type="button"
                onClick={() => {
                  setPwdError(null);
                  setPwdOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--app-ink-secondary)] hover:border-teal-600/50 hover:text-[var(--app-ink)] whitespace-nowrap"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Password</span>
              </button>
            )}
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
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--app-ink)] hover:border-rose-400/70 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto print:overflow-visible">
          <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6">
          {loadError && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              <span className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {loadError}
              </span>
              <button
                type="button"
                onClick={() => void loadPortal()}
                className="rounded-md border border-rose-300 px-2.5 py-1 font-semibold"
              >
                Retry
              </button>
            </div>
          )}

          {/* Greeting & Primary Actions */}
          <div className="flex flex-col justify-between gap-4 border-b border-[var(--app-border)] pb-5 sm:flex-row sm:items-end">
            <div className="space-y-1">
              <div className="text-xs font-medium text-[var(--app-ink-muted)]">
                {data?.session.department || 'Personnel'}
                {data?.session.empNo ? ` · ID ${data.session.empNo}` : ''}
                {data?.session.positionTitle ? ` · ${data.session.positionTitle}` : ''}
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-[var(--app-ink)]">
                {loading ? 'Loading your records...' : `Welcome, ${data?.session.employeeName}`}
              </h1>
              <p className="text-sm text-[var(--app-ink-secondary)]">
                Inspect your DTR &amp; leave balances, file leaves/travels/locators, request certificates, and view school memoranda.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openLeaveModalWithType()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/50 whitespace-nowrap"
              >
                <CalendarPlus className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                File Leave
              </button>
              <button
                type="button"
                onClick={() => {
                  setTravelError(null);
                  setTravelForm((prev) => ({
                    ...prev,
                    permanentStation: prev.permanentStation || data?.schoolHeader.schoolName || '',
                  }));
                  setTravelModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/50 whitespace-nowrap"
              >
                <Plane className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                Request Travel
              </button>
              <button
                type="button"
                onClick={() => {
                  setLocatorError(null);
                  setLocatorForm((prev) => ({
                    ...prev,
                    permanentStation: prev.permanentStation || data?.schoolHeader.schoolName || '',
                  }));
                  setLocatorModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 whitespace-nowrap"
              >
                <MapPin className="h-3.5 w-3.5" />
                Request Locator
              </button>
            </div>
          </div>

          {/* 6-Column Summary Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 lg:gap-3">
            <button
              type="button"
              onClick={() => setTab('vault')}
              className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 text-left transition-colors hover:border-teal-600/50"
            >
              <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
                <span>My 201 Readiness</span>
                <FolderOpen className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : `${docStats.percentage}%`}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)] tabular-nums">
                {docStats.presentRequired}/{docStats.totalRequired} required items
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTab('credits')}
              className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 text-left transition-colors hover:border-teal-600/50"
            >
              <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
                <span>{balances?.category === 'non_teaching' ? 'VL / SL Balance' : 'VSC & Wellness'}</span>
                <Award className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
                {loading || !balances
                  ? '—'
                  : balances.category === 'non_teaching'
                  ? `${balances.vlAvailable.toFixed(1)} / ${balances.slAvailable.toFixed(1)}`
                  : `${balances.vscAvailable.toFixed(1)}d`}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)] tabular-nums">
                Wellness: {balances ? `${balances.wellnessRemaining} of 5 left` : '—'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTab('leaves')}
              className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 text-left transition-colors hover:border-teal-600/50"
            >
              <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
                <span>Active Filings</span>
                <CalendarPlus className="h-4 w-4 text-amber-700 dark:text-amber-300" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : pendingLeaves + pendingTravels + pendingLocators}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)] tabular-nums">
                {pendingLeaves} leave · {pendingTravels} travel · {pendingLocators} locator
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTab('requests')}
              className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 text-left transition-colors hover:border-teal-600/50"
            >
              <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
                <span>Doc Requests</span>
                <FileCheck2 className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : pendingDocRequests}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)] tabular-nums">
                {data?.hrRequests?.length || 0} total certificates
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTab('memos')}
              className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 text-left transition-colors hover:border-teal-600/50"
            >
              <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
                <span>School Memos</span>
                <Megaphone className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : schoolMemoItems.length}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-[var(--app-ink-muted)]">
                Official circulars
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTab('calendars')}
              className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 text-left transition-colors hover:border-teal-600/50"
            >
              <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
                <span>Calendars</span>
                <Calendar className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : schoolCalendarItems.length}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-[var(--app-ink-muted)]">
                {latestCalendarMemo
                  ? latestCalendarMemo.calendarMonth || latestCalendarMemo.title
                  : 'Monthly schedule'}
              </div>
            </button>
          </div>

          {/* TAB: 201 FILES VAULT */}
          {tab === 'vault' && (
            <div className="space-y-5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
              <div className="flex flex-col justify-between gap-3 rounded-lg bg-[var(--app-surface-muted)]/60 p-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold">Required 201 File Checklist</span>
                    <span className="font-mono font-semibold text-teal-700 dark:text-[#7fd4b8] tabular-nums">
                      {docStats.presentRequired}/{docStats.totalRequired} ({docStats.percentage}%)
                    </span>
                  </div>
                  <progress
                    value={docStats.percentage}
                    max={100}
                    className="h-2 w-full overflow-hidden rounded-full accent-teal-700 dark:accent-teal-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => openUploadForCategory('pds')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload File
                </button>
              </div>

              {/* Quick link to dedicated IPCRF view */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-600/25 bg-teal-50/40 px-4 py-3 dark:border-teal-500/30 dark:bg-teal-950/20">
                <div className="flex items-center gap-2.5 text-xs">
                  <ClipboardCheck className="h-4 w-4 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
                  <div>
                    <span className="font-semibold text-[var(--app-ink)]">
                      IPCRF / Performance Ratings
                    </span>
                    <span className="ml-2 text-[var(--app-ink-muted)] tabular-nums">
                      ({ipcrfDocs.length} uploaded)
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('ipcrf')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold text-teal-700 hover:border-teal-600/50 dark:text-[#7fd4b8]"
                >
                  Open IPCRF View
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {HR_201_CHECKLIST.map((item) => {
                  const matched = (data?.documents || []).filter((d) => d.category === item.id);
                  const verified = matched.some((d) => d.verificationStatus === 'Verified');
                  return (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-2 rounded-lg border border-[var(--app-border)] px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold">
                          {verified ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--app-ink-muted)]" />
                          )}
                          <span className="truncate">{item.label}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)]">
                          {item.required ? 'Required' : 'Optional'} ·{' '}
                          {matched.length > 0 ? `${matched.length} uploaded` : 'Missing'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openUploadForCategory(item.id)}
                        className="shrink-0 rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium hover:border-teal-600/50"
                      >
                        <Plus className="inline h-3 w-3" /> Add
                      </button>
                    </div>
                  );
                })}
              </div>

              <div>
                <h3 className="mb-2.5 text-xs font-semibold">My Uploaded Documents</h3>
                {!data?.documents.length ? (
                  <div className="rounded-lg border border-[var(--app-border)] px-4 py-8 text-center text-xs text-[var(--app-ink-muted)]">
                    No files uploaded yet. Click any checklist item above to attach a PDF or image scan.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-[var(--app-border)]">
                    <table className="w-full min-w-[560px] text-left text-xs">
                      <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                        <tr>
                          <th className="px-4 py-2 font-medium">Document</th>
                          <th className="px-3 py-2 font-medium">Dates / Ref</th>
                          <th className="px-3 py-2 font-medium">HR Status</th>
                          <th className="px-4 py-2 text-right font-medium">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--app-border)]">
                        {data.documents.map((doc) => (
                          <tr key={doc.id}>
                            <td className="px-4 py-2.5">
                              <div className="font-semibold">{doc.documentTitle}</div>
                              <div className="text-[11px] text-[var(--app-ink-muted)]">
                                {getHr201CategoryLabel(doc.category)}
                                {doc.fileName ? ` · ${doc.fileName}` : ''}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-[var(--app-ink-secondary)] tabular-nums">
                              <div>{doc.documentNumber || '—'}</div>
                              <div className="text-[var(--app-ink-muted)]">
                                {doc.dateIssued ? `Issued ${doc.dateIssued}` : ''}
                                {doc.expiryDate ? ` · Exp ${doc.expiryDate}` : ''}
                              </div>
                            </td>
                            <td className={`px-3 py-2.5 font-semibold whitespace-nowrap ${getStatusLabelClass(doc.verificationStatus)}`}>
                              {doc.verificationStatus}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                {doc.hasFile && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => void handleOpenDocPreview(doc)}
                                      className="inline-flex items-center gap-1 rounded border border-[var(--app-border)] px-2 py-1 text-[11px] font-semibold text-teal-700 hover:border-teal-600/50 dark:text-[#7fd4b8]"
                                    >
                                      <Eye className="h-3 w-3" />
                                      View
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleDownloadDoc(doc)}
                                      aria-label={`Download ${doc.documentTitle}`}
                                      className="rounded border border-[var(--app-border)] p-1 hover:border-teal-600/50"
                                    >
                                      <Download className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                )}
                                {doc.verificationStatus === 'Pending' && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteDoc(doc)}
                                    aria-label={`Delete ${doc.documentTitle}`}
                                    className="rounded border border-[var(--app-border)] p-1 text-rose-700 hover:border-rose-400 dark:text-rose-300"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: MY DTR (CS FORM 48) */}
          {tab === 'dtr' && (
            <div className="space-y-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
              <div className="flex flex-col justify-between gap-3 border-b border-[var(--app-border)] pb-4 sm:flex-row sm:items-center">
                <div>
                  <h3 className="text-sm font-semibold">My Daily Time Record (CS Form No. 48)</h3>
                  <p className="text-xs text-[var(--app-ink-muted)]">
                    Official attendance timestamps, tardiness, undertime, and posted leaves/OBs synced from school DTR records.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="DTR Month"
                    value={dtrMonth}
                    onChange={(e) => setDtrMonth(Number(e.target.value))}
                    className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs font-medium"
                  >
                    {MONTH_NAMES.map((mName, idx) => (
                      <option key={mName} value={idx + 1}>
                        {mName}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    aria-label="DTR Year"
                    min={2020}
                    max={2099}
                    value={dtrYear}
                    onChange={(e) => setDtrYear(Number(e.target.value) || now.getFullYear())}
                    className="w-20 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 font-mono text-xs font-medium"
                  />
                  {dtrPayload?.summary && (
                    <button
                      type="button"
                      onClick={() => void handleOpenDtrPreview()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      {dtrPayload.hasUploadedFile ? 'View Uploaded DTR (PDF)' : 'View DTR (PDF)'}
                    </button>
                  )}
                </div>
              </div>

              {dtrError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {dtrError}
                </div>
              )}

              {dtrLoading ? (
                <div className="space-y-2 py-6">
                  {[1, 2, 3, 4].map((n) => (
                    <div key={n} className="h-8 animate-pulse rounded bg-[var(--app-surface-muted)]" />
                  ))}
                </div>
              ) : !dtrPayload?.matched || !dtrPayload.summary ? (
                <div className="rounded-lg border border-[var(--app-border)] px-6 py-12 text-center text-xs text-[var(--app-ink-muted)]">
                  Your HR employee account could not be matched to a DTR DataSet record yet. Contact HR to sync your Employee No. or name.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-3">
                      <div className="text-[11px] text-[var(--app-ink-muted)]">Days With Log</div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums">
                        {
                          dtrPayload.summary.days.filter(
                            (d) =>
                              d.entry.amIn ||
                              d.entry.pmOut ||
                              (d.entry.excuseType && d.entry.excuseType !== 'none')
                          ).length
                        }
                      </div>
                    </div>
                    <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-3">
                      <div className="text-[11px] text-[var(--app-ink-muted)]">Late Minutes</div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums">
                        {dtrPayload.summary.totalLateMins}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-3">
                      <div className="text-[11px] text-[var(--app-ink-muted)]">Undertime Mins</div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums">
                        {dtrPayload.summary.totalUtMins}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-3">
                      <div className="text-[11px] text-[var(--app-ink-muted)]">Absent Days</div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums">
                        {dtrPayload.summary.totalAbsentDaysCount}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-3">
                      <div className="text-[11px] text-[var(--app-ink-muted)]">Form 7 Total</div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums">
                        {dtrPayload.summary.form7DyHrMi}
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-[var(--app-border)]">
                    <table className="w-full min-w-[680px] text-left text-xs tabular-nums">
                      <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                        <tr>
                          <th className="px-3 py-2 font-medium">Day</th>
                          <th className="px-3 py-2 font-medium">AM In</th>
                          <th className="px-3 py-2 font-medium">AM Out</th>
                          <th className="px-3 py-2 font-medium">PM In</th>
                          <th className="px-3 py-2 font-medium">PM Out</th>
                          <th className="px-3 py-2 font-medium">Tardy / UT</th>
                          <th className="px-3 py-2 font-medium">Status / Remarks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--app-border)]">
                        {dtrPayload.summary.days.map((d) => {
                          const remark =
                            d.entry.rawRemark ||
                            (d.status === 'weekend'
                              ? 'Rest Day'
                              : d.status === 'absent'
                              ? 'Absent'
                              : d.status === 'full_present'
                              ? 'Present'
                              : d.status === 'blank_unimported'
                              ? '—'
                              : '');
                          return (
                            <tr key={d.day} className="hover:bg-[var(--app-surface-muted)]/40">
                              <td className="px-3 py-1.5 font-mono font-semibold">
                                {String(d.day).padStart(2, '0')} · {d.weekdayLabel}
                              </td>
                              <td className="px-3 py-1.5 font-mono">
                                {d.entry.amIn ? formatTime12hSimple(d.entry.amIn) : '—'}
                              </td>
                              <td className="px-3 py-1.5 font-mono">
                                {d.entry.amOut ? formatTime12hSimple(d.entry.amOut) : '—'}
                              </td>
                              <td className="px-3 py-1.5 font-mono">
                                {d.entry.pmIn ? formatTime12hSimple(d.entry.pmIn) : '—'}
                              </td>
                              <td className="px-3 py-1.5 font-mono">
                                {d.entry.pmOut ? formatTime12hSimple(d.entry.pmOut) : '—'}
                              </td>
                              <td className="px-3 py-1.5 font-mono">
                                {d.totalDedMins > 0 ? `${d.totalDedMins}m` : '—'}
                              </td>
                              <td className="px-3 py-1.5 text-[var(--app-ink-secondary)]">
                                {remark}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB: LEAVE CREDITS & WELLNESS TRACKER */}
          {tab === 'credits' && (
            <div className="space-y-5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5">
              <div className="flex flex-col justify-between gap-3 border-b border-[var(--app-border)] pb-4 sm:flex-row sm:items-center">
                <div>
                  <h3 className="text-sm font-semibold">Leave Credits &amp; 5-Day Wellness Leave Tracker</h3>
                  <p className="text-xs text-[var(--app-ink-muted)]">
                    Balances combine synced HR credits with your filed &amp; posted requests ({balances?.creditsAsOf || todayIso}).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openLeaveModalWithType('wellness')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                  File Wellness Leave
                </button>
              </div>

              {!balances ? (
                <div className="py-8 text-center text-xs text-[var(--app-ink-muted)]">
                  Leave credit breakdown unavailable.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {balances.category === 'teaching' ? (
                      <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-4">
                        <div className="text-xs text-[var(--app-ink-muted)]">
                          Vacation Service Credits (VSC)
                        </div>
                        <div className="mt-1 font-mono text-2xl font-bold tabular-nums">
                          {balances.vscAvailable.toFixed(2)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)]">
                          Used for Sick Leave w/ Pay
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-4">
                          <div className="text-xs text-[var(--app-ink-muted)]">Vacation Leave (VL)</div>
                          <div className="mt-1 font-mono text-2xl font-bold tabular-nums">
                            {balances.vlAvailable.toFixed(2)}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)]">
                            Includes Forced Leave deductions
                          </div>
                        </div>
                        <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-4">
                          <div className="text-xs text-[var(--app-ink-muted)]">Sick Leave (SL)</div>
                          <div className="mt-1 font-mono text-2xl font-bold tabular-nums">
                            {balances.slAvailable.toFixed(2)}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)]">
                            Cumulative earned balance
                          </div>
                        </div>
                        <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-4">
                          <div className="text-xs text-[var(--app-ink-muted)]">
                            Special Privilege Leave (SPL)
                          </div>
                          <div className="mt-1 font-mono text-2xl font-bold tabular-nums">
                            {balances.splRemaining} / 3
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)]">
                            {balances.splUsed} day(s) availed this year
                          </div>
                        </div>
                      </>
                    )}
                    <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 p-4">
                      <div className="text-xs text-[var(--app-ink-muted)]">
                        Wellness Leave (DO 002 s. 2026)
                      </div>
                      <div className="mt-1 font-mono text-2xl font-bold tabular-nums">
                        {balances.wellnessRemaining} / 5
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)]">
                        {balances.wellnessUsed} used · max 3 consecutive days
                      </div>
                    </div>
                  </div>

                  <div>
                    <h4 className="mb-2.5 text-xs font-semibold">
                      5-Day Annual Wellness Leave Slots ({new Date().getFullYear()})
                    </h4>
                    <div className="overflow-x-auto rounded-lg border border-[var(--app-border)]">
                      <table className="w-full min-w-[540px] text-left text-xs tabular-nums">
                        <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                          <tr>
                            <th className="px-4 py-2 font-medium">Slot</th>
                            <th className="px-3 py-2 font-medium">Control No.</th>
                            <th className="px-3 py-2 font-medium">Inclusive Date(s)</th>
                            <th className="px-3 py-2 font-medium">Purpose / Notes</th>
                            <th className="px-4 py-2 font-medium">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--app-border)]">
                          {balances.wellnessSlots.map((slot) => (
                            <tr key={slot.slotIndex}>
                              <td className="px-4 py-2.5 font-semibold">{slot.label}</td>
                              <td className="px-3 py-2.5 font-mono text-[11px]">
                                {slot.controlNo || '—'}
                              </td>
                              <td className="px-3 py-2.5">{slot.dateRange || 'Available'}</td>
                              <td className="px-3 py-2.5 text-[var(--app-ink-secondary)]">
                                {slot.purpose || 'Open wellness day'}
                              </td>
                              <td className={`px-4 py-2.5 font-semibold ${getStatusLabelClass(slot.status === 'Available' ? 'Verified' : slot.status)}`}>
                                {slot.status}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB: LEAVE APPLICATIONS */}
          {tab === 'leaves' && (
            <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
              <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
                <h3 className="text-sm font-semibold">My Leave Applications</h3>
                <button
                  type="button"
                  onClick={() => openLeaveModalWithType()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                  File Leave
                </button>
              </div>
              {!data?.leaveApplications.length ? (
                <div className="px-6 py-12 text-center text-xs text-[var(--app-ink-muted)]">
                  You have not filed any leave applications yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[620px] text-left text-xs">
                    <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                      <tr>
                        <th className="px-5 py-2.5 font-medium">Control No.</th>
                        <th className="px-4 py-2.5 font-medium">Leave Type</th>
                        <th className="px-4 py-2.5 font-medium">Inclusive Dates</th>
                        <th className="px-4 py-2.5 font-medium">Days</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-5 py-2.5 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--app-border)]">
                      {data.leaveApplications.map((item) => {
                        const hasTracking = hasOfficialTrackingNumber(item.controlNo);
                        const printable = isApprovedForOfficialForm(item.status);
                        return (
                          <tr key={item.id}>
                            <td className="px-5 py-3 tabular-nums">
                              {hasTracking ? (
                                <span className="font-mono font-semibold">{item.controlNo}</span>
                              ) : (
                                <div>
                                  <span className="font-semibold text-amber-700 dark:text-amber-300">
                                    Pending Approval
                                  </span>
                                  <div className="font-mono text-[10px] text-[var(--app-ink-muted)]">
                                    Ref: {item.controlNo}
                                  </div>
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-semibold">{item.leaveTypeLabel}</div>
                              {item.approverRemarks && (
                                <div
                                  className={`text-[11px] ${
                                    item.status === 'Disapproved'
                                      ? 'font-medium text-rose-700 dark:text-rose-300'
                                      : 'text-[var(--app-ink-muted)]'
                                  }`}
                                >
                                  {item.status === 'Disapproved' ? 'Reason: ' : 'Remark: '}
                                  {item.approverRemarks}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                              {formatShortDateRange(item.startDate, item.endDate)}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums">{item.workingDays}</td>
                            <td className={`px-4 py-3 font-semibold whitespace-nowrap ${getStatusLabelClass(item.status)}`}>
                              {item.status}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setPrintRecord({ kind: 'leave', data: item })}
                                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
                                    printable
                                      ? 'border-[var(--app-border)] hover:border-teal-600/50'
                                      : 'border-[var(--app-border)] text-[var(--app-ink-muted)] hover:border-amber-500/50'
                                  }`}
                                >
                                  {printable ? (
                                    <Printer className="h-3 w-3" />
                                  ) : (
                                    <Lock className="h-3 w-3" />
                                  )}
                                  {printable ? 'Official Form' : 'Form Locked'}
                                </button>
                                {item.status === 'Pending' && (
                                  <button
                                    type="button"
                                    onClick={() => void handleCancelLeave(item)}
                                    className="rounded border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-rose-700 hover:border-rose-400 dark:text-rose-300"
                                  >
                                    Cancel
                                  </button>
                                )}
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
          )}

          {/* TAB: AUTHORITY TO TRAVEL */}
          {tab === 'travels' && (
            <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
              <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
                <h3 className="text-sm font-semibold">My Authority to Travel Requests</h3>
                <button
                  type="button"
                  onClick={() => {
                    setTravelError(null);
                    setTravelForm((prev) => ({
                      ...prev,
                      permanentStation: prev.permanentStation || data?.schoolHeader.schoolName || '',
                    }));
                    setTravelModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                >
                  <Plane className="h-3.5 w-3.5" />
                  Request Travel
                </button>
              </div>
              {!data?.travelAuthorities.length ? (
                <div className="px-6 py-12 text-center text-xs text-[var(--app-ink-muted)]">
                  No authority to travel requests submitted yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                      <tr>
                        <th className="px-5 py-2.5 font-medium">Control No.</th>
                        <th className="px-4 py-2.5 font-medium">Destination &amp; Purpose</th>
                        <th className="px-4 py-2.5 font-medium">Dates</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-5 py-2.5 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--app-border)]">
                      {data.travelAuthorities.map((item) => {
                        const hasTracking = hasOfficialTrackingNumber(item.controlNo);
                        const printable = isApprovedForOfficialForm(item.status);
                        return (
                          <tr key={item.id}>
                            <td className="px-5 py-3 tabular-nums">
                              {hasTracking ? (
                                <span className="font-mono font-semibold">{item.controlNo}</span>
                              ) : (
                                <div>
                                  <span className="font-semibold text-amber-700 dark:text-amber-300">
                                    Pending Approval
                                  </span>
                                  <div className="font-mono text-[10px] text-[var(--app-ink-muted)]">
                                    Ref: {item.controlNo}
                                  </div>
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-semibold">{item.destination}</div>
                              <div className="line-clamp-1 text-[11px] text-[var(--app-ink-muted)]">
                                {item.travelScope} · {item.purpose}
                              </div>
                              {item.approverRemarks && (
                                <div
                                  className={`mt-0.5 text-[11px] ${
                                    item.status === 'Disapproved'
                                      ? 'font-medium text-rose-700 dark:text-rose-300'
                                      : 'text-[var(--app-ink-muted)]'
                                  }`}
                                >
                                  {item.status === 'Disapproved' ? 'Reason: ' : 'Remark: '}
                                  {item.approverRemarks}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                              {formatShortDateRange(item.startDate, item.endDate)}
                            </td>
                            <td className={`px-4 py-3 font-semibold whitespace-nowrap ${getStatusLabelClass(item.status)}`}>
                              {item.status}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setPrintRecord({ kind: 'travel', data: item })}
                                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
                                    printable
                                      ? 'border-[var(--app-border)] hover:border-teal-600/50'
                                      : 'border-[var(--app-border)] text-[var(--app-ink-muted)] hover:border-amber-500/50'
                                  }`}
                                >
                                  {printable ? (
                                    <Printer className="h-3 w-3" />
                                  ) : (
                                    <Lock className="h-3 w-3" />
                                  )}
                                  {printable ? 'Official Form' : 'Form Locked'}
                                </button>
                                {item.status === 'Pending' && (
                                  <button
                                    type="button"
                                    onClick={() => void handleCancelTravel(item)}
                                    className="rounded border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-rose-700 hover:border-rose-400 dark:text-rose-300"
                                  >
                                    Cancel
                                  </button>
                                )}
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
          )}

          {/* TAB: LOCATOR SLIPS */}
          {tab === 'locators' && (
            <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
              <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
                <h3 className="text-sm font-semibold">My Locator Slips</h3>
                <button
                  type="button"
                  onClick={() => {
                    setLocatorError(null);
                    setLocatorForm((prev) => ({
                      ...prev,
                      permanentStation: prev.permanentStation || data?.schoolHeader.schoolName || '',
                    }));
                    setLocatorModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                >
                  <MapPin className="h-3.5 w-3.5" />
                  Request Locator
                </button>
              </div>
              {!data?.locatorSlips?.length ? (
                <div className="px-6 py-12 text-center text-xs text-[var(--app-ink-muted)]">
                  No locator slips filed yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                      <tr>
                        <th className="px-5 py-2.5 font-medium">Control No.</th>
                        <th className="px-4 py-2.5 font-medium">Type &amp; Destination</th>
                        <th className="px-4 py-2.5 font-medium">Date &amp; Time</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-5 py-2.5 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--app-border)]">
                      {data.locatorSlips.map((item) => {
                        const hasTracking = hasOfficialTrackingNumber(item.controlNo);
                        const printable = isApprovedForOfficialForm(item.status);
                        return (
                          <tr key={item.id}>
                            <td className="px-5 py-3 tabular-nums">
                              {hasTracking ? (
                                <span className="font-mono font-semibold">{item.controlNo}</span>
                              ) : (
                                <div>
                                  <span className="font-semibold text-amber-700 dark:text-amber-300">
                                    Pending Approval
                                  </span>
                                  <div className="font-mono text-[10px] text-[var(--app-ink-muted)]">
                                    Ref: {item.controlNo}
                                  </div>
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-semibold">{item.destination}</div>
                              <div className="line-clamp-1 text-[11px] text-[var(--app-ink-muted)]">
                                {item.locatorType} · {item.purpose}
                              </div>
                              {item.approverRemarks && (
                                <div
                                  className={`mt-0.5 text-[11px] ${
                                    item.status === 'Disapproved'
                                      ? 'font-medium text-rose-700 dark:text-rose-300'
                                      : 'text-[var(--app-ink-muted)]'
                                  }`}
                                >
                                  {item.status === 'Disapproved' ? 'Reason: ' : 'Remark: '}
                                  {item.approverRemarks}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                              <div>{formatShortMonthDate(item.locatorDate)}</div>
                              {item.timeRange && (
                                <div className="text-[11px] text-[var(--app-ink-muted)]">
                                  {item.timeRange}
                                </div>
                              )}
                            </td>
                            <td className={`px-4 py-3 font-semibold whitespace-nowrap ${getStatusLabelClass(item.status)}`}>
                              {item.status}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setPrintRecord({ kind: 'locator', data: item })}
                                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
                                    printable
                                      ? 'border-[var(--app-border)] hover:border-teal-600/50'
                                      : 'border-[var(--app-border)] text-[var(--app-ink-muted)] hover:border-amber-500/50'
                                  }`}
                                >
                                  {printable ? (
                                    <Printer className="h-3 w-3" />
                                  ) : (
                                    <Lock className="h-3 w-3" />
                                  )}
                                  {printable ? 'Official Form' : 'Form Locked'}
                                </button>
                                {item.status === 'Pending' && (
                                  <button
                                    type="button"
                                    onClick={() => void handleCancelLocator(item)}
                                    className="rounded border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-rose-700 hover:border-rose-400 dark:text-rose-300"
                                  >
                                    Cancel
                                  </button>
                                )}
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
          )}

          {/* TAB: HR DOCUMENT & CERTIFICATE REQUESTS */}
          {tab === 'requests' && (
            <div className="space-y-5">
              <form
                onSubmit={handleDocRequestSubmit}
                className="space-y-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5"
              >
                <div className="border-b border-[var(--app-border)] pb-3">
                  <h3 className="text-sm font-semibold">Request Official HR Certificate / Document</h3>
                  <p className="text-xs text-[var(--app-ink-muted)]">
                    Certificates become printable in A4 official DepEd format once marked Ready or Released by HR.
                  </p>
                </div>

                {docReqError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                    {docReqError}
                  </div>
                )}

                {docReqType === 'Certificate of Authenticated Appointment' &&
                  data?.hasAppointment201 === false && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300/60 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200">
                      <span className="flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        No Appointment / Assumption file is currently in your 201 Vault. You may upload it first or attach a copy below.
                      </span>
                      <button
                        type="button"
                        onClick={() => setTab('vault')}
                        className="rounded border border-amber-400 px-2.5 py-1 font-semibold"
                      >
                        Open 201 Vault
                      </button>
                    </div>
                  )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Document Type *">
                    <select
                      value={docReqType}
                      onChange={(e) => setDocReqType(e.target.value as HrDocRequestType)}
                      className={inputCls}
                    >
                      {HR_DOC_REQUEST_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </Field>

                  {docReqType === 'Certificate of First Day of Service' && (
                    <Field label="First Day of Service *">
                      <input
                        type="date"
                        required
                        value={docReqFirstDay}
                        onChange={(e) => setDocReqFirstDay(e.target.value)}
                        className={inputCls}
                      />
                    </Field>
                  )}

                  {docReqType === 'Others' && (
                    <Field label="Specify Document Title *">
                      <input
                        required
                        value={docReqOther}
                        onChange={(e) => setDocReqOther(e.target.value)}
                        className={inputCls}
                        placeholder="e.g. Service Record Certification"
                      />
                    </Field>
                  )}
                </div>

                <Field label="Purpose of Request *">
                  <textarea
                    required
                    rows={2}
                    value={docReqPurpose}
                    onChange={(e) => setDocReqPurpose(e.target.value)}
                    className={inputCls}
                    placeholder="e.g. GSIS loan application, PRC renewal, promotion, Step Increment..."
                  />
                </Field>

                {(docReqType === 'Certificate of Authenticated Appointment' ||
                  docReqType === 'Certificate of Authenticated Payslip' ||
                  docReqType === 'Others') && (
                  <Field label={`Supporting Attachment (Optional · PDF/JPG/PNG max ${MAX_201_FILE_MB} MB)`}>
                    <FileDropzone
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      title="Attach scanned document or payslip for authentication"
                      subtitle={`PDF, JPG, PNG, or WebP up to ${MAX_201_FILE_MB} MB`}
                      fileName={docReqFileName}
                      onFilesSelected={(files) => handleDocReqFileSelected(files[0])}
                      onClear={() => {
                        setDocReqFileName('');
                        setDocReqFileDataUrl('');
                      }}
                    />
                  </Field>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={docReqBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
                  >
                    <FileCheck2 className="h-3.5 w-3.5" />
                    {docReqBusy ? 'Submitting...' : 'Submit Document Request'}
                  </button>
                </div>
              </form>

              <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
                <div className="border-b border-[var(--app-border)] px-5 py-3.5">
                  <h3 className="text-sm font-semibold">My Document Requests</h3>
                </div>
                {!data?.hrRequests?.length ? (
                  <div className="px-6 py-10 text-center text-xs text-[var(--app-ink-muted)]">
                    No document requests filed yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-xs">
                      <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                        <tr>
                          <th className="px-5 py-2.5 font-medium">Control No.</th>
                          <th className="px-4 py-2.5 font-medium">Document &amp; Purpose</th>
                          <th className="px-4 py-2.5 font-medium">Filed</th>
                          <th className="px-4 py-2.5 font-medium">Status</th>
                          <th className="px-5 py-2.5 text-right font-medium">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--app-border)]">
                        {data.hrRequests.map((reqItem) => {
                          const printable =
                            reqItem.status === 'Ready' || reqItem.status === 'Released';
                          return (
                            <tr key={reqItem.id}>
                              <td className="px-5 py-3 font-mono font-semibold tabular-nums">
                                {reqItem.controlNo}
                              </td>
                              <td className="px-4 py-3">
                                <div className="font-semibold">
                                  {reqItem.docType === 'Others' && reqItem.otherDocType
                                    ? reqItem.otherDocType
                                    : reqItem.docType}
                                </div>
                                <div className="text-[11px] text-[var(--app-ink-muted)]">
                                  {reqItem.purpose}
                                </div>
                                {reqItem.hrRemarks && (
                                  <div className="mt-0.5 text-[11px] text-[var(--app-ink-secondary)]">
                                    HR Note: {reqItem.hrRemarks}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                                {formatShortMonthDate(reqItem.createdAt)}
                              </td>
                              <td className={`px-4 py-3 font-semibold whitespace-nowrap ${getStatusLabelClass(reqItem.status)}`}>
                                {reqItem.status}
                              </td>
                              <td className="px-5 py-3 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPrintRecord({
                                        kind: 'certificate',
                                        data: reqItem,
                                        employeeCompensation: data.employeeCompensation,
                                      })
                                    }
                                    className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
                                      printable
                                        ? 'border-[var(--app-border)] hover:border-teal-600/50'
                                        : 'border-[var(--app-border)] text-[var(--app-ink-muted)]'
                                    }`}
                                  >
                                    {printable ? (
                                      <Printer className="h-3 w-3" />
                                    ) : (
                                      <Lock className="h-3 w-3" />
                                    )}
                                    {printable ? 'Print Certificate' : 'Draft Preview'}
                                  </button>
                                  {reqItem.hasAttachment && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void downloadEmployeeDocRequestAttachment(reqItem)
                                      }
                                      aria-label={`Download attachment for ${reqItem.controlNo}`}
                                      className="rounded border border-[var(--app-border)] p-1 hover:border-teal-600/50"
                                    >
                                      <Download className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  {reqItem.status === 'Pending' && (
                                    <button
                                      type="button"
                                      onClick={() => void handleCancelDocRequest(reqItem)}
                                      className="rounded border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-rose-700 hover:border-rose-400 dark:text-rose-300"
                                    >
                                      Cancel
                                    </button>
                                  )}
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
            </div>
          )}

          {/* TAB: IPCRF (matches School Memos layout) */}
          {tab === 'ipcrf' && (
            <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
              <div className="flex flex-col justify-between gap-3 border-b border-[var(--app-border)] px-5 py-3.5 sm:flex-row sm:items-center">
                <div>
                  <h3 className="text-sm font-bold text-[var(--app-ink)]">
                    IPCRF / Performance Ratings
                  </h3>
                  <p className="text-[11px] text-[var(--app-ink-muted)]">
                    Signed Individual Performance Commitment and Review Forms uploaded by you or HR.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter IPCRF by rating period"
                    value={ipcrfPeriodFilter}
                    onChange={(e) => setIpcrfPeriodFilter(e.target.value)}
                    className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs"
                  >
                    {ipcrfPeriodOptions.map((p) => (
                      <option key={p} value={p}>
                        {p === 'All' ? 'All Periods' : p}
                      </option>
                    ))}
                  </select>
                  <div className="relative w-52">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-ink-muted)]" />
                    <input
                      type="search"
                      value={ipcrfSearch}
                      onChange={(e) => setIpcrfSearch(e.target.value)}
                      placeholder="Search IPCRF or file..."
                      className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 pr-3 pl-8 text-xs focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIpcrfError(null);
                      setIpcrfUploadOpen(true);
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Upload IPCRF
                  </button>
                </div>
              </div>

              {!filteredIpcrfDocs.length ? (
                <div className="px-6 py-12 text-center">
                  <p className="text-xs font-medium text-[var(--app-ink-muted)]">
                    {ipcrfDocs.length === 0
                      ? 'No IPCRF files uploaded yet.'
                      : 'No IPCRF records match your filter.'}
                  </p>
                  {ipcrfDocs.length === 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setIpcrfError(null);
                        setIpcrfUploadOpen(true);
                      }}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Upload IPCRF
                    </button>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[620px] text-left text-xs">
                    <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                      <tr>
                        <th className="px-5 py-2.5 font-medium">Ref / Period</th>
                        <th className="px-4 py-2.5 font-medium">Title &amp; File Details</th>
                        <th className="px-4 py-2.5 font-medium">Date Rated</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-5 py-2.5 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--app-border)]">
                      {filteredIpcrfDocs.map((doc) => {
                        const period = getIpcrfPeriodKey(doc);
                        return (
                          <tr key={doc.id} className="hover:bg-[var(--app-surface-muted)]/35">
                            <td className="px-5 py-3 tabular-nums">
                              <div className="font-mono font-semibold">
                                {doc.documentNumber || 'IPCRF'}
                              </div>
                              <div className="text-[11px] text-[var(--app-ink-muted)]">
                                {period || '—'}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-semibold text-[var(--app-ink)]">
                                {doc.documentTitle}
                              </div>
                              {doc.fileName && (
                                <div className="mt-0.5 max-w-[280px] truncate text-[11px] text-[var(--app-ink-muted)]">
                                  {doc.fileName}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                              {doc.dateIssued ? formatShortMonthDate(doc.dateIssued) : '—'}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span
                                className={`font-semibold ${getStatusLabelClass(doc.verificationStatus)}`}
                              >
                                {doc.verificationStatus}
                              </span>
                            </td>
                            <td className="px-5 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {doc.hasFile && (
                                  <button
                                    type="button"
                                    onClick={() => void handleOpenDocPreview(doc)}
                                    className="inline-flex items-center gap-1 rounded border border-[var(--app-border)] px-2.5 py-1 text-[11px] font-medium hover:border-teal-600/50"
                                  >
                                    <Eye className="h-3 w-3" />
                                    Read
                                  </button>
                                )}
                                {doc.verificationStatus === 'Pending' &&
                                  doc.hasFile &&
                                  (doc.mimeType.toLowerCase().includes('pdf') ||
                                    doc.fileName.toLowerCase().endsWith('.pdf')) && (
                                    <button
                                      type="button"
                                      disabled={ipcrfRereadingId === doc.id}
                                      onClick={() => void handleRereadPendingIpcrf(doc)}
                                      title="Re-read Review Period and Date of Review from PDF"
                                      className="inline-flex items-center gap-1 rounded border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium hover:border-teal-600/50 disabled:opacity-50"
                                    >
                                      <RefreshCw
                                        className={`h-3 w-3 ${ipcrfRereadingId === doc.id ? 'animate-spin' : ''}`}
                                      />
                                      Re-read
                                    </button>
                                  )}
                                {doc.verificationStatus === 'Pending' && (
                                  <button
                                    type="button"
                                    onClick={() => openIpcrfEdit(doc)}
                                    aria-label={`Edit ${doc.documentTitle}`}
                                    className="rounded border border-[var(--app-border)] p-1 hover:border-teal-600/50"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {doc.hasFile && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDownloadDoc(doc)}
                                    aria-label={`Download ${doc.documentTitle}`}
                                    className="rounded border border-[var(--app-border)] p-1 hover:border-teal-600/50"
                                  >
                                    <Download className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {doc.verificationStatus === 'Pending' && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteDoc(doc)}
                                    aria-label={`Delete ${doc.documentTitle}`}
                                    className="rounded border border-[var(--app-border)] p-1 text-rose-700 hover:border-rose-400 dark:text-rose-300"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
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
          )}

          {/* TAB: SCHOOL MEMOS */}
          {tab === 'memos' && (
            <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
              <div className="flex flex-col justify-between gap-3 border-b border-[var(--app-border)] px-5 py-3.5 sm:flex-row sm:items-center">
                <div>
                  <h3 className="text-sm font-bold text-[var(--app-ink)]">School Memoranda</h3>
                  <p className="text-[11px] text-[var(--app-ink-muted)]">
                    Official circulars and guidelines issued by the school office for staff reference.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter memos by series"
                    value={memoSeriesFilter}
                    onChange={(e) => setMemoSeriesFilter(e.target.value)}
                    className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs"
                  >
                    {memoSeriesOptions.map((s) => (
                      <option key={s} value={s}>
                        {s === 'All' ? 'All Series' : `Series ${s}`}
                      </option>
                    ))}
                  </select>
                  <div className="relative w-56">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-ink-muted)]" />
                    <input
                      type="search"
                      value={memoSearch}
                      onChange={(e) => setMemoSearch(e.target.value)}
                      placeholder="Search memos or text..."
                      className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 pr-3 pl-8 text-xs focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {!filteredMemos.length ? (
                <div className="px-6 py-12 text-center text-xs text-[var(--app-ink-muted)]">
                  No published school memoranda match your filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[620px] text-left text-xs">
                    <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                      <tr>
                        <th className="px-5 py-2.5 font-medium">Memo No. / Series</th>
                        <th className="px-4 py-2.5 font-medium">Title &amp; Guidance Summary</th>
                        <th className="px-4 py-2.5 font-medium">Issued Date</th>
                        <th className="px-5 py-2.5 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--app-border)]">
                      {filteredMemos.map((memo) => (
                        <tr key={memo.id} className="hover:bg-[var(--app-surface-muted)]/35">
                          <td className="px-5 py-3 tabular-nums">
                            <div className="font-mono font-semibold">
                              {memo.memoNumber || 'MEMO'}
                            </div>
                            <div className="text-[11px] text-[var(--app-ink-muted)]">
                              {memo.series ? `s. ${memo.series}` : '—'}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold">{memo.title}</div>
                            {memo.description && (
                              <div className="mt-0.5 line-clamp-2 text-[11px] text-[var(--app-ink-muted)]">
                                {memo.description}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                            {formatShortMonthDate(memo.issuedDate)}
                          </td>
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleOpenMemoPreview(memo)}
                                className="inline-flex items-center gap-1 rounded border border-[var(--app-border)] px-2.5 py-1 text-[11px] font-medium hover:border-teal-600/50"
                              >
                                <Eye className="h-3 w-3" />
                                Read
                              </button>
                              <button
                                type="button"
                                disabled={
                                  memoAckBusyId === memo.id ||
                                  Boolean(data?.memoReads?.[memo.id])
                                }
                                onClick={() => void handleAcknowledgeMemo(memo)}
                                className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
                                  data?.memoReads?.[memo.id]
                                    ? 'border-teal-600/40 bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-[#7fd4b8]'
                                    : 'border-[var(--app-border)] hover:border-teal-600/50'
                                }`}
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                {data?.memoReads?.[memo.id]
                                  ? 'Read ✓'
                                  : memoAckBusyId === memo.id
                                  ? 'Saving...'
                                  : 'Acknowledge'}
                              </button>
                              {memo.hasFile && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void downloadEmployeeMemoFile(memo.id, memo.fileName)
                                  }
                                  aria-label={`Download ${memo.title}`}
                                  className="rounded border border-[var(--app-border)] p-1 hover:border-teal-600/50"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB: SCHOOL CALENDARS */}
          {tab === 'calendars' && (
            <div className="space-y-5">
              {latestCalendarMemo && (
                <div className="flex flex-col justify-between gap-4 rounded-xl border border-teal-700/30 bg-teal-50/50 p-5 dark:border-teal-500/30 dark:bg-teal-950/30 sm:flex-row sm:items-center">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-800 dark:text-[#7fd4b8]">
                      <Calendar className="h-3.5 w-3.5" />
                      Active School Calendar
                      {latestCalendarMemo.calendarMonth
                        ? ` · ${latestCalendarMemo.calendarMonth}`
                        : ''}
                    </div>
                    <h3 className="truncate text-base font-bold text-[var(--app-ink)]">
                      {latestCalendarMemo.title}
                    </h3>
                    {latestCalendarMemo.description && (
                      <p className="line-clamp-2 text-xs text-[var(--app-ink-secondary)]">
                        {latestCalendarMemo.description}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleOpenMemoPreview(latestCalendarMemo)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold hover:border-teal-600/50 whitespace-nowrap"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Read
                    </button>
                    {latestCalendarMemo.hasFile && (
                      <button
                        type="button"
                        onClick={() =>
                          void downloadEmployeeMemoFile(
                            latestCalendarMemo.id,
                            latestCalendarMemo.fileName
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
                <div className="flex flex-col justify-between gap-3 border-b border-[var(--app-border)] px-5 py-3.5 sm:flex-row sm:items-center">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--app-ink)]">
                      School Calendars &amp; Activity Schedules
                    </h3>
                    <p className="text-[11px] text-[var(--app-ink-muted)]">
                      Monthly calendars and school activity guides published for your reference.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Filter calendars by year"
                      value={calendarSeriesFilter}
                      onChange={(e) => setCalendarSeriesFilter(e.target.value)}
                      className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs"
                    >
                      {calendarSeriesOptions.map((s) => (
                        <option key={s} value={s}>
                          {s === 'All' ? 'All Years' : `Year ${s}`}
                        </option>
                      ))}
                    </select>
                    <div className="relative w-56">
                      <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-ink-muted)]" />
                      <input
                        type="search"
                        value={calendarSearch}
                        onChange={(e) => setCalendarSearch(e.target.value)}
                        placeholder="Search calendars or events..."
                        className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 pr-3 pl-8 text-xs focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {!filteredCalendars.length ? (
                  <div className="px-6 py-12 text-center text-xs text-[var(--app-ink-muted)]">
                    No published school calendars match your filter.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[620px] text-left text-xs">
                      <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                        <tr>
                          <th className="px-5 py-2.5 font-medium">Month / Year</th>
                          <th className="px-4 py-2.5 font-medium">Title &amp; Schedule Notes</th>
                          <th className="px-4 py-2.5 font-medium">Issued Date</th>
                          <th className="px-5 py-2.5 text-right font-medium">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--app-border)]">
                        {filteredCalendars.map((cal) => (
                          <tr key={cal.id} className="hover:bg-[var(--app-surface-muted)]/35">
                            <td className="px-5 py-3 tabular-nums">
                              <div className="font-mono font-semibold">
                                {cal.calendarMonth || cal.memoNumber || 'Calendar'}
                              </div>
                              <div className="text-[11px] text-[var(--app-ink-muted)]">
                                {cal.series ? `s. ${cal.series}` : '—'}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-semibold">{cal.title}</div>
                              {cal.description && (
                                <div className="mt-0.5 line-clamp-2 text-[11px] text-[var(--app-ink-muted)]">
                                  {cal.description}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                              {formatShortMonthDate(cal.issuedDate)}
                            </td>
                            <td className="px-5 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleOpenMemoPreview(cal)}
                                  className="inline-flex items-center gap-1 rounded border border-[var(--app-border)] px-2.5 py-1 text-[11px] font-medium hover:border-teal-600/50"
                                >
                                  <Eye className="h-3 w-3" />
                                  Read
                                </button>
                                {cal.hasFile && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void downloadEmployeeMemoFile(cal.id, cal.fileName)
                                    }
                                    aria-label={`Download ${cal.title}`}
                                    className="rounded border border-[var(--app-border)] p-1 hover:border-teal-600/50"
                                  >
                                    <Download className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: MY PROFILE & 201 CORRECTION REQUESTS */}
          {tab === 'profile' && (
            <div className="space-y-6">
              <form
                onSubmit={handleSaveProfile}
                className="space-y-6 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5"
              >
                <div>
                  <h3 className="text-sm font-semibold">Official Record (HR-Managed)</h3>
                  <p className="text-xs text-[var(--app-ink-muted)]">
                    Submit a formal 201 record correction request below if plantilla, salary grade, or government ID numbers need updating.
                  </p>
                  <div className="mt-3 grid grid-cols-1 gap-3 rounded-lg bg-[var(--app-surface-muted)]/60 p-4 text-xs sm:grid-cols-3">
                    <div>
                      <span className="text-[var(--app-ink-muted)]">Plantilla Item No.</span>
                      <div className="mt-0.5 font-mono font-semibold">
                        {data?.profile?.plantillaItemNo || '—'}
                      </div>
                    </div>
                    <div>
                      <span className="text-[var(--app-ink-muted)]">Employment Status</span>
                      <div className="mt-0.5 font-semibold">
                        {data?.profile?.employmentStatus || '—'}
                      </div>
                    </div>
                    <div>
                      <span className="text-[var(--app-ink-muted)]">Salary Grade / Step</span>
                      <div className="mt-0.5 font-mono font-semibold">
                        {data?.profile?.salaryGrade
                          ? `${data.profile.salaryGrade} (${data.profile.stepIncrement || 'Step 1'})`
                          : '—'}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <h3 className="border-b border-[var(--app-border)] pb-1.5 text-sm font-semibold">
                    Contact &amp; Emergency Details (Editable)
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <Field label="Mobile Number">
                      <input
                        value={profileForm.mobileNumber}
                        onChange={(e) => {
                          profileDirtyRef.current = true;
                          setProfileForm({ ...profileForm, mobileNumber: e.target.value });
                        }}
                        className={inputCls}
                        placeholder="09XX-XXX-XXXX"
                      />
                    </Field>
                    <Field label="Email Address">
                      <input
                        type="email"
                        value={profileForm.email}
                        onChange={(e) => {
                          profileDirtyRef.current = true;
                          setProfileForm({ ...profileForm, email: e.target.value });
                        }}
                        className={inputCls}
                      />
                    </Field>
                    <Field label="Blood Type">
                      <input
                        value={profileForm.bloodType}
                        onChange={(e) => {
                          profileDirtyRef.current = true;
                          setProfileForm({ ...profileForm, bloodType: e.target.value });
                        }}
                        className={inputCls}
                        placeholder="e.g. O+"
                      />
                    </Field>
                    <div className="sm:col-span-2 lg:col-span-3">
                      <Field label="Residential Address">
                        <input
                          value={profileForm.residentialAddress}
                          onChange={(e) => {
                            profileDirtyRef.current = true;
                            setProfileForm({ ...profileForm, residentialAddress: e.target.value });
                          }}
                          className={inputCls}
                        />
                      </Field>
                    </div>
                    <Field label="Emergency Contact Name">
                      <input
                        value={profileForm.emergencyContactName}
                        onChange={(e) => {
                          profileDirtyRef.current = true;
                          setProfileForm({ ...profileForm, emergencyContactName: e.target.value });
                        }}
                        className={inputCls}
                      />
                    </Field>
                    <Field label="Relationship">
                      <input
                        value={profileForm.emergencyContactRelation}
                        onChange={(e) => {
                          profileDirtyRef.current = true;
                          setProfileForm({
                            ...profileForm,
                            emergencyContactRelation: e.target.value,
                          });
                        }}
                        className={inputCls}
                      />
                    </Field>
                    <Field label="Emergency Phone">
                      <input
                        value={profileForm.emergencyContactPhone}
                        onChange={(e) => {
                          profileDirtyRef.current = true;
                          setProfileForm({ ...profileForm, emergencyContactPhone: e.target.value });
                        }}
                        className={inputCls}
                      />
                    </Field>
                  </div>
                </div>

                <div className="flex justify-end border-t border-[var(--app-border)] pt-4">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingProfile ? 'Saving...' : 'Save Contact Details'}
                  </button>
                </div>
              </form>

              {/* Formal 201 Correction Request */}
              <form
                onSubmit={handleProfileUpdateRequestSubmit}
                className="space-y-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5"
              >
                <div className="border-b border-[var(--app-border)] pb-3">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                    <ClipboardCheck className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
                    Request Formal 201 Record Correction
                  </h3>
                  <p className="text-xs text-[var(--app-ink-muted)]">
                    Submitted corrections are reviewed by HR and automatically update your official 201 record once approved.
                  </p>
                </div>

                {corrError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                    {corrError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field label="201 Record Field *">
                    <select
                      value={corrFieldKey}
                      onChange={(e) => setCorrFieldKey(e.target.value as HrProfileUpdateFieldKey)}
                      className={inputCls}
                    >
                      {HR_PROFILE_UPDATE_FIELDS.map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Current Value on File">
                    <input
                      readOnly
                      value={corrCurrentValue || '—'}
                      className={`${inputCls} bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]`}
                    />
                  </Field>
                  <Field label="Corrected / New Value *">
                    <input
                      type={
                        corrFieldKey === 'dateOfOriginalAppointment' ||
                        corrFieldKey === 'dateOfLastPromotion'
                          ? 'date'
                          : 'text'
                      }
                      required
                      value={corrNewValue}
                      onChange={(e) => setCorrNewValue(e.target.value)}
                      className={inputCls}
                      placeholder="Enter updated value"
                    />
                  </Field>
                </div>

                <Field label="Supporting Notes / Reference">
                  <input
                    value={corrRemarks}
                    onChange={(e) => setCorrRemarks(e.target.value)}
                    className={inputCls}
                    placeholder="Optional reference (e.g. NOSA, PRC card, CSC appointment)"
                  />
                </Field>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={corrBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-2 text-xs font-semibold hover:border-teal-600/50 disabled:opacity-60"
                  >
                    {corrBusy ? 'Submitting...' : 'Submit Correction Request'}
                  </button>
                </div>

                {Boolean(data?.profileUpdateRequests?.length) && (
                  <div className="overflow-x-auto rounded-lg border border-[var(--app-border)]">
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                        <tr>
                          <th className="px-4 py-2 font-medium">Control No.</th>
                          <th className="px-3 py-2 font-medium">Field</th>
                          <th className="px-3 py-2 font-medium">Requested Value</th>
                          <th className="px-4 py-2 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--app-border)]">
                        {(data?.profileUpdateRequests || []).map((req) => (
                          <tr key={req.id}>
                            <td className="px-4 py-2.5 font-mono font-semibold tabular-nums">
                              {req.controlNo}
                            </td>
                            <td className="px-3 py-2.5 font-medium">{req.fieldLabel}</td>
                            <td className="px-3 py-2.5">
                              <div>{req.newValue}</div>
                              {req.reviewerRemarks && (
                                <div className="text-[11px] text-[var(--app-ink-muted)]">
                                  HR: {req.reviewerRemarks}
                                </div>
                              )}
                            </td>
                            <td className={`px-4 py-2.5 font-semibold whitespace-nowrap ${getStatusLabelClass(req.status)}`}>
                              {req.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </form>
            </div>
          )}
          </div>
        </main>
      </div>

      {/* Upload 201 File Modal */}
      {uploadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px] print:hidden">
          <form
            onSubmit={handleUploadSubmit}
            className="w-full max-w-lg rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold">Upload to My 201 File</h3>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                aria-label="Close"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5">
              {uploadError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {uploadError}
                </div>
              )}
              <Field label="201 Category">
                <select
                  value={uploadCategory}
                  onChange={(e) => {
                    const cat = e.target.value as Hr201CategoryId;
                    setUploadCategory(cat);
                    setUploadTitle(getHr201CategoryLabel(cat));
                  }}
                  className={inputCls}
                >
                  {HR_201_CHECKLIST.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} {c.required ? '(Required)' : ''}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Document Title *">
                <input
                  required
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  className={inputCls}
                />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Ref / Control No.">
                  <input
                    value={uploadDocNo}
                    onChange={(e) => setUploadDocNo(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <Field label="Date Issued">
                  <input
                    type="date"
                    value={uploadDateIssued}
                    onChange={(e) => setUploadDateIssued(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <Field label="Expiry Date">
                  <input
                    type="date"
                    value={uploadExpiryDate}
                    onChange={(e) => setUploadExpiryDate(e.target.value)}
                    className={inputCls}
                  />
                </Field>
              </div>
              <Field label={`File Scan (PDF, JPG, PNG, WebP · max ${MAX_201_FILE_MB} MB) *`}>
                <FileDropzone
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  title="Drop PDF or image scan here, or click to browse"
                  subtitle={`PDF, JPG, PNG, or WebP up to ${MAX_201_FILE_MB} MB`}
                  fileName={uploadFileName}
                  onFilesSelected={(files) => handle201FileSelected(files[0])}
                  onClear={() => {
                    setUploadFileName('');
                    setUploadFileDataUrl('');
                  }}
                />
              </Field>
              <Field label="Notes for HR (Optional)">
                <textarea
                  rows={2}
                  value={uploadRemarks}
                  onChange={(e) => setUploadRemarks(e.target.value)}
                  className={inputCls}
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--app-ink-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploadBusy}
                className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
              >
                {uploadBusy ? 'Uploading...' : 'Submit File'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Leave Application Modal */}
      {leaveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-[2px] print:hidden">
          <form
            onSubmit={handleLeaveSubmit}
            className="w-full max-w-lg rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold">File Leave Application</h3>
                <p className="text-[11px] text-[var(--app-ink-muted)]">
                  Civil Service Form No. 6 · {employeeDescriptor.personnelCategory === 'non_teaching' ? 'Non-Teaching' : 'Teaching'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLeaveModalOpen(false)}
                aria-label="Close"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[75vh] space-y-3 overflow-y-auto p-5">
              {leaveError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {leaveError}
                </div>
              )}
              <Field label="Type of Leave">
                <select
                  value={selectedLeaveDef.id}
                  onChange={(e) => setLeaveForm({ ...leaveForm, leaveTypeId: e.target.value })}
                  className={inputCls}
                >
                  {eligibleLeaves.map(({ leave }) => (
                    <option key={leave.id} value={leave.id}>
                      {leave.label} ({leave.withPay ? 'With Pay' : 'Without Pay'})
                    </option>
                  ))}
                </select>
              </Field>

              {/* Live CSC Rule Guidance Card */}
              <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 p-3 text-[11px]">
                <div className="font-semibold text-[var(--app-ink)]">
                  {leaveRuleGuide.title} · {leaveRuleGuide.legalBasis}
                </div>
                <div className="mt-1 text-[var(--app-ink-secondary)]">{leaveRuleGuide.notes}</div>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[var(--app-ink-muted)]">
                  {leaveRuleGuide.requirements.map((req) => (
                    <li key={req}>{req}</li>
                  ))}
                </ul>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Start Date">
                  <input
                    type="date"
                    required
                    min={todayIso}
                    value={leaveForm.startDate}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setLeaveForm({
                        ...leaveForm,
                        startDate: nextStart,
                        endDate: leaveForm.endDate < nextStart ? nextStart : leaveForm.endDate,
                      });
                    }}
                    className={inputCls}
                  />
                </Field>
                <Field label="End Date">
                  <input
                    type="date"
                    required
                    min={leaveForm.startDate || todayIso}
                    value={leaveForm.endDate}
                    onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })}
                    className={inputCls}
                  />
                </Field>
              </div>
              <div className="rounded-lg bg-[var(--app-surface-muted)]/60 px-3 py-2 text-xs text-[var(--app-ink-secondary)]">
                Working weekdays counted:{' '}
                <strong className="font-mono tabular-nums text-[var(--app-ink)]">
                  {leaveWorkingDays} day{leaveWorkingDays === 1 ? '' : 's'}
                </strong>
              </div>
              {liveLeaveValidation.warning && (
                <div className="rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200">
                  {liveLeaveValidation.warning}
                </div>
              )}
              {!liveLeaveValidation.ok && liveLeaveValidation.error && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {liveLeaveValidation.error}
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="CS Form 6 Option (6.B)">
                  <select
                    value={leaveForm.leaveDetailOption}
                    onChange={(e) =>
                      setLeaveForm({ ...leaveForm, leaveDetailOption: e.target.value })
                    }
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
                </Field>
                <Field label="Specify Location (6.B)">
                  <input
                    value={leaveForm.locationDetail}
                    onChange={(e) => setLeaveForm({ ...leaveForm, locationDetail: e.target.value })}
                    className={inputCls}
                    placeholder="Optional: e.g. Manila, Philippines or Tokyo, Japan"
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Illness (if Sick / Women's Leave)">
                  <input
                    value={leaveForm.sickIllness}
                    onChange={(e) => setLeaveForm({ ...leaveForm, sickIllness: e.target.value })}
                    className={inputCls}
                    placeholder="Specify illness if applicable"
                  />
                </Field>
                <Field label="Commutation (6.D)">
                  <select
                    value={leaveForm.commutation}
                    onChange={(e) =>
                      setLeaveForm({
                        ...leaveForm,
                        commutation: e.target.value as 'Not Requested' | 'Requested',
                      })
                    }
                    className={inputCls}
                  >
                    <option value="Not Requested">Not Requested</option>
                    <option value="Requested">Requested</option>
                  </select>
                </Field>
              </div>
              <Field label="Reason / Supporting Details">
                <textarea
                  rows={2}
                  value={leaveForm.reason}
                  onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                  className={inputCls}
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setLeaveModalOpen(false)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--app-ink-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={leaveBusy || !liveLeaveValidation.ok}
                className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
              >
                {leaveBusy ? 'Checking...' : 'Submit Application'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Authority to Travel Modal */}
      {travelModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-[2px] print:hidden">
          <form
            onSubmit={handleTravelSubmit}
            className="w-full max-w-lg rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold">Request Authority to Travel</h3>
              <button
                type="button"
                onClick={() => setTravelModalOpen(false)}
                aria-label="Close"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[75vh] space-y-3 overflow-y-auto p-5">
              {travelError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {travelError}
                </div>
              )}
              <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 px-3 py-2 text-[11px] text-[var(--app-ink-secondary)]">
                DepEd Order No. 043, s. 2022: Official travel must be supported by a Division Memorandum / Invitation and filed prior to departure.
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Scope">
                  <select
                    value={travelForm.travelScope}
                    onChange={(e) =>
                      setTravelForm({ ...travelForm, travelScope: e.target.value as HrTravelScope })
                    }
                    className={inputCls}
                  >
                    {HR_TRAVEL_SCOPES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Classification">
                  <select
                    value={travelForm.travelType}
                    onChange={(e) =>
                      setTravelForm({ ...travelForm, travelType: e.target.value as HrTravelType })
                    }
                    className={inputCls}
                  >
                    {HR_TRAVEL_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Destination *">
                  <input
                    required
                    value={travelForm.destination}
                    onChange={(e) => setTravelForm({ ...travelForm, destination: e.target.value })}
                    className={inputCls}
                    placeholder="City / Province"
                  />
                </Field>
                <Field label="Venue / Office">
                  <input
                    value={travelForm.venue}
                    onChange={(e) => setTravelForm({ ...travelForm, venue: e.target.value })}
                    className={inputCls}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Permanent Station">
                  <input
                    value={travelForm.permanentStation}
                    onChange={(e) =>
                      setTravelForm({ ...travelForm, permanentStation: e.target.value })
                    }
                    className={inputCls}
                    placeholder={resolveOfficialSchoolName(data?.schoolHeader.schoolName)}
                  />
                </Field>
                <Field label="Host of Activity">
                  <input
                    value={travelForm.hostOfActivity}
                    onChange={(e) =>
                      setTravelForm({ ...travelForm, hostOfActivity: e.target.value })
                    }
                    className={inputCls}
                    placeholder="e.g. DepEd Division Office"
                  />
                </Field>
              </div>
              <Field label="Purpose of Travel *">
                <textarea
                  required
                  rows={2}
                  value={travelForm.purpose}
                  onChange={(e) => setTravelForm({ ...travelForm, purpose: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Departure Date">
                  <input
                    type="date"
                    required
                    min={todayIso}
                    value={travelForm.startDate}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setTravelForm({
                        ...travelForm,
                        startDate: nextStart,
                        endDate: travelForm.endDate < nextStart ? nextStart : travelForm.endDate,
                      });
                    }}
                    className={inputCls}
                  />
                </Field>
                <Field label="Return Date">
                  <input
                    type="date"
                    required
                    min={travelForm.startDate || todayIso}
                    value={travelForm.endDate}
                    onChange={(e) => setTravelForm({ ...travelForm, endDate: e.target.value })}
                    className={inputCls}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Source of Fund">
                  <select
                    value={travelForm.fundSource}
                    onChange={(e) =>
                      setTravelForm({
                        ...travelForm,
                        fundSource: e.target.value as HrTravelFundSource,
                      })
                    }
                    className={inputCls}
                  >
                    {HR_TRAVEL_FUND_SOURCES.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Estimated Expense (PHP)">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={travelForm.estimatedExpense}
                    onChange={(e) =>
                      setTravelForm({ ...travelForm, estimatedExpense: e.target.value })
                    }
                    className={inputCls}
                  />
                </Field>
              </div>
              <Field label="Reference Memorandum">
                <input
                  value={travelForm.memoReference}
                  onChange={(e) => setTravelForm({ ...travelForm, memoReference: e.target.value })}
                  className={inputCls}
                  placeholder="Division Memo No. ..."
                />
              </Field>
              <Field label="Itinerary / Remarks">
                <textarea
                  rows={2}
                  value={travelForm.itineraryNotes}
                  onChange={(e) => setTravelForm({ ...travelForm, itineraryNotes: e.target.value })}
                  className={inputCls}
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setTravelModalOpen(false)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--app-ink-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={travelBusy}
                className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
              >
                {travelBusy ? 'Checking...' : 'Submit Travel Request'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Change Password Modal */}
      {pwdOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px] print:hidden">
          <form
            onSubmit={handlePasswordSubmit}
            className="w-full max-w-sm rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold">
                {data?.session.mustChangePassword ? 'Set Your New Password' : 'Change Password'}
              </h3>
              {!data?.session.mustChangePassword && (
                <button
                  type="button"
                  onClick={() => setPwdOpen(false)}
                  aria-label="Close"
                  className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="space-y-3 p-5">
              {pwdError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {pwdError}
                </div>
              )}
              {data?.session.mustChangePassword && (
                <p className="text-xs text-[var(--app-ink-secondary)]">
                  HR assigned you a temporary password. Choose a personal password (at least 8 characters) to continue.
                </p>
              )}
              {!data?.session.mustChangePassword && (
                <Field label="Current Password">
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className={inputCls}
                  />
                </Field>
              )}
              <Field label="New Password">
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Confirm New Password">
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={inputCls}
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              {!data?.session.mustChangePassword && (
                <button
                  type="button"
                  onClick={() => setPwdOpen(false)}
                  className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={pwdBusy}
                className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
              >
                {pwdBusy ? 'Updating...' : 'Save Password'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Locator Slip Modal */}
      {locatorModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-[2px] print:hidden">
          <form
            onSubmit={handleLocatorSubmit}
            className="w-full max-w-lg rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold">Request Locator Slip</h3>
              <button
                type="button"
                onClick={() => setLocatorModalOpen(false)}
                aria-label="Close"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5">
              {locatorError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {locatorError}
                </div>
              )}
              <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 px-3 py-2 text-[11px] text-[var(--app-ink-secondary)]">
                Single-day locator slip only. File separate slips for multiple dates or use Authority to Travel for multi-day off-campus trips.
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Type">
                  <select
                    value={locatorForm.locatorType}
                    onChange={(e) =>
                      setLocatorForm({ ...locatorForm, locatorType: e.target.value as HrLocatorType })
                    }
                    className={inputCls}
                  >
                    {HR_LOCATOR_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Date *">
                  <input
                    type="date"
                    required
                    min={todayIso}
                    value={locatorForm.locatorDate}
                    onChange={(e) => setLocatorForm({ ...locatorForm, locatorDate: e.target.value })}
                    className={inputCls}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Start Time *">
                  <input
                    type="time"
                    required
                    value={locatorForm.startTime}
                    onChange={(e) => setLocatorForm({ ...locatorForm, startTime: e.target.value })}
                    className={inputCls}
                  />
                </Field>
                <Field label="End Time *">
                  <input
                    type="time"
                    required
                    value={locatorForm.endTime}
                    onChange={(e) => setLocatorForm({ ...locatorForm, endTime: e.target.value })}
                    className={inputCls}
                  />
                </Field>
              </div>
              <div className="rounded-lg bg-[var(--app-surface-muted)]/60 px-3 py-2 text-xs text-[var(--app-ink-secondary)]">
                Time Window:{' '}
                <strong className="font-mono text-[var(--app-ink)]">
                  {locatorFormattedTimeRange || 'Invalid range'}
                </strong>
                {locatorDurationLabel ? ` (${locatorDurationLabel})` : ' · End time must follow start time'}
              </div>
              <Field label="Permanent Station">
                <input
                  value={locatorForm.permanentStation}
                  onChange={(e) =>
                    setLocatorForm({ ...locatorForm, permanentStation: e.target.value })
                  }
                  className={inputCls}
                  placeholder={data?.schoolHeader.schoolName || 'Official Station'}
                />
              </Field>
              <Field label="Destination *">
                <input
                  required
                  value={locatorForm.destination}
                  onChange={(e) => setLocatorForm({ ...locatorForm, destination: e.target.value })}
                  className={inputCls}
                  placeholder="Office or place to visit"
                />
              </Field>
              <Field label="Purpose of Travel *">
                <textarea
                  required
                  rows={2}
                  value={locatorForm.purpose}
                  onChange={(e) => setLocatorForm({ ...locatorForm, purpose: e.target.value })}
                  className={inputCls}
                  placeholder="Specify official purpose (supported by attachments)"
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setLocatorModalOpen(false)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--app-ink-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={locatorBusy || !locatorDurationLabel}
                className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
              >
                {locatorBusy ? 'Checking...' : 'Submit Locator Slip'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Supersede Conflict Confirmation Modal */}
      {supersedePrompt && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px] print:hidden">
          <div className="w-full max-w-md rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-amber-800 dark:text-amber-300">
                <CalendarClock className="h-4 w-4" />
                {supersedePrompt.title}
              </h3>
              <button
                type="button"
                onClick={() => setSupersedePrompt(null)}
                aria-label="Close conflict prompt"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              <p className="text-[var(--app-ink-secondary)]">
                You already have active filing(s) covering overlapping dates. Submitting will mark the conflicting record(s) as Disapproved (Superseded):
              </p>
              <ul className="divide-y divide-[var(--app-border)] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40">
                {supersedePrompt.conflicts.map((c) => (
                  <li key={`${c.kind}-${c.id}`} className="px-3 py-2">
                    <div className="flex items-center justify-between font-semibold">
                      <span>{c.label}</span>
                      <span className="font-mono text-[11px]">{c.controlNo}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)]">
                      {c.dateRange} · Status: {c.status}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setSupersedePrompt(null)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--app-ink-secondary)]"
              >
                Go Back
              </button>
              <button
                type="button"
                disabled={supersedeBusy}
                onClick={async () => {
                  setSupersedeBusy(true);
                  try {
                    await supersedePrompt.onConfirm();
                  } finally {
                    setSupersedeBusy(false);
                  }
                }}
                className="rounded-lg bg-amber-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
              >
                {supersedeBusy ? 'Superseding...' : 'Supersede & Submit'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shared School Memo & Calendar Reader Modal */}
      <IssuanceReaderModal
        memo={memoPreview?.memo || null}
        blobUrl={memoPreview?.blobUrl || null}
        mimeType={memoPreview?.mimeType || 'application/pdf'}
        loadingFile={memoPreviewLoading}
        acknowledgedAt={
          memoPreview?.memo ? data?.memoReads?.[memoPreview.memo.id] : undefined
        }
        acknowledging={memoAckBusyId === memoPreview?.memo?.id}
        onAcknowledge={(m) => void handleAcknowledgeMemo(m)}
        onClose={() => {
          if (memoPreview?.blobUrl) URL.revokeObjectURL(memoPreview.blobUrl);
          setMemoPreview(null);
        }}
        onDownload={(m) => void downloadEmployeeMemoFile(m.id, m.fileName)}
      />

      {/* Upload IPCRF Modal */}
      {ipcrfUploadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleIpcrfSubmit}
            className="w-full max-w-lg rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold text-[var(--app-ink)]">Upload IPCRF</h3>
              <button
                type="button"
                disabled={ipcrfBusy}
                onClick={() => setIpcrfUploadOpen(false)}
                aria-label="Close"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5">
              {ipcrfError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {ipcrfError}
                </div>
              )}
              <FileDropzone
                accept="application/pdf,image/jpeg,image/png,image/webp"
                busy={ipcrfReading}
                busyText="Reading IPCRF PDF fields..."
                title="Drop signed IPCRF PDF or image scan here, or click to browse"
                subtitle={`PDF, JPG, PNG, or WebP up to ${MAX_201_FILE_MB} MB · Reads Review Period & Date from PDF`}
                fileName={ipcrfFileName}
                onFilesSelected={(files) => void handleIpcrfFileSelected(files[0])}
                onClear={() => {
                  setIpcrfFileName('');
                  setIpcrfFileDataUrl('');
                }}
              />
              <Field label="Rating Period / Title *">
                <input
                  required
                  value={ipcrfTitle}
                  onChange={(e) => setIpcrfTitle(e.target.value)}
                  placeholder="e.g. IPCRF August 2022 – July 2023"
                  className={inputCls}
                />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="School Year / Ref">
                  <input
                    value={ipcrfDocNo}
                    onChange={(e) => setIpcrfDocNo(e.target.value)}
                    placeholder="SY 2022-2023"
                    className={inputCls}
                  />
                </Field>
                <Field label="Date of Review (Optional)">
                  <input
                    type="date"
                    value={ipcrfDateIssued}
                    onChange={(e) => setIpcrfDateIssued(e.target.value)}
                    className={inputCls}
                  />
                </Field>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                disabled={ipcrfBusy}
                onClick={() => setIpcrfUploadOpen(false)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={ipcrfBusy || ipcrfReading || !ipcrfFileDataUrl}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
              >
                <Upload className="h-3.5 w-3.5" />
                {ipcrfBusy ? 'Uploading...' : 'Upload IPCRF'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Pending IPCRF Details Modal */}
      {ipcrfEditDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveIpcrfEdit}
            className="w-full max-w-md rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold text-[var(--app-ink)]">Edit IPCRF Details</h3>
              <button
                type="button"
                disabled={ipcrfEditBusy}
                onClick={() => setIpcrfEditDoc(null)}
                aria-label="Close"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5">
              {ipcrfEditError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {ipcrfEditError}
                </div>
              )}
              <Field label="Rating Period / Title *">
                <input
                  required
                  value={ipcrfEditTitle}
                  onChange={(e) => setIpcrfEditTitle(e.target.value)}
                  className={inputCls}
                />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="School Year / Ref">
                  <input
                    value={ipcrfEditDocNo}
                    onChange={(e) => setIpcrfEditDocNo(e.target.value)}
                    placeholder="SY 2022-2023"
                    className={inputCls}
                  />
                </Field>
                <Field label="Date of Review">
                  <input
                    type="date"
                    value={ipcrfEditDate}
                    onChange={(e) => setIpcrfEditDate(e.target.value)}
                    className={inputCls}
                  />
                </Field>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                disabled={ipcrfEditBusy}
                onClick={() => setIpcrfEditDoc(null)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={ipcrfEditBusy}
                className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
              >
                {ipcrfEditBusy ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Shared 201 File / IPCRF PDF Reader Modal */}
      <DocumentPdfReaderModal
        doc={docPreview?.doc || null}
        blobUrl={docPreview?.blobUrl || null}
        mimeType={docPreview?.mimeType || 'application/pdf'}
        loadingFile={docPreviewLoading}
        onClose={() => {
          docPreviewReqRef.current += 1;
          if (docPreview?.blobUrl) URL.revokeObjectURL(docPreview.blobUrl);
          setDocPreview(null);
          setDocPreviewLoading(false);
        }}
        onDownload={(doc) => void handleDownloadDoc(doc)}
      />

      {data && (
        <OfficialHrFormsModal
          open={Boolean(printRecord)}
          record={printRecord}
          schoolHeader={data.schoolHeader}
          onClose={handleClosePrintRecord}
        />
      )}
    </div>
  );
}

const inputCls =
  'w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">{label}</span>
      {children}
    </label>
  );
}
