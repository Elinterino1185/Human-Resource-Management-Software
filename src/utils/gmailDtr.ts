import { jsPDF } from 'jspdf';
import { loadDepEdSealDataUrl } from './depedSeal';
import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type Auth,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { ComputedEmployeeSummary, SchoolSettings } from '../types/dtr';
import { buildCsForm48PdfDoc } from './csForm48Pdf';
import {
  formatCreditValue,
  formatHM,
  formatPHP,
  formatTime12h,
  getDedBreakdown,
  MONTH_NAMES,
} from './dtrEngine';

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

// Strictly in-memory OAuth access token and connected Google email (never localStorage/sessionStorage).
let cachedAccessToken: string | null = null;
let cachedGoogleEmail: string | null = null;
let authInstance: Auth | null = null;

function getFirebaseAuthInstance(): Auth {
  if (authInstance) return authInstance;
  const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  authInstance = getAuth(app);
  return authInstance;
}

export function getGmailConnection(): { connected: boolean; email: string | null } {
  return {
    connected: Boolean(cachedAccessToken),
    email: cachedGoogleEmail,
  };
}

const STORAGE_PREFERRED_SENDER_EMAIL = 'payroll_reports_preferred_sender_email_v1';

export function loadPreferredSenderEmail(): string {
  try {
    return (localStorage.getItem(STORAGE_PREFERRED_SENDER_EMAIL) || '').trim();
  } catch {
    return '';
  }
}

export function savePreferredSenderEmail(email: string): void {
  try {
    const clean = email.trim();
    if (clean) localStorage.setItem(STORAGE_PREFERRED_SENDER_EMAIL, clean);
    else localStorage.removeItem(STORAGE_PREFERRED_SENDER_EMAIL);
  } catch {
    // Ignore storage errors
  }
}

export async function connectGmailForSending(loginHint?: string): Promise<{ email: string }> {
  const auth = getFirebaseAuthInstance();
  const provider = new GoogleAuthProvider();
  provider.addScope(GMAIL_SEND_SCOPE);
  const cleanHint = (loginHint || '').trim();
  const params: Record<string, string> = { prompt: 'select_account' };
  if (cleanHint && isValidEmailAddress(cleanHint)) {
    params.login_hint = cleanHint;
  }
  provider.setCustomParameters(params);

  if (typeof window !== 'undefined' && window.desktopApp?.signInWithGoogleDesktop) {
    const res = await window.desktopApp.signInWithGoogleDesktop({
      scopes: [GMAIL_SEND_SCOPE],
      loginHint: cleanHint && isValidEmailAddress(cleanHint) ? cleanHint : undefined,
    });
    if (!res?.ok) {
      throw new Error(
        res?.cancelled
          ? 'Google sign-in was cancelled before finishing. Click Sign in with Google to try again.'
          : res?.error || 'Google sign-in failed. Please try again.'
      );
    }
    let emailFromAuth = res.email || '';
    if (res.idToken || res.accessToken) {
      const credential = GoogleAuthProvider.credential(
        res.idToken || undefined,
        res.accessToken || undefined
      );
      const result = await signInWithCredential(auth, credential);
      emailFromAuth = result.user.email || emailFromAuth;
    }
    const desktopAccessToken = res.accessToken || null;
    if (!desktopAccessToken) {
      throw new Error(
        'Google did not return a Gmail sending token. Please try signing in again and approve the Gmail send permission.'
      );
    }
    cachedAccessToken = desktopAccessToken;
    cachedGoogleEmail = emailFromAuth || cleanHint || 'Connected Google Account';
    return { email: cachedGoogleEmail };
  }

  let result;
  try {
    result = await signInWithPopup(auth, provider);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-blocked') {
      throw new Error('The Google sign-in window was blocked. Please allow pop-ups and try again.');
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google sign-in was cancelled before finishing. Click Sign in with Google to try again.');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        `This app address (${window.location.hostname}) is not authorized yet for Google Sign-In. Please open the web app URL or add this host to your authorized domains.`
      );
    }
    throw err;
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken || null;

  if (!accessToken) {
    throw new Error(
      'Google did not return a Gmail sending token. Please try signing in again and approve the Gmail send permission.'
    );
  }

  cachedAccessToken = accessToken;
  cachedGoogleEmail = result.user.email || cleanHint || 'Connected Google Account';
  return { email: cachedGoogleEmail };
}

export async function disconnectGmail(): Promise<void> {
  cachedAccessToken = null;
  cachedGoogleEmail = null;
  try {
    const auth = getFirebaseAuthInstance();
    await signOut(auth);
  } catch {
    // Ignore sign-out errors
  }
}

export function clearGmailAccessToken(): void {
  cachedAccessToken = null;
  cachedGoogleEmail = null;
}

const EMAIL_RE = /^[^\s@<>(),;:"']+@[^\s@<>(),;:"']+\.[^\s@<>(),;:"']+$/;

