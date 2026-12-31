import { useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  Copy,
  Download,
  FileText,
  Megaphone,
  X,
} from 'lucide-react';
import type { HrSchoolMemoItem } from '../../types/hr';
import { formatShortMonthDate } from '../../utils/hrRules';

interface IssuanceReaderModalProps {
  memo: HrSchoolMemoItem | null;
  blobUrl: string | null;
  mimeType: string;
  loadingFile?: boolean;
  acknowledgedAt?: string;
  acknowledging?: boolean;
  onAcknowledge?: (memo: HrSchoolMemoItem) => void;
  onClose: () => void;
  onDownload: (memo: HrSchoolMemoItem) => void;
}

export function IssuanceReaderModal({
  memo,
  blobUrl,
  mimeType,
  loadingFile = false,
  acknowledgedAt,
  acknowledging = false,
  onAcknowledge,
  onClose,
  onDownload,
}: IssuanceReaderModalProps) {
  const hasText = Boolean(memo?.extractedText?.trim());
  const [viewMode, setViewMode] = useState<'document' | 'text'>(
    memo?.hasFile ? 'document' : 'text'
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!memo) return;
    setViewMode(memo.hasFile ? 'document' : 'text');
    setCopied(false);
  }, [memo]);

  if (!memo) return null;

  const isCalendar = memo.kind === 'calendar';
  const Icon = isCalendar ? Calendar : Megaphone;

  const handleCopyText = async () => {
    const text = memo.extractedText || memo.description || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="fixed inset-0 z-[75] flex flex-col bg-slate-950/75 backdrop-blur-[2px] print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-slate-900 px-5 py-3 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-700/60 text-teal-100">
            <Icon className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold">{memo.title}</h3>
            <p className="truncate text-[11px] text-slate-300">
              {isCalendar ? 'School Calendar' : 'School Memorandum'}
              {memo.memoNumber ? ` · ${memo.memoNumber}` : ''}
              {memo.calendarMonth ? ` · ${memo.calendarMonth}` : ''}
              {memo.series ? ` · s. ${memo.series}` : ''}
              {memo.issuedDate ? ` · ${formatShortMonthDate(memo.issuedDate)}` : ''}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {memo.hasFile && hasText && (
            <div className="flex items-center rounded-lg bg-white/10 p-0.5 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setViewMode('document')}
                className={`rounded-md px-2.5 py-1 transition-colors whitespace-nowrap ${
                  viewMode === 'document'
                    ? 'bg-white text-slate-900'
                    : 'text-slate-200 hover:text-white'
                }`}
              >
                Original File
              </button>
              <button
                type="button"
                onClick={() => setViewMode('text')}
                className={`rounded-md px-2.5 py-1 transition-colors whitespace-nowrap ${
                  viewMode === 'text'
                    ? 'bg-white text-slate-900'
                    : 'text-slate-200 hover:text-white'
                }`}
              >
                Readable Text
              </button>
            </div>
          )}

          {viewMode === 'text' && (memo.extractedText || memo.description) && (
            <button
              type="button"
              onClick={() => void handleCopyText()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/20 whitespace-nowrap"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-teal-300" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy Text'}
            </button>
          )}

          {onAcknowledge && (
            <button
              type="button"
              disabled={acknowledging || Boolean(acknowledgedAt)}
              onClick={() => onAcknowledge(memo)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                acknowledgedAt
                  ? 'border border-teal-400/50 bg-teal-900/60 text-teal-100'
                  : 'border border-white/25 bg-white/10 text-white hover:bg-teal-600'
              }`}
            >
              <Check className="h-3.5 w-3.5" />
              {acknowledgedAt ? 'Read Confirmed' : acknowledging ? 'Saving...' : 'Mark as Read'}
            </button>
          )}

          {memo.hasFile && (
            <button
              type="button"
              onClick={() => onDownload(memo)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-500 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Download
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close reader"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4 sm:p-6">
        {viewMode === 'text' || !memo.hasFile ? (
          <div className="mx-auto max-w-3xl space-y-4 rounded-xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
            <div className="border-b border-slate-200 pb-4 dark:border-slate-700">
              <div className="text-xs font-medium text-teal-700 dark:text-[#7fd4b8]">
                {isCalendar ? 'School Calendar Guidance' : 'School Memorandum Text'}
                {memo.memoNumber ? ` · ${memo.memoNumber}` : ''}
                {memo.calendarMonth ? ` · ${memo.calendarMonth}` : ''}
              </div>
              <h4 className="mt-1 text-lg font-bold">{memo.title}</h4>
              {memo.description && (
                <p className="mt-2 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
                  {memo.description}
                </p>
              )}
            </div>

            {hasText ? (
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                {memo.extractedText}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                <FileText className="mb-2 h-6 w-6 opacity-60" />
                No extracted text is saved for this item yet.
                {memo.hasFile && (
                  <button
                    type="button"
                    onClick={() => setViewMode('document')}
                    className="mt-3 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Open Original File
                  </button>
                )}
              </div>
            )}
          </div>
        ) : loadingFile || !blobUrl ? (
          <div className="mx-auto flex h-[60vh] max-w-4xl items-center justify-center rounded-xl bg-slate-900/60 text-sm text-slate-200">
            Loading original document...
          </div>
        ) : (
          <div className="mx-auto max-w-4xl space-y-3">
            {memo.description && (
              <div className="rounded-lg border border-white/15 bg-slate-900/90 px-4 py-2.5 text-xs text-slate-200">
                <span className="font-semibold text-teal-300">Summary: </span>
                {memo.description}
              </div>
            )}
            <div className="rounded-lg bg-white p-2 shadow-2xl">
              {mimeType.startsWith('image/') ? (
                <img
                  src={blobUrl}
                  alt={memo.title}
                  className="mx-auto max-h-[78vh] w-auto object-contain"
                />
              ) : (
                <iframe
                  src={blobUrl}
                  title={memo.title}
                  className="h-[78vh] w-full rounded border border-slate-200"
                />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
