import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  BellRing,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  MapPin,
  Plane,
  X,
  XCircle,
} from 'lucide-react';
import type {
  HrLeaveApplication,
  HrLocatorSlip,
  HrTravelAuthority,
  SchoolHeadPendingItem,
} from '../../types/hr';
import { validateDecisionPayload } from '../../utils/hrRules';

interface SchoolHeadApprovalPopupProps {
  open: boolean;
  items: SchoolHeadPendingItem[];
  activeIndex: number;
  newArrivalNotice: string | null;
  onSelectIndex: (index: number) => void;
  onDecide: (
    item: SchoolHeadPendingItem,
    decision: 'Approved' | 'Disapproved',
    remarks: string
  ) => Promise<void>;
  onInspectOfficialForm: (item: SchoolHeadPendingItem) => void;
  onDismiss: () => void;
}

export function SchoolHeadApprovalPopup({
  open,
  items,
  activeIndex,
  newArrivalNotice,
  onSelectIndex,
  onDecide,
  onInspectOfficialForm,
  onDismiss,
}: SchoolHeadApprovalPopupProps) {
  const [decisionMode, setDecisionMode] = useState<'none' | 'disapprove'>('none');
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const safeIndex = items.length > 0 ? Math.min(Math.max(0, activeIndex), items.length - 1) : 0;
  const activeItem = items[safeIndex] || null;

  useEffect(() => {
    setDecisionMode('none');
    setRemarks('');
    setError(null);
  }, [activeItem?.kind, activeItem?.id, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onDismiss();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onDismiss]);

  if (!open || !activeItem) return null;

  const kindLabel =
    activeItem.kind === 'leave'
      ? 'Leave Application'
      : activeItem.kind === 'travel'
      ? 'Authority to Travel'
      : 'Locator Slip';

  const KindIcon =
    activeItem.kind === 'leave'
      ? CalendarClock
      : activeItem.kind === 'travel'
      ? Plane
      : MapPin;

  const raw = (activeItem.raw || activeItem.rawItem) as
    | HrLeaveApplication
    | HrTravelAuthority
    | HrLocatorSlip
    | undefined;

  const handleApprove = async () => {
    setError(null);
    setBusy(true);
    try {
      await onDecide(activeItem, 'Approved', remarks.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to approve request.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisapproveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const check = validateDecisionPayload('Disapproved', remarks);
    if (!check.ok) {
      setError(check.error || 'Please provide a reason for disapproval.');
      return;
    }
    setBusy(true);
    try {
      await onDecide(activeItem, 'Disapproved', check.remarks || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to disapprove request.');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="school-head-popup-title"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-ink)] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--app-border)] bg-amber-50/80 px-5 py-4 dark:bg-amber-950/35">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-600/15 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
              <BellRing className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="school-head-popup-title"
                className="text-sm font-bold text-[var(--app-ink)]"
              >
                Action Required · {kindLabel}
              </h2>
              <p className="mt-0.5 text-[11px] text-[var(--app-ink-secondary)]">
                Pending request {safeIndex + 1} of {items.length} awaiting School Head decision
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onDismiss}
            aria-label="Close approval popup"
            className="rounded-lg p-1.5 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)] disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* New arrival alert */}
        {newArrivalNotice && (
          <div className="border-b border-teal-200 bg-teal-50/90 px-5 py-2 text-[11px] font-medium text-teal-900 dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-[#9de0c9]">
            {newArrivalNotice}
          </div>
        )}

        {/* Body */}
        <div className="space-y-4 p-5">
          <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/45 p-4 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-[var(--app-ink)]">
                <KindIcon className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
                <span>{activeItem.employeeName}</span>
              </div>
              <span className="font-mono text-[10px] text-[var(--app-ink-muted)]">
                Ref: {activeItem.controlNo}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-[var(--app-ink-muted)]">
              {activeItem.department}
              {activeItem.positionTitle ? ` · ${activeItem.positionTitle}` : ''}
              {activeItem.empNo ? ` · ID ${activeItem.empNo}` : ''}
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 border-t border-[var(--app-border)] pt-3 sm:grid-cols-2">
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--app-ink-muted)]">
                  Request Details
                </div>
                <div className="mt-0.5 font-medium text-[var(--app-ink)]">
                  {activeItem.summary || activeItem.titleLabel || kindLabel}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--app-ink-muted)]">
                  Schedule
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[var(--app-ink)]">
                  {activeItem.dateLabel || activeItem.dateFiled}
                </div>
              </div>
            </div>

            {raw && (
              <div className="mt-2.5 border-t border-[var(--app-border)] pt-2.5 text-[11px] text-[var(--app-ink-secondary)]">
                {activeItem.kind === 'leave' && (
                  <>
                    {(raw as HrLeaveApplication).locationDetail && (
                      <p>
                        <strong className="text-[var(--app-ink)]">Location:</strong>{' '}
                        {(raw as HrLeaveApplication).locationDetail}
                      </p>
                    )}
                    {(raw as HrLeaveApplication).reason && (
                      <p className="mt-0.5">
                        <strong className="text-[var(--app-ink)]">Reason:</strong>{' '}
                        {(raw as HrLeaveApplication).reason}
                      </p>
                    )}
                  </>
                )}
                {activeItem.kind === 'travel' && (
                  <>
                    {(raw as HrTravelAuthority).venue && (
                      <p>
                        <strong className="text-[var(--app-ink)]">Venue:</strong>{' '}
                        {(raw as HrTravelAuthority).venue}
                      </p>
                    )}
                    <p className="mt-0.5">
                      <strong className="text-[var(--app-ink)]">Purpose:</strong>{' '}
                      {(raw as HrTravelAuthority).purpose}
                    </p>
                  </>
                )}
                {activeItem.kind === 'locator' && (
                  <>
                    <p>
                      <strong className="text-[var(--app-ink)]">Type:</strong>{' '}
                      {(raw as HrLocatorSlip).locatorType}
                    </p>
                    <p className="mt-0.5">
                      <strong className="text-[var(--app-ink)]">Purpose:</strong>{' '}
                      {(raw as HrLocatorSlip).purpose}
                    </p>
                  </>
                )}
              </div>
            )}

            <div className="mt-3 flex items-center justify-between border-t border-[var(--app-border)] pt-2.5 text-[11px]">
              <span className="text-[var(--app-ink-muted)]">
                Filed on <span className="font-mono">{activeItem.dateFiled}</span>
              </span>
              <button
                type="button"
                onClick={() => onInspectOfficialForm(activeItem)}
                className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline dark:text-[#7fd4b8]"
              >
                <FileText className="h-3.5 w-3.5" />
                Preview Form
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {decisionMode === 'disapprove' ? (
            <form onSubmit={handleDisapproveSubmit} className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                  Reason for Disapproval *
                </span>
                <textarea
                  rows={3}
                  required
                  autoFocus
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Provide the specific reason why this request is disapproved..."
                  className="w-full rounded-lg border border-rose-300 bg-[var(--app-surface)] px-3 py-2 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-rose-600 focus:outline-none dark:border-rose-800"
                />
              </label>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setDecisionMode('none');
                    setError(null);
                  }}
                  className="rounded-lg border border-[var(--app-border)] px-3.5 py-2 text-xs font-medium text-[var(--app-ink-secondary)] hover:bg-[var(--app-surface-muted)] disabled:opacity-50"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  {busy ? 'Saving...' : 'Confirm Disapprove'}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                  Approver Remarks (optional when approving)
                </span>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Optional note or endorsement instruction..."
                  className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none"
                />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  {items.length > 1 && (
                    <>
                      <button
                        type="button"
                        disabled={busy || safeIndex === 0}
                        onClick={() => onSelectIndex(safeIndex - 1)}
                        className="inline-flex items-center rounded-lg border border-[var(--app-border)] p-2 text-[var(--app-ink-secondary)] hover:bg-[var(--app-surface-muted)] disabled:opacity-40"
                        aria-label="Previous pending request"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busy || safeIndex >= items.length - 1}
                        onClick={() => onSelectIndex(safeIndex + 1)}
                        className="inline-flex items-center rounded-lg border border-[var(--app-border)] p-2 text-[var(--app-ink-secondary)] hover:bg-[var(--app-surface-muted)] disabled:opacity-40"
                        aria-label="Next pending request"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setError(null);
                      setDecisionMode('disapprove');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Disapproved
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApprove()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
                  >
                    <Check className="h-3.5 w-3.5" />
                    {busy ? 'Approving...' : 'Approved'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
