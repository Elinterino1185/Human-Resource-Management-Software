import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Award, CheckCircle2, Download, FileText, X } from 'lucide-react';
import type { Hr201Document } from '../../types/hr';
import { formatShortMonthDate, getHr201CategoryLabel } from '../../utils/hrRules';

interface DocumentPdfReaderModalProps {
  doc: Hr201Document | null;
  blobUrl: string | null;
  mimeType: string;
  loadingFile?: boolean;
  onClose: () => void;
  onDownload: (doc: Hr201Document) => void;
  onVerify?: (doc: Hr201Document, status: 'Verified' | 'Needs Renewal') => void;
}

export function DocumentPdfReaderModal({
  doc,
  blobUrl,
  mimeType,
  loadingFile = false,
  onClose,
  onDownload,
  onVerify,
}: DocumentPdfReaderModalProps) {
  useEffect(() => {
    if (!doc) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [doc, onClose]);

  if (!doc) return null;

  const isIpcrf = doc.category === 'ipcrf';
  const Icon = isIpcrf ? Award : FileText;

  return createPortal(
    <div
      className="fixed inset-0 z-[75] flex flex-col bg-slate-950/75 backdrop-blur-[2px] print:hidden"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-slate-900 px-5 py-3 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-700/60 text-teal-100">
            <Icon className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold">{doc.documentTitle}</h3>
            <p className="truncate text-[11px] text-slate-300">
              {getHr201CategoryLabel(doc.category)}
              {doc.documentNumber ? ` · ${doc.documentNumber}` : ''}
              {doc.dateIssued ? ` · Issued ${formatShortMonthDate(doc.dateIssued)}` : ''}
              {doc.fileName ? ` · ${doc.fileName}` : ''}
              {` · ${doc.verificationStatus}`}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {onVerify && doc.verificationStatus !== 'Verified' && (
            <button
              type="button"
              onClick={() => onVerify(doc, 'Verified')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-600 whitespace-nowrap"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Mark Verified
            </button>
          )}
          {doc.hasFile && (
            <button
              type="button"
              onClick={() => onDownload(doc)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-500 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Download
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document viewer"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4 sm:p-6">
        {loadingFile || !blobUrl ? (
          <div className="mx-auto flex h-[60vh] max-w-4xl items-center justify-center rounded-xl bg-slate-900/60 text-sm text-slate-200">
            Loading document preview...
          </div>
        ) : (
          <div className="mx-auto max-w-4xl space-y-3">
            {doc.remarks && (
              <div className="rounded-lg border border-white/15 bg-slate-900/90 px-4 py-2.5 text-xs text-slate-200">
                <span className="font-semibold text-teal-300">Remarks: </span>
                {doc.remarks}
              </div>
            )}
            <div className="rounded-lg bg-white p-2 shadow-2xl">
              {mimeType.startsWith('image/') ? (
                <img
                  src={blobUrl}
                  alt={doc.documentTitle}
                  className="mx-auto max-h-[78vh] w-auto object-contain"
                />
              ) : (
                <iframe
                  src={blobUrl}
                  title={doc.documentTitle}
                  className="h-[78vh] w-full rounded border border-slate-200"
                />
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
