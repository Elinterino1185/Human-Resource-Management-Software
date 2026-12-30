/**
 * High-definition, beginner-friendly vector infographic diagrams for the DepEd Payroll & HR User Manual.
 * Hand-crafted with DepEd brand colors, crisp typography, and intuitive step-by-step visual flows.
 */

function encodeSvg(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

export const manualThreeRolesImg: string = encodeSvg(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 630" width="1120" height="630">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f0fdf4" />
      <stop offset="50%" stop-color="#ffffff" />
      <stop offset="100%" stop-color="#f0f9ff" />
    </linearGradient>
    <filter id="shadow" x="-5%" y="-5%" width="110%" height="115%" filterUnits="userSpaceOnUse">
      <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#0f172a" flood-opacity="0.08" />
    </filter>
  </defs>

  <!-- Background -->
  <rect width="1120" height="630" fill="url(#bgGrad)" />
  <rect x="24" y="24" width="1072" height="582" rx="16" fill="none" stroke="#cbd5e1" stroke-width="1.5" stroke-dasharray="6 6" />

  <!-- Title Banner -->
  <rect x="40" y="40" width="1040" height="74" rx="12" fill="#064e3b" />
  <text x="70" y="74" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="800" fill="#ffffff" letter-spacing="0.5">
    VISUAL GUIDE A: THREE DEDICATED PORTALS IN ONE APP
  </text>
  <text x="70" y="98" font-family="system-ui, -apple-system, sans-serif" font-size="14" font-weight="400" fill="#a7f3d0">
    Each school personnel signs into their specific tab with tailored tools, zero confusion, and full data privacy.
  </text>

  <!-- 3 Role Columns -->
  <!-- ROLE 1: TEACHER / EMPLOYEE -->
  <g transform="translate(50, 134)" filter="url(#shadow)">
    <rect width="320" height="450" rx="14" fill="#ffffff" stroke="#93c5fd" stroke-width="2" />
    <path d="M 0 14 Q 0 0 14 0 L 306 0 Q 320 0 320 14 L 320 64 L 0 64 Z" fill="#1e40af" />
    
    <!-- Badge -->
    <rect x="180" y="14" width="126" height="24" rx="12" fill="#dbeafe" />
    <text x="243" y="30" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#1e40af" text-anchor="middle">EMPLOYEE TAB</text>
    
    <!-- Header Text -->
    <text x="20" y="36" font-family="system-ui, sans-serif" font-size="18" font-weight="800" fill="#ffffff">Teacher / Staff</text>
    <text x="20" y="54" font-family="system-ui, sans-serif" font-size="11" font-weight="500" fill="#bfdbfe">Self-Service Portal</text>

    <!-- Icon & Subtitle -->
    <circle cx="44" cy="95" r="20" fill="#eff6ff" stroke="#3b82f6" stroke-width="2" />
    <text x="44" y="101" font-family="system-ui, sans-serif" font-size="18" text-anchor="middle">👤</text>
    <text x="74" y="92" font-family="system-ui, sans-serif" font-size="13" font-weight="700" fill="#1e3a8a">For All School Personnel</text>
    <text x="74" y="108" font-family="system-ui, sans-serif" font-size="11" fill="#64748b">JHS, SHS &amp; Non-Teaching</text>

    <!-- Divider -->
    <line x1="20" y1="126" x2="300" y2="126" stroke="#e2e8f0" stroke-width="1.5" />

    <!-- Features List -->
    <g transform="translate(20, 142)">
      <!-- Item 1 -->
      <rect x="0" y="0" width="280" height="62" rx="8" fill="#f8fafc" stroke="#e2e8f0" />
      <circle cx="20" cy="20" r="10" fill="#3b82f6" />
      <text x="20" y="24" font-family="system-ui, sans-serif" font-size="11" font-weight="bold" fill="#ffffff" text-anchor="middle">1</text>
      <text x="38" y="20" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#0f172a">File CS Form 6 Leave</text>
      <text x="38" y="36" font-family="system-ui, sans-serif" font-size="10.5" fill="#475569">Vacation, Sick, Mandatory, Maternity</text>
      <text x="38" y="50" font-family="system-ui, sans-serif" font-size="9.5" fill="#0284c7" font-weight="600">Auto-checks credits balance</text>

      <!-- Item 2 -->
      <rect x="0" y="72" width="280" height="62" rx="8" fill="#f8fafc" stroke="#e2e8f0" />
      <circle cx="20" cy="92" r="10" fill="#3b82f6" />
      <text x="20" y="96" font-family="system-ui, sans-serif" font-size="11" font-weight="bold" fill="#ffffff" text-anchor="middle">2</text>
      <text x="38" y="92" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#0f172a">Authority to Travel &amp; Locator</text>
      <text x="38" y="108" font-family="system-ui, sans-serif" font-size="10.5" fill="#475569">Official Business, Seminars, DepEd events</text>
      <text x="38" y="122" font-family="system-ui, sans-serif" font-size="9.5" fill="#0284c7" font-weight="600">Sets venue &amp; MOOE fund source</text>

      <!-- Item 3 -->
      <rect x="0" y="144" width="280" height="62" rx="8" fill="#f8fafc" stroke="#e2e8f0" />
      <circle cx="20" cy="164" r="10" fill="#3b82f6" />
      <text x="20" y="168" font-family="system-ui, sans-serif" font-size="11" font-weight="bold" fill="#ffffff" text-anchor="middle">3</text>
      <text x="38" y="164" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#0f172a">Upload 201 File Scans</text>
      <text x="38" y="180" font-family="system-ui, sans-serif" font-size="10.5" fill="#475569">PRC License, Appointment, NOSA, PDS</text>
      <text x="38" y="194" font-family="system-ui, sans-serif" font-size="9.5" fill="#0284c7" font-weight="600">Secured personal records</text>

      <!-- Item 4 -->
      <rect x="0" y="216" width="280" height="62" rx="8" fill="#eff6ff" stroke="#bfdbfe" />
      <circle cx="20" cy="236" r="10" fill="#2563eb" />
      <text x="20" y="240" font-family="system-ui, sans-serif" font-size="11" font-weight="bold" fill="#ffffff" text-anchor="middle">4</text>
      <text x="38" y="236" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#1e3a8a">Print Once Approved</text>
      <text x="38" y="252" font-family="system-ui, sans-serif" font-size="10.5" fill="#334155">Official Tracking lock unlocks for print</text>
      <text x="38" y="266" font-family="system-ui, sans-serif" font-size="9.5" fill="#15803d" font-weight="700">✓ Ready for DepEd signature</text>
    </g>
  </g>

  <!-- ROLE 2: SCHOOL HEAD / PRINCIPAL -->
  <g transform="translate(400, 134)" filter="url(#shadow)">
    <rect width="320" height="450" rx="14" fill="#ffffff" stroke="#f59e0b" stroke-width="2" />
    <path d="M 0 14 Q 0 0 14 0 L 306 0 Q 320 0 320 14 L 320 64 L 0 64 Z" fill="#b45309" />
    
    <!-- Badge -->
    <rect x="160" y="14" width="146" height="24" rx="12" fill="#fef3c7" />
    <text x="233" y="30" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#92400e" text-anchor="middle">SCHOOL HEAD TAB</text>
    
    <!-- Header Text -->
    <text x="20" y="36" font-family="system-ui, sans-serif" font-size="18" font-weight="800" fill="#ffffff">School Head</text>
    <text x="20" y="54" font-family="system-ui, sans-serif" font-size="11" font-weight="500" fill="#fde68a">Principal Approval Center</text>

    <!-- Icon & Subtitle -->
    <circle cx="44" cy="95" r="20" fill="#fffbeb" stroke="#d97706" stroke-width="2" />
    <text x="44" y="101" font-family="system-ui, sans-serif" font-size="18" text-anchor="middle">🏫</text>
    <text x="74" y="92" font-family="system-ui, sans-serif" font-size="13" font-weight="700" fill="#78350f">For School Head / OIC</text>
    <text x="74" y="108" font-family="system-ui, sans-serif" font-size="11" fill="#64748b">Instant Decision Authority</text>

    <!-- Divider -->
    <line x1="20" y1="126" x2="300" y2="126" stroke="#e2e8f0" stroke-width="1.5" />

    <!-- Features List -->
    <g transform="translate(20, 142)">
      <!-- Item 1 -->
      <rect x="0" y="0" width="280" height="62" rx="8" fill="#fffbeb" stroke="#fde68a" />
      <circle cx="20" cy="20" r="10" fill="#d97706" />
      <text x="20" y="24" font-family="system-ui, sans-serif" font-size="11" font-weight="bold" fill="#ffffff" text-anchor="middle">1</text>
      <text x="38" y="20" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#78350f">Instant Pop-Up Notifications</text>
      <text x="38" y="36" font-family="system-ui, sans-serif" font-size="10.5" fill="#475569">Floating alert rings the second staff submit</text>
      <text x="38" y="50" font-family="system-ui, sans-serif" font-size="9.5" fill="#b45309" font-weight="600">🔔 Real-time chime &amp; badge count</text>

      <!-- Item 2 -->
      <rect x="0" y="72" width="280" height="62" rx="8" fill="#f8fafc" stroke="#e2e8f0" />
      <circle cx="20" cy="92" r="10" fill="#d97706" />
      <text x="20" y="96" font-family="system-ui, sans-serif" font-size="11" font-weight="bold" fill="#ffffff" text-anchor="middle">2</text>
      <text x="38" y="92" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#0f172a">Approve / Disapprove Decision</text>
      <text x="38" y="108" font-family="system-ui, sans-serif" font-size="10.5" fill="#475569">1-click approve, or disapprove with reason</text>
      <text x="38" y="122" font-family="system-ui, sans-serif" font-size="9.5" fill="#b45309" font-weight="600">Mandatory remarks if disapproved</text>

      <!-- Item 3 -->
      <rect x="0" y="144" width="280" height="62" rx="8" fill="#f8fafc" stroke="#e2e8f0" />
      <circle cx="20" cy="164" r="10" fill="#d97706" />
      <text x="20" y="168" font-family="system-ui, sans-serif" font-size="11" font-weight="bold" fill="#ffffff" text-anchor="middle">3</text>
      <text x="38" y="164" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#0f172a">Review Complete Attachment</text>
      <text x="38" y="180" font-family="system-ui, sans-serif" font-size="10.5" fill="#475569">Inspect leave reason, memo &amp; itinerary</text>
      <text x="38" y="194" font-family="system-ui, sans-serif" font-size="9.5" fill="#b45309" font-weight="600">Preview official form right on screen</text>

      <!-- Item 4 -->
      <rect x="0" y="216" width="280" height="62" rx="8" fill="#fef2f2" stroke="#fecaca" />
      <circle cx="20" cy="236" r="10" fill="#dc2626" />
      <text x="20" y="240" font-family="system-ui, sans-serif" font-size="11" font-weight="bold" fill="#ffffff" text-anchor="middle">4</text>
      <text x="38" y="236" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#991b1b">Zero Technical Burden</text>
      <text x="38" y="252" font-family="system-ui, sans-serif" font-size="10.5" fill="#475569">No formulas, DTR files or tables to manage</text>
      <text x="38" y="266" font-family="system-ui, sans-serif" font-size="9.5" fill="#15803d" font-weight="700">Clean, big action buttons</text>
    </g>
  </g>

  <!-- ROLE 3: ADMINISTRATIVE OFFICER / HR -->
  <g transform="translate(750, 134)" filter="url(#shadow)">
    <rect width="320" height="450" rx="14" fill="#ffffff" stroke="#10b981" stroke-width="2" />
    <path d="M 0 14 Q 0 0 14 0 L 306 0 Q 320 0 320 14 L 320 64 L 0 64 Z" fill="#065f46" />
    
    <!-- Badge -->
    <rect x="180" y="14" width="126" height="24" rx="12" fill="#d1fae5" />
    <text x="243" y="30" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#065f46" text-anchor="middle">ADMIN TAB</text>
    
    <!-- Header Text -->
    <text x="20" y="36" font-family="system-ui, sans-serif" font-size="18" font-weight="800" fill="#ffffff">Admin Officer</text>
    <text x="20" y="54" font-family="system-ui, sans-serif" font-size="11" font-weight="500" fill="#a7f3d0">HR &amp; Payroll Management</text>

    <!-- Icon & Subtitle -->
    <circle cx="44" cy="95" r="20" fill="#ecfdf5" stroke="#10b981" stroke-width="2" />
    <text x="44" y="101" font-family="system-ui, sans-serif" font-size="18" text-anchor="middle">📋</text>
    <text x="74" y="92" font-family="system-ui, sans-serif" font-size="13" font-weight="700" fill="#064e3b">For AO II / HR Personnel</text>
    <text x="74" y="108" font-family="system-ui, sans-serif" font-size="11" fill="#64748b">School Operations Core</text>

    <!-- Divider -->
    <line x1="20" y1="126" x2="300" y2="126" stroke="#e2e8f0" stroke-width="1.5" />

    <!-- Features List -->
    <g transform="translate(20, 142)">
      <!-- Item 1 -->
      <rect x="0" y="0" width="280" height="62" rx="8" fill="#f8fafc" stroke="#e2e8f0" />
      <circle cx="20" cy="20" r="10" fill="#059669" />
      <text x="20" y="24" font-family="system-ui, sans-serif" font-size="11" font-weight="bold" fill="#ffffff" text-anchor="middle">1</text>
      <text x="38" y="20" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#0f172a">Excel DataSet &amp; Roster</text>
      <text x="38" y="36" font-family="system-ui, sans-serif" font-size="10.5" fill="#475569">Import teachers, salaries, and schedules</text>
      <text x="38" y="50" font-family="system-ui, sans-serif" font-size="9.5" fill="#059669" font-weight="600">Fixed &amp; Flextime working hours</text>

      <!-- Item 2 -->
      <rect x="0" y="72" width="280" height="62" rx="8" fill="#f8fafc" stroke="#e2e8f0" />
      <circle cx="20" cy="92" r="10" fill="#059669" />
      <text x="20" y="96" font-family="system-ui, sans-serif" font-size="11" font-weight="bold" fill="#ffffff" text-anchor="middle">2</text>
      <text x="38" y="92" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#0f172a">Biometrics PDF Parser</text>
      <text x="38" y="108" font-family="system-ui, sans-serif" font-size="10.5" fill="#475569">Drop 50+ DTR PDFs at once (100% offline)</text>
      <text x="38" y="122" font-family="system-ui, sans-serif" font-size="9.5" fill="#059669" font-weight="600">Auto-identifies month and teacher name</text>

      <!-- Item 3 -->
      <rect x="0" y="144" width="280" height="62" rx="8" fill="#f8fafc" stroke="#e2e8f0" />
      <circle cx="20" cy="164" r="10" fill="#059669" />
      <text x="20" y="168" font-family="system-ui, sans-serif" font-size="11" font-weight="bold" fill="#ffffff" text-anchor="middle">3</text>
      <text x="38" y="164" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#0f172a">Form 7 &amp; MPWRS Transmittals</text>
      <text x="38" y="180" font-family="system-ui, sans-serif" font-size="10.5" fill="#475569">Calculates D/HH/MM late &amp; salary deduction</text>
      <text x="38" y="194" font-family="system-ui, sans-serif" font-size="9.5" fill="#059669" font-weight="600">Generates Division-ready Excel workbooks</text>

      <!-- Item 4 -->
      <rect x="0" y="216" width="280" height="62" rx="8" fill="#ecfdf5" stroke="#a7f3d0" />
      <circle cx="20" cy="236" r="10" fill="#047857" />
      <text x="20" y="240" font-family="system-ui, sans-serif" font-size="11" font-weight="bold" fill="#ffffff" text-anchor="middle">4</text>
      <text x="38" y="236" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#064e3b">Print Official Forms &amp; DTR</text>
      <text x="38" y="252" font-family="system-ui, sans-serif" font-size="10.5" fill="#334155">Prints locked approved CS Form 6 &amp; Travel</text>
      <text x="38" y="266" font-family="system-ui, sans-serif" font-size="9.5" fill="#047857" font-weight="700">Official tracking numbers embedded</text>
    </g>
  </g>
</svg>
`);

export const manualApprovalFlowImg: string = encodeSvg(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 630" width="1120" height="630">
  <defs>
    <linearGradient id="flowBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fffbeb" />
      <stop offset="100%" stop-color="#f0fdf4" />
    </linearGradient>
    <filter id="flowShadow" x="-5%" y="-5%" width="110%" height="115%">
      <feDropShadow dx="0" dy="4" stdDeviation="5" flood-color="#0f172a" flood-opacity="0.09" />
    </filter>
  </defs>

  <rect width="1120" height="630" fill="url(#flowBg)" />
  <rect x="24" y="24" width="1072" height="582" rx="16" fill="none" stroke="#e2e8f0" stroke-width="1.5" />

  <!-- Title Banner -->
  <rect x="40" y="40" width="1040" height="74" rx="12" fill="#0f766e" />
  <text x="70" y="74" font-family="system-ui, sans-serif" font-size="22" font-weight="800" fill="#ffffff" letter-spacing="0.5">
    VISUAL GUIDE B: 4-STEP REQUEST &amp; APPROVAL LIFECYCLE
  </text>
  <text x="70" y="98" font-family="system-ui, sans-serif" font-size="14" font-weight="400" fill="#ccfbf1">
    How an application travels from teacher submission to School Head approval and locked printable forms.
  </text>

  <!-- Step 1 -->
  <g transform="translate(50, 150)" filter="url(#flowShadow)">
    <rect width="220" height="380" rx="12" fill="#ffffff" stroke="#93c5fd" stroke-width="2" />
    <path d="M 0 12 Q 0 0 12 0 L 208 0 Q 220 0 220 12 L 220 50 L 0 50 Z" fill="#2563eb" />
    <text x="110" y="32" font-family="system-ui, sans-serif" font-size="14" font-weight="800" fill="#ffffff" text-anchor="middle">STEP 1: SUBMIT</text>
    
    <circle cx="110" cy="95" r="32" fill="#eff6ff" stroke="#3b82f6" stroke-width="2" />
    <text x="110" y="103" font-family="system-ui, sans-serif" font-size="24" text-anchor="middle">📝</text>

    <text x="110" y="150" font-family="system-ui, sans-serif" font-size="15" font-weight="800" fill="#1e3a8a" text-anchor="middle">Teacher Files Online</text>
    
    <g transform="translate(16, 175)">
      <rect width="188" height="36" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="12" y="22" font-family="system-ui, sans-serif" font-size="11" font-weight="600" fill="#334155">• CS Form 6 Leave</text>
      <rect y="44" width="188" height="36" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="12" y="66" font-family="system-ui, sans-serif" font-size="11" font-weight="600" fill="#334155">• Authority to Travel</text>
      <rect y="88" width="188" height="36" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="12" y="110" font-family="system-ui, sans-serif" font-size="11" font-weight="600" fill="#334155">• Official Locator Slip</text>
    </g>

    <rect x="20" y="315" width="180" height="42" rx="8" fill="#fef3c7" stroke="#fcd34d" />
    <text x="110" y="332" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#92400e" text-anchor="middle">STATUS: PENDING</text>
    <text x="110" y="347" font-family="monospace" font-size="10.5" fill="#b45309" text-anchor="middle">REF: REQ-2026-0042</text>
  </g>

  <!-- Arrow 1 to 2 -->
  <g transform="translate(278, 310)">
    <line x1="0" y1="0" x2="32" y2="0" stroke="#0d9488" stroke-width="4" stroke-linecap="round" />
    <polygon points="32,-7 44,0 32,7" fill="#0d9488" />
  </g>

  <!-- Step 2 -->
  <g transform="translate(330, 150)" filter="url(#flowShadow)">
    <rect width="220" height="380" rx="12" fill="#ffffff" stroke="#fcd34d" stroke-width="2" />
    <path d="M 0 12 Q 0 0 12 0 L 208 0 Q 220 0 220 12 L 220 50 L 0 50 Z" fill="#d97706" />
    <text x="110" y="32" font-family="system-ui, sans-serif" font-size="14" font-weight="800" fill="#ffffff" text-anchor="middle">STEP 2: NOTIFY</text>

    <circle cx="110" cy="95" r="32" fill="#fffbeb" stroke="#f59e0b" stroke-width="2" />
    <text x="110" y="103" font-family="system-ui, sans-serif" font-size="24" text-anchor="middle">🔔</text>

    <text x="110" y="150" font-family="system-ui, sans-serif" font-size="15" font-weight="800" fill="#78350f" text-anchor="middle">Instant Floating Alert</text>

    <!-- Floating Pop-up Mockup -->
    <rect x="16" y="170" width="188" height="126" rx="8" fill="#1e293b" />
    <rect x="24" y="178" width="8" height="8" rx="4" fill="#ef4444" />
    <rect x="36" y="178" width="8" height="8" rx="4" fill="#f59e0b" />
    <rect x="48" y="178" width="8" height="8" rx="4" fill="#10b981" />
    <text x="64" y="186" font-family="system-ui, sans-serif" font-size="9" fill="#94a3b8">School Head Alert</text>

    <rect x="24" y="194" width="172" height="92" rx="6" fill="#0f172a" />
    <text x="32" y="210" font-family="system-ui, sans-serif" font-size="10.5" font-weight="700" fill="#fde68a">New Filing Received!</text>
    <text x="32" y="225" font-family="system-ui, sans-serif" font-size="9.5" fill="#cbd5e1">Teacher: Maria Santos</text>
    <text x="32" y="238" font-family="system-ui, sans-serif" font-size="9.5" fill="#cbd5e1">Type: Vacation Leave (3d)</text>
    <text x="32" y="256" font-family="system-ui, sans-serif" font-size="9" fill="#38bdf8">Pop-up appears immediately</text>
    <text x="32" y="268" font-family="system-ui, sans-serif" font-size="8.5" fill="#64748b">No need to refresh screen</text>

    <rect x="20" y="315" width="180" height="42" rx="8" fill="#fffbeb" stroke="#fde68a" />
    <text x="110" y="332" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#b45309" text-anchor="middle">REAL-TIME CHIME</text>
    <text x="110" y="347" font-family="system-ui, sans-serif" font-size="10" fill="#78350f" text-anchor="middle">Principal is alerted live</text>
  </g>

  <!-- Arrow 2 to 3 -->
  <g transform="translate(558, 310)">
    <line x1="0" y1="0" x2="32" y2="0" stroke="#0d9488" stroke-width="4" stroke-linecap="round" />
    <polygon points="32,-7 44,0 32,7" fill="#0d9488" />
  </g>

  <!-- Step 3 -->
  <g transform="translate(610, 150)" filter="url(#flowShadow)">
    <rect width="220" height="380" rx="12" fill="#ffffff" stroke="#c084fc" stroke-width="2" />
    <path d="M 0 12 Q 0 0 12 0 L 208 0 Q 220 0 220 12 L 220 50 L 0 50 Z" fill="#7e22ce" />
    <text x="110" y="32" font-family="system-ui, sans-serif" font-size="14" font-weight="800" fill="#ffffff" text-anchor="middle">STEP 3: DECISION</text>

    <circle cx="110" cy="95" r="32" fill="#faf5ff" stroke="#a855f7" stroke-width="2" />
    <text x="110" y="103" font-family="system-ui, sans-serif" font-size="24" text-anchor="middle">⚖️</text>

    <text x="110" y="150" font-family="system-ui, sans-serif" font-size="15" font-weight="800" fill="#581c87" text-anchor="middle">School Head Action</text>

    <!-- Approve Button -->
    <rect x="18" y="172" width="184" height="46" rx="8" fill="#15803d" />
    <text x="110" y="200" font-family="system-ui, sans-serif" font-size="14" font-weight="800" fill="#ffffff" text-anchor="middle">✓ APPROVED</text>

    <!-- Disapprove Button -->
    <rect x="18" y="228" width="184" height="46" rx="8" fill="#dc2626" />
    <text x="110" y="256" font-family="system-ui, sans-serif" font-size="14" font-weight="800" fill="#ffffff" text-anchor="middle">✗ DISAPPROVED</text>

    <rect x="18" y="284" width="184" height="48" rx="6" fill="#fdf4ff" stroke="#f0abfc" />
    <text x="110" y="302" font-family="system-ui, sans-serif" font-size="10.5" font-weight="700" fill="#701a75" text-anchor="middle">If Disapproved:</text>
    <text x="110" y="318" font-family="system-ui, sans-serif" font-size="9.5" fill="#4a044e" text-anchor="middle">Mandatory Remarks Reason</text>

    <rect x="20" y="342" width="180" height="26" rx="6" fill="#f5f3ff" />
    <text x="110" y="359" font-family="system-ui, sans-serif" font-size="10" font-weight="600" fill="#6b21a8" text-anchor="middle">Staff sees clear reason</text>
  </g>

  <!-- Arrow 3 to 4 -->
  <g transform="translate(838, 310)">
    <line x1="0" y1="0" x2="32" y2="0" stroke="#0d9488" stroke-width="4" stroke-linecap="round" />
    <polygon points="32,-7 44,0 32,7" fill="#0d9488" />
  </g>

  <!-- Step 4 -->
  <g transform="translate(890, 150)" filter="url(#flowShadow)">
    <rect width="180" height="380" rx="12" fill="#ffffff" stroke="#86efac" stroke-width="2" />
    <path d="M 0 12 Q 0 0 12 0 L 168 0 Q 180 0 180 12 L 180 50 L 0 50 Z" fill="#15803d" />
    <text x="90" y="32" font-family="system-ui, sans-serif" font-size="13" font-weight="800" fill="#ffffff" text-anchor="middle">STEP 4: UNLOCK &amp; PRINT</text>

    <circle cx="90" cy="95" r="30" fill="#f0fdf4" stroke="#22c55e" stroke-width="2" />
    <text x="90" y="103" font-family="system-ui, sans-serif" font-size="22" text-anchor="middle">🖨️</text>

    <text x="90" y="146" font-family="system-ui, sans-serif" font-size="13" font-weight="800" fill="#14532d" text-anchor="middle">Official Tracking</text>

    <!-- Tracking Number Badges -->
    <g transform="translate(10, 165)">
      <rect width="160" height="32" rx="6" fill="#ecfdf5" stroke="#6ee7b7" />
      <text x="80" y="20" font-family="monospace" font-size="9.5" font-weight="700" fill="#065f46" text-anchor="middle">303646-AL-2026-001</text>
      <rect y="38" width="160" height="32" rx="6" fill="#ecfdf5" stroke="#6ee7b7" />
      <text x="80" y="58" font-family="monospace" font-size="9.5" font-weight="700" fill="#065f46" text-anchor="middle">303646-AT-2026-001</text>
      <rect y="76" width="160" height="32" rx="6" fill="#ecfdf5" stroke="#6ee7b7" />
      <text x="80" y="96" font-family="monospace" font-size="9.5" font-weight="700" fill="#065f46" text-anchor="middle">303646-LS-2026-001</text>
    </g>

    <!-- Print Button -->
    <rect x="12" y="285" width="156" height="42" rx="8" fill="#047857" />
    <text x="90" y="311" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#ffffff" text-anchor="middle">Print Official Form</text>

    <rect x="12" y="335" width="156" height="30" rx="6" fill="#dcfce7" />
    <text x="90" y="354" font-family="system-ui, sans-serif" font-size="10" font-weight="700" fill="#15803d" text-anchor="middle">✓ Ready for Filing</text>
  </g>
</svg>
`);

export const manualOfficialFormsImg: string = encodeSvg(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 630" width="1120" height="630">
  <defs>
    <linearGradient id="formsBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f8fafc" />
      <stop offset="100%" stop-color="#ecfdf5" />
    </linearGradient>
    <filter id="docShadow" x="-5%" y="-5%" width="110%" height="115%">
      <feDropShadow dx="0" dy="4" stdDeviation="5" flood-color="#0f172a" flood-opacity="0.1" />
    </filter>
  </defs>

  <rect width="1120" height="630" fill="url(#formsBg)" />
  <rect x="24" y="24" width="1072" height="582" rx="16" fill="none" stroke="#cbd5e1" stroke-width="1.5" />

  <!-- Title Banner -->
  <rect x="40" y="40" width="1040" height="74" rx="12" fill="#164e63" />
  <text x="70" y="74" font-family="system-ui, sans-serif" font-size="22" font-weight="800" fill="#ffffff" letter-spacing="0.5">
    VISUAL GUIDE C: THE 3 OFFICIAL DEPED &amp; CSC PRINTABLE FORMS
  </text>
  <text x="70" y="98" font-family="system-ui, sans-serif" font-size="14" font-weight="400" fill="#bae6fd">
    Standard government layouts pre-filled with teacher data, official tracking codes, and signatory blocks.
  </text>

  <!-- FORM 1: CS FORM 6 LEAVE -->
  <g transform="translate(50, 134)" filter="url(#docShadow)">
    <rect width="320" height="450" rx="10" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5" />
    <!-- Header of Sheet -->
    <rect x="0" y="0" width="320" height="44" rx="10" fill="#f1f5f9" />
    <text x="160" y="22" font-family="serif" font-size="11" font-weight="bold" fill="#0f172a" text-anchor="middle">Civil Service Form No. 6 (Revised 2020)</text>
    <text x="160" y="36" font-family="system-ui, sans-serif" font-size="10" font-weight="700" fill="#0284c7" text-anchor="middle">APPLICATION FOR LEAVE</text>

    <!-- Tracking Badge -->
    <rect x="15" y="52" width="290" height="26" rx="6" fill="#e0f2fe" stroke="#7dd3fc" />
    <text x="23" y="69" font-family="system-ui, sans-serif" font-size="9.5" font-weight="700" fill="#0369a1">TRACKING:</text>
    <text x="82" y="69" font-family="monospace" font-size="10.5" font-weight="800" fill="#0284c7">303646-AL-2026-001</text>
    <text x="230" y="69" font-family="system-ui, sans-serif" font-size="9.2" font-weight="700" fill="#059669">● APPROVED</text>

    <!-- Form Content Representation -->
    <g transform="translate(15, 86)">
      <!-- 6. Details of Applicant -->
      <rect width="290" height="52" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="8" y="14" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#334155">1. OFFICE / DEPARTMENT: Junior High School</text>
      <text x="8" y="28" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#334155">2. NAME: SANTOS, MARIA DELA CRUZ</text>
      <text x="8" y="42" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#334155">3. DATE OF FILING: 12/01/2026  4. SALARY: ₱27,000</text>

      <!-- 7. Details of Application -->
      <rect y="58" width="290" height="92" fill="#ffffff" stroke="#e2e8f0" />
      <text x="8" y="72" font-family="system-ui, sans-serif" font-size="9.5" font-weight="bold" fill="#0f172a">6.A TYPE OF LEAVE APPLIED FOR:</text>
      <text x="16" y="88" font-family="system-ui, sans-serif" font-size="9" fill="#059669" font-weight="bold">[ ✓ ] Vacation Leave (Sec. 51, Rule XVI)</text>
      <text x="16" y="102" font-family="system-ui, sans-serif" font-size="9" fill="#64748b">[   ] Mandatory / Forced Leave</text>
      <text x="16" y="116" font-family="system-ui, sans-serif" font-size="9" fill="#64748b">[   ] Sick Leave (Sec. 43, Rule XVI)</text>
      <text x="8" y="136" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#0f172a">6.C NUMBER OF WORKING DAYS: 3 Days</text>

      <!-- 7. Leave Credits Box -->
      <rect y="156" width="290" height="64" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="8" y="170" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#0f172a">7.A CERTIFICATION OF LEAVE CREDITS</text>
      <line x1="8" y1="174" x2="282" y2="174" stroke="#cbd5e1" />
      <text x="12" y="188" font-family="system-ui, sans-serif" font-size="8.5" fill="#475569">Vacation Balance: 15.000  |  Sick Balance: 12.500</text>
      <text x="12" y="202" font-family="system-ui, sans-serif" font-size="8.5" fill="#475569">Certified By: Administrative Officer II / HRMO</text>

      <!-- Signatures -->
      <rect y="226" width="290" height="66" fill="#ecfdf5" stroke="#a7f3d0" />
      <text x="8" y="240" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#065f46">7.B RECOMMENDATION &amp; APPROVAL</text>
      <text x="12" y="256" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#15803d">[ ✓ ] APPROVED for 3 days with pay</text>
      <text x="145" y="278" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#0f172a" text-anchor="middle">JUAN DELA CRUZ, Ed.D.</text>
      <text x="145" y="288" font-family="system-ui, sans-serif" font-size="8" fill="#64748b" text-anchor="middle">Secondary School Principal IV</text>
    </g>

    <!-- Bottom Print Button -->
    <rect x="15" y="405" width="290" height="32" rx="6" fill="#0284c7" />
    <text x="160" y="426" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#ffffff" text-anchor="middle">🖨️ Print CS Form 6 (DepEd)</text>
  </g>

  <!-- FORM 2: AUTHORITY TO TRAVEL -->
  <g transform="translate(400, 134)" filter="url(#docShadow)">
    <rect width="320" height="450" rx="10" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5" />
    <rect x="0" y="0" width="320" height="44" rx="10" fill="#f1f5f9" />
    <text x="160" y="22" font-family="serif" font-size="11" font-weight="bold" fill="#0f172a" text-anchor="middle">DepEd Order No. 043, s. 2022</text>
    <text x="160" y="36" font-family="system-ui, sans-serif" font-size="10" font-weight="700" fill="#0d9488" text-anchor="middle">AUTHORITY TO TRAVEL</text>

    <!-- Tracking Badge -->
    <rect x="15" y="52" width="290" height="26" rx="6" fill="#ccfbf1" stroke="#5eead4" />
    <text x="23" y="69" font-family="system-ui, sans-serif" font-size="9.5" font-weight="700" fill="#0f766e">TRACKING:</text>
    <text x="82" y="69" font-family="monospace" font-size="10.5" font-weight="800" fill="#0f766e">303646-AT-2026-001</text>
    <text x="230" y="69" font-family="system-ui, sans-serif" font-size="9.2" font-weight="700" fill="#059669">● APPROVED</text>

    <!-- Content -->
    <g transform="translate(15, 86)">
      <rect width="290" height="60" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="8" y="16" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#334155">NAME: RAMIL B. ABELLON  |  POSITION: Teacher III</text>
      <text x="8" y="32" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#334155">PERMANENT STATION: DepEd San Jose NHS</text>
      <text x="8" y="48" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#0f766e">TRAVEL TYPE: Official Business (Division Memo)</text>

      <rect y="66" width="290" height="88" fill="#ffffff" stroke="#e2e8f0" />
      <text x="8" y="82" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#0f172a">DESTINATION: Division Office Conference Hall</text>
      <text x="8" y="98" font-family="system-ui, sans-serif" font-size="9" fill="#334155">PERIOD OF TRAVEL: Dec 05 – Dec 06, 2026 (2 Days)</text>
      <text x="8" y="114" font-family="system-ui, sans-serif" font-size="9" fill="#334155">PURPOSE: Attend Mid-Year Curriculum Review</text>
      <text x="8" y="130" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#b45309">FUND SOURCE: School MOOE (₱1,200 Est. Transpo)</text>
      <text x="8" y="146" font-family="system-ui, sans-serif" font-size="8.5" fill="#64748b">MEMO REF: Div. Memo No. 412, s. 2026</text>

      <rect y="160" width="290" height="60" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="8" y="174" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#0f172a">REMARKS / CONDITIONS:</text>
      <text x="8" y="190" font-family="system-ui, sans-serif" font-size="8.5" fill="#475569">• Submit Certificate of Appearance upon return</text>
      <text x="8" y="204" font-family="system-ui, sans-serif" font-size="8.5" fill="#475569">• Expense reimbursement subject to COA rules</text>

      <rect y="226" width="290" height="66" fill="#f0fdfa" stroke="#99f6e4" />
      <text x="8" y="240" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#0f766e">APPROVED BY SCHOOL HEAD:</text>
      <text x="145" y="268" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#0f172a" text-anchor="middle">JUAN DELA CRUZ, Ed.D.</text>
      <text x="145" y="280" font-family="system-ui, sans-serif" font-size="8" fill="#64748b" text-anchor="middle">School Principal IV / Station Head</text>
    </g>

    <rect x="15" y="405" width="290" height="32" rx="6" fill="#0f766e" />
    <text x="160" y="426" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#ffffff" text-anchor="middle">🖨️ Print Travel Authority</text>
  </g>

  <!-- FORM 3: LOCATOR SLIP -->
  <g transform="translate(750, 134)" filter="url(#docShadow)">
    <rect width="320" height="450" rx="10" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5" />
    <rect x="0" y="0" width="320" height="44" rx="10" fill="#f1f5f9" />
    <text x="160" y="22" font-family="serif" font-size="11" font-weight="bold" fill="#0f172a" text-anchor="middle">DepEd Memorandum / CSC MC No. 01</text>
    <text x="160" y="36" font-family="system-ui, sans-serif" font-size="10" font-weight="700" fill="#4f46e5" text-anchor="middle">OFFICIAL LOCATOR SLIP</text>

    <!-- Tracking Badge -->
    <rect x="15" y="52" width="290" height="26" rx="6" fill="#e0e7ff" stroke="#a5b4fc" />
    <text x="23" y="69" font-family="system-ui, sans-serif" font-size="9.5" font-weight="700" fill="#3730a3">TRACKING:</text>
    <text x="82" y="69" font-family="monospace" font-size="10.5" font-weight="800" fill="#4338ca">303646-LS-2026-001</text>
    <text x="230" y="69" font-family="system-ui, sans-serif" font-size="9.2" font-weight="700" fill="#059669">● APPROVED</text>

    <!-- Content -->
    <g transform="translate(15, 86)">
      <rect width="290" height="60" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="8" y="16" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#334155">NAME OF EMPLOYEE: CLERIGO, MARILYN V.</text>
      <text x="8" y="32" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#334155">POSITION: Master Teacher I  |  DEP: Senior High</text>
      <text x="8" y="48" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#4338ca">TYPE: Official Business (OB)</text>

      <rect y="66" width="290" height="88" fill="#ffffff" stroke="#e2e8f0" />
      <text x="8" y="82" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#0f172a">DATE: December 10, 2026</text>
      <text x="8" y="98" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#0f172a">TIME RANGE: 1:00 PM – 4:30 PM (Half-Day PM)</text>
      <text x="8" y="114" font-family="system-ui, sans-serif" font-size="9" fill="#334155">DESTINATION: Municipal Health Center &amp; Post Office</text>
      <text x="8" y="130" font-family="system-ui, sans-serif" font-size="9" fill="#334155">PURPOSE: Submit Student Nutrition Reports</text>
      <text x="8" y="146" font-family="system-ui, sans-serif" font-size="8.5" fill="#15803d" font-weight="600">✓ DTR Effect: Posted to DTR as Authorized OB</text>

      <rect y="160" width="290" height="60" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="8" y="174" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#0f172a">CERTIFICATION OF APPEARANCE:</text>
      <text x="8" y="190" font-family="system-ui, sans-serif" font-size="8.5" fill="#64748b">Contact Person: _________________________</text>
      <text x="8" y="204" font-family="system-ui, sans-serif" font-size="8.5" fill="#64748b">Time In: ______  Time Out: ______ Signature: _____</text>

      <rect y="226" width="290" height="66" fill="#eef2ff" stroke="#c7d2fe" />
      <text x="8" y="240" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#3730a3">APPROVED BY SCHOOL HEAD:</text>
      <text x="145" y="268" font-family="system-ui, sans-serif" font-size="9" font-weight="bold" fill="#0f172a" text-anchor="middle">JUAN DELA CRUZ, Ed.D.</text>
      <text x="145" y="280" font-family="system-ui, sans-serif" font-size="8" fill="#64748b" text-anchor="middle">School Principal IV</text>
    </g>

    <rect x="15" y="405" width="290" height="32" rx="6" fill="#4f46e5" />
    <text x="160" y="426" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#ffffff" text-anchor="middle">🖨️ Print Locator Slip</text>
  </g>
</svg>
`);

export const manualMonthlyDtrImg: string = encodeSvg(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 630" width="1120" height="630">
  <defs>
    <linearGradient id="dtrBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f0fdf4" />
      <stop offset="100%" stop-color="#ffffff" />
    </linearGradient>
    <filter id="boxShadow" x="-5%" y="-5%" width="110%" height="115%">
      <feDropShadow dx="0" dy="4" stdDeviation="5" flood-color="#0f172a" flood-opacity="0.08" />
    </filter>
  </defs>

  <rect width="1120" height="630" fill="url(#dtrBg)" />
  <rect x="24" y="24" width="1072" height="582" rx="16" fill="none" stroke="#cbd5e1" stroke-width="1.5" />

  <!-- Title Banner -->
  <rect x="40" y="40" width="1040" height="74" rx="12" fill="#064e3b" />
  <text x="70" y="74" font-family="system-ui, sans-serif" font-size="22" font-weight="800" fill="#ffffff" letter-spacing="0.5">
    VISUAL GUIDE D: 4 EASY STEPS FOR ADMINISTRATIVE OFFICERS
  </text>
  <text x="70" y="98" font-family="system-ui, sans-serif" font-size="14" font-weight="400" fill="#a7f3d0">
    Monthly DTR &amp; Payroll routine: from roster setup to division transmittal export.
  </text>

  <!-- Step 1 -->
  <g transform="translate(50, 150)" filter="url(#boxShadow)">
    <rect width="220" height="380" rx="12" fill="#ffffff" stroke="#93c5fd" stroke-width="2" />
    <path d="M 0 12 Q 0 0 12 0 L 208 0 Q 220 0 220 12 L 220 54 L 0 54 Z" fill="#1e40af" />
    <text x="110" y="28" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#bfdbfe" text-anchor="middle">STEP 01</text>
    <text x="110" y="46" font-family="system-ui, sans-serif" font-size="14" font-weight="800" fill="#ffffff" text-anchor="middle">STAFF DATASET</text>

    <circle cx="110" cy="100" r="30" fill="#eff6ff" stroke="#3b82f6" stroke-width="2" />
    <text x="110" y="108" font-family="system-ui, sans-serif" font-size="22" text-anchor="middle">📊</text>

    <text x="110" y="152" font-family="system-ui, sans-serif" font-size="14" font-weight="700" fill="#1e3a8a" text-anchor="middle">Excel Staff Roster</text>

    <g transform="translate(16, 172)">
      <rect width="188" height="52" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="10" y="20" font-family="system-ui, sans-serif" font-size="10.5" font-weight="700" fill="#0f172a">1. Download Template</text>
      <text x="10" y="36" font-family="system-ui, sans-serif" font-size="9.5" fill="#64748b">DataSet Template.xlsx</text>

      <rect y="60" width="188" height="52" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="10" y="80" font-family="system-ui, sans-serif" font-size="10.5" font-weight="700" fill="#0f172a">2. Type at Row 5</text>
      <text x="10" y="96" font-family="system-ui, sans-serif" font-size="9.5" fill="#64748b">Name, Emp No, Salary, Hours</text>

      <rect y="120" width="188" height="52" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="10" y="140" font-family="system-ui, sans-serif" font-size="10.5" font-weight="700" fill="#0f172a">3. Upload File</text>
      <text x="10" y="156" font-family="system-ui, sans-serif" font-size="9.5" fill="#64748b">Only needed once or on hire</text>
    </g>

    <rect x="16" y="325" width="188" height="34" rx="6" fill="#dbeafe" />
    <text x="110" y="347" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#1e40af" text-anchor="middle">✓ Roster Ready</text>
  </g>

  <!-- Arrow 1 to 2 -->
  <g transform="translate(278, 320)">
    <line x1="0" y1="0" x2="32" y2="0" stroke="#059669" stroke-width="4" stroke-linecap="round" />
    <polygon points="32,-7 44,0 32,7" fill="#059669" />
  </g>

  <!-- Step 2 -->
  <g transform="translate(330, 150)" filter="url(#boxShadow)">
    <rect width="220" height="380" rx="12" fill="#ffffff" stroke="#cbd5e1" stroke-width="2" />
    <path d="M 0 12 Q 0 0 12 0 L 208 0 Q 220 0 220 12 L 220 54 L 0 54 Z" fill="#0f766e" />
    <text x="110" y="28" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#a7f3d0" text-anchor="middle">STEP 02</text>
    <text x="110" y="46" font-family="system-ui, sans-serif" font-size="14" font-weight="800" fill="#ffffff" text-anchor="middle">IMPORT PDF DTRS</text>

    <circle cx="110" cy="100" r="30" fill="#f0fdfa" stroke="#14b8a6" stroke-width="2" />
    <text x="110" y="108" font-family="system-ui, sans-serif" font-size="22" text-anchor="middle">📥</text>

    <text x="110" y="152" font-family="system-ui, sans-serif" font-size="14" font-weight="700" fill="#115e59" text-anchor="middle">Biometric DTR PDFs</text>

    <g transform="translate(16, 172)">
      <rect width="188" height="52" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="10" y="20" font-family="system-ui, sans-serif" font-size="10.5" font-weight="700" fill="#0f172a">1. Drag &amp; Drop PDFs</text>
      <text x="10" y="36" font-family="system-ui, sans-serif" font-size="9.5" fill="#64748b">Scanned or digital files</text>

      <rect y="60" width="188" height="52" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="10" y="80" font-family="system-ui, sans-serif" font-size="10.5" font-weight="700" fill="#0f172a">2. Auto-Selects Month</text>
      <text x="10" y="96" font-family="system-ui, sans-serif" font-size="9.5" fill="#64748b">Reads month from header</text>

      <rect y="120" width="188" height="52" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="10" y="140" font-family="system-ui, sans-serif" font-size="10.5" font-weight="700" fill="#0f172a">3. Smart Matching</text>
      <text x="10" y="156" font-family="system-ui, sans-serif" font-size="9.5" fill="#64748b">Pairs name with staff list</text>
    </g>

    <rect x="16" y="325" width="188" height="34" rx="6" fill="#ccfbf1" />
    <text x="110" y="347" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#0f766e" text-anchor="middle">✓ Loaded to Sheets</text>
  </g>

  <!-- Arrow 2 to 3 -->
  <g transform="translate(558, 320)">
    <line x1="0" y1="0" x2="32" y2="0" stroke="#059669" stroke-width="4" stroke-linecap="round" />
    <polygon points="32,-7 44,0 32,7" fill="#059669" />
  </g>

  <!-- Step 3 -->
  <g transform="translate(610, 150)" filter="url(#boxShadow)">
    <rect width="220" height="380" rx="12" fill="#ffffff" stroke="#cbd5e1" stroke-width="2" />
    <path d="M 0 12 Q 0 0 12 0 L 208 0 Q 220 0 220 12 L 220 54 L 0 54 Z" fill="#b45309" />
    <text x="110" y="28" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#fde68a" text-anchor="middle">STEP 03</text>
    <text x="110" y="46" font-family="system-ui, sans-serif" font-size="14" font-weight="800" fill="#ffffff" text-anchor="middle">WORKSHEET AUDIT</text>

    <circle cx="110" cy="100" r="30" fill="#fffbeb" stroke="#f59e0b" stroke-width="2" />
    <text x="110" y="108" font-family="system-ui, sans-serif" font-size="22" text-anchor="middle">✏️</text>

    <text x="110" y="152" font-family="system-ui, sans-serif" font-size="14" font-weight="700" fill="#78350f" text-anchor="middle">Review Red Cells</text>

    <g transform="translate(16, 172)">
      <rect width="188" height="52" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="10" y="20" font-family="system-ui, sans-serif" font-size="10.5" font-weight="700" fill="#0f172a">1. Red = Late / Undertime</text>
      <text x="10" y="36" font-family="system-ui, sans-serif" font-size="9.5" fill="#dc2626">Click any box to correct typo</text>

      <rect y="60" width="188" height="52" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="10" y="80" font-family="system-ui, sans-serif" font-size="10.5" font-weight="700" fill="#0f172a">2. CSC Leave Dropdown</text>
      <text x="10" y="96" font-family="system-ui, sans-serif" font-size="9.5" fill="#64748b">Mark VL, SL, OB, CTO</text>

      <rect y="120" width="188" height="52" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="10" y="140" font-family="system-ui, sans-serif" font-size="10.5" font-weight="700" fill="#0f172a">3. Fill From Schedule</text>
      <text x="10" y="156" font-family="system-ui, sans-serif" font-size="9.5" fill="#64748b">Auto-fills regular punches</text>
    </g>

    <rect x="16" y="325" width="188" height="34" rx="6" fill="#fef3c7" />
    <text x="110" y="347" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#92400e" text-anchor="middle">✓ Verified &amp; Audited</text>
  </g>

  <!-- Arrow 3 to 4 -->
  <g transform="translate(838, 320)">
    <line x1="0" y1="0" x2="32" y2="0" stroke="#059669" stroke-width="4" stroke-linecap="round" />
    <polygon points="32,-7 44,0 32,7" fill="#059669" />
  </g>

  <!-- Step 4 -->
  <g transform="translate(890, 150)" filter="url(#boxShadow)">
    <rect width="180" height="380" rx="12" fill="#ffffff" stroke="#86efac" stroke-width="2" />
    <path d="M 0 12 Q 0 0 12 0 L 168 0 Q 180 0 180 12 L 180 54 L 0 54 Z" fill="#15803d" />
    <text x="90" y="28" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#bbf7d0" text-anchor="middle">STEP 04</text>
    <text x="90" y="46" font-family="system-ui, sans-serif" font-size="13" font-weight="800" fill="#ffffff" text-anchor="middle">TRANSMITTALS</text>

    <circle cx="90" cy="100" r="30" fill="#f0fdf4" stroke="#22c55e" stroke-width="2" />
    <text x="90" y="108" font-family="system-ui, sans-serif" font-size="22" text-anchor="middle">📑</text>

    <text x="90" y="152" font-family="system-ui, sans-serif" font-size="13" font-weight="700" fill="#14532d" text-anchor="middle">Official Reports</text>

    <g transform="translate(10, 172)">
      <rect width="160" height="42" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="8" y="18" font-family="system-ui, sans-serif" font-size="10" font-weight="700" fill="#0f172a">• DepEd Form 7</text>
      <text x="8" y="32" font-family="system-ui, sans-serif" font-size="8.5" fill="#64748b">D/HH/MM Deductions</text>

      <rect y="48" width="160" height="42" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="8" y="66" font-family="system-ui, sans-serif" font-size="10" font-weight="700" fill="#0f172a">• MPWRS Report</text>
      <text x="8" y="80" font-family="system-ui, sans-serif" font-size="8.5" fill="#64748b">Absences / Undertime</text>

      <rect y="96" width="160" height="42" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <text x="8" y="114" font-family="system-ui, sans-serif" font-size="10" font-weight="700" fill="#0f172a">• Transmittal Letter</text>
      <text x="8" y="128" font-family="system-ui, sans-serif" font-size="8.5" fill="#64748b">Signed by Principal</text>
    </g>

    <rect x="10" y="325" width="160" height="34" rx="6" fill="#dcfce7" />
    <text x="90" y="347" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#15803d" text-anchor="middle">✓ Export Complete</text>
  </g>
</svg>
`);
