import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Download,
  Eye,
  FileUp,
  Loader2,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { FileDropzone } from '../ui/FileDropzone';
import { DocumentPdfReaderModal } from './DocumentPdfReaderModal';
import type { SchoolEmployee } from '../../types/dtr';
import type { Hr201Document, HrPersonnelRecord } from '../../types/hr';
import {
  MAX_201_FILE_BYTES,
  MAX_201_FILE_MB,
  formatShortMonthDate,
  getStatusLabelClass,
} from '../../utils/hrRules';
import {
  deleteHr201Document,
  downloadHr201DocumentFile,
  fetchHr201DocumentBlobUrl,
  uploadHr201Document,
  verifyHr201Document,
} from '../../utils/hrClient';

interface HrIpcrfViewProps {
  employees: SchoolEmployee[];
  personnelRecords: HrPersonnelRecord[];
  documents: Hr201Document[];
  adminUsername?: string;
  loading: boolean;
  onDocumentCreated: (doc: Hr201Document) => void;
  onDocumentUpdated: (doc: Hr201Document) => void;
  onDocumentDeleted: (id: number) => void;
  onToast: (message: string) => void;
}

interface RosterOption {
  employeeKey: string;
  fullName: string;
  empNo: string;
  department: string;
  positionTitle: string;
  sheetTabName: string;
}

interface IpcrfQueueItem {
  localId: string;
  file: File;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  employeeKey: string;
  autoMatched: boolean;
  documentTitle: string;
  documentNumber: string;
  dateIssued: string;
  status: 'ready' | 'uploading' | 'done' | 'error';
  error?: string;
}

const ACCEPTED_MIME_SET = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

const inputCls =
  'w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function normalizeTokens(raw: string): string[] {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\.[A-Z0-9]{2,5}$/i, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function inferRatingPeriodFromFileName(fileName: string, fallbackTitle: string): string {
  const base = fileName.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ');
  const syMatch = base.match(/\b(?:SY\s*)?(20\d{2})\s*[-–/]\s*(20\d{2})\b/i);
  if (syMatch) {
    return `IPCRF SY ${syMatch[1]}-${syMatch[2]}`;
  }
  const yearMatch = base.match(/\b(20\d{2})\b/);
  if (yearMatch) {
    return `IPCRF ${yearMatch[1]}`;
  }
  return fallbackTitle.trim() || 'IPCRF / Performance Rating';
}

function extractPeriodKey(doc: Hr201Document): string {
  const title = doc.documentTitle || '';
  const syMatch = title.match(/\b(?:SY\s*)?(20\d{2})\s*[-–/]\s*(20\d{2})\b/i);
  if (syMatch) return `SY ${syMatch[1]}-${syMatch[2]}`;
  const yearMatch = title.match(/\b(20\d{2})\b/);
  if (yearMatch) return yearMatch[1];
  if (doc.dateIssued && /^\d{4}/.test(doc.dateIssued)) return doc.dateIssued.slice(0, 4);
  return '';
}

