import React, { useRef, useState } from 'react';
import { CheckCircle2, Loader2, Upload, X } from 'lucide-react';

interface FileDropzoneProps {
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  busy?: boolean;
  busyText?: string;
  title?: string;
  subtitle?: string;
  fileName?: string;
  compact?: boolean;
  icon?: React.ReactNode;
  className?: string;
  onFilesSelected: (files: FileList) => void;
  onClear?: () => void;
}

export function FileDropzone({
  accept,
  multiple = false,
  disabled = false,
  busy = false,
  busyText = 'Processing file...',
  title = 'Drop file here or click to browse',
  subtitle,
  fileName,
  compact = false,
  icon,
  className = '',
  onFilesSelected,
  onClear,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const isDisabled = disabled || busy;

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDisabled) setDragging(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDisabled && !dragging) setDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (isDisabled) return;
    if (e.dataTransfer?.files?.length) {
      onFilesSelected(e.dataTransfer.files);
    }
  };

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative rounded-xl border-2 border-dashed transition-colors ${
        dragging
          ? 'border-teal-600 bg-teal-50/85 dark:border-teal-400 dark:bg-teal-950/45'
          : fileName
          ? 'border-teal-600/45 bg-teal-50/40 dark:border-teal-500/40 dark:bg-[#193028]/50'
          : 'border-[var(--app-border)] bg-[var(--app-surface-muted)]/45 hover:border-teal-600/60 hover:bg-[var(--app-surface-muted)]/80'
      } ${isDisabled ? 'opacity-60' : ''} ${className}`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={isDisabled}
        onChange={(e) => {
          if (e.target.files?.length) {
            onFilesSelected(e.target.files);
          }
          e.target.value = '';
        }}
        className="hidden"
      />

      {fileName && !busy ? (
        <div
          className={`flex items-center justify-between gap-2.5 ${
            compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
          }`}
        >
          <button
            type="button"
            disabled={isDisabled}
            onClick={() => inputRef.current?.click()}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-[var(--app-ink)]">
                {fileName}
              </div>
              <div className="text-[10.5px] text-[var(--app-ink-muted)]">
                Drop a new file or click to replace
              </div>
            </div>
          </button>
          {onClear && (
            <button
              type="button"
              disabled={isDisabled}
              onClick={(e) => {
                e.stopPropagation();
                onClear();
              }}
              aria-label="Remove selected file"
              className="shrink-0 rounded-md p-1 text-[var(--app-ink-muted)] hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-[#311c20] dark:hover:text-[#f0b4ba]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          disabled={isDisabled}
          onClick={() => inputRef.current?.click()}
          className={`flex w-full text-left disabled:cursor-not-allowed ${
            compact
              ? 'items-center justify-between gap-3 px-3.5 py-2.5'
              : 'flex-col items-center justify-center gap-1.5 px-4 py-4 text-center'
          }`}
        >
          {busy ? (
            compact ? (
              <div className="flex items-center gap-2 text-xs font-medium text-teal-800 dark:text-[#7fd4b8]">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                <span>{busyText}</span>
              </div>
            ) : (
              <>
                <Loader2 className="h-5 w-5 animate-spin text-teal-700 dark:text-[#7fd4b8]" />
                <span className="text-xs font-medium text-[var(--app-ink)]">{busyText}</span>
              </>
            )
          ) : compact ? (
            <>
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--app-surface)] text-teal-700 shadow-2xs dark:text-[#7fd4b8]">
                  {icon || <Upload className="h-4 w-4" />}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-[var(--app-ink)]">
                    {dragging ? 'Drop file to upload' : title}
                  </div>
                  {subtitle && (
                    <div className="truncate text-[10.5px] text-[var(--app-ink-muted)]">
                      {subtitle}
                    </div>
                  )}
                </div>
              </div>
              <span className="shrink-0 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--app-ink-secondary)]">
                Browse
              </span>
            </>
          ) : (
            <>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--app-surface)] text-teal-700 shadow-2xs dark:text-[#7fd4b8]">
                {icon || <Upload className="h-4 w-4" />}
              </div>
              <div className="text-xs font-semibold text-[var(--app-ink)]">
                {dragging ? 'Drop file here to upload' : title}
              </div>
              {subtitle && (
                <div className="text-[11px] text-[var(--app-ink-muted)]">{subtitle}</div>
              )}
            </>
          )}
        </button>
      )}
    </div>
  );
}
