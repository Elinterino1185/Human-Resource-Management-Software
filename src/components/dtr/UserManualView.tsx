import { useMemo, useState } from 'react';
import {
  BellRing,
  BookOpen,
  Calculator,
  Calendar,
  CheckCircle2,
  Database,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileUp,
  HelpCircle,
  History,
  Laptop,
  Loader2,
  Mail,
  Maximize2,
  Search,
  Settings,
  ShieldCheck,
  Table2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { DtrAppSection } from '../../types/dtr';
import {
  MANUAL_VISUAL_SPECS,
  renderManualVisualDataUrl,
} from '../../utils/manualVisuals';
import { downloadUserManualPdf } from '../../utils/manualPdfExport';
import {
  manualThreeRolesImg,
  manualApprovalFlowImg,
  manualMonthlyDtrImg,
  manualOfficialFormsImg,
} from '../../assets/manualGraphics';

interface UserManualViewProps {
  appVersion?: string;
  onNavigate?: (section: DtrAppSection) => void;
}

interface ManualPoint {
  lead: string;
  detail: string;
}

interface ManualBlock {
  heading: string;
  points: ManualPoint[];
}

interface IllustratedGraphic {
  id: string;
  figureNumber: string;
  title: string;
  caption: string;
  src: string;
  callouts: { num: number; label: string; desc: string }[];
}

const ILLUSTRATED_GUIDES: Record<string, IllustratedGraphic> = {
  'three-roles': {
    id: 'three-roles',
    figureNumber: 'Visual Guide A',
    title: 'Who Uses Which Portal?',
    caption: 'One simple app with 3 separate sign-in tabs — each person only sees the tools made for their job.',
    src: manualThreeRolesImg,
    callouts: [
      { num: 1, label: 'Teacher / Employee', desc: 'Signs in to file Leave, Travel, or Locator Slips, update contact info, and upload 201 files.' },
      { num: 2, label: 'School Principal (School Head)', desc: 'Gets an instant pop-up alert and clicks Approved or Disapproved (with a reason).' },
      { num: 3, label: 'Administrative Officer (Admin)', desc: 'Manages staff records, DTR imports, Form 7, MPWRS, and prints approved official forms.' },
    ],
  },
  'approval-flow': {
    id: 'approval-flow',
    figureNumber: 'Visual Guide B',
    title: 'How a Request Gets Approved',
    caption: 'Follow the 4 easy steps from the moment a teacher clicks Submit until the form is ready to print.',
    src: manualApprovalFlowImg,
    callouts: [
      { num: 1, label: 'Submit Request', desc: 'Employee sends a Leave, Travel, or Locator Slip. It starts locked with a "REQ-" reference.' },
      { num: 2, label: 'Pop-Up Alert', desc: 'A floating box pops up on the School Head’s screen right away — no need to search.' },
      { num: 3, label: 'Approve or Disapprove', desc: 'Click Approved to pass it, or Disapproved and type a clear reason so the employee knows why.' },
      { num: 4, label: 'Unlock & Print', desc: 'Approved requests get an official tracking number (School ID-AL/AT/LS-YYYY-nnn) and unlock for printing!' },
    ],
  },
  'official-forms': {
    id: 'official-forms',
    figureNumber: 'Visual Guide C',
    title: 'The 3 Official Printable Forms',
    caption: 'Once approved, all three DepEd/CSC forms are filled out automatically and ready to print on clean paper.',
    src: manualOfficialFormsImg,
    callouts: [
      { num: 1, label: 'Leave Form (CS Form No. 6)', desc: 'Auto-checks the leave type, inclusive dates, credits table, and signatories. Tracking: School ID-AL-YYYY-nnn.' },
      { num: 2, label: 'Authority to Travel', desc: 'Auto-fills destination, venue, purpose, fund source, and approvals. Tracking: School ID-AT-YYYY-nnn.' },
      { num: 3, label: 'Locator Slip', desc: 'Auto-fills date, time range, Official Business/Time/Personal, and purpose. Tracking: School ID-LS-YYYY-nnn.' },
    ],
  },
  'monthly-dtr': {
    id: 'monthly-dtr',
    figureNumber: 'Visual Guide D',
    title: 'Your 4 Easy Monthly DTR Steps',
    caption: 'Even if you are brand new to computers, just go left to right once a month to finish Form 7 and MPWRS.',
    src: manualMonthlyDtrImg,
    callouts: [
      { num: 1, label: 'Step 1 — Staff List', desc: 'Fill in the Excel template and upload your teachers and staff once.' },
      { num: 2, label: 'Step 2 — Drop DTR PDFs', desc: 'Drag and drop biometric or scanned DTR PDFs — the app reads them automatically.' },
      { num: 3, label: 'Step 3 — Fix Red Times', desc: 'Click any red late/undertime cell to correct typos or select paid leaves.' },
      { num: 4, label: 'Step 4 — Export & Back Up', desc: 'Click Generate All Reports and save a backup copy so your records stay safe.' },
    ],
  },
};

type RoleGuideId = 'employee' | 'school_head' | 'admin';

const ROLE_QUICK_STARTS: Record<
  RoleGuideId,
  { label: string; icon: typeof Users; intro: string; steps: { title: string; desc: string }[]; target?: DtrAppSection; targetLabel?: string }
> = {
  employee: {
    label: 'Teacher / Employee',
    icon: UserCheck,
    intro: 'Use the Employee tab on the login screen to file requests in under 1 minute.',
    steps: [
      { title: '1. Sign in with your account', desc: 'Use the username/employee number and password given by your Administrative Officer (or Google sign-in if linked). Use the left sidebar inside the portal to jump between Overview, Leave, Travel, Locator Slips, School Memos, School Calendars, 201 Files, and Profile.' },
      { title: '2. Click File Leave, Travel, or Locator', desc: 'Pick the dates, type your destination or reason, and click Submit. Your request goes straight to the School Head.' },
      { title: '3. Print once Approved', desc: 'When the School Head approves it, the lock turns into a green Print button with your official tracking number (School ID-AL/AT/LS-YYYY-nnn).' },
    ],
  },
  school_head: {
    label: 'School Head (Principal)',
    icon: BellRing,
    intro: 'Use the School Head tab on the login screen for your Executive Approval & Oversight workspace (separate from HR Admin).',
    steps: [
      { title: '1. Watch for the Pop-Up Alert', desc: 'Whenever a teacher or staff files a Leave, Travel Authority, or Locator Slip, a floating box pops up on your screen with their details.' },
      { title: '2. Approve Filings & Profile Corrections', desc: 'Approve requests to issue official tracking numbers automatically, verify or flag 201 & IPCRF PDFs, and approve or disapprove profile correction requests.' },
      { title: '3. Oversee DTR, Memos & Reports', desc: 'Use the left sidebar to check Overview alerts (staff out today, PRC expiries, step/loyalty milestones), inspect read-only Monthly DTRs & uploaded PDFs, read School Memos/Calendars with read-confirmation counts, and export CSV summaries. Roster edits, deletions, and credentials remain exclusive to HR Admin.' },
    ],
  },
  admin: {
    label: 'Administrative Officer',
    icon: ShieldCheck,
    intro: 'Use the Admin tab on the login screen to manage 201 files, DTRs, and official payroll reports.',
    steps: [
      { title: '1. Keep Staff & 201 Files Updated', desc: 'Upload your Excel DataSet template, manage employee portal logins, bulk-import IPCRF PDFs, and check expiring PRC licenses or 201 scans.' },
      { title: '2. Import DTRs Every Month', desc: 'Go to Import PDF DTRs, drop your PDFs, then review red late/undertime entries inside Employee Worksheets.' },
      { title: '3. Export Payroll & HR Reports', desc: 'Use Generate All Reports (Form 7, MPWRS & Transmittals) or open Reports & Exports in the sidebar to export Leave, Travel, Locator, 201/IPCRF, and Monthly DTR CSV registers.' },
    ],
    target: 'hr-overview',
    targetLabel: 'Open HR Overview',
  },
};

interface ManualSection {
  id: string;
  number: string;
  shortTitle: string;
  title: string;
  summary: string;
  icon: typeof BookOpen;
  targetSection?: DtrAppSection;
  targetLabel?: string;
  illustratedGuideId?: keyof typeof ILLUSTRATED_GUIDES;
  keywords: string[];
  blocks: ManualBlock[];
  tip?: string;
}

const MANUAL_SECTIONS: ManualSection[] = [
  {
    id: 'three-portals',
    number: '00A',
    shortTitle: '3 Portals & Roles',
    title: 'How the 3 Portals Work Together (Start Here!)',
    summary:
      'A simple picture guide showing what Employees, the School Head, and the Administrative Officer each do.',
    icon: UserCheck,
    targetSection: 'hr-overview',
    targetLabel: 'Open HR Overview',
    illustratedGuideId: 'three-roles',
    keywords: ['roles', 'portal', 'employee', 'school head', 'principal', 'admin', 'login', 'beginner', 'start', 'ipcrf', 'sync', 'real-time'],
    blocks: [
      {
        heading: 'Pick the Right Sign-In Tab',
        points: [
          {
            lead: 'Employee Portal',
            detail: 'For teachers and non-teaching staff. They can view their own 201 files, update contact details, and file Leave, Authority to Travel, or Locator Slip requests.',
          },
          {
            lead: 'School Head Portal',
            detail: 'Exclusively for the Principal or School Head. They get instant pop-up alerts for new filings and hold the button to Approve or Disapprove requests.',
          },
          {
            lead: 'Administrative Officer (Admin) Portal',
            detail: 'For HR & DTR management. Manage the master staff list, 201 documents, employee logins, DTR PDF imports, Form 7, MPWRS, and School Settings.',
          },
          {
            lead: 'Printable Employee Portal QR Flyer',
            detail: 'Open Personnel & 201 → Employee Portal Access and click QR Flyer to print a faculty-room poster with a scannable QR code pointing straight to your live Employee Portal (https://human-resource-management-software.onrender.com/?portal=employee). Works 100% offline to generate.',
          },
          {
            lead: 'HR Overview Alerts, Step & Loyalty Notices',
            detail: 'The HR Overview dashboard automatically alerts you about missing 201 files, expiring PRC licenses/documents, upcoming 3-year Step Increments, and 10-to-40-year Loyalty Service Awards based on appointment and promotion dates.',
          },
          {
            lead: 'Exact Uploaded DTR PDF in Employee Portal',
            detail: 'When HR imports monthly DTR PDFs or attaches a DTR scan to an employee worksheet, the exact uploaded DTR file is synced to the server. Teachers and staff can open My DTR → View Uploaded DTR (PDF) to read the exact uploaded DTR PDF just like School Memos, or switch between CS Form 48 PDF and Form View.',
          },
          {
            lead: 'Dedicated IPCRF Sidebar View & Bulk Upload Dropzone',
            detail: 'Both the Admin Portal and the Employee Portal now include a dedicated IPCRF section in the sidebar matching the clean layout of School Memos. Admins can drag and drop multiple IPCRF PDFs at once — the reader automatically reads Name of Employee, Review Period (converted to the matching School Year), Rater, and Position, and keeps blank Date of Review fields empty. Click View PDF to open any IPCRF in the built-in reader.',
          },
          {
            lead: 'Real-Time Cross-Portal Synchronization',
            detail: 'Admin Portal, School Head Portal, and Employee Portal stay synchronized automatically as filings, approvals, 201 updates, memos, calendars, IPCRFs, and DTRs change — with draft protection so background updates never erase active typing inside forms.',
          },
        ],
      },
    ],
    tip: 'If you are not sure which button to press, match your job title to one of the 3 pictures above!',
  },
  {
    id: 'leave-travel-locator',
    number: '00B',
    shortTitle: 'Approvals & Pop-Up',
    title: 'Filing & Approving Leave, Travel & Locator Slips',
    summary:
      'Step-by-step instructions for sending a request, using the School Head pop-up box, and giving a reason if disapproved.',
    icon: BellRing,
    targetSection: 'hr-locator',
    targetLabel: 'Open Locator Slips',
    illustratedGuideId: 'approval-flow',
    keywords: ['leave', 'travel', 'locator', 'slip', 'popup', 'pop-up', 'approve', 'disapprove', 'reason', 'notification', 'alert', 'district supervisor', 'psds', 'csc', 'solo parent', 'philippines'],
    blocks: [
      {
        heading: 'How to File a Request (Easy 3 Steps)',
        points: [
          {
            lead: 'Step 1 — Choose the right form',
            detail: 'Pick Leave Application (when absent for illness, vacation, etc.), Authority to Travel (official trips outside the school), or Locator Slip (short official/personal errands on a specific date/time).',
          },
          {
            lead: 'Step 2 — Fill in the blanks',
            detail: 'Choose your dates, type your destination and purpose clearly, and click Submit. You will see a temporary reference number starting with REQ- while waiting.',
          },
          {
            lead: 'Step 3 — Wait for the School Head’s decision',
            detail: 'The School Head is notified immediately with a floating pop-up box on their screen.',
          },
        ],
      },
      {
        heading: 'How the School Head Approves or Disapproves',
        points: [
          {
            lead: 'To Approve',
            detail: 'Review the details inside the pop-up box and click the green Approved button. The system automatically assigns an official tracking number and unlocks the printable form.',
          },
          {
            lead: 'To Disapprove',
            detail: 'Click the red Disapproved button. A text box will appear asking for the reason — type a short, clear explanation (this is required) and click Confirm Disapprove.',
          },
          {
            lead: 'Strict CSC Leave Eligibility & Form 6 Box 6.B Rules',
            detail: 'Eligible leave types follow CSC rules based on Personnel Category (Teaching vs. Non-Teaching), Sex (Female-only Maternity, 10-Day VAWC, and Magna Carta Special Leave Benefits; Married Male-only Paternity Leave), and Solo Parent eligibility. On CS Form No. 6 Box 6.B (Details of Leave), location lines such as "Within the Philippines" or "Abroad (Specify)" remain blank unless specified by the applicant.',
          },
          {
            lead: 'District Supervisor Signatory Routing for School Head / Principal Filings',
            detail: 'Whenever the Principal or School Head is the applicant on a Leave Application, Authority to Travel, or Locator Slip, Recommending Approval automatically routes to the Public Schools District Supervisor (PSDS) configured in School Settings, and Authority to Travel final approval routes to the Schools Division Superintendent instead of self-approval.',
          },
        ],
      },
    ],
    tip: 'If you have several waiting requests, use the left and right arrows inside the pop-up box to review them one by one!',
  },
  {
    id: 'official-forms',
    number: '00C',
    shortTitle: 'Printable Forms',
    title: 'Official Printable Forms & Tracking Numbers',
    summary:
      'Learn why forms start locked, what School ID-AL/AT/LS-YYYY-nnn tracking numbers mean, and how to print crisp official DepEd forms.',
    icon: FileCheck2,
    targetSection: 'hr-leave',
    targetLabel: 'Open Leave Applications',
    illustratedGuideId: 'official-forms',
    keywords: ['print', 'form 6', 'cs form 6', 'authority to travel', 'locator slip', 'tracking number', 'school id', 'al-', 'at-', 'ls-', 'locked', 'draft'],
    blocks: [
      {
        heading: 'What the Tracking Numbers Mean',
        points: [
          {
            lead: 'REQ- (Temporary)',
            detail: 'Means the request is still Pending and waiting for the School Head. The official printable form shows a "Locked until Approved" badge so unsigned drafts cannot be used by mistake.',
          },
          {
            lead: 'School ID-AL-YYYY-nnn (Leave Application)',
            detail: 'Issued sequentially per year (for example, 303646-AL-2026-001). Unlocks Civil Service Form No. 6 (Revised 2020) with all checkboxes, credits, and signatory lines filled in.',
          },
          {
            lead: 'School ID-AT-YYYY-nnn (Authority to Travel)',
            detail: 'Issued sequentially per year (for example, 303646-AT-2026-001). Unlocks direct A4 PDF download and printing of the official DepEd Travel Authority for Official Travel matching the school letterhead and signatory layout.',
          },
          {
            lead: 'School ID-LS-YYYY-nnn (Locator Slip)',
            detail: 'Issued sequentially per year (for example, 303646-LS-2026-001). Unlocks direct A4 PDF download and printing of the official DepEd Locator Slip complete with the Certification box.',
          },
          {
            lead: 'Official School Name & DepEd Footer on All Forms',
            detail: 'Every printed CS Form No. 6, Authority to Travel, Locator Slip, Certificate of Employment, and Certificate of Employment With Compensation displays your full School Name (never raw JHS/SHS department codes) along with your school motto, address, email, phone, and Facebook Page from School Settings → School Profile. Set your School ID there too so official tracking numbers prefix cleanly.',
          },
          {
            lead: 'Printable Leave & Service Credit Card',
            detail: 'Open Leave Applications and click Leave Credit Card to view and print an employee’s monthly Leave & Service Credit Ledger (Vacation/Service Credits, VL, SL, SPL, Wellness balances, and chronological leave history).',
          },
        ],
      },
    ],
    tip: 'Fill out your School ID, School Address, Email, Phone, and Facebook Page in School Settings → School Profile so they appear neatly on your official tracking numbers and printed forms!',
  },
  {
    id: 'memos-and-calendars',
    number: '00D',
    shortTitle: 'Memos & Calendars',
    title: 'School Memos & School Calendars (Bulk Import & Reader)',
    summary:
      'Keep School Memos and School Calendars in separate sidebar sections, bulk import PDFs or images with automatic text reading, and share them in the Employee Portal.',
    icon: Calendar,
    targetSection: 'hr-memos',
    targetLabel: 'Open School Memos',
    keywords: ['memo', 'memos', 'calendar', 'calendars', 'bulk import', 'ocr', 'pdf', 'read', 'reader', 'employee portal', 'guidance', 'sidebar'],
    blocks: [
      {
        heading: 'Separate Admin & Employee Sections',
        points: [
          {
            lead: 'School Memos',
            detail: 'Dedicated sidebar tab in both the Admin Portal and the Employee Portal for DepEd memoranda, advisories, and directives. Filter by series/year and search titles, numbers, or extracted text.',
          },
          {
            lead: 'School Calendars',
            detail: 'Dedicated sidebar tab for monthly or school-year calendars and schedules of activities. The latest active calendar is highlighted at the top for quick staff guidance.',
          },
          {
            lead: 'Left Sidebar Navigation in Employee Portal',
            detail: 'Teachers and staff now navigate between Overview, Leave, Travel, Locator Slips, School Memos, School Calendars, 201 Files, and Profile using a clean left sidebar (or slide-out menu on smaller screens).',
          },
        ],
      },
      {
        heading: 'Bulk Import, Auto-Reading & Built-In Reader',
        points: [
          {
            lead: 'Bulk Import multiple files at once',
            detail: 'In School Memos or School Calendars, click Bulk Import to drag and drop multiple PDFs or images (up to 50 MB each). Files stream straight to server storage to keep memory usage low on free hosting, while the app reads text from digital PDFs and pre-fills the memo number, title, series, and date before publishing.',
          },
          {
            lead: 'Built-in Reader (Original File & Readable Text)',
            detail: 'Click Read on any memo or calendar in either the Admin Portal or Employee Portal to inspect the original PDF/image or switch to Readable Text mode, copy text, or download the file.',
          },
          {
            lead: 'Memo Read Confirmations ("Mark as Read")',
            detail: 'Teachers and staff can click Acknowledge (or Mark as Read inside the memo reader) to confirm they received a School Memo. Admins see a Read Confirmations count beside each memo — click it to view everyone who confirmed and the exact date and time.',
          },
        ],
      },
    ],
    tip: 'Use the searchable Readable Text feature when importing scanned memoranda so employees can quickly find keywords inside long memos and calendars.',
  },
  {
    id: 'getting-started',
    number: '01',
    shortTitle: 'Getting Started',
    title: 'First-Time Setup & Getting Around',
    summary:
      'Set up your password, fill out your school name and seal, and learn where the main buttons are.',
    icon: ShieldCheck,
    targetSection: 'dashboard',
    targetLabel: 'Open Dashboard',
    keywords: [
      'login',
      'password',
      'setup',
      'forgot password',
      'security questions',
      'offline',
      'online',
      'theme',
      'themes',
      'appearance',
      'day',
      'dusk',
      'royal',
      'parchment',
      'midnight',
      'graphite',
      'dark mode',
      'template',
      'school name',
      'email',
      'release notes',
    ],
    blocks: [
      {
        heading: 'Your First 3 Steps After Opening the App',
        points: [
          {
            lead: 'Step 1 — Create your sign-in account',
            detail:
              'On first launch, create your administrator username, email address (your DepEd, school, or Gmail address — not limited to any fixed address), password (at least 8 characters), and 2 security questions. Once registered, sign-up closes and future launches show the normal Sign In screen.',
          },
          {
            lead: 'Step 2 — Add your school details',
            detail:
              'All text fields in School Settings start completely blank after installation (only standard DepEd rules like ₱2,000 PERA/ACA and 22 working days/month are pre-set). Open School Settings in the left menu to enter your School Name, Station Code, School ID (for AL/AT/LS tracking numbers), Region & Division, signatories, and school logo.',
          },
          {
            lead: 'Step 3 — If you ever forget your password',
            detail:
              'On the sign-in screen, click Forgot password?, enter your username, and answer your 2 security questions (not case-sensitive) to set a new password right away—no internet needed. Other active sessions sign out automatically while all your school data stays untouched.',
          },
        ],
      },
      {
        heading: 'Finding Buttons in the Top Bar & Left Menu',
        points: [
          {
            lead: 'Employees DataSet Template.xlsx (top middle button)',
            detail:
              'Click this button anytime to download a blank Excel roster template straight to your Downloads folder—no OneDrive or email sign-in needed.',
          },
          {
            lead: 'Save History, Restore History & Generate All Reports (top-right)',
            detail:
              'Save a snapshot of your current month, jump straight to Report History to restore a previous month or worksheet, or click Generate All Reports to export all 6 official reports at once in PDF or Excel.',
          },
          {
            lead: 'Offline / Online switch (bottom-left)',
            detail:
              'Keep it on Offline Mode while doing normal DTR work—your data stays safely on your own computer. Switch to Online Mode when emailing DTRs, reading camera photos of DTRs, receiving release note pop-ups, sending developer inquiries, or checking for app updates.',
          },
          {
            lead: 'Day / Dusk & 8 paired color themes',
            detail:
              'Use the quick Day / Dusk toggle at the bottom-left anytime—it keeps your chosen color theme while switching brightness. Open School Settings → Appearance & Theme to pick from 8 themes (Pine Ledger, DepEd Royal, Warm Parchment, Midnight Indigo, Minimal Graphite, Burgundy Archive, Coastal Slate, and Olive Studio), each with its own Day and Dusk mode.',
          },
          {
            lead: 'Contact Developer & Release Notes pop-up',
            detail:
              'Click Contact Developer at the bottom-left to open the floating support box and receive direct replies. When you sign in while online, newly published Release Notes automatically pop up so you stay informed of updates.',
          },
        ],
      },
    ],
    tip: 'Do not worry about saving every time you type—the app automatically saves your work on your computer as you go.',
  },
  {
    id: 'dataset',
    number: '02',
    shortTitle: 'Staff Roster (DataSet)',
    title: 'Adding Your Teachers & Staff (DataSet)',
    summary:
      'Fill out the Excel template with your school staff list, upload it once, and update people anytime.',
    icon: Users,
    targetSection: 'dataset',
    targetLabel: 'Open DataSet',
    keywords: [
      'dataset',
      'excel',
      'xlsx',
      'template',
      'staff',
      'teachers',
      'schedule',
      'flextime',
      'fixed',
      'salary',
      'pera',
      'jhs',
      'shs',
      'ntp',
      'teaching',
      'non-teaching',
      'leave profile',
    ],
    blocks: [
      {
        heading: 'How to Prepare and Upload Your Staff List',
        points: [
          {
            lead: 'Step 1 — Download the blank Excel file',
            detail:
              'Click Employees DataSet Template.xlsx at the top of the screen. Open the downloaded file in Excel.',
          },
          {
            lead: 'Step 2 — Type your employees starting at Row 5',
            detail:
              'Put each person’s Name (LAST, FIRST M.), Employee Number, Position Title, Classification (Teaching or Non-Teaching), Dept. (JHS or SHS), Basic Monthly Salary, DOB, Sex, Civil Status, Solo Parent (Yes/No), Email Address, and Monday–Friday work hours. Both Teaching and Non-Teaching personnel belong to either JHS or SHS so they route to the right payroll and transmittal sheet automatically. Save the Excel file.',
          },
          {
            lead: 'Step 3 — Upload the file into the app',
            detail:
              'Go to HR Overview, Dashboard (Step 01), or DataSet and drag and drop your saved Excel file into the Upload DataSet dropzone (or click Browse). All your staff, schedules, and HR/201 records will appear right away.',
          },
        ],
      },
      {
        heading: 'Work Schedules & Leave Options Made Simple',
        points: [
          {
            lead: 'Individual Teacher Schedules (Read from DataSet)',
            detail:
              'Each employee’s own Monday–Friday AM IN / AM OUT / PM IN / PM OUT hours are read directly from your DataSet Excel file and checked separately per weekday. Blank weekdays are treated as unscheduled days.',
          },
          {
            lead: 'Regular (Fixed) Schedule',
            detail:
              'Any row with explicit work times (for example, 7:00 AM to 4:15 PM) is automatically treated as fixed hours unless marked FLEX or Flextime.',
          },
          {
            lead: 'Flextime Schedule (7:00–9:00 AM arrival)',
            detail:
              'If a staff member is marked FLEX or Flextime, arriving anytime from 7:00 AM to 9:00 AM is NOT late. Their required time-out simply shifts to 9 hours after they arrived (for example, in at 8:15 AM means out at 5:15 PM).',
          },
          {
            lead: 'Classification (Teaching vs. Non-Teaching) & Personal Info',
            detail:
              'Setting Classification to Teaching or Non-Teaching—along with Sex, Civil Status, and optional Solo Parent—automatically determines eligible CSC leave options while Dept. (JHS or SHS) assigns the employee to the right Form 7 and MPWRS sheet.',
          },
          {
            lead: 'Leave / Service Credits (VSC & VL/SL)',
            detail:
              'Encode beginning credit balances directly in DataSet (Edit Employee) or in the optional VSC Credits, VL Credits, SL Credits, Wellness Leave, SPL Credits, and Solo Parent Leave columns of the DataSet Excel template. Per CSC Omnibus Rules on Leave: Teachers track VSC, Wellness Leave (5d/yr), and Solo Parent Leave (7d/yr if entitled); Non-Teaching Personnel track VL, SL, SPL (3d/yr), Wellness Leave (5d/yr), and Solo Parent Leave (7d/yr if entitled).',
          },
        ],
      },
    ],
    tip: 'If a new teacher joins or someone transfers mid-year, you do not have to re-upload the whole Excel file—just click Add Employee or edit their row directly inside DataSet.',
  },
  {
    id: 'import-dtr',
    number: '03',
    shortTitle: 'Import DTR Files',
    title: 'Loading Form 48 & Biometric DTR PDFs',
    summary:
      'Upload DTR PDF files all at once instead of typing daily time-ins and time-outs by hand.',
    icon: FileUp,
    targetSection: 'import-dtr',
    targetLabel: 'Open Import PDF DTRs',
    keywords: [
      'import',
      'pdf',
      'dtr',
      'form 48',
      'biometric',
      'two copies',
      'scan',
      'photo',
      'picture',
      'png',
      'jpg',
      'match',
      'unmatched',
    ],
    blocks: [
      {
        heading: 'Uploading Digital DTR PDFs (Works Without Internet)',
        points: [
          {
            lead: 'Step 1 — Drop all your DTR PDFs at once',
            detail:
              'Open Dashboard (Step 02) or Import PDF DTRs and drag one or many Form 48 / biometric PDF files into the box. If a page has 2 DTR copies side by side, the app automatically reads the left copy cleanly.',
          },
          {
            lead: 'Step 2 — Month & Year are selected automatically',
            detail:
              'The app reads the printed Month and Year from the DTR header (or from the filename such as November 2026 if the header is missing) and switches your view automatically to the uploaded month.',
          },
          {
            lead: 'Step 3 — Only roster employees are loaded',
            detail:
              'Trailing biometric IDs like (3) or (67), MA. vs MARIA, and spaced compound names are matched automatically. Files for people who are not in your DataSet roster are automatically skipped and listed under Disregarded.',
          },
          {
            lead: 'Step 4 — Review the Uploaded DTRs Report',
            detail:
              'Below the upload box on Import PDF DTRs, a full report table lists every uploaded DTR (matched employees, loaded days, skipped files, and any errors) so you can verify your batch right away and jump straight to any worksheet.',
          },
          {
            lead: 'Run uploads in the background',
            detail:
              'While uploading DataSet or DTR files, click Continue in Background (or press Esc) to minimize the window into a compact progress bar at the bottom-right corner. You can switch pages and keep working while the upload finishes—just keep the browser tab open, then click View Summary when it finishes.',
          },
        ],
      },
      {
        heading: 'What If Your DTR Is a Scanned PDF or Camera Photo?',
        points: [
          {
            lead: 'Use Online Mode for scanned PDFs or camera photos',
            detail:
              'Digital PDFs are read directly on your computer even in Offline Mode. If a DTR file is a scanned/image PDF or picture (PNG/JPG) with no selectable text, switch to Online Mode to extract the attendance rows automatically.',
          },
          {
            lead: 'Reliable bulk PDF reading',
            detail:
              'The built-in PDF reader loads once per session and is reused across your entire batch so large uploads stay fast and do not drop mid-way. If a message ever says the app was recently updated, refresh the browser tab (or restart the desktop app) and upload the batch again.',
          },
          {
            lead: 'Double-check before saving',
            detail:
              'Always glance at the preview times shown on screen before clicking Apply Imported DTRs so you can fix any blurry numbers right away. If DTRs were loaded under another month/year, click the quick switch button to jump to that period.',
          },
        ],
      },
    ],
    tip: 'If you accidentally upload a March PDF while April is selected, the app will warn you before saving so months do not get mixed up.',
  },
  {
    id: 'worksheets',
    number: '04',
    shortTitle: 'Check & Edit DTRs',
    title: 'Checking Daily Times, Lates & Leaves',
    summary:
      'Spot red late/undertime alerts quickly, fix missing punches, and mark Official Business, CTO, or CSC leaves.',
    icon: Table2,
    targetSection: 'worksheets',
    targetLabel: 'Open Employee Worksheets',
    keywords: [
      'worksheet',
      'time',
      'edit',
      'late',
      'undertime',
      'absent',
      'leave',
      'ob',
      'cto',
      'wellness',
      'maternity',
      'paternity',
      'vawc',
      'solo parent',
      'undo',
      'fill',
      'red',
      'photo',
      'picture',
      'portrait',
      'email employee',
      'actual dtr',
      'open actual dtr',
      'floating',
      'preview',
      'pop-out',
      'done',
      'cancel',
      'lock',
    ],
    blocks: [
      {
        heading: 'Reading & Fixing a Staff Member’s Monthly Sheet',
        points: [
          {
            lead: 'Open anyone’s DTR sheet',
            detail:
              'Click any employee’s name on the Dashboard or go to Employee Worksheets and pick their name from the list. You can also switch Month & Year right on the worksheet header.',
          },
          {
            lead: 'Add an Employee Photo for quick identification',
            detail:
              'Click the portrait photo placeholder beside the employee’s name to upload their picture (automatically cropped and resized for fast loading). Click the small trash icon on the photo to remove it anytime.',
          },
          {
            lead: 'Watch for red numbers',
            detail:
              'Times shown in red mean the employee arrived late or left early compared to their schedule. Normal on-time entries stay regular color.',
          },
          {
            lead: 'View the Actual Uploaded DTR in a floating box',
            detail:
              'When an employee has an uploaded PDF or image DTR, click Open Actual DTR near the top of their worksheet. A draggable floating preview window pops out so you can inspect the original DTR side-by-side beside the worksheet. Drag the title bar to move it, use Zoom (− / +) or Maximize, click Download to save a copy, or press Esc to close. If you switch to another employee while it is open, the preview automatically follows them.',
          },
          {
            lead: 'Editing rows safely with the per-row Edit button',
            detail:
              'To prevent accidental changes, every workday row is locked as read-only by default. Click the Edit button on the right side of a row to unlock its AM IN, AM OUT, PM IN, PM OUT times, Type dropdown, and Remarks field. Click Done (or press Enter) to keep your changes, or click Cancel (or press Esc) to revert that row back to how it started. The Action column is automatically hidden when printing.',
          },
          {
            lead: 'Adjust table zoom for any monitor or laptop screen',
            detail:
              'Use the Zoom bar above the Daily Time Record grid (−, slider, +, or 75% / 85% / 100% / 115% presets) to shrink or enlarge the worksheet to fit your screen cleanly without horizontal scrolling. Your zoom choice stays saved automatically while printed copies always render at 100%.',
          },
          {
            lead: 'Handy shortcut buttons at the top',
            detail:
              'Click Fill On-Time to auto-fill blank weekdays with their normal hours, Undo to step back if you made a mistake, Email Employee to send only that person’s DTR summary, or Clear to start that person’s month over.',
          },
        ],
      },
      {
        heading: 'Marking Leaves, OB, CTO & Absences',
        points: [
          {
            lead: 'Choose a Day Type',
            detail:
              'Click Edit on a date row first, then use the Type dropdown to mark Regular, OB / Travel, CTO (Compensatory Time Off), Holiday, Leave, or Custom. Click Done when finished or Cancel to discard.',
          },
          {
            lead: 'Pick Paid CSC Leaves',
            detail:
              'If a staff member filed an approved leave (Sick Leave, Vacation Leave, Special Privilege Leave, Wellness Leave, Solo Parent, Maternity, Paternity, etc.), hover or click Leave inside the Type dropdown and select it from the CSC Eligible Leaves menu so it is counted properly with pay.',
          },
          {
            lead: 'Automatic Leave / Service Credits Deduction',
            detail:
              'Every worksheet includes a Leave & Service Credits Status card matching CSC Omnibus Rules on Leave: SL-WP deducts from VSC (Teachers) or SL (Non-Teaching); VL-WP and Forced Leave (FL) deduct from VL (Non-Teaching); Wellness Leave (5d/yr, max 3 consecutive) applies to all staff; SPL (3d/yr) applies to Non-Teaching only; and Solo Parent Leave (7d/yr) appears only when Solo Parent is set to Yes. Balances carry forward automatically across months and update live whenever earlier months are edited (VSC/VL/SL cumulative; WL, SPL, and Solo Parent reset every January 1). Shortfall warnings appear whenever tagged days exceed the available balance.',
          },
        ],
      },
    ],
  },
  {
    id: 'computation',
    number: '05',
    shortTitle: 'How Totals Work',
    title: 'How Lates, Absences & Deductions Are Computed',
    summary:
      'A simple explanation of Days / Hours / Minutes (D/HH/MM), holidays, and school rules.',
    icon: Calculator,
    targetSection: 'settings',
    targetLabel: 'Open Rules & Holidays',
    keywords: [
      'formula',
      'compute',
      'deduction',
      'd/hh/mm',
      'days',
      'hours',
      'minutes',
      '480',
      '22 days',
      'grace period',
      'half-day',
      'holiday',
      'typhoon',
      'suspension',
      'salary',
    ],
    blocks: [
      {
        heading: 'Understanding D/HH/MM in Plain English',
        points: [
          {
            lead: 'What D/HH/MM means',
            detail:
              'DepEd Form 7 counts total lates, undertime, and absences as Days / Hours / Minutes. Every 8 hours (480 minutes) equals 1 full day (1/00/00). For example, 2 hours and 15 minutes late shows as 0/02/15.',
          },
          {
            lead: 'How salary deduction is estimated',
            detail:
              'The app divides the person’s Basic Monthly Salary by 22 working days to get their daily rate, then multiplies by how many days/hours/minutes are deductible.',
          },
        ],
      },
      {
        heading: 'Adding Holidays & Adjusting School Rules',
        points: [
          {
            lead: 'Mark monthly holidays, date ranges & target groups',
            detail:
              'Click Rules & Holidays on the Dashboard (or open School Settings → Rules & Holidays) to auto-fill national holidays or add custom events. Enter a Start Day and an optional End Day (for example, 21 to 29 for a break) to schedule multiple days at once—any existing holidays or events already saved on those dates are automatically preserved and never overridden. Pick who each event Applies To (All Employees, All Teachers Only, All Non-Teaching Personnel, JHS Personnel Only, or SHS Personnel Only), then click Apply Rules in Dashboard to fill blank DTR dates for the selected groups without overriding existing punches, leaves, or entries. Open Event History anytime to review the saved log of changes and applications.',
          },
          {
            lead: 'Change grace period or half-day rules',
            detail:
              'In the same tab, you can set a Late Grace Period (in minutes), choose how Half-Day absences are counted, and pick which weekend days are Rest Days.',
          },
        ],
      },
    ],
  },
  {
    id: 'reports-transmittal',
    number: '06',
    shortTitle: 'Reports & Excel',
    title: 'Creating Form 7, MPWRS & Transmittal Excel Files',
    summary:
      'Review JHS and SHS reports, type reasons or status notes, and download ready-to-print Excel files.',
    icon: FileSpreadsheet,
    targetSection: 'jhs-form7',
    targetLabel: 'Open JHS Form 7',
    keywords: [
      'form 7',
      'mpwrs',
      'transmittal',
      'cause',
      'division action',
      'status note',
      'transferred',
      'resigned',
      'retired',
      'export',
      'excel',
      'csv',
      'reports and exports',
      'leave register',
      'print',
      'hide none',
    ],
    blocks: [
      {
        heading: 'Checking Your Reports Before Exporting',
        points: [
          {
            lead: 'Separate tabs for JHS and SHS',
            detail:
              'Use the left menu to open JHS Form 7, SHS Form 7, JHS-MPWRS, SHS-MPWRS, and Transmittals. The dates of Absences/Leaves ("A") and Lates/Undertime ("T/U") are listed clearly for each person.',
          },
          {
            lead: 'Type Cause, Division Action, School/Assignment & Movement Notes',
            detail:
              'Click directly in the Cause or Division Action columns to type notes (for example, "With Full Pay" or "Sick Leave"). On Transmittals, you can also edit each employee’s School / Assignment inline. You can add special notes like Transferred, Resigned, Retired, or Promoted.',
          },
          {
            lead: 'Optional "Hide NONE" switch',
            detail:
              'On MPWRS, turn on Hide "NONE" if you only want to show staff members who have absences, lates, or remarks.',
          },
        ],
      },
      {
        heading: 'Downloading Your Official Reports (PDF or Excel)',
        points: [
          {
            lead: 'Generate All Reports in one click (PDF or Excel)',
            detail:
              'Click the green Generate All Reports button at the top-right to export all 6 official reports together (JHS/SHS Form 7, JHS/SHS MPWRS, and JHS/SHS Transmittals) while preserving official DepEd formatting. Choose PDF (.pdf) for print-ready exact folio pages, or Excel (.xlsx) for 6 formatted spreadsheet tabs.',
          },
          {
            lead: 'Download one report or full workbook',
            detail:
              'Inside any report page, click its Export Excel button for that single sheet. From the Generate All Reports dropdown, you can also pick Form 7 & MPWRS Only (.xlsx) or Full Workbook + Worksheets (.xlsx).',
          },
        ],
      },
      {
        heading: 'HR Reports & CSV Exports (Admin & School Head)',
        points: [
          {
            lead: 'Open Human Resources → Reports & Exports',
            detail:
              'Both the Admin Portal and School Head Portal include a dedicated Reports & Exports screen. Filter by status, department (JHS, SHS, NTP), or keyword, print a clean summary, or export Excel-safe CSV files for Leave Applications, Authority to Travel, Locator Slips, Personnel & 201 Compliance, IPCRF Rating Archive, Doc Requests & 201 Updates, and Monthly DTR Attendance Summary.',
          },
          {
            lead: 'Quick Export CSV buttons inside Leave, Travel & Locator views',
            detail:
              'Admin users can also click Export CSV directly inside Leave Applications, Authority to Travel, or Locator Slips to download the currently filtered rows in one click.',
          },
        ],
      },
    ],
    tip: 'Every time you export reports from the top-right menu, the app also saves a copy in Report History automatically.',
  },
  {
    id: 'email-dispatch',
    number: '07',
    shortTitle: 'Email DTRs',
    title: 'Sending DTR Copies to Staff via Gmail',
    summary:
      'Email each teacher or staff member their own monthly DTR summary in a few clicks.',
    icon: Mail,
    targetSection: 'dashboard',
    targetLabel: 'Open Dashboard',
    keywords: ['email', 'gmail', 'send', 'online mode', 'teachers', 'staff'],
    blocks: [
      {
        heading: 'How to Send DTR Emails (Batch or Individual)',
        points: [
          {
            lead: 'Step 1 — Make sure staff emails are filled in',
            detail:
              'Staff email addresses are read automatically from your DataSet Excel file (you can also view or edit them inside DataSet).',
          },
          {
            lead: 'Step 2 — Turn on Online Mode',
            detail:
              'Switch the bottom-left toggle from Offline Mode to Online Mode so the app can connect to Gmail.',
          },
          {
            lead: 'Step 3 — Use any school, DepEd, or Gmail account',
            detail:
              'Click Email DTRs on the Dashboard to send to multiple staff, or click Email Employee inside a specific Employee Worksheet to email just that person. The sender email defaults to the email entered during first-time setup and can be changed anytime. Use the optional Include Leave / Service Credits status in email checkbox to choose whether to include VSC (Teachers) or VL/SL (Non-Teaching Personnel) balances in the email body alongside the daily DTR summary, deductions, and official 3-business-day correction notice. Only the employee’s individual DTR (the uploaded source file or Civil Service Form 48 DTR) is attached—administrative reports like Form 7 and MPWRS are never attached to employee emails.',
          },
        ],
      },
    ],
    tip: 'You can sign out of your Gmail account inside the Email DTRs window anytime once you finish sending.',
  },
  {
    id: 'history-sqlite',
    number: '08',
    shortTitle: 'Save & Backups',
    title: 'Saving Monthly History & Backing Up Your Files',
    summary:
      'Keep snapshots of finished months and save a single backup file to move your records to another PC.',
    icon: History,
    targetSection: 'history',
    targetLabel: 'Open Report History',
    keywords: [
      'history',
      'save',
      'backup',
      'restore',
      'database',
      'db',
      'usb',
      'flash drive',
      'new computer',
      'transfer',
    ],
    blocks: [
      {
        heading: 'Using Report History (Monthly Snapshots)',
        points: [
          {
            lead: 'Save a finished month',
            detail:
              'Click Save History at the top-right when a month is complete. This locks in a copy you can reopen anytime under Report History.',
          },
          {
            lead: 'Reopen & restore a previous period safely',
            detail:
              'Click Restore History in the top bar (or open Report History) and select a saved period to restore previous worksheets, Form 7, and MPWRS. Restoring automatically backs up your current unsaved work first and keeps live employee portrait photos intact.',
          },
        ],
      },
      {
        heading: 'Saving a Backup Copy to a Flash Drive or Another PC',
        points: [
          {
            lead: 'Download your single backup file',
            detail:
              'Go to School Settings → Advanced (or Report History) and click Download Database (.db). Save this file to a USB flash drive or Google Drive as your school backup.',
          },
          {
            lead: 'Move your records to a new computer',
            detail:
              'Install the app on the new computer, open School Settings → Advanced, click Restore Database (.db), and pick your backup file. All staff, DTRs, settings, and history will appear immediately.',
          },
        ],
      },
      {
        heading: 'Google Drive Cloud Backup (Recommended for Schools)',
        points: [
          {
            lead: 'Use your school DepEd or personal Google Drive',
            detail:
              'Open School Settings → Advanced → Google Drive Cloud Backup, click Sign in with Google, and click Back Up to Drive. Each school stores compressed backups privately inside its own "DepEd HR Portal Backups" folder — using zero developer cloud quota and requiring no technical setup.',
          },
          {
            lead: 'Strict privacy (app-created files only)',
            detail:
              'The portal can only view, restore, and delete the backup files it creates. It never accesses or modifies any other files inside your Google Drive, and it always asks for your confirmation before restoring or deleting a backup.',
          },
          {
            lead: 'Session & DepEd IT policy notes',
            detail:
              'Browser Drive sign-in stays in memory only and expires after about 1 hour (just sign in again to back up or restore). If a @deped.gov.ph organization admin blocks third-party Drive connections, use Download Database (.db) above and upload the file to Google Drive manually.',
          },
        ],
      },
      {
        heading: 'Free Cloud Backup & Restore (Firebase Firestore)',
        points: [
          {
            lead: 'Keep free Render deployments safe from resets',
            detail:
              'Open School Settings → Advanced → Firebase Firestore Cloud Backup, click Sign in with Google using the authorized owner Google account, and click Back Up Now. Your school database (settings, personnel, DTRs, HR records, memos, calendars, and employee accounts) is compressed and saved securely for free ($0/month free tier).',
          },
          {
            lead: 'Use your school’s own free Firebase project (optional)',
            detail:
              'Schools that want silent 15-minute background auto-backup in their own isolated Firebase project can expand "Use your school’s own free Firebase project (optional)" inside that card, paste their Firebase Web App config (JSON or JS snippet), and publish the provided per-user Firestore Security Rules. Each school gets its own data, login, and free daily quota.',
          },
          {
            lead: 'Turn on Auto-Backup (stays free)',
            detail:
              'Check Auto-Backup (every 15 min when changed) so edits save quietly in the background while signed in with Google. Unchanged data is skipped automatically to save daily free quota (50,000 reads and 40,000 writes per day, resetting midnight Pacific).',
          },
          {
            lead: 'Automatic cleanup keeps it 100% free',
            detail:
              'Every time a new cloud backup finishes saving, older backups are cleaned up automatically so only your 3 newest backups stay stored. This keeps storage tiny and safely inside the $0/month free tier.',
          },
          {
            lead: 'Automatic Restore Prompt after a Render restart',
            detail:
              'If the server starts with an empty database after a free Render restart, a teal notice appears at the top of the Admin Portal offering one-click Check Cloud Backup and Restore Latest Backup.',
          },
          {
            lead: 'Restore manually anytime in two clicks',
            detail:
              'You can also open School Settings → Advanced → Firebase Firestore Cloud Backup, sign in with Google, pick any of your 3 saved backups, and click Restore → Confirm Restore.',
          },
          {
            lead: 'First-time Google Sign-In note on Render',
            detail:
              'If Google Sign-In shows an unauthorized domain message on your hosted website, add your Render domain (for example, human-resource-management-software.onrender.com) inside Firebase Console → Authentication → Settings → Authorized domains, then sign in again.',
          },
        ],
      },
    ],
  },
  {
    id: 'settings-updates',
    number: '09',
    shortTitle: 'Settings & Updates',
    title: 'School Settings & Updating the Software',
    summary:
      'Update your school seal, signatories, password, and check for newer versions of the desktop app.',
    icon: Settings,
    targetSection: 'settings',
    targetLabel: 'Open School Settings',
    keywords: [
      'settings',
      'logo',
      'seal',
      'signatories',
      'principal',
      'psds',
      'hrmo',
      'updates',
      'check for updates',
      'restart',
      'password',
      'theme',
      'appearance',
      'royal',
      'parchment',
      'midnight',
      'graphite',
      'release notes',
    ],
    blocks: [
      {
        heading: 'What Each Tab in School Settings Does',
        points: [
          {
            lead: 'School Profile',
            detail:
              'Set your School Seal/Logo, School Name, Station Code, Region & Division, and default PERA/ACA amount.',
          },
          {
            lead: 'Appearance & Theme',
            detail:
              'Pick from 8 eye-comfort theme families (Pine Ledger, DepEd Royal, Warm Parchment, Midnight Indigo, Minimal Graphite, Burgundy Archive, Coastal Slate, and Olive Studio), each with paired Day and Dusk modes and live preview cards. Your chosen theme applies immediately across the whole workspace.',
          },
          {
            lead: 'Rules & Holidays',
            detail:
              'Add holidays/suspensions and choose late grace periods or half-day computation rules.',
          },
          {
            lead: 'Signatories',
            detail:
              'Type the names and titles of Prepared By, Certified Correct By, Approved By, HRMO, District, and PSDS that appear at the bottom of your Form 7, MPWRS, and Transmittals.',
          },
          {
            lead: 'Security & Advanced',
            detail:
              'Change your password or security questions under Security. Under Advanced, download backups or check for app updates.',
          },
        ],
      },
      {
        heading: 'Updating to a Newer Version (Windows App)',
        points: [
          {
            lead: 'Update inside the app—no need to uninstall',
            detail:
              'Switch to Online Mode, go to School Settings → Advanced, and click Check for Updates. While checking, the status displays "Checking new updates releases". When a newer version is available, the app asks for your confirmation (Download Update) before downloading—once finished, click Restart & Install.',
          },
          {
            lead: 'Release Notes Pop-Up after login',
            detail:
              'When connected online, any newly published release notes pop up automatically after sign-in so you can review what changed or open the update link right away.',
          },
          {
            lead: 'Your school data stays safe',
            detail:
              'Updating only refreshes the program itself—your saved staff list, DTRs, photos, and school settings remain untouched.',
          },
        ],
      },
    ],
  },
  {
    id: 'support',
    number: '10',
    shortTitle: 'Contact & Support',
    title: 'Contact Developer & Support',
    summary:
      'Send feedback, suggestions, or questions directly to the developer and check replies right inside the app.',
    icon: ShieldCheck,
    keywords: [
      'contact developer',
      'support',
      'feedback',
      'suggestion',
      'question',
      'bug report',
      'reply',
      'inbox',
      'help',
    ],
    blocks: [
      {
        heading: 'How to Reach the Developer',
        points: [
          {
            lead: 'Send an inquiry from the sidebar',
            detail:
              'Click Contact Developer at the bottom-left to open the floating support box. Choose a subject category (such as Suggestion, Question, Bug Report, or Licensing), enter your message, and click Send to Developer Inbox while in Online Mode.',
          },
          {
            lead: 'Read direct developer replies inside the app',
            detail:
              'Switch to the My Inquiries tab inside Contact Developer to check replies straight from the developer. When a new reply arrives, a number badge appears on the Contact Developer button.',
          },
          {
            lead: 'Backup email & copy options',
            detail:
              'If you are offline or prefer email, the support box also lets you open your email app, send via Gmail, or copy your formatted message.',
          },
        ],
      },
    ],
    tip: 'Switch to Online Mode before sending an inquiry so your message is delivered straight to the developer inbox.',
  },
  {
    id: 'troubleshooting',
    number: '11',
    shortTitle: 'Common Questions',
    title: 'Quick Answers When Something Looks Wrong',
    summary:
      'Simple fixes for Windows warnings, unmatched names, scanned photos, and starting fresh.',
    icon: HelpCircle,
    keywords: [
      'troubleshoot',
      'help',
      'error',
      'warning',
      'antivirus',
      'smartscreen',
      'run anyway',
      'scanned pdf',
      'unmatched',
      'reset',
      'blank',
      '404',
      'employee portal',
      'live cloud portal',
      'publish',
    ],
    blocks: [
      {
        heading: 'Everyday Fixes',
        points: [
          {
            lead: 'Employee Web Portal link shows "HTTP ERROR 404"',
            detail:
              'Old temporary preview links (starting with ais-pre-...run.app) expire when not published there. Bookmark and share your live Render link instead: https://human-resource-management-software.onrender.com/?portal=employee. You can also print a QR Flyer from Personnel & 201 → Employee Portal Access so staff always scan the right address.',
          },
          {
            lead: 'First visit shows "Waking up your school server…"',
            detail:
              'On free Render hosting, the server pauses when nobody is using it and wakes up on the first visit in about 30–50 seconds. Keep the page open — it finishes loading automatically, and a Retry button appears if it takes longer than 35 seconds.',
          },
          {
            lead: 'Signed out mid-upload or asked to sign up again after publishing large files',
            detail:
              'On free Render hosting (512 MB RAM), a server restart clears temporary files inside the server folder, which asks for first-use admin sign-up again if your credentials are not saved as Render Environment Variables. Large School Memos, Calendars, 201 files, and requests now stream directly to disk storage outside the database so publishing does not spike memory, and signed login sessions stay active across restarts whenever ADMIN_USERNAME and ADMIN_PASSWORD are set in Render → Environment. If using the Desktop App offline/online switch, check School Settings → Desktop Portal Mode if the app briefly falls back to your Local PC workspace.',
          },
          {
            lead: 'A scanned PDF or blurry camera photo was skipped or looks incomplete',
            detail:
              'Digital PDFs (including split-digit timestamps and date-prefixed rows) read instantly offline. For scanned/image-only PDFs or photos, the app runs a free built-in OCR reader that automatically crops two-up side-by-side Form 48 sheets and cleans common scan errors (the very first OCR run downloads the small English reader file once while online, then caches it). Always review rows with unusually high late/undertime using the Open button, and try uploading in smaller batches (or using the web portal with Cloud OCR enabled) if a scan is faint.',
          },
          {
            lead: 'Temporary connection error during a large upload',
            detail:
              'If one file in a large batch hits a temporary error, it is listed under Skipped / Needs Review with the exact reason while the rest of your batch keeps loading — so you only need to re-upload the skipped file.',
          },
          {
            lead: 'A DTR PDF was skipped as "not in roster"',
            detail:
              'Only employees listed in your DataSet roster are loaded. If that person belongs on your roster, check their name spelling or add them in DataSet, then upload their DTR again.',
          },
          {
            lead: 'Windows shows "Windows protected your PC" during install',
            detail:
              'For new school desktop apps, Windows may show this screen the first time you open the installer. Click More info, then click Run anyway to continue installing normally.',
          },
          {
            lead: 'Installing asks for School Name, School ID & Serial Number',
            detail:
              'Before installing the Windows desktop app, connect to the internet and enter your assigned School Name, School ID, and Serial Number (PRG-XXXX-XXXX-XXXX) provided by the software provider. All three must match, and each key works once unless reactivated.',
          },
          {
            lead: 'Want to clear old school name/signatories to set up a different school?',
            detail:
              'Open School Settings and click Reset to School Defaults at the top-right to wipe school details back to blank without deleting any saved DTR entries.',
          },
        ],
      },
    ],
  },
];

function ManualVisualFigure({
  sectionId,
  onZoom,
}: {
  sectionId: string;
  onZoom: (sectionId: string) => void;
}) {
  const spec = MANUAL_VISUAL_SPECS[sectionId];
  const src = useMemo(() => renderManualVisualDataUrl(sectionId), [sectionId]);

  if (!spec || !src) return null;

  return (
    <figure className="mt-5 overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40">
      <div className="relative group">
        <button
          type="button"
          onClick={() => onZoom(sectionId)}
          aria-label={`Enlarge ${spec.figureNumber}`}
          className="block w-full cursor-zoom-in text-left focus:outline-none focus:ring-2 focus:ring-teal-600/40"
        >
          <img
            src={src}
            alt={`${spec.figureNumber}: ${spec.caption}`}
            className="w-full h-auto bg-white object-contain"
          />
          <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm transition-opacity group-hover:border-teal-600 group-hover:text-teal-800">
            <Maximize2 className="h-3 w-3" />
            Click to enlarge
          </span>
        </button>
      </div>

      <figcaption className="border-t border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-3.5 space-y-3">
        <p className="text-xs italic text-[var(--app-ink-muted)]">
          <strong className="not-italic font-semibold text-[var(--app-ink)]">
            {spec.figureNumber}:
          </strong>{' '}
          {spec.caption}
        </p>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {spec.callouts.map((c) => (
            <div
              key={c.num}
              className="flex items-start gap-2 text-xs leading-relaxed text-[var(--app-ink-secondary)]"
            >
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-600 text-[11px] font-bold text-white">
                {c.num}
              </span>
              <span>
                <strong className="font-semibold text-[var(--app-ink)]">
                  {c.label}:
                </strong>{' '}
                {c.desc}
              </span>
            </div>
          ))}
        </div>
      </figcaption>
    </figure>
  );
}

export function UserManualView({
  appVersion = '1.0.2',
  onNavigate,
}: UserManualViewProps) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>('all');
  const [roleTab, setRoleTab] = useState<RoleGuideId>('employee');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [zoomedSectionId, setZoomedSectionId] = useState<string | null>(null);
  const [zoomedGraphicId, setZoomedGraphicId] = useState<string | null>(null);

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    return MANUAL_SECTIONS.filter((sec) => {
      if (!q && selectedId !== 'all' && sec.id !== selectedId) return false;
      if (!q) return true;
      const hay = [
        sec.title,
        sec.shortTitle,
        sec.summary,
        ...sec.keywords,
        ...sec.blocks.flatMap((b) => [
          b.heading,
          ...b.points.map((p) => `${p.lead} ${p.detail}`),
        ]),
        sec.tip || '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [query, selectedId]);

  const handleDownloadPdf = () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    // Yield briefly so the spinner paints before generating the multi-page PDF.
    setTimeout(() => {
      try {
        downloadUserManualPdf(
          MANUAL_SECTIONS,
          appVersion,
          'School Human Resource Management Portal User Guide.pdf'
        );
      } finally {
        setExportingPdf(false);
      }
    }, 40);
  };

  const zoomedSpec = zoomedSectionId ? MANUAL_VISUAL_SPECS[zoomedSectionId] : null;
  const zoomedSrc = zoomedSectionId ? renderManualVisualDataUrl(zoomedSectionId) : null;
  const zoomedGraphic = zoomedGraphicId ? ILLUSTRATED_GUIDES[zoomedGraphicId] : null;
  const activeRole = ROLE_QUICK_STARTS[roleTab];

  return (
    <div className="space-y-6">
      {/* Calm Header Bar */}
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--app-border)] pb-5 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-100/90 text-teal-800 dark:bg-[#1e352d] dark:text-[#7fd4b8]">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold tracking-tight text-[var(--app-ink)]">
                School Human Resource Management Portal
              </h2>
              <span className="font-mono text-xs font-semibold text-teal-700 dark:text-[#7fd4b8]">
                v{appVersion}
              </span>
            </div>
            <p className="mt-1 text-sm text-[var(--app-ink-muted)]">
              Easy picture-by-picture guide for teachers, principals, and school staff — no tech experience needed.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={exportingPdf}
          onClick={handleDownloadPdf}
          className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-[#f3faf7] transition-colors hover:bg-teal-800 disabled:opacity-70 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap shrink-0"
        >
          {exportingPdf ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          {exportingPdf ? 'Preparing PDF...' : 'Download User Guide (PDF)'}
        </button>
      </div>

      {/* Start Here: Pick Your Role (Super Friendly for Beginners) */}
      <div className="rounded-2xl border border-teal-200/80 bg-[var(--app-surface)] p-5 shadow-xs dark:border-teal-900/50">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <div className="text-xs font-bold tracking-wide text-teal-700 uppercase dark:text-[#7fd4b8]">
              Start Here — Who Are You?
            </div>
            <p className="mt-0.5 text-xs text-[var(--app-ink-muted)]">
              Tap your role below to see your only 3 steps to get started.
            </p>
          </div>
          <div className="inline-flex flex-wrap gap-1 rounded-xl bg-[var(--app-surface-muted)] p-1">
            {(['employee', 'school_head', 'admin'] as const).map((r) => {
              const cfg = ROLE_QUICK_STARTS[r];
              const RIcon = cfg.icon;
              const active = roleTab === r;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoleTab(r)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-teal-700 text-white dark:bg-teal-600'
                      : 'text-[var(--app-ink-secondary)] hover:text-[var(--app-ink)]'
                  }`}
                >
                  <RIcon className="h-3.5 w-3.5" />
                  {cfg.label}
                </button>
              );
            })}
          </div>
        </div>

        <p className="mt-3 text-xs font-medium text-[var(--app-ink-secondary)]">
          {activeRole.intro}
        </p>

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          {activeRole.steps.map((step) => (
            <div
              key={step.title}
              className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/55 p-4"
            >
              <div className="text-xs font-bold text-teal-800 dark:text-[#7fd4b8]">
                {step.title}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--app-ink-secondary)]">
                {step.desc}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Visual Picture Cards — At-a-Glance Graphics */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {Object.values(ILLUSTRATED_GUIDES).map((guide) => (
          <figure
            key={guide.id}
            className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]"
          >
            <button
              type="button"
              onClick={() => setZoomedGraphicId(guide.id)}
              className="group relative block w-full cursor-zoom-in bg-[#f8faf8] text-left focus:outline-none focus:ring-2 focus:ring-teal-600/40"
            >
              <img
                src={guide.src}
                alt={guide.title}
                className="aspect-[16/9] w-full object-contain"
              />
              <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm group-hover:border-teal-600 group-hover:text-teal-800">
                <Maximize2 className="h-3 w-3" />
                Enlarge
              </span>
            </button>
            <figcaption className="border-t border-[var(--app-border)] px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--app-ink)]">{guide.title}</span>
                <span className="font-mono text-[10px] font-semibold text-teal-700 dark:text-[#7fd4b8]">
                  {guide.figureNumber}
                </span>
              </div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--app-ink-muted)]">
                {guide.caption}
              </p>
            </figcaption>
          </figure>
        ))}
      </div>

      {/* Quick Workflow Overview */}
      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 sm:p-5">
        <div className="mb-3 flex items-center gap-2 text-xs font-semibold tracking-wide text-[var(--app-ink-muted)] uppercase">
          <Laptop className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
          <span>Your 4 Simple Steps Every Month (Click any step to open it)</span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { step: '1. Add Staff List', desc: 'Fill & upload your Excel template', sec: 'dataset' as DtrAppSection },
            { step: '2. Upload DTR PDFs', desc: 'Drop Form 48 or biometric PDFs', sec: 'import-dtr' as DtrAppSection },
            { step: '3. Check Lates & Leaves', desc: 'Fix red times & pick paid leaves', sec: 'worksheets' as DtrAppSection },
            { step: '4. Save & Export Excel', desc: 'Download Form 7, MPWRS & backup', sec: 'jhs-form7' as DtrAppSection },
          ].map((item) => (
            <button
              key={item.step}
              type="button"
              onClick={() => onNavigate?.(item.sec)}
              className="flex flex-col items-start rounded-lg border border-[var(--app-border)]/80 bg-[var(--app-surface-muted)]/70 px-4 py-3 text-left transition-colors hover:border-teal-600/50 hover:bg-[var(--app-surface)]"
            >
              <span className="text-xs font-semibold text-teal-800 dark:text-[#7fd4b8]">
                {item.step}
              </span>
              <span className="mt-1 text-xs text-[var(--app-ink-secondary)]">
                {item.desc}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Main Two-Column Reader Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[250px_1fr] lg:items-start">
        {/* Sticky Table of Contents + Search */}
        <aside className="space-y-4 lg:sticky lg:top-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--app-ink-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search help topics..."
              className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] py-2.5 pr-8 pl-9 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none dark:focus:border-teal-400"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <nav
            aria-label="Manual chapters"
            className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-2"
          >
            <button
              type="button"
              onClick={() => {
                setSelectedId('all');
                setQuery('');
              }}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-semibold transition-colors ${
                selectedId === 'all' && !query
                  ? 'bg-teal-700 text-white dark:bg-teal-600'
                  : 'text-[var(--app-ink-secondary)] hover:bg-[var(--app-surface-muted)] hover:text-[var(--app-ink)]'
              }`}
            >
              <span>All Topics</span>
              <span className="font-mono text-[11px] opacity-80">
                {MANUAL_SECTIONS.length}
              </span>
            </button>

            <div className="mt-1 space-y-0.5">
              {MANUAL_SECTIONS.map((sec) => {
                const active = selectedId === sec.id && !query;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(sec.id);
                      setQuery('');
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                      active
                        ? 'bg-teal-50 font-semibold text-teal-800 dark:bg-[#193028] dark:text-[#7fd4b8]'
                        : 'text-[var(--app-ink-secondary)] hover:bg-[var(--app-surface-muted)] hover:text-[var(--app-ink)]'
                    }`}
                  >
                    <span className="font-mono text-[11px] font-semibold text-teal-700 dark:text-[#7fd4b8]">
                      {sec.number}
                    </span>
                    <span className="truncate">{sec.shortTitle}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </aside>

        {/* Comfortable Single-Column Reading Pane */}
        <div className="max-w-3xl space-y-5">
          {filteredSections.length === 0 ? (
            <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-10 text-center">
              <Database className="mx-auto h-7 w-7 text-[var(--app-ink-muted)]" />
              <p className="mt-2.5 text-sm font-semibold text-[var(--app-ink)]">
                No topics match &ldquo;{query}&rdquo;
              </p>
              <p className="mt-1 text-xs text-[var(--app-ink-muted)]">
                Try a simpler word like &ldquo;late&rdquo;, &ldquo;PDF&rdquo;, &ldquo;leave&rdquo;, or clear your search.
              </p>
            </div>
          ) : (
            filteredSections.map((sec) => {
              const Icon = sec.icon;
              return (
                <article
                  key={sec.id}
                  className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 sm:p-7"
                >
                  <div className="flex flex-col justify-between gap-3 border-b border-[var(--app-border)]/70 pb-4 sm:flex-row sm:items-start">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-[#1e352d] dark:text-[#7fd4b8]">
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-mono text-[11px] font-bold tracking-wider text-teal-700 uppercase dark:text-[#7fd4b8]">
                          Chapter {sec.number}
                        </div>
                        <h3 className="mt-0.5 text-lg font-semibold tracking-tight text-[var(--app-ink)]">
                          {sec.title}
                        </h3>
                        <p className="mt-1 text-[13.5px] leading-relaxed text-[var(--app-ink-muted)]">
                          {sec.summary}
                        </p>
                      </div>
                    </div>

                    {sec.targetSection && sec.targetLabel && onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate(sec.targetSection!)}
                        className="shrink-0 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3 py-1.5 text-xs font-medium text-[var(--app-ink)] transition-colors hover:border-teal-600/50 hover:bg-[var(--app-surface)] whitespace-nowrap"
                      >
                        {sec.targetLabel} →
                      </button>
                    )}
                  </div>

                  {sec.illustratedGuideId && ILLUSTRATED_GUIDES[sec.illustratedGuideId] && (() => {
                    const guide = ILLUSTRATED_GUIDES[sec.illustratedGuideId!];
                    return (
                      <figure className="mt-5 overflow-hidden rounded-xl border border-[var(--app-border)] bg-[#f8faf8]">
                        <button
                          type="button"
                          onClick={() => setZoomedGraphicId(guide.id)}
                          aria-label={`Enlarge ${guide.figureNumber}`}
                          className="group relative block w-full cursor-zoom-in text-left focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                        >
                          <img
                            src={guide.src}
                            alt={guide.title}
                            className="w-full h-auto object-contain"
                          />
                          <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm group-hover:border-teal-600 group-hover:text-teal-800">
                            <Maximize2 className="h-3 w-3" />
                            Click to enlarge
                          </span>
                        </button>
                        <figcaption className="border-t border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-3.5 space-y-2.5">
                          <p className="text-xs italic text-[var(--app-ink-muted)]">
                            <strong className="not-italic font-semibold text-[var(--app-ink)]">
                              {guide.figureNumber}:
                            </strong>{' '}
                            {guide.caption}
                          </p>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {guide.callouts.map((c) => (
                              <div key={c.num} className="flex items-start gap-2 text-xs text-[var(--app-ink-secondary)]">
                                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-700 text-[11px] font-bold text-white">
                                  {c.num}
                                </span>
                                <span>
                                  <strong className="font-semibold text-[var(--app-ink)]">{c.label}:</strong>{' '}
                                  {c.desc}
                                </span>
                              </div>
                            ))}
                          </div>
                        </figcaption>
                      </figure>
                    );
                  })()}

                  <ManualVisualFigure
                    sectionId={sec.id}
                    onZoom={setZoomedSectionId}
                  />

                  <div className="mt-5 space-y-5">
                    {sec.blocks.map((block) => (
                      <div key={block.heading}>
                        <h4 className="text-sm font-semibold text-[var(--app-ink)]">
                          {block.heading}
                        </h4>
                        <ul className="mt-2.5 space-y-2.5 text-[14px] leading-[1.75] text-[var(--app-ink-secondary)]">
                          {block.points.map((point, idx) => (
                            <li key={idx} className="flex items-start gap-2.5">
                              <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600 dark:bg-[#7fd4b8]" />
                              <span>
                                <strong className="font-semibold text-[var(--app-ink)]">
                                  {point.lead}:
                                </strong>{' '}
                                {point.detail}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>

                  {sec.tip && (
                    <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-teal-200/80 bg-teal-50/70 px-4 py-3 text-[13.5px] leading-relaxed text-teal-950 dark:border-teal-800/80 dark:bg-[#193028]/80 dark:text-[#b7e8d6]">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
                      <span>
                        <strong>Helpful tip:</strong> {sec.tip}
                      </span>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>

      {/* Enlarged Visual Lightbox Modal */}
      {zoomedSpec && zoomedSrc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setZoomedSectionId(null)}
        >
          <div
            className="w-full max-w-5xl overflow-hidden rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 border-b border-[var(--app-border)] px-5 py-3">
              <div className="text-sm font-semibold text-[var(--app-ink)]">
                {zoomedSpec.figureNumber}: {zoomedSpec.caption}
              </div>
              <button
                type="button"
                onClick={() => setZoomedSectionId(null)}
                aria-label="Close preview"
                className="rounded-lg p-1.5 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)] hover:text-[var(--app-ink)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="bg-slate-50 p-3 sm:p-4">
              <img
                src={zoomedSrc}
                alt={`${zoomedSpec.figureNumber}: ${zoomedSpec.caption}`}
                className="w-full h-auto rounded-lg border border-slate-200 bg-white"
              />
            </div>
            <div className="grid grid-cols-1 gap-2 border-t border-[var(--app-border)] px-5 py-3.5 sm:grid-cols-2">
              {zoomedSpec.callouts.map((c) => (
                <div key={c.num} className="flex items-start gap-2 text-xs text-[var(--app-ink-secondary)]">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-600 text-[11px] font-bold text-white">
                    {c.num}
                  </span>
                  <span>
                    <strong className="font-semibold text-[var(--app-ink)]">
                      {c.label}:
                    </strong>{' '}
                    {c.desc}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Enlarged Illustrated Graphic Lightbox */}
      {zoomedGraphic && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setZoomedGraphicId(null)}
        >
          <div
            className="w-full max-w-5xl overflow-hidden rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 border-b border-[var(--app-border)] px-5 py-3">
              <div className="text-sm font-semibold text-[var(--app-ink)]">
                {zoomedGraphic.figureNumber}: {zoomedGraphic.title}
              </div>
              <button
                type="button"
                onClick={() => setZoomedGraphicId(null)}
                aria-label="Close preview"
                className="rounded-lg p-1.5 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)] hover:text-[var(--app-ink)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="bg-[#f8faf8] p-3 sm:p-5">
              <img
                src={zoomedGraphic.src}
                alt={zoomedGraphic.title}
                className="w-full h-auto max-h-[65vh] rounded-lg object-contain mx-auto"
              />
            </div>
            <div className="grid grid-cols-1 gap-2 border-t border-[var(--app-border)] px-5 py-3.5 sm:grid-cols-2">
              {zoomedGraphic.callouts.map((c) => (
                <div key={c.num} className="flex items-start gap-2 text-xs text-[var(--app-ink-secondary)]">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-700 text-[11px] font-bold text-white">
                    {c.num}
                  </span>
                  <span>
                    <strong className="font-semibold text-[var(--app-ink)]">{c.label}:</strong>{' '}
                    {c.desc}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