function matchEmployeeFromFileName(
  fileName: string,
  roster: RosterOption[]
): RosterOption | null {
  if (!roster.length) return null;
  const fileTokens = normalizeTokens(fileName);
  const tokenSet = new Set(fileTokens);
  const joinedFile = ` ${fileTokens.join(' ')} `;

  const byEmpNo = roster.filter(
    (emp) => emp.empNo && emp.empNo.trim().length >= 4 && tokenSet.has(emp.empNo.trim().toUpperCase())
  );
  if (byEmpNo.length === 1) return byEmpNo[0];

  let best: RosterOption | null = null;
  let bestScore = 0;
  let tied = false;

  for (const emp of roster) {
    const cleanName = emp.fullName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase();
    const parts = cleanName.split(',');
    const surnameTokens = normalizeTokens(parts[0] || '');
    const firstTokens = normalizeTokens(parts[1] || '').filter((t) => t.length >= 2);
    const tabTokens = normalizeTokens(emp.sheetTabName || '').filter((t) => t.length >= 3);

    let score = 0;
    const fullSurname = surnameTokens.join(' ');
    if (fullSurname.length >= 3 && joinedFile.includes(` ${fullSurname} `)) {
      score += 6;
    } else if (surnameTokens.some((t) => t.length >= 4 && tokenSet.has(t))) {
      score += 3;
    }

    const firstHits = firstTokens.filter((t) => tokenSet.has(t)).length;
    if (firstHits > 0 && score > 0) {
      score += 4 + firstHits;
    } else if (firstHits >= 2) {
      score += 4;
    }

    if (tabTokens.length > 0 && tabTokens.every((t) => tokenSet.has(t))) {
      score += 2;
    }

    if (score > bestScore) {
      bestScore = score;
      best = emp;
      tied = false;
    } else if (score === bestScore && score > 0) {
      tied = true;
    }
  }

  if (best && !tied && bestScore >= 3) {
    return best;
  }
  return null;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function isSupportedIpcrfFile(file: File): boolean {
  if (ACCEPTED_MIME_SET.has((file.type || '').toLowerCase())) return true;
  return /\.(pdf|png|jpe?g|webp)$/i.test(file.name);
}

export function HrIpcrfView({
  employees,
  personnelRecords,
  documents,
  adminUsername,
  loading,
  onDocumentCreated,
  onDocumentUpdated,
  onDocumentDeleted,
  onToast,
}: HrIpcrfViewProps) {
  const defaultSchoolYearTitle = `IPCRF SY ${new Date().getFullYear() - 1}-${new Date().getFullYear()}`;

  const roster = useMemo<RosterOption[]>(() => {
    const map = new Map<string, RosterOption>();
    for (const emp of employees) {
      map.set(emp.id, {
        employeeKey: emp.id,
        fullName: emp.name,
        empNo: emp.empNo || '',
        department: emp.department || '',
        positionTitle: emp.positionTitle || '',
        sheetTabName: emp.sheetTabName || '',
      });
    }
    for (const rec of personnelRecords) {
      const existing = map.get(rec.employeeKey);
      map.set(rec.employeeKey, {
        employeeKey: rec.employeeKey,
        fullName: rec.fullName || existing?.fullName || rec.employeeKey,
        empNo: rec.empNo || existing?.empNo || '',
        department: rec.department || existing?.department || '',
        positionTitle: rec.positionTitle || existing?.positionTitle || '',
        sheetTabName: existing?.sheetTabName || '',
      });
    }
    return Array.from(map.values()).sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [employees, personnelRecords]);

  const rosterByKey = useMemo(() => new Map(roster.map((r) => [r.employeeKey, r])), [roster]);

  const ipcrfDocs = useMemo(
    () =>
      documents
        .filter((d) => d.category === 'ipcrf')
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
    [documents]
  );

  // Filters
  const [search, setSearch] = useState('');
  const [periodFilter, setPeriodFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Pending' | 'Verified' | 'Needs Renewal'>('All');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [busyDocId, setBusyDocId] = useState<number | null>(null);

  // Single Upload Modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [singleForm, setSingleForm] = useState<{
    employeeKey: string;
    documentTitle: string;
    documentNumber: string;
    dateIssued: string;
    verifyOnUpload: boolean;
    file: File | null;
    fileName: string;
  }>({
    employeeKey: '',
    documentTitle: defaultSchoolYearTitle,
    documentNumber: '',
    dateIssued: new Date().toISOString().slice(0, 10),
    verifyOnUpload: false,
    file: null,
    fileName: '',
  });

  // Bulk Upload Modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [defaultTitle, setDefaultTitle] = useState(defaultSchoolYearTitle);
  const [defaultDateIssued, setDefaultDateIssued] = useState('');
  const [verifyOnBulkUpload, setVerifyOnBulkUpload] = useState(false);
  const [queue, setQueue] = useState<IpcrfQueueItem[]>([]);
  const [bulkUploading, setBulkUploading] = useState(false);
  const [bulkProgressText, setBulkProgressText] = useState('');
  const [queueError, setQueueError] = useState<string | null>(null);

  // Inline PDF Reader Modal
  const [readerDoc, setReaderDoc] = useState<Hr201Document | null>(null);
  const [readerUrl, setReaderUrl] = useState<string | null>(null);
  const [readerMime, setReaderMime] = useState('');
  const [readerLoading, setReaderLoading] = useState(false);

  useEffect(() => {
    return () => {
      if (readerUrl) URL.revokeObjectURL(readerUrl);
    };
  }, [readerUrl]);

  const periodOptions = useMemo(() => {
    const periods = new Set<string>();
    for (const doc of ipcrfDocs) {
      const p = extractPeriodKey(doc);
      if (p) periods.add(p);
    }
    return ['All', ...Array.from(periods).sort((a, b) => b.localeCompare(a))];
  }, [ipcrfDocs]);

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ipcrfDocs.filter((doc) => {
      if (statusFilter !== 'All' && doc.verificationStatus !== statusFilter) return false;
      if (periodFilter !== 'All' && extractPeriodKey(doc) !== periodFilter) return false;
      if (!q) return true;
      const emp = rosterByKey.get(doc.employeeKey);
      return (
        doc.employeeName.toLowerCase().includes(q) ||
        doc.documentTitle.toLowerCase().includes(q) ||
        doc.documentNumber.toLowerCase().includes(q) ||
        doc.fileName.toLowerCase().includes(q) ||
        (emp?.department || '').toLowerCase().includes(q) ||
        (emp?.positionTitle || '').toLowerCase().includes(q)
      );
    });
  }, [ipcrfDocs, statusFilter, periodFilter, search, rosterByKey]);

  const readyToUploadCount = queue.filter(
    (item) => (item.status === 'ready' || item.status === 'error') && item.employeeKey && item.documentTitle.trim()
  ).length;
  const unmatchedQueueCount = queue.filter(
    (item) => item.status !== 'done' && !item.employeeKey
  ).length;

  const openSingleUploadModal = () => {
    setUploadError(null);
    setSingleForm({
      employeeKey: '',
      documentTitle: defaultSchoolYearTitle,
      documentNumber: '',
      dateIssued: new Date().toISOString().slice(0, 10),
      verifyOnUpload: false,
      file: null,
      fileName: '',
    });
    setUploadOpen(true);
  };

  const handleSingleFileSelected = (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    if (!isSupportedIpcrfFile(file)) {
      setUploadError('Unsupported file type. Please select a PDF, PNG, JPG, or WebP file.');
      return;
    }
    if (file.size > MAX_201_FILE_BYTES) {
      setUploadError(`File exceeds the ${MAX_201_FILE_MB} MB limit.`);
      return;
    }
    const matched = matchEmployeeFromFileName(file.name, roster);
    setSingleForm((prev) => ({
      ...prev,
      file,
      fileName: file.name,
      employeeKey: prev.employeeKey || matched?.employeeKey || '',
      documentTitle: inferRatingPeriodFromFileName(file.name, prev.documentTitle || defaultSchoolYearTitle),
    }));
  };

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    if (!singleForm.employeeKey) {
      setUploadError('Please select an employee.');
      return;
    }
    if (!singleForm.documentTitle.trim()) {
      setUploadError('Rating period / title is required.');
      return;
    }
    if (!singleForm.file) {
      setUploadError('Please attach an IPCRF PDF or image file.');
      return;
    }
    const emp = rosterByKey.get(singleForm.employeeKey);
    if (!emp) {
      setUploadError('Selected employee was not found.');
      return;
    }

    setUploadBusy(true);
    try {
      const dataUrl = await readFileAsDataUrl(singleForm.file);
      let saved = await uploadHr201Document({
        employeeKey: emp.employeeKey,
        employeeName: emp.fullName,
        category: 'ipcrf',
        documentTitle: singleForm.documentTitle.trim(),
        documentNumber: singleForm.documentNumber.trim(),
        dateIssued: singleForm.dateIssued,
        fileName: singleForm.fileName,
        fileDataUrl: dataUrl,
        uploadedBy: adminUsername || 'HR Admin',
      });
      if (singleForm.verifyOnUpload && saved.verificationStatus !== 'Verified') {
        saved = await verifyHr201Document(saved.id, 'Verified', 'Verified on IPCRF upload');
      }
      onDocumentCreated(saved);
      setUploadOpen(false);
      onToast(`Uploaded ${saved.documentTitle} for ${saved.employeeName}.`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to upload IPCRF.');
    } finally {
      setUploadBusy(false);
    }
  };

  const handleBulkFilesSelected = (files: FileList) => {
    setQueueError(null);
    const additions: IpcrfQueueItem[] = [];
    const rejected: string[] = [];

    Array.from(files).forEach((file, idx) => {
      if (!isSupportedIpcrfFile(file)) {
        rejected.push(`${file.name} (unsupported type)`);
        return;
      }
      if (file.size > MAX_201_FILE_BYTES) {
        rejected.push(`${file.name} (exceeds ${MAX_201_FILE_MB} MB)`);
        return;
      }
      const matched = matchEmployeeFromFileName(file.name, roster);
      additions.push({
        localId: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        fileName: file.name,
        fileSizeBytes: file.size,
        mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/png'),
        employeeKey: matched?.employeeKey || '',
        autoMatched: Boolean(matched),
        documentTitle: inferRatingPeriodFromFileName(file.name, defaultTitle),
        documentNumber: '',
        dateIssued: defaultDateIssued,
        status: 'ready',
      });
    });

    if (rejected.length > 0) {
      setQueueError(`Skipped ${rejected.length} file${rejected.length === 1 ? '' : 's'}: ${rejected.join(', ')}`);
    }
    if (additions.length > 0) {
      setQueue((prev) => [...prev, ...additions]);
      const matchedCount = additions.filter((a) => a.autoMatched).length;
      onToast(
        `Added ${additions.length} IPCRF file${additions.length === 1 ? '' : 's'} (${matchedCount} auto-matched).`
      );
    }
  };

  const updateQueueRow = (localId: string, patch: Partial<IpcrfQueueItem>) => {
    setQueue((prev) =>
      prev.map((row) =>
        row.localId === localId ? { ...row, ...patch, error: patch.status === 'ready' ? undefined : row.error } : row
      )
    );
  };

  const removeQueueRow = (localId: string) => {
    setQueue((prev) => prev.filter((row) => row.localId !== localId));
  };

  const handleBulkUpload = async () => {
    const targets = queue.filter(
      (item) => (item.status === 'ready' || item.status === 'error') && item.employeeKey && item.documentTitle.trim()
    );
    if (targets.length === 0) {
      setQueueError('Assign an employee and rating period/title to at least one file before uploading.');
      return;
    }

    setBulkUploading(true);
    setQueueError(null);
    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < targets.length; i++) {
      const row = targets[i];
      const emp = rosterByKey.get(row.employeeKey);
      if (!emp) {
        updateQueueRow(row.localId, { status: 'error', error: 'Selected employee not found.' });
        failCount++;
        continue;
      }

      setBulkProgressText(`Uploading ${i + 1} of ${targets.length}: ${row.fileName}`);
      updateQueueRow(row.localId, { status: 'uploading', error: undefined });

      try {
        const dataUrl = await readFileAsDataUrl(row.file);
        let saved = await uploadHr201Document({
          employeeKey: emp.employeeKey,
          employeeName: emp.fullName,
          category: 'ipcrf',
          documentTitle: row.documentTitle.trim(),
          documentNumber: row.documentNumber.trim(),
          dateIssued: row.dateIssued,
          fileName: row.fileName,
          fileDataUrl: dataUrl,
          uploadedBy: adminUsername || 'HR Admin',
        });

        if (verifyOnBulkUpload && saved.verificationStatus !== 'Verified') {
          saved = await verifyHr201Document(saved.id, 'Verified', 'Verified on bulk IPCRF upload');
        }

        onDocumentCreated(saved);
        updateQueueRow(row.localId, { status: 'done', error: undefined });
        successCount++;
      } catch (err) {
        updateQueueRow(row.localId, {
          status: 'error',
          error: err instanceof Error ? err.message : 'Upload failed.',
        });
        failCount++;
      }
    }

    setBulkUploading(false);
    setBulkProgressText('');
    if (successCount > 0) {
      onToast(
        failCount > 0
          ? `Uploaded ${successCount} IPCRF file${successCount === 1 ? '' : 's'}; ${failCount} failed.`
          : `Successfully uploaded ${successCount} IPCRF file${successCount === 1 ? '' : 's'}.`
      );
    }
    if (failCount === 0 && successCount > 0) {
      setQueue([]);
      setBulkOpen(false);
    } else if (failCount > 0) {
      setQueueError(`Failed to upload ${failCount} file${failCount === 1 ? '' : 's'}. Check row errors and retry.`);
    }
  };

  const openReader = async (doc: Hr201Document) => {
    if (!doc.hasFile) return;
    if (readerUrl) URL.revokeObjectURL(readerUrl);
    setReaderDoc(doc);
    setReaderUrl(null);
    setReaderMime(doc.mimeType || 'application/pdf');
    setReaderLoading(true);
    try {
      const res = await fetchHr201DocumentBlobUrl(doc);
      setReaderUrl(res.url);
      setReaderMime(res.mimeType || doc.mimeType || 'application/pdf');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to open IPCRF document.');
      setReaderDoc(null);
    } finally {
      setReaderLoading(false);
    }
  };

  const closeReader = () => {
    if (readerUrl) URL.revokeObjectURL(readerUrl);
    setReaderUrl(null);
    setReaderDoc(null);
  };

  const handleVerify = async (doc: Hr201Document, status: 'Verified' | 'Needs Renewal') => {
    setBusyDocId(doc.id);
    try {
      const updated = await verifyHr201Document(doc.id, status);
      onDocumentUpdated(updated);
      if (readerDoc?.id === doc.id) setReaderDoc(updated);
      onToast(`${doc.employeeName} IPCRF marked as ${status}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update verification status.');
    } finally {
      setBusyDocId(null);
    }
  };

  const handleDelete = async (doc: Hr201Document) => {
    setBusyDocId(doc.id);
    try {
      await deleteHr201Document(doc.id);
      onDocumentDeleted(doc.id);
      if (readerDoc?.id === doc.id) closeReader();
      setConfirmDeleteId(null);
      onToast(`Removed ${doc.documentTitle} for ${doc.employeeName}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete IPCRF document.');
    } finally {
      setBusyDocId(null);
    }
  };

  const handleDownload = async (doc: Hr201Document) => {
    try {
      await downloadHr201DocumentFile(doc);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to download IPCRF file.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Band (matches School Memos / School Calendars) */}
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--app-border)] pb-5 sm:flex-row sm:items-end">
        <div>
          <div className="text-xs font-medium text-[var(--app-ink-muted)]">
            Human Resources · Performance Management
          </div>
          <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--app-ink)]">
            IPCRF
          </h2>
          <p className="mt-1 text-sm text-[var(--app-ink-secondary)]">
            Upload and manage signed IPCRF PDFs and scans. Bulk-import files, auto-match to employees, and open them inline.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setQueueError(null);
              setBulkOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/50 whitespace-nowrap"
          >
            <FileUp className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
            Bulk Upload
          </button>
          <button
            type="button"
            onClick={openSingleUploadModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Upload IPCRF
          </button>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--app-ink-muted)]">
          <span className="font-mono font-semibold text-[var(--app-ink)] tabular-nums">
            {filteredDocs.length}
          </span>
          <span>
            {filteredDocs.length === 1 ? 'IPCRF file' : 'IPCRF files'} shown
          </span>
          <span aria-hidden="true">·</span>
          <span>Synced with Personnel &amp; 201 and School Head Portal</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by rating period"
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
          >
            {periodOptions.map((p) => (
              <option key={p} value={p}>
                {p === 'All' ? 'All Periods / Years' : p}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by verification status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
          >
            <option value="All">All Statuses</option>
            <option value="Verified">Verified</option>
            <option value="Pending">Pending</option>
            <option value="Needs Renewal">Needs Renewal</option>
          </select>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-ink-muted)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee, title, or file..."
              className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] py-1.5 pr-3 pl-8 text-xs focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Main List Table */}
      <div className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
        {loading && ipcrfDocs.length === 0 ? (
          <div className="p-6 text-xs text-[var(--app-ink-muted)]">
            Loading IPCRF files...
          </div>
        ) : filteredDocs.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-[var(--app-ink)]">
              {ipcrfDocs.length === 0
                ? 'No IPCRF files uploaded yet'
                : 'No matching IPCRF files'}
            </p>
            <p className="mt-1 text-xs text-[var(--app-ink-muted)]">
              {ipcrfDocs.length === 0
                ? 'Upload a single IPCRF or use Bulk Upload to drop multiple PDFs/images and match them to staff.'
                : 'Try adjusting your search query, rating period, or status filter.'}
            </p>
            {ipcrfDocs.length === 0 ? (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setQueueError(null);
                    setBulkOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold hover:border-teal-600/50"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  Bulk Upload
                </button>
                <button
                  type="button"
                  onClick={openSingleUploadModal}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Upload IPCRF
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setPeriodFilter('All');
                  setStatusFilter('All');
                }}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-1.5 text-xs font-semibold hover:border-teal-600/50"
              >
                Clear Filters
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Employee / Dept</th>
                  <th className="px-4 py-2.5 font-medium">Rating Period &amp; File Details</th>
                  <th className="px-4 py-2.5 font-medium">Date Issued</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border)]">
                {filteredDocs.map((doc) => {
                  const emp = rosterByKey.get(doc.employeeKey);
                  const isBusy = busyDocId === doc.id;
                  return (
                    <tr key={doc.id} className="hover:bg-[var(--app-surface-muted)]/40">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 font-semibold text-[var(--app-ink)]">
                          <Award className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
                          <span className="truncate">{doc.employeeName}</span>
                        </div>
                        <div className="text-[11px] text-[var(--app-ink-muted)]">
                          {[emp?.department, emp?.positionTitle].filter(Boolean).join(' · ') || '—'}
                          {doc.fileSizeBytes > 0 ? ` · ${formatBytes(doc.fileSizeBytes)}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[var(--app-ink)]">
                          {doc.documentTitle}
                        </div>
                        <div
                          className="mt-0.5 max-w-[300px] truncate text-[11px] text-[var(--app-ink-muted)]"
                          title={doc.fileName}
                        >
                          {doc.fileName || 'No file attached'}
                          {doc.documentNumber ? ` · ${doc.documentNumber}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                        {doc.dateIssued
                          ? formatShortMonthDate(doc.dateIssued)
                          : formatShortMonthDate(doc.createdAt)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`font-semibold ${getStatusLabelClass(doc.verificationStatus)}`}>
                          {doc.verificationStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {doc.hasFile && (
                            <button
                              type="button"
                              onClick={() => void openReader(doc)}
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--app-border)] px-2.5 py-1 text-[11px] font-medium hover:border-teal-600/50"
                            >
                              <Eye className="h-3 w-3" />
                              Read
                            </button>
                          )}
                          {doc.verificationStatus !== 'Verified' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleVerify(doc, 'Verified')}
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium hover:border-teal-600/50 hover:text-teal-700 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3 w-3 text-teal-700 dark:text-[#7fd4b8]" />
                              Verify
                            </button>
                          )}
                          {doc.hasFile && (
                            <button
                              type="button"
                              onClick={() => void handleDownload(doc)}
                              aria-label={`Download ${doc.documentTitle}`}
                              className="rounded-md border border-[var(--app-border)] p-1 hover:border-teal-600/50"
                            >
                              <Download className="h-3 w-3" />
                            </button>
                          )}
                          {confirmDeleteId === doc.id ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDelete(doc)}
                              className="rounded-md bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                            >
                              Confirm
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteId(doc.id)}
                              aria-label={`Delete ${doc.documentTitle}`}
                              className="rounded-md border border-[var(--app-border)] p-1 text-rose-700 hover:border-rose-400 disabled:opacity-50 dark:text-rose-300"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Single Upload Modal */}
      {uploadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSingleSubmit}
            className="w-full max-w-2xl rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold text-[var(--app-ink)]">Upload IPCRF</h3>
              <button
                type="button"
                disabled={uploadBusy}
                onClick={() => setUploadOpen(false)}
                aria-label="Close"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[75vh] space-y-3 overflow-y-auto p-5">
              {uploadError && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                  IPCRF File (PDF or Image · max {MAX_201_FILE_MB} MB)
                </span>
                <FileDropzone
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  title="Drop signed IPCRF PDF or image here, or click to browse"
                  subtitle={`PDF, JPG, PNG, or WebP up to ${MAX_201_FILE_MB} MB · Auto-matches employee from filename`}
                  fileName={singleForm.fileName}
                  onFilesSelected={(files) => handleSingleFileSelected(files[0])}
                  onClear={() =>
                    setSingleForm((prev) => ({ ...prev, file: null, fileName: '' }))
                  }
                />
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                  Employee *
                </span>
                <select
                  required
                  value={singleForm.employeeKey}
                  onChange={(e) =>
                    setSingleForm((prev) => ({ ...prev, employeeKey: e.target.value }))
                  }
                  className={inputCls}
                >
                  <option value="">Select employee...</option>
                  {roster.map((emp) => (
                    <option key={emp.employeeKey} value={emp.employeeKey}>
                      {emp.fullName}
                      {emp.department ? ` (${emp.department})` : ''}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                    Rating Period / Title *
                  </span>
                  <input
                    required
                    value={singleForm.documentTitle}
                    onChange={(e) =>
                      setSingleForm((prev) => ({ ...prev, documentTitle: e.target.value }))
                    }
                    className={inputCls}
                    placeholder="e.g., IPCRF SY 2025-2026"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                    Date Issued
                  </span>
                  <input
                    type="date"
                    value={singleForm.dateIssued}
                    onChange={(e) =>
                      setSingleForm((prev) => ({ ...prev, dateIssued: e.target.value }))
                    }
                    className={inputCls}
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                  Reference / Document No. (Optional)
                </span>
                <input
                  value={singleForm.documentNumber}
                  onChange={(e) =>
                    setSingleForm((prev) => ({ ...prev, documentNumber: e.target.value }))
                  }
                  className={inputCls}
                  placeholder="Optional reference number"
                />
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 pt-1 text-xs text-[var(--app-ink-secondary)]">
                <input
                  type="checkbox"
                  checked={singleForm.verifyOnUpload}
                  onChange={(e) =>
                    setSingleForm((prev) => ({ ...prev, verifyOnUpload: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 accent-teal-700"
                />
                <span>Mark as Verified on upload</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                disabled={uploadBusy}
                onClick={() => setUploadOpen(false)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploadBusy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
              >
                {uploadBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {uploadBusy ? 'Uploading...' : 'Upload IPCRF'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Upload Modal (matches School Memos Bulk Import Modal) */}
      {bulkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/55 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-[var(--app-ink)]">
                  Bulk Upload IPCRF
                </h3>
                <p className="text-[11px] text-[var(--app-ink-muted)]">
                  Drop multiple signed IPCRF PDFs or scans to auto-match employees by name or ID, review details, and upload them together.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !bulkUploading && setBulkOpen(false)}
                aria-label="Close bulk upload"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {queueError && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{queueError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                    Default Rating Period / Title
                  </span>
                  <input
                    type="text"
                    value={defaultTitle}
                    onChange={(e) => setDefaultTitle(e.target.value)}
                    placeholder="e.g., IPCRF SY 2025-2026"
                    className={inputCls}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">
                    Default Date Issued (Optional)
                  </span>
                  <input
                    type="date"
                    value={defaultDateIssued}
                    onChange={(e) => setDefaultDateIssued(e.target.value)}
                    className={inputCls}
                  />
                </label>
                <div className="flex items-end pb-1.5">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--app-ink-secondary)]">
                    <input
                      type="checkbox"
                      checked={verifyOnBulkUpload}
                      onChange={(e) => setVerifyOnBulkUpload(e.target.checked)}
                      className="h-3.5 w-3.5 accent-teal-700"
                    />
                    <span>Mark as Verified on upload</span>
                  </label>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[var(--app-ink-secondary)]">
                    Select or drop multiple IPCRF files (max {MAX_201_FILE_MB} MB each)
                  </span>
                </div>
                <FileDropzone
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  multiple
                  busy={bulkUploading}
                  busyText={bulkProgressText || 'Uploading IPCRF files...'}
                  disabled={bulkUploading}
                  title="Drop multiple IPCRF PDF or image scans here, or click to select files"
                  subtitle="Auto-matches filenames like DELA_CRUZ_JUAN_IPCRF_SY2025-2026.pdf to your roster"
                  onFilesSelected={handleBulkFilesSelected}
                />
              </div>

              {queue.length > 0 && (
                <div className="overflow-hidden rounded-xl border border-[var(--app-border)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 px-4 py-2 text-xs">
                    <span className="font-semibold tabular-nums">
                      Staged Files ({queue.length})
                      {unmatchedQueueCount > 0 && (
                        <span className="ml-2 font-medium text-amber-700 dark:text-amber-300">
                          · {unmatchedQueueCount} need employee assignment
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-3">
                      {queue.some((q) => q.status === 'done') && (
                        <button
                          type="button"
                          disabled={bulkUploading}
                          onClick={() => setQueue((prev) => prev.filter((q) => q.status !== 'done'))}
                          className="text-[11px] font-medium text-teal-700 hover:underline dark:text-[#7fd4b8]"
                        >
                          Clear Uploaded
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={bulkUploading}
                        onClick={() => {
                          setQueue([]);
                          setQueueError(null);
                        }}
                        className="text-[11px] font-medium text-rose-700 hover:underline dark:text-rose-300"
                      >
                        Clear List
                      </button>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left text-xs">
                      <thead className="border-b border-[var(--app-border)] text-[var(--app-ink-muted)]">
                        <tr>
                          <th className="px-3 py-2 font-medium">File &amp; Status</th>
                          <th className="px-3 py-2 font-medium">Assign Employee</th>
                          <th className="px-3 py-2 font-medium">Rating Period / Title</th>
                          <th className="px-3 py-2 font-medium">Date Issued</th>
                          <th className="px-3 py-2 text-right font-medium">Remove</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--app-border)]">
                        {queue.map((row) => (
                          <tr key={row.localId}>
                            <td className="px-3 py-2 align-top">
                              <div className="max-w-[190px] truncate font-medium" title={row.fileName}>
                                {row.fileName}
                              </div>
                              <div className="mt-0.5 text-[10.5px] text-[var(--app-ink-muted)]">
                                {formatBytes(row.fileSizeBytes)}
                                {row.autoMatched && (
                                  <span className="ml-1.5 text-teal-700 dark:text-[#7fd4b8]">
                                    · Auto-matched
                                  </span>
                                )}
                              </div>
                              {row.status === 'done' && (
                                <div className="mt-0.5 inline-flex items-center gap-1 text-[10.5px] font-semibold text-teal-700 dark:text-[#7fd4b8]">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Uploaded
                                </div>
                              )}
                              {row.status === 'uploading' && (
                                <div className="mt-0.5 inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--app-ink-muted)]">
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                  Uploading...
                                </div>
                              )}
                              {row.status === 'error' && (
                                <div className="mt-0.5 text-[10.5px] text-rose-700 dark:text-rose-300">
                                  {row.error || 'Failed'}
                                </div>
                              )}
                              {row.status === 'ready' && !row.employeeKey && (
                                <div className="mt-0.5 text-[10.5px] font-medium text-amber-700 dark:text-amber-300">
                                  Needs employee
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 align-top">
                              <select
                                disabled={bulkUploading || row.status === 'done'}
                                value={row.employeeKey}
                                onChange={(e) =>
                                  updateQueueRow(row.localId, {
                                    employeeKey: e.target.value,
                                    autoMatched: false,
                                    status: 'ready',
                                  })
                                }
                                className={`w-full max-w-[230px] rounded-lg border px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none ${
                                  !row.employeeKey
                                    ? 'border-amber-400 bg-amber-50/70 text-amber-900 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200'
                                    : 'border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-ink)]'
                                }`}
                              >
                                <option value="">Select employee...</option>
                                {roster.map((emp) => (
                                  <option key={emp.employeeKey} value={emp.employeeKey}>
                                    {emp.fullName}
                                    {emp.department ? ` (${emp.department})` : ''}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-3 py-2 align-top">
                              <input
                                type="text"
                                disabled={bulkUploading || row.status === 'done'}
                                value={row.documentTitle}
                                onChange={(e) =>
                                  updateQueueRow(row.localId, {
                                    documentTitle: e.target.value,
                                    status: 'ready',
                                  })
                                }
                                className={inputCls}
                              />
                            </td>
                            <td className="px-3 py-2 align-top">
                              <input
                                type="date"
                                disabled={bulkUploading || row.status === 'done'}
                                value={row.dateIssued}
                                onChange={(e) =>
                                  updateQueueRow(row.localId, { dateIssued: e.target.value })
                                }
                                className={`${inputCls} w-32`}
                              />
                            </td>
                            <td className="px-3 py-2 text-right align-top">
                              <button
                                type="button"
                                disabled={bulkUploading}
                                onClick={() => removeQueueRow(row.localId)}
                                aria-label={`Remove ${row.fileName}`}
                                className="rounded border border-[var(--app-border)] p-1 text-rose-700 hover:border-rose-400 disabled:opacity-40 dark:text-rose-300"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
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
                {readyToUploadCount} ready to upload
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
                  disabled={bulkUploading || readyToUploadCount === 0}
                  onClick={() => void handleBulkUpload()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
                >
                  {bulkUploading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {bulkUploading
                    ? 'Uploading...'
                    : `Upload Matched (${readyToUploadCount})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Inline PDF Reader Modal */}
      <DocumentPdfReaderModal
        doc={readerDoc}
        blobUrl={readerUrl}
        mimeType={readerMime}
        loadingFile={readerLoading}
        onClose={closeReader}
        onDownload={(doc) => void handleDownload(doc)}
        onVerify={(doc, status) => void handleVerify(doc, status)}
      />
    </div>
  );
}
