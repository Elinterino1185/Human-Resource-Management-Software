; Clean NSIS installer configuration (antivirus-safe).
; No temporary PowerShell scripts, no ExecutionPolicy Bypass, no external network calls,
; and no custom registry writes happen during installation.
; Single-PC hardware-locked activation is enforced natively inside the Electron app
; using Windows DPAPI (Electron safeStorage) immediately upon launch before the app starts.
