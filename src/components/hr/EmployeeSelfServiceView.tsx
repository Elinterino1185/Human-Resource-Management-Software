import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarPlus,
  CheckCircle2,
  Download,
  FileText,
  FolderOpen,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  Moon,
  Plane,
  Plus,
  Printer,
  Save,
  Sun,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { AppThemeId, isDarkTheme, switchThemeMode } from '../../utils/themes';
import type {
  EmployeeSelfServicePayload,
  Hr201CategoryId,
  Hr201Document,
  HrLeaveApplication,
  HrLocatorSlip,
  HrLocatorType,
  HrTravelAuthority,
  HrTravelFundSource,
  HrTravelScope,
  HrTravelType,
} from '../../types/hr';
import { CSC_LEAVE_TYPES } from '../../utils/cscLeaveRules';
import {
  calculateCalendarDaysInclusive,
  calculateWorkingDaysInclusive,
  compute201Completeness,
  formatShortDateRange,
  getHr201CategoryLabel,
  getStatusLabelClass,
  hasOfficialTrackingNumber,
  HR_201_CHECKLIST,
  HR_LOCATOR_TYPES,
  HR_TRAVEL_FUND_SOURCES,
  HR_TRAVEL_SCOPES,
  HR_TRAVEL_TYPES,
  isApprovedForOfficialForm,
  validate201FileDataUrl,
} from '../../utils/hrRules';
import {
  cancelEmployeeLeave,
  cancelEmployeeLocator,
  cancelEmployeeTravel,
  changeEmployeePassword,
  deleteEmployeeDocument,
  downloadEmployeeDocument,
  fetchEmployeeMe,
  logoutEmployee,
  submitEmployeeLeave,
  submitEmployeeLocator,
  submitEmployeeTravel,
  updateEmployeeProfile,
  uploadEmployeeDocument,
} from '../../utils/employeeClient';
import { OfficialHrFormsModal, type OfficialHrFormRecord } from './OfficialHrFormsModal';

interface EmployeeSelfServiceViewProps {
  theme: AppThemeId;
  onChangeTheme: (theme: AppThemeId) => void;
  onSignedOut: () => void;
  onToast: (message: string) => void;
}

