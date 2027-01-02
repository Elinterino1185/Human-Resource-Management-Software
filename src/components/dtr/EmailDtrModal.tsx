import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Loader2,
  LogOut,
  Mail,
  Paperclip,
  RotateCcw,
  Send,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { ComputedEmployeeSummary, SchoolSettings } from '../../types/dtr';
import {
  buildEmployeeDtrEmail,
  buildEmployeeWorksheetOnlyEmail,
  connectGmailForSending,
  DEFAULT_DTR_EMAIL_TEMPLATE,
  disconnectGmail,
  DtrEmailMode,
  DtrEmailTemplate,
  formatEmailSubjectPreview,
  getGmailConnection,
  isValidEmailAddress,
  loadPreferredSenderEmail,
  loadSavedEmailTemplate,
  saveEmailTemplate,
  savePreferredSenderEmail,
  sendEmployeeDtrEmail,
} from '../../utils/gmailDtr';
import { formatHM, formatTime12h, getDedBreakdown, MONTH_NAMES } from '../../utils/dtrEngine';
import { isSafeDtrSourceDataUrl, sanitizeDtrFileName } from '../../utils/dtrFileStore';

interface EmailDtrModalProps {
  open: boolean;
  targets: ComputedEmployeeSummary[];
  settings: SchoolSettings;
  month: number;
  year: number;
  initialMode?: DtrEmailMode;
  effectiveOnline?: boolean;
  defaultSenderEmail?: string;
  onSwitchOnline?: () => void;
  onAttachDtrFile?: (employeeId: string, fileName: string, dataUrl: string) => void;
  onClose: () => void;
  onSentSummary?: (sentCount: number, failedCount: number, mode: DtrEmailMode) => void;
}

type SendState = 'idle' | 'sending' | 'done';

interface PerRecipientResult {
  employeeId: string;
  name: string;
  email: string;
  status: 'sent' | 'failed';
  error?: string;
}

