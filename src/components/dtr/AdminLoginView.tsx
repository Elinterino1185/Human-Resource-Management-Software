import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Loader2,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  UserCheck,
} from 'lucide-react';
import { SchoolSettings } from '../../types/dtr';
import type { EmployeeSessionInfo, SchoolHeadSessionInfo } from '../../types/hr';
import { isSafeRasterLogoDataUrl } from '../../utils/logoImage';
import {
  fetchForgotPasswordQuestions,
  isNoAdminAccountError,
  loginAdmin,
  resetPasswordWithSecurityQuestions,
  SECURITY_QUESTION_PRESETS,
  setupAdminAccount,
} from '../../utils/adminAuth';
import { loginEmployeeGoogle, loginEmployeePassword } from '../../utils/employeeClient';
import {
  fetchSchoolHeadAuthStatus,
  fetchSchoolHeadForgotQuestions,
  loginSchoolHead,
  resetSchoolHeadPassword,
  setupSchoolHeadAccount,
  type SchoolHeadAuthStatus,
} from '../../utils/schoolHeadClient';
import { logOut as firebaseSignOut, signInWithGoogle } from '../../lib/firebase';
import { AppThemeId, isDarkTheme, switchThemeMode } from '../../utils/themes';

interface AdminLoginViewProps {
  settings: SchoolSettings;
  needsSetup: boolean;
  configuredViaEnv: boolean;
  theme: AppThemeId;
  onChangeTheme: (theme: AppThemeId) => void;
  onAuthenticated: (session: {
    username: string;
    email: string;
    configuredViaEnv: boolean;
    hasSecurityQuestions: boolean;
  }) => void;
  onEmployeeAuthenticated?: (session: EmployeeSessionInfo) => void;
  onSchoolHeadAuthenticated?: (session: SchoolHeadSessionInfo) => void;
  onNeedsSetupChange?: (needsSetup: boolean) => void;
}

const CUSTOM_QUESTION_VALUE = '__custom__';

