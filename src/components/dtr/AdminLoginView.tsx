import { useState } from 'react';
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
import type { EmployeeSessionInfo } from '../../types/hr';
import { isSafeRasterLogoDataUrl } from '../../utils/logoImage';
import {
  fetchForgotPasswordQuestions,
  loginAdmin,
  resetPasswordWithSecurityQuestions,
  SECURITY_QUESTION_PRESETS,
  setupAdminAccount,
} from '../../utils/adminAuth';
import { loginEmployeeGoogle, loginEmployeePassword } from '../../utils/employeeClient';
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
}: AdminLoginViewProps) {
  const initialPortal: 'employee' | 'admin' =
    typeof window !== 'undefined' &&
    (new URLSearchParams(window.location.search).get('portal') === 'employee' ||
      window.location.hash.toLowerCase().includes('employee'))
      ? 'employee'
      : 'admin';
  const [portalRole, setPortalRole] = useState<'employee' | 'admin'>(initialPortal);
  const [empUsername, setEmpUsername] = useState('');
  const [empPassword, setEmpPassword] = useState('');
  const [showEmpPassword, setShowEmpPassword] = useState(false);
  const [empBusy, setEmpBusy] = useState(false);
  const [empGoogleBusy, setEmpGoogleBusy] = useState(false);
  const [empError, setEmpError] = useState<string | null>(null);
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
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to sign in. Please try again.'
      );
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
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not look up security questions for that username.'
      );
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

      <div className={`w-full overflow-hidden rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl ${needsSetup ? 'max-w-lg' : 'max-w-md'}`}>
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

        {/* Role Switcher (single web app for both Employees and HR Admin) */}
        {onEmployeeAuthenticated && (
          <div className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 px-6 py-2.5 sm:px-7">
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--app-canvas)] p-1">
              <button
                type="button"
                onClick={() => {
                  setPortalRole('employee');
                  setEmpError(null);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  portalRole === 'employee'
                    ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                    : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
                }`}
              >
                Employee Portal
              </button>
              <button
                type="button"
                onClick={() => {
                  setPortalRole('admin');
                  setErrorMsg(null);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  portalRole === 'admin'
                    ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                    : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
                }`}
              >
                HR Administrator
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
