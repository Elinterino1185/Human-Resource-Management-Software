import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, Printer, X } from 'lucide-react';
import { DEPED_SEAL_SRC } from '../../utils/depedSeal';

interface PortalQrModalProps {
  open: boolean;
  onClose: () => void;
  portalUrl: string;
  schoolName: string;
  schoolLogo?: string;
  divisionName?: string;
}

export function PortalQrModal({
  open,
  onClose,
  portalUrl,
  schoolName,
  schoolLogo,
  divisionName,
}: PortalQrModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !portalUrl) return;
    let cancelled = false;
    void QRCode.toDataURL(portalUrl, {
      width: 360,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f3d30',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [open, portalUrl]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(portalUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-[2px] print:static print:inset-auto print:bg-white print:p-0">
      <div className="w-full max-w-md rounded-2xl border border-[var(--app-border)] bg-white p-6 text-slate-900 shadow-2xl print:max-w-none print:rounded-none print:border-0 print:p-10 print:shadow-none">
        {/* Top Action Bar (hidden when printing) */}
        <div className="mb-4 flex items-center justify-between gap-2 print:hidden">
          <h3 className="text-sm font-bold text-slate-900">
            Printable Employee Portal Flyer
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR flyer"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Printable Poster Area */}
        <div className="rounded-xl border-2 border-teal-800/20 bg-gradient-to-b from-teal-50/60 to-white px-6 py-7 text-center print:border-2 print:border-teal-900 print:bg-white print:py-12">
          <img
            src={schoolLogo || DEPED_SEAL_SRC}
            alt="School Seal"
            className="mx-auto h-16 w-16 rounded-full border border-slate-200 bg-white object-contain p-1 print:h-20 print:w-20"
          />
          <p className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-teal-800 print:text-xs">
            {divisionName || 'Department of Education'}
          </p>
          <h2 className="mt-1 text-lg font-extrabold tracking-tight text-slate-900 print:text-2xl">
            {schoolName || 'School HR Management Portal'}
          </h2>
          <p className="mt-1 text-xs font-medium text-teal-900 print:text-sm">
            Employee Self-Service Portal
          </p>

          <div className="mx-auto my-5 inline-flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-3 shadow-sm print:my-7 print:p-4">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="QR code for Employee Self-Service Portal"
                className="h-52 w-52 print:h-64 print:w-64"
              />
            ) : (
              <div className="flex h-52 w-52 items-center justify-center text-xs text-slate-400">
                Generating QR…
              </div>
            )}
          </div>

          <p className="text-xs font-semibold text-slate-800 print:text-sm">
            Scan with your phone camera to open the portal
          </p>
          <p className="mt-1 break-all font-mono text-[10.5px] text-slate-600 print:text-xs">
            {portalUrl}
          </p>

          <div className="mt-5 rounded-lg border border-teal-800/15 bg-white/90 px-4 py-3 text-left text-[11px] text-slate-700 print:mt-7 print:text-xs">
            <div className="font-bold text-teal-900">Quick Steps for Staff:</div>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4">
              <li>Scan the QR code (or type the link above in Chrome / Safari).</li>
              <li>Sign in with your assigned username &amp; password (or Google email).</li>
              <li>View your 201 file, read school memos, or file leave / travel / locator slips.</li>
            </ol>
          </div>
        </div>

        {/* Bottom Buttons (hidden when printing) */}
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2 print:hidden">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-teal-700" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Link Copied' : 'Copy Link'}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <Printer className="h-3.5 w-3.5" />
            Print QR Flyer
          </button>
        </div>
      </div>
    </div>
  );
}