export function AdminLoginView({
  settings,
  needsSetup,
  configuredViaEnv,
  theme,
  onChangeTheme,
  onAuthenticated,
  onEmployeeAuthenticated,
  onSchoolHeadAuthenticated,
  onNeedsSetupChange,
}: AdminLoginViewProps) {
  const initialPortal: 'employee' | 'admin' | 'school_head' = (() => {
    if (typeof window === 'undefined') return 'admin';
    const p = (new URLSearchParams(window.location.search).get('portal') || '').toLowerCase();
    const h = window.location.hash.toLowerCase();
    if (p === 'school-head' || p === 'school_head' || h.includes('school-head')) {
      return 'school_head';
    }
    if (p === 'employee' || h.includes('employee')) {
      return 'employee';
    }
    return 'admin';
  })();
  const [portalRole, setPortalRole] = useState<'employee' | 'admin' | 'school_head'>(initialPortal);
  const [empUsername, setEmpUsername] = useState('');
  const [empPassword, setEmpPassword] = useState('');
  const [showEmpPassword, setShowEmpPassword] = useState(false);
  const [empBusy, setEmpBusy] = useState(false);
  const [empGoogleBusy, setEmpGoogleBusy] = useState(false);
  const [empError, setEmpError] = useState<string | null>(null);

  // School Head portal auth state
  const [shStatus, setShStatus] = useState<SchoolHeadAuthStatus | null>(null);
  const [shStatusLoading, setShStatusLoading] = useState(false);
  const [shMode, setShMode] = useState<'auth' | 'forgot'>('auth');
  const [shUsername, setShUsername] = useState('');
  const [shDisplayName, setShDisplayName] = useState('');
  const [shTitle, setShTitle] = useState('');
  const [shPassword, setShPassword] = useState('');
  const [shConfirmPassword, setShConfirmPassword] = useState('');
  const [showShPassword, setShowShPassword] = useState(false);
  const [shQ1Choice, setShQ1Choice] = useState(SECURITY_QUESTION_PRESETS[0]);
  const [shQ1Custom, setShQ1Custom] = useState('');
  const [shA1, setShA1] = useState('');
  const [shQ2Choice, setShQ2Choice] = useState(SECURITY_QUESTION_PRESETS[1]);
  const [shQ2Custom, setShQ2Custom] = useState('');
  const [shA2, setShA2] = useState('');
  const [shForgotStep, setShForgotStep] = useState<'username' | 'verify'>('username');
  const [shForgotUsername, setShForgotUsername] = useState('');
  const [shLoadedQuestions, setShLoadedQuestions] = useState<string[]>([]);
  const [shForgotAnswers, setShForgotAnswers] = useState<[string, string]>(['', '']);
  const [shResetNewPassword, setShResetNewPassword] = useState('');
  const [shResetConfirmPassword, setShResetConfirmPassword] = useState('');
  const [shBusy, setShBusy] = useState(false);
  const [shError, setShError] = useState<string | null>(null);
  const [mode, setMode] = useState<'auth' | 'forgot'>('auth');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // First-use Sign Up security questions
  const [q1Choice, setQ1Choice] = useState(SECURITY_QUESTION_PRESETS[0]);
  const [q1Custom, setQ1Custom] = useState('');
  const [a1, setA1] = useState('');
  const [q2Choice, setQ2Choice] = useState(SECURITY_QUESTION_PRESETS[1]);
  const [q2Custom, setQ2Custom] = useState('');
  const [a2, setA2] = useState('');

  // Forgot-password state
  const [forgotStep, setForgotStep] = useState<'username' | 'verify'>('username');
  const [forgotUsername, setForgotUsername] = useState('');
  const [loadedQuestions, setLoadedQuestions] = useState<string[]>([]);
  const [forgotAnswers, setForgotAnswers] = useState<[string, string]>(['', '']);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const safeLogo = isSafeRasterLogoDataUrl(settings.schoolLogoDataUrl)
    ? settings.schoolLogoDataUrl
    : null;

  const resolvedQ1 = q1Choice === CUSTOM_QUESTION_VALUE ? q1Custom.trim() : q1Choice;
  const resolvedQ2 = q2Choice === CUSTOM_QUESTION_VALUE ? q2Custom.trim() : q2Choice;

  const handleEmployeePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmpError(null);
    if (!empUsername.trim() || !empPassword) {
      setEmpError('Enter your username / employee number and password.');
      return;
    }
    setEmpBusy(true);
    try {
      const session = await loginEmployeePassword(empUsername.trim(), empPassword);
      onEmployeeAuthenticated?.(session);
    } catch (err) {
      setEmpError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setEmpBusy(false);
    }
  };

  const resolvedShQ1 = shQ1Choice === CUSTOM_QUESTION_VALUE ? shQ1Custom.trim() : shQ1Choice;
  const resolvedShQ2 = shQ2Choice === CUSTOM_QUESTION_VALUE ? shQ2Custom.trim() : shQ2Choice;

  useEffect(() => {
    if (portalRole !== 'school_head') return;
    let active = true;
    setShStatusLoading(true);
    fetchSchoolHeadAuthStatus()
      .then((status) => {
        if (!active) return;
        setShStatus(status);
        setShDisplayName((prev) => prev || status.defaultSignatoryName || settings.approvedByName || '');
        setShTitle((prev) => prev || status.defaultSignatoryTitle || settings.approvedByTitle || 'Secondary School Principal II');
      })
      .catch(() => {
        if (!active) return;
        setShStatus({
          needsSetup: false,
          configuredViaEnv: false,
          hasSecurityQuestions: false,
          authenticated: false,
          username: '',
          displayName: settings.approvedByName || '',
          title: settings.approvedByTitle || 'School Head',
          defaultSignatoryName: settings.approvedByName || '',
          defaultSignatoryTitle: settings.approvedByTitle || 'School Head',
        });
      })
      .finally(() => {
        if (active) setShStatusLoading(false);
      });
    return () => {
      active = false;
    };
  }, [portalRole, settings.approvedByName, settings.approvedByTitle]);

  const handleSchoolHeadAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setShError(null);
    const trimmedUser = shUsername.trim();
    if (!trimmedUser) {
      setShError('Please enter a School Head username.');
      return;
    }
    if (!shPassword) {
      setShError('Please enter your password.');
      return;
    }
    const isSetup = Boolean(shStatus?.needsSetup);
    if (isSetup) {
      if (!shDisplayName.trim()) {
        setShError('Please enter the full name of the School Head.');
        return;
      }
      if (shPassword.length < 8) {
        setShError('Password must be at least 8 characters long.');
        return;
      }
      if (shPassword !== shConfirmPassword) {
        setShError('Passwords do not match.');
        return;
      }
      if (resolvedShQ1.length < 5 || resolvedShQ2.length < 5) {
        setShError('Please choose or type both security questions.');
        return;
      }
      if (resolvedShQ1.toLowerCase() === resolvedShQ2.toLowerCase()) {
        setShError('Please select 2 different security questions.');
        return;
      }
      if (shA1.trim().length < 2 || shA2.trim().length < 2) {
        setShError('Please enter answers for both security questions.');
        return;
      }
    }

    setShBusy(true);
    try {
      const session = isSetup
        ? await setupSchoolHeadAccount({
            username: trimmedUser,
            displayName: shDisplayName.trim(),
            title: shTitle.trim() || 'School Principal',
            password: shPassword,
            securityQuestions: [
              { question: resolvedShQ1, answer: shA1.trim() },
              { question: resolvedShQ2, answer: shA2.trim() },
            ],
          })
        : await loginSchoolHead(trimmedUser, shPassword);
      onSchoolHeadAuthenticated?.(session);
    } catch (err) {
      setShError(err instanceof Error ? err.message : 'Unable to sign in as School Head.');
    } finally {
      setShBusy(false);
    }
  };

  const handleSchoolHeadLookupQuestions = async (e: React.FormEvent) => {
    e.preventDefault();
    setShError(null);
    const trimmed = shForgotUsername.trim();
    if (!trimmed) {
      setShError('Enter your School Head username.');
      return;
    }
    setShBusy(true);
    try {
      const res = await fetchSchoolHeadForgotQuestions(trimmed);
      setShForgotUsername(res.username);
      setShLoadedQuestions(res.questions);
      setShForgotAnswers(['', '']);
      setShResetNewPassword('');
      setShResetConfirmPassword('');
      setShForgotStep('verify');
    } catch (err) {
      setShError(
        err instanceof Error ? err.message : 'Could not load School Head security questions.'
      );
    } finally {
      setShBusy(false);
    }
  };

  const handleSchoolHeadResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setShError(null);
    if (shForgotAnswers[0].trim().length < 2 || shForgotAnswers[1].trim().length < 2) {
      setShError('Please answer both security questions.');
      return;
    }
    if (shResetNewPassword.length < 8) {
      setShError('New password must be at least 8 characters.');
      return;
    }
    if (shResetNewPassword !== shResetConfirmPassword) {
      setShError('New passwords do not match.');
      return;
    }
    setShBusy(true);
    try {
      await resetSchoolHeadPassword({
        username: shForgotUsername.trim(),
        answers: shForgotAnswers,
        newPassword: shResetNewPassword,
      });
      const session = await loginSchoolHead(shForgotUsername.trim(), shResetNewPassword);
      onSchoolHeadAuthenticated?.(session);
    } catch (err) {
      setShError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setShBusy(false);
    }
  };

  const handleEmployeeGoogleSignIn = async () => {
    setEmpError(null);
    setEmpGoogleBusy(true);
    try {
      const result = await signInWithGoogle();
      const idToken = await result.user.getIdToken();
      const session = await loginEmployeeGoogle(idToken);
      onEmployeeAuthenticated?.(session);
    } catch (err) {
      await firebaseSignOut().catch(() => {});
      const code = (err as { code?: string })?.code;
      if (code !== 'auth/popup-closed-by-user') {
        setEmpError(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    } finally {
      setEmpGoogleBusy(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedUser = username.trim();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedUser) {
      setErrorMsg('Please enter an administrator username.');
      return;
    }
    if (needsSetup) {
      const emailOk =
        trimmedEmail.length >= 5 &&
        trimmedEmail.length <= 254 &&
        /^[^\s@<>(),;:"']+@[^\s@<>(),;:"']+\.[^\s@<>(),;:"']+$/.test(trimmedEmail);
      if (!emailOk) {
        setErrorMsg(
          'Please enter a valid email address (your DepEd email, school email, or Gmail).'
        );
        return;
      }
    }
    if (!password) {
      setErrorMsg('Please enter your password.');
      return;
    }

    if (needsSetup) {
      if (password.length < 8) {
        setErrorMsg('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Passwords do not match.');
        return;
      }
      if (resolvedQ1.length < 5 || resolvedQ2.length < 5) {
        setErrorMsg('Please choose or type both security questions (at least 5 characters each).');
        return;
      }
      if (resolvedQ1.toLowerCase() === resolvedQ2.toLowerCase()) {
        setErrorMsg('Please select 2 different security questions.');
        return;
      }
      if (a1.trim().length < 2 || a2.trim().length < 2) {
        setErrorMsg('Please enter answers for both security questions (at least 2 characters each).');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const session = needsSetup
        ? await setupAdminAccount(trimmedUser, trimmedEmail, password, [
            { question: resolvedQ1, answer: a1 },
            { question: resolvedQ2, answer: a2 },
          ])
        : await loginAdmin(trimmedUser, password);
      onAuthenticated({
        username: session.username,
        email: session.email,
        configuredViaEnv: session.configuredViaEnv,
        hasSecurityQuestions: session.hasSecurityQuestions,
      });
    } catch (err) {
      if (!needsSetup && isNoAdminAccountError(err)) {
        onNeedsSetupChange?.(true);
        setMode('auth');
        setErrorMsg(
          'The server restarted and no administrator account is saved yet. Complete First-Use Administrator Sign Up below to continue.'
        );
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to sign in. Please try again.'
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLookupQuestions = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmed = forgotUsername.trim();
    if (!trimmed) {
      setErrorMsg('Enter your administrator username.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetchForgotPasswordQuestions(trimmed);
      setForgotUsername(res.username);
      setLoadedQuestions(res.questions);
      setForgotAnswers(['', '']);
      setResetNewPassword('');
      setResetConfirmPassword('');
      setForgotStep('verify');
    } catch (err) {
      if (isNoAdminAccountError(err)) {
        onNeedsSetupChange?.(true);
        setMode('auth');
        setErrorMsg(
          'The server restarted and no administrator account is saved yet. Complete First-Use Administrator Sign Up below to continue.'
        );
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Could not look up security questions for that username.'
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (forgotAnswers[0].trim().length < 2 || forgotAnswers[1].trim().length < 2) {
      setErrorMsg('Please answer both security questions.');
      return;
    }
    if (resetNewPassword.length < 8) {
      setErrorMsg('New password must be at least 8 characters long.');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setErrorMsg('New passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const session = await resetPasswordWithSecurityQuestions(
        forgotUsername.trim(),
        forgotAnswers,
        resetNewPassword
      );
      onAuthenticated({
        username: session.username,
        email: session.email,
        configuredViaEnv: session.configuredViaEnv,
        hasSecurityQuestions: session.hasSecurityQuestions,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to reset password.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const openForgotMode = () => {
    setErrorMsg(null);
    setForgotUsername(username.trim());
    setForgotStep('username');
    setLoadedQuestions([]);
    setMode('forgot');
  };

  const backToSignIn = () => {
    setErrorMsg(null);
    setMode('auth');
    setForgotStep('username');
  };

  return (
    <div className="app-canvas-bg flex min-h-screen flex-col items-center justify-center p-4 sm:p-6">
      {/* Top-right Day/Dusk switcher */}
      <div className="fixed top-4 right-4 z-10 inline-flex items-center rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] p-0.5 shadow-xs">
        <button
          type="button"
          onClick={() => onChangeTheme(switchThemeMode(theme, 'light'))}
          aria-pressed={!isDarkTheme(theme)}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
            !isDarkTheme(theme)
              ? 'bg-teal-700 text-white'
              : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
          }`}
        >
          <Sun className="h-3.5 w-3.5" />
          Day
        </button>
        <button
          type="button"
          onClick={() => onChangeTheme(switchThemeMode(theme, 'dark'))}
          aria-pressed={isDarkTheme(theme)}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
            isDarkTheme(theme)
              ? 'bg-teal-600 text-white'
              : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
          }`}
        >
          <Moon className="h-3.5 w-3.5" />
          Dusk
        </button>
      </div>

      <div className={`w-full overflow-hidden rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl ${(portalRole === 'admin' && needsSetup) || (portalRole === 'school_head' && shStatus?.needsSetup) ? 'max-w-lg' : 'max-w-md'}`}>
        {/* Deep Pine Header Band */}
        <div className="border-b border-[var(--app-sidebar-border)] bg-[var(--app-sidebar)] px-6 py-7 text-center text-[#f2f7f4]">
          <div className="mx-auto flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl bg-[#2e6b59]/90 shadow-md ring-1 ring-white/15">
            {safeLogo ? (
              <img
                src={safeLogo}
                alt={`${settings.schoolName} logo`}
                className="h-full w-full bg-white object-contain p-1"
              />
            ) : (
              <svg
                viewBox="0 0 24 24"
                fill="none"
                className="h-8 w-8 text-[#eef7f3]"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="4" y="3" width="16" height="18" rx="2" />
                <line x1="8" y1="8" x2="16" y2="8" />
                <line x1="8" y1="12.5" x2="13" y2="12.5" />
                <line x1="8" y1="17" x2="15" y2="17" />
              </svg>
            )}
          </div>
          <h1 className="mt-4 text-xl font-bold tracking-tight text-[#f2f7f4]">
            HR Management Portal
          </h1>
          <p className="mt-0.5 text-[10.5px] font-medium tracking-wide text-[#8fb3a3]">
            Developed by Sir El Interino
          </p>
          {settings.schoolName ? (
            <p className="mt-2 text-xs font-medium text-[#b5cdc2]">
              {settings.schoolName}
            </p>
          ) : (
            <p className="mt-2 text-xs font-medium text-[#b5cdc2]">
              Personnel, 201 Files, Leave, Travel &amp; DTR
            </p>
          )}
          {(settings.regionDivision || settings.stationCode) && (
            <p className="mt-0.5 text-[11px] text-[var(--app-sidebar-muted)]">
              {[
                settings.regionDivision,
                settings.stationCode ? `Station ${settings.stationCode}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </div>

        {/* Role Switcher (Employees, HR Administrator / AO, and School Head) */}
        {(onEmployeeAuthenticated || onSchoolHeadAuthenticated) && (
          <div className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 px-4 py-2.5 sm:px-6">
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--app-canvas)] p-1">
              <button
                type="button"
                onClick={() => {
                  setPortalRole('employee');
                  setEmpError(null);
                }}
                className={`rounded-md px-2 py-1.5 text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                  portalRole === 'employee'
                    ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                    : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
                }`}
              >
                Employee
              </button>
              <button
                type="button"
                onClick={() => {
                  setPortalRole('admin');
                  setErrorMsg(null);
                }}
                className={`rounded-md px-2 py-1.5 text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                  portalRole === 'admin'
                    ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                    : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
                }`}
              >
                Admin Officer
              </button>
              <button
                type="button"
                onClick={() => {
                  setPortalRole('school_head');
                  setShError(null);
                }}
                className={`rounded-md px-2 py-1.5 text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                  portalRole === 'school_head'
                    ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                    : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
                }`}
              >
                School Head
              </button>
            </div>
          </div>
        )}

        {/* Employee Self-Service Sign-In */}
        {portalRole === 'employee' && onEmployeeAuthenticated ? (
          <div className="space-y-4 px-6 py-6 sm:px-7">
            <div className="flex items-start gap-2.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2.5">
              <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
              <div className="text-xs leading-relaxed text-[var(--app-ink-secondary)]">
                <div className="font-semibold text-[var(--app-ink)]">Employee Sign In</div>
                Upload your 201 files, file CSC leave applications, and request authority to travel straight to HR.
              </div>
            </div>

            {empError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-[#311c20] dark:text-[#f0b4ba]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{empError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleEmployeeGoogleSignIn()}
              disabled={empBusy || empGoogleBusy}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-2.5 text-xs font-semibold text-[var(--app-ink)] transition-colors hover:border-teal-600/60 disabled:opacity-60"
            >
              {empGoogleBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                  />
                </svg>
              )}
              Continue with Google
            </button>

            <div className="relative flex items-center py-0.5">
              <div className="flex-1 border-t border-[var(--app-border)]" />
              <span className="px-3 text-[10.5px] font-medium text-[var(--app-ink-muted)]">
                or use HR-issued account
              </span>
              <div className="flex-1 border-t border-[var(--app-border)]" />
            </div>

            <form onSubmit={handleEmployeePasswordSubmit} className="space-y-3.5">
              <div>
                <label
                  htmlFor="emp-username"
                  className="block text-xs font-semibold text-[var(--app-ink-secondary)]"
                >
                  Username or Employee Number
                </label>
                <input
                  id="emp-username"
                  type="text"
                  autoComplete="username"
                  value={empUsername}
                  onChange={(e) => setEmpUsername(e.target.value)}
                  placeholder="e.g., 5015080 or juan.delacruz"
                  disabled={empBusy || empGoogleBusy}
                  className="mt-1.5 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2.5 text-sm text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none disabled:opacity-60"
                />
              </div>
              <div>
                <label
                  htmlFor="emp-password"
                  className="block text-xs font-semibold text-[var(--app-ink-secondary)]"
                >
                  Password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="emp-password"
                    type={showEmpPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={empPassword}
                    onChange={(e) => setEmpPassword(e.target.value)}
                    placeholder="Enter your password"
                    disabled={empBusy || empGoogleBusy}
                    className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] py-2.5 pr-10 pl-3.5 text-sm text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEmpPassword((v) => !v)}
                    aria-label={showEmpPassword ? 'Hide password' : 'Show password'}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]"
                  >
                    {showEmpPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={empBusy || empGoogleBusy}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-[#f3faf7] transition-colors hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                {empBusy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  'Sign In to Employee Portal'
                )}
              </button>
            </form>

            <p className="text-center text-[11px] leading-relaxed text-[var(--app-ink-muted)]">
              Need access? Ask your school HR office to link your Google email or issue a password.
            </p>
          </div>
        ) : portalRole === 'school_head' && onSchoolHeadAuthenticated ? (
          shStatusLoading && !shStatus ? (
            <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-10 text-xs text-[var(--app-ink-muted)]">
              <Loader2 className="h-5 w-5 animate-spin text-teal-700 dark:text-[#7fd4b8]" />
              <span>Checking School Head portal configuration...</span>
            </div>
          ) : shMode === 'forgot' && !shStatus?.needsSetup ? (
            <div className="space-y-4 px-6 py-6 sm:px-7">
              <div className="flex items-start gap-2.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2.5">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
                <div className="text-xs leading-relaxed text-[var(--app-ink-secondary)]">
                  <div className="font-semibold text-[var(--app-ink)]">
                    Reset School Head Password
                  </div>
                  {shForgotStep === 'username'
                    ? 'Enter your School Head username to answer your security questions.'
                    : 'Verify your security questions below and set a new password.'}
                </div>
              </div>

              {shError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-[#311c20] dark:text-[#f0b4ba]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{shError}</span>
                </div>
              )}

              {shForgotStep === 'username' ? (
                <form onSubmit={handleSchoolHeadLookupQuestions} className="space-y-4">
                  <div>
                    <label
                      htmlFor="sh-forgot-username"
                      className="block text-xs font-semibold text-[var(--app-ink-secondary)]"
                    >
                      School Head Username
                    </label>
                    <input
                      id="sh-forgot-username"
                      type="text"
                      value={shForgotUsername}
                      onChange={(e) => setShForgotUsername(e.target.value)}
                      placeholder="e.g., principal"
                      disabled={shBusy}
                      className="mt-1.5 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2.5 text-sm text-[var(--app-ink)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShError(null);
                        setShMode('auth');
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-2.5 text-xs font-semibold text-[var(--app-ink-secondary)]"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={shBusy}
                      className="flex-1 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
                    >
                      {shBusy ? 'Checking...' : 'Continue to Security Questions'}
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleSchoolHeadResetPassword} className="space-y-3.5">
                  {shLoadedQuestions.map((qText, idx) => (
                    <div key={idx}>
                      <label className="block text-xs font-semibold text-[var(--app-ink)]">
                        Question {idx + 1}: {qText}
                      </label>
                      <input
                        type="text"
                        value={shForgotAnswers[idx] || ''}
                        onChange={(e) => {
                          const next: [string, string] = [...shForgotAnswers] as [string, string];
                          next[idx] = e.target.value;
                          setShForgotAnswers(next);
                        }}
                        placeholder="Your answer"
                        disabled={shBusy}
                        className="mt-1 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2 text-sm text-[var(--app-ink)] focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  ))}
                  <div>
                    <label className="block text-xs font-semibold text-[var(--app-ink-secondary)]">
                      New Password
                    </label>
                    <input
                      type="password"
                      value={shResetNewPassword}
                      onChange={(e) => setShResetNewPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      disabled={shBusy}
                      className="mt-1 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2 text-sm text-[var(--app-ink)] focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--app-ink-secondary)]">
                      Confirm New Password
                    </label>
                    <input
                      type="password"
                      value={shResetConfirmPassword}
                      onChange={(e) => setShResetConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      disabled={shBusy}
                      className="mt-1 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2 text-sm text-[var(--app-ink)] focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setShError(null);
                        setShMode('auth');
                        setShForgotStep('username');
                      }}
                      className="rounded-lg border border-[var(--app-border)] px-4 py-2 text-xs font-semibold text-[var(--app-ink-secondary)]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={shBusy}
                      className="flex-1 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
                    >
                      {shBusy ? 'Resetting...' : 'Reset & Sign In'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            <form onSubmit={handleSchoolHeadAuthSubmit} className="space-y-4 px-6 py-6 sm:px-7">
              <div className="flex items-start gap-2.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
                <div className="text-xs leading-relaxed text-[var(--app-ink-secondary)]">
                  <div className="font-semibold text-[var(--app-ink)]">
                    {shStatus?.needsSetup
                      ? 'First-Use School Head Account Setup'
                      : 'School Head Portal Sign In'}
                  </div>
                  {shStatus?.needsSetup
                    ? 'Create the School Head approving account to receive instant filing pop-ups and approve or disapprove Leaves, Travels, and Locator Slips.'
                    : 'Sign in as School Head to receive real-time approval notifications and issue official Leave, Travel, and Locator tracking numbers.'}
                </div>
              </div>

              {shStatus?.needsSetup &&
                typeof window !== 'undefined' &&
                !['localhost', '127.0.0.1', '::1', '[::1]'].includes(
                  window.location.hostname.toLowerCase()
                ) && (
                  <div className="rounded-lg border border-amber-200/90 bg-amber-50/80 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">
                    <strong>Hosted Web Note:</strong> On free Render hosting, temporary server files
                    reset after a restart or sleep cycle. Add{' '}
                    <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[10px] dark:bg-amber-900/60">
                      SCHOOL_HEAD_USERNAME
                    </code>
                    ,{' '}
                    <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[10px] dark:bg-amber-900/60">
                      SCHOOL_HEAD_PASSWORD
                    </code>
                    ,{' '}
                    <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[10px] dark:bg-amber-900/60">
                      SCHOOL_HEAD_NAME
                    </code>
                    , and{' '}
                    <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[10px] dark:bg-amber-900/60">
                      SCHOOL_HEAD_TITLE
                    </code>{' '}
                    inside <strong>Render → Environment</strong> so you never need to set up School
                    Head access again.
                  </div>
                )}

              {shError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-[#311c20] dark:text-[#f0b4ba]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{shError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="sh-username"
                  className="block text-xs font-semibold text-[var(--app-ink-secondary)]"
                >
                  Username
                </label>
                <input
                  id="sh-username"
                  type="text"
                  autoComplete="username"
                  value={shUsername}
                  onChange={(e) => setShUsername(e.target.value)}
                  placeholder="e.g., principal"
                  disabled={shBusy}
                  className="mt-1.5 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2.5 text-sm text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none disabled:opacity-60"
                />
              </div>

              {shStatus?.needsSetup && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="sh-display-name"
                      className="block text-xs font-semibold text-[var(--app-ink-secondary)]"
                    >
                      Approving Official Name
                    </label>
                    <input
                      id="sh-display-name"
                      type="text"
                      value={shDisplayName}
                      onChange={(e) => setShDisplayName(e.target.value)}
                      placeholder="e.g., NERWIN R. IBARRIENTOS, PhD"
                      disabled={shBusy}
                      className="mt-1.5 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3 py-2 text-xs text-[var(--app-ink)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="sh-title"
                      className="block text-xs font-semibold text-[var(--app-ink-secondary)]"
                    >
                      Designation / Title
                    </label>
                    <input
                      id="sh-title"
                      type="text"
                      value={shTitle}
                      onChange={(e) => setShTitle(e.target.value)}
                      placeholder="Secondary School Principal II"
                      disabled={shBusy}
                      className="mt-1.5 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3 py-2 text-xs text-[var(--app-ink)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="sh-password"
                    className="block text-xs font-semibold text-[var(--app-ink-secondary)]"
                  >
                    {shStatus?.needsSetup ? 'Create Password' : 'Password'}
                  </label>
                  {!shStatus?.needsSetup && shStatus?.hasSecurityQuestions && (
                    <button
                      type="button"
                      onClick={() => {
                        setShError(null);
                        setShForgotUsername(shUsername.trim());
                        setShForgotStep('username');
                        setShMode('forgot');
                      }}
                      className="text-[11px] font-semibold text-teal-700 hover:underline dark:text-[#7fd4b8]"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative mt-1.5">
                  <input
                    id="sh-password"
                    type={showShPassword ? 'text' : 'password'}
                    autoComplete={shStatus?.needsSetup ? 'new-password' : 'current-password'}
                    value={shPassword}
                    onChange={(e) => setShPassword(e.target.value)}
                    placeholder={shStatus?.needsSetup ? 'At least 8 characters' : 'Enter password'}
                    disabled={shBusy}
                    className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] py-2.5 pr-10 pl-3.5 text-sm text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowShPassword((v) => !v)}
                    aria-label={showShPassword ? 'Hide password' : 'Show password'}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]"
                  >
                    {showShPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {shStatus?.needsSetup && (
                <>
                  <div>
                    <label
                      htmlFor="sh-password-confirm"
                      className="block text-xs font-semibold text-[var(--app-ink-secondary)]"
                    >
                      Confirm Password
                    </label>
                    <input
                      id="sh-password-confirm"
                      type={showShPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={shConfirmPassword}
                      onChange={(e) => setShConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      disabled={shBusy}
                      className="mt-1.5 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2.5 text-sm text-[var(--app-ink)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none"
                    />
                  </div>
                  <div className="space-y-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 p-3.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--app-ink)]">
                      <HelpCircle className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                      Security Questions (for Password Recovery)
                    </div>
                    <div className="space-y-1.5">
                      <select
                        value={shQ1Choice}
                        onChange={(e) => setShQ1Choice(e.target.value)}
                        disabled={shBusy}
                        className="w-full rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs text-[var(--app-ink)]"
                      >
                        {SECURITY_QUESTION_PRESETS.map((q) => (
                          <option key={q} value={q}>{q}</option>
                        ))}
                        <option value={CUSTOM_QUESTION_VALUE}>Write my own question...</option>
                      </select>
                      {shQ1Choice === CUSTOM_QUESTION_VALUE && (
                        <input
                          type="text"
                          value={shQ1Custom}
                          onChange={(e) => setShQ1Custom(e.target.value)}
                          placeholder="Type security question 1"
                          className="w-full rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs"
                        />
                      )}
                      <input
                        type="text"
                        value={shA1}
                        onChange={(e) => setShA1(e.target.value)}
                        placeholder="Answer 1"
                        className="w-full rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div className="space-y-1.5 border-t border-[var(--app-border)]/70 pt-2">
                      <select
                        value={shQ2Choice}
                        onChange={(e) => setShQ2Choice(e.target.value)}
                        disabled={shBusy}
                        className="w-full rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs text-[var(--app-ink)]"
                      >
                        {SECURITY_QUESTION_PRESETS.map((q) => (
                          <option key={q} value={q}>{q}</option>
                        ))}
                        <option value={CUSTOM_QUESTION_VALUE}>Write my own question...</option>
                      </select>
                      {shQ2Choice === CUSTOM_QUESTION_VALUE && (
                        <input
                          type="text"
                          value={shQ2Custom}
                          onChange={(e) => setShQ2Custom(e.target.value)}
                          placeholder="Type security question 2"
                          className="w-full rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs"
                        />
                      )}
                      <input
                        type="text"
                        value={shA2}
                        onChange={(e) => setShA2(e.target.value)}
                        placeholder="Answer 2"
                        className="w-full rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={shBusy}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-[#f3faf7] transition-colors hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                {shBusy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {shStatus?.needsSetup ? 'Creating Account...' : 'Signing In...'}
                  </>
                ) : shStatus?.needsSetup ? (
                  'Create School Head Account'
                ) : (
                  'Sign In as School Head'
                )}
              </button>
            </form>
          )
        ) : mode === 'forgot' && !needsSetup ? (
          <div className="space-y-4 px-6 py-6 sm:px-7">
            <div className="flex items-start gap-2.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2.5">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
              <div className="text-xs leading-relaxed text-[var(--app-ink-secondary)]">
                <div className="font-semibold text-[var(--app-ink)]">
                  Reset Administrator Password
                </div>
                {configuredViaEnv
                  ? 'Your administrator credentials are currently managed via server secrets.'
                  : forgotStep === 'username'
                  ? 'Enter your username to verify your security questions.'
                  : 'Answer both security questions below and choose a new password.'}
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-[#311c20] dark:text-[#f0b4ba]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {configuredViaEnv ? (
              <div className="space-y-4">
                <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs leading-relaxed text-amber-900 dark:border-amber-800 dark:bg-[#2c2516] dark:text-[#ebd090]">
                  The <strong>ADMIN_PASSWORD</strong> secret is active in your app&apos;s{' '}
                  <strong>Settings → Secrets</strong> panel. Update <strong>ADMIN_PASSWORD</strong> there to reset your password, or remove it if you want to manage login and security-question recovery directly inside this screen.
                </div>
                <button
                  type="button"
                  onClick={backToSignIn}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-2.5 text-xs font-semibold text-[var(--app-ink-secondary)] hover:bg-[var(--app-surface-muted)]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Sign In
                </button>
              </div>
            ) : forgotStep === 'username' ? (
              <form onSubmit={handleLookupQuestions} className="space-y-4">
                <div>
                  <label
                    htmlFor="forgot-username"
                    className="block text-xs font-semibold text-[var(--app-ink-secondary)]"
                  >
                    Administrator Username
                  </label>
                  <input
                    id="forgot-username"
                    type="text"
                    autoComplete="username"
                    autoFocus
                    value={forgotUsername}
                    onChange={(e) => setForgotUsername(e.target.value)}
                    placeholder="Enter your username"
                    disabled={isSubmitting}
                    className="mt-1.5 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2.5 text-sm text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={backToSignIn}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-2.5 text-xs font-semibold text-[var(--app-ink-secondary)] hover:bg-[var(--app-surface-muted)] disabled:opacity-60"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-[#f3faf7] hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Checking...
                      </>
                    ) : (
                      'Continue to Security Questions'
                    )}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleResetPassword} className="space-y-4">
                {loadedQuestions.map((questionText, idx) => (
                  <div key={idx}>
                    <label
                      htmlFor={`forgot-ans-${idx}`}
                      className="block text-xs font-semibold text-[var(--app-ink)]"
                    >
                      Question {idx + 1}: {questionText}
                    </label>
                    <input
                      id={`forgot-ans-${idx}`}
                      type="text"
                      autoFocus={idx === 0}
                      value={forgotAnswers[idx] || ''}
                      onChange={(e) => {
                        const next: [string, string] = [...forgotAnswers] as [string, string];
                        next[idx] = e.target.value;
                        setForgotAnswers(next);
                      }}
                      placeholder="Your answer (not case-sensitive)"
                      disabled={isSubmitting}
                      className="mt-1.5 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2 text-sm text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none disabled:opacity-60"
                    />
                  </div>
                ))}

                <div>
                  <label
                    htmlFor="reset-new-password"
                    className="block text-xs font-semibold text-[var(--app-ink-secondary)]"
                  >
                    New Password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="reset-new-password"
                      type={showResetPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      disabled={isSubmitting}
                      className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] py-2 pr-10 pl-3.5 text-sm text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPassword((v) => !v)}
                      aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]"
                    >
                      {showResetPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reset-confirm-password"
                    className="block text-xs font-semibold text-[var(--app-ink-secondary)]"
                  >
                    Confirm New Password
                  </label>
                  <input
                    id="reset-confirm-password"
                    type={showResetPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={resetConfirmPassword}
                    onChange={(e) => setResetConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    disabled={isSubmitting}
                    className="mt-1.5 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2 text-sm text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={backToSignIn}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-2.5 text-xs font-semibold text-[var(--app-ink-secondary)] hover:bg-[var(--app-surface-muted)] disabled:opacity-60"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-[#f3faf7] hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Resetting Password...
                      </>
                    ) : (
                      'Reset Password & Sign In'
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          /* Sign In or First-Use Sign Up Form */
          <form onSubmit={handleAuthSubmit} className="space-y-4 px-6 py-6 sm:px-7">
            <div className="flex items-start gap-2.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2.5">
              {needsSetup ? (
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
              ) : (
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
              )}
              <div className="text-xs leading-relaxed text-[var(--app-ink-secondary)]">
                <div className="font-semibold text-[var(--app-ink)]">
                  {needsSetup ? 'First-Use Administrator Sign Up' : 'Administrator Sign In'}
                </div>
                {needsSetup
                  ? 'Create your administrator account and set two security questions so you can recover your password if you ever forget it.'
                  : 'Enter your administrator credentials to access personnel records, 201 files, leave & travel requests, and DTR reports.'}
              </div>
            </div>

            {needsSetup &&
              typeof window !== 'undefined' &&
              !['localhost', '127.0.0.1', '::1', '[::1]'].includes(
                window.location.hostname.toLowerCase()
              ) && (
                <div className="rounded-lg border border-amber-200/90 bg-amber-50/80 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">
                  <strong>Hosted Web Note:</strong> On free Render hosting, temporary server files
                  reset after a restart or sleep cycle. Add{' '}
                  <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[10px] dark:bg-amber-900/60">
                    ADMIN_USERNAME
                  </code>{' '}
                  and{' '}
                  <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[10px] dark:bg-amber-900/60">
                    ADMIN_PASSWORD
                  </code>{' '}
                  inside <strong>Render → Environment</strong> so you never need to sign up again.
                </div>
              )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-[#311c20] dark:text-[#f0b4ba]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="admin-username"
                className="block text-xs font-semibold text-[var(--app-ink-secondary)]"
              >
                Username
              </label>
              <input
                id="admin-username"
                type="text"
                autoComplete="username"
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g., admin"
                disabled={isSubmitting}
                className="mt-1.5 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2.5 text-sm text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none disabled:opacity-60"
              />
            </div>

            {needsSetup && (
              <div>
                <label
                  htmlFor="admin-email"
                  className="block text-xs font-semibold text-[var(--app-ink-secondary)]"
                >
                  Email Address <span className="font-normal text-[var(--app-ink-muted)]">(DepEd or school email)</span>
                </label>
                <input
                  id="admin-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@deped.gov.ph or school@gmail.com"
                  disabled={isSubmitting}
                  className="mt-1.5 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2.5 text-sm text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none disabled:opacity-60"
                />
                <p className="mt-1 text-[11px] leading-snug text-[var(--app-ink-muted)]">
                  Any valid email works (individual DepEd, school email, or Gmail). Pre-filled when sending employee DTR emails.
                </p>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="admin-password"
                  className="block text-xs font-semibold text-[var(--app-ink-secondary)]"
                >
                  {needsSetup ? 'Create Password' : 'Password'}
                </label>
                {!needsSetup && (
                  <button
                    type="button"
                    onClick={openForgotMode}
                    className="text-[11px] font-semibold text-teal-700 hover:underline dark:text-[#7fd4b8]"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative mt-1.5">
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={needsSetup ? 'At least 8 characters' : 'Enter password'}
                  disabled={isSubmitting}
                  className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] py-2.5 pr-10 pl-3.5 text-sm text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {needsSetup && (
              <>
                <div>
                  <label
                    htmlFor="admin-password-confirm"
                    className="block text-xs font-semibold text-[var(--app-ink-secondary)]"
                  >
                    Confirm Password
                  </label>
                  <input
                    id="admin-password-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    disabled={isSubmitting}
                    className="mt-1.5 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3.5 py-2.5 text-sm text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:bg-[var(--app-surface)] focus:outline-none disabled:opacity-60"
                  />
                </div>

                {/* Security Questions for Forgot Password Recovery */}
                <div className="space-y-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--app-ink)]">
                    <HelpCircle className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                    Security Questions (for Password Recovery)
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[var(--app-ink-secondary)]">
                      Security Question 1
                    </label>
                    <select
                      value={q1Choice}
                      onChange={(e) => setQ1Choice(e.target.value)}
                      disabled={isSubmitting}
                      className="w-full rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs text-[var(--app-ink)] focus:border-teal-600 focus:outline-none"
                    >
                      {SECURITY_QUESTION_PRESETS.map((q) => (
                        <option key={q} value={q}>
                          {q}
                        </option>
                      ))}
                      <option value={CUSTOM_QUESTION_VALUE}>Write my own question...</option>
                    </select>
                    {q1Choice === CUSTOM_QUESTION_VALUE && (
                      <input
                        type="text"
                        value={q1Custom}
                        onChange={(e) => setQ1Custom(e.target.value)}
                        placeholder="Type security question 1"
                        disabled={isSubmitting}
                        className="w-full rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none"
                      />
                    )}
                    <input
                      type="text"
                      value={a1}
                      onChange={(e) => setA1(e.target.value)}
                      placeholder="Answer 1 (not case-sensitive)"
                      disabled={isSubmitting}
                      className="w-full rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5 border-t border-[var(--app-border)]/70 pt-2.5">
                    <label className="block text-[11px] font-medium text-[var(--app-ink-secondary)]">
                      Security Question 2
                    </label>
                    <select
                      value={q2Choice}
                      onChange={(e) => setQ2Choice(e.target.value)}
                      disabled={isSubmitting}
                      className="w-full rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs text-[var(--app-ink)] focus:border-teal-600 focus:outline-none"
                    >
                      {SECURITY_QUESTION_PRESETS.map((q) => (
                        <option key={q} value={q}>
                          {q}
                        </option>
                      ))}
                      <option value={CUSTOM_QUESTION_VALUE}>Write my own question...</option>
                    </select>
                    {q2Choice === CUSTOM_QUESTION_VALUE && (
                      <input
                        type="text"
                        value={q2Custom}
                        onChange={(e) => setQ2Custom(e.target.value)}
                        placeholder="Type security question 2"
                        disabled={isSubmitting}
                        className="w-full rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none"
                      />
                    )}
                    <input
                      type="text"
                      value={a2}
                      onChange={(e) => setA2(e.target.value)}
                      placeholder="Answer 2 (not case-sensitive)"
                      disabled={isSubmitting}
                      className="w-full rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-[#f3faf7] transition-colors hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {needsSetup ? 'Creating Account...' : 'Signing In...'}
                </>
              ) : needsSetup ? (
                'Sign Up & Continue'
              ) : (
                'Sign In as Administrator'
              )}
            </button>

            <p className="pt-1 text-center text-[11px] leading-relaxed text-[var(--app-ink-muted)]">
              {needsSetup
                ? 'You can update your password and security questions anytime inside School Settings.'
                : 'Your password is stored encrypted on the server and sessions clear automatically when you close this tab.'}
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
