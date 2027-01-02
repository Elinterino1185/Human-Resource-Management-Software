import crypto from 'crypto';
import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';

const nodeRequire =
  typeof require === 'function' && typeof require.resolve === 'function'
    ? require
    : createRequire(import.meta.url);
const DB_FILENAME = 'payroll-reports.db';
const SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'ascii');
export const BLOB_REF_PREFIX = 'blob:';
const BLOB_NAME_RE = /^[a-z0-9_-]{3,80}\.bin$/i;

export interface SqliteDbStats {
  dbEngine: 'sqlite';
  dbFileName: string;
  sizeBytes: number;
  snapshotCount: number;
  monthlyPeriodCount: number;
}

let sqlStatic: SqlJsStatic | null = null;
let dbInstance: Database | null = null;
let dbDataDir = '';
let dbFilePath = '';
let initPromise: Promise<Database> | null = null;

function resolveWasmDir(): string {
  const entry = nodeRequire.resolve('sql.js/dist/sql-wasm.js');
  const dir = path.dirname(entry);
  const unpackedDir = dir.replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1');
  return unpackedDir !== dir && fs.existsSync(unpackedDir) ? unpackedDir : dir;
}

function ensureSchema(db: Database): void {
  db.run(`
    CREATE TABLE IF NOT EXISTS workspace_kv (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS monthly_sheets (
      month_key TEXT PRIMARY KEY,
      year INTEGER NOT NULL,
      month INTEGER NOT NULL,
      sheets_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS report_history (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      month INTEGER NOT NULL,
      year INTEGER NOT NULL,
      note TEXT,
      auto_saved INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      snapshot_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_report_history_period
      ON report_history(year DESC, month DESC, created_at DESC);

    CREATE TABLE IF NOT EXISTS hr_personnel_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_key TEXT NOT NULL UNIQUE,
      emp_no TEXT NOT NULL DEFAULT '',
      full_name TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT 'JHS',
      position_title TEXT NOT NULL DEFAULT '',
      plantilla_item_no TEXT NOT NULL DEFAULT '',
      employment_status TEXT NOT NULL DEFAULT 'Permanent',
      salary_grade TEXT NOT NULL DEFAULT '',
      step_increment TEXT NOT NULL DEFAULT 'Step 1',
      date_of_original_appointment TEXT NOT NULL DEFAULT '',
      date_of_last_promotion TEXT NOT NULL DEFAULT '',
      tin TEXT NOT NULL DEFAULT '',
      gsis_no TEXT NOT NULL DEFAULT '',
      philhealth_no TEXT NOT NULL DEFAULT '',
      pagibig_no TEXT NOT NULL DEFAULT '',
      prc_license_no TEXT NOT NULL DEFAULT '',
      prc_expiry_date TEXT NOT NULL DEFAULT '',
      highest_education TEXT NOT NULL DEFAULT '',
      eligibility TEXT NOT NULL DEFAULT '',
      blood_type TEXT NOT NULL DEFAULT '',
      mobile_number TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      residential_address TEXT NOT NULL DEFAULT '',
      emergency_contact_name TEXT NOT NULL DEFAULT '',
      emergency_contact_relation TEXT NOT NULL DEFAULT '',
      emergency_contact_phone TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      gender TEXT NOT NULL DEFAULT 'unspecified',
      civil_status TEXT NOT NULL DEFAULT 'unspecified',
      is_solo_parent INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hr_201_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_key TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      category TEXT NOT NULL,
      document_title TEXT NOT NULL,
      document_number TEXT NOT NULL DEFAULT '',
      date_issued TEXT NOT NULL DEFAULT '',
      expiry_date TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL DEFAULT '',
      mime_type TEXT NOT NULL DEFAULT '',
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      file_data_url TEXT NOT NULL DEFAULT '',
      verification_status TEXT NOT NULL DEFAULT 'Pending',
      remarks TEXT NOT NULL DEFAULT '',
      uploaded_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hr_201_docs_emp
      ON hr_201_documents(employee_key, created_at DESC);

    CREATE TABLE IF NOT EXISTS hr_leave_applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      control_no TEXT NOT NULL UNIQUE,
      employee_key TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      emp_no TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT 'JHS',
      position_title TEXT NOT NULL DEFAULT '',
      monthly_salary REAL NOT NULL DEFAULT 0,
      leave_type_id TEXT NOT NULL,
      leave_type_label TEXT NOT NULL,
      with_pay INTEGER NOT NULL DEFAULT 1,
      date_filed TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      working_days REAL NOT NULL DEFAULT 1,
      commutation TEXT NOT NULL DEFAULT 'Not Requested',
      location_detail TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      credit_balance_at_filing REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Pending',
      approver_name TEXT NOT NULL DEFAULT '',
      approver_remarks TEXT NOT NULL DEFAULT '',
      decided_at TEXT NOT NULL DEFAULT '',
      posted_to_dtr INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hr_leaves_emp
      ON hr_leave_applications(employee_key, created_at DESC);

    CREATE TABLE IF NOT EXISTS hr_travel_authorities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      control_no TEXT NOT NULL UNIQUE,
      employee_key TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      emp_no TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT 'JHS',
      position_title TEXT NOT NULL DEFAULT '',
      accompanying_personnel_json TEXT NOT NULL DEFAULT '[]',
      date_filed TEXT NOT NULL,
      travel_scope TEXT NOT NULL DEFAULT 'Within Division',
      travel_type TEXT NOT NULL DEFAULT 'Official Business',
      destination TEXT NOT NULL,
      venue TEXT NOT NULL DEFAULT '',
      purpose TEXT NOT NULL,
      memo_reference TEXT NOT NULL DEFAULT '',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      estimated_days REAL NOT NULL DEFAULT 1,
      fund_source TEXT NOT NULL DEFAULT 'School MOOE',
      estimated_expense REAL NOT NULL DEFAULT 0,
      itinerary_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending',
      approver_name TEXT NOT NULL DEFAULT '',
      approver_remarks TEXT NOT NULL DEFAULT '',
      decided_at TEXT NOT NULL DEFAULT '',
      posted_to_dtr INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hr_travels_emp
      ON hr_travel_authorities(employee_key, created_at DESC);

    CREATE TABLE IF NOT EXISTS hr_employee_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_key TEXT NOT NULL UNIQUE,
      employee_name TEXT NOT NULL,
      emp_no TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT 'JHS',
      position_title TEXT NOT NULL DEFAULT '',
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL DEFAULT '',
      google_email TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      must_change_password INTEGER NOT NULL DEFAULT 0,
      last_login_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hr_locator_slips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      control_no TEXT NOT NULL UNIQUE,
      employee_key TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      emp_no TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT 'JHS',
      position_title TEXT NOT NULL DEFAULT '',
      permanent_station TEXT NOT NULL DEFAULT '',
      date_filed TEXT NOT NULL,
      locator_date TEXT NOT NULL,
      time_range TEXT NOT NULL DEFAULT '',
      locator_type TEXT NOT NULL DEFAULT 'On Official Business',
      destination TEXT NOT NULL,
      purpose TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      approver_name TEXT NOT NULL DEFAULT '',
      approver_remarks TEXT NOT NULL DEFAULT '',
      decided_at TEXT NOT NULL DEFAULT '',
      posted_to_dtr INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hr_locators_emp
      ON hr_locator_slips(employee_key, created_at DESC);

    CREATE TABLE IF NOT EXISTS hr_doc_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      control_no TEXT NOT NULL UNIQUE,
      employee_key TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      emp_no TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT 'JHS',
      position_title TEXT NOT NULL DEFAULT '',
      doc_type TEXT NOT NULL,
      other_doc_type TEXT NOT NULL DEFAULT '',
      purpose TEXT NOT NULL,
      first_day_of_service TEXT NOT NULL DEFAULT '',
      attachment_file_name TEXT NOT NULL DEFAULT '',
      attachment_mime_type TEXT NOT NULL DEFAULT '',
      attachment_size_bytes INTEGER NOT NULL DEFAULT 0,
      attachment_data_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending',
      hr_remarks TEXT NOT NULL DEFAULT '',
      processed_by TEXT NOT NULL DEFAULT '',
      processed_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hr_doc_requests_emp
      ON hr_doc_requests(employee_key, created_at DESC);

    CREATE TABLE IF NOT EXISTS hr_profile_update_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      control_no TEXT NOT NULL UNIQUE,
      employee_key TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      emp_no TEXT NOT NULL DEFAULT '',
      field_key TEXT NOT NULL,
      field_label TEXT NOT NULL,
      current_value TEXT NOT NULL DEFAULT '',
      new_value TEXT NOT NULL,
      remarks TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending',
      reviewed_by TEXT NOT NULL DEFAULT '',
      reviewer_remarks TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hr_profile_updates_emp
      ON hr_profile_update_requests(employee_key, created_at DESC);

    CREATE TABLE IF NOT EXISTS hr_school_memos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      memo_number TEXT NOT NULL DEFAULT '',
      series TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'memo',
      calendar_month TEXT NOT NULL DEFAULT '',
      issued_date TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL DEFAULT '',
      mime_type TEXT NOT NULL DEFAULT '',
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      file_data_url TEXT NOT NULL DEFAULT '',
      extracted_text TEXT NOT NULL DEFAULT '',
      uploaded_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hr_school_memos_kind
      ON hr_school_memos(kind, issued_date DESC, created_at DESC);

    CREATE TABLE IF NOT EXISTS hr_memo_reads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      memo_id INTEGER NOT NULL,
      employee_key TEXT NOT NULL,
      employee_name TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT '',
      read_at TEXT NOT NULL,
      UNIQUE(memo_id, employee_key)
    );
    CREATE INDEX IF NOT EXISTS idx_hr_memo_reads_memo
      ON hr_memo_reads(memo_id, read_at DESC);

    CREATE TABLE IF NOT EXISTS dtr_source_files (
      month_key TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      file_name TEXT NOT NULL DEFAULT '',
      mime_type TEXT NOT NULL DEFAULT 'application/pdf',
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      blob_ref TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (month_key, employee_id)
    );
    CREATE INDEX IF NOT EXISTS idx_dtr_source_files_emp
      ON dtr_source_files(employee_id, month_key);
    CREATE INDEX IF NOT EXISTS idx_dtr_source_files_blob
      ON dtr_source_files(blob_ref);
  `);

  const ensureColumns = (table: string, columns: [string, string][]) => {
    const stmt = db.prepare(`PRAGMA table_info(${table})`);
    const existing = new Set<string>();
    try {
      while (stmt.step()) {
        const row = stmt.getAsObject() as { name?: string };
        if (typeof row.name === 'string') existing.add(row.name);
      }
    } finally {
      stmt.free();
    }
    for (const [col, colDef] of columns) {
      if (!existing.has(col)) {
        db.run(`ALTER TABLE ${table} ADD COLUMN ${col} ${colDef}`);
      }
    }
  };

  ensureColumns('hr_personnel_records', [
    ['gender', "TEXT NOT NULL DEFAULT 'unspecified'"],
    ['civil_status', "TEXT NOT NULL DEFAULT 'unspecified'"],
    ['is_solo_parent', 'INTEGER NOT NULL DEFAULT 0'],
  ]);

  ensureColumns('hr_leave_applications', [
    ['leave_detail_option', "TEXT NOT NULL DEFAULT ''"],
    ['sick_illness', "TEXT NOT NULL DEFAULT ''"],
    ['vl_earned', "REAL NOT NULL DEFAULT 0"],
    ['vl_less', "REAL NOT NULL DEFAULT 0"],
    ['sl_earned', "REAL NOT NULL DEFAULT 0"],
    ['sl_less', "REAL NOT NULL DEFAULT 0"],
    ['credits_as_of', "TEXT NOT NULL DEFAULT ''"],
    ['recommended_action', "TEXT NOT NULL DEFAULT 'For approval'"],
    ['endorsed_by', "TEXT NOT NULL DEFAULT ''"],
    ['endorsed_at', "TEXT NOT NULL DEFAULT ''"],
  ]);

  ensureColumns('hr_travel_authorities', [
    ['permanent_station', "TEXT NOT NULL DEFAULT ''"],
    ['host_of_activity', "TEXT NOT NULL DEFAULT ''"],
    ['recommending_authority', "TEXT NOT NULL DEFAULT ''"],
    ['recommended_at', "TEXT NOT NULL DEFAULT ''"],
  ]);

  ensureColumns('hr_school_memos', [
    ['extracted_text', "TEXT NOT NULL DEFAULT ''"],
  ]);
}