export function EmailDtrModal({
  open,
  targets,
  settings,
  month,
  year,
  initialMode = 'full',
  effectiveOnline = true,
  defaultSenderEmail = '',
  onSwitchOnline,
  onAttachDtrFile,
  onClose,
  onSentSummary,
}: EmailDtrModalProps) {
  const [gmailEmail, setGmailEmail] = useState<string | null>(
    () => getGmailConnection().email
  );
  const [gmailConnected, setGmailConnected] = useState<boolean>(
    () => getGmailConnection().connected
  );
  const [isConnecting, setIsConnecting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [sendState, setSendState] = useState<SendState>('idle');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [results, setResults] = useState<PerRecipientResult[]>([]);
  const [showPreview, setShowPreview] = useState(false);
  const [showDraftEditor, setShowDraftEditor] = useState(false);
  const [emailMode, setEmailMode] = useState<DtrEmailMode>(initialMode);
  const [emailTemplate, setEmailTemplate] = useState<DtrEmailTemplate>(() =>
    loadSavedEmailTemplate()
  );
  const [preferredSenderEmail, setPreferredSenderEmail] = useState<string>(
    () => loadPreferredSenderEmail() || defaultSenderEmail || ''
  );
  const [overrideAttachments, setOverrideAttachments] = useState<
    Record<string, { fileName: string; dataUrl: string }>
  >({});
  const [dragEmployeeId, setDragEmployeeId] = useState<string | null>(null);
  const attachInputRef = useRef<HTMLInputElement>(null);
  const attachTargetIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const conn = getGmailConnection();
    setGmailConnected(conn.connected);
    setGmailEmail(conn.email);
    setAuthError(null);
    setSendState('idle');
    setCurrentIdx(0);
    setResults([]);
    setShowPreview(initialMode === 'worksheet_only');
    setShowDraftEditor(false);
    setEmailMode(initialMode);
    setEmailTemplate(loadSavedEmailTemplate());
    setPreferredSenderEmail(loadPreferredSenderEmail() || defaultSenderEmail || '');
    setOverrideAttachments({});
  }, [open, targets, defaultSenderEmail, initialMode]);

  const handlePickActualDtr = (employeeId: string) => {
    attachTargetIdRef.current = employeeId;
    attachInputRef.current?.click();
  };

  const processAttachedDtrFile = (empId: string, file: File | undefined) => {
    if (!file || !empId) return;
    const allowedTypes = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
    const lowerName = file.name.toLowerCase();
    const hasAllowedExt =
      lowerName.endsWith('.pdf') ||
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.jpg') ||
      lowerName.endsWith('.jpeg') ||
      lowerName.endsWith('.webp');
    if ((file.type && !allowedTypes.has(file.type.toLowerCase())) || (!file.type && !hasAllowedExt)) {
      setAuthError('Please attach a valid PDF, PNG, JPEG, or WebP DTR file.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setAuthError('The selected DTR file is too large (maximum 20 MB).');
      return;
    }
    const safeName = sanitizeDtrFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!isSafeDtrSourceDataUrl(dataUrl)) {
        setAuthError('Could not attach that file. Only PDF, PNG, JPEG, and WebP DTR files are allowed.');
        return;
      }
      setAuthError(null);
      setOverrideAttachments((prev) => ({
        ...prev,
        [empId]: { fileName: safeName, dataUrl },
      }));
      onAttachDtrFile?.(empId, safeName, dataUrl);
    };
    reader.readAsDataURL(file);
  };

  const handleAttachFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const empId = attachTargetIdRef.current;
    attachTargetIdRef.current = null;
    if (!file || !empId) return;
    processAttachedDtrFile(empId, file);
  };

  const updateTemplate = (patch: Partial<DtrEmailTemplate>) => {
    setEmailTemplate((prev) => {
      const next = { ...prev, ...patch };
      saveEmailTemplate(next);
      return next;
    });
  };

  const resetTemplate = () => {
    setEmailTemplate(DEFAULT_DTR_EMAIL_TEMPLATE);
    saveEmailTemplate(DEFAULT_DTR_EMAIL_TEMPLATE);
  };

  const { sendable, missingEmail } = useMemo(() => {
    const ok: ComputedEmployeeSummary[] = [];
    const miss: ComputedEmployeeSummary[] = [];
    for (const s of targets) {
      if (isValidEmailAddress(s.employee.email)) ok.push(s);
      else miss.push(s);
    }
    return { sendable: ok, missingEmail: miss };
  }, [targets]);

  const previewSample = sendable[0] || targets[0] || null;
  const previewContent = useMemo(() => {
    if (!previewSample) return null;
    return emailMode === 'worksheet_only'
      ? buildEmployeeWorksheetOnlyEmail(previewSample, settings, month, year)
      : buildEmployeeDtrEmail(previewSample, settings, month, year, emailTemplate);
  }, [previewSample, settings, month, year, emailTemplate, emailMode]);

  if (!open) return null;

  const isSingle = targets.length === 1;
  const monthLabel = `${MONTH_NAMES[month - 1]} ${year}`;
  const sentCount = results.filter((r) => r.status === 'sent').length;
  const failedCount = results.filter((r) => r.status === 'failed').length;

  const handleConnectGoogle = async () => {
    if (!effectiveOnline) {
      setAuthError('Switch to Online Mode first before connecting Gmail.');
      return;
    }
    setAuthError(null);
    setIsConnecting(true);
    try {
      const { email } = await connectGmailForSending(preferredSenderEmail);
      setGmailConnected(true);
      setGmailEmail(email);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.';
      setAuthError(message);
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    await disconnectGmail();
    setGmailConnected(false);
    setGmailEmail(null);
  };

  const handleConfirmSend = async () => {
    if (!effectiveOnline || !gmailConnected || sendable.length === 0) return;
    setAuthError(null);
    setSendState('sending');
    setResults([]);
    setCurrentIdx(0);

    const nextResults: PerRecipientResult[] = [];
    let okTotal = 0;
    let failTotal = 0;

    for (let i = 0; i < sendable.length; i += 1) {
      const summary = sendable[i];
      setCurrentIdx(i + 1);
      try {
        await sendEmployeeDtrEmail(
          summary,
          settings,
          month,
          year,
          emailTemplate,
          overrideAttachments[summary.employee.id],
          { mode: emailMode, attachFile: emailMode === 'full' }
        );
        okTotal += 1;
        nextResults.push({
          employeeId: summary.employee.id,
          name: summary.employee.name,
          email: summary.employee.email,
          status: 'sent',
        });
      } catch (err) {
        failTotal += 1;
        const msg = err instanceof Error ? err.message : 'Failed to send email.';
        nextResults.push({
          employeeId: summary.employee.id,
          name: summary.employee.name,
          email: summary.employee.email,
          status: 'failed',
          error: msg,
        });
        if (!getGmailConnection().connected) {
          setGmailConnected(false);
          setGmailEmail(null);
          setAuthError(msg);
          break;
        }
      }
      setResults([...nextResults]);
    }

    setResults([...nextResults]);
    setSendState('done');
    onSentSummary?.(okTotal, failTotal, emailMode);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="email-dtr-modal-title"
      className="no-print fixed inset-0 z-[65] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={() => {
        if (sendState !== 'sending') onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--app-border)] bg-[var(--app-surface-muted)] px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-700 dark:bg-[#1e352d] dark:text-[#7fd4b8]">
              <Mail className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="email-dtr-modal-title"
                className="text-base font-bold text-[var(--app-ink)]"
              >
                {emailMode === 'worksheet_only'
                  ? isSingle
                    ? 'Email Employee DTR Worksheet'
                    : 'Email Employee DTR Worksheets'
                  : isSingle
                  ? 'Email Individual DTR'
                  : 'Email Individual DTRs'}
              </h3>
              <p className="text-xs text-[var(--app-ink-secondary)]">
                {emailMode === 'worksheet_only'
                  ? `${monthLabel} · Sends only the employee name, period covered, and Actual DTR table`
                  : `${monthLabel} · Auto-drafted DTR log ready to review or customize`}
              </p>
            </div>
          </div>
          {sendState !== 'sending' && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close email dialog"
              className="rounded-lg p-1.5 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface)] hover:text-[var(--app-ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {/* Offline Mode Guard Banner */}
          {!effectiveOnline && (
            <div className="flex flex-col justify-between gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-amber-900 sm:flex-row sm:items-center dark:border-amber-800 dark:bg-[#2c2516] dark:text-[#ebd090]">
              <div className="flex items-start gap-2">
                <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <div className="font-semibold">Offline Mode is active</div>
                  <div className="mt-0.5 text-[11px] opacity-90">
                    Connect to the internet (Online Mode) to sign in with Google and send DTR emails.
                  </div>
                </div>
              </div>
              {onSwitchOnline && (
                <button
                  type="button"
                  onClick={onSwitchOnline}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800 whitespace-nowrap"
                >
                  <Wifi className="h-3.5 w-3.5" />
                  Connect Online
                </button>
              )}
            </div>
          )}

          {/* Gmail Connection Box */}
          <div className="space-y-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-4 py-3">
            {gmailConnected ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-teal-700 dark:text-[#7fd4b8]">
                    Gmail Connected
                  </div>
                  <div className="truncate font-medium text-[var(--app-ink)]">
                    Sending from {gmailEmail}
                  </div>
                  {preferredSenderEmail &&
                    gmailEmail &&
                    gmailEmail.toLowerCase() !== preferredSenderEmail.trim().toLowerCase() && (
                      <div className="mt-0.5 text-[11px] text-amber-800 dark:text-[#e2b45d]">
                        Preferred sender is {preferredSenderEmail} — click Switch Account to sign in with it.
                      </div>
                    )}
                </div>
                {sendState !== 'sending' && (
                  <button
                    type="button"
                    onClick={() => void handleDisconnectGoogle()}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--app-ink-secondary)] hover:text-rose-700"
                  >
                    <LogOut className="h-3 w-3" />
                    Switch Account
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="min-w-0">
                    <div className="font-semibold text-[var(--app-ink)]">
                      Connect your Google or DepEd email to send DTRs
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)]">
                      Sign in with any individual DepEd email, school email, or Gmail account so replies come straight back to you.
                    </div>
                  </div>
                  {/* Standard Sign in with Google button */}
                  <button
                    type="button"
                    disabled={isConnecting || !effectiveOnline}
                    onClick={() => void handleConnectGoogle()}
                    className="inline-flex h-10 shrink-0 items-center gap-2.5 rounded-full border border-[#747775] bg-white px-4 text-[13px] font-medium text-[#1f1f1f] shadow-xs transition-colors hover:bg-[#f8f9fa] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                  >
                    {isConnecting ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#444746]" />
                    ) : (
                      <svg className="h-4 w-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                      </svg>
                    )}
                    Sign in with Google
                  </button>
                </div>
                <div className="flex flex-col gap-1 border-t border-[var(--app-border)]/70 pt-2.5 sm:flex-row sm:items-center sm:gap-2.5">
                  <label
                    htmlFor="preferred-sender-email"
                    className="shrink-0 text-[11px] font-medium text-[var(--app-ink-secondary)]"
                  >
                    Sender email:
                  </label>
                  <input
                    id="preferred-sender-email"
                    type="email"
                    value={preferredSenderEmail}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPreferredSenderEmail(val);
                      savePreferredSenderEmail(val);
                    }}
                    placeholder="you@deped.gov.ph or school@gmail.com"
                    className="min-w-0 flex-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </>
            )}
          </div>

          {authError && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800 dark:border-rose-900 dark:bg-[#311c20] dark:text-[#f0b4ba]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          {/* Sending / Completed View */}
          {sendState !== 'idle' ? (
            <div className="space-y-3">
              {sendState === 'sending' && (
                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--app-ink-secondary)]">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-700 dark:text-[#7fd4b8]" />
                      Sending email {currentIdx} of {sendable.length}...
                    </span>
                    <span className="font-mono tabular-nums">
                      {Math.round((currentIdx / Math.max(1, sendable.length)) * 100)}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--app-surface-muted)]">
                    <div
                      className="h-full origin-left bg-teal-600 transition-transform duration-300 dark:bg-[#5eb89b]"
                      style={{
                        transform: `scaleX(${Math.max(0.05, currentIdx / Math.max(1, sendable.length))})`,
                      }}
                    />
                  </div>
                </div>
              )}

              {sendState === 'done' && (
                <div
                  className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 ${
                    failedCount === 0
                      ? 'border-teal-200 bg-teal-50/80 text-teal-900 dark:border-teal-800 dark:bg-[#193028] dark:text-[#b7e8d6]'
                      : 'border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-800 dark:bg-[#2c2516] dark:text-[#ebd090]'
                  }`}
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <div className="font-semibold">
                      Sent {sentCount} of {sendable.length} email{sendable.length === 1 ? '' : 's'}
                      {failedCount > 0 ? ` · ${failedCount} failed` : ''}
                      {missingEmail.length > 0 ? ` · ${missingEmail.length} skipped (no email)` : ''}
                    </div>
                  </div>
                </div>
              )}

              <div className="overflow-hidden rounded-lg border border-[var(--app-border)]">
                <ul className="max-h-56 divide-y divide-[var(--app-border)]/70 overflow-y-auto">
                  {results.map((r) => (
                    <li
                      key={r.employeeId}
                      className="flex items-center justify-between gap-3 px-3.5 py-2"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[var(--app-ink)]">
                          {r.name}
                        </div>
                        <div className="truncate text-[11px] text-[var(--app-ink-muted)]">
                          {r.email}
                          {r.error ? ` — ${r.error}` : ''}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 font-semibold ${
                          r.status === 'sent'
                            ? 'text-teal-700 dark:text-[#7fd4b8]'
                            : 'text-rose-700 dark:text-[#e58c94]'
                        }`}
                      >
                        {r.status === 'sent' ? 'Sent' : 'Failed'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            /* Confirmation Preview */
            <div className="space-y-3">
              {/* Mode Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setEmailMode('full');
                    setShowDraftEditor(false);
                  }}
                  className={`flex-1 rounded-md px-3 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    emailMode === 'full'
                      ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                      : 'text-[var(--app-ink-secondary)] hover:text-[var(--app-ink)]'
                  }`}
                >
                  Full DTR Summary (+ File)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEmailMode('worksheet_only');
                    setShowDraftEditor(false);
                  }}
                  className={`flex-1 rounded-md px-3 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    emailMode === 'worksheet_only'
                      ? 'bg-teal-700 text-white shadow-xs dark:bg-teal-600'
                      : 'text-[var(--app-ink-secondary)] hover:text-[var(--app-ink)]'
                  }`}
                >
                  DTR Worksheet Only
                </button>
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--app-ink)]">
                    Recipients ({sendable.length} ready
                    {missingEmail.length > 0 ? `, ${missingEmail.length} missing email` : ''})
                  </span>
                  <div className="flex items-center gap-3">
                    {emailMode === 'full' && (
                      <button
                        type="button"
                        onClick={() => setShowDraftEditor((v) => !v)}
                        className="inline-flex items-center gap-1 font-medium text-[var(--app-ink-secondary)] hover:text-[var(--app-ink)]"
                      >
                        <Edit3 className="h-3 w-3" />
                        {showDraftEditor ? 'Done Editing' : 'Customize Draft'}
                      </button>
                    )}
                    {previewContent && (
                      <button
                        type="button"
                        onClick={() => setShowPreview((p) => !p)}
                        className="font-medium text-teal-700 hover:underline dark:text-[#7fd4b8]"
                      >
                        {showPreview ? 'Hide Preview' : 'Preview Message'}
                      </button>
                    )}
                  </div>
                </div>

                <input
                  ref={attachInputRef}
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/webp"
                  onChange={handleAttachFileChange}
                  className="hidden"
                />

                <div className="overflow-hidden rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)]">
                  <ul className="max-h-48 divide-y divide-[var(--app-border)]/70 overflow-y-auto">
                    {sendable.map((s) => {
                      const override = overrideAttachments[s.employee.id];
                      const hasActualFile = Boolean(override?.dataUrl || s.sourceFileDataUrl);
                      const fileLabel = override?.fileName || s.sourceFileName || 'Actual DTR.pdf';
                      const isRowDragging = dragEmployeeId === s.employee.id;
                      return (
                        <li
                          key={s.employee.id}
                          onDragOver={(e) => {
                            e.preventDefault();
                            if (!isRowDragging) setDragEmployeeId(s.employee.id);
                          }}
                          onDragLeave={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                              setDragEmployeeId((prev) =>
                                prev === s.employee.id ? null : prev
                              );
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            setDragEmployeeId(null);
                            const file = e.dataTransfer?.files?.[0];
                            if (file) processAttachedDtrFile(s.employee.id, file);
                          }}
                          className={`flex items-center justify-between gap-3 px-3.5 py-2 transition-colors ${
                            isRowDragging
                              ? 'bg-teal-50/90 ring-2 ring-inset ring-dashed ring-teal-600 dark:bg-teal-950/50 dark:ring-teal-400'
                              : ''
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-semibold text-[var(--app-ink)]">
                              {s.employee.name}
                            </div>
                            <div className="truncate text-[11px] text-[var(--app-ink-muted)]">
                              {s.employee.email}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                              {emailMode === 'worksheet_only' ? (
                                <span className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-[#7fd4b8]">
                                  Actual DTR worksheet table only (no file attachment)
                                </span>
                              ) : (
                                <>
                                  {hasActualFile ? (
                                    <span className="inline-flex max-w-[260px] items-center gap-1 truncate font-medium text-teal-700 dark:text-[#7fd4b8]">
                                      <Paperclip className="h-3 w-3 shrink-0" />
                                      <span className="truncate" title={fileLabel}>
                                        Actual DTR: {fileLabel}
                                      </span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-[#e2b45d]">
                                      <Paperclip className="h-3 w-3 shrink-0" />
                                      Fallback Form 48 (actual PDF not saved)
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handlePickActualDtr(s.employee.id)}
                                    className="rounded border border-dashed border-[var(--app-border)] bg-[var(--app-surface-muted)] px-2 py-0.5 text-[10px] font-medium text-[var(--app-ink-secondary)] hover:border-teal-600/60 hover:text-[var(--app-ink)] whitespace-nowrap"
                                  >
                                    {isRowDragging
                                      ? 'Drop PDF here'
                                      : hasActualFile
                                      ? 'Drop or Replace PDF'
                                      : 'Drop or Attach PDF'}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-[var(--app-ink-secondary)] tabular-nums">
                            {s.totalDedFormatted}
                          </span>
                        </li>
                      );
                    })}
                    {missingEmail.map((s) => (
                      <li
                        key={s.employee.id}
                        className="flex items-center justify-between gap-3 bg-amber-50/50 px-3.5 py-2 dark:bg-[#2c2516]/40"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[var(--app-ink)]">
                            {s.employee.name}
                          </div>
                          <div className="text-[11px] text-amber-800 dark:text-[#e2b45d]">
                            Missing or invalid email — will be skipped
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2.5 text-[11px] leading-relaxed text-[var(--app-ink-secondary)]">
                <div className="font-semibold text-[var(--app-ink)]">
                  Subject:{' '}
                  {emailMode === 'worksheet_only'
                    ? isSingle && previewContent
                      ? previewContent.subject
                      : `Actual DTR Worksheet — <Employee Name> | ${monthLabel}`
                    : isSingle && previewContent
                    ? previewContent.subject
                    : formatEmailSubjectPreview(
                        emailTemplate.subjectTemplate,
                        monthLabel,
                        '<Employee Name>',
                        settings.schoolName || 'School'
                      )}
                </div>
                {emailMode === 'worksheet_only' ? (
                  <p className="mt-1">
                    Sends <strong>only</strong> the employee&apos;s name, period covered (<strong>{monthLabel}</strong>), and the <strong>Actual DTR</strong> daily worksheet table with totals (no leave credits, no salary deduction, no correction notice, and no file attachment).
                  </p>
                ) : (
                  <>
                    <p className="mt-1">
                      Auto-drafted email includes each employee&apos;s daily AM/PM logs, deductions
                      {emailTemplate.includeCredits !== false
                        ? ', leave/service credits status (VSC for teachers; VL/SL for non-teaching personnel),'
                        : ''}{' '}
                      and Form 7 remarks — plus the Manual DTR correction notice. Attachment is strictly the individual DTR (uploaded source DTR or Civil Service Form 48; administrative payroll reports like Form 7 or MPWRS are never attached).
                    </p>
                    <label className="mt-2.5 flex cursor-pointer items-center gap-2 border-t border-[var(--app-border)] pt-2 text-[11px] font-medium text-[var(--app-ink)] select-none">
                      <input
                        type="checkbox"
                        checked={emailTemplate.includeCredits !== false}
                        onChange={(e) => updateTemplate({ includeCredits: e.target.checked })}
                        className="h-3.5 w-3.5 rounded border-[var(--app-border)] accent-teal-700"
                      />
                      <span>
                        Include Leave / Service Credits status in email (VSC for teachers; VL/SL for non-teaching personnel)
                      </span>
                    </label>
                  </>
                )}
              </div>

              {emailMode === 'full' && showDraftEditor && (
                <div className="space-y-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/70 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--app-ink)]">
                      Customize Email Draft (saved automatically)
                    </span>
                    <button
                      type="button"
                      onClick={resetTemplate}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-2 py-1 text-[11px] font-medium text-[var(--app-ink-secondary)] hover:text-[var(--app-ink)]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset Default
                    </button>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--app-ink-secondary)]">
                      Subject Template{' '}
                      <span className="text-[10px] text-[var(--app-ink-muted)]">
                        (use {'{month}'}, {'{employee}'}, {'{school}'})
                      </span>
                    </label>
                    <input
                      type="text"
                      value={emailTemplate.subjectTemplate}
                      onChange={(e) => updateTemplate({ subjectTemplate: e.target.value })}
                      className="mt-1 w-full rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs text-[var(--app-ink)] focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--app-ink-secondary)]">
                      Opening Message
                    </label>
                    <textarea
                      rows={2}
                      value={emailTemplate.openingNote}
                      onChange={(e) => updateTemplate({ openingNote: e.target.value })}
                      className="mt-1 w-full rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs text-[var(--app-ink)] focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--app-ink-secondary)]">
                      Correction / Manual DTR Instructions
                    </label>
                    <textarea
                      rows={4}
                      value={emailTemplate.correctionNote}
                      onChange={(e) => updateTemplate({ correctionNote: e.target.value })}
                      className="mt-1 w-full rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs text-[var(--app-ink)] focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {showPreview && previewContent && previewSample && (
                emailMode === 'worksheet_only' ? (
                  <div className="overflow-hidden rounded-lg border border-[var(--app-border)] bg-white text-[#1f2933]">
                    <div className="bg-[#1a2c25] px-3.5 py-2.5 text-[#f3f7f5]">
                      <div className="text-xs font-bold">{previewSample.employee.name}</div>
                      <div className="text-[11px] text-[#cfe2da]">
                        Period Covered: <strong>{monthLabel}</strong>
                        {settings.schoolName ? ` | ${settings.schoolName}` : ''}
                      </div>
                    </div>
                    <div className="max-h-60 overflow-auto">
                      <table className="w-full border-collapse text-[10px]">
                        <thead className="sticky top-0 z-10">
                          <tr className="bg-[#f5ecd2] text-[#1f2933]">
                            <th rowSpan={2} className="border border-[#cbd5d1] px-1.5 py-1 text-center font-bold">Date</th>
                            <th colSpan={4} className="border border-[#cbd5d1] px-1.5 py-1 text-center font-bold">Actual DTR</th>
                            <th rowSpan={2} className="border border-[#cbd5d1] px-1.5 py-1 text-center font-bold">DED</th>
                          </tr>
                          <tr className="bg-[#f7f0dc] text-[#334155] text-[9px]">
                            <th className="border border-[#cbd5d1] px-1 py-0.5 text-center font-bold">AM IN</th>
                            <th className="border border-[#cbd5d1] px-1 py-0.5 text-center font-bold">AM OUT</th>
                            <th className="border border-[#cbd5d1] px-1 py-0.5 text-center font-bold">PM IN</th>
                            <th className="border border-[#cbd5d1] px-1 py-0.5 text-center font-bold">PM OUT</th>
                          </tr>
                        </thead>
                        <tbody>
                          {previewSample.days.map((d) => {
                            const isRest = d.status === 'weekend';
                            const hasFullDayRemark =
                              !isRest &&
                              !d.entry.amIn &&
                              !d.entry.amOut &&
                              !d.entry.pmIn &&
                              !d.entry.pmOut &&
                              Boolean(d.entry.rawRemark.trim());
                            const ded = getDedBreakdown(d);
                            const dedIsTime =
                              d.totalDedMins > 0 &&
                              d.status !== 'absent' &&
                              d.status !== 'excused' &&
                              d.status !== 'holiday';
                            const dayHasAnyEntry = Boolean(
                              d.entry.amIn || d.entry.amOut || d.entry.pmIn || d.entry.pmOut
                            );
                            const highlightBlankCells =
                              !isRest &&
                              !hasFullDayRemark &&
                              d.status !== 'holiday' &&
                              d.status !== 'excused' &&
                              previewSample.hasAnyDtrLog &&
                              (d.status !== 'blank_unimported' || dayHasAnyEntry);
                            return (
                              <tr key={d.day}>
                                <td className="border border-[#cbd5d1] bg-[#f5ecd2] px-1.5 py-0.5 text-center font-mono font-bold">
                                  {d.day}
                                </td>
                                {isRest ? (
                                  <td colSpan={4} className="border border-[#cbd5d1] bg-[#ebd0d5] px-2 py-0.5 text-center text-[9px] font-semibold tracking-wide text-[#7a4b56]">
                                    {d.weekdayLabel.toUpperCase()}
                                  </td>
                                ) : hasFullDayRemark ? (
                                  <td colSpan={4} className="border border-[#cbd5d1] bg-[#fafbfa] px-2 py-0.5 text-center text-[9.5px] font-bold text-[#9f2c2c]">
                                    {d.entry.rawRemark.trim().toUpperCase()}
                                  </td>
                                ) : (
                                  (['amIn', 'amOut', 'pmIn', 'pmOut'] as const).map((field) => {
                                    const val = d.entry[field];
                                    const formatted = formatTime12h(val);
                                    const isBlankWarning = highlightBlankCells && !val;
                                    const isAlert =
                                      (field === 'amIn' && d.amLateMins > 0) ||
                                      (field === 'amOut' && d.amUtMins > 0) ||
                                      (field === 'pmIn' && d.pmLateMins > 0) ||
                                      (field === 'pmOut' && d.pmUtMins > 0);
                                    return (
                                      <td
                                        key={field}
                                        className={`border border-[#cbd5d1] px-1 py-0.5 text-center font-mono whitespace-nowrap ${
                                          isBlankWarning
                                            ? 'bg-[#f7e9cb]'
                                            : isAlert
                                            ? 'bg-[#fcebed] font-bold text-[#a4262c]'
                                            : 'bg-[#fafbfa]'
                                        } ${!formatted && !isAlert ? 'text-[#b58d3d]' : ''}`}
                                      >
                                        {formatted || '—'}
                                      </td>
                                    );
                                  })
                                )}
                                <td
                                  className={`border border-[#cbd5d1] px-1 py-0.5 text-center font-mono font-bold whitespace-nowrap ${
                                    isRest
                                      ? 'bg-[#edf3f7] text-[#8b9aa3]'
                                      : dedIsTime
                                      ? 'bg-[#fce7e9] text-[#a4262c]'
                                      : d.status === 'absent'
                                      ? 'bg-[#cfe7f5] text-[#a4262c]'
                                      : d.status === 'incomplete'
                                      ? 'bg-[#fdf0cc] text-[#8a5300]'
                                      : ded.main
                                      ? 'bg-[#cdeaf7] text-[#1a282d]'
                                      : 'bg-[#f2f7fb]'
                                  }`}
                                >
                                  <div>{ded.main}</div>
                                  {ded.detail && (
                                    <div className="text-[8.5px] font-semibold leading-tight">
                                      {ded.detail}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="border-t-2 border-[#9fb0a9] bg-[#edf2f5]">
                            <td colSpan={5} className="border border-[#cbd5d1] px-2 py-1.5 text-right text-[9.5px] font-bold tracking-wide text-[#334155] uppercase">
                              Total Tardiness / Undertime / Absences (D/HH/MM)
                            </td>
                            <td
                              className={`border border-[#cbd5d1] px-1.5 py-1 text-center font-mono font-bold whitespace-nowrap ${
                                previewSample.totalDedMins > 0
                                  ? 'bg-[#f8dfe2] text-[#a4262c]'
                                  : 'bg-[#cdeaf7] text-[#0f5c52]'
                              }`}
                            >
                              <div>{previewSample.totalDedFormatted}</div>
                              {previewSample.totalDedMins > 0 && (
                                <div className="text-[8.5px] font-semibold leading-tight">
                                  {[
                                    previewSample.totalLateMins > 0 ? `L:${formatHM(previewSample.totalLateMins)}` : '',
                                    previewSample.totalUtMins > 0 ? `UT:${formatHM(previewSample.totalUtMins)}` : '',
                                    previewSample.totalAbsentDaysCount > 0 ? `A:${previewSample.totalAbsentDaysCount}d` : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                              )}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)]">
                    <div className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3 py-1.5 text-[11px] font-semibold text-[var(--app-ink-secondary)]">
                      Plain-text Preview ({previewSample.employee.name})
                    </div>
                    <pre className="max-h-48 overflow-auto p-3 font-mono text-[10.5px] leading-relaxed whitespace-pre-wrap text-[var(--app-ink-secondary)]">
                      {previewContent.plainText}
                    </pre>
                  </div>
                )
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-[var(--app-border)] bg-[var(--app-surface-muted)] px-5 py-3.5">
          {sendState === 'done' ? (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-[#f3faf7] hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              Done
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={sendState === 'sending'}
                onClick={onClose}
                className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-medium text-[var(--app-ink-secondary)] hover:text-[var(--app-ink)] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  !effectiveOnline ||
                  !gmailConnected ||
                  sendable.length === 0 ||
                  sendState === 'sending'
                }
                onClick={() => void handleConfirmSend()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-[#f3faf7] transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                {sendState === 'sending' ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Sending...
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    Confirm &amp; Send ({sendable.length})
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
