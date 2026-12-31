import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CheckCircle2,
  Download,
  Eye,
  FileUp,
  Loader2,
  Megaphone,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { FileDropzone } from '../ui/FileDropzone';
import type { HrSchoolMemoItem, HrSchoolMemoKind } from '../../types/hr';
import { formatShortMonthDate, MAX_MEMO_FILE_MB } from '../../utils/hrRules';
import { readIssuanceFile } from '../../utils/issuanceReader';
import {
  createHrSchoolMemo,
  deleteHrSchoolMemo,
  downloadHrMemoFile,
  fetchHrMemoBlobUrl,
  fetchHrMemoReads,
  updateHrSchoolMemo,
} from '../../utils/hrClient';
import { IssuanceReaderModal } from './IssuanceReaderModal';

interface HrSchoolIssuancesViewProps {
  kind: HrSchoolMemoKind;
  items: HrSchoolMemoItem[];
  loading: boolean;
  onCreated: (item: HrSchoolMemoItem) => void;
  onUpdated: (item: HrSchoolMemoItem) => void;
  onDeleted: (id: number) => void;
  onToast: (message: string) => void;
}

interface BulkQueueItem {
  localId: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  rawFile: File | null;
  title: string;
  memoNumber: string;
  series: string;
  calendarMonth: string;
  issuedDate: string;
  description: string;
  extractedText: string;
  readMethod: 'pdf-text' | 'filename';
  pageCount: number;
  status: 'ready' | 'saving' | 'saved' | 'error';
  error?: string;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function HrSchoolIssuancesView({
  kind,
  items,
  loading,
  onCreated,
  onUpdated,
  onDeleted,
  onToast,
}: HrSchoolIssuancesViewProps) {
  const isCalendar = kind === 'calendar';
  const noun = isCalendar ? 'Calendar' : 'Memo';
  const pluralNoun = isCalendar ? 'School Calendars' : 'School Memos';
  const Icon = isCalendar ? Calendar : Megaphone;

  const [search, setSearch] = useState('');
  const [seriesFilter, setSeriesFilter] = useState('All');

  // Single Publish Modal
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishBusy, setPublishBusy] = useState(false);
  const [readingSingle, setReadingSingle] = useState(false);
  const [singleReadStatus, setSingleReadStatus] = useState('');
  const [publishError, setPublishError] = useState<string | null>(null);
  const [form, setForm] = useState<{
    title: string;
    memoNumber: string;
    series: string;
    calendarMonth: string;
    issuedDate: string;
    description: string;
    extractedText: string;
    fileName: string;
    rawFile: File | null;
  }>({
    title: '',
    memoNumber: '',
    series: String(new Date().getFullYear()),
    calendarMonth: '',
    issuedDate: new Date().toISOString().slice(0, 10),
    description: '',
    extractedText: '',
    fileName: '',
    rawFile: null,
  });