export function isValidEmailAddress(email: string | undefined | null): boolean {
  if (!email) return false;
  return EMAIL_RE.test(email.trim());
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function encodeMimeHeaderUtf8(text: string): string {
  const clean = sanitizeHeaderValue(text);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  const bytes = new TextEncoder().encode(clean);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

function toBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface DtrEmailTemplate {
  subjectTemplate: string;
  openingNote: string;
  correctionNote: string;
  includeCredits?: boolean;
}

export const DEFAULT_DTR_EMAIL_TEMPLATE: DtrEmailTemplate = {
  subjectTemplate: 'Individual DTR Summary — {month} | {employee}',
  openingNote:
    'Please review your recorded daily AM/PM timestamps, absences, and deductions carefully.',
  correctionNote:
    'If you notice any missing punch, discrepancy, or error requiring correction, please reply directly within three (3) business days from receipt of this email with your written justification and supporting documents. Attach the accomplished Manual DTR form for verification and adjustment. Otherwise, it will be deemed final and reported accordingly to the payroll report for the period covered. No further disputes shall be entertained once submitted to the higher office.',
  includeCredits: true,
};

const STORAGE_DTR_EMAIL_TEMPLATE = 'payroll_reports_dtr_email_template_v1';

export function loadSavedEmailTemplate(): DtrEmailTemplate {
  try {
    const raw = localStorage.getItem(STORAGE_DTR_EMAIL_TEMPLATE);
    if (!raw) return DEFAULT_DTR_EMAIL_TEMPLATE;
    const parsed = JSON.parse(raw) as Partial<DtrEmailTemplate>;
    const savedCorrection =
      typeof parsed.correctionNote === 'string' ? parsed.correctionNote.trim() : '';

    // If stored template uses the previous shorter default, automatically upgrade to the new official policy
    const isOldDefault =
      !savedCorrection ||
      savedCorrection ===
        'If you notice any missing punch, discrepancy, or error requiring correction, please reply directly to this email with your written justification and attach/accomplish the Manual DTR form for verification and adjustment.';

    return {
      subjectTemplate:
        typeof parsed.subjectTemplate === 'string' && parsed.subjectTemplate.trim()
          ? parsed.subjectTemplate
          : DEFAULT_DTR_EMAIL_TEMPLATE.subjectTemplate,
      openingNote:
        typeof parsed.openingNote === 'string' && parsed.openingNote.trim()
          ? parsed.openingNote
          : DEFAULT_DTR_EMAIL_TEMPLATE.openingNote,
      correctionNote: isOldDefault
        ? DEFAULT_DTR_EMAIL_TEMPLATE.correctionNote
        : savedCorrection,
      includeCredits:
        typeof parsed.includeCredits === 'boolean' ? parsed.includeCredits : true,
    };
  } catch {
    return DEFAULT_DTR_EMAIL_TEMPLATE;
  }
}

export function saveEmailTemplate(template: DtrEmailTemplate): void {
  try {
    localStorage.setItem(STORAGE_DTR_EMAIL_TEMPLATE, JSON.stringify(template));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatEmailSubjectPreview(
  subjectTemplate: string,
  monthLabel: string,
  employeeName: string,
  schoolName: string
): string {
  const base = (subjectTemplate || '').trim() || DEFAULT_DTR_EMAIL_TEMPLATE.subjectTemplate;
  return base
    .replace(/\{month\}/gi, monthLabel)
    .replace(/\{employee\}/gi, employeeName)
    .replace(/\{school\}/gi, schoolName);
}

export type DtrEmailMode = 'full' | 'worksheet_only';

export interface DtrEmailContent {
  subject: string;
  plainText: string;
  htmlBody: string;
}

export function buildEmployeeWorksheetOnlyEmail(
  summary: ComputedEmployeeSummary,
  settings: SchoolSettings,
  month: number,
  year: number
): DtrEmailContent {
  const monthLabel = `${MONTH_NAMES[month - 1]} ${year}`;
  const schoolName = (settings.schoolName || '').trim();
  const emp = summary.employee;
  const subject = `Actual DTR Worksheet — ${emp.name} | ${monthLabel}`;

  const breakdownParts: string[] = [];
  if (summary.totalLateMins > 0) breakdownParts.push(`L:${formatHM(summary.totalLateMins)}`);
  if (summary.totalUtMins > 0) breakdownParts.push(`UT:${formatHM(summary.totalUtMins)}`);
  if (summary.totalAbsentDaysCount > 0) breakdownParts.push(`A:${summary.totalAbsentDaysCount}d`);
  const breakdownLabel = breakdownParts.join(' · ');

  const textLines: string[] = [
    `Employee: ${emp.name}`,
    `Period Covered: ${monthLabel}`,
    ...(schoolName ? [`School: ${schoolName}`] : []),
    '',
    'Date | AM IN | AM OUT | PM IN | PM OUT | DED',
    '----------------------------------------------------------------',
  ];

  const rowsHtml = summary.days
    .map((d) => {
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
        summary.hasAnyDtrLog &&
        (d.status !== 'blank_unimported' || dayHasAnyEntry);

      const dateStr = String(d.day).padStart(2, ' ');
      if (isRest) {
        textLines.push(`${dateStr} | ${d.weekdayLabel.toUpperCase()} |`);
      } else if (hasFullDayRemark) {
        const remarkUpper = d.entry.rawRemark.trim().toUpperCase();
        textLines.push(
          `${dateStr} | ${remarkUpper} | ${ded.main}${ded.detail ? ` (${ded.detail})` : ''}`
        );
      } else {
        const amInTxt = formatTime12h(d.entry.amIn) || '—';
        const amOutTxt = formatTime12h(d.entry.amOut) || '—';
        const pmInTxt = formatTime12h(d.entry.pmIn) || '—';
        const pmOutTxt = formatTime12h(d.entry.pmOut) || '—';
        const dedTxt = ded.main
          ? `${ded.main}${ded.detail ? ` (${ded.detail})` : ''}`
          : '';
        textLines.push(
          `${dateStr} | ${amInTxt} | ${amOutTxt} | ${pmInTxt} | ${pmOutTxt} | ${dedTxt}`
        );
      }

      const dedBg = isRest
        ? '#edf3f7'
        : dedIsTime
        ? '#fce7e9'
        : d.status === 'absent'
        ? '#cfe7f5'
        : d.status === 'incomplete'
        ? '#fdf0cc'
        : ded.main
        ? '#cdeaf7'
        : '#f2f7fb';
      const dedColor = isRest
        ? '#8b9aa3'
        : dedIsTime || d.status === 'absent'
        ? '#a4262c'
        : d.status === 'incomplete'
        ? '#8a5300'
        : '#1a282d';

      const dedCellHtml = `<td style="border:1px solid #cbd5d1;padding:5px 8px;text-align:center;font-family:'Courier New',Courier,monospace;font-size:11px;font-weight:700;background:${dedBg};color:${dedColor};white-space:nowrap;">${escapeHtml(
        ded.main || ''
      )}${
        ded.detail
          ? `<div style="font-size:9px;font-weight:600;color:${
              dedIsTime || d.status === 'absent' ? '#b42318' : '#7a4b00'
            };line-height:1.15;margin-top:1px;">${escapeHtml(ded.detail)}</div>`
          : ''
      }</td>`;

      const rowBodyCells = isRest
        ? `<td colspan="4" style="border:1px solid #cbd5d1;padding:6px 10px;text-align:center;font-size:10px;font-weight:600;letter-spacing:0.06em;background:#ebd0d5;color:#7a4b56;">${escapeHtml(
            d.weekdayLabel.toUpperCase()
          )}</td>`
        : hasFullDayRemark
        ? `<td colspan="4" style="border:1px solid #cbd5d1;padding:6px 10px;text-align:center;font-size:11px;font-weight:700;letter-spacing:0.02em;background:#fafbfa;color:#9f2c2c;">${escapeHtml(
            d.entry.rawRemark.trim().toUpperCase()
          )}</td>`
        : (['amIn', 'amOut', 'pmIn', 'pmOut'] as const)
            .map((field) => {
              const rawVal = d.entry[field];
              const formatted = formatTime12h(rawVal);
              const isBlankWarning = highlightBlankCells && !rawVal;
              const isAlert =
                (field === 'amIn' && d.amLateMins > 0) ||
                (field === 'amOut' && d.amUtMins > 0) ||
                (field === 'pmIn' && d.pmLateMins > 0) ||
                (field === 'pmOut' && d.pmUtMins > 0);
              const cellBg = isBlankWarning
                ? '#f7e9cb'
                : isAlert
                ? '#fcebed'
                : '#fafbfa';
              const cellColor = isAlert
                ? '#a4262c'
                : formatted
                ? '#1f2933'
                : '#b58d3d';
              return `<td style="border:1px solid #cbd5d1;padding:5px 8px;text-align:center;font-family:'Courier New',Courier,monospace;font-size:11px;font-weight:${
                isAlert ? '700' : '400'
              };background:${cellBg};color:${cellColor};white-space:nowrap;">${escapeHtml(
                formatted || '—'
              )}</td>`;
            })
            .join('');

      return `<tr>
        <td style="border:1px solid #cbd5d1;padding:5px 10px;text-align:center;font-family:'Courier New',Courier,monospace;font-size:11px;font-weight:700;background:#f5ecd2;color:#1f2933;white-space:nowrap;">${d.day}</td>
        ${rowBodyCells}
        ${dedCellHtml}
      </tr>`;
    })
    .join('');

  textLines.push(
    '----------------------------------------------------------------',
    `TOTAL TARDINESS / UNDERTIME / ABSENCES (D/HH/MM): ${summary.totalDedFormatted}${
      breakdownLabel ? ` (${breakdownLabel})` : ''
    }`
  );

  const totalBg = summary.totalDedMins > 0 ? '#f8dfe2' : '#cdeaf7';
  const totalColor = summary.totalDedMins > 0 ? '#a4262c' : '#0f5c52';

  const htmlBody = `<!doctype html>
<html>
  <body style="margin:0;padding:16px;background:#f4f5f6;font-family:Arial,Helvetica,sans-serif;color:#1f2933;">
    <div style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #cbd5d1;border-radius:8px;overflow:hidden;">
      <div style="padding:14px 18px;border-bottom:1px solid #cbd5d1;background:#1a2c25;color:#f3f7f5;">
        <div style="font-size:16px;font-weight:700;letter-spacing:0.01em;">${escapeHtml(emp.name)}</div>
        <div style="margin-top:3px;font-size:12px;color:#cfe2da;">Period Covered: <strong>${escapeHtml(monthLabel)}</strong>${schoolName ? ` &nbsp;|&nbsp; ${escapeHtml(schoolName)}` : ''}</div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:11px;">
        <thead>
          <tr>
            <th rowspan="2" style="border:1px solid #cbd5d1;padding:7px 8px;background:#f5ecd2;color:#1f2933;font-weight:700;text-align:center;white-space:nowrap;width:54px;">Date</th>
            <th colspan="4" style="border:1px solid #cbd5d1;padding:6px 8px;background:#f5ecd2;color:#1f2933;font-weight:700;text-align:center;">Actual DTR</th>
            <th rowspan="2" style="border:1px solid #cbd5d1;padding:7px 8px;background:#f5ecd2;color:#1f2933;font-weight:700;text-align:center;white-space:nowrap;width:88px;">DED</th>
          </tr>
          <tr>
            <th style="border:1px solid #cbd5d1;padding:5px 8px;background:#f7f0dc;color:#334155;font-size:10px;font-weight:700;text-align:center;white-space:nowrap;">AM IN</th>
            <th style="border:1px solid #cbd5d1;padding:5px 8px;background:#f7f0dc;color:#334155;font-size:10px;font-weight:700;text-align:center;white-space:nowrap;">AM OUT</th>
            <th style="border:1px solid #cbd5d1;padding:5px 8px;background:#f7f0dc;color:#334155;font-size:10px;font-weight:700;text-align:center;white-space:nowrap;">PM IN</th>
            <th style="border:1px solid #cbd5d1;padding:5px 8px;background:#f7f0dc;color:#334155;font-size:10px;font-weight:700;text-align:center;white-space:nowrap;">PM OUT</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="5" style="border:1px solid #cbd5d1;border-top:2px solid #9fb0a9;padding:8px 12px;background:#edf2f5;color:#334155;font-size:10.5px;font-weight:700;text-align:right;letter-spacing:0.03em;text-transform:uppercase;">
              Total Tardiness / Undertime / Absences (D/HH/MM)
            </td>
            <td style="border:1px solid #cbd5d1;border-top:2px solid #9fb0a9;padding:7px 8px;background:${totalBg};color:${totalColor};text-align:center;font-family:'Courier New',Courier,monospace;font-size:11.5px;font-weight:700;white-space:nowrap;">
              <div>${escapeHtml(summary.totalDedFormatted)}</div>
              ${
                breakdownLabel
                  ? `<div style="font-size:9px;font-weight:600;margin-top:2px;">${escapeHtml(breakdownLabel)}</div>`
                  : ''
              }
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  </body>
</html>`;

  return {
    subject,
    plainText: textLines.join('\n'),
    htmlBody,
  };
}

export function buildEmployeeDtrEmail(
  summary: ComputedEmployeeSummary,
  settings: SchoolSettings,
  month: number,
  year: number,
  template?: DtrEmailTemplate
): DtrEmailContent {
  const monthLabel = `${MONTH_NAMES[month - 1]} ${year}`;
  const schoolName = settings.schoolName || 'School';
  const emp = summary.employee;
  const tpl = template || loadSavedEmailTemplate();
  const openingNote = tpl.openingNote.trim() || DEFAULT_DTR_EMAIL_TEMPLATE.openingNote;
  const correctionNote = tpl.correctionNote.trim() || DEFAULT_DTR_EMAIL_TEMPLATE.correctionNote;

  const subject = formatEmailSubjectPreview(
    tpl.subjectTemplate,
    monthLabel,
    emp.name,
    schoolName
  );

  const activeDays = summary.days.filter((d) => d.status !== 'weekend');
  const includeCredits = tpl.includeCredits !== false;
  const lc = summary.leaveCredits;
  const isNonTeaching = lc.category === 'non_teaching';

  const formatCreditTextLine = (
    label: string,
    snap: typeof lc.vsc,
    dedLabel: string
  ) => {
    const begText =
      snap.beginning !== undefined ? formatCreditValue(snap.beginning) : 'Not yet encoded';
    const priorNote =
      (snap.priorDeducted || 0) > 0
        ? ` (Start: ${snap.baseBeginning !== undefined ? formatCreditValue(snap.baseBeginning) : '—'}, Prior: −${formatCreditValue(snap.priorDeducted)})`
        : '';
    const remText =
      snap.remaining !== undefined ? formatCreditValue(snap.remaining) : '—';
    const shortNote =
      snap.shortfall > 0
        ? ` [Shortfall: ${formatCreditValue(snap.shortfall)} day(s)]`
        : '';
    return `${label}: Beginning ${begText}${priorNote} | Deducted (${dedLabel}): ${formatCreditValue(snap.deducted)} day(s) | Remaining: ${remText}${shortNote}`;
  };

  const creditTextLines: string[] = [];
  if (includeCredits) {
    creditTextLines.push('', 'Leave / Service Credits Status:');
    if (isNonTeaching) {
      creditTextLines.push(
        formatCreditTextLine(
          'Vacation Leave (VL) Credits',
          lc.vl,
          lc.forcedLeaveDays > 0 ? 'VL-WP/FL' : 'VL-WP'
        ),
        formatCreditTextLine('Sick Leave (SL) Credits', lc.sl, 'Sick Leave With Pay'),
        formatCreditTextLine('Special Privilege Leave (SPL)', lc.spl, 'SPL')
      );
    } else {
      creditTextLines.push(
        formatCreditTextLine(
          'Vacation Service Credits (VSC)',
          lc.vsc,
          'Sick Leave With Pay'
        )
      );
    }
    creditTextLines.push(formatCreditTextLine('Wellness Leave (WL)', lc.wellness, 'WL'));
    if (lc.isSoloParent) {
      creditTextLines.push(
        formatCreditTextLine('Solo Parent Leave (SOLO)', lc.soloParent, 'SOLO')
      );
    }
  }

  const textLines: string[] = [
    `Dear ${emp.name},`,
    '',
    `Please find below your individual Daily Time Record (DTR) summary${includeCredits ? ' and leave/service credits status' : ''} from ${schoolName}${settings.regionDivision ? ` (${settings.regionDivision})` : ''} for ${monthLabel}.`,
    openingNote,
    '',
    `Employee No.: ${emp.empNo || '—'}`,
    `Position: ${emp.positionTitle || '—'}`,
    `Department: ${emp.department}`,
    `DTR Status: ${summary.hasAnyDtrLog ? 'Imported' : 'No DTR recorded yet'}`,
    `Absent Days: ${summary.totalAbsentDaysCount}`,
    `Late / Undertime: ${summary.totalLateMins + summary.totalUtMins} min(s)`,
    `Total Deduction (D/HH/MM): ${summary.totalDedFormatted}`,
    `Estimated Salary Deduction: ${formatPHP(summary.estimatedSalaryDeduction)}`,
    `Form 7 Remark: ${summary.remarksText}`,
    ...creditTextLines,
    '',
    'Daily Time Record Entries:',
    'Day | Date | AM IN | AM OUT | PM IN | PM OUT | DED | Remarks',
    '------------------------------------------------------------------------',
  ];

  for (const d of activeDays) {
    const amIn = formatTime12h(d.entry.amIn) || '—';
    const amOut = formatTime12h(d.entry.amOut) || '—';
    const pmIn = formatTime12h(d.entry.pmIn) || '—';
    const pmOut = formatTime12h(d.entry.pmOut) || '—';
    const remark = d.entry.rawRemark || d.note || (d.status === 'full_present' ? 'On time' : '');
    const dayStr = `${String(d.day).padStart(2, '0')} (${d.weekdayLabel.slice(0, 3)})`;
    textLines.push(
      `${dayStr} | ${monthLabel.slice(0, 3)} ${d.day} | ${amIn} | ${amOut} | ${pmIn} | ${pmOut} | ${d.dedFormatted || '—'} | ${remark}`
    );
  }

  textLines.push(
    '',
    'IMPORTANT — CORRECTION OF ENTRIES:',
    correctionNote,
    '',
    'Thank you,',
    settings.preparedByName || 'Administration',
    settings.preparedByTitle || '',
    schoolName
  );

  const tableRowsHtml = activeDays
    .map((d) => {
      const amIn = escapeHtml(formatTime12h(d.entry.amIn) || '—');
      const amOut = escapeHtml(formatTime12h(d.entry.amOut) || '—');
      const pmIn = escapeHtml(formatTime12h(d.entry.pmIn) || '—');
      const pmOut = escapeHtml(formatTime12h(d.entry.pmOut) || '—');
      const ded = escapeHtml(d.dedFormatted || '—');
      const remarkText =
        d.entry.rawRemark || d.note || (d.status === 'full_present' ? 'On time' : '');
      const remark = escapeHtml(remarkText);
      const isAlert =
        d.status === 'absent' ||
        d.status === 'half_day_absent' ||
        d.status === 'late_or_ut' ||
        d.status === 'incomplete';
      const rowBg =
        d.status === 'absent' || d.status === 'half_day_absent'
          ? '#fff1f2'
          : d.status === 'incomplete'
          ? '#fffbeb'
          : '#ffffff';
      const dedColor = d.totalDedMins > 0 ? '#b91c1c' : '#115e59';

      return `<tr style="background:${rowBg};">
        <td style="border:1px solid #d5dbd7;padding:6px 8px;font-family:monospace;white-space:nowrap;">${escapeHtml(String(d.day).padStart(2, '0'))} ${escapeHtml(d.weekdayLabel.slice(0, 3))}</td>
        <td style="border:1px solid #d5dbd7;padding:6px 8px;text-align:center;font-family:monospace;white-space:nowrap;">${amIn}</td>
        <td style="border:1px solid #d5dbd7;padding:6px 8px;text-align:center;font-family:monospace;white-space:nowrap;">${amOut}</td>
        <td style="border:1px solid #d5dbd7;padding:6px 8px;text-align:center;font-family:monospace;white-space:nowrap;">${pmIn}</td>
        <td style="border:1px solid #d5dbd7;padding:6px 8px;text-align:center;font-family:monospace;white-space:nowrap;">${pmOut}</td>
        <td style="border:1px solid #d5dbd7;padding:6px 8px;text-align:center;font-family:monospace;font-weight:600;color:${dedColor};white-space:nowrap;">${ded}</td>
        <td style="border:1px solid #d5dbd7;padding:6px 8px;font-size:11px;color:${isAlert ? '#9a3412' : '#4a5c54'};">${remark}</td>
      </tr>`;
    })
    .join('');

  const makeCreditRowHtml = (label: string, snap: typeof lc.vsc) => {
    const priorSub =
      (snap.priorDeducted || 0) > 0
        ? `<div style="font-size:10px;color:#64746b;margin-top:2px;">Start ${escapeHtml(snap.baseBeginning !== undefined ? formatCreditValue(snap.baseBeginning) : '—')} · Prior −${escapeHtml(formatCreditValue(snap.priorDeducted))}</div>`
        : '';
    return `
      <tr>
        <td style="border:1px solid #d8ded9;padding:7px 10px;font-weight:bold;">${escapeHtml(label)}</td>
        <td style="border:1px solid #d8ded9;padding:7px 10px;text-align:center;font-family:monospace;">${escapeHtml(snap.beginning !== undefined ? formatCreditValue(snap.beginning) : 'Not yet encoded')}${priorSub}</td>
        <td style="border:1px solid #d8ded9;padding:7px 10px;text-align:center;font-family:monospace;color:${snap.deducted > 0 ? '#b45309' : '#4a5c54'};">${escapeHtml(formatCreditValue(snap.deducted))} day(s)</td>
        <td style="border:1px solid #d8ded9;padding:7px 10px;text-align:center;font-family:monospace;font-weight:bold;color:${snap.shortfall > 0 ? '#b91c1c' : '#115e59'};">${escapeHtml(snap.remaining !== undefined ? formatCreditValue(snap.remaining) : '—')}</td>
      </tr>`;
  };

  const creditRowsHtml = [
    ...(isNonTeaching
      ? [
          makeCreditRowHtml('Vacation Leave (VL) Credits', lc.vl),
          makeCreditRowHtml('Sick Leave (SL) Credits', lc.sl),
          makeCreditRowHtml('Special Privilege Leave (SPL)', lc.spl),
        ]
      : [makeCreditRowHtml('Vacation Service Credits (VSC)', lc.vsc)]),
    makeCreditRowHtml('Wellness Leave (WL)', lc.wellness),
    ...(lc.isSoloParent
      ? [makeCreditRowHtml('Solo Parent Leave (SOLO)', lc.soloParent)]
      : []),
  ].join('');

  const shortfallItems: string[] = [];
  if (isNonTeaching) {
    if (lc.vl.shortfall > 0) shortfallItems.push(`VL is short by ${formatCreditValue(lc.vl.shortfall)} day(s)`);
    if (lc.sl.shortfall > 0) shortfallItems.push(`SL is short by ${formatCreditValue(lc.sl.shortfall)} day(s)`);
    if (lc.spl.shortfall > 0) shortfallItems.push(`SPL is short by ${formatCreditValue(lc.spl.shortfall)} day(s)`);
  } else if (lc.vsc.shortfall > 0) {
    shortfallItems.push(`VSC is short by ${formatCreditValue(lc.vsc.shortfall)} day(s)`);
  }
  if (lc.wellness.shortfall > 0) shortfallItems.push(`Wellness Leave is short by ${formatCreditValue(lc.wellness.shortfall)} day(s)`);
  if (lc.isSoloParent && lc.soloParent.shortfall > 0) {
    shortfallItems.push(`Solo Parent Leave is short by ${formatCreditValue(lc.soloParent.shortfall)} day(s)`);
  }

  const creditsShortfallHtml = shortfallItems.length
    ? `<div style="margin-top:6px;padding:7px 10px;background:#fff1f2;border:1px solid #fecdd3;border-radius:6px;font-size:11px;color:#9f1239;">
        <strong>Insufficient Credits Notice:</strong> ${escapeHtml(shortfallItems.join('; '))}. Excess days may be tagged without pay pending verification.
      </div>`
    : '';

  const creditsNoteText = isNonTeaching
    ? 'Per CSC Omnibus Rules on Leave: Balances carry forward across months. VL/SL are cumulative; FL deducts from VL; SPL (3d/yr), Wellness (5d/yr), and Solo Parent (7d/yr) are non-cumulative and reset every January 1.'
    : 'Per CSC Omnibus Rules on Leave: Balances carry forward across months. VSC is cumulative (deducted by SL-WP); Teachers do not earn VL/FL/SPL; Wellness (5d/yr) and Solo Parent (7d/yr) are non-cumulative and reset every January 1.';

  const creditsSectionHtml = includeCredits
    ? `
        <div style="margin-bottom:16px;">
          <div style="font-size:11px;font-weight:bold;letter-spacing:0.04em;text-transform:uppercase;color:#115e59;margin-bottom:6px;">
            Leave / Service Credits Status
          </div>
          <table style="width:100%;border-collapse:collapse;background:#ffffff;border:1px solid #d8ded9;font-size:12px;">
            <thead>
              <tr style="background:#e6ece8;color:#1d2823;">
                <th style="border:1px solid #c9d2cc;padding:6px 10px;text-align:left;">Credit Type</th>
                <th style="border:1px solid #c9d2cc;padding:6px 10px;text-align:center;">Beginning</th>
                <th style="border:1px solid #c9d2cc;padding:6px 10px;text-align:center;">Deducted</th>
                <th style="border:1px solid #c9d2cc;padding:6px 10px;text-align:center;">Remaining</th>
              </tr>
            </thead>
            <tbody>
              ${creditRowsHtml}
            </tbody>
          </table>
          <div style="margin-top:4px;font-size:11px;color:#64746b;">${escapeHtml(creditsNoteText)}</div>
          ${creditsShortfallHtml}
        </div>`
    : '';

  const htmlBody = `<!doctype html>
<html>
  <body style="margin:0;padding:16px;background:#f4f3ef;font-family:Arial,Helvetica,sans-serif;color:#1d2823;">
    <div style="max-width:680px;margin:0 auto;background:#fbfaf7;border:1px solid #d8ded9;border-radius:10px;overflow:hidden;">
      <div style="background:#1a2c25;color:#f2f7f4;padding:18px 22px;">
        <div style="font-size:11px;letter-spacing:0.06em;text-transform:uppercase;color:#93aba1;">${escapeHtml(settings.regionDivision)}</div>
        <div style="font-size:18px;font-weight:bold;margin-top:3px;">${escapeHtml(schoolName)}</div>
        <div style="font-size:12px;color:#cfe2da;margin-top:4px;">Individual Daily Time Record (DTR)${includeCredits ? ' &amp; Leave Credits' : ''} — ${escapeHtml(monthLabel)}</div>
      </div>

      <div style="padding:20px 22px;font-size:13px;line-height:1.5;">
        <p style="margin:0 0 12px;">Dear <strong>${escapeHtml(emp.name)}</strong>,</p>
        <p style="margin:0 0 16px;color:#4a5c54;">
          Below is your individual Daily Time Record summary${includeCredits ? ' and leave/service credits status' : ''} for <strong>${escapeHtml(monthLabel)}</strong>.
          ${escapeHtml(openingNote)}
        </p>

        <table style="width:100%;border-collapse:collapse;margin-bottom:16px;background:#eff2ef;border:1px solid #d8ded9;font-size:12px;">
          <tr>
            <td style="padding:8px 12px;border-right:1px solid #d8ded9;"><strong>Employee No.:</strong> ${escapeHtml(emp.empNo || '—')}</td>
            <td style="padding:8px 12px;"><strong>Department:</strong> ${escapeHtml(emp.department)}</td>
          </tr>
          <tr style="border-top:1px solid #d8ded9;">
            <td style="padding:8px 12px;border-right:1px solid #d8ded9;"><strong>Absent Days:</strong> ${escapeHtml(String(summary.totalAbsentDaysCount))}</td>
            <td style="padding:8px 12px;"><strong>Late / UT:</strong> ${escapeHtml(String(summary.totalLateMins + summary.totalUtMins))} min(s)</td>
          </tr>
          <tr style="border-top:1px solid #d8ded9;">
            <td style="padding:8px 12px;border-right:1px solid #d8ded9;"><strong>Total Deduction (D/HH/MM):</strong> <span style="font-family:monospace;font-weight:bold;color:${summary.totalDedMins > 0 ? '#b91c1c' : '#115e59'};">${escapeHtml(summary.totalDedFormatted)}</span></td>
            <td style="padding:8px 12px;"><strong>Est. Salary Ded.:</strong> ${escapeHtml(formatPHP(summary.estimatedSalaryDeduction))}</td>
          </tr>
          <tr style="border-top:1px solid #d8ded9;">
            <td colspan="2" style="padding:8px 12px;"><strong>Form 7 Remark:</strong> ${escapeHtml(summary.remarksText)}</td>
          </tr>
        </table>

        ${creditsSectionHtml}

        <div style="overflow-x:auto;">
          <table style="width:100%;border-collapse:collapse;font-size:11px;">
            <thead>
              <tr style="background:#e6ece8;color:#1d2823;">
                <th style="border:1px solid #c9d2cc;padding:6px 8px;text-align:left;">Day</th>
                <th style="border:1px solid #c9d2cc;padding:6px 8px;text-align:center;">AM IN</th>
                <th style="border:1px solid #c9d2cc;padding:6px 8px;text-align:center;">AM OUT</th>
                <th style="border:1px solid #c9d2cc;padding:6px 8px;text-align:center;">PM IN</th>
                <th style="border:1px solid #c9d2cc;padding:6px 8px;text-align:center;">PM OUT</th>
                <th style="border:1px solid #c9d2cc;padding:6px 8px;text-align:center;">DED</th>
                <th style="border:1px solid #c9d2cc;padding:6px 8px;text-align:left;">Remarks</th>
              </tr>
            </thead>
            <tbody>
              ${tableRowsHtml}
            </tbody>
          </table>
        </div>

        <div style="margin-top:18px;padding:12px 14px;background:#fef3c7;border:1px solid #fcd34d;border-radius:8px;font-size:12px;color:#78350f;">
          <strong>Request for Correction of Entries:</strong><br/>
          ${escapeHtml(correctionNote)}
        </div>

        <p style="margin:18px 0 0;font-size:12px;color:#4a5c54;">
          Thank you,<br/>
          <strong style="color:#1d2823;">${escapeHtml(settings.preparedByName || 'Administration')}</strong><br/>
          ${escapeHtml(settings.preparedByTitle || '')}<br/>
          ${escapeHtml(schoolName)}
        </p>
      </div>
    </div>
  </body>
</html>`;

  return {
    subject,
    plainText: textLines.join('\n'),
    htmlBody,
  };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function buildCivilServiceForm48Pdf(
  summary: ComputedEmployeeSummary,
  settings: SchoolSettings,
  _month: number,
  _year: number
): jsPDF {
  return buildCsForm48PdfDoc({
    summary,
    header: {
      schoolName: settings.schoolName,
      certifiedByName: settings.certifiedByName,
      certifiedByTitle: settings.certifiedByTitle,
      preparedByName: settings.preparedByName,
      preparedByTitle: settings.preparedByTitle,
    },
  });
}

function wrapBase6476(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  if (clean.length <= 76) return clean;
  const lines: string[] = [];
  for (let i = 0; i < clean.length; i += 76) {
    lines.push(clean.slice(i, i + 76));
  }
  return lines.join('\r\n');
}

const ALLOWED_EMAIL_ATTACHMENT_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

function sanitizeAttachmentFilename(rawName: string, fallback: string): string {
  const clean = sanitizeHeaderValue(rawName || fallback)
    .replace(/[\x00-\x1F\x7F/\\"]/g, '_')
    .slice(0, 160);
  return clean || fallback;
}

function parseDataUrlAttachment(
  dataUrl: string,
  preferredFileName: string | undefined,
  safeEmpName: string
): { filename: string; mimeType: string; base64Data: string } | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx <= 0) return null;
  const header = dataUrl.slice(0, commaIdx);
  const rawBase64 = dataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
  if (!rawBase64) return null;

  const mimeMatch = header.match(/^data:([^;,]+)/i);
  let mimeType = (mimeMatch ? mimeMatch[1] : '').trim().toLowerCase();
  if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
  if (!mimeType || mimeType === 'application/octet-stream') {
    const lowerName = (preferredFileName || '').toLowerCase();
    if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) mimeType = 'image/jpeg';
    else if (lowerName.endsWith('.png')) mimeType = 'image/png';
    else if (lowerName.endsWith('.webp')) mimeType = 'image/webp';
    else if (lowerName.endsWith('.pdf')) mimeType = 'application/pdf';
    else return null;
  }
  if (!ALLOWED_EMAIL_ATTACHMENT_MIMES.has(mimeType)) {
    return null;
  }
  const ext = mimeType === 'image/jpeg'
    ? 'jpg'
    : mimeType === 'image/png'
    ? 'png'
    : mimeType === 'image/webp'
    ? 'webp'
    : 'pdf';
  const fallback = `DTR_${safeEmpName}.${ext}`;
  const filename = sanitizeAttachmentFilename(preferredFileName || fallback, fallback);
  return { filename, mimeType, base64Data: rawBase64 };
}

export async function sendEmployeeDtrEmail(
  summary: ComputedEmployeeSummary,
  settings: SchoolSettings,
  month: number,
  year: number,
  template?: DtrEmailTemplate,
  overrideAttachment?: { fileName: string; dataUrl: string },
  options?: { mode?: DtrEmailMode; attachFile?: boolean }
): Promise<{ id: string }> {
  const token = cachedAccessToken;
  if (!token) {
    throw new Error('Gmail is not connected. Please sign in with Google first.');
  }

  const recipient = sanitizeHeaderValue(summary.employee.email || '');
  if (!isValidEmailAddress(recipient)) {
    throw new Error(`Invalid or missing email address for ${summary.employee.name}.`);
  }

  const mode: DtrEmailMode = options?.mode || 'full';
  const shouldAttachFile = options?.attachFile ?? mode === 'full';

  const { subject, plainText, htmlBody } =
    mode === 'worksheet_only'
      ? buildEmployeeWorksheetOnlyEmail(summary, settings, month, year)
      : buildEmployeeDtrEmail(summary, settings, month, year, template);

  // Attachment: ONLY the DTR is attached in full mode. Worksheet-only mode sends only the Actual DTR table.
  let dtrAttachment: { filename: string; mimeType: string; base64Data: string } | null = null;
  if (shouldAttachFile) {
    const safeName = (summary.employee.name || 'Employee').replace(/[^a-zA-Z0-9]/g, '_');

    const sourceDataUrl = overrideAttachment?.dataUrl || summary.sourceFileDataUrl;
    const sourceFileName = overrideAttachment?.fileName || summary.sourceFileName;

    if (sourceDataUrl) {
      dtrAttachment = parseDataUrlAttachment(sourceDataUrl, sourceFileName, safeName);
    }

    // Fallback: If no uploaded source DTR file is saved, generate the official Civil Service Form 48 DTR
    if (!dtrAttachment) {
      const form48Doc = buildCivilServiceForm48Pdf(summary, settings, month, year);
      const form48Bytes = form48Doc.output('arraybuffer');
      const form48Base64 = arrayBufferToBase64(form48Bytes);
      const filename = `Form48_DTR_${safeName}_${MONTH_NAMES[month - 1]}_${year}.pdf`;
      dtrAttachment = {
        filename,
        mimeType: 'application/pdf',
        base64Data: form48Base64,
      };
    }
  }

  const mixedBoundary = `mixed_boundary_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const altBoundary = `alt_boundary_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

  const mimeParts: string[] = [
    `To: ${recipient}`,
    `Subject: ${encodeMimeHeaderUtf8(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${mixedBoundary}"`,
    '',
    `--${mixedBoundary}`,
    `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
    '',
    `--${altBoundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    plainText,
    '',
    `--${altBoundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    htmlBody,
    '',
    `--${altBoundary}--`,
  ];

  if (dtrAttachment) {
    const encodedName = encodeMimeHeaderUtf8(dtrAttachment.filename);
    mimeParts.push(
      '',
      `--${mixedBoundary}`,
      `Content-Type: ${dtrAttachment.mimeType}; name="${encodedName}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${encodedName}"`,
      '',
      wrapBase6476(dtrAttachment.base64Data)
    );
  }

  mimeParts.push('', `--${mixedBoundary}--`);

  const rawMime = mimeParts.join('\r\n');
  const raw = toBase64UrlUtf8(rawMime);

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (res.status === 401) {
    clearGmailAccessToken();
    throw new Error(
      'Your Gmail session expired. Please sign in with Google again to continue sending.'
    );
  }

  if (!res.ok) {
    let errText = `Gmail API returned HTTP ${res.status}.`;
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json.error?.message) errText = json.error.message;
    } catch {
      // Ignore
    }
    throw new Error(errText);
  }

  const data = (await res.json()) as { id?: string };
  return { id: String(data.id || '') };
}

export async function sendPlainEmailViaGmail(params: {
  to: string;
  subject: string;
  plainText: string;
  replyTo?: string;
}): Promise<{ id: string }> {
  const token = cachedAccessToken;
  if (!token) {
    throw new Error('Gmail is not connected. Please use Send via Email App or connect Gmail first.');
  }
  const recipient = sanitizeHeaderValue(params.to);
  if (!isValidEmailAddress(recipient)) {
    throw new Error('Invalid recipient email address.');
  }
  const headers: string[] = [
    `To: ${recipient}`,
    `Subject: ${encodeMimeHeaderUtf8(params.subject)}`,
  ];
  const replyTo = sanitizeHeaderValue(params.replyTo || '');
  if (replyTo && isValidEmailAddress(replyTo)) {
    headers.push(`Reply-To: ${replyTo}`);
  }
  headers.push(
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    params.plainText
  );

  const raw = toBase64UrlUtf8(headers.join('\r\n'));
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (res.status === 401) {
    clearGmailAccessToken();
    throw new Error('Your Gmail session expired. Please reconnect Gmail or use Send via Email App.');
  }
  if (!res.ok) {
    let errText = `Gmail API returned HTTP ${res.status}.`;
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json.error?.message) errText = json.error.message;
    } catch {
      // Ignore
    }
    throw new Error(errText);
  }
  const data = (await res.json()) as { id?: string };
  return { id: String(data.id || '') };
}