function stripSourceDataUrlFromMonthObj(
  monthSheets: Record<string, unknown>
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [empId, rawSheet] of Object.entries(monthSheets || {})) {
    if (rawSheet && typeof rawSheet === 'object' && 'sourceFileDataUrl' in rawSheet) {
      const { sourceFileDataUrl: _drop, ...rest } = rawSheet as Record<string, unknown>;
      cleaned[empId] = rest;
    } else {
      cleaned[empId] = rawSheet;
    }
  }
  return cleaned;
}

function stripLargeBlobsFromSnapshotObj(
  snapshot: SnapshotRecordInput & Record<string, unknown>
): SnapshotRecordInput & Record<string, unknown> {
  const rawMonthSheets = snapshot.monthSheets;
  if (!rawMonthSheets || typeof rawMonthSheets !== 'object') {
    return snapshot;
  }
  return {
    ...snapshot,
    monthSheets: stripSourceDataUrlFromMonthObj(rawMonthSheets as Record<string, unknown>),
  };
}

export function isBlobRef(val: string): boolean {
  return typeof val === 'string' && val.startsWith(BLOB_REF_PREFIX);
}

export function getBlobsDir(): string {
  if (!dbDataDir) {
    throw new Error('SQLite store is not initialized yet.');
  }
  const blobsDir = path.resolve(dbDataDir, 'blobs');
  if (!blobsDir.startsWith(dbDataDir + path.sep)) {
    throw new Error('Invalid blobs directory path.');
  }
  if (!fs.existsSync(blobsDir)) {
    fs.mkdirSync(blobsDir, { recursive: true });
  }
  return blobsDir;
}