type PortalTab = 'vault' | 'leaves' | 'travels' | 'locators' | 'profile';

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
  const hasLoadedRef = useRef(false);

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
  const fileRef = useRef<HTMLInputElement>(null);

  // Leave modal
  const todayIso = new Date().toISOString().slice(0, 10);
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [leaveForm, setLeaveForm] = useState({
    leaveTypeId: 'sl_paid',
    startDate: todayIso,
    endDate: todayIso,
    commutation: 'Not Requested' as 'Not Requested' | 'Requested',
    locationDetail: 'Within the Philippines',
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

  // Locator slip modal
  const [locatorModalOpen, setLocatorModalOpen] = useState(false);
  const [locatorBusy, setLocatorBusy] = useState(false);
  const [locatorError, setLocatorError] = useState<string | null>(null);
  const [locatorForm, setLocatorForm] = useState({
    locatorType: 'On Official Business' as HrLocatorType,
    locatorDate: todayIso,
    timeRange: '08:00 AM - 05:00 PM',
    destination: '',
    permanentStation: '',
    purpose: '',
  });

  const [printRecord, setPrintRecord] = useState<OfficialHrFormRecord | null>(null);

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

  // Password change modal
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const loadPortal = useCallback(async () => {
    if (!hasLoadedRef.current) {
      setLoading(true);
    }
    setLoadError(null);
    try {
      const payload = await fetchEmployeeMe();
      hasLoadedRef.current = true;
      setData(payload);
      setProfileForm({
        bloodType: payload.profile?.bloodType || '',
        mobileNumber: payload.profile?.mobileNumber || '',
        email: payload.profile?.email || payload.session.googleEmail || '',
        residentialAddress: payload.profile?.residentialAddress || '',
        emergencyContactName: payload.profile?.emergencyContactName || '',
        emergencyContactRelation: payload.profile?.emergencyContactRelation || '',
        emergencyContactPhone: payload.profile?.emergencyContactPhone || '',
      });
      if (payload.session.mustChangePassword) {
        setPwdOpen(true);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load your portal.';
      setLoadError(msg);
      if (/session has expired|sign-in required/i.test(msg)) {
        await logoutEmployee();
        onSignedOut();
      }
    } finally {
      setLoading(false);
    }
  }, [onSignedOut]);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  const isDark = isDarkTheme(theme);
  const toggleTheme = () => {
    onChangeTheme(switchThemeMode(theme, isDark ? 'light' : 'dark'));
  };

  const docStats = useMemo(
    () => compute201Completeness(data?.documents || []),
    [data?.documents]
  );

  const selectedLeaveDef = useMemo(
    () => CSC_LEAVE_TYPES.find((l) => l.id === leaveForm.leaveTypeId) || CSC_LEAVE_TYPES[0],
    [leaveForm.leaveTypeId]
  );

  const leaveWorkingDays = useMemo(
    () => calculateWorkingDaysInclusive(leaveForm.startDate, leaveForm.endDate),
    [leaveForm.startDate, leaveForm.endDate]
  );

  const travelDays = useMemo(
    () => calculateCalendarDaysInclusive(travelForm.startDate, travelForm.endDate),
    [travelForm.startDate, travelForm.endDate]
  );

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

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setUploadError('File exceeds the 5 MB upload limit.');
      e.target.value = '';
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

  const handleLeaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeaveError(null);
    if (leaveWorkingDays <= 0) {
      setLeaveError('Choose dates covering at least one working weekday (Mon–Fri).');
      return;
    }
    setLeaveBusy(true);
    try {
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
      });
      setData((prev) =>
        prev ? { ...prev, leaveApplications: [item, ...prev.leaveApplications] } : prev
      );
      setLeaveModalOpen(false);
      setTab('leaves');
      onToast(
        `Submitted leave request (${item.controlNo}) for School Head approval.`
      );
    } catch (err) {
      setLeaveError(err instanceof Error ? err.message : 'Unable to submit leave request.');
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
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to cancel leave.');
    }
  };

  const handleTravelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTravelError(null);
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
      const item = await submitEmployeeTravel({
        travelScope: travelForm.travelScope,
        travelType: travelForm.travelType,
        destination: travelForm.destination.trim(),
        venue: travelForm.venue.trim(),
        permanentStation:
          travelForm.permanentStation.trim() || data?.schoolHeader.schoolName || '',
        hostOfActivity: travelForm.hostOfActivity.trim(),
        purpose: travelForm.purpose.trim(),
        memoReference: travelForm.memoReference.trim(),
        startDate: travelForm.startDate,
        endDate: travelForm.endDate,
        fundSource: travelForm.fundSource,
        estimatedExpense: Math.max(0, Number(travelForm.estimatedExpense) || 0),
        itineraryNotes: travelForm.itineraryNotes.trim(),
      });
      setData((prev) =>
        prev ? { ...prev, travelAuthorities: [item, ...prev.travelAuthorities] } : prev
      );
      setTravelModalOpen(false);
      setTab('travels');
      onToast(
        `Submitted travel request (${item.controlNo}) for School Head approval.`
      );
    } catch (err) {
      setTravelError(err instanceof Error ? err.message : 'Unable to submit travel request.');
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

  const handleLocatorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocatorError(null);
    if (!locatorForm.locatorDate || !locatorForm.destination.trim() || !locatorForm.purpose.trim()) {
      setLocatorError('Date, destination, and purpose of travel are required.');
      return;
    }
    setLocatorBusy(true);
    try {
      const item = await submitEmployeeLocator({
        locatorType: locatorForm.locatorType,
        locatorDate: locatorForm.locatorDate,
        timeRange: locatorForm.timeRange.trim(),
        destination: locatorForm.destination.trim(),
        permanentStation:
          locatorForm.permanentStation.trim() || data?.schoolHeader.schoolName || '',
        purpose: locatorForm.purpose.trim(),
      });
      setData((prev) =>
        prev ? { ...prev, locatorSlips: [item, ...(prev.locatorSlips || [])] } : prev
      );
      setLocatorModalOpen(false);
      setTab('locators');
      onToast(
        `Submitted Locator Slip (${item.controlNo}) for School Head approval.`
      );
    } catch (err) {
      setLocatorError(err instanceof Error ? err.message : 'Unable to submit locator slip.');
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

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const updated = await updateEmployeeProfile(profileForm);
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

  return (
    <div className="app-canvas-bg min-h-screen text-[var(--app-ink)]">
      <div>
        {/* Top Bar */}
        <header className="sticky top-0 z-20 border-b border-[var(--app-border)] bg-[var(--app-topbar)] backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-[var(--app-ink)]">
                Employee Self-Service
              </div>
              <div className="truncate text-[11px] text-[var(--app-ink-muted)]">
                {data?.schoolHeader.schoolName || 'HR Management Portal'}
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--app-ink-secondary)] hover:border-teal-600/50 hover:text-[var(--app-ink)]"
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
                Upload your 201 files or file leave, travel authority, and locator slip requests for School Head approval.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setLeaveError(null);
                  setLeaveModalOpen(true);
                }}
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

          {/* 5-Column Summary Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 lg:gap-4">
            <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4">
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
            </div>
            <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4">
              <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
                <span>Files Submitted</span>
                <FileText className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : (data?.documents.length || 0)}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)] tabular-nums">
                {(data?.documents || []).filter((d) => d.verificationStatus === 'Verified').length} verified by HR
              </div>
            </div>
            <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4">
              <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
                <span>Pending Leaves</span>
                <CalendarPlus className="h-4 w-4 text-amber-700 dark:text-amber-300" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : pendingLeaves}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)] tabular-nums">
                {data?.leaveApplications.length || 0} total filed
              </div>
            </div>
            <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4">
              <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
                <span>Pending Travel</span>
                <Plane className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : pendingTravels}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)] tabular-nums">
                {data?.travelAuthorities.length || 0} total requests
              </div>
            </div>
            <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4">
              <div className="flex items-center justify-between text-xs text-[var(--app-ink-muted)]">
                <span>Pending Locator</span>
                <MapPin className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : pendingLocators}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)] tabular-nums">
                {data?.locatorSlips?.length || 0} total slips
              </div>
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[var(--app-surface-muted)] p-1">
            {(
              [
                { id: 'vault', label: `My 201 Files (${data?.documents.length || 0})`, icon: FolderOpen },
                { id: 'leaves', label: `Leave Requests (${data?.leaveApplications.length || 0})`, icon: CalendarPlus },
                { id: 'travels', label: `Travel Orders (${data?.travelAuthorities.length || 0})`, icon: Plane },
                { id: 'locators', label: `Locator Slips (${data?.locatorSlips?.length || 0})`, icon: MapPin },
                { id: 'profile', label: 'My Profile', icon: User },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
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

          {/* Tab Body */}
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
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--app-border)]">
                    <div
                      className="h-full rounded-full bg-teal-700 transition-all duration-300 dark:bg-teal-500"
                      style={{ width: `${docStats.percentage}%` }}
                    />
                  </div>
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
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'leaves' && (
            <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
              <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
                <h3 className="text-sm font-semibold">My Leave Applications</h3>
                <button
                  type="button"
                  onClick={() => {
                    setLeaveError(null);
                    setLeaveModalOpen(true);
                  }}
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
                              <div>{formatShortDateRange(item.locatorDate, item.locatorDate)}</div>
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

          {tab === 'profile' && (
            <form
              onSubmit={handleSaveProfile}
              className="space-y-6 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5"
            >
              <div>
                <h3 className="text-sm font-semibold">Official Record (HR-Managed)</h3>
                <p className="text-xs text-[var(--app-ink-muted)]">
                  Contact HR to correct plantilla, salary grade, or appointment details.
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
                      onChange={(e) => setProfileForm({ ...profileForm, mobileNumber: e.target.value })}
                      className={inputCls}
                      placeholder="09XX-XXX-XXXX"
                    />
                  </Field>
                  <Field label="Email Address">
                    <input
                      type="email"
                      value={profileForm.email}
                      onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Blood Type">
                    <input
                      value={profileForm.bloodType}
                      onChange={(e) => setProfileForm({ ...profileForm, bloodType: e.target.value })}
                      className={inputCls}
                      placeholder="e.g. O+"
                    />
                  </Field>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <Field label="Residential Address">
                      <input
                        value={profileForm.residentialAddress}
                        onChange={(e) =>
                          setProfileForm({ ...profileForm, residentialAddress: e.target.value })
                        }
                        className={inputCls}
                      />
                    </Field>
                  </div>
                  <Field label="Emergency Contact Name">
                    <input
                      value={profileForm.emergencyContactName}
                      onChange={(e) =>
                        setProfileForm({ ...profileForm, emergencyContactName: e.target.value })
                      }
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Relationship">
                    <input
                      value={profileForm.emergencyContactRelation}
                      onChange={(e) =>
                        setProfileForm({
                          ...profileForm,
                          emergencyContactRelation: e.target.value,
                        })
                      }
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Emergency Phone">
                    <input
                      value={profileForm.emergencyContactPhone}
                      onChange={(e) =>
                        setProfileForm({ ...profileForm, emergencyContactPhone: e.target.value })
                      }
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
          )}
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
              <Field label="File Scan (PDF, JPG, PNG, WebP · max 5 MB) *">
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex w-full items-center justify-between rounded-lg border border-dashed border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 px-3 py-2.5 text-xs text-[var(--app-ink-secondary)] hover:border-teal-600/60"
                >
                  <span className="truncate">
                    {uploadFileName || 'Tap to choose PDF or image scan...'}
                  </span>
                  <Upload className="h-3.5 w-3.5 shrink-0" />
                </button>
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
              <h3 className="text-sm font-bold">File Leave Application</h3>
              <button
                type="button"
                onClick={() => setLeaveModalOpen(false)}
                aria-label="Close"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5">
              {leaveError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {leaveError}
                </div>
              )}
              <Field label="Type of Leave">
                <select
                  value={leaveForm.leaveTypeId}
                  onChange={(e) => setLeaveForm({ ...leaveForm, leaveTypeId: e.target.value })}
                  className={inputCls}
                >
                  {CSC_LEAVE_TYPES.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label} ({l.withPay ? 'With Pay' : 'Without Pay'})
                    </option>
                  ))}
                </select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Start Date">
                  <input
                    type="date"
                    required
                    value={leaveForm.startDate}
                    onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })}
                    className={inputCls}
                  />
                </Field>
                <Field label="End Date">
                  <input
                    type="date"
                    required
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
                <Field label="Location / Destination">
                  <input
                    value={leaveForm.locationDetail}
                    onChange={(e) => setLeaveForm({ ...leaveForm, locationDetail: e.target.value })}
                    className={inputCls}
                    placeholder="Within Philippines / Abroad..."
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
                disabled={leaveBusy}
                className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
              >
                {leaveBusy ? 'Submitting...' : 'Submit Application'}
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
                    placeholder={data?.schoolHeader.schoolName || 'Official Station'}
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
                    value={travelForm.startDate}
                    onChange={(e) => setTravelForm({ ...travelForm, startDate: e.target.value })}
                    className={inputCls}
                  />
                </Field>
                <Field label="Return Date">
                  <input
                    type="date"
                    required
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
                {travelBusy ? 'Submitting...' : 'Submit Travel Request'}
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
                    value={locatorForm.locatorDate}
                    onChange={(e) => setLocatorForm({ ...locatorForm, locatorDate: e.target.value })}
                    className={inputCls}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Time Window">
                  <input
                    value={locatorForm.timeRange}
                    onChange={(e) => setLocatorForm({ ...locatorForm, timeRange: e.target.value })}
                    className={inputCls}
                    placeholder="e.g. 08:00 AM - 05:00 PM"
                  />
                </Field>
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
              </div>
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
                disabled={locatorBusy}
                className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
              >
                {locatorBusy ? 'Submitting...' : 'Submit Locator Slip'}
              </button>
            </div>
          </form>
        </div>
      )}

      {data && (
        <OfficialHrFormsModal
          open={Boolean(printRecord)}
          record={printRecord}
          schoolHeader={data.schoolHeader}
          onClose={() => setPrintRecord(null)}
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