  // Bulk Import Modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkReading, setBulkReading] = useState(false);
  const [bulkReadProgress, setBulkReadProgress] = useState('');
  const [bulkUploading, setBulkUploading] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkQueue, setBulkQueue] = useState<BulkQueueItem[]>([]);
  const [bulkPreviewText, setBulkPreviewText] = useState<BulkQueueItem | null>(null);

  // Edit Metadata Modal
  const [editItem, setEditItem] = useState<HrSchoolMemoItem | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    title: '',
    memoNumber: '',
    series: '',
    calendarMonth: '',
    issuedDate: '',
    description: '',
    extractedText: '',
  });

  // Reader Modal
  const [readerMemo, setReaderMemo] = useState<HrSchoolMemoItem | null>(null);
  const [readerBlobUrl, setReaderBlobUrl] = useState<string | null>(null);
  const [readerMimeType, setReaderMimeType] = useState('application/pdf');
  const [readerLoadingFile, setReaderLoadingFile] = useState(false);

  // Read Confirmations
  const [readReceipts, setReadReceipts] = useState<
    { memoId: number; employeeKey: string; employeeName: string; department: string; readAt: string }[]
  >([]);
  const [readsModalMemo, setReadsModalMemo] = useState<HrSchoolMemoItem | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchHrMemoReads()
      .then((rows) => {
        if (!cancelled) setReadReceipts(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [items.length]);

  const readsByMemoId = useMemo(() => {
    const map = new Map<
      number,
      { memoId: number; employeeKey: string; employeeName: string; department: string; readAt: string }[]
    >();
    for (const r of readReceipts) {
      const list = map.get(r.memoId) || [];
      list.push(r);
      map.set(r.memoId, list);
    }
    return map;
  }, [readReceipts]);

  useEffect(() => {
    return () => {
      if (readerBlobUrl) {
        URL.revokeObjectURL(readerBlobUrl);
      }
    };
  }, [readerBlobUrl]);

  const kindItems = useMemo(() => items.filter((m) => m.kind === kind), [items, kind]);

  const seriesOptions = useMemo(() => {
    const s = new Set<string>();
    for (const item of kindItems) {
      if (item.series) s.add(item.series);
    }
    return ['All', ...Array.from(s).sort((a, b) => b.localeCompare(a))];
  }, [kindItems]);

  const latestCalendar = useMemo(
    () => (isCalendar ? kindItems[0] || null : null),
    [isCalendar, kindItems]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return kindItems.filter((item) => {
      if (seriesFilter !== 'All' && item.series !== seriesFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.memoNumber.toLowerCase().includes(q) ||
        item.calendarMonth.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.extractedText || '').toLowerCase().includes(q) ||
        item.fileName.toLowerCase().includes(q)
      );
    });
  }, [kindItems, seriesFilter, search]);

  const openPublishModal = () => {
    setPublishError(null);
    setSingleReadStatus('');
    setForm({
      title: '',
      memoNumber: '',
      series: String(new Date().getFullYear()),
      calendarMonth: '',
      issuedDate: new Date().toISOString().slice(0, 10),
      description: '',
      extractedText: '',
      fileName: '',
      rawFile: null,
    });
    setPublishOpen(true);
  };

  const handleSingleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setPublishError(null);
    setReadingSingle(true);
    setSingleReadStatus('Reading file...');
    try {
      const parsed = await readIssuanceFile(file, kind, {
        onStatus: setSingleReadStatus,
        skipDataUrl: true,
      });
      setForm((prev) => ({
        ...prev,
        fileName: parsed.fileName,
        rawFile: file,
        title: prev.title.trim() ? prev.title : parsed.title,
        memoNumber: prev.memoNumber.trim() ? prev.memoNumber : parsed.memoNumber,
        series: parsed.series || prev.series,
        calendarMonth: prev.calendarMonth.trim()
          ? prev.calendarMonth
          : parsed.calendarMonth,
        issuedDate: parsed.issuedDate || prev.issuedDate,
        description: prev.description.trim() ? prev.description : parsed.description,
        extractedText: parsed.extractedText,
      }));
      setSingleReadStatus(
        parsed.readMethod === 'pdf-text'
          ? `Read ${parsed.extractedText.length.toLocaleString()} characters from ${parsed.pageCount} page(s).`
          : 'Loaded file. No embedded text detected — you can type or paste a summary below.'
      );
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : 'Unable to read selected file.');
      setSingleReadStatus('');
    } finally {
      setReadingSingle(false);
    }
  };

  const handlePublishSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishError(null);
    if (!form.title.trim()) {
      setPublishError('Title is required.');
      return;
    }
    setPublishBusy(true);
    try {
      const created = await createHrSchoolMemo({
        kind,
        title: form.title.trim(),
        memoNumber: form.memoNumber.trim(),
        series: form.series.trim(),
        calendarMonth: form.calendarMonth.trim(),
        issuedDate: form.issuedDate,
        description: form.description.trim(),
        extractedText: form.extractedText.trim(),
        fileName: form.fileName,
        file: form.rawFile,
      });
      onCreated(created);
      setForm((prev) => ({ ...prev, rawFile: null, extractedText: '' }));
      setPublishOpen(false);
      onToast(`Published "${created.title}" to the Employee Portal.`);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : `Unable to publish ${noun.toLowerCase()}.`);
    } finally {
      setPublishBusy(false);
    }
  };

  const handleBulkFilesSelected = async (files: FileList) => {
    setBulkError(null);
    const list = Array.from(files);
    if (!list.length) return;
    setBulkReading(true);
    const errors: string[] = [];
    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      setBulkReadProgress(`Reading ${i + 1} of ${list.length}: ${file.name}`);
      try {
        const parsed = await readIssuanceFile(file, kind, { skipDataUrl: true });
        const queueItem: BulkQueueItem = {
          localId: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
          fileName: parsed.fileName,
          mimeType: parsed.mimeType,
          fileSizeBytes: parsed.fileSizeBytes,
          rawFile: file,
          title: parsed.title,
          memoNumber: parsed.memoNumber,
          series: parsed.series,
          calendarMonth: parsed.calendarMonth,
          issuedDate: parsed.issuedDate,
          description: parsed.description,
          extractedText: parsed.extractedText,
          readMethod: parsed.readMethod,
          pageCount: parsed.pageCount,
          status: 'ready',
        };
        setBulkQueue((prev) => [...prev, queueItem]);
      } catch (err) {
        errors.push(
          err instanceof Error ? err.message : `Could not read "${file.name}".`
        );
      }
    }
    setBulkReadProgress('');
    setBulkReading(false);
    if (errors.length > 0) {
      setBulkError(errors.join(' '));
    }
  };

  const updateBulkRow = (localId: string, patch: Partial<BulkQueueItem>) => {
    setBulkQueue((prev) =>
      prev.map((row) => (row.localId === localId ? { ...row, ...patch } : row))
    );
  };

  const handleBulkImportSubmit = async () => {
    const pending = bulkQueue.filter((q) => q.status === 'ready' || q.status === 'error');
    if (!pending.length) return;
    setBulkUploading(true);
    setBulkError(null);
    let savedCount = 0;
    let failedCount = 0;

    for (const row of pending) {
      if (!row.title.trim()) {
        updateBulkRow(row.localId, { status: 'error', error: 'Title is required.' });
        failedCount++;
        continue;
      }
      updateBulkRow(row.localId, { status: 'saving', error: undefined });
      try {
        const created = await createHrSchoolMemo({
          kind,
          title: row.title.trim(),
          memoNumber: row.memoNumber.trim(),
          series: row.series.trim(),
          calendarMonth: row.calendarMonth.trim(),
          issuedDate: row.issuedDate,
          description: row.description.trim(),
          extractedText: row.extractedText.trim(),
          fileName: row.fileName,
          file: row.rawFile,
        });
        onCreated(created);
        updateBulkRow(row.localId, { status: 'saved', rawFile: null, extractedText: '' });
        savedCount++;
      } catch (err) {
        updateBulkRow(row.localId, {
          status: 'error',
          error: err instanceof Error ? err.message : 'Upload failed.',
        });
        failedCount++;
      }
    }

    setBulkUploading(false);
    if (savedCount > 0) {
      onToast(
        `Published ${savedCount} ${isCalendar ? 'calendar' : 'memo'}${savedCount === 1 ? '' : 's'} to the Employee Portal.`
      );
    }
    if (failedCount === 0 && savedCount > 0) {
      setBulkQueue([]);
      setBulkOpen(false);
    }
  };

  const openReader = async (memo: HrSchoolMemoItem) => {
    setReaderMemo(memo);
    if (readerBlobUrl) {
      URL.revokeObjectURL(readerBlobUrl);
      setReaderBlobUrl(null);
    }
    if (!memo.hasFile) {
      setReaderLoadingFile(false);
      return;
    }
    setReaderLoadingFile(true);
    try {
      const res = await fetchHrMemoBlobUrl(memo.id);
      setReaderBlobUrl(res.url);
      setReaderMimeType(res.mimeType);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load file preview.');
    } finally {
      setReaderLoadingFile(false);
    }
  };

  const closeReader = () => {
    if (readerBlobUrl) {
      URL.revokeObjectURL(readerBlobUrl);
      setReaderBlobUrl(null);
    }
    setReaderMemo(null);
  };

  const openEditModal = (memo: HrSchoolMemoItem) => {
    setEditError(null);
    setEditItem(memo);
    setEditForm({
      title: memo.title,
      memoNumber: memo.memoNumber,
      series: memo.series,
      calendarMonth: memo.calendarMonth,
      issuedDate: memo.issuedDate,
      description: memo.description,
      extractedText: memo.extractedText || '',
    });
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItem) return;
    setEditError(null);
    if (!editForm.title.trim()) {
      setEditError('Title is required.');
      return;
    }
    setEditBusy(true);
    try {
      const updated = await updateHrSchoolMemo(editItem.id, {
        title: editForm.title.trim(),
        memoNumber: editForm.memoNumber.trim(),
        series: editForm.series.trim(),
        calendarMonth: editForm.calendarMonth.trim(),
        issuedDate: editForm.issuedDate,
        description: editForm.description.trim(),
        extractedText: editForm.extractedText.trim(),
      });
      onUpdated(updated);
      setEditItem(null);
      onToast(`Updated "${updated.title}".`);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to save changes.');
    } finally {
      setEditBusy(false);
    }
  };

  const handleDelete = async (memo: HrSchoolMemoItem) => {
    try {
      await deleteHrSchoolMemo(memo.id);
      onDeleted(memo.id);
      onToast(`Removed "${memo.title}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : `Unable to delete ${noun.toLowerCase()}.`);
    }
  };

  const readyToImportCount = bulkQueue.filter(
    (q) => q.status === 'ready' || q.status === 'error'
  ).length;

  return (
    <div className="space-y-6">
      {/* Header Band */}
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--app-border)] pb-5 sm:flex-row sm:items-end">
        <div>
          <div className="text-xs font-medium text-[var(--app-ink-muted)]">
            Human Resources · Employee Guidance
          </div>
          <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--app-ink)]">
            {pluralNoun}
          </h2>
          <p className="mt-1 text-sm text-[var(--app-ink-secondary)]">
            {isCalendar
              ? 'Publish monthly school calendars and schedules of activities. Bulk-import files, read their text, and share them with employees.'
              : 'Publish official school memoranda and circulars. Bulk-import PDFs or images, auto-read their contents, and share them with employees.'}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setBulkError(null);
              setBulkOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/50 whitespace-nowrap"
          >
            <FileUp className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
            Bulk Import
          </button>
          <button
            type="button"
            onClick={openPublishModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Publish {noun}
          </button>
        </div>
      </div>

      {/* Latest Calendar Highlight */}
      {isCalendar && latestCalendar && (
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-teal-700/25 bg-teal-50/50 p-5 dark:border-teal-500/30 dark:bg-teal-950/30 sm:flex-row sm:items-center">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-800 dark:text-[#7fd4b8]">
              <Calendar className="h-3.5 w-3.5" />
              Latest Active Calendar
              {latestCalendar.calendarMonth ? ` · ${latestCalendar.calendarMonth}` : ''}
            </div>
            <h3 className="truncate text-base font-bold text-[var(--app-ink)]">
              {latestCalendar.title}
            </h3>
            {latestCalendar.description && (
              <p className="line-clamp-2 text-xs text-[var(--app-ink-secondary)]">
                {latestCalendar.description}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void openReader(latestCalendar)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold hover:border-teal-600/50 whitespace-nowrap"
            >
              <BookOpen className="h-3.5 w-3.5" />
              Read
            </button>
            {latestCalendar.hasFile && (
              <button
                type="button"
                onClick={() =>
                  void downloadHrMemoFile(latestCalendar.id, latestCalendar.fileName)
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </button>
            )}
          </div>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--app-ink-muted)]">
          <span className="font-mono font-semibold text-[var(--app-ink)] tabular-nums">
            {filteredItems.length}
          </span>
          <span>
            {filteredItems.length === 1 ? noun.toLowerCase() : `${noun.toLowerCase()}s`} shown
          </span>
          <span aria-hidden="true">·</span>
          <span>Visible in Employee Portal for staff guidance</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by series or year"
            value={seriesFilter}
            onChange={(e) => setSeriesFilter(e.target.value)}
            className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
          >
            {seriesOptions.map((s) => (
              <option key={s} value={s}>
                {s === 'All' ? 'All Years / Series' : `Series ${s}`}
              </option>
            ))}
          </select>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-ink-muted)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${noun.toLowerCase()}s or content...`}
              className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 pr-3 pl-8 text-xs focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Main List Table */}
      <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
        {loading ? (
          <div className="p-6 text-xs text-[var(--app-ink-muted)]">
            Loading {pluralNoun.toLowerCase()}...
          </div>
        ) : !filteredItems.length ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold">
              No {pluralNoun.toLowerCase()} published yet
            </p>
            <p className="mt-1 text-xs text-[var(--app-ink-muted)]">
              Upload a single {noun.toLowerCase()} or use Bulk Import to read multiple PDFs/images and share them with employees.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setBulkError(null);
                  setBulkOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold hover:border-teal-600/50"
              >
                <FileUp className="h-3.5 w-3.5" />
                Bulk Import
              </button>
              <button
                type="button"
                onClick={openPublishModal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
              >
                <Plus className="h-3.5 w-3.5" />
                Publish {noun}
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">
                    {isCalendar ? 'Month / Ref' : 'Memo No. / Series'}
                  </th>
                  <th className="px-4 py-2.5 font-medium">Title &amp; Guidance Summary</th>
                  <th className="px-4 py-2.5 font-medium">Issued Date</th>
                  {!isCalendar && (
                    <th className="px-4 py-2.5 font-medium">Read Confirmations</th>
                  )}
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border)]">
                {filteredItems.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--app-surface-muted)]/40">
                    <td className="px-4 py-3 tabular-nums">
                      <div className="flex items-center gap-1.5 font-mono font-semibold">
                        <Icon className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
                        {isCalendar
                          ? item.calendarMonth || item.memoNumber || 'Calendar'
                          : item.memoNumber || 'Memo'}
                      </div>
                      <div className="text-[11px] text-[var(--app-ink-muted)]">
                        {item.series ? `s. ${item.series}` : '—'}
                        {item.fileSizeBytes > 0 ? ` · ${formatBytes(item.fileSizeBytes)}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[var(--app-ink)]">{item.title}</div>
                      {item.description && (
                        <div className="mt-0.5 line-clamp-2 text-[11px] text-[var(--app-ink-muted)]">
                          {item.description}
                        </div>
                      )}
                      {item.extractedText && (
                        <div className="mt-0.5 text-[10.5px] text-teal-700 dark:text-[#7fd4b8]">
                          Text extracted · {item.extractedText.length.toLocaleString()} chars searchable
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                      {formatShortMonthDate(item.issuedDate)}
                    </td>
                    {!isCalendar && (
                      <td className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setReadsModalMemo(item)}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium hover:border-teal-600/50 tabular-nums"
                        >
                          <CheckCircle2 className="h-3 w-3 text-teal-700 dark:text-[#7fd4b8]" />
                          {(readsByMemoId.get(item.id) || []).length} acknowledged
                        </button>
                      </td>
                    )}
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openReader(item)}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--app-border)] px-2.5 py-1 text-[11px] font-medium hover:border-teal-600/50"
                        >
                          <Eye className="h-3 w-3" />
                          Read
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          aria-label={`Edit ${item.title}`}
                          className="rounded-md border border-[var(--app-border)] p-1 hover:border-teal-600/50"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        {item.hasFile && (
                          <button
                            type="button"
                            onClick={() => void downloadHrMemoFile(item.id, item.fileName)}
                            aria-label={`Download ${item.title}`}
                            className="rounded-md border border-[var(--app-border)] p-1 hover:border-teal-600/50"
                          >
                            <Download className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDelete(item)}
                          aria-label={`Delete ${item.title}`}
                          className="rounded-md border border-[var(--app-border)] p-1 text-rose-700 hover:border-rose-400 dark:text-rose-300"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Single Publish Modal */}
      {publishOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handlePublishSubmit}
            className="w-full max-w-2xl rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold">Publish {isCalendar ? 'School Calendar' : 'School Memorandum'}</h3>
              <button
                type="button"
                onClick={() => setPublishOpen(false)}
                aria-label="Close"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[75vh] space-y-3 overflow-y-auto p-5">
              {publishError && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {publishError}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                    File Attachment (PDF or Image · max {MAX_MEMO_FILE_MB} MB)
                  </span>
                </div>
                <FileDropzone
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  busy={readingSingle}
                  busyText={singleReadStatus || 'Reading document...'}
                  title="Drop PDF or image here — we will auto-read its text and metadata"
                  subtitle={`PDF, JPG, PNG, or WebP up to ${MAX_MEMO_FILE_MB} MB`}
                  fileName={form.fileName}
                  onFilesSelected={(files) => void handleSingleFileSelected(files[0])}
                  onClear={() => {
                    setForm((prev) => ({
                      ...prev,
                      fileName: '',
                      rawFile: null,
                    }));
                    setSingleReadStatus('');
                  }}
                />
                {singleReadStatus && !readingSingle && (
                  <div className="text-[11px] text-teal-700 dark:text-[#7fd4b8]">
                    {singleReadStatus}
                  </div>
                )}
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Title *</span>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className={inputCls}
                  placeholder={
                    isCalendar
                      ? 'e.g. Monthly School Calendar — January 2027'
                      : 'e.g. School Memorandum No. 042 — INSET Schedule'
                  }
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                    {isCalendar ? 'Calendar Month / SY' : 'Memo Number'}
                  </span>
                  <input
                    value={isCalendar ? form.calendarMonth : form.memoNumber}
                    onChange={(e) =>
                      isCalendar
                        ? setForm({ ...form, calendarMonth: e.target.value })
                        : setForm({ ...form, memoNumber: e.target.value })
                    }
                    className={inputCls}
                    placeholder={isCalendar ? 'January 2027' : 'No. 042, s. 2026'}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Series / Year</span>
                  <input
                    value={form.series}
                    onChange={(e) => setForm({ ...form, series: e.target.value })}
                    className={inputCls}
                    placeholder="2026"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Issued Date</span>
                  <input
                    type="date"
                    value={form.issuedDate}
                    onChange={(e) => setForm({ ...form, issuedDate: e.target.value })}
                    className={inputCls}
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                  Summary / Employee Guidance Note
                </span>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className={inputCls}
                  placeholder="Short summary shown to employees before opening the file..."
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                  Extracted Readable Text (Optional · searchable in Employee Portal)
                </span>
                <textarea
                  rows={4}
                  value={form.extractedText}
                  onChange={(e) => setForm({ ...form, extractedText: e.target.value })}
                  className={`${inputCls} font-mono text-[11px]`}
                  placeholder="Auto-filled from digital PDF text..."
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setPublishOpen(false)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={publishBusy || readingSingle}
                className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
              >
                {publishBusy ? 'Publishing...' : `Publish ${noun}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Import Modal */}
      {bulkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/55 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold">
                  Bulk Import {pluralNoun}
                </h3>
                <p className="text-[11px] text-[var(--app-ink-muted)]">
                  Drop multiple PDFs or images to automatically read their text, detect metadata, review details, and publish them together.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !bulkUploading && setBulkOpen(false)}
                aria-label="Close bulk import"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {bulkError && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{bulkError}</span>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[var(--app-ink-secondary)]">
                    Select or drop multiple {isCalendar ? 'calendar' : 'memorandum'} files (max {MAX_MEMO_FILE_MB} MB each)
                  </span>
                </div>

                <FileDropzone
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  multiple
                  busy={bulkReading}
                  busyText={bulkReadProgress || 'Reading files...'}
                  disabled={bulkUploading}
                  title={`Drop multiple ${pluralNoun.toLowerCase()} here, or click to select files`}
                  subtitle="PDFs are read automatically to extract title, reference number, date, summary, and searchable text"
                  onFilesSelected={(files) => void handleBulkFilesSelected(files)}
                />
              </div>

              {bulkQueue.length > 0 && (
                <div className="overflow-hidden rounded-xl border border-[var(--app-border)]">
                  <div className="flex items-center justify-between border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 px-4 py-2 text-xs">
                    <span className="font-semibold tabular-nums">
                      Staged Files ({bulkQueue.length})
                    </span>
                    <button
                      type="button"
                      disabled={bulkUploading}
                      onClick={() => setBulkQueue([])}
                      className="text-[11px] font-medium text-rose-700 hover:underline dark:text-rose-300"
                    >
                      Clear List
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left text-xs">
                      <thead className="border-b border-[var(--app-border)] text-[var(--app-ink-muted)]">
                        <tr>
                          <th className="px-3 py-2 font-medium">File &amp; Read Status</th>
                          <th className="px-3 py-2 font-medium">Title</th>
                          <th className="px-3 py-2 font-medium">
                            {isCalendar ? 'Month / SY' : 'Memo No.'}
                          </th>
                          <th className="px-3 py-2 font-medium">Series</th>
                          <th className="px-3 py-2 font-medium">Date</th>
                          <th className="px-3 py-2 text-right font-medium">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--app-border)]">
                        {bulkQueue.map((row) => (
                          <tr key={row.localId}>
                            <td className="px-3 py-2 align-top">
                              <div className="max-w-[190px] truncate font-medium" title={row.fileName}>
                                {row.fileName}
                              </div>
                              <div className="mt-0.5 text-[10.5px] text-[var(--app-ink-muted)]">
                                {row.readMethod === 'pdf-text'
                                  ? `PDF read · ${row.extractedText.length.toLocaleString()} chars`
                                  : 'From filename'}
                                {row.fileSizeBytes > 0 ? ` · ${formatBytes(row.fileSizeBytes)}` : ''}
                              </div>
                              {row.status === 'saved' && (
                                <div className="mt-0.5 inline-flex items-center gap-1 text-[10.5px] font-semibold text-teal-700 dark:text-[#7fd4b8]">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Published
                                </div>
                              )}
                              {row.status === 'saving' && (
                                <div className="mt-0.5 inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--app-ink-muted)]">
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                  Publishing...
                                </div>
                              )}
                              {row.status === 'error' && (
                                <div className="mt-0.5 text-[10.5px] text-rose-700 dark:text-rose-300">
                                  {row.error || 'Failed'}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 align-top">
                              <input
                                value={row.title}
                                disabled={bulkUploading || row.status === 'saved'}
                                onChange={(e) =>
                                  updateBulkRow(row.localId, { title: e.target.value })
                                }
                                className={inputCls}
                              />
                              <input
                                value={row.description}
                                disabled={bulkUploading || row.status === 'saved'}
                                onChange={(e) =>
                                  updateBulkRow(row.localId, { description: e.target.value })
                                }
                                placeholder="Short guidance summary..."
                                className="mt-1 w-full rounded border border-[var(--app-border)] bg-transparent px-2 py-1 text-[11px] text-[var(--app-ink-secondary)] focus:border-teal-600 focus:outline-none"
                              />
                            </td>
                            <td className="px-3 py-2 align-top">
                              <input
                                value={isCalendar ? row.calendarMonth : row.memoNumber}
                                disabled={bulkUploading || row.status === 'saved'}
                                onChange={(e) =>
                                  updateBulkRow(
                                    row.localId,
                                    isCalendar
                                      ? { calendarMonth: e.target.value }
                                      : { memoNumber: e.target.value }
                                  )
                                }
                                className={`${inputCls} w-28`}
                              />
                            </td>
                            <td className="px-3 py-2 align-top">
                              <input
                                value={row.series}
                                disabled={bulkUploading || row.status === 'saved'}
                                onChange={(e) =>
                                  updateBulkRow(row.localId, { series: e.target.value })
                                }
                                className={`${inputCls} w-16 font-mono`}
                              />
                            </td>
                            <td className="px-3 py-2 align-top">
                              <input
                                type="date"
                                value={row.issuedDate}
                                disabled={bulkUploading || row.status === 'saved'}
                                onChange={(e) =>
                                  updateBulkRow(row.localId, { issuedDate: e.target.value })
                                }
                                className={`${inputCls} w-32`}
                              />
                            </td>
                            <td className="px-3 py-2 text-right align-top whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setBulkPreviewText(row)}
                                  title="Inspect extracted text"
                                  className="rounded border border-[var(--app-border)] px-2 py-1 text-[11px] hover:border-teal-600/50"
                                >
                                  Text
                                </button>
                                <button
                                  type="button"
                                  disabled={bulkUploading}
                                  onClick={() =>
                                    setBulkQueue((prev) =>
                                      prev.filter((r) => r.localId !== row.localId)
                                    )
                                  }
                                  aria-label={`Remove ${row.fileName}`}
                                  className="rounded border border-[var(--app-border)] p-1 text-rose-700 hover:border-rose-400 dark:text-rose-300"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <span className="text-[11px] text-[var(--app-ink-muted)] tabular-nums">
                {readyToImportCount} ready to publish
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={bulkUploading}
                  onClick={() => setBulkOpen(false)}
                  className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={bulkUploading || bulkReading || readyToImportCount === 0}
                  onClick={() => void handleBulkImportSubmit()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
                >
                  {bulkUploading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {bulkUploading
                    ? 'Publishing...'
                    : `Import & Publish All (${readyToImportCount})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Extracted Text Inspector */}
      {bulkPreviewText && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <div className="min-w-0">
                <h4 className="truncate text-sm font-bold">{bulkPreviewText.title}</h4>
                <p className="truncate text-[11px] text-[var(--app-ink-muted)]">
                  Extracted text from {bulkPreviewText.fileName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkPreviewText(null)}
                aria-label="Close text preview"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-5">
              {bulkPreviewText.extractedText ? (
                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[var(--app-ink-secondary)]">
                  {bulkPreviewText.extractedText}
                </pre>
              ) : (
                <p className="text-xs text-[var(--app-ink-muted)]">
                  No embedded text was found in this file. You can type or paste a summary or readable text directly in the Edit modal.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Metadata & Extracted Text Modal */}
      {editItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleEditSubmit}
            className="w-full max-w-xl rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold">Edit {noun} Details</h3>
              <button
                type="button"
                onClick={() => setEditItem(null)}
                aria-label="Close"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[75vh] space-y-3 overflow-y-auto p-5">
              {editError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {editError}
                </div>
              )}
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Title *</span>
                <input
                  required
                  value={editForm.title}
                  onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                  className={inputCls}
                />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                    {isCalendar ? 'Calendar Month / SY' : 'Memo Number'}
                  </span>
                  <input
                    value={isCalendar ? editForm.calendarMonth : editForm.memoNumber}
                    onChange={(e) =>
                      isCalendar
                        ? setEditForm({ ...editForm, calendarMonth: e.target.value })
                        : setEditForm({ ...editForm, memoNumber: e.target.value })
                    }
                    className={inputCls}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Series</span>
                  <input
                    value={editForm.series}
                    onChange={(e) => setEditForm({ ...editForm, series: e.target.value })}
                    className={inputCls}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">Issued Date</span>
                  <input
                    type="date"
                    value={editForm.issuedDate}
                    onChange={(e) => setEditForm({ ...editForm, issuedDate: e.target.value })}
                    className={inputCls}
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                  Summary / Employee Guidance Note
                </span>
                <textarea
                  rows={2}
                  value={editForm.description}
                  onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  className={inputCls}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                  Extracted Readable Text
                </span>
                <textarea
                  rows={6}
                  value={editForm.extractedText}
                  onChange={(e) => setEditForm({ ...editForm, extractedText: e.target.value })}
                  className={`${inputCls} font-mono text-[11px]`}
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setEditItem(null)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editBusy}
                className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
              >
                {editBusy ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Shared Reader Modal */}
      <IssuanceReaderModal
        memo={readerMemo}
        blobUrl={readerBlobUrl}
        mimeType={readerMimeType}
        loadingFile={readerLoadingFile}
        onClose={closeReader}
        onDownload={(m) => void downloadHrMemoFile(m.id, m.fileName)}
      />

      {readsModalMemo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-[var(--app-ink)]">
                  Read Confirmations
                </h3>
                <p className="truncate text-[11px] text-[var(--app-ink-muted)]">
                  {readsModalMemo.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReadsModalMemo(null)}
                aria-label="Close read confirmations"
                className="rounded-lg p-1 text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto px-5 py-3">
              {(readsByMemoId.get(readsModalMemo.id) || []).length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--app-ink-muted)]">
                  No staff acknowledgments recorded yet. Staff can click{' '}
                  <strong>Acknowledge</strong> in the Employee Portal after reading.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--app-border)] text-xs">
                  {(readsByMemoId.get(readsModalMemo.id) || []).map((r) => (
                    <li key={r.employeeKey} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[var(--app-ink)]">
                          {r.employeeName || r.employeeKey}
                        </div>
                        {r.department && (
                          <div className="text-[11px] text-[var(--app-ink-muted)]">
                            {r.department}
                          </div>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[10.5px] text-[var(--app-ink-muted)] tabular-nums">
                        {new Date(r.readAt).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const inputCls =
  'w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none';