export function resolveBlobPath(blobRef: string): string | null {
  if (!dbDataDir || !isBlobRef(blobRef)) return null;
  const fileName = blobRef.slice(BLOB_REF_PREFIX.length).trim();
  if (!BLOB_NAME_RE.test(fileName)) return null;
  const blobsDir = path.resolve(dbDataDir, 'blobs');
  const resolved = path.resolve(blobsDir, fileName);
  if (!resolved.startsWith(blobsDir + path.sep)) return null;
  return resolved;
}

function normalizeBlobPrefix(prefix: string): string {
  const cleaned = String(prefix || 'file')
    .replace(/[^a-z0-9_-]/gi, '')
    .slice(0, 20);
  return cleaned || 'file';
}

export function saveBlobBuffer(prefix: string, buffer: Buffer): string {
  const blobsDir = getBlobsDir();
  const safePrefix = normalizeBlobPrefix(prefix);
  const fileName = `${safePrefix}_${crypto.randomUUID().replace(/-/g, '')}.bin`;
  const targetPath = path.resolve(blobsDir, fileName);
  if (!targetPath.startsWith(blobsDir + path.sep)) {
    throw new Error('Blob path outside configured directory.');
  }
  const tmpPath = `${targetPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, buffer);
  fs.renameSync(tmpPath, targetPath);
  return `${BLOB_REF_PREFIX}${fileName}`;
}

export function saveBlobFromDataUrl(
  prefix: string,
  dataUrl: string
): { blobRef: string; mimeType: string; fileSizeBytes: number } {
  const trimmed = String(dataUrl || '').trim();
  if (!trimmed) {
    return { blobRef: '', mimeType: '', fileSizeBytes: 0 };
  }
  if (isBlobRef(trimmed)) {
    const resolved = resolveBlobPath(trimmed);
    if (!resolved || !fs.existsSync(resolved)) {
      throw new Error('Referenced attachment file is missing on disk.');
    }
    return {
      blobRef: trimmed,
      mimeType: '',
      fileSizeBytes: fs.statSync(resolved).size,
    };
  }
  const match = trimmed.match(/^data:([a-zA-Z0-9.+\-\/]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new Error('Invalid base64 data URL attachment.');
  }
  const mimeType = match[1].toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  const blobRef = saveBlobBuffer(prefix, buffer);
  return {
    blobRef,
    mimeType,
    fileSizeBytes: buffer.length,
  };
}

export function createStagedBlobWriteStream(): {
  tempPath: string;
  stream: fs.WriteStream;
} {
  const blobsDir = getBlobsDir();
  const fileName = `_stage_${crypto.randomUUID().replace(/-/g, '')}.tmp`;
  const tempPath = path.resolve(blobsDir, fileName);
  if (!tempPath.startsWith(blobsDir + path.sep)) {
    throw new Error('Invalid staged blob path.');
  }
  return {
    tempPath,
    stream: fs.createWriteStream(tempPath, { flags: 'wx' }),
  };
}

export function promoteStagedBlob(tempPath: string, prefix: string): string {
  const blobsDir = getBlobsDir();
  const resolvedTemp = path.resolve(tempPath);
  if (!resolvedTemp.startsWith(blobsDir + path.sep) || !fs.existsSync(resolvedTemp)) {
    throw new Error('Uploaded temporary file was not found.');
  }
  const safePrefix = normalizeBlobPrefix(prefix);
  const fileName = `${safePrefix}_${crypto.randomUUID().replace(/-/g, '')}.bin`;
  const finalPath = path.resolve(blobsDir, fileName);
  if (!finalPath.startsWith(blobsDir + path.sep)) {
    throw new Error('Final blob path outside configured directory.');
  }
  fs.renameSync(resolvedTemp, finalPath);
  return `${BLOB_REF_PREFIX}${fileName}`;
}

export function deleteStagedBlobFile(tempPath: string): void {
  try {
    if (!dbDataDir || !tempPath) return;
    const blobsDir = path.resolve(dbDataDir, 'blobs');
    const resolvedTemp = path.resolve(tempPath);
    if (!resolvedTemp.startsWith(blobsDir + path.sep)) return;
    if (fs.existsSync(resolvedTemp)) {
      fs.unlinkSync(resolvedTemp);
    }
  } catch {
    // Ignore cleanup errors
  }
}

export function deleteBlobRef(blobRef: string): void {
  try {
    const resolved = resolveBlobPath(blobRef);
    if (resolved && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // Ignore cleanup errors
  }
}

export function resolveBlobDownloadTarget(
  storedRef: string,
  fallbackMimeType = 'application/octet-stream'
):
  | { kind: 'file'; filePath: string; mimeType: string }
  | { kind: 'dataUrl'; dataUrl: string; mimeType: string }
  | null {
  const trimmed = String(storedRef || '').trim();
  if (!trimmed) return null;
  if (isBlobRef(trimmed)) {
    const resolved = resolveBlobPath(trimmed);
    if (!resolved || !fs.existsSync(resolved)) return null;
    return {
      kind: 'file',
      filePath: resolved,
      mimeType: fallbackMimeType || 'application/octet-stream',
    };
  }
  if (trimmed.startsWith('data:')) {
    return {
      kind: 'dataUrl',
      dataUrl: trimmed,
      mimeType: fallbackMimeType || '',
    };
  }
  return null;
}

function cleanupStaleStagedBlobs(): void {
  try {
    const blobsDir = getBlobsDir();
    const cutoff = Date.now() - 30 * 60 * 1000;
    for (const entry of fs.readdirSync(blobsDir)) {
      if (!entry.startsWith('_stage_') || !entry.endsWith('.tmp')) continue;
      const fullPath = path.resolve(blobsDir, entry);
      if (!fullPath.startsWith(blobsDir + path.sep)) continue;
      try {
        const stat = fs.statSync(fullPath);
        if (stat.mtimeMs < cutoff) {
          fs.unlinkSync(fullPath);
        }
      } catch {
        // Ignore stat/unlink error on stale stage file
      }
    }
  } catch {
    // Ignore cleanup errors
  }
}

function offloadInlineHrBlobsTable(
  db: Database,
  params: {
    table: 'hr_school_memos' | 'hr_201_documents' | 'hr_doc_requests';
    dataCol: 'file_data_url' | 'attachment_data_url';
    mimeCol: 'mime_type' | 'attachment_mime_type';
    sizeCol: 'file_size_bytes' | 'attachment_size_bytes';
    prefix: string;
  }
): boolean {
  const selectStmt = db.prepare(
    `SELECT id, ${params.dataCol}, ${params.mimeCol}, ${params.sizeCol}
     FROM ${params.table}
     WHERE ${params.dataCol} LIKE 'data:%'`
  );
  const updates: {
    id: number;
    blobRef: string;
    mimeType: string;
    fileSizeBytes: number;
  }[] = [];
  try {
    while (selectStmt.step()) {
      const row = selectStmt.get();
      const id = Number(row[0] || 0);
      const dataUrl = String(row[1] || '');
      const existingMime = String(row[2] || '');
      const existingSize = Number(row[3] || 0);
      if (!id || !dataUrl.startsWith('data:')) continue;
      try {
        const saved = saveBlobFromDataUrl(params.prefix, dataUrl);
        if (saved.blobRef) {
          updates.push({
            id,
            blobRef: saved.blobRef,
            mimeType: existingMime || saved.mimeType,
            fileSizeBytes: existingSize > 0 ? existingSize : saved.fileSizeBytes,
          });
        }
      } catch {
        // Leave malformed legacy rows untouched
      }
    }
  } finally {
    selectStmt.free();
  }
  if (updates.length === 0) return false;
  const updStmt = db.prepare(
    `UPDATE ${params.table}
     SET ${params.dataCol} = ?, ${params.mimeCol} = ?, ${params.sizeCol} = ?
     WHERE id = ?`
  );
  try {
    for (const u of updates) {
      updStmt.run([u.blobRef, u.mimeType, u.fileSizeBytes, u.id]);
    }
  } finally {
    updStmt.free();
  }
  return true;
}

function compactLegacyBlobsIfNeeded(db: Database): boolean {
  let mutated = false;
  const sheetsStmt = db.prepare(
    "SELECT month_key, sheets_json FROM monthly_sheets WHERE sheets_json LIKE '%sourceFileDataUrl%'"
  );
  const sheetUpdates: [string, string][] = [];
  try {
    while (sheetsStmt.step()) {
      const row = sheetsStmt.get();
      const mKey = String(row[0] || '');
      try {
        const parsed = JSON.parse(String(row[1] || '{}')) as Record<string, unknown>;
        const cleaned = stripSourceDataUrlFromMonthObj(parsed);
        const nextJson = JSON.stringify(cleaned);
        if (nextJson.length < String(row[1] || '').length) {
          sheetUpdates.push([nextJson, mKey]);
        }
      } catch {
        // Ignore malformed JSON row
      }
    }
  } finally {
    sheetsStmt.free();
  }

  if (sheetUpdates.length > 0) {
    const upd = db.prepare('UPDATE monthly_sheets SET sheets_json = ? WHERE month_key = ?');
    try {
      for (const [jsonStr, mKey] of sheetUpdates) {
        upd.run([jsonStr, mKey]);
      }
    } finally {
      upd.free();
    }
    mutated = true;
  }

  const histStmt = db.prepare(
    "SELECT id, snapshot_json FROM report_history WHERE snapshot_json LIKE '%sourceFileDataUrl%'"
  );
  const histUpdates: [string, string][] = [];
  try {
    while (histStmt.step()) {
      const row = histStmt.get();
      const id = String(row[0] || '');
      try {
        const parsed = JSON.parse(String(row[1] || '{}')) as SnapshotRecordInput &
          Record<string, unknown>;
        const cleaned = stripLargeBlobsFromSnapshotObj(parsed);
        const nextJson = JSON.stringify(cleaned);
        if (nextJson.length < String(row[1] || '').length) {
          histUpdates.push([nextJson, id]);
        }
      } catch {
        // Ignore malformed JSON snapshot
      }
    }
  } finally {
    histStmt.free();
  }

  if (histUpdates.length > 0) {
    const upd = db.prepare('UPDATE report_history SET snapshot_json = ? WHERE id = ?');
    try {
      for (const [jsonStr, id] of histUpdates) {
        upd.run([jsonStr, id]);
      }
    } finally {
      upd.free();
    }
    mutated = true;
  }

  if (
    offloadInlineHrBlobsTable(db, {
      table: 'hr_school_memos',
      dataCol: 'file_data_url',
      mimeCol: 'mime_type',
      sizeCol: 'file_size_bytes',
      prefix: 'memo',
    })
  ) {
    mutated = true;
  }
  if (
    offloadInlineHrBlobsTable(db, {
      table: 'hr_201_documents',
      dataCol: 'file_data_url',
      mimeCol: 'mime_type',
      sizeCol: 'file_size_bytes',
      prefix: 'doc201',
    })
  ) {
    mutated = true;
  }
  if (
    offloadInlineHrBlobsTable(db, {
      table: 'hr_doc_requests',
      dataCol: 'attachment_data_url',
      mimeCol: 'attachment_mime_type',
      sizeCol: 'attachment_size_bytes',
      prefix: 'docreq',
    })
  ) {
    mutated = true;
  }

  if (mutated) {
    db.run('VACUUM');
  }
  return mutated;
}

function persistDbAtomic(): void {
  if (!dbInstance || !dbFilePath || !dbDataDir) return;
  if (!dbFilePath.startsWith(dbDataDir + path.sep)) {
    throw new Error('Database path outside configured data directory.');
  }
  if (!fs.existsSync(dbDataDir)) {
    fs.mkdirSync(dbDataDir, { recursive: true });
  }
  // Write Uint8Array directly to avoid duplicating the entire SQLite buffer in Node heap
  const bytes = dbInstance.export();
  const tmpPath = `${dbFilePath}.tmp`;
  fs.writeFileSync(tmpPath, bytes);
  fs.renameSync(tmpPath, dbFilePath);
}

export async function initSqliteStore(dataDir: string): Promise<void> {
  const resolvedDir = path.resolve(dataDir);
  const resolvedFile = path.resolve(resolvedDir, DB_FILENAME);
  if (!resolvedFile.startsWith(resolvedDir + path.sep)) {
    throw new Error('Invalid database directory.');
  }
  dbDataDir = resolvedDir;
  dbFilePath = resolvedFile;

  if (dbInstance) return;
  if (!initPromise) {
    initPromise = (async () => {
      if (!fs.existsSync(dbDataDir)) {
        fs.mkdirSync(dbDataDir, { recursive: true });
      }
      cleanupStaleStagedBlobs();
      const wasmDir = resolveWasmDir();
      sqlStatic = await initSqlJs({
        locateFile: (file: string) => path.join(wasmDir, file),
      });
      const existingBytes = fs.existsSync(dbFilePath)
        ? fs.readFileSync(dbFilePath)
        : null;
      const db = existingBytes
        ? new sqlStatic.Database(new Uint8Array(existingBytes))
        : new sqlStatic.Database();
      ensureSchema(db);
      const compacted = compactLegacyBlobsIfNeeded(db);
      dbInstance = db;
      if (!existingBytes || compacted) {
        persistDbAtomic();
      }
      return db;
    })();
  }
  await initPromise;
}

async function getDb(): Promise<Database> {
  if (!dbInstance) {
    if (!dbDataDir) {
      throw new Error('SQLite store is not initialized yet.');
    }
    await initSqliteStore(dbDataDir);
  }
  if (!dbInstance) {
    throw new Error('Failed to open SQLite database.');
  }
  return dbInstance;
}

export async function getSqliteDbHandle(): Promise<Database> {
  const db = await getDb();
  ensureSchema(db);
  return db;
}

export function commitSqliteChanges(): void {
  persistDbAtomic();
}

function queryScalarInt(db: Database, sql: string): number {
  const stmt = db.prepare(sql);
  try {
    if (!stmt.step()) return 0;
    const row = stmt.get();
    return Number(row[0] || 0);
  } finally {
    stmt.free();
  }
}

export async function getSqliteDbStats(): Promise<SqliteDbStats> {
  const db = await getDb();
  const snapshotCount = queryScalarInt(db, 'SELECT COUNT(*) FROM report_history');
  const monthlyPeriodCount = queryScalarInt(db, 'SELECT COUNT(*) FROM monthly_sheets');
  let sizeBytes = 0;
  try {
    if (fs.existsSync(dbFilePath)) {
      sizeBytes = fs.statSync(dbFilePath).size;
    }
  } catch {
    sizeBytes = 0;
  }
  return {
    dbEngine: 'sqlite',
    dbFileName: DB_FILENAME,
    sizeBytes,
    snapshotCount,
    monthlyPeriodCount,
  };
}

function readKvJson<T>(db: Database, key: string): T | null {
  const stmt = db.prepare('SELECT value_json FROM workspace_kv WHERE key = ?');
  try {
    stmt.bind([key]);
    if (!stmt.step()) return null;
    const row = stmt.get();
    return JSON.parse(String(row[0])) as T;
  } catch {
    return null;
  } finally {
    stmt.free();
  }
}

function writeKvJson(db: Database, key: string, value: unknown, updatedAt: string): void {
  const stmt = db.prepare(
    `INSERT INTO workspace_kv (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_at = excluded.updated_at`
  );
  try {
    stmt.run([key, JSON.stringify(value), updatedAt]);
  } finally {
    stmt.free();
  }
}

const SCHOOL_HEAD_AUTH_KV_KEY = 'school_head_auth_record';

export async function readSchoolHeadAuthKv<T>(): Promise<T | null> {
  const db = await getDb();
  return readKvJson<T>(db, SCHOOL_HEAD_AUTH_KV_KEY);
}

export async function writeSchoolHeadAuthKv(value: unknown): Promise<void> {
  const db = await getDb();
  writeKvJson(db, SCHOOL_HEAD_AUTH_KV_KEY, value, new Date().toISOString());
  persistDbAtomic();
}

export async function loadAllSqliteState(): Promise<{
  hasData: boolean;
  dbStats: SqliteDbStats;
  employees: unknown[] | null;
  settings: Record<string, unknown> | null;
  dataSetStartRow: number | null;
  dataSetEndRow: number | null;
  sheetsByMonth: Record<string, Record<string, unknown>>;
  history: unknown[];
}> {
  const db = await getDb();
  const employees = readKvJson<unknown[]>(db, 'employees');
  const settings = readKvJson<Record<string, unknown>>(db, 'settings');
  const range = readKvJson<{ startRow?: number; endRow?: number | null }>(
    db,
    'dataset_range'
  );

  const sheetsByMonth: Record<string, Record<string, unknown>> = {};
  const sheetsStmt = db.prepare('SELECT month_key, sheets_json FROM monthly_sheets');
  try {
    while (sheetsStmt.step()) {
      const row = sheetsStmt.get();
      const mKey = String(row[0] || '');
      if (!mKey) continue;
      try {
        sheetsByMonth[mKey] = JSON.parse(String(row[1])) as Record<string, unknown>;
      } catch {
        // Ignore malformed row
      }
    }
  } finally {
    sheetsStmt.free();
  }

  const history: unknown[] = [];
  const histStmt = db.prepare(
    'SELECT snapshot_json FROM report_history ORDER BY created_at DESC'
  );
  try {
    while (histStmt.step()) {
      const row = histStmt.get();
      try {
        history.push(JSON.parse(String(row[0])));
      } catch {
        // Ignore malformed snapshot
      }
    }
  } finally {
    histStmt.free();
  }

  const dbStats = await getSqliteDbStats();
  const hasData =
    employees !== null ||
    settings !== null ||
    Object.keys(sheetsByMonth).length > 0 ||
    history.length > 0;

  return {
    hasData,
    dbStats,
    employees,
    settings,
    dataSetStartRow:
      typeof range?.startRow === 'number' && range.startRow >= 1 ? range.startRow : null,
    dataSetEndRow:
      typeof range?.endRow === 'number' && range.endRow >= 1 ? range.endRow : null,
    sheetsByMonth,
    history,
  };
}

export async function saveSqliteWorkspace(params: {
  employees?: unknown[];
  settings?: Record<string, unknown>;
  dataSetStartRow?: number;
  dataSetEndRow?: number | null;
}): Promise<SqliteDbStats> {
  const db = await getDb();
  const now = new Date().toISOString();
  db.run('BEGIN TRANSACTION');
  try {
    if (Array.isArray(params.employees)) {
      writeKvJson(db, 'employees', params.employees, now);
    }
    if (params.settings && typeof params.settings === 'object') {
      writeKvJson(db, 'settings', params.settings, now);
    }
    if (typeof params.dataSetStartRow === 'number') {
      writeKvJson(
        db,
        'dataset_range',
        {
          startRow: params.dataSetStartRow,
          endRow: params.dataSetEndRow ?? null,
        },
        now
      );
    }
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
  persistDbAtomic();
  return getSqliteDbStats();
}

export async function saveSqliteMonthSheets(
  monthKey: string,
  monthSheets: Record<string, unknown>
): Promise<SqliteDbStats> {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    throw new Error('Invalid month key format.');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const db = await getDb();
  const now = new Date().toISOString();

  const keysCount = Object.keys(monthSheets || {}).length;
  if (keysCount === 0) {
    const delStmt = db.prepare('DELETE FROM monthly_sheets WHERE month_key = ?');
    try {
      delStmt.run([monthKey]);
    } finally {
      delStmt.free();
    }
  } else {
    const upsertStmt = db.prepare(
      `INSERT INTO monthly_sheets (month_key, year, month, sheets_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(month_key) DO UPDATE SET
         year = excluded.year,
         month = excluded.month,
         sheets_json = excluded.sheets_json,
         updated_at = excluded.updated_at`
    );
    try {
      upsertStmt.run([
        monthKey,
        year,
        month,
        JSON.stringify(stripSourceDataUrlFromMonthObj(monthSheets)),
        now,
      ]);
    } finally {
      upsertStmt.free();
    }
  }

  persistDbAtomic();
  return getSqliteDbStats();
}

export async function saveAllSqliteSheets(
  sheetsByMonth: Record<string, Record<string, unknown>>
): Promise<SqliteDbStats> {
  const db = await getDb();
  const now = new Date().toISOString();
  db.run('BEGIN TRANSACTION');
  try {
    db.run('DELETE FROM monthly_sheets');
    const stmt = db.prepare(
      `INSERT INTO monthly_sheets (month_key, year, month, sheets_json, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    );
    try {
      for (const [mKey, monthSheets] of Object.entries(sheetsByMonth || {})) {
        const match = mKey.match(/^(\d{4})-(\d{2})$/);
        if (!match || !monthSheets || Object.keys(monthSheets).length === 0) continue;
        stmt.run([
          mKey,
          Number(match[1]),
          Number(match[2]),
          JSON.stringify(stripSourceDataUrlFromMonthObj(monthSheets)),
          now,
        ]);
      }
    } finally {
      stmt.free();
    }
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
  persistDbAtomic();
  return getSqliteDbStats();
}

export interface SnapshotRecordInput {
  id: string;
  title: string;
  month: number;
  year: number;
  note?: string;
  autoSaved?: boolean;
  createdAt: string;
  updatedAt: string;
}

export async function upsertSqliteHistorySnapshot(
  snapshot: SnapshotRecordInput & Record<string, unknown>
): Promise<SqliteDbStats> {
  const db = await getDb();
  const stmt = db.prepare(
    `INSERT INTO report_history (
       id, title, month, year, note, auto_saved, created_at, updated_at, snapshot_json
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       month = excluded.month,
       year = excluded.year,
       note = excluded.note,
       auto_saved = excluded.auto_saved,
       updated_at = excluded.updated_at,
       snapshot_json = excluded.snapshot_json`
  );
  try {
    stmt.run([
      snapshot.id,
      snapshot.title,
      snapshot.month,
      snapshot.year,
      snapshot.note || null,
      snapshot.autoSaved ? 1 : 0,
      snapshot.createdAt,
      snapshot.updatedAt,
      JSON.stringify(stripLargeBlobsFromSnapshotObj(snapshot)),
    ]);
  } finally {
    stmt.free();
  }
  persistDbAtomic();
  return getSqliteDbStats();
}

export async function deleteSqliteHistorySnapshot(id: string): Promise<SqliteDbStats> {
  const db = await getDb();
  const stmt = db.prepare('DELETE FROM report_history WHERE id = ?');
  try {
    stmt.run([id]);
  } finally {
    stmt.free();
  }
  persistDbAtomic();
  return getSqliteDbStats();
}

export async function exportSqliteDatabaseBuffer(): Promise<{
  buffer: Buffer;
  fileName: string;
}> {
  const db = await getDb();
  persistDbAtomic();
  const exported = db.export();
  return {
    buffer: Buffer.from(exported.buffer, exported.byteOffset, exported.byteLength),
    fileName: DB_FILENAME,
  };
}

export async function importSqliteDatabaseBuffer(
  rawBuffer: Buffer
): Promise<SqliteDbStats> {
  if (rawBuffer.length < 100 || !rawBuffer.subarray(0, 16).equals(SQLITE_HEADER)) {
    throw new Error('The uploaded file is not a valid SQLite (.db) database.');
  }
  await getDb();
  if (!sqlStatic) {
    throw new Error('SQLite runtime not available.');
  }

  let candidateDb: Database | null = null;
  try {
    candidateDb = new sqlStatic.Database(new Uint8Array(rawBuffer));
    const tableStmt = candidateDb.prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name IN ('workspace_kv', 'monthly_sheets', 'report_history')`
    );
    const found = new Set<string>();
    try {
      while (tableStmt.step()) {
        found.add(String(tableStmt.get()[0]));
      }
    } finally {
      tableStmt.free();
    }

    if (
      !found.has('workspace_kv') ||
      !found.has('monthly_sheets') ||
      !found.has('report_history')
    ) {
      throw new Error(
        'This SQLite file does not match the Payroll Reports Generator database schema.'
      );
    }

    ensureSchema(candidateDb);
    compactLegacyBlobsIfNeeded(candidateDb);
    dbInstance?.close();
    dbInstance = candidateDb;
    candidateDb = null;
    persistDbAtomic();
    return getSqliteDbStats();
  } finally {
    if (candidateDb) {
      candidateDb.close();
    }
  }
}

export interface DtrSourceFileRecord {
  monthKey: string;
  employeeId: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  blobRef: string;
  updatedAt: string;
}

export async function upsertDtrSourceFileLinks(params: {
  blobRef: string;
  mimeType: string;
  fileSizeBytes: number;
  defaultFileName: string;
  entries: { monthKey: string; employeeId: string; fileName?: string }[];
}): Promise<{ updated: number }> {
  const validEntries = params.entries.filter(
    (entry) =>
      typeof entry.monthKey === 'string' &&
      /^\d{4}-(0[1-9]|1[0-2])$/.test(entry.monthKey) &&
      typeof entry.employeeId === 'string' &&
      entry.employeeId.trim().length > 0 &&
      entry.employeeId.length <= 160
  );
  if (validEntries.length === 0) {
    return { updated: 0 };
  }

  const db = await getDb();
  const now = new Date().toISOString();
  const oldRefsToCheck = new Set<string>();

  const selectStmt = db.prepare(
    'SELECT blob_ref FROM dtr_source_files WHERE month_key = ? AND employee_id = ?'
  );
  try {
    for (const entry of validEntries) {
      selectStmt.bind([entry.monthKey, entry.employeeId.trim()]);
      if (selectStmt.step()) {
        const prevRef = String(selectStmt.get()[0] || '');
        if (prevRef && prevRef !== params.blobRef && isBlobRef(prevRef)) {
          oldRefsToCheck.add(prevRef);
        }
      }
      selectStmt.reset();
    }
  } finally {
    selectStmt.free();
  }

  const upsertStmt = db.prepare(
    `INSERT INTO dtr_source_files (
       month_key, employee_id, file_name, mime_type, file_size_bytes, blob_ref, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(month_key, employee_id) DO UPDATE SET
       file_name = excluded.file_name,
       mime_type = excluded.mime_type,
       file_size_bytes = excluded.file_size_bytes,
       blob_ref = excluded.blob_ref,
       updated_at = excluded.updated_at`
  );

  db.run('BEGIN IMMEDIATE TRANSACTION');
  try {
    for (const entry of validEntries) {
      const fName = String(entry.fileName || params.defaultFileName || 'DTR.pdf').slice(0, 160);
      upsertStmt.run([
        entry.monthKey,
        entry.employeeId.trim(),
        fName,
        params.mimeType || 'application/pdf',
        Math.max(0, Math.round(params.fileSizeBytes || 0)),
        params.blobRef,
        now,
      ]);
    }
    db.run('COMMIT');
  } catch (err) {
    try {
      db.run('ROLLBACK');
    } catch {
      // Ignore rollback errors
    }
    throw err;
  } finally {
    upsertStmt.free();
  }

  persistDbAtomic();

  if (oldRefsToCheck.size > 0) {
    const countStmt = db.prepare(
      'SELECT COUNT(*) FROM dtr_source_files WHERE blob_ref = ?'
    );
    try {
      for (const oldRef of oldRefsToCheck) {
        countStmt.bind([oldRef]);
        let count = 0;
        if (countStmt.step()) {
          count = Number(countStmt.get()[0] || 0);
        }
        countStmt.reset();
        if (count === 0) {
          deleteBlobRef(oldRef);
        }
      }
    } finally {
      countStmt.free();
    }
  }

  return { updated: validEntries.length };
}

export async function getDtrSourceFileRecord(
  monthKey: string,
  employeeId: string
): Promise<DtrSourceFileRecord | null> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey) || !employeeId.trim()) {
    return null;
  }
  const db = await getDb();
  const stmt = db.prepare(
    `SELECT month_key, employee_id, file_name, mime_type, file_size_bytes, blob_ref, updated_at
     FROM dtr_source_files
     WHERE month_key = ? AND employee_id = ?`
  );
  try {
    stmt.bind([monthKey, employeeId.trim()]);
    if (!stmt.step()) return null;
    const row = stmt.get();
    const blobRef = String(row[5] || '');
    const target = resolveBlobDownloadTarget(blobRef, String(row[3] || 'application/pdf'));
    if (!target) return null;
    return {
      monthKey: String(row[0] || monthKey),
      employeeId: String(row[1] || employeeId),
      fileName: String(row[2] || 'DTR.pdf'),
      mimeType: String(row[3] || 'application/pdf'),
      fileSizeBytes: Number(row[4] || 0),
      blobRef,
      updatedAt: String(row[6] || ''),
    };
  } finally {
    stmt.free();
  }
}

export async function listStoredDtrSourceKeys(): Promise<string[]> {
  const db = await getDb();
  const stmt = db.prepare(
    'SELECT month_key, employee_id, mime_type, blob_ref FROM dtr_source_files'
  );
  const keys: string[] = [];
  try {
    while (stmt.step()) {
      const row = stmt.get();
      const monthKey = String(row[0] || '');
      const employeeId = String(row[1] || '');
      const mimeType = String(row[2] || 'application/pdf');
      const blobRef = String(row[3] || '');
      if (monthKey && employeeId && resolveBlobDownloadTarget(blobRef, mimeType)) {
        keys.push(`${monthKey}::${employeeId}`);
      }
    }
  } finally {
    stmt.free();
  }
  return keys;
}
