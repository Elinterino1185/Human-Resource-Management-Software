var __defProp = Object.defineProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// server.ts
import dotenv from "dotenv";
import "dotenv/config";
import crypto3 from "crypto";
import express5 from "express";
import fs4 from "fs";
import http from "http";
import path4 from "path";
import { fileURLToPath as fileURLToPath2 } from "url";
import { GoogleGenAI } from "@google/genai";

// serverSqlite.ts
import fs from "fs";
import { createRequire } from "module";
import path from "path";
import initSqlJs from "sql.js";
var nodeRequire = typeof __require === "function" && typeof __require.resolve === "function" ? __require : createRequire(import.meta.url);
var DB_FILENAME = "payroll-reports.db";
var SQLITE_HEADER = Buffer.from("SQLite format 3\0", "ascii");
var sqlStatic = null;
var dbInstance = null;
var dbDataDir = "";
var dbFilePath = "";
var initPromise = null;
function resolveWasmDir() {
  const entry = nodeRequire.resolve("sql.js/dist/sql-wasm.js");
  const dir = path.dirname(entry);
  const unpackedDir = dir.replace(/app\.asar([\\/])/i, "app.asar.unpacked$1");
  return unpackedDir !== dir && fs.existsSync(unpackedDir) ? unpackedDir : dir;
}
function ensureSchema(db2) {
  db2.run(`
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
  `);
  const ensureColumns = (table, columns) => {
    const stmt = db2.prepare(`PRAGMA table_info(${table})`);
    const existing = /* @__PURE__ */ new Set();
    try {
      while (stmt.step()) {
        const row = stmt.getAsObject();
        if (typeof row.name === "string") existing.add(row.name);
      }
    } finally {
      stmt.free();
    }
    for (const [col, colDef] of columns) {
      if (!existing.has(col)) {
        db2.run(`ALTER TABLE ${table} ADD COLUMN ${col} ${colDef}`);
      }
    }
  };
  ensureColumns("hr_leave_applications", [
    ["leave_detail_option", "TEXT NOT NULL DEFAULT ''"],
    ["sick_illness", "TEXT NOT NULL DEFAULT ''"],
    ["vl_earned", "REAL NOT NULL DEFAULT 0"],
    ["vl_less", "REAL NOT NULL DEFAULT 0"],
    ["sl_earned", "REAL NOT NULL DEFAULT 0"],
    ["sl_less", "REAL NOT NULL DEFAULT 0"],
    ["credits_as_of", "TEXT NOT NULL DEFAULT ''"],
    ["recommended_action", "TEXT NOT NULL DEFAULT 'For approval'"],
    ["endorsed_by", "TEXT NOT NULL DEFAULT ''"],
    ["endorsed_at", "TEXT NOT NULL DEFAULT ''"]
  ]);
  ensureColumns("hr_travel_authorities", [
    ["permanent_station", "TEXT NOT NULL DEFAULT ''"],
    ["host_of_activity", "TEXT NOT NULL DEFAULT ''"],
    ["recommending_authority", "TEXT NOT NULL DEFAULT ''"],
    ["recommended_at", "TEXT NOT NULL DEFAULT ''"]
  ]);
}
function persistDbAtomic() {
  if (!dbInstance || !dbFilePath || !dbDataDir) return;
  if (!dbFilePath.startsWith(dbDataDir + path.sep)) {
    throw new Error("Database path outside configured data directory.");
  }
  if (!fs.existsSync(dbDataDir)) {
    fs.mkdirSync(dbDataDir, { recursive: true });
  }
  const bytes = Buffer.from(dbInstance.export());
  const tmpPath = `${dbFilePath}.tmp`;
  fs.writeFileSync(tmpPath, bytes);
  fs.renameSync(tmpPath, dbFilePath);
}
async function initSqliteStore(dataDir) {
  const resolvedDir = path.resolve(dataDir);
  const resolvedFile = path.resolve(resolvedDir, DB_FILENAME);
  if (!resolvedFile.startsWith(resolvedDir + path.sep)) {
    throw new Error("Invalid database directory.");
  }
  dbDataDir = resolvedDir;
  dbFilePath = resolvedFile;
  if (dbInstance) return;
  if (!initPromise) {
    initPromise = (async () => {
      if (!fs.existsSync(dbDataDir)) {
        fs.mkdirSync(dbDataDir, { recursive: true });
      }
      const wasmDir = resolveWasmDir();
      sqlStatic = await initSqlJs({
        locateFile: (file) => path.join(wasmDir, file)
      });
      const existingBytes = fs.existsSync(dbFilePath) ? fs.readFileSync(dbFilePath) : null;
      const db2 = existingBytes ? new sqlStatic.Database(new Uint8Array(existingBytes)) : new sqlStatic.Database();
      ensureSchema(db2);
      dbInstance = db2;
      if (!existingBytes) {
        persistDbAtomic();
      }
      return db2;
    })();
  }
  await initPromise;
}
async function getDb() {
  if (!dbInstance) {
    if (!dbDataDir) {
      throw new Error("SQLite store is not initialized yet.");
    }
    await initSqliteStore(dbDataDir);
  }
  if (!dbInstance) {
    throw new Error("Failed to open SQLite database.");
  }
  return dbInstance;
}
async function getSqliteDbHandle() {
  const db2 = await getDb();
  ensureSchema(db2);
  return db2;
}
function commitSqliteChanges() {
  persistDbAtomic();
}
function queryScalarInt(db2, sql2) {
  const stmt = db2.prepare(sql2);
  try {
    if (!stmt.step()) return 0;
    const row = stmt.get();
    return Number(row[0] || 0);
  } finally {
    stmt.free();
  }
}
async function getSqliteDbStats() {
  const db2 = await getDb();
  const snapshotCount = queryScalarInt(db2, "SELECT COUNT(*) FROM report_history");
  const monthlyPeriodCount = queryScalarInt(db2, "SELECT COUNT(*) FROM monthly_sheets");
  let sizeBytes = 0;
  try {
    if (fs.existsSync(dbFilePath)) {
      sizeBytes = fs.statSync(dbFilePath).size;
    }
  } catch {
    sizeBytes = 0;
  }
  return {
    dbEngine: "sqlite",
    dbFileName: DB_FILENAME,
    sizeBytes,
    snapshotCount,
    monthlyPeriodCount
  };
}
function readKvJson(db2, key) {
  const stmt = db2.prepare("SELECT value_json FROM workspace_kv WHERE key = ?");
  try {
    stmt.bind([key]);
    if (!stmt.step()) return null;
    const row = stmt.get();
    return JSON.parse(String(row[0]));
  } catch {
    return null;
  } finally {
    stmt.free();
  }
}
function writeKvJson(db2, key, value, updatedAt) {
  const stmt = db2.prepare(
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
async function loadAllSqliteState() {
  const db2 = await getDb();
  const employees = readKvJson(db2, "employees");
  const settings = readKvJson(db2, "settings");
  const range = readKvJson(
    db2,
    "dataset_range"
  );
  const sheetsByMonth = {};
  const sheetsStmt = db2.prepare("SELECT month_key, sheets_json FROM monthly_sheets");
  try {
    while (sheetsStmt.step()) {
      const row = sheetsStmt.get();
      const mKey = String(row[0] || "");
      if (!mKey) continue;
      try {
        sheetsByMonth[mKey] = JSON.parse(String(row[1]));
      } catch {
      }
    }
  } finally {
    sheetsStmt.free();
  }
  const history = [];
  const histStmt = db2.prepare(
    "SELECT snapshot_json FROM report_history ORDER BY created_at DESC"
  );
  try {
    while (histStmt.step()) {
      const row = histStmt.get();
      try {
        history.push(JSON.parse(String(row[0])));
      } catch {
      }
    }
  } finally {
    histStmt.free();
  }
  const dbStats = await getSqliteDbStats();
  const hasData = employees !== null || settings !== null || Object.keys(sheetsByMonth).length > 0 || history.length > 0;
  return {
    hasData,
    dbStats,
    employees,
    settings,
    dataSetStartRow: typeof range?.startRow === "number" && range.startRow >= 1 ? range.startRow : null,
    dataSetEndRow: typeof range?.endRow === "number" && range.endRow >= 1 ? range.endRow : null,
    sheetsByMonth,
    history
  };
}
async function saveSqliteWorkspace(params) {
  const db2 = await getDb();
  const now = (/* @__PURE__ */ new Date()).toISOString();
  db2.run("BEGIN TRANSACTION");
  try {
    if (Array.isArray(params.employees)) {
      writeKvJson(db2, "employees", params.employees, now);
    }
    if (params.settings && typeof params.settings === "object") {
      writeKvJson(db2, "settings", params.settings, now);
    }
    if (typeof params.dataSetStartRow === "number") {
      writeKvJson(
        db2,
        "dataset_range",
        {
          startRow: params.dataSetStartRow,
          endRow: params.dataSetEndRow ?? null
        },
        now
      );
    }
    db2.run("COMMIT");
  } catch (err) {
    db2.run("ROLLBACK");
    throw err;
  }
  persistDbAtomic();
  return getSqliteDbStats();
}
async function saveSqliteMonthSheets(monthKey, monthSheets) {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    throw new Error("Invalid month key format.");
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const db2 = await getDb();
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const keysCount = Object.keys(monthSheets || {}).length;
  if (keysCount === 0) {
    const delStmt = db2.prepare("DELETE FROM monthly_sheets WHERE month_key = ?");
    try {
      delStmt.run([monthKey]);
    } finally {
      delStmt.free();
    }
  } else {
    const upsertStmt = db2.prepare(
      `INSERT INTO monthly_sheets (month_key, year, month, sheets_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(month_key) DO UPDATE SET
         year = excluded.year,
         month = excluded.month,
         sheets_json = excluded.sheets_json,
         updated_at = excluded.updated_at`
    );
    try {
      upsertStmt.run([monthKey, year, month, JSON.stringify(monthSheets), now]);
    } finally {
      upsertStmt.free();
    }
  }
  persistDbAtomic();
  return getSqliteDbStats();
}
async function saveAllSqliteSheets(sheetsByMonth) {
  const db2 = await getDb();
  const now = (/* @__PURE__ */ new Date()).toISOString();
  db2.run("BEGIN TRANSACTION");
  try {
    db2.run("DELETE FROM monthly_sheets");
    const stmt = db2.prepare(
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
          JSON.stringify(monthSheets),
          now
        ]);
      }
    } finally {
      stmt.free();
    }
    db2.run("COMMIT");
  } catch (err) {
    db2.run("ROLLBACK");
    throw err;
  }
  persistDbAtomic();
  return getSqliteDbStats();
}
async function upsertSqliteHistorySnapshot(snapshot) {
  const db2 = await getDb();
  const stmt = db2.prepare(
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
      JSON.stringify(snapshot)
    ]);
  } finally {
    stmt.free();
  }
  persistDbAtomic();
  return getSqliteDbStats();
}
async function deleteSqliteHistorySnapshot(id) {
  const db2 = await getDb();
  const stmt = db2.prepare("DELETE FROM report_history WHERE id = ?");
  try {
    stmt.run([id]);
  } finally {
    stmt.free();
  }
  persistDbAtomic();
  return getSqliteDbStats();
}
async function exportSqliteDatabaseBuffer() {
  const db2 = await getDb();
  persistDbAtomic();
  return {
    buffer: Buffer.from(db2.export()),
    fileName: DB_FILENAME
  };
}
async function importSqliteDatabaseBuffer(rawBuffer) {
  if (rawBuffer.length < 100 || !rawBuffer.subarray(0, 16).equals(SQLITE_HEADER)) {
    throw new Error("The uploaded file is not a valid SQLite (.db) database.");
  }
  await getDb();
  if (!sqlStatic) {
    throw new Error("SQLite runtime not available.");
  }
  let candidateDb = null;
  try {
    candidateDb = new sqlStatic.Database(new Uint8Array(rawBuffer));
    const tableStmt = candidateDb.prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name IN ('workspace_kv', 'monthly_sheets', 'report_history')`
    );
    const found = /* @__PURE__ */ new Set();
    try {
      while (tableStmt.step()) {
        found.add(String(tableStmt.get()[0]));
      }
    } finally {
      tableStmt.free();
    }
    if (!found.has("workspace_kv") || !found.has("monthly_sheets") || !found.has("report_history")) {
      throw new Error(
        "This SQLite file does not match the Payroll Reports Generator database schema."
      );
    }
    ensureSchema(candidateDb);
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

// src/routes/hrRoutes.ts
import express2 from "express";

// src/db/hrService.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import { and, desc, eq, or, sql } from "drizzle-orm";

// src/db/index.ts
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

// src/db/schema.ts
var schema_exports = {};
__export(schema_exports, {
  hr201Documents: () => hr201Documents,
  hrEmployeeAccounts: () => hrEmployeeAccounts,
  hrLeaveApplications: () => hrLeaveApplications,
  hrPersonnelRecords: () => hrPersonnelRecords,
  hrTravelAuthorities: () => hrTravelAuthorities,
  payrollWorkspace: () => payrollWorkspace,
  users: () => users
});
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp
} from "drizzle-orm/pg-core";
var users = pgTable("users", {
  id: serial("id").primaryKey(),
  uid: text("uid").notNull().unique(),
  email: text("email").notNull(),
  createdAt: timestamp("created_at").defaultNow()
});
var payrollWorkspace = pgTable("payroll_workspace", {
  id: serial("id").primaryKey(),
  userId: text("user_id").notNull().unique(),
  dataJson: jsonb("data_json").notNull(),
  updatedAt: timestamp("updated_at").defaultNow()
});
var hrPersonnelRecords = pgTable("hr_personnel_records", {
  id: serial("id").primaryKey(),
  employeeKey: text("employee_key").notNull().unique(),
  empNo: text("emp_no").notNull().default(""),
  fullName: text("full_name").notNull(),
  department: text("department").notNull().default("JHS"),
  positionTitle: text("position_title").notNull().default(""),
  plantillaItemNo: text("plantilla_item_no").notNull().default(""),
  employmentStatus: text("employment_status").notNull().default("Permanent"),
  salaryGrade: text("salary_grade").notNull().default(""),
  stepIncrement: text("step_increment").notNull().default("Step 1"),
  dateOfOriginalAppointment: text("date_of_original_appointment").notNull().default(""),
  dateOfLastPromotion: text("date_of_last_promotion").notNull().default(""),
  tin: text("tin").notNull().default(""),
  gsisNo: text("gsis_no").notNull().default(""),
  philhealthNo: text("philhealth_no").notNull().default(""),
  pagibigNo: text("pagibig_no").notNull().default(""),
  prcLicenseNo: text("prc_license_no").notNull().default(""),
  prcExpiryDate: text("prc_expiry_date").notNull().default(""),
  highestEducation: text("highest_education").notNull().default(""),
  eligibility: text("eligibility").notNull().default(""),
  bloodType: text("blood_type").notNull().default(""),
  mobileNumber: text("mobile_number").notNull().default(""),
  email: text("email").notNull().default(""),
  residentialAddress: text("residential_address").notNull().default(""),
  emergencyContactName: text("emergency_contact_name").notNull().default(""),
  emergencyContactRelation: text("emergency_contact_relation").notNull().default(""),
  emergencyContactPhone: text("emergency_contact_phone").notNull().default(""),
  notes: text("notes").notNull().default(""),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var hr201Documents = pgTable("hr_201_documents", {
  id: serial("id").primaryKey(),
  employeeKey: text("employee_key").notNull(),
  employeeName: text("employee_name").notNull(),
  category: text("category").notNull(),
  documentTitle: text("document_title").notNull(),
  documentNumber: text("document_number").notNull().default(""),
  dateIssued: text("date_issued").notNull().default(""),
  expiryDate: text("expiry_date").notNull().default(""),
  fileName: text("file_name").notNull().default(""),
  mimeType: text("mime_type").notNull().default(""),
  fileSizeBytes: integer("file_size_bytes").notNull().default(0),
  fileDataUrl: text("file_data_url").notNull().default(""),
  verificationStatus: text("verification_status").notNull().default("Pending"),
  remarks: text("remarks").notNull().default(""),
  uploadedBy: text("uploaded_by").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull()
});
var hrLeaveApplications = pgTable("hr_leave_applications", {
  id: serial("id").primaryKey(),
  controlNo: text("control_no").notNull().unique(),
  employeeKey: text("employee_key").notNull(),
  employeeName: text("employee_name").notNull(),
  empNo: text("emp_no").notNull().default(""),
  department: text("department").notNull().default("JHS"),
  positionTitle: text("position_title").notNull().default(""),
  monthlySalary: doublePrecision("monthly_salary").notNull().default(0),
  leaveTypeId: text("leave_type_id").notNull(),
  leaveTypeLabel: text("leave_type_label").notNull(),
  withPay: boolean("with_pay").notNull().default(true),
  dateFiled: text("date_filed").notNull(),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  workingDays: doublePrecision("working_days").notNull().default(1),
  commutation: text("commutation").notNull().default("Not Requested"),
  locationDetail: text("location_detail").notNull().default(""),
  reason: text("reason").notNull().default(""),
  creditBalanceAtFiling: doublePrecision("credit_balance_at_filing").notNull().default(0),
  status: text("status").notNull().default("Pending"),
  approverName: text("approver_name").notNull().default(""),
  approverRemarks: text("approver_remarks").notNull().default(""),
  decidedAt: text("decided_at").notNull().default(""),
  postedToDtr: boolean("posted_to_dtr").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var hrTravelAuthorities = pgTable("hr_travel_authorities", {
  id: serial("id").primaryKey(),
  controlNo: text("control_no").notNull().unique(),
  employeeKey: text("employee_key").notNull(),
  employeeName: text("employee_name").notNull(),
  empNo: text("emp_no").notNull().default(""),
  department: text("department").notNull().default("JHS"),
  positionTitle: text("position_title").notNull().default(""),
  accompanyingPersonnel: jsonb("accompanying_personnel").notNull().default([]),
  dateFiled: text("date_filed").notNull(),
  travelScope: text("travel_scope").notNull().default("Within Division"),
  travelType: text("travel_type").notNull().default("Official Business"),
  destination: text("destination").notNull(),
  venue: text("venue").notNull().default(""),
  purpose: text("purpose").notNull(),
  memoReference: text("memo_reference").notNull().default(""),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  estimatedDays: doublePrecision("estimated_days").notNull().default(1),
  fundSource: text("fund_source").notNull().default("School MOOE"),
  estimatedExpense: doublePrecision("estimated_expense").notNull().default(0),
  itineraryNotes: text("itinerary_notes").notNull().default(""),
  status: text("status").notNull().default("Pending"),
  approverName: text("approver_name").notNull().default(""),
  approverRemarks: text("approver_remarks").notNull().default(""),
  decidedAt: text("decided_at").notNull().default(""),
  postedToDtr: boolean("posted_to_dtr").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var hrEmployeeAccounts = pgTable("hr_employee_accounts", {
  id: serial("id").primaryKey(),
  employeeKey: text("employee_key").notNull().unique(),
  employeeName: text("employee_name").notNull(),
  empNo: text("emp_no").notNull().default(""),
  department: text("department").notNull().default("JHS"),
  positionTitle: text("position_title").notNull().default(""),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull().default(""),
  googleEmail: text("google_email").notNull().default(""),
  active: boolean("active").notNull().default(true),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  lastLoginAt: text("last_login_at").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});

// src/db/index.ts
var createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env["SQL_HOST"],
      user: process.env["SQL_USER"],
      password: process.env["SQL_PASSWORD"],
      database: process.env["SQL_DB_NAME"],
      max: 10,
      connectionTimeoutMillis: 15e3
    });
    global._postgresPool.on("error", (err) => {
      console.error("Unexpected error on idle SQL pool client:", err);
    });
  }
  return global._postgresPool;
};
function isCloudSqlConfigured() {
  return Boolean(process.env["SQL_HOST"]?.trim() && process.env["SQL_DB_NAME"]?.trim());
}
var pool = createPool();
var db = drizzle(pool, { schema: schema_exports });

// src/utils/hrRules.ts
var HR_201_CHECKLIST = [
  {
    id: "pds",
    label: "Personal Data Sheet (CS Form 212)",
    required: true,
    shortDesc: "Updated notarized PDS with Work Experience Sheet"
  },
  {
    id: "appointment",
    label: "Appointment Paper (CS Form 33-B)",
    required: true,
    shortDesc: "Original or latest promotional appointment"
  },
  {
    id: "oath_of_office",
    label: "Oath of Office & Assumption",
    required: true,
    shortDesc: "Sworn oath and Certification of Assumption to Duty"
  },
  {
    id: "service_record",
    label: "Updated Service Record",
    required: true,
    shortDesc: "Certified government service history"
  },
  {
    id: "prc_license",
    label: "PRC License / Valid ID",
    required: true,
    shortDesc: "Active professional license or government ID"
  },
  {
    id: "eligibility",
    label: "Certificate of Eligibility",
    required: true,
    shortDesc: "LET / CSC Eligibility rating certificate"
  },
  {
    id: "tor_diploma",
    label: "Transcript of Records & Diploma",
    required: true,
    shortDesc: "Official college or graduate school credentials"
  },
  {
    id: "saln",
    label: "SALN (Annual Filing)",
    required: true,
    shortDesc: "Statement of Assets, Liabilities, and Net Worth"
  },
  {
    id: "medical",
    label: "Medical Certificate (CS Form 211)",
    required: false,
    shortDesc: "Physical exam and neuro-psychiatric clearance"
  },
  {
    id: "nbi_clearance",
    label: "NBI Clearance",
    required: false,
    shortDesc: "Valid national clearance certificate"
  },
  {
    id: "ipcrf",
    label: "IPCRF / Performance Rating",
    required: false,
    shortDesc: "Latest school year performance commitment & rating"
  },
  {
    id: "pdf_cert",
    label: "Trainings & Certificates",
    required: false,
    shortDesc: "INSET, LAC, seminars, and commendations"
  },
  {
    id: "other",
    label: "Other Supporting Record",
    required: false,
    shortDesc: "Memoranda, notices of salary adjustment, etc."
  }
];
var HR_REQUIRED_201_CATEGORIES = HR_201_CHECKLIST.filter(
  (item) => item.required
).map((item) => item.id);
var HR_TRAVEL_SCOPES = [
  "Within Division",
  "Outside Division / Regional",
  "National / Inter-Region",
  "International"
];
var HR_TRAVEL_TYPES = [
  "Official Business",
  "Official Time Only",
  "Personal"
];
var HR_TRAVEL_FUND_SOURCES = [
  "School MOOE",
  "Division / Regional Fund",
  "Central Office Fund",
  "LGU / SEF",
  "Personal Expense",
  "No Expense"
];
function isValidIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
function calculateWorkingDaysInclusive(startDate, endDate, holidayIsoDates = /* @__PURE__ */ new Set()) {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) return 0;
  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);
  const start = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  if (end.getTime() < start.getTime()) return 0;
  let count = 0;
  const cursor = new Date(start.getTime());
  const MAX_DAYS = 400;
  let steps = 0;
  while (cursor.getTime() <= end.getTime() && steps < MAX_DAYS) {
    const dayOfWeek = cursor.getUTCDay();
    const iso = cursor.toISOString().slice(0, 10);
    if (dayOfWeek !== 0 && dayOfWeek !== 6 && !holidayIsoDates.has(iso)) {
      count += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    steps += 1;
  }
  return count;
}
function calculateCalendarDaysInclusive(startDate, endDate) {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) return 0;
  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);
  const start = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  if (end.getTime() < start.getTime()) return 0;
  const diffDays = Math.floor((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1e3));
  return diffDays + 1;
}
function compute201Completeness(docs) {
  const presentSet = new Set(docs.map((d) => d.category));
  const missingCategories = HR_REQUIRED_201_CATEGORIES.filter((cat) => !presentSet.has(cat));
  const totalRequired = HR_REQUIRED_201_CATEGORIES.length;
  const presentRequired = totalRequired - missingCategories.length;
  const percentage = totalRequired > 0 ? Math.round(presentRequired / totalRequired * 100) : 100;
  return { presentRequired, totalRequired, percentage, missingCategories };
}
function formatControlNumber(prefix, year, sequence) {
  return `${prefix}-${year}-${String(Math.max(1, sequence)).padStart(4, "0")}`;
}
function formatShortDateRange(startDate, endDate) {
  if (!isValidIsoDate(startDate)) return startDate || "\u2014";
  const fmt = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC"
    });
  };
  if (!isValidIsoDate(endDate) || startDate === endDate) return fmt(startDate);
  return `${fmt(startDate)} \u2013 ${fmt(endDate)}`;
}
function sanitizeUploadFileName(raw) {
  const base = String(raw || "document").replace(/\\/g, "/").split("/").pop() || "document";
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "_").trim().slice(0, 140);
  return cleaned || "document";
}
var ALLOWED_201_MIME_TYPES = /* @__PURE__ */ new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp"
]);
function validate201FileDataUrl(dataUrl) {
  if (!dataUrl) return { ok: true, mimeType: "", approxBytes: 0 };
  const match = dataUrl.match(/^data:([a-zA-Z0-9.+\-\/]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    return {
      ok: false,
      mimeType: "",
      approxBytes: 0,
      error: "Attached file must be a valid base64-encoded PDF, JPEG, PNG, or WebP."
    };
  }
  const mimeType = match[1].toLowerCase();
  if (!ALLOWED_201_MIME_TYPES.has(mimeType)) {
    return {
      ok: false,
      mimeType,
      approxBytes: 0,
      error: "Only PDF, JPEG, PNG, and WebP files are accepted for 201 File uploads."
    };
  }
  const cleanB64 = match[2].replace(/\s+/g, "");
  const padding = cleanB64.endsWith("==") ? 2 : cleanB64.endsWith("=") ? 1 : 0;
  const approxBytes = Math.max(0, Math.floor(cleanB64.length * 3 / 4) - padding);
  const MAX_BYTES = 5 * 1024 * 1024;
  if (approxBytes > MAX_BYTES) {
    return {
      ok: false,
      mimeType,
      approxBytes,
      error: "File size exceeds the 5 MB limit for 201 File attachments."
    };
  }
  return { ok: true, mimeType, approxBytes };
}
var HR_LOCATOR_TYPES = [
  "On Official Business",
  "On Official Time",
  "Personal"
];
function hasOfficialTrackingNumber(controlNo) {
  const clean = String(controlNo || "").trim();
  return /^(LA|AT|LS)-\d{4}-\d{4}$/.test(clean);
}
function nextTrackingSequence(controlNo) {
  const match = String(controlNo || "").match(/-(\d+)$/);
  if (!match) return 1;
  const num = Number(match[1]);
  return Number.isSafeInteger(num) ? num + 1 : 1;
}
function validateDecisionPayload(inputOrAction, remarksParam) {
  let action = "";
  let remarks = "";
  if (typeof inputOrAction === "string") {
    action = inputOrAction.trim();
    remarks = String(remarksParam || "").trim();
  } else if (inputOrAction && typeof inputOrAction === "object") {
    const obj = inputOrAction;
    action = String(obj.action || obj.decision || "").trim();
    remarks = String(obj.remarks !== void 0 ? obj.remarks : remarksParam || "").trim();
  }
  if (action !== "Approved" && action !== "Disapproved") {
    return { ok: false, error: "Action must be Approved or Disapproved." };
  }
  if (action === "Disapproved" && !remarks) {
    return { ok: false, error: "Please provide a reason or remarks when disapproving a request." };
  }
  return { ok: true, action, remarks };
}

// src/db/hrSqliteStore.ts
import { randomUUID } from "node:crypto";

// src/utils/hrSyncRules.ts
var PRIVATE_HOSTNAME_RE = /^(localhost|.*\.localhost|.*\.local|metadata\.google\.internal|metadata\.internal|0\.0\.0\.0|\[?::1\]?|\[?::\]?)$/i;
function isPrivateOrLoopbackIpv4(ip) {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}
function isPrivateOrLoopbackIpv6(ip) {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (lower === "::1" || lower === "::" || lower === "0:0:0:0:0:0:0:1") return true;
  if (lower.startsWith("fc") || lower.startsWith("fd")) return true;
  if (lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb")) {
    return true;
  }
  if (lower.startsWith("::ffff:")) {
    const mappedV4 = lower.slice(7);
    if (isPrivateOrLoopbackIpv4(mappedV4)) return true;
  }
  return false;
}
function isPrivateOrLoopbackIp(ip) {
  if (!ip) return true;
  return ip.includes(":") ? isPrivateOrLoopbackIpv6(ip) : isPrivateOrLoopbackIpv4(ip);
}
function validateSyncServerUrl(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) {
    return { ok: false, origin: "", error: "Enter the hosted web portal URL (starting with https://)." };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, origin: "", error: "Enter a valid web portal URL (for example, https://your-portal.run.app)." };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, origin: "", error: "Portal URL must use HTTPS (https://) to protect credentials and employee records." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, origin: "", error: "Remove any embedded username or password from the URL." };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || PRIVATE_HOSTNAME_RE.test(host)) {
    return { ok: false, origin: "", error: "Localhost or internal network URLs are not allowed for remote portal sync." };
  }
  if (isPrivateOrLoopbackIp(host)) {
    return { ok: false, origin: "", error: "Private or loopback IP addresses are not allowed for remote portal sync." };
  }
  return { ok: true, origin: parsed.origin };
}
function buildDocumentSyncKey(doc) {
  return [
    doc.employeeKey.trim().toLowerCase(),
    doc.category.trim().toLowerCase(),
    doc.documentTitle.trim().toLowerCase(),
    String(doc.documentNumber || "").trim().toLowerCase(),
    String(doc.createdAt || "").slice(0, 19)
  ].join("|");
}
function validateSyncSnapshotPayload(input) {
  if (!input || typeof input !== "object") {
    return { ok: false, error: "Snapshot file must be a JSON object." };
  }
  const obj = input;
  if (obj.schemaVersion !== 1) {
    return { ok: false, error: "Unsupported HR sync snapshot version." };
  }
  const personnel = Array.isArray(obj.personnel) ? obj.personnel : null;
  const documents = Array.isArray(obj.documents) ? obj.documents : null;
  const leaves = Array.isArray(obj.leaves) ? obj.leaves : null;
  const travels = Array.isArray(obj.travels) ? obj.travels : null;
  const locators = Array.isArray(obj.locators) ? obj.locators : [];
  const accounts = Array.isArray(obj.accounts) ? obj.accounts : null;
  if (!personnel || !documents || !leaves || !travels || !accounts) {
    return { ok: false, error: "Snapshot file is missing required HR record collections." };
  }
  return {
    ok: true,
    snapshot: {
      schemaVersion: 1,
      exportedAt: typeof obj.exportedAt === "string" ? obj.exportedAt : (/* @__PURE__ */ new Date()).toISOString(),
      sourceUrl: typeof obj.sourceUrl === "string" ? obj.sourceUrl.slice(0, 300) : void 0,
      personnel,
      documents,
      leaves,
      travels,
      locators,
      accounts
    }
  };
}

// src/db/hrSqliteStore.ts
function allRows(db2, sql2, params = []) {
  const stmt = db2.prepare(sql2);
  const rows = [];
  try {
    if (params.length > 0) stmt.bind(params);
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    return rows;
  } finally {
    stmt.free();
  }
}
function oneRow(db2, sql2, params = []) {
  const stmt = db2.prepare(sql2);
  try {
    if (params.length > 0) stmt.bind(params);
    if (!stmt.step()) return null;
    return stmt.getAsObject();
  } finally {
    stmt.free();
  }
}
function runStmt(db2, sql2, params = []) {
  const stmt = db2.prepare(sql2);
  try {
    stmt.run(params);
  } finally {
    stmt.free();
  }
}
function s(v, max = 400) {
  return String(v ?? "").trim().slice(0, max);
}
function str(v) {
  return typeof v === "string" ? v : v == null ? "" : String(v);
}
function mapPersonnel(row) {
  return {
    id: Number(row["id"]),
    employeeKey: str(row["employee_key"]),
    empNo: str(row["emp_no"]),
    fullName: str(row["full_name"]),
    department: str(row["department"]) || "JHS",
    positionTitle: str(row["position_title"]),
    plantillaItemNo: str(row["plantilla_item_no"]),
    employmentStatus: str(row["employment_status"]) || "Permanent",
    salaryGrade: str(row["salary_grade"]),
    stepIncrement: str(row["step_increment"]) || "Step 1",
    dateOfOriginalAppointment: str(row["date_of_original_appointment"]),
    dateOfLastPromotion: str(row["date_of_last_promotion"]),
    tin: str(row["tin"]),
    gsisNo: str(row["gsis_no"]),
    philhealthNo: str(row["philhealth_no"]),
    pagibigNo: str(row["pagibig_no"]),
    prcLicenseNo: str(row["prc_license_no"]),
    prcExpiryDate: str(row["prc_expiry_date"]),
    highestEducation: str(row["highest_education"]),
    eligibility: str(row["eligibility"]),
    bloodType: str(row["blood_type"]),
    mobileNumber: str(row["mobile_number"]),
    email: str(row["email"]),
    residentialAddress: str(row["residential_address"]),
    emergencyContactName: str(row["emergency_contact_name"]),
    emergencyContactRelation: str(row["emergency_contact_relation"]),
    emergencyContactPhone: str(row["emergency_contact_phone"]),
    notes: str(row["notes"]),
    updatedAt: str(row["updated_at"]) || void 0
  };
}
function mapDoc(row) {
  const status = str(row["verification_status"]);
  const fileUrl = str(row["file_data_url"]);
  const hasFileCol = row["has_file"];
  return {
    id: Number(row["id"]),
    employeeKey: str(row["employee_key"]),
    employeeName: str(row["employee_name"]),
    category: str(row["category"]),
    documentTitle: str(row["document_title"]),
    documentNumber: str(row["document_number"]),
    dateIssued: str(row["date_issued"]),
    expiryDate: str(row["expiry_date"]),
    fileName: str(row["file_name"]),
    mimeType: str(row["mime_type"]),
    fileSizeBytes: Number(row["file_size_bytes"] || 0),
    hasFile: hasFileCol !== void 0 ? Boolean(Number(hasFileCol)) : fileUrl.length > 0,
    verificationStatus: ["Pending", "Verified", "Needs Renewal"].includes(status) ? status : "Pending",
    remarks: str(row["remarks"]),
    uploadedBy: str(row["uploaded_by"]),
    createdAt: str(row["created_at"]) || (/* @__PURE__ */ new Date()).toISOString()
  };
}
function mapLeave(row) {
  return {
    id: Number(row["id"]),
    controlNo: str(row["control_no"]),
    employeeKey: str(row["employee_key"]),
    employeeName: str(row["employee_name"]),
    empNo: str(row["emp_no"]),
    department: str(row["department"]) || "JHS",
    positionTitle: str(row["position_title"]),
    monthlySalary: Number(row["monthly_salary"] || 0),
    leaveTypeId: str(row["leave_type_id"]),
    leaveTypeLabel: str(row["leave_type_label"]),
    withPay: Boolean(Number(row["with_pay"])),
    dateFiled: str(row["date_filed"]),
    startDate: str(row["start_date"]),
    endDate: str(row["end_date"]),
    workingDays: Number(row["working_days"] || 1),
    commutation: str(row["commutation"]) === "Requested" ? "Requested" : "Not Requested",
    locationDetail: str(row["location_detail"]),
    leaveDetailOption: str(row["leave_detail_option"]),
    sickIllness: str(row["sick_illness"]),
    reason: str(row["reason"]),
    creditBalanceAtFiling: Number(row["credit_balance_at_filing"] || 0),
    creditsAsOf: str(row["credits_as_of"]),
    endorsedBy: str(row["endorsed_by"]),
    endorsedAt: str(row["endorsed_at"]),
    status: str(row["status"]),
    approverName: str(row["approver_name"]),
    approverRemarks: str(row["approver_remarks"]),
    decidedAt: str(row["decided_at"]),
    postedToDtr: Boolean(Number(row["posted_to_dtr"])),
    createdAt: str(row["created_at"]) || (/* @__PURE__ */ new Date()).toISOString(),
    updatedAt: str(row["updated_at"]) || (/* @__PURE__ */ new Date()).toISOString()
  };
}
function mapTravel(row) {
  let accompanying = [];
  try {
    const parsed = JSON.parse(str(row["accompanying_personnel_json"]) || "[]");
    if (Array.isArray(parsed)) accompanying = parsed;
  } catch {
    accompanying = [];
  }
  return {
    id: Number(row["id"]),
    controlNo: str(row["control_no"]),
    employeeKey: str(row["employee_key"]),
    employeeName: str(row["employee_name"]),
    empNo: str(row["emp_no"]),
    department: str(row["department"]) || "JHS",
    positionTitle: str(row["position_title"]),
    permanentStation: str(row["permanent_station"]),
    accompanyingPersonnel: accompanying,
    dateFiled: str(row["date_filed"]),
    travelScope: str(row["travel_scope"]),
    travelType: str(row["travel_type"]),
    destination: str(row["destination"]),
    venue: str(row["venue"]),
    hostOfActivity: str(row["host_of_activity"]),
    purpose: str(row["purpose"]),
    memoReference: str(row["memo_reference"]),
    startDate: str(row["start_date"]),
    endDate: str(row["end_date"]),
    estimatedDays: Number(row["estimated_days"] || 1),
    fundSource: str(row["fund_source"]),
    estimatedExpense: Number(row["estimated_expense"] || 0),
    itineraryNotes: str(row["itinerary_notes"]),
    recommendingAuthority: str(row["recommending_authority"]),
    recommendedAt: str(row["recommended_at"]),
    status: str(row["status"]),
    approverName: str(row["approver_name"]),
    approverRemarks: str(row["approver_remarks"]),
    decidedAt: str(row["decided_at"]),
    postedToDtr: Boolean(Number(row["posted_to_dtr"])),
    createdAt: str(row["created_at"]) || (/* @__PURE__ */ new Date()).toISOString(),
    updatedAt: str(row["updated_at"]) || (/* @__PURE__ */ new Date()).toISOString()
  };
}
function mapLocator(row) {
  const rawType = str(row["locator_type"]);
  const locatorType = rawType === "On Official Time" || rawType === "Personal" ? rawType : "On Official Business";
  return {
    id: Number(row["id"]),
    controlNo: str(row["control_no"]),
    employeeKey: str(row["employee_key"]),
    employeeName: str(row["employee_name"]),
    empNo: str(row["emp_no"]),
    department: str(row["department"]) || "JHS",
    positionTitle: str(row["position_title"]),
    permanentStation: str(row["permanent_station"]),
    dateFiled: str(row["date_filed"]),
    locatorDate: str(row["locator_date"]),
    timeRange: str(row["time_range"]),
    locatorType,
    destination: str(row["destination"]),
    purpose: str(row["purpose"]),
    status: str(row["status"]),
    approverName: str(row["approver_name"]),
    approverRemarks: str(row["approver_remarks"]),
    decidedAt: str(row["decided_at"]),
    postedToDtr: Boolean(Number(row["posted_to_dtr"])),
    createdAt: str(row["created_at"]) || (/* @__PURE__ */ new Date()).toISOString(),
    updatedAt: str(row["updated_at"]) || (/* @__PURE__ */ new Date()).toISOString()
  };
}
function mapInternalAccount(row) {
  const createdStr = str(row["created_at"]) || (/* @__PURE__ */ new Date()).toISOString();
  const updatedStr = str(row["updated_at"]) || (/* @__PURE__ */ new Date()).toISOString();
  return {
    id: Number(row["id"]),
    employeeKey: str(row["employee_key"]),
    employeeName: str(row["employee_name"]),
    empNo: str(row["emp_no"]),
    department: str(row["department"]) || "JHS",
    positionTitle: str(row["position_title"]),
    username: str(row["username"]),
    passwordHash: str(row["password_hash"]),
    googleEmail: str(row["google_email"]),
    active: Boolean(Number(row["active"])),
    mustChangePassword: Boolean(Number(row["must_change_password"])),
    lastLoginAt: str(row["last_login_at"]),
    createdAt: new Date(createdStr),
    updatedAt: new Date(updatedStr)
  };
}
function mapPublicAccount(row) {
  const passwordHash = str(row["password_hash"]);
  return {
    id: Number(row["id"]),
    employeeKey: str(row["employee_key"]),
    employeeName: str(row["employee_name"]),
    empNo: str(row["emp_no"]),
    department: str(row["department"]) || "JHS",
    positionTitle: str(row["position_title"]),
    username: str(row["username"]),
    hasPassword: passwordHash.length > 0,
    googleEmail: str(row["google_email"]),
    active: Boolean(Number(row["active"])),
    mustChangePassword: Boolean(Number(row["must_change_password"])),
    lastLoginAt: str(row["last_login_at"]),
    createdAt: str(row["created_at"]) || (/* @__PURE__ */ new Date()).toISOString(),
    updatedAt: str(row["updated_at"]) || (/* @__PURE__ */ new Date()).toISOString()
  };
}
function upsertPersonnelStmt(db2, record, nowIso) {
  runStmt(
    db2,
    `INSERT INTO hr_personnel_records (
       employee_key, emp_no, full_name, department, position_title,
       plantilla_item_no, employment_status, salary_grade, step_increment,
       date_of_original_appointment, date_of_last_promotion,
       tin, gsis_no, philhealth_no, pagibig_no,
       prc_license_no, prc_expiry_date, highest_education, eligibility,
       blood_type, mobile_number, email, residential_address,
       emergency_contact_name, emergency_contact_relation, emergency_contact_phone,
       notes, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(employee_key) DO UPDATE SET
       emp_no = excluded.emp_no,
       full_name = excluded.full_name,
       department = excluded.department,
       position_title = excluded.position_title,
       plantilla_item_no = excluded.plantilla_item_no,
       employment_status = excluded.employment_status,
       salary_grade = excluded.salary_grade,
       step_increment = excluded.step_increment,
       date_of_original_appointment = excluded.date_of_original_appointment,
       date_of_last_promotion = excluded.date_of_last_promotion,
       tin = excluded.tin,
       gsis_no = excluded.gsis_no,
       philhealth_no = excluded.philhealth_no,
       pagibig_no = excluded.pagibig_no,
       prc_license_no = excluded.prc_license_no,
       prc_expiry_date = excluded.prc_expiry_date,
       highest_education = excluded.highest_education,
       eligibility = excluded.eligibility,
       blood_type = excluded.blood_type,
       mobile_number = excluded.mobile_number,
       email = excluded.email,
       residential_address = excluded.residential_address,
       emergency_contact_name = excluded.emergency_contact_name,
       emergency_contact_relation = excluded.emergency_contact_relation,
       emergency_contact_phone = excluded.emergency_contact_phone,
       notes = excluded.notes,
       updated_at = excluded.updated_at`,
    [
      record.employeeKey,
      record.empNo,
      record.fullName,
      record.department || "JHS",
      record.positionTitle,
      record.plantillaItemNo,
      record.employmentStatus || "Permanent",
      record.salaryGrade,
      record.stepIncrement || "Step 1",
      record.dateOfOriginalAppointment,
      record.dateOfLastPromotion,
      record.tin,
      record.gsisNo,
      record.philhealthNo,
      record.pagibigNo,
      record.prcLicenseNo,
      record.prcExpiryDate,
      record.highestEducation,
      record.eligibility,
      record.bloodType,
      record.mobileNumber,
      record.email,
      record.residentialAddress,
      record.emergencyContactName,
      record.emergencyContactRelation,
      record.emergencyContactPhone,
      record.notes,
      nowIso
    ]
  );
  const saved = oneRow(db2, "SELECT * FROM hr_personnel_records WHERE employee_key = ?", [
    record.employeeKey
  ]);
  if (!saved) throw new Error("Failed to persist personnel record in SQLite.");
  return mapPersonnel(saved);
}
async function getHrSummarySqlite() {
  const db2 = await getSqliteDbHandle();
  const personnelRows = allRows(db2, "SELECT employee_key FROM hr_personnel_records");
  const docCats = allRows(
    db2,
    "SELECT employee_key, category, verification_status FROM hr_201_documents"
  );
  const leaves = allRows(db2, "SELECT status FROM hr_leave_applications");
  const travels = allRows(db2, "SELECT status FROM hr_travel_authorities");
  const docsByEmp = /* @__PURE__ */ new Map();
  let verifiedDocuments = 0;
  for (const d of docCats) {
    if (str(d["verification_status"]) === "Verified") verifiedDocuments += 1;
    const key = str(d["employee_key"]);
    const list = docsByEmp.get(key) || [];
    list.push({ category: str(d["category"]) });
    docsByEmp.set(key, list);
  }
  const allKeys = /* @__PURE__ */ new Set([
    ...personnelRows.map((p) => str(p["employee_key"])),
    ...docsByEmp.keys()
  ]);
  let complete201Count = 0;
  for (const key of allKeys) {
    const comp = compute201Completeness(docsByEmp.get(key) || []);
    if (comp.percentage === 100) complete201Count += 1;
  }
  return {
    personnelCount: personnelRows.length,
    complete201Count,
    totalDocuments: docCats.length,
    verifiedDocuments,
    pendingLeaves: leaves.filter((l) => {
      const st = str(l["status"]);
      return st === "Pending" || st === "Endorsed";
    }).length,
    approvedLeaves: leaves.filter((l) => str(l["status"]) === "Approved").length,
    pendingTravels: travels.filter((t) => {
      const st = str(t["status"]);
      return st === "Pending" || st === "Endorsed";
    }).length,
    approvedTravels: travels.filter((t) => {
      const st = str(t["status"]);
      return st === "Approved" || st === "Completed";
    }).length
  };
}
async function listHrPersonnelSqlite() {
  const db2 = await getSqliteDbHandle();
  const rows = allRows(db2, "SELECT * FROM hr_personnel_records ORDER BY full_name ASC");
  return rows.map(mapPersonnel);
}
async function upsertHrPersonnelSqlite(record) {
  const db2 = await getSqliteDbHandle();
  const saved = upsertPersonnelStmt(db2, record, (/* @__PURE__ */ new Date()).toISOString());
  commitSqliteChanges();
  return saved;
}
async function bulkUpsertHrPersonnelSqlite(records) {
  if (records.length === 0) return [];
  const db2 = await getSqliteDbHandle();
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const savedItems = [];
  db2.run("BEGIN TRANSACTION");
  try {
    for (const record of records) {
      savedItems.push(upsertPersonnelStmt(db2, record, nowIso));
    }
    db2.run("COMMIT");
  } catch (err) {
    db2.run("ROLLBACK");
    throw err;
  }
  commitSqliteChanges();
  return savedItems;
}
async function listHr201DocumentsSqlite(employeeKey) {
  const db2 = await getSqliteDbHandle();
  const baseSql = `SELECT id, employee_key, employee_name, category, document_title,
       document_number, date_issued, expiry_date, file_name, mime_type,
       file_size_bytes, (length(file_data_url) > 0) AS has_file,
       verification_status, remarks, uploaded_by, created_at
     FROM hr_201_documents`;
  const rows = employeeKey ? allRows(db2, `${baseSql} WHERE employee_key = ? ORDER BY created_at DESC, id DESC`, [
    employeeKey
  ]) : allRows(db2, `${baseSql} ORDER BY created_at DESC, id DESC`);
  return rows.map(mapDoc);
}
async function createHr201DocumentSqlite(input) {
  const db2 = await getSqliteDbHandle();
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  db2.run("BEGIN TRANSACTION");
  let newId = 0;
  try {
    runStmt(
      db2,
      `INSERT INTO hr_201_documents (
         employee_key, employee_name, category, document_title, document_number,
         date_issued, expiry_date, file_name, mime_type, file_size_bytes,
         file_data_url, verification_status, remarks, uploaded_by, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?)`,
      [
        input.employeeKey,
        input.employeeName,
        input.category,
        input.documentTitle,
        input.documentNumber,
        input.dateIssued,
        input.expiryDate,
        input.fileName,
        input.mimeType,
        input.fileSizeBytes,
        input.fileDataUrl,
        input.remarks,
        input.uploadedBy,
        nowIso
      ]
    );
    newId = Number(oneRow(db2, "SELECT last_insert_rowid() AS id")?.["id"] || 0);
    db2.run("COMMIT");
  } catch (err) {
    db2.run("ROLLBACK");
    throw err;
  }
  commitSqliteChanges();
  const row = oneRow(db2, "SELECT * FROM hr_201_documents WHERE id = ?", [newId]);
  if (!row) throw new Error("Failed to load created 201 document.");
  return mapDoc(row);
}
async function getHr201DocumentFileSqlite(id) {
  const db2 = await getSqliteDbHandle();
  const row = oneRow(
    db2,
    "SELECT file_name, mime_type, file_data_url FROM hr_201_documents WHERE id = ? LIMIT 1",
    [id]
  );
  if (!row) return null;
  return {
    fileName: str(row["file_name"]),
    mimeType: str(row["mime_type"]),
    fileDataUrl: str(row["file_data_url"])
  };
}
async function updateHr201DocumentStatusSqlite(id, verificationStatus, remarks) {
  const db2 = await getSqliteDbHandle();
  if (remarks !== void 0) {
    runStmt(
      db2,
      "UPDATE hr_201_documents SET verification_status = ?, remarks = ? WHERE id = ?",
      [verificationStatus, remarks, id]
    );
  } else {
    runStmt(db2, "UPDATE hr_201_documents SET verification_status = ? WHERE id = ?", [
      verificationStatus,
      id
    ]);
  }
  const updated = oneRow(db2, "SELECT * FROM hr_201_documents WHERE id = ?", [id]);
  if (!updated) return null;
  commitSqliteChanges();
  return mapDoc(updated);
}
async function deleteHr201DocumentSqlite(id) {
  const db2 = await getSqliteDbHandle();
  const existing = oneRow(db2, "SELECT id FROM hr_201_documents WHERE id = ?", [id]);
  if (!existing) return false;
  runStmt(db2, "DELETE FROM hr_201_documents WHERE id = ?", [id]);
  commitSqliteChanges();
  return true;
}
async function listHrLeaveApplicationsSqlite() {
  const db2 = await getSqliteDbHandle();
  const rows = allRows(db2, "SELECT * FROM hr_leave_applications ORDER BY created_at DESC, id DESC");
  return rows.map(mapLeave);
}
async function createHrLeaveApplicationSqlite(input) {
  const db2 = await getSqliteDbHandle();
  const year = Number(input.dateFiled.slice(0, 4)) || (/* @__PURE__ */ new Date()).getFullYear();
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  let insertedId = 0;
  db2.run("BEGIN TRANSACTION");
  try {
    runStmt(
      db2,
      `INSERT INTO hr_leave_applications (
         control_no, employee_key, employee_name, emp_no, department, position_title,
         monthly_salary, leave_type_id, leave_type_label, with_pay, date_filed,
         start_date, end_date, working_days, commutation, location_detail, reason,
         credit_balance_at_filing, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)`,
      [
        `TMP-LA-${randomUUID()}`,
        input.employeeKey,
        input.employeeName,
        input.empNo,
        input.department || "JHS",
        input.positionTitle,
        input.monthlySalary,
        input.leaveTypeId,
        input.leaveTypeLabel,
        input.withPay ? 1 : 0,
        input.dateFiled,
        input.startDate,
        input.endDate,
        input.workingDays,
        input.commutation,
        input.locationDetail,
        input.reason,
        input.creditBalanceAtFiling,
        nowIso,
        nowIso
      ]
    );
    insertedId = Number(oneRow(db2, "SELECT last_insert_rowid() AS id")?.["id"] || 0);
    const controlNo = formatControlNumber("LA", year, insertedId);
    runStmt(db2, "UPDATE hr_leave_applications SET control_no = ? WHERE id = ?", [
      controlNo,
      insertedId
    ]);
    db2.run("COMMIT");
  } catch (err) {
    db2.run("ROLLBACK");
    throw err;
  }
  commitSqliteChanges();
  const saved = oneRow(db2, "SELECT * FROM hr_leave_applications WHERE id = ?", [insertedId]);
  if (!saved) throw new Error("Failed to load created leave application.");
  return mapLeave(saved);
}
async function updateHrLeaveStatusSqlite(id, params) {
  const db2 = await getSqliteDbHandle();
  const existing = oneRow(db2, "SELECT id FROM hr_leave_applications WHERE id = ?", [id]);
  if (!existing) return null;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const sets = ["updated_at = ?"];
  const vals = [nowIso];
  if (params.status) {
    sets.push("status = ?");
    vals.push(params.status);
    if (params.status !== "Pending") {
      sets.push("decided_at = ?");
      vals.push(nowIso);
    }
  }
  if (params.approverName !== void 0) {
    sets.push("approver_name = ?");
    vals.push(params.approverName);
  }
  if (params.approverRemarks !== void 0) {
    sets.push("approver_remarks = ?");
    vals.push(params.approverRemarks);
  }
  if (params.postedToDtr !== void 0) {
    sets.push("posted_to_dtr = ?");
    vals.push(params.postedToDtr ? 1 : 0);
  }
  vals.push(id);
  runStmt(db2, `UPDATE hr_leave_applications SET ${sets.join(", ")} WHERE id = ?`, vals);
  commitSqliteChanges();
  const updated = oneRow(db2, "SELECT * FROM hr_leave_applications WHERE id = ?", [id]);
  return updated ? mapLeave(updated) : null;
}
async function deleteHrLeaveApplicationSqlite(id) {
  const db2 = await getSqliteDbHandle();
  const existing = oneRow(db2, "SELECT id FROM hr_leave_applications WHERE id = ?", [id]);
  if (!existing) return false;
  runStmt(db2, "DELETE FROM hr_leave_applications WHERE id = ?", [id]);
  commitSqliteChanges();
  return true;
}
async function listHrTravelAuthoritiesSqlite() {
  const db2 = await getSqliteDbHandle();
  const rows = allRows(db2, "SELECT * FROM hr_travel_authorities ORDER BY created_at DESC, id DESC");
  return rows.map(mapTravel);
}
async function createHrTravelAuthoritySqlite(input) {
  const db2 = await getSqliteDbHandle();
  const year = Number(input.dateFiled.slice(0, 4)) || (/* @__PURE__ */ new Date()).getFullYear();
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  let insertedId = 0;
  db2.run("BEGIN TRANSACTION");
  try {
    runStmt(
      db2,
      `INSERT INTO hr_travel_authorities (
         control_no, employee_key, employee_name, emp_no, department, position_title,
         accompanying_personnel_json, date_filed, travel_scope, travel_type, destination,
         venue, purpose, memo_reference, start_date, end_date, estimated_days, fund_source,
         estimated_expense, itinerary_notes, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)`,
      [
        `TMP-AT-${randomUUID()}`,
        input.employeeKey,
        input.employeeName,
        input.empNo,
        input.department || "JHS",
        input.positionTitle,
        JSON.stringify(input.accompanyingPersonnel || []),
        input.dateFiled,
        input.travelScope,
        input.travelType,
        input.destination,
        input.venue,
        input.purpose,
        input.memoReference,
        input.startDate,
        input.endDate,
        input.estimatedDays,
        input.fundSource,
        input.estimatedExpense,
        input.itineraryNotes,
        nowIso,
        nowIso
      ]
    );
    insertedId = Number(oneRow(db2, "SELECT last_insert_rowid() AS id")?.["id"] || 0);
    const controlNo = formatControlNumber("AT", year, insertedId);
    runStmt(db2, "UPDATE hr_travel_authorities SET control_no = ? WHERE id = ?", [
      controlNo,
      insertedId
    ]);
    db2.run("COMMIT");
  } catch (err) {
    db2.run("ROLLBACK");
    throw err;
  }
  commitSqliteChanges();
  const saved = oneRow(db2, "SELECT * FROM hr_travel_authorities WHERE id = ?", [insertedId]);
  if (!saved) throw new Error("Failed to load created travel authority.");
  return mapTravel(saved);
}
async function updateHrTravelStatusSqlite(id, params) {
  const db2 = await getSqliteDbHandle();
  const existing = oneRow(db2, "SELECT id FROM hr_travel_authorities WHERE id = ?", [id]);
  if (!existing) return null;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const sets = ["updated_at = ?"];
  const vals = [nowIso];
  if (params.status) {
    sets.push("status = ?");
    vals.push(params.status);
    if (params.status !== "Pending") {
      sets.push("decided_at = ?");
      vals.push(nowIso);
    }
  }
  if (params.approverName !== void 0) {
    sets.push("approver_name = ?");
    vals.push(params.approverName);
  }
  if (params.approverRemarks !== void 0) {
    sets.push("approver_remarks = ?");
    vals.push(params.approverRemarks);
  }
  if (params.postedToDtr !== void 0) {
    sets.push("posted_to_dtr = ?");
    vals.push(params.postedToDtr ? 1 : 0);
  }
  vals.push(id);
  runStmt(db2, `UPDATE hr_travel_authorities SET ${sets.join(", ")} WHERE id = ?`, vals);
  commitSqliteChanges();
  const updated = oneRow(db2, "SELECT * FROM hr_travel_authorities WHERE id = ?", [id]);
  return updated ? mapTravel(updated) : null;
}
async function deleteHrTravelAuthoritySqlite(id) {
  const db2 = await getSqliteDbHandle();
  const existing = oneRow(db2, "SELECT id FROM hr_travel_authorities WHERE id = ?", [id]);
  if (!existing) return false;
  runStmt(db2, "DELETE FROM hr_travel_authorities WHERE id = ?", [id]);
  commitSqliteChanges();
  return true;
}
async function getHrPersonnelByKeySqlite(employeeKey) {
  const db2 = await getSqliteDbHandle();
  const row = oneRow(db2, "SELECT * FROM hr_personnel_records WHERE employee_key = ? LIMIT 1", [
    employeeKey
  ]);
  return row ? mapPersonnel(row) : null;
}
async function findHrPersonnelByEmailSqlite(email) {
  const clean = email.trim().toLowerCase();
  if (!clean) return [];
  const db2 = await getSqliteDbHandle();
  const rows = allRows(db2, "SELECT * FROM hr_personnel_records WHERE lower(email) = ?", [clean]);
  return rows.map(mapPersonnel);
}
async function updateHrPersonnelSelfServiceSqlite(employeeKey, fallbackMeta, updates) {
  const db2 = await getSqliteDbHandle();
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const existing = oneRow(db2, "SELECT * FROM hr_personnel_records WHERE employee_key = ? LIMIT 1", [
    employeeKey
  ]);
  if (existing) {
    const sets = ["updated_at = ?"];
    const vals = [nowIso];
    const mapField = [
      ["bloodType", "blood_type"],
      ["mobileNumber", "mobile_number"],
      ["email", "email"],
      ["residentialAddress", "residential_address"],
      ["emergencyContactName", "emergency_contact_name"],
      ["emergencyContactRelation", "emergency_contact_relation"],
      ["emergencyContactPhone", "emergency_contact_phone"]
    ];
    for (const [prop, col] of mapField) {
      if (updates[prop] !== void 0) {
        sets.push(`${col} = ?`);
        vals.push(updates[prop] ?? "");
      }
    }
    vals.push(employeeKey);
    runStmt(
      db2,
      `UPDATE hr_personnel_records SET ${sets.join(", ")} WHERE employee_key = ?`,
      vals
    );
    commitSqliteChanges();
    const saved = oneRow(db2, "SELECT * FROM hr_personnel_records WHERE employee_key = ?", [
      employeeKey
    ]);
    if (!saved) throw new Error("Failed to load updated personnel record.");
    return mapPersonnel(saved);
  }
  runStmt(
    db2,
    `INSERT INTO hr_personnel_records (
       employee_key, emp_no, full_name, department, position_title,
       blood_type, mobile_number, email, residential_address,
       emergency_contact_name, emergency_contact_relation, emergency_contact_phone,
       updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      employeeKey,
      fallbackMeta.empNo,
      fallbackMeta.fullName,
      fallbackMeta.department || "JHS",
      fallbackMeta.positionTitle,
      updates.bloodType ?? "",
      updates.mobileNumber ?? "",
      updates.email ?? "",
      updates.residentialAddress ?? "",
      updates.emergencyContactName ?? "",
      updates.emergencyContactRelation ?? "",
      updates.emergencyContactPhone ?? "",
      nowIso
    ]
  );
  commitSqliteChanges();
  const inserted = oneRow(db2, "SELECT * FROM hr_personnel_records WHERE employee_key = ?", [
    employeeKey
  ]);
  if (!inserted) throw new Error("Failed to insert personnel record.");
  return mapPersonnel(inserted);
}
async function getHr201DocumentByIdSqlite(id) {
  const db2 = await getSqliteDbHandle();
  const row = oneRow(
    db2,
    `SELECT id, employee_key, file_name, mime_type, file_data_url, verification_status
     FROM hr_201_documents WHERE id = ? LIMIT 1`,
    [id]
  );
  if (!row) return null;
  return {
    id: Number(row["id"]),
    employeeKey: str(row["employee_key"]),
    fileName: str(row["file_name"]),
    mimeType: str(row["mime_type"]),
    fileDataUrl: str(row["file_data_url"]),
    verificationStatus: str(row["verification_status"])
  };
}
async function listHrLeaveApplicationsForEmployeeSqlite(employeeKey) {
  const db2 = await getSqliteDbHandle();
  const rows = allRows(
    db2,
    "SELECT * FROM hr_leave_applications WHERE employee_key = ? ORDER BY created_at DESC, id DESC",
    [employeeKey]
  );
  return rows.map(mapLeave);
}
async function getHrLeaveByIdSqlite(id) {
  const db2 = await getSqliteDbHandle();
  const row = oneRow(db2, "SELECT * FROM hr_leave_applications WHERE id = ? LIMIT 1", [id]);
  return row ? mapLeave(row) : null;
}
async function listHrTravelAuthoritiesForEmployeeSqlite(employeeKey) {
  const db2 = await getSqliteDbHandle();
  const rows = allRows(
    db2,
    "SELECT * FROM hr_travel_authorities WHERE employee_key = ? ORDER BY created_at DESC, id DESC",
    [employeeKey]
  );
  return rows.map(mapTravel);
}
async function getHrTravelByIdSqlite(id) {
  const db2 = await getSqliteDbHandle();
  const row = oneRow(db2, "SELECT * FROM hr_travel_authorities WHERE id = ? LIMIT 1", [id]);
  return row ? mapTravel(row) : null;
}
async function listHrEmployeeAccountsSqlite() {
  const db2 = await getSqliteDbHandle();
  const rows = allRows(db2, "SELECT * FROM hr_employee_accounts ORDER BY employee_name ASC");
  return rows.map(mapPublicAccount);
}
async function getHrEmployeeAccountByKeySqlite(employeeKey) {
  const db2 = await getSqliteDbHandle();
  const row = oneRow(db2, "SELECT * FROM hr_employee_accounts WHERE employee_key = ? LIMIT 1", [
    employeeKey
  ]);
  return row ? mapInternalAccount(row) : null;
}
async function getHrEmployeeAccountByLoginSqlite(identifier) {
  const clean = identifier.trim().toLowerCase();
  if (!clean) return null;
  const db2 = await getSqliteDbHandle();
  const row = oneRow(
    db2,
    `SELECT * FROM hr_employee_accounts
     WHERE lower(username) = ?
        OR (length(emp_no) > 0 AND lower(emp_no) = ?)
     LIMIT 1`,
    [clean, clean]
  );
  return row ? mapInternalAccount(row) : null;
}
async function getHrEmployeeAccountByGoogleEmailSqlite(email) {
  const clean = email.trim().toLowerCase();
  if (!clean) return null;
  const db2 = await getSqliteDbHandle();
  const row = oneRow(
    db2,
    `SELECT * FROM hr_employee_accounts
     WHERE length(google_email) > 0 AND lower(google_email) = ?
     LIMIT 1`,
    [clean]
  );
  return row ? mapInternalAccount(row) : null;
}
async function upsertHrEmployeeAccountSqlite(input) {
  const db2 = await getSqliteDbHandle();
  const cleanUsername = input.username.toLowerCase();
  const conflict = oneRow(
    db2,
    "SELECT employee_key FROM hr_employee_accounts WHERE lower(username) = ? AND employee_key != ? LIMIT 1",
    [cleanUsername, input.employeeKey]
  );
  if (conflict) {
    throw new Error("That login username is already assigned to another employee.");
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const existing = oneRow(db2, "SELECT * FROM hr_employee_accounts WHERE employee_key = ? LIMIT 1", [
    input.employeeKey
  ]);
  if (existing) {
    const sets = [
      "employee_name = ?",
      "emp_no = ?",
      "department = ?",
      "position_title = ?",
      "username = ?",
      "google_email = ?",
      "active = ?",
      "updated_at = ?"
    ];
    const vals = [
      input.employeeName,
      input.empNo,
      input.department || "JHS",
      input.positionTitle,
      cleanUsername,
      input.googleEmail.toLowerCase(),
      input.active ? 1 : 0,
      nowIso
    ];
    if (input.passwordHash !== void 0) {
      sets.push("password_hash = ?");
      vals.push(input.passwordHash);
    }
    if (input.mustChangePassword !== void 0) {
      sets.push("must_change_password = ?");
      vals.push(input.mustChangePassword ? 1 : 0);
    }
    vals.push(input.employeeKey);
    runStmt(
      db2,
      `UPDATE hr_employee_accounts SET ${sets.join(", ")} WHERE employee_key = ?`,
      vals
    );
  } else {
    runStmt(
      db2,
      `INSERT INTO hr_employee_accounts (
         employee_key, employee_name, emp_no, department, position_title,
         username, password_hash, google_email, active, must_change_password,
         last_login_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`,
      [
        input.employeeKey,
        input.employeeName,
        input.empNo,
        input.department || "JHS",
        input.positionTitle,
        cleanUsername,
        input.passwordHash || "",
        input.googleEmail.toLowerCase(),
        input.active ? 1 : 0,
        input.mustChangePassword ? 1 : 0,
        nowIso,
        nowIso
      ]
    );
  }
  commitSqliteChanges();
  const saved = oneRow(db2, "SELECT * FROM hr_employee_accounts WHERE employee_key = ?", [
    input.employeeKey
  ]);
  if (!saved) throw new Error("Failed to load saved employee portal account.");
  return mapPublicAccount(saved);
}
async function updateHrEmployeePasswordSqlite(employeeKey, passwordHash, mustChangePassword = false) {
  const db2 = await getSqliteDbHandle();
  const existing = oneRow(db2, "SELECT id FROM hr_employee_accounts WHERE employee_key = ? LIMIT 1", [
    employeeKey
  ]);
  if (!existing) return false;
  runStmt(
    db2,
    `UPDATE hr_employee_accounts
     SET password_hash = ?, must_change_password = ?, updated_at = ?
     WHERE employee_key = ?`,
    [passwordHash, mustChangePassword ? 1 : 0, (/* @__PURE__ */ new Date()).toISOString(), employeeKey]
  );
  commitSqliteChanges();
  return true;
}
async function touchHrEmployeeLastLoginSqlite(employeeKey) {
  try {
    const db2 = await getSqliteDbHandle();
    runStmt(db2, "UPDATE hr_employee_accounts SET last_login_at = ? WHERE employee_key = ?", [
      (/* @__PURE__ */ new Date()).toISOString(),
      employeeKey
    ]);
    commitSqliteChanges();
  } catch (err) {
    console.error("Unable to update employee last login (SQLite):", err);
  }
}
async function deleteHrEmployeeAccountSqlite(employeeKey) {
  const db2 = await getSqliteDbHandle();
  const existing = oneRow(db2, "SELECT id FROM hr_employee_accounts WHERE employee_key = ? LIMIT 1", [
    employeeKey
  ]);
  if (!existing) return false;
  runStmt(db2, "DELETE FROM hr_employee_accounts WHERE employee_key = ?", [employeeKey]);
  commitSqliteChanges();
  return true;
}
var VALID_REQUEST_STATUSES = /* @__PURE__ */ new Set([
  "Pending",
  "Endorsed",
  "Approved",
  "Disapproved",
  "Cancelled",
  "Completed"
]);
var VALID_DOC_STATUSES = /* @__PURE__ */ new Set(["Pending", "Verified", "Needs Renewal"]);
async function applySyncSnapshotToSqlite(payload) {
  const db2 = await getSqliteDbHandle();
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  let personnelUpserted = 0;
  let documentsUpserted = 0;
  let leavesUpserted = 0;
  let travelsUpserted = 0;
  let accountsUpserted = 0;
  db2.run("BEGIN TRANSACTION");
  try {
    for (const p of payload.personnel) {
      const key = s(p.employeeKey, 160);
      const fullName = s(p.fullName, 180);
      if (!key || !fullName) continue;
      upsertPersonnelStmt(
        db2,
        {
          employeeKey: key,
          empNo: s(p.empNo, 80),
          fullName,
          department: s(p.department, 40) || "JHS",
          positionTitle: s(p.positionTitle, 140),
          plantillaItemNo: s(p.plantillaItemNo, 100),
          employmentStatus: s(p.employmentStatus, 60) || "Permanent",
          salaryGrade: s(p.salaryGrade, 40),
          stepIncrement: s(p.stepIncrement, 30) || "Step 1",
          dateOfOriginalAppointment: isValidIsoDate(s(p.dateOfOriginalAppointment, 20)) ? s(p.dateOfOriginalAppointment, 20) : "",
          dateOfLastPromotion: isValidIsoDate(s(p.dateOfLastPromotion, 20)) ? s(p.dateOfLastPromotion, 20) : "",
          tin: s(p.tin, 60),
          gsisNo: s(p.gsisNo, 60),
          philhealthNo: s(p.philhealthNo, 60),
          pagibigNo: s(p.pagibigNo, 60),
          prcLicenseNo: s(p.prcLicenseNo, 60),
          prcExpiryDate: isValidIsoDate(s(p.prcExpiryDate, 20)) ? s(p.prcExpiryDate, 20) : "",
          highestEducation: s(p.highestEducation, 160),
          eligibility: s(p.eligibility, 160),
          bloodType: s(p.bloodType, 20),
          mobileNumber: s(p.mobileNumber, 40),
          email: s(p.email, 160),
          residentialAddress: s(p.residentialAddress, 300),
          emergencyContactName: s(p.emergencyContactName, 140),
          emergencyContactRelation: s(p.emergencyContactRelation, 80),
          emergencyContactPhone: s(p.emergencyContactPhone, 40),
          notes: s(p.notes, 1e3)
        },
        nowIso
      );
      personnelUpserted += 1;
    }
    const existingDocs = allRows(
      db2,
      "SELECT id, employee_key, category, document_title, document_number, created_at FROM hr_201_documents"
    );
    const existingDocByKey = /* @__PURE__ */ new Map();
    for (const row of existingDocs) {
      existingDocByKey.set(
        buildDocumentSyncKey({
          employeeKey: str(row["employee_key"]),
          category: str(row["category"]),
          documentTitle: str(row["document_title"]),
          documentNumber: str(row["document_number"]),
          createdAt: str(row["created_at"])
        }),
        Number(row["id"])
      );
    }
    for (const d of payload.documents) {
      const employeeKey = s(d.employeeKey, 160);
      const employeeName = s(d.employeeName, 180);
      const documentTitle = s(d.documentTitle, 180);
      if (!employeeKey || !employeeName || !documentTitle) continue;
      const rawDataUrl = typeof d.fileDataUrl === "string" ? d.fileDataUrl.trim() : "";
      const validFile = rawDataUrl ? validate201FileDataUrl(rawDataUrl) : { ok: true, mimeType: s(d.mimeType, 80), approxBytes: Number(d.fileSizeBytes) || 0 };
      const safeDataUrl = validFile.ok ? rawDataUrl : "";
      const status = VALID_DOC_STATUSES.has(s(d.verificationStatus, 40)) ? s(d.verificationStatus, 40) : "Pending";
      const syncKey = buildDocumentSyncKey({
        employeeKey,
        category: s(d.category, 60),
        documentTitle,
        documentNumber: s(d.documentNumber, 100),
        createdAt: s(d.createdAt, 40)
      });
      const existingId = existingDocByKey.get(syncKey);
      if (existingId) {
        if (safeDataUrl) {
          runStmt(
            db2,
            `UPDATE hr_201_documents
             SET verification_status = ?, remarks = ?, file_data_url = ?, mime_type = ?, file_size_bytes = ?
             WHERE id = ?`,
            [
              status,
              s(d.remarks, 500),
              safeDataUrl,
              validFile.mimeType || s(d.mimeType, 80),
              validFile.approxBytes || Number(d.fileSizeBytes) || 0,
              existingId
            ]
          );
        } else {
          runStmt(
            db2,
            "UPDATE hr_201_documents SET verification_status = ?, remarks = ? WHERE id = ?",
            [status, s(d.remarks, 500), existingId]
          );
        }
      } else {
        const createdIso = d.createdAt && !Number.isNaN(Date.parse(d.createdAt)) ? new Date(d.createdAt).toISOString() : nowIso;
        runStmt(
          db2,
          `INSERT INTO hr_201_documents (
             employee_key, employee_name, category, document_title, document_number,
             date_issued, expiry_date, file_name, mime_type, file_size_bytes,
             file_data_url, verification_status, remarks, uploaded_by, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            employeeKey,
            employeeName,
            s(d.category, 60) || "other",
            documentTitle,
            s(d.documentNumber, 100),
            isValidIsoDate(s(d.dateIssued, 20)) ? s(d.dateIssued, 20) : "",
            isValidIsoDate(s(d.expiryDate, 20)) ? s(d.expiryDate, 20) : "",
            sanitizeUploadFileName(s(d.fileName, 140)),
            validFile.mimeType || s(d.mimeType, 80),
            safeDataUrl ? validFile.approxBytes : Number(d.fileSizeBytes) || 0,
            safeDataUrl,
            status,
            s(d.remarks, 500),
            s(d.uploadedBy, 100) || "Cloud Sync",
            createdIso
          ]
        );
        const insertedId = Number(oneRow(db2, "SELECT last_insert_rowid() AS id")?.["id"] || 0);
        existingDocByKey.set(syncKey, insertedId);
      }
      documentsUpserted += 1;
    }
    for (const l of payload.leaves) {
      const controlNo = s(l.controlNo, 60);
      const employeeKey = s(l.employeeKey, 160);
      if (!controlNo || !employeeKey) continue;
      const status = VALID_REQUEST_STATUSES.has(s(l.status, 40)) ? s(l.status, 40) : "Pending";
      const updatedIso = l.updatedAt && !Number.isNaN(Date.parse(l.updatedAt)) ? new Date(l.updatedAt).toISOString() : nowIso;
      const existing = oneRow(db2, "SELECT id FROM hr_leave_applications WHERE control_no = ? LIMIT 1", [
        controlNo
      ]);
      if (existing) {
        runStmt(
          db2,
          `UPDATE hr_leave_applications
           SET status = ?, approver_name = ?, approver_remarks = ?, decided_at = ?, posted_to_dtr = ?, updated_at = ?
           WHERE id = ?`,
          [
            status,
            s(l.approverName, 140),
            s(l.approverRemarks, 500),
            s(l.decidedAt, 40),
            l.postedToDtr ? 1 : 0,
            updatedIso,
            Number(existing["id"])
          ]
        );
      } else {
        const createdIso = l.createdAt && !Number.isNaN(Date.parse(l.createdAt)) ? new Date(l.createdAt).toISOString() : updatedIso;
        runStmt(
          db2,
          `INSERT INTO hr_leave_applications (
             control_no, employee_key, employee_name, emp_no, department, position_title,
             monthly_salary, leave_type_id, leave_type_label, with_pay, date_filed,
             start_date, end_date, working_days, commutation, location_detail, reason,
             credit_balance_at_filing, status, approver_name, approver_remarks,
             decided_at, posted_to_dtr, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            controlNo,
            employeeKey,
            s(l.employeeName, 180) || employeeKey,
            s(l.empNo, 80),
            s(l.department, 40) || "JHS",
            s(l.positionTitle, 140),
            Number(l.monthlySalary) || 0,
            s(l.leaveTypeId, 60) || "sl_paid",
            s(l.leaveTypeLabel, 120) || "Leave",
            l.withPay ? 1 : 0,
            isValidIsoDate(s(l.dateFiled, 20)) ? s(l.dateFiled, 20) : nowIso.slice(0, 10),
            isValidIsoDate(s(l.startDate, 20)) ? s(l.startDate, 20) : nowIso.slice(0, 10),
            isValidIsoDate(s(l.endDate, 20)) ? s(l.endDate, 20) : nowIso.slice(0, 10),
            Number(l.workingDays) || 1,
            l.commutation === "Requested" ? "Requested" : "Not Requested",
            s(l.locationDetail, 200),
            s(l.reason, 800),
            Number(l.creditBalanceAtFiling) || 0,
            status,
            s(l.approverName, 140),
            s(l.approverRemarks, 500),
            s(l.decidedAt, 40),
            l.postedToDtr ? 1 : 0,
            createdIso,
            updatedIso
          ]
        );
      }
      leavesUpserted += 1;
    }
    for (const t of payload.travels) {
      const controlNo = s(t.controlNo, 60);
      const employeeKey = s(t.employeeKey, 160);
      if (!controlNo || !employeeKey) continue;
      const status = VALID_REQUEST_STATUSES.has(s(t.status, 40)) ? s(t.status, 40) : "Pending";
      const updatedIso = t.updatedAt && !Number.isNaN(Date.parse(t.updatedAt)) ? new Date(t.updatedAt).toISOString() : nowIso;
      const existing = oneRow(db2, "SELECT id FROM hr_travel_authorities WHERE control_no = ? LIMIT 1", [
        controlNo
      ]);
      if (existing) {
        runStmt(
          db2,
          `UPDATE hr_travel_authorities
           SET status = ?, approver_name = ?, approver_remarks = ?, decided_at = ?, posted_to_dtr = ?, updated_at = ?
           WHERE id = ?`,
          [
            status,
            s(t.approverName, 140),
            s(t.approverRemarks, 500),
            s(t.decidedAt, 40),
            t.postedToDtr ? 1 : 0,
            updatedIso,
            Number(existing["id"])
          ]
        );
      } else {
        const accompanying = Array.isArray(t.accompanyingPersonnel) ? t.accompanyingPersonnel.slice(0, 50).map((p) => ({
          employeeKey: s(p?.employeeKey, 160),
          name: s(p?.name, 180),
          positionTitle: s(p?.positionTitle, 140)
        })) : [];
        const createdIso = t.createdAt && !Number.isNaN(Date.parse(t.createdAt)) ? new Date(t.createdAt).toISOString() : updatedIso;
        runStmt(
          db2,
          `INSERT INTO hr_travel_authorities (
             control_no, employee_key, employee_name, emp_no, department, position_title,
             accompanying_personnel_json, date_filed, travel_scope, travel_type, destination,
             venue, purpose, memo_reference, start_date, end_date, estimated_days, fund_source,
             estimated_expense, itinerary_notes, status, approver_name, approver_remarks,
             decided_at, posted_to_dtr, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            controlNo,
            employeeKey,
            s(t.employeeName, 180) || employeeKey,
            s(t.empNo, 80),
            s(t.department, 40) || "JHS",
            s(t.positionTitle, 140),
            JSON.stringify(accompanying),
            isValidIsoDate(s(t.dateFiled, 20)) ? s(t.dateFiled, 20) : nowIso.slice(0, 10),
            s(t.travelScope, 60) || "Within Division",
            s(t.travelType, 60) || "Official Business",
            s(t.destination, 200),
            s(t.venue, 200),
            s(t.purpose, 800),
            s(t.memoReference, 140),
            isValidIsoDate(s(t.startDate, 20)) ? s(t.startDate, 20) : nowIso.slice(0, 10),
            isValidIsoDate(s(t.endDate, 20)) ? s(t.endDate, 20) : nowIso.slice(0, 10),
            Number(t.estimatedDays) || 1,
            s(t.fundSource, 80) || "School MOOE",
            Number(t.estimatedExpense) || 0,
            s(t.itineraryNotes, 600),
            status,
            s(t.approverName, 140),
            s(t.approverRemarks, 500),
            s(t.decidedAt, 40),
            t.postedToDtr ? 1 : 0,
            createdIso,
            updatedIso
          ]
        );
      }
      travelsUpserted += 1;
    }
    for (const a of payload.accounts) {
      const employeeKey = s(a.employeeKey, 160);
      const username = s(a.username, 60).toLowerCase();
      if (!employeeKey || !username) continue;
      const existing = oneRow(db2, "SELECT id FROM hr_employee_accounts WHERE employee_key = ? LIMIT 1", [
        employeeKey
      ]);
      if (existing) {
        runStmt(
          db2,
          `UPDATE hr_employee_accounts
           SET employee_name = ?, emp_no = ?, department = ?, position_title = ?,
               google_email = ?, active = ?, last_login_at = ?, updated_at = ?
           WHERE id = ?`,
          [
            s(a.employeeName, 180) || employeeKey,
            s(a.empNo, 80),
            s(a.department, 40) || "JHS",
            s(a.positionTitle, 140),
            s(a.googleEmail, 180).toLowerCase(),
            a.active ? 1 : 0,
            s(a.lastLoginAt, 40),
            nowIso,
            Number(existing["id"])
          ]
        );
      } else {
        const taken = oneRow(db2, "SELECT id FROM hr_employee_accounts WHERE lower(username) = ? LIMIT 1", [
          username
        ]);
        if (!taken) {
          runStmt(
            db2,
            `INSERT INTO hr_employee_accounts (
               employee_key, employee_name, emp_no, department, position_title,
               username, password_hash, google_email, active, must_change_password,
               last_login_at, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?)`,
            [
              employeeKey,
              s(a.employeeName, 180) || employeeKey,
              s(a.empNo, 80),
              s(a.department, 40) || "JHS",
              s(a.positionTitle, 140),
              username,
              s(a.googleEmail, 180).toLowerCase(),
              a.active ? 1 : 0,
              a.mustChangePassword ? 1 : 0,
              s(a.lastLoginAt, 40),
              nowIso,
              nowIso
            ]
          );
        }
      }
      accountsUpserted += 1;
    }
    db2.run("COMMIT");
  } catch (err) {
    db2.run("ROLLBACK");
    throw err;
  }
  commitSqliteChanges();
  return {
    personnelUpserted,
    documentsUpserted,
    leavesUpserted,
    travelsUpserted,
    accountsUpserted
  };
}
async function listHrLocatorSlipsSqlite() {
  const db2 = await getSqliteDbHandle();
  const rows = allRows(db2, "SELECT * FROM hr_locator_slips ORDER BY created_at DESC, id DESC");
  return rows.map(mapLocator);
}
async function listHrLocatorSlipsForEmployeeSqlite(employeeKey) {
  const db2 = await getSqliteDbHandle();
  const rows = allRows(db2, "SELECT * FROM hr_locator_slips WHERE employee_key = ? ORDER BY created_at DESC, id DESC", [employeeKey]);
  return rows.map(mapLocator);
}
async function getHrLocatorByIdSqlite(id) {
  const db2 = await getSqliteDbHandle();
  const row = oneRow(db2, "SELECT * FROM hr_locator_slips WHERE id = ? LIMIT 1", [id]);
  return row ? mapLocator(row) : null;
}
async function createHrLocatorSlipSqlite(input) {
  const db2 = await getSqliteDbHandle();
  const year = Number(input.dateFiled.slice(0, 4)) || (/* @__PURE__ */ new Date()).getFullYear();
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  let insertedId = 0;
  db2.run("BEGIN TRANSACTION");
  try {
    runStmt(
      db2,
      `INSERT INTO hr_locator_slips (
         control_no, employee_key, employee_name, emp_no, department, position_title,
         permanent_station, date_filed, locator_date, time_range, locator_type,
         destination, purpose, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)`,
      [
        `TMP-LS-${randomUUID()}`,
        input.employeeKey,
        input.employeeName,
        input.empNo,
        input.department || "JHS",
        input.positionTitle,
        input.permanentStation,
        input.dateFiled,
        input.locatorDate,
        input.timeRange,
        input.locatorType,
        input.destination,
        input.purpose,
        nowIso,
        nowIso
      ]
    );
    insertedId = Number(oneRow(db2, "SELECT last_insert_rowid() AS id")?.["id"] || 0);
    const controlNo = formatControlNumber("LS", year, insertedId);
    runStmt(db2, "UPDATE hr_locator_slips SET control_no = ? WHERE id = ?", [
      controlNo,
      insertedId
    ]);
    db2.run("COMMIT");
  } catch (err) {
    db2.run("ROLLBACK");
    throw err;
  }
  commitSqliteChanges();
  const saved = oneRow(db2, "SELECT * FROM hr_locator_slips WHERE id = ?", [insertedId]);
  if (!saved) throw new Error("Failed to load created locator slip.");
  return mapLocator(saved);
}
async function updateHrLocatorStatusSqlite(id, params) {
  const db2 = await getSqliteDbHandle();
  const existing = oneRow(db2, "SELECT id, control_no, date_filed FROM hr_locator_slips WHERE id = ?", [id]);
  if (!existing) return null;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const sets = ["updated_at = ?"];
  const vals = [nowIso];
  if (params.status) {
    sets.push("status = ?");
    vals.push(params.status);
    if (params.status !== "Pending" && params.status !== "Endorsed") {
      sets.push("decided_at = ?");
      vals.push(nowIso);
    }
    if ((params.status === "Approved" || params.status === "Completed") && !hasOfficialTrackingNumber(str(existing["control_no"]))) {
      const year = Number(str(existing["date_filed"]).slice(0, 4)) || (/* @__PURE__ */ new Date()).getFullYear();
      const existingControlNos = allRows(db2, "SELECT control_no FROM hr_locator_slips").map((r) => str(r["control_no"]));
      const seq = nextTrackingSequence(str(existing["control_no"]));
      const controlNo = formatControlNumber("LS", year, seq);
      sets.push("control_no = ?");
      vals.push(controlNo);
    }
  }
  if (params.approverName !== void 0) {
    sets.push("approver_name = ?");
    vals.push(params.approverName);
  }
  if (params.approverRemarks !== void 0) {
    sets.push("approver_remarks = ?");
    vals.push(params.approverRemarks);
  }
  if (params.postedToDtr !== void 0) {
    sets.push("posted_to_dtr = ?");
    vals.push(params.postedToDtr ? 1 : 0);
  }
  vals.push(id);
  runStmt(db2, `UPDATE hr_locator_slips SET ${sets.join(", ")} WHERE id = ?`, vals);
  commitSqliteChanges();
  const updated = oneRow(db2, "SELECT * FROM hr_locator_slips WHERE id = ?", [id]);
  return updated ? mapLocator(updated) : null;
}
async function deleteHrLocatorSlipSqlite(id) {
  const db2 = await getSqliteDbHandle();
  const existing = oneRow(db2, "SELECT id FROM hr_locator_slips WHERE id = ?", [id]);
  if (!existing) return false;
  runStmt(db2, "DELETE FROM hr_locator_slips WHERE id = ?", [id]);
  commitSqliteChanges();
  return true;
}

// src/db/hrService.ts
function wrapDbError(context, error) {
  console.error(`HR database error (${context}):`, error);
  throw new Error("Database operation failed. Please try again later.", { cause: error });
}
function mapDocRow(row) {
  return {
    id: row.id,
    employeeKey: row.employeeKey,
    employeeName: row.employeeName,
    category: row.category,
    documentTitle: row.documentTitle,
    documentNumber: row.documentNumber,
    dateIssued: row.dateIssued,
    expiryDate: row.expiryDate,
    fileName: row.fileName,
    mimeType: row.mimeType,
    fileSizeBytes: row.fileSizeBytes,
    hasFile: typeof row.hasFile === "boolean" ? row.hasFile : Boolean(row.fileDataUrl && row.fileDataUrl.length > 0),
    verificationStatus: ["Pending", "Verified", "Needs Renewal"].includes(row.verificationStatus) ? row.verificationStatus : "Pending",
    remarks: row.remarks,
    uploadedBy: row.uploadedBy,
    createdAt: row.createdAt ? row.createdAt.toISOString() : (/* @__PURE__ */ new Date()).toISOString()
  };
}
function mapLeaveRow(row) {
  return {
    id: row.id,
    controlNo: row.controlNo,
    employeeKey: row.employeeKey,
    employeeName: row.employeeName,
    empNo: row.empNo,
    department: row.department,
    positionTitle: row.positionTitle,
    monthlySalary: row.monthlySalary,
    leaveTypeId: row.leaveTypeId,
    leaveTypeLabel: row.leaveTypeLabel,
    withPay: row.withPay,
    dateFiled: row.dateFiled,
    startDate: row.startDate,
    endDate: row.endDate,
    workingDays: row.workingDays,
    commutation: row.commutation === "Requested" ? "Requested" : "Not Requested",
    locationDetail: row.locationDetail,
    reason: row.reason,
    creditBalanceAtFiling: row.creditBalanceAtFiling,
    status: row.status,
    approverName: row.approverName,
    approverRemarks: row.approverRemarks,
    decidedAt: row.decidedAt,
    postedToDtr: row.postedToDtr,
    createdAt: row.createdAt ? row.createdAt.toISOString() : (/* @__PURE__ */ new Date()).toISOString(),
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : (/* @__PURE__ */ new Date()).toISOString()
  };
}
function mapTravelRow(row) {
  const accompanying = Array.isArray(row.accompanyingPersonnel) ? row.accompanyingPersonnel : [];
  return {
    id: row.id,
    controlNo: row.controlNo,
    employeeKey: row.employeeKey,
    employeeName: row.employeeName,
    empNo: row.empNo,
    department: row.department,
    positionTitle: row.positionTitle,
    accompanyingPersonnel: accompanying,
    dateFiled: row.dateFiled,
    travelScope: row.travelScope,
    travelType: row.travelType,
    destination: row.destination,
    venue: row.venue,
    purpose: row.purpose,
    memoReference: row.memoReference,
    startDate: row.startDate,
    endDate: row.endDate,
    estimatedDays: row.estimatedDays,
    fundSource: row.fundSource,
    estimatedExpense: row.estimatedExpense,
    itineraryNotes: row.itineraryNotes,
    status: row.status,
    approverName: row.approverName,
    approverRemarks: row.approverRemarks,
    decidedAt: row.decidedAt,
    postedToDtr: row.postedToDtr,
    createdAt: row.createdAt ? row.createdAt.toISOString() : (/* @__PURE__ */ new Date()).toISOString(),
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function getHrSummary() {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrSummarySqlite();
    } catch (err) {
      wrapDbError("getHrSummary:sqlite", err);
    }
  }
  try {
    const [personnelRows, docCats, leaves, travels] = await Promise.all([
      db.select({ employeeKey: hrPersonnelRecords.employeeKey }).from(hrPersonnelRecords),
      db.select({
        employeeKey: hr201Documents.employeeKey,
        category: hr201Documents.category,
        verificationStatus: hr201Documents.verificationStatus
      }).from(hr201Documents),
      db.select({ status: hrLeaveApplications.status }).from(hrLeaveApplications),
      db.select({ status: hrTravelAuthorities.status }).from(hrTravelAuthorities)
    ]);
    const docsByEmp = /* @__PURE__ */ new Map();
    let verifiedDocuments = 0;
    for (const d of docCats) {
      if (d.verificationStatus === "Verified") verifiedDocuments += 1;
      const list = docsByEmp.get(d.employeeKey) || [];
      list.push({ category: d.category });
      docsByEmp.set(d.employeeKey, list);
    }
    const allKeys = /* @__PURE__ */ new Set([
      ...personnelRows.map((p) => p.employeeKey),
      ...docsByEmp.keys()
    ]);
    let complete201Count = 0;
    for (const key of allKeys) {
      const comp = compute201Completeness(docsByEmp.get(key) || []);
      if (comp.percentage === 100) complete201Count += 1;
    }
    return {
      personnelCount: personnelRows.length,
      complete201Count,
      totalDocuments: docCats.length,
      verifiedDocuments,
      pendingLeaves: leaves.filter((l) => l.status === "Pending" || l.status === "Endorsed").length,
      approvedLeaves: leaves.filter((l) => l.status === "Approved").length,
      pendingTravels: travels.filter((t) => t.status === "Pending" || t.status === "Endorsed").length,
      approvedTravels: travels.filter((t) => t.status === "Approved" || t.status === "Completed").length
    };
  } catch (err) {
    wrapDbError("getHrSummary", err);
  }
}
async function listHrPersonnel() {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrPersonnelSqlite();
    } catch (err) {
      wrapDbError("listHrPersonnel:sqlite", err);
    }
  }
  try {
    const rows = await db.select().from(hrPersonnelRecords).orderBy(hrPersonnelRecords.fullName);
    return rows.map((r) => ({
      ...r,
      updatedAt: r.updatedAt ? r.updatedAt.toISOString() : void 0
    }));
  } catch (err) {
    wrapDbError("listHrPersonnel", err);
  }
}
async function upsertHrPersonnel(record) {
  if (!isCloudSqlConfigured()) {
    try {
      return await upsertHrPersonnelSqlite(record);
    } catch (err) {
      wrapDbError("upsertHrPersonnel:sqlite", err);
    }
  }
  try {
    const now = /* @__PURE__ */ new Date();
    const [saved] = await db.insert(hrPersonnelRecords).values({
      employeeKey: record.employeeKey,
      empNo: record.empNo,
      fullName: record.fullName,
      department: record.department,
      positionTitle: record.positionTitle,
      plantillaItemNo: record.plantillaItemNo,
      employmentStatus: record.employmentStatus,
      salaryGrade: record.salaryGrade,
      stepIncrement: record.stepIncrement,
      dateOfOriginalAppointment: record.dateOfOriginalAppointment,
      dateOfLastPromotion: record.dateOfLastPromotion,
      tin: record.tin,
      gsisNo: record.gsisNo,
      philhealthNo: record.philhealthNo,
      pagibigNo: record.pagibigNo,
      prcLicenseNo: record.prcLicenseNo,
      prcExpiryDate: record.prcExpiryDate,
      highestEducation: record.highestEducation,
      eligibility: record.eligibility,
      bloodType: record.bloodType,
      mobileNumber: record.mobileNumber,
      email: record.email,
      residentialAddress: record.residentialAddress,
      emergencyContactName: record.emergencyContactName,
      emergencyContactRelation: record.emergencyContactRelation,
      emergencyContactPhone: record.emergencyContactPhone,
      notes: record.notes,
      updatedAt: now
    }).onConflictDoUpdate({
      target: hrPersonnelRecords.employeeKey,
      set: {
        empNo: record.empNo,
        fullName: record.fullName,
        department: record.department,
        positionTitle: record.positionTitle,
        plantillaItemNo: record.plantillaItemNo,
        employmentStatus: record.employmentStatus,
        salaryGrade: record.salaryGrade,
        stepIncrement: record.stepIncrement,
        dateOfOriginalAppointment: record.dateOfOriginalAppointment,
        dateOfLastPromotion: record.dateOfLastPromotion,
        tin: record.tin,
        gsisNo: record.gsisNo,
        philhealthNo: record.philhealthNo,
        pagibigNo: record.pagibigNo,
        prcLicenseNo: record.prcLicenseNo,
        prcExpiryDate: record.prcExpiryDate,
        highestEducation: record.highestEducation,
        eligibility: record.eligibility,
        bloodType: record.bloodType,
        mobileNumber: record.mobileNumber,
        email: record.email,
        residentialAddress: record.residentialAddress,
        emergencyContactName: record.emergencyContactName,
        emergencyContactRelation: record.emergencyContactRelation,
        emergencyContactPhone: record.emergencyContactPhone,
        notes: record.notes,
        updatedAt: now
      }
    }).returning();
    return {
      ...saved,
      updatedAt: saved.updatedAt ? saved.updatedAt.toISOString() : void 0
    };
  } catch (err) {
    wrapDbError("upsertHrPersonnel", err);
  }
}
async function bulkUpsertHrPersonnel(records) {
  if (records.length === 0) return [];
  if (!isCloudSqlConfigured()) {
    try {
      return await bulkUpsertHrPersonnelSqlite(records);
    } catch (err) {
      wrapDbError("bulkUpsertHrPersonnel:sqlite", err);
    }
  }
  try {
    const savedItems = [];
    for (const record of records) {
      const saved = await upsertHrPersonnel(record);
      savedItems.push(saved);
    }
    return savedItems;
  } catch (err) {
    wrapDbError("bulkUpsertHrPersonnel", err);
  }
}
async function listHr201Documents(employeeKey) {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHr201DocumentsSqlite(employeeKey);
    } catch (err) {
      wrapDbError("listHr201Documents:sqlite", err);
    }
  }
  try {
    const query = db.select({
      id: hr201Documents.id,
      employeeKey: hr201Documents.employeeKey,
      employeeName: hr201Documents.employeeName,
      category: hr201Documents.category,
      documentTitle: hr201Documents.documentTitle,
      documentNumber: hr201Documents.documentNumber,
      dateIssued: hr201Documents.dateIssued,
      expiryDate: hr201Documents.expiryDate,
      fileName: hr201Documents.fileName,
      mimeType: hr201Documents.mimeType,
      fileSizeBytes: hr201Documents.fileSizeBytes,
      hasFile: sql`length(${hr201Documents.fileDataUrl}) > 0`,
      verificationStatus: hr201Documents.verificationStatus,
      remarks: hr201Documents.remarks,
      uploadedBy: hr201Documents.uploadedBy,
      createdAt: hr201Documents.createdAt
    }).from(hr201Documents);
    const rows = employeeKey ? await query.where(eq(hr201Documents.employeeKey, employeeKey)).orderBy(desc(hr201Documents.createdAt)) : await query.orderBy(desc(hr201Documents.createdAt));
    return rows.map((r) => mapDocRow(r));
  } catch (err) {
    wrapDbError("listHr201Documents", err);
  }
}
async function createHr201Document(input) {
  if (!isCloudSqlConfigured()) {
    try {
      return await createHr201DocumentSqlite(input);
    } catch (err) {
      wrapDbError("createHr201Document:sqlite", err);
    }
  }
  try {
    const [inserted] = await db.insert(hr201Documents).values({
      employeeKey: input.employeeKey,
      employeeName: input.employeeName,
      category: input.category,
      documentTitle: input.documentTitle,
      documentNumber: input.documentNumber,
      dateIssued: input.dateIssued,
      expiryDate: input.expiryDate,
      fileName: input.fileName,
      mimeType: input.mimeType,
      fileSizeBytes: input.fileSizeBytes,
      fileDataUrl: input.fileDataUrl,
      verificationStatus: "Pending",
      remarks: input.remarks,
      uploadedBy: input.uploadedBy
    }).returning();
    return mapDocRow(inserted);
  } catch (err) {
    wrapDbError("createHr201Document", err);
  }
}
async function getHr201DocumentFile(id) {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHr201DocumentFileSqlite(id);
    } catch (err) {
      wrapDbError("getHr201DocumentFile:sqlite", err);
    }
  }
  try {
    const [row] = await db.select({
      fileName: hr201Documents.fileName,
      mimeType: hr201Documents.mimeType,
      fileDataUrl: hr201Documents.fileDataUrl
    }).from(hr201Documents).where(eq(hr201Documents.id, id)).limit(1);
    return row || null;
  } catch (err) {
    wrapDbError("getHr201DocumentFile", err);
  }
}
async function updateHr201DocumentStatus(id, verificationStatus, remarks) {
  if (!isCloudSqlConfigured()) {
    try {
      return await updateHr201DocumentStatusSqlite(id, verificationStatus, remarks);
    } catch (err) {
      wrapDbError("updateHr201DocumentStatus:sqlite", err);
    }
  }
  try {
    const [updated] = await db.update(hr201Documents).set({
      verificationStatus,
      ...remarks !== void 0 ? { remarks } : {}
    }).where(eq(hr201Documents.id, id)).returning();
    return updated ? mapDocRow(updated) : null;
  } catch (err) {
    wrapDbError("updateHr201DocumentStatus", err);
  }
}
async function deleteHr201Document(id) {
  if (!isCloudSqlConfigured()) {
    try {
      return await deleteHr201DocumentSqlite(id);
    } catch (err) {
      wrapDbError("deleteHr201Document:sqlite", err);
    }
  }
  try {
    const deleted = await db.delete(hr201Documents).where(eq(hr201Documents.id, id)).returning({ id: hr201Documents.id });
    return deleted.length > 0;
  } catch (err) {
    wrapDbError("deleteHr201Document", err);
  }
}
async function listHrLeaveApplications() {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrLeaveApplicationsSqlite();
    } catch (err) {
      wrapDbError("listHrLeaveApplications:sqlite", err);
    }
  }
  try {
    const rows = await db.select().from(hrLeaveApplications).orderBy(desc(hrLeaveApplications.createdAt));
    return rows.map(mapLeaveRow);
  } catch (err) {
    wrapDbError("listHrLeaveApplications", err);
  }
}
async function createHrLeaveApplication(input) {
  if (!isCloudSqlConfigured()) {
    try {
      return await createHrLeaveApplicationSqlite(input);
    } catch (err) {
      wrapDbError("createHrLeaveApplication:sqlite", err);
    }
  }
  try {
    const year = Number(input.dateFiled.slice(0, 4)) || (/* @__PURE__ */ new Date()).getFullYear();
    const updated = await db.transaction(async (tx) => {
      const tempControl = `TMP-LA-${randomUUID2()}`;
      const [inserted] = await tx.insert(hrLeaveApplications).values({
        controlNo: tempControl,
        ...input,
        status: "Pending"
      }).returning();
      const controlNo = formatControlNumber("LA", year, inserted.id);
      const [finalized] = await tx.update(hrLeaveApplications).set({ controlNo }).where(eq(hrLeaveApplications.id, inserted.id)).returning();
      return finalized;
    });
    return mapLeaveRow(updated);
  } catch (err) {
    wrapDbError("createHrLeaveApplication", err);
  }
}
async function updateHrLeaveStatus(id, params) {
  if (!isCloudSqlConfigured()) {
    try {
      return await updateHrLeaveStatusSqlite(id, params);
    } catch (err) {
      wrapDbError("updateHrLeaveStatus:sqlite", err);
    }
  }
  try {
    const now = /* @__PURE__ */ new Date();
    const updates = {
      updatedAt: now
    };
    if (params.status) {
      updates.status = params.status;
      if (params.status !== "Pending") {
        updates.decidedAt = now.toISOString();
      }
    }
    if (params.approverName !== void 0) updates.approverName = params.approverName;
    if (params.approverRemarks !== void 0) updates.approverRemarks = params.approverRemarks;
    if (params.postedToDtr !== void 0) updates.postedToDtr = params.postedToDtr;
    const [updated] = await db.update(hrLeaveApplications).set(updates).where(eq(hrLeaveApplications.id, id)).returning();
    return updated ? mapLeaveRow(updated) : null;
  } catch (err) {
    wrapDbError("updateHrLeaveStatus", err);
  }
}
async function deleteHrLeaveApplication(id) {
  if (!isCloudSqlConfigured()) {
    try {
      return await deleteHrLeaveApplicationSqlite(id);
    } catch (err) {
      wrapDbError("deleteHrLeaveApplication:sqlite", err);
    }
  }
  try {
    const deleted = await db.delete(hrLeaveApplications).where(eq(hrLeaveApplications.id, id)).returning({ id: hrLeaveApplications.id });
    return deleted.length > 0;
  } catch (err) {
    wrapDbError("deleteHrLeaveApplication", err);
  }
}
async function listHrTravelAuthorities() {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrTravelAuthoritiesSqlite();
    } catch (err) {
      wrapDbError("listHrTravelAuthorities:sqlite", err);
    }
  }
  try {
    const rows = await db.select().from(hrTravelAuthorities).orderBy(desc(hrTravelAuthorities.createdAt));
    return rows.map(mapTravelRow);
  } catch (err) {
    wrapDbError("listHrTravelAuthorities", err);
  }
}
async function createHrTravelAuthority(input) {
  if (!isCloudSqlConfigured()) {
    try {
      return await createHrTravelAuthoritySqlite(input);
    } catch (err) {
      wrapDbError("createHrTravelAuthority:sqlite", err);
    }
  }
  try {
    const year = Number(input.dateFiled.slice(0, 4)) || (/* @__PURE__ */ new Date()).getFullYear();
    const updated = await db.transaction(async (tx) => {
      const tempControl = `TMP-AT-${randomUUID2()}`;
      const [inserted] = await tx.insert(hrTravelAuthorities).values({
        controlNo: tempControl,
        ...input,
        status: "Pending"
      }).returning();
      const controlNo = formatControlNumber("AT", year, inserted.id);
      const [finalized] = await tx.update(hrTravelAuthorities).set({ controlNo }).where(eq(hrTravelAuthorities.id, inserted.id)).returning();
      return finalized;
    });
    return mapTravelRow(updated);
  } catch (err) {
    wrapDbError("createHrTravelAuthority", err);
  }
}
async function updateHrTravelStatus(id, params) {
  if (!isCloudSqlConfigured()) {
    try {
      return await updateHrTravelStatusSqlite(id, params);
    } catch (err) {
      wrapDbError("updateHrTravelStatus:sqlite", err);
    }
  }
  try {
    const now = /* @__PURE__ */ new Date();
    const updates = {
      updatedAt: now
    };
    if (params.status) {
      updates.status = params.status;
      if (params.status !== "Pending") {
        updates.decidedAt = now.toISOString();
      }
    }
    if (params.approverName !== void 0) updates.approverName = params.approverName;
    if (params.approverRemarks !== void 0) updates.approverRemarks = params.approverRemarks;
    if (params.postedToDtr !== void 0) updates.postedToDtr = params.postedToDtr;
    const [updated] = await db.update(hrTravelAuthorities).set(updates).where(eq(hrTravelAuthorities.id, id)).returning();
    return updated ? mapTravelRow(updated) : null;
  } catch (err) {
    wrapDbError("updateHrTravelStatus", err);
  }
}
async function deleteHrTravelAuthority(id) {
  if (!isCloudSqlConfigured()) {
    try {
      return await deleteHrTravelAuthoritySqlite(id);
    } catch (err) {
      wrapDbError("deleteHrTravelAuthority:sqlite", err);
    }
  }
  try {
    const deleted = await db.delete(hrTravelAuthorities).where(eq(hrTravelAuthorities.id, id)).returning({ id: hrTravelAuthorities.id });
    return deleted.length > 0;
  } catch (err) {
    wrapDbError("deleteHrTravelAuthority", err);
  }
}
function mapAccountRow(row) {
  return {
    id: row.id,
    employeeKey: row.employeeKey,
    employeeName: row.employeeName,
    empNo: row.empNo,
    department: row.department,
    positionTitle: row.positionTitle,
    username: row.username,
    hasPassword: Boolean(row.passwordHash && row.passwordHash.length > 0),
    googleEmail: row.googleEmail,
    active: row.active,
    mustChangePassword: row.mustChangePassword,
    lastLoginAt: row.lastLoginAt,
    createdAt: row.createdAt ? row.createdAt.toISOString() : (/* @__PURE__ */ new Date()).toISOString(),
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function getHrPersonnelByKey(employeeKey) {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrPersonnelByKeySqlite(employeeKey);
    } catch (err) {
      wrapDbError("getHrPersonnelByKey:sqlite", err);
    }
  }
  try {
    const [row] = await db.select().from(hrPersonnelRecords).where(eq(hrPersonnelRecords.employeeKey, employeeKey)).limit(1);
    if (!row) return null;
    return {
      ...row,
      updatedAt: row.updatedAt ? row.updatedAt.toISOString() : void 0
    };
  } catch (err) {
    wrapDbError("getHrPersonnelByKey", err);
  }
}
async function findHrPersonnelByEmail(email) {
  if (!isCloudSqlConfigured()) {
    try {
      return await findHrPersonnelByEmailSqlite(email);
    } catch (err) {
      wrapDbError("findHrPersonnelByEmail:sqlite", err);
    }
  }
  try {
    const clean = email.trim().toLowerCase();
    if (!clean) return [];
    const rows = await db.select().from(hrPersonnelRecords).where(sql`lower(${hrPersonnelRecords.email}) = ${clean}`);
    return rows.map((row) => ({
      ...row,
      updatedAt: row.updatedAt ? row.updatedAt.toISOString() : void 0
    }));
  } catch (err) {
    wrapDbError("findHrPersonnelByEmail", err);
  }
}
async function updateHrPersonnelSelfService(employeeKey, fallbackMeta, updates) {
  if (!isCloudSqlConfigured()) {
    try {
      return await updateHrPersonnelSelfServiceSqlite(employeeKey, fallbackMeta, updates);
    } catch (err) {
      wrapDbError("updateHrPersonnelSelfService:sqlite", err);
    }
  }
  try {
    const now = /* @__PURE__ */ new Date();
    const existing = await getHrPersonnelByKey(employeeKey);
    if (existing) {
      const [saved] = await db.update(hrPersonnelRecords).set({ ...updates, updatedAt: now }).where(eq(hrPersonnelRecords.employeeKey, employeeKey)).returning();
      return {
        ...saved,
        updatedAt: saved.updatedAt ? saved.updatedAt.toISOString() : void 0
      };
    }
    const [inserted] = await db.insert(hrPersonnelRecords).values({
      employeeKey,
      empNo: fallbackMeta.empNo,
      fullName: fallbackMeta.fullName,
      department: fallbackMeta.department || "JHS",
      positionTitle: fallbackMeta.positionTitle,
      ...updates,
      updatedAt: now
    }).returning();
    return {
      ...inserted,
      updatedAt: inserted.updatedAt ? inserted.updatedAt.toISOString() : void 0
    };
  } catch (err) {
    wrapDbError("updateHrPersonnelSelfService", err);
  }
}
async function getHr201DocumentById(id) {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHr201DocumentByIdSqlite(id);
    } catch (err) {
      wrapDbError("getHr201DocumentById:sqlite", err);
    }
  }
  try {
    const [row] = await db.select({
      id: hr201Documents.id,
      employeeKey: hr201Documents.employeeKey,
      fileName: hr201Documents.fileName,
      mimeType: hr201Documents.mimeType,
      fileDataUrl: hr201Documents.fileDataUrl,
      verificationStatus: hr201Documents.verificationStatus
    }).from(hr201Documents).where(eq(hr201Documents.id, id)).limit(1);
    return row || null;
  } catch (err) {
    wrapDbError("getHr201DocumentById", err);
  }
}
async function listHrLeaveApplicationsForEmployee(employeeKey) {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrLeaveApplicationsForEmployeeSqlite(employeeKey);
    } catch (err) {
      wrapDbError("listHrLeaveApplicationsForEmployee:sqlite", err);
    }
  }
  try {
    const rows = await db.select().from(hrLeaveApplications).where(eq(hrLeaveApplications.employeeKey, employeeKey)).orderBy(desc(hrLeaveApplications.createdAt));
    return rows.map(mapLeaveRow);
  } catch (err) {
    wrapDbError("listHrLeaveApplicationsForEmployee", err);
  }
}
async function getHrLeaveById(id) {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrLeaveByIdSqlite(id);
    } catch (err) {
      wrapDbError("getHrLeaveById:sqlite", err);
    }
  }
  try {
    const [row] = await db.select().from(hrLeaveApplications).where(eq(hrLeaveApplications.id, id)).limit(1);
    return row ? mapLeaveRow(row) : null;
  } catch (err) {
    wrapDbError("getHrLeaveById", err);
  }
}
async function listHrTravelAuthoritiesForEmployee(employeeKey) {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrTravelAuthoritiesForEmployeeSqlite(employeeKey);
    } catch (err) {
      wrapDbError("listHrTravelAuthoritiesForEmployee:sqlite", err);
    }
  }
  try {
    const rows = await db.select().from(hrTravelAuthorities).where(eq(hrTravelAuthorities.employeeKey, employeeKey)).orderBy(desc(hrTravelAuthorities.createdAt));
    return rows.map(mapTravelRow);
  } catch (err) {
    wrapDbError("listHrTravelAuthoritiesForEmployee", err);
  }
}
async function getHrTravelById(id) {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrTravelByIdSqlite(id);
    } catch (err) {
      wrapDbError("getHrTravelById:sqlite", err);
    }
  }
  try {
    const [row] = await db.select().from(hrTravelAuthorities).where(eq(hrTravelAuthorities.id, id)).limit(1);
    return row ? mapTravelRow(row) : null;
  } catch (err) {
    wrapDbError("getHrTravelById", err);
  }
}
async function listHrEmployeeAccounts() {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrEmployeeAccountsSqlite();
    } catch (err) {
      wrapDbError("listHrEmployeeAccounts:sqlite", err);
    }
  }
  try {
    const rows = await db.select().from(hrEmployeeAccounts).orderBy(hrEmployeeAccounts.employeeName);
    return rows.map(mapAccountRow);
  } catch (err) {
    wrapDbError("listHrEmployeeAccounts", err);
  }
}
async function getHrEmployeeAccountByKey(employeeKey) {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrEmployeeAccountByKeySqlite(employeeKey);
    } catch (err) {
      wrapDbError("getHrEmployeeAccountByKey:sqlite", err);
    }
  }
  try {
    const [row] = await db.select().from(hrEmployeeAccounts).where(eq(hrEmployeeAccounts.employeeKey, employeeKey)).limit(1);
    return row || null;
  } catch (err) {
    wrapDbError("getHrEmployeeAccountByKey", err);
  }
}
async function getHrEmployeeAccountByLogin(identifier) {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrEmployeeAccountByLoginSqlite(identifier);
    } catch (err) {
      wrapDbError("getHrEmployeeAccountByLogin:sqlite", err);
    }
  }
  try {
    const clean = identifier.trim().toLowerCase();
    if (!clean) return null;
    const [row] = await db.select().from(hrEmployeeAccounts).where(
      or(
        sql`lower(${hrEmployeeAccounts.username}) = ${clean}`,
        and(
          sql`length(${hrEmployeeAccounts.empNo}) > 0`,
          sql`lower(${hrEmployeeAccounts.empNo}) = ${clean}`
        )
      )
    ).limit(1);
    return row || null;
  } catch (err) {
    wrapDbError("getHrEmployeeAccountByLogin", err);
  }
}
async function getHrEmployeeAccountByGoogleEmail(email) {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrEmployeeAccountByGoogleEmailSqlite(email);
    } catch (err) {
      wrapDbError("getHrEmployeeAccountByGoogleEmail:sqlite", err);
    }
  }
  try {
    const clean = email.trim().toLowerCase();
    if (!clean) return null;
    const [row] = await db.select().from(hrEmployeeAccounts).where(
      and(
        sql`length(${hrEmployeeAccounts.googleEmail}) > 0`,
        sql`lower(${hrEmployeeAccounts.googleEmail}) = ${clean}`
      )
    ).limit(1);
    return row || null;
  } catch (err) {
    wrapDbError("getHrEmployeeAccountByGoogleEmail", err);
  }
}
async function upsertHrEmployeeAccount(input) {
  if (!isCloudSqlConfigured()) {
    try {
      return await upsertHrEmployeeAccountSqlite(input);
    } catch (err) {
      if (err instanceof Error && /already assigned/i.test(err.message)) {
        throw err;
      }
      wrapDbError("upsertHrEmployeeAccount:sqlite", err);
    }
  }
  try {
    const now = /* @__PURE__ */ new Date();
    const existing = await getHrEmployeeAccountByKey(input.employeeKey);
    if (existing) {
      const [updated] = await db.update(hrEmployeeAccounts).set({
        employeeName: input.employeeName,
        empNo: input.empNo,
        department: input.department || "JHS",
        positionTitle: input.positionTitle,
        username: input.username.toLowerCase(),
        ...input.passwordHash !== void 0 ? { passwordHash: input.passwordHash } : {},
        googleEmail: input.googleEmail.toLowerCase(),
        active: input.active,
        ...input.mustChangePassword !== void 0 ? { mustChangePassword: input.mustChangePassword } : {},
        updatedAt: now
      }).where(eq(hrEmployeeAccounts.employeeKey, input.employeeKey)).returning();
      return mapAccountRow(updated);
    }
    const [inserted] = await db.insert(hrEmployeeAccounts).values({
      employeeKey: input.employeeKey,
      employeeName: input.employeeName,
      empNo: input.empNo,
      department: input.department || "JHS",
      positionTitle: input.positionTitle,
      username: input.username.toLowerCase(),
      passwordHash: input.passwordHash || "",
      googleEmail: input.googleEmail.toLowerCase(),
      active: input.active,
      mustChangePassword: Boolean(input.mustChangePassword),
      updatedAt: now
    }).returning();
    return mapAccountRow(inserted);
  } catch (err) {
    const pgErr = err;
    const code = pgErr?.code || pgErr?.cause?.code;
    if (code === "23505") {
      throw new Error("That login username is already assigned to another employee.");
    }
    wrapDbError("upsertHrEmployeeAccount", err);
  }
}
async function updateHrEmployeePassword(employeeKey, passwordHash, mustChangePassword = false) {
  if (!isCloudSqlConfigured()) {
    try {
      return await updateHrEmployeePasswordSqlite(employeeKey, passwordHash, mustChangePassword);
    } catch (err) {
      wrapDbError("updateHrEmployeePassword:sqlite", err);
    }
  }
  try {
    const updated = await db.update(hrEmployeeAccounts).set({
      passwordHash,
      mustChangePassword,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(eq(hrEmployeeAccounts.employeeKey, employeeKey)).returning({ id: hrEmployeeAccounts.id });
    return updated.length > 0;
  } catch (err) {
    wrapDbError("updateHrEmployeePassword", err);
  }
}
async function touchHrEmployeeLastLogin(employeeKey) {
  if (!isCloudSqlConfigured()) {
    await touchHrEmployeeLastLoginSqlite(employeeKey);
    return;
  }
  try {
    await db.update(hrEmployeeAccounts).set({ lastLoginAt: (/* @__PURE__ */ new Date()).toISOString() }).where(eq(hrEmployeeAccounts.employeeKey, employeeKey));
  } catch (err) {
    console.error("Unable to update employee last login:", err);
  }
}
async function deleteHrEmployeeAccount(employeeKey) {
  if (!isCloudSqlConfigured()) {
    try {
      return await deleteHrEmployeeAccountSqlite(employeeKey);
    } catch (err) {
      wrapDbError("deleteHrEmployeeAccount:sqlite", err);
    }
  }
  try {
    const deleted = await db.delete(hrEmployeeAccounts).where(eq(hrEmployeeAccounts.employeeKey, employeeKey)).returning({ id: hrEmployeeAccounts.id });
    return deleted.length > 0;
  } catch (err) {
    wrapDbError("deleteHrEmployeeAccount", err);
  }
}
async function listHrLocatorSlips() {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrLocatorSlipsSqlite();
    } catch (err) {
      wrapDbError("listHrLocatorSlips:sqlite", err);
    }
  }
  return await listHrLocatorSlipsSqlite();
}
async function listHrLocatorSlipsForEmployee(employeeKey) {
  if (!isCloudSqlConfigured()) {
    try {
      return await listHrLocatorSlipsForEmployeeSqlite(employeeKey);
    } catch (err) {
      wrapDbError("listHrLocatorSlipsForEmployee:sqlite", err);
    }
  }
  return await listHrLocatorSlipsForEmployeeSqlite(employeeKey);
}
async function getHrLocatorById(id) {
  if (!isCloudSqlConfigured()) {
    try {
      return await getHrLocatorByIdSqlite(id);
    } catch (err) {
      wrapDbError("getHrLocatorById:sqlite", err);
    }
  }
  return await getHrLocatorByIdSqlite(id);
}
async function createHrLocatorSlip(input) {
  if (!isCloudSqlConfigured()) {
    try {
      return await createHrLocatorSlipSqlite(input);
    } catch (err) {
      wrapDbError("createHrLocatorSlip:sqlite", err);
    }
  }
  return await createHrLocatorSlipSqlite(input);
}
async function updateHrLocatorStatus(id, payload) {
  if (!isCloudSqlConfigured()) {
    try {
      return await updateHrLocatorStatusSqlite(id, payload);
    } catch (err) {
      wrapDbError("updateHrLocatorStatus:sqlite", err);
    }
  }
  return await updateHrLocatorStatusSqlite(id, payload);
}
async function deleteHrLocatorSlip(id) {
  if (!isCloudSqlConfigured()) {
    try {
      return await deleteHrLocatorSlipSqlite(id);
    } catch (err) {
      wrapDbError("deleteHrLocatorSlip:sqlite", err);
    }
  }
  return await deleteHrLocatorSlipSqlite(id);
}

// src/routes/schoolHeadRoutes.ts
import crypto from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";
import express from "express";
var SESSION_TTL_MS = 12 * 60 * 60 * 1e3;
var LOGIN_WINDOW_MS = 10 * 60 * 1e3;
var MAX_LOGIN_ATTEMPTS = 6;
var SCRYPT_KEYLEN = 64;
var schoolHeadSessions = /* @__PURE__ */ new Map();
var loginAttempts = /* @__PURE__ */ new Map();
var sseClients = /* @__PURE__ */ new Set();
function emitSchoolHeadFilingEvent(event) {
  const payload = JSON.stringify({
    ...event,
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
  for (const client of sseClients) {
    try {
      client.write(`data: ${payload}

`);
    } catch {
      sseClients.delete(client);
    }
  }
}
function str2(val, maxLen = 400) {
  return String(val ?? "").trim().slice(0, maxLen);
}
function parsePositiveInt(raw) {
  const s3 = String(raw ?? "").trim();
  if (!/^\d+$/.test(s3)) return null;
  const n = Number(s3);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
function extractBearer(req) {
  const authHeader = String(req.headers.authorization || "");
  if (!authHeader.startsWith("Bearer ")) return "";
  return authHeader.slice(7).trim();
}
function hashPasswordScrypt(password, saltHex) {
  const salt = saltHex ? Buffer.from(saltHex, "hex") : crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  return { salt: salt.toString("hex"), hash: derived.toString("hex") };
}
function verifyPasswordScrypt(password, saltHex, expectedHashHex) {
  try {
    const { hash } = hashPasswordScrypt(password, saltHex);
    const actual = Buffer.from(hash, "hex");
    const expected = Buffer.from(expectedHashHex, "hex");
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
function safeEqualStrings(a, b) {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}
function normalizeAnswer(answer) {
  return String(answer || "").trim().replace(/\s+/g, " ").toLowerCase();
}
function cleanupExpiredSessions() {
  const now = Date.now();
  for (const [token, rec] of schoolHeadSessions.entries()) {
    if (rec.expiresAt <= now) schoolHeadSessions.delete(token);
  }
}
function checkRateLimit(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_LOGIN_ATTEMPTS) return false;
  entry.count += 1;
  return true;
}
function clearRateLimit(key) {
  loginAttempts.delete(key);
}
function buildPendingItems(leaves, travels, locators) {
  const items = [];
  for (const l of leaves) {
    if (l.status !== "Pending" && l.status !== "Endorsed") continue;
    items.push({
      kind: "leave",
      id: l.id,
      controlNo: l.controlNo,
      employeeKey: l.employeeKey,
      employeeName: l.employeeName,
      empNo: l.empNo,
      department: l.department,
      positionTitle: l.positionTitle,
      dateFiled: l.dateFiled,
      summary: `${l.leaveTypeLabel} \u2022 ${l.workingDays} working day${l.workingDays === 1 ? "" : "s"}${l.withPay ? " (With Pay)" : ""}`,
      dateLabel: formatShortDateRange(l.startDate, l.endDate),
      startDate: l.startDate,
      endDate: l.endDate,
      status: l.status,
      createdAt: l.createdAt,
      raw: l,
      rawItem: l
    });
  }
  for (const t of travels) {
    if (t.status !== "Pending" && t.status !== "Endorsed") continue;
    items.push({
      kind: "travel",
      id: t.id,
      controlNo: t.controlNo,
      employeeKey: t.employeeKey,
      employeeName: t.employeeName,
      empNo: t.empNo,
      department: t.department,
      positionTitle: t.positionTitle,
      dateFiled: t.dateFiled,
      summary: `Travel Authority (${t.travelType}) \u2014 ${t.destination}`,
      dateLabel: formatShortDateRange(t.startDate, t.endDate),
      startDate: t.startDate,
      endDate: t.endDate,
      status: t.status,
      createdAt: t.createdAt,
      raw: t,
      rawItem: t
    });
  }
  for (const loc of locators) {
    if (loc.status !== "Pending" && loc.status !== "Endorsed") continue;
    items.push({
      kind: "locator",
      id: loc.id,
      controlNo: loc.controlNo,
      employeeKey: loc.employeeKey,
      employeeName: loc.employeeName,
      empNo: loc.empNo,
      department: loc.department,
      positionTitle: loc.positionTitle,
      dateFiled: loc.dateFiled,
      summary: `Locator Slip (${loc.locatorType}) \u2014 ${loc.destination}`,
      dateLabel: `${loc.locatorDate}${loc.timeRange ? ` (${loc.timeRange})` : ""}`,
      startDate: loc.locatorDate,
      endDate: loc.locatorDate,
      status: loc.status,
      createdAt: loc.createdAt,
      raw: loc,
      rawItem: loc
    });
  }
  items.sort((a, b) => (b.createdAt || b.dateFiled).localeCompare(a.createdAt || a.dateFiled));
  return items;
}
function createSchoolHeadRouter(dataDir, getSchoolHeader) {
  const router = express.Router();
  const authFile = path2.join(dataDir, "school-head-auth.json");
  const loadCred = () => {
    try {
      if (!fs2.existsSync(authFile)) return null;
      const parsed = JSON.parse(fs2.readFileSync(authFile, "utf8"));
      if (!parsed?.username || !parsed?.salt || !parsed?.hash) return null;
      return parsed;
    } catch {
      return null;
    }
  };
  const saveCred = (cred) => {
    fs2.mkdirSync(dataDir, { recursive: true });
    fs2.writeFileSync(authFile, JSON.stringify(cred, null, 2), "utf8");
  };
  const getEnvCred = () => {
    const pw = (process.env.SCHOOL_HEAD_PASSWORD || "").trim();
    if (!pw) return null;
    return {
      username: (process.env.SCHOOL_HEAD_USERNAME || "principal").trim(),
      password: pw,
      displayName: (process.env.SCHOOL_HEAD_NAME || "").trim(),
      title: (process.env.SCHOOL_HEAD_TITLE || "School Principal").trim()
    };
  };
  const requireSchoolHeadAuth = (req, res, next) => {
    cleanupExpiredSessions();
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: "School Head sign-in required." });
      return;
    }
    const session = schoolHeadSessions.get(token);
    if (!session || session.expiresAt <= Date.now()) {
      res.status(401).json({ error: "Your School Head session has expired. Please sign in again." });
      return;
    }
    req.schoolHeadSession = session;
    next();
  };
  router.get("/auth/status", async (req, res) => {
    cleanupExpiredSessions();
    const envCred = getEnvCred();
    const stored = loadCred();
    const header = await getSchoolHeader().catch(() => null);
    const token = extractBearer(req);
    const session = token ? schoolHeadSessions.get(token) : void 0;
    const isAuth = Boolean(session && session.expiresAt > Date.now());
    res.json({
      needsSetup: !envCred && !stored,
      configuredViaEnv: Boolean(envCred),
      hasSecurityQuestions: Boolean(stored?.securityQuestions?.length === 2),
      authenticated: isAuth,
      username: isAuth ? session.username : "",
      displayName: isAuth ? session.displayName : "",
      title: isAuth ? session.title : "",
      defaultSignatoryName: stored?.displayName || envCred?.displayName || header?.approvedByName || "",
      defaultSignatoryTitle: stored?.title || envCred?.title || header?.approvedByTitle || "School Principal"
    });
  });
  router.post("/auth/setup", (req, res) => {
    const envCred = getEnvCred();
    if (envCred || loadCred()) {
      res.status(409).json({ error: "School Head account is already configured." });
      return;
    }
    const b = req.body || {};
    const username = str2(b.username, 60);
    const displayName = str2(b.displayName, 140);
    const title = str2(b.title, 120) || "School Principal";
    const password = String(b.password || "");
    const rawQuestions = b.securityQuestions;
    if (username.length < 3 || !/^[a-zA-Z0-9._-]+$/.test(username)) {
      res.status(400).json({ error: "Username must be at least 3 letters, numbers, dots, or underscores." });
      return;
    }
    if (!displayName) {
      res.status(400).json({ error: "Full name of the School Head is required." });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: "Password must be at least 8 characters long." });
      return;
    }
    if (!Array.isArray(rawQuestions) || rawQuestions.length !== 2) {
      res.status(400).json({ error: "Please provide 2 distinct security questions and answers." });
      return;
    }
    const questions = [];
    const seen = /* @__PURE__ */ new Set();
    for (const q of rawQuestions) {
      const qText = str2(q?.question, 220);
      const aNorm = normalizeAnswer(str2(q?.answer, 200));
      if (qText.length < 5 || aNorm.length < 2) {
        res.status(400).json({ error: "Each security question and answer must be filled in." });
        return;
      }
      if (seen.has(qText.toLowerCase())) {
        res.status(400).json({ error: "Please pick 2 different security questions." });
        return;
      }
      seen.add(qText.toLowerCase());
      const hashedAns = hashPasswordScrypt(aNorm);
      questions.push({ question: qText, salt: hashedAns.salt, hash: hashedAns.hash });
    }
    const hashedPw = hashPasswordScrypt(password);
    const cred = {
      username,
      displayName,
      title,
      salt: hashedPw.salt,
      hash: hashedPw.hash,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      securityQuestions: questions
    };
    saveCred(cred);
    const token = crypto.randomBytes(32).toString("hex");
    const session = {
      token,
      username,
      displayName,
      title,
      role: "school_head",
      expiresAt: Date.now() + SESSION_TTL_MS
    };
    schoolHeadSessions.set(token, session);
    const { token: _t, expiresAt: _e, ...publicSession } = session;
    res.status(201).json({ token, session: publicSession });
  });
  router.post("/auth/login", async (req, res) => {
    const ipKey = req.ip || "local";
    if (!checkRateLimit(ipKey)) {
      res.status(429).json({ error: "Too many sign-in attempts. Please wait a few minutes." });
      return;
    }
    const b = req.body || {};
    const username = str2(b.username, 60);
    const password = String(b.password || "");
    if (!username || !password) {
      res.status(400).json({ error: "Username and password are required." });
      return;
    }
    const envCred = getEnvCred();
    const stored = loadCred();
    const header = await getSchoolHeader().catch(() => null);
    let matched = null;
    if (envCred && safeEqualStrings(username.toLowerCase(), envCred.username.toLowerCase())) {
      if (safeEqualStrings(password, envCred.password)) {
        matched = {
          username: envCred.username,
          displayName: envCred.displayName || header?.approvedByName || "School Head",
          title: envCred.title || header?.approvedByTitle || "School Principal",
          role: "school_head"
        };
      }
    } else if (stored && safeEqualStrings(username.toLowerCase(), stored.username.toLowerCase())) {
      if (verifyPasswordScrypt(password, stored.salt, stored.hash)) {
        matched = {
          username: stored.username,
          displayName: stored.displayName || header?.approvedByName || "School Head",
          title: stored.title || header?.approvedByTitle || "School Principal",
          role: "school_head"
        };
      }
    }
    if (!matched) {
      res.status(401).json({ error: "Invalid School Head username or password." });
      return;
    }
    clearRateLimit(ipKey);
    const token = crypto.randomBytes(32).toString("hex");
    const session = {
      ...matched,
      token,
      expiresAt: Date.now() + SESSION_TTL_MS
    };
    schoolHeadSessions.set(token, session);
    const { token: _t, expiresAt: _e, ...publicSession } = session;
    res.json({ token, session: publicSession });
  });
  router.post("/auth/logout", (req, res) => {
    const token = extractBearer(req);
    if (token) schoolHeadSessions.delete(token);
    res.json({ ok: true });
  });
  router.post("/auth/forgot-password/questions", (req, res) => {
    const stored = loadCred();
    if (!stored || !stored.securityQuestions || stored.securityQuestions.length !== 2) {
      res.status(404).json({ error: "Password recovery is not configured for this School Head account." });
      return;
    }
    const username = str2(req.body?.username, 60);
    if (!username || username.toLowerCase() !== stored.username.toLowerCase()) {
      res.status(404).json({ error: "School Head username not found." });
      return;
    }
    res.json({
      username: stored.username,
      questions: stored.securityQuestions.map((q) => q.question)
    });
  });
  router.post("/auth/forgot-password/reset", (req, res) => {
    const stored = loadCred();
    if (!stored || !stored.securityQuestions || stored.securityQuestions.length !== 2) {
      res.status(404).json({ error: "Password recovery is not configured." });
      return;
    }
    const b = req.body || {};
    const username = str2(b.username, 60);
    const answers = Array.isArray(b.answers) ? b.answers : [];
    const newPassword = String(b.newPassword || "");
    if (username.toLowerCase() !== stored.username.toLowerCase()) {
      res.status(400).json({ error: "Invalid School Head username." });
      return;
    }
    if (answers.length !== 2 || newPassword.length < 8) {
      res.status(400).json({ error: "Answer both questions and provide a password of at least 8 characters." });
      return;
    }
    for (let i = 0; i < 2; i += 1) {
      const q = stored.securityQuestions[i];
      if (!verifyPasswordScrypt(normalizeAnswer(String(answers[i] || "")), q.salt, q.hash)) {
        res.status(401).json({ error: "One or more security answers are incorrect." });
        return;
      }
    }
    const hashedPw = hashPasswordScrypt(newPassword);
    saveCred({
      ...stored,
      salt: hashedPw.salt,
      hash: hashedPw.hash,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    res.json({ ok: true });
  });
  router.get("/events", requireSchoolHeadAuth, (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
    sseClients.add(res);
    res.write(`data: ${JSON.stringify({ type: "heartbeat", timestamp: (/* @__PURE__ */ new Date()).toISOString() })}

`);
    const keepAlive = setInterval(() => {
      try {
        res.write(`data: ${JSON.stringify({ type: "heartbeat", timestamp: (/* @__PURE__ */ new Date()).toISOString() })}

`);
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 25e3);
    req.on("close", () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });
  router.get("/pending", requireSchoolHeadAuth, async (_req, res) => {
    try {
      const [leaves, travels, locators] = await Promise.all([
        listHrLeaveApplications(),
        listHrTravelAuthorities(),
        listHrLocatorSlips()
      ]);
      const pendingItems = buildPendingItems(leaves, travels, locators);
      res.json({ pendingItems, pendingCount: pendingItems.length });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load pending requests."
      });
    }
  });
  router.get("/dashboard", requireSchoolHeadAuth, async (req, res) => {
    try {
      const [leaves, travels, locators, personnel, schoolHeader] = await Promise.all([
        listHrLeaveApplications(),
        listHrTravelAuthorities(),
        listHrLocatorSlips(),
        listHrPersonnel(),
        getSchoolHeader()
      ]);
      const pendingItems = buildPendingItems(leaves, travels, locators);
      const recentHistory = [
        ...leaves.filter((l) => l.status !== "Pending" && l.status !== "Endorsed").map((l) => ({
          kind: "leave",
          id: l.id,
          controlNo: l.controlNo,
          employeeKey: l.employeeKey,
          employeeName: l.employeeName,
          empNo: l.empNo,
          department: l.department,
          positionTitle: l.positionTitle,
          dateFiled: l.dateFiled,
          summary: l.leaveTypeLabel,
          dateLabel: formatShortDateRange(l.startDate, l.endDate),
          status: l.status,
          createdAt: l.decidedAt || l.updatedAt,
          raw: l,
          rawItem: l
        })),
        ...travels.filter((t) => t.status !== "Pending" && t.status !== "Endorsed").map((t) => ({
          kind: "travel",
          id: t.id,
          controlNo: t.controlNo,
          employeeKey: t.employeeKey,
          employeeName: t.employeeName,
          empNo: t.empNo,
          department: t.department,
          positionTitle: t.positionTitle,
          dateFiled: t.dateFiled,
          summary: t.destination,
          dateLabel: formatShortDateRange(t.startDate, t.endDate),
          status: t.status,
          createdAt: t.decidedAt || t.updatedAt,
          raw: t,
          rawItem: t
        })),
        ...locators.filter((loc) => loc.status !== "Pending" && loc.status !== "Endorsed").map((loc) => ({
          kind: "locator",
          id: loc.id,
          controlNo: loc.controlNo,
          employeeKey: loc.employeeKey,
          employeeName: loc.employeeName,
          empNo: loc.empNo,
          department: loc.department,
          positionTitle: loc.positionTitle,
          dateFiled: loc.dateFiled,
          summary: loc.destination,
          dateLabel: loc.locatorDate,
          status: loc.status,
          createdAt: loc.decidedAt || loc.updatedAt,
          raw: loc,
          rawItem: loc
        }))
      ].sort((a, b) => (b.createdAt || b.dateFiled).localeCompare(a.createdAt || a.dateFiled)).slice(0, 30);
      const { token: _t, expiresAt: _e, ...publicSession } = req.schoolHeadSession;
      const payload = {
        session: publicSession,
        pendingItems,
        recentHistory,
        leaves,
        travels,
        locators,
        personnel,
        schoolHeader,
        pendingCount: pendingItems.length,
        counts: {
          pendingLeaves: pendingItems.filter((i) => i.kind === "leave").length,
          pendingTravels: pendingItems.filter((i) => i.kind === "travel").length,
          pendingLocators: pendingItems.filter((i) => i.kind === "locator").length,
          totalPending: pendingItems.length
        }
      };
      res.json(payload);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load School Head dashboard."
      });
    }
  });
  router.post("/decide", requireSchoolHeadAuth, async (req, res) => {
    try {
      const b = req.body || {};
      const kind = str2(b.kind, 20);
      const id = parsePositiveInt(b.id);
      if (kind !== "leave" && kind !== "travel" && kind !== "locator" || !id) {
        res.status(400).json({ error: "Valid request kind and ID are required." });
        return;
      }
      const decision = str2(b.decision, 30);
      if (decision !== "Approved" && decision !== "Disapproved") {
        res.status(400).json({ error: "Decision must be Approved or Disapproved." });
        return;
      }
      const remarksCheck = validateDecisionPayload(decision, str2(b.remarks, 600));
      if (!remarksCheck.ok) {
        res.status(400).json({ error: remarksCheck.error });
        return;
      }
      const schoolHeader = await getSchoolHeader().catch(() => null);
      const session = req.schoolHeadSession;
      const approverName = session.displayName && session.displayName !== "School Head" ? session.displayName : schoolHeader?.approvedByName || session.displayName || "School Head";
      let updated = null;
      if (kind === "leave") {
        const existing = await getHrLeaveById(id);
        if (!existing) {
          res.status(404).json({ error: "Leave application not found." });
          return;
        }
        updated = await updateHrLeaveStatus(id, {
          status: decision,
          approverName,
          approverRemarks: remarksCheck.remarks || ""
        });
      } else if (kind === "travel") {
        const existing = await getHrTravelById(id);
        if (!existing) {
          res.status(404).json({ error: "Travel authority not found." });
          return;
        }
        updated = await updateHrTravelStatus(id, {
          status: decision,
          approverName,
          approverRemarks: remarksCheck.remarks || ""
        });
      } else {
        const existing = await getHrLocatorById(id);
        if (!existing) {
          res.status(404).json({ error: "Locator slip not found." });
          return;
        }
        updated = await updateHrLocatorStatus(id, {
          status: decision,
          approverName,
          approverRemarks: remarksCheck.remarks || ""
        });
      }
      if (!updated) {
        res.status(404).json({ error: "Request could not be updated." });
        return;
      }
      emitSchoolHeadFilingEvent({
        type: "filing_updated",
        kind,
        id: updated.id,
        controlNo: updated.controlNo,
        employeeName: updated.employeeName,
        status: updated.status
      });
      const [leaves, travels, locators] = await Promise.all([
        listHrLeaveApplications(),
        listHrTravelAuthorities(),
        listHrLocatorSlips()
      ]);
      const pendingItems = buildPendingItems(leaves, travels, locators);
      res.json({
        item: updated,
        pendingItems,
        pendingCount: pendingItems.length
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to save decision."
      });
    }
  });
  return router;
}

// src/utils/employeeAuthServer.ts
import crypto2 from "node:crypto";
import fs3 from "node:fs";
import path3 from "node:path";
import { fileURLToPath } from "node:url";
var SCRYPT_KEY_LEN = 64;
var FIREBASE_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
var cachedCerts = null;
var cachedFirebaseProjectId = null;
function getFirebaseProjectId() {
  if (cachedFirebaseProjectId) return cachedFirebaseProjectId;
  try {
    const currentFile2 = typeof __filename === "string" && __filename ? __filename : fileURLToPath(import.meta.url);
    const currentDir2 = path3.dirname(currentFile2);
    const candidates = [
      path3.resolve(process.cwd(), "firebase-applet-config.json"),
      path3.resolve(currentDir2, "../../firebase-applet-config.json"),
      path3.resolve(currentDir2, "../firebase-applet-config.json")
    ];
    for (const file of candidates) {
      if (fs3.existsSync(file)) {
        const parsed = JSON.parse(fs3.readFileSync(file, "utf8"));
        if (parsed.projectId) {
          cachedFirebaseProjectId = parsed.projectId;
          return parsed.projectId;
        }
      }
    }
  } catch {
  }
  return process.env.FIREBASE_PROJECT_ID || "";
}
function hashEmployeePassword(password) {
  const salt = crypto2.randomBytes(16).toString("hex");
  const derived = crypto2.scryptSync(password, salt, SCRYPT_KEY_LEN).toString("hex");
  return `scrypt:${salt}:${derived}`;
}
function verifyEmployeePassword(password, storedHash) {
  if (!storedHash || !storedHash.startsWith("scrypt:")) return false;
  const parts = storedHash.split(":");
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const expected = Buffer.from(hexHash, "hex");
    const actual = crypto2.scryptSync(password, salt, expected.length);
    if (expected.length !== actual.length) return false;
    return crypto2.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}
function generateOpaqueSessionToken() {
  return crypto2.randomBytes(32).toString("base64url");
}
async function fetchGooglePublicCerts() {
  const now = Date.now();
  if (cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }
  const res = await fetch(FIREBASE_CERTS_URL);
  if (!res.ok) {
    throw new Error("Unable to fetch Google signing certificates.");
  }
  const certs = await res.json();
  const cacheControl = res.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1e3 : 3600 * 1e3;
  cachedCerts = { certs, expiresAt: now + ttlMs };
  return certs;
}
function decodeBase64UrlJson(segment) {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
}
async function verifyFirebaseIdToken(idToken) {
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error("Google sign-in is not configured on the server.");
  }
  const parts = String(idToken || "").split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid Google sign-in token format.");
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Unsupported Google sign-in token algorithm.");
  }
  const certs = await fetchGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error("Google sign-in certificate not recognized.");
  }
  const verifier = crypto2.createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigNorm = signatureB64.replace(/-/g, "+").replace(/_/g, "/");
  const sigBuf = Buffer.from(sigNorm + "=".repeat((4 - sigNorm.length % 4) % 4), "base64");
  if (!verifier.verify(certPem, sigBuf)) {
    throw new Error("Google sign-in token signature is invalid.");
  }
  const payload = decodeBase64UrlJson(payloadB64);
  const nowSec = Math.floor(Date.now() / 1e3);
  const expectedIss = `https://securetoken.google.com/${projectId}`;
  if (payload.aud !== projectId) {
    throw new Error("Google sign-in token audience mismatch.");
  }
  if (payload.iss !== expectedIss) {
    throw new Error("Google sign-in token issuer mismatch.");
  }
  if (!payload.sub || typeof payload.sub !== "string") {
    throw new Error("Google sign-in token is missing subject.");
  }
  if (typeof payload.exp !== "number" || payload.exp <= nowSec - 60) {
    throw new Error("Google sign-in token has expired. Please try again.");
  }
  if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) {
    throw new Error("Google sign-in token issued-at time is invalid.");
  }
  const email = String(payload.email || "").trim().toLowerCase();
  if (!email || payload.email_verified !== true) {
    throw new Error("Please use a verified Google email address.");
  }
  return {
    uid: payload.sub,
    email,
    emailVerified: true,
    name: String(payload.name || "").trim()
  };
}

// src/utils/employeeAuthRules.ts
var SELF_SERVICE_PROFILE_FIELDS = [
  "bloodType",
  "mobileNumber",
  "email",
  "residentialAddress",
  "emergencyContactName",
  "emergencyContactRelation",
  "emergencyContactPhone"
];
function normalizeLoginIdentifier(raw) {
  return String(raw || "").trim().toLowerCase().slice(0, 120);
}
function normalizeEmail(raw) {
  const email = String(raw || "").trim().toLowerCase().slice(0, 180);
  if (!email) return "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "";
  return email;
}
function validateEmployeeUsername(raw) {
  const value = normalizeLoginIdentifier(raw);
  if (value.length < 3 || value.length > 60) {
    return { ok: false, value, error: "Username must be 3 to 60 characters." };
  }
  if (!/^[a-z0-9._@-]+$/.test(value)) {
    return {
      ok: false,
      value,
      error: "Username may only contain letters, numbers, dots, underscores, hyphens, or @."
    };
  }
  return { ok: true, value };
}
function validateEmployeePassword(raw) {
  const pwd = String(raw || "");
  if (pwd.length < 8) {
    return { ok: false, error: "Password must be at least 8 characters long." };
  }
  if (pwd.length > 128) {
    return { ok: false, error: "Password must be 128 characters or fewer." };
  }
  return { ok: true };
}
function pickSelfServiceProfileFields(input) {
  const result = {};
  for (const field of SELF_SERVICE_PROFILE_FIELDS) {
    if (input[field] !== void 0) {
      const maxLen = field === "residentialAddress" ? 300 : field === "email" ? 160 : 80;
      const val = String(input[field] ?? "").trim().slice(0, maxLen);
      result[field] = field === "email" && val ? normalizeEmail(val) : val;
    }
  }
  return result;
}

// src/routes/hrRoutes.ts
var VALID_201_CATEGORIES = new Set(HR_201_CHECKLIST.map((c) => c.id));
var VALID_DOC_STATUSES2 = /* @__PURE__ */ new Set(["Pending", "Verified", "Needs Renewal"]);
var VALID_REQUEST_STATUSES2 = /* @__PURE__ */ new Set([
  "Pending",
  "Endorsed",
  "Approved",
  "Disapproved",
  "Cancelled",
  "Completed"
]);
function str3(val, maxLen = 400) {
  return String(val ?? "").trim().slice(0, maxLen);
}
function parsePositiveInt2(raw) {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
function createHrRouter(requireAdminAuth2, largeJsonParser2, revokeEmployeeSessions2) {
  const router = express2.Router();
  router.use(requireAdminAuth2);
  router.get("/summary", async (_req, res) => {
    try {
      const summary = await getHrSummary();
      res.json(summary);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load HR summary."
      });
    }
  });
  router.get("/personnel", async (_req, res) => {
    try {
      const items = await listHrPersonnel();
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load personnel records."
      });
    }
  });
  const sanitizePersonnelPayload = (employeeKey, b) => ({
    employeeKey,
    empNo: str3(b.empNo, 80),
    fullName: str3(b.fullName, 180),
    department: str3(b.department, 40) || "JHS",
    positionTitle: str3(b.positionTitle, 140),
    plantillaItemNo: str3(b.plantillaItemNo, 100),
    employmentStatus: str3(b.employmentStatus, 60) || "Permanent",
    salaryGrade: str3(b.salaryGrade, 40),
    stepIncrement: str3(b.stepIncrement, 30) || "Step 1",
    dateOfOriginalAppointment: isValidIsoDate(str3(b.dateOfOriginalAppointment, 20)) ? str3(b.dateOfOriginalAppointment, 20) : "",
    dateOfLastPromotion: isValidIsoDate(str3(b.dateOfLastPromotion, 20)) ? str3(b.dateOfLastPromotion, 20) : "",
    tin: str3(b.tin, 60),
    gsisNo: str3(b.gsisNo, 60),
    philhealthNo: str3(b.philhealthNo, 60),
    pagibigNo: str3(b.pagibigNo, 60),
    prcLicenseNo: str3(b.prcLicenseNo, 60),
    prcExpiryDate: isValidIsoDate(str3(b.prcExpiryDate, 20)) ? str3(b.prcExpiryDate, 20) : "",
    highestEducation: str3(b.highestEducation, 160),
    eligibility: str3(b.eligibility, 160),
    bloodType: str3(b.bloodType, 20),
    mobileNumber: str3(b.mobileNumber, 40),
    email: str3(b.email, 160),
    residentialAddress: str3(b.residentialAddress, 300),
    emergencyContactName: str3(b.emergencyContactName, 140),
    emergencyContactRelation: str3(b.emergencyContactRelation, 80),
    emergencyContactPhone: str3(b.emergencyContactPhone, 40),
    notes: str3(b.notes, 1e3)
  });
  router.post("/personnel/bulk", async (req, res) => {
    try {
      const rawItems = req.body?.items;
      if (!Array.isArray(rawItems) || rawItems.length === 0) {
        res.status(400).json({ error: "Provide at least one personnel record to sync." });
        return;
      }
      if (rawItems.length > 500) {
        res.status(400).json({ error: "Bulk sync accepts up to 500 personnel records per batch." });
        return;
      }
      const sanitized = [];
      for (const entry of rawItems) {
        const b = entry || {};
        const employeeKey = str3(b.employeeKey, 160);
        const fullName = str3(b.fullName, 180);
        if (!employeeKey || !fullName) continue;
        sanitized.push(sanitizePersonnelPayload(employeeKey, b));
      }
      if (sanitized.length === 0) {
        res.status(400).json({ error: "No valid personnel rows found to sync." });
        return;
      }
      const items = await bulkUpsertHrPersonnel(sanitized);
      res.json({ items, count: items.length });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to sync personnel records."
      });
    }
  });
  router.put("/personnel/:employeeKey", async (req, res) => {
    try {
      const employeeKey = str3(req.params.employeeKey, 160);
      if (!employeeKey) {
        res.status(400).json({ error: "Employee key is required." });
        return;
      }
      const b = req.body || {};
      const fullName = str3(b.fullName, 180);
      if (!fullName) {
        res.status(400).json({ error: "Full name is required." });
        return;
      }
      const saved = await upsertHrPersonnel(sanitizePersonnelPayload(employeeKey, b));
      res.json({ item: saved });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to save personnel record."
      });
    }
  });
  router.get("/documents", async (req, res) => {
    try {
      const empKey = typeof req.query.employeeKey === "string" ? str3(req.query.employeeKey, 160) : void 0;
      const items = await listHr201Documents(empKey || void 0);
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load 201 file records."
      });
    }
  });
  router.post("/documents", largeJsonParser2, async (req, res) => {
    try {
      const b = req.body || {};
      const employeeKey = str3(b.employeeKey, 160);
      const employeeName = str3(b.employeeName, 180);
      const category = str3(b.category, 60);
      const documentTitle = str3(b.documentTitle, 180);
      if (!employeeKey || !employeeName) {
        res.status(400).json({ error: "Employee is required." });
        return;
      }
      if (!VALID_201_CATEGORIES.has(category)) {
        res.status(400).json({ error: "Invalid 201 document category." });
        return;
      }
      if (!documentTitle) {
        res.status(400).json({ error: "Document title is required." });
        return;
      }
      const rawDataUrl = typeof b.fileDataUrl === "string" ? b.fileDataUrl.trim() : "";
      const fileCheck = validate201FileDataUrl(rawDataUrl);
      if (!fileCheck.ok) {
        res.status(400).json({ error: fileCheck.error || "Invalid attachment file." });
        return;
      }
      const created = await createHr201Document({
        employeeKey,
        employeeName,
        category,
        documentTitle,
        documentNumber: str3(b.documentNumber, 100),
        dateIssued: isValidIsoDate(str3(b.dateIssued, 20)) ? str3(b.dateIssued, 20) : "",
        expiryDate: isValidIsoDate(str3(b.expiryDate, 20)) ? str3(b.expiryDate, 20) : "",
        fileName: rawDataUrl ? sanitizeUploadFileName(str3(b.fileName, 140)) : "",
        mimeType: fileCheck.mimeType,
        fileSizeBytes: fileCheck.approxBytes,
        fileDataUrl: rawDataUrl,
        remarks: str3(b.remarks, 500),
        uploadedBy: str3(b.uploadedBy, 100) || "HR Administrator"
      });
      res.status(201).json({ item: created });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to save 201 document."
      });
    }
  });
  router.get("/documents/:id/download", async (req, res) => {
    try {
      const id = parsePositiveInt2(String(req.params.id || ""));
      if (!id) {
        res.status(400).json({ error: "Invalid document ID." });
        return;
      }
      const doc = await getHr201DocumentFile(id);
      if (!doc || !doc.fileDataUrl) {
        res.status(404).json({ error: "Attachment file not found." });
        return;
      }
      const fileCheck = validate201FileDataUrl(doc.fileDataUrl);
      if (!fileCheck.ok) {
        res.status(422).json({ error: "Stored file format is invalid." });
        return;
      }
      const commaIdx = doc.fileDataUrl.indexOf(",");
      const b64 = commaIdx >= 0 ? doc.fileDataUrl.slice(commaIdx + 1) : "";
      const buffer = Buffer.from(b64, "base64");
      const safeName = sanitizeUploadFileName(doc.fileName || "document");
      res.setHeader("Content-Type", fileCheck.mimeType || "application/octet-stream");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to download file."
      });
    }
  });
  router.patch("/documents/:id/verify", async (req, res) => {
    try {
      const id = parsePositiveInt2(String(req.params.id || ""));
      if (!id) {
        res.status(400).json({ error: "Invalid document ID." });
        return;
      }
      const b = req.body || {};
      const status = str3(b.verificationStatus, 40);
      if (!VALID_DOC_STATUSES2.has(status)) {
        res.status(400).json({ error: "Invalid verification status." });
        return;
      }
      const updated = await updateHr201DocumentStatus(
        id,
        status,
        b.remarks !== void 0 ? str3(b.remarks, 500) : void 0
      );
      if (!updated) {
        res.status(404).json({ error: "201 document not found." });
        return;
      }
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to update document status."
      });
    }
  });
  router.delete("/documents/:id", async (req, res) => {
    try {
      const id = parsePositiveInt2(String(req.params.id || ""));
      if (!id) {
        res.status(400).json({ error: "Invalid document ID." });
        return;
      }
      const ok = await deleteHr201Document(id);
      if (!ok) {
        res.status(404).json({ error: "201 document not found." });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to delete document."
      });
    }
  });
  router.get("/leaves", async (_req, res) => {
    try {
      const items = await listHrLeaveApplications();
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load leave applications."
      });
    }
  });
  router.post("/leaves", async (req, res) => {
    try {
      const b = req.body || {};
      const employeeKey = str3(b.employeeKey, 160);
      const employeeName = str3(b.employeeName, 180);
      const leaveTypeId = str3(b.leaveTypeId, 60);
      const leaveTypeLabel = str3(b.leaveTypeLabel, 140);
      const startDate = str3(b.startDate, 20);
      const endDate = str3(b.endDate, 20);
      const dateFiled = isValidIsoDate(str3(b.dateFiled, 20)) ? str3(b.dateFiled, 20) : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const workingDays = Number(b.workingDays);
      const monthlySalary = Number(b.monthlySalary || 0);
      const creditBalanceAtFiling = Number(b.creditBalanceAtFiling || 0);
      if (!employeeKey || !employeeName) {
        res.status(400).json({ error: "Select an employee for the leave application." });
        return;
      }
      if (!leaveTypeId || !leaveTypeLabel) {
        res.status(400).json({ error: "Select a CSC leave type." });
        return;
      }
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
        res.status(400).json({ error: "Enter valid inclusive start and end dates." });
        return;
      }
      if (!Number.isFinite(workingDays) || workingDays <= 0 || workingDays > 365) {
        res.status(400).json({ error: "Working days must be between 0.5 and 365." });
        return;
      }
      const created = await createHrLeaveApplication({
        employeeKey,
        employeeName,
        empNo: str3(b.empNo, 80),
        department: str3(b.department, 40) || "JHS",
        positionTitle: str3(b.positionTitle, 140),
        monthlySalary: Number.isFinite(monthlySalary) && monthlySalary >= 0 ? monthlySalary : 0,
        leaveTypeId,
        leaveTypeLabel,
        withPay: Boolean(b.withPay),
        dateFiled,
        startDate,
        endDate,
        workingDays,
        commutation: b.commutation === "Requested" ? "Requested" : "Not Requested",
        locationDetail: str3(b.locationDetail, 240),
        reason: str3(b.reason, 800),
        creditBalanceAtFiling: Number.isFinite(creditBalanceAtFiling) && creditBalanceAtFiling >= 0 ? creditBalanceAtFiling : 0
      });
      emitSchoolHeadFilingEvent({
        type: "filing_created",
        kind: "leave",
        id: created.id,
        controlNo: created.controlNo,
        employeeName: created.employeeName,
        status: created.status
      });
      res.status(201).json({ item: created });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to file leave application."
      });
    }
  });
  router.patch("/leaves/:id/status", async (req, res) => {
    try {
      const id = parsePositiveInt2(String(req.params.id || ""));
      if (!id) {
        res.status(400).json({ error: "Invalid leave application ID." });
        return;
      }
      const b = req.body || {};
      let nextStatus;
      if (b.status !== void 0) {
        const s3 = str3(b.status, 40);
        if (!VALID_REQUEST_STATUSES2.has(s3)) {
          res.status(400).json({ error: "Invalid status value." });
          return;
        }
        nextStatus = s3;
      }
      const updated = await updateHrLeaveStatus(id, {
        status: nextStatus,
        approverName: b.approverName !== void 0 ? str3(b.approverName, 140) : void 0,
        approverRemarks: b.approverRemarks !== void 0 ? str3(b.approverRemarks, 600) : void 0,
        postedToDtr: typeof b.postedToDtr === "boolean" ? b.postedToDtr : void 0
      });
      if (!updated) {
        res.status(404).json({ error: "Leave application not found." });
        return;
      }
      emitSchoolHeadFilingEvent({
        type: "filing_updated",
        kind: "leave",
        id: updated.id,
        controlNo: updated.controlNo,
        employeeName: updated.employeeName,
        status: updated.status
      });
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to update leave application."
      });
    }
  });
  router.delete("/leaves/:id", async (req, res) => {
    try {
      const id = parsePositiveInt2(String(req.params.id || ""));
      if (!id) {
        res.status(400).json({ error: "Invalid leave application ID." });
        return;
      }
      const ok = await deleteHrLeaveApplication(id);
      if (!ok) {
        res.status(404).json({ error: "Leave application not found." });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to delete leave application."
      });
    }
  });
  router.get("/travels", async (_req, res) => {
    try {
      const items = await listHrTravelAuthorities();
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load travel authorities."
      });
    }
  });
  router.post("/travels", async (req, res) => {
    try {
      const b = req.body || {};
      const employeeKey = str3(b.employeeKey, 160);
      const employeeName = str3(b.employeeName, 180);
      const destination = str3(b.destination, 200);
      const purpose = str3(b.purpose, 800);
      const startDate = str3(b.startDate, 20);
      const endDate = str3(b.endDate, 20);
      const dateFiled = isValidIsoDate(str3(b.dateFiled, 20)) ? str3(b.dateFiled, 20) : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const estimatedDays = Number(b.estimatedDays);
      const estimatedExpense = Number(b.estimatedExpense || 0);
      if (!employeeKey || !employeeName) {
        res.status(400).json({ error: "Select the requesting employee." });
        return;
      }
      if (!destination || !purpose) {
        res.status(400).json({ error: "Destination and purpose of travel are required." });
        return;
      }
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
        res.status(400).json({ error: "Enter valid inclusive departure and return dates." });
        return;
      }
      if (!Number.isFinite(estimatedDays) || estimatedDays <= 0 || estimatedDays > 365) {
        res.status(400).json({ error: "Travel duration must be between 1 and 365 days." });
        return;
      }
      const rawScope = str3(b.travelScope, 60);
      const travelScope = HR_TRAVEL_SCOPES.includes(rawScope) ? rawScope : "Within Division";
      const rawType = str3(b.travelType, 60);
      const travelType = HR_TRAVEL_TYPES.includes(rawType) ? rawType : "Official Business";
      const rawFund = str3(b.fundSource, 60);
      const fundSource = HR_TRAVEL_FUND_SOURCES.includes(rawFund) ? rawFund : "School MOOE";
      const accompanyingPersonnel = Array.isArray(b.accompanyingPersonnel) ? b.accompanyingPersonnel.slice(0, 50).map((p) => {
        const obj = p || {};
        return {
          employeeKey: str3(obj.employeeKey, 160),
          name: str3(obj.name, 180),
          positionTitle: str3(obj.positionTitle, 140)
        };
      }).filter((p) => p.name.length > 0) : [];
      const created = await createHrTravelAuthority({
        employeeKey,
        employeeName,
        empNo: str3(b.empNo, 80),
        department: str3(b.department, 40) || "JHS",
        positionTitle: str3(b.positionTitle, 140),
        accompanyingPersonnel,
        dateFiled,
        travelScope,
        travelType,
        destination,
        venue: str3(b.venue, 200),
        purpose,
        memoReference: str3(b.memoReference, 180),
        startDate,
        endDate,
        estimatedDays,
        fundSource,
        estimatedExpense: Number.isFinite(estimatedExpense) && estimatedExpense >= 0 ? estimatedExpense : 0,
        itineraryNotes: str3(b.itineraryNotes, 1e3)
      });
      emitSchoolHeadFilingEvent({
        type: "filing_created",
        kind: "travel",
        id: created.id,
        controlNo: created.controlNo,
        employeeName: created.employeeName,
        status: created.status
      });
      res.status(201).json({ item: created });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to file authority to travel."
      });
    }
  });
  router.patch("/travels/:id/status", async (req, res) => {
    try {
      const id = parsePositiveInt2(String(req.params.id || ""));
      if (!id) {
        res.status(400).json({ error: "Invalid travel authority ID." });
        return;
      }
      const b = req.body || {};
      let nextStatus;
      if (b.status !== void 0) {
        const s3 = str3(b.status, 40);
        if (!VALID_REQUEST_STATUSES2.has(s3)) {
          res.status(400).json({ error: "Invalid status value." });
          return;
        }
        nextStatus = s3;
      }
      const updated = await updateHrTravelStatus(id, {
        status: nextStatus,
        approverName: b.approverName !== void 0 ? str3(b.approverName, 140) : void 0,
        approverRemarks: b.approverRemarks !== void 0 ? str3(b.approverRemarks, 600) : void 0,
        postedToDtr: typeof b.postedToDtr === "boolean" ? b.postedToDtr : void 0
      });
      if (!updated) {
        res.status(404).json({ error: "Authority to travel not found." });
        return;
      }
      emitSchoolHeadFilingEvent({
        type: "filing_updated",
        kind: "travel",
        id: updated.id,
        controlNo: updated.controlNo,
        employeeName: updated.employeeName,
        status: updated.status
      });
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to update travel authority."
      });
    }
  });
  router.delete("/travels/:id", async (req, res) => {
    try {
      const id = parsePositiveInt2(String(req.params.id || ""));
      if (!id) {
        res.status(400).json({ error: "Invalid travel authority ID." });
        return;
      }
      const ok = await deleteHrTravelAuthority(id);
      if (!ok) {
        res.status(404).json({ error: "Authority to travel not found." });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to delete travel authority."
      });
    }
  });
  router.get("/locators", async (_req, res) => {
    try {
      const items = await listHrLocatorSlips();
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load locator slips."
      });
    }
  });
  router.post("/locators", async (req, res) => {
    try {
      const b = req.body || {};
      const employeeKey = str3(b.employeeKey, 160);
      const employeeName = str3(b.employeeName, 180);
      const destination = str3(b.destination, 240);
      const purpose = str3(b.purpose, 600);
      const locatorDate = str3(b.locatorDate, 20);
      if (!employeeKey || !employeeName) {
        res.status(400).json({ error: "Select an employee first." });
        return;
      }
      if (!destination || !purpose || !isValidIsoDate(locatorDate)) {
        res.status(400).json({ error: "Valid date, destination, and purpose are required." });
        return;
      }
      const rawType = str3(b.locatorType, 40);
      const locatorType = HR_LOCATOR_TYPES.includes(rawType) ? rawType : "On Official Business";
      const created = await createHrLocatorSlip({
        employeeKey,
        employeeName,
        empNo: str3(b.empNo, 80),
        department: str3(b.department, 40) || "JHS",
        positionTitle: str3(b.positionTitle, 140),
        permanentStation: str3(b.permanentStation, 180),
        dateFiled: isValidIsoDate(str3(b.dateFiled, 20)) ? str3(b.dateFiled, 20) : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
        locatorDate,
        timeRange: str3(b.timeRange, 100),
        locatorType,
        destination,
        purpose
      });
      emitSchoolHeadFilingEvent({
        type: "filing_created",
        kind: "locator",
        id: created.id,
        controlNo: created.controlNo,
        employeeName: created.employeeName,
        status: created.status
      });
      res.status(201).json({ item: created });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to create locator slip."
      });
    }
  });
  router.patch("/locators/:id/status", async (req, res) => {
    try {
      const id = parsePositiveInt2(String(req.params.id || ""));
      if (!id) {
        res.status(400).json({ error: "Invalid locator slip ID." });
        return;
      }
      const b = req.body || {};
      let nextStatus;
      if (b.status !== void 0) {
        const s3 = str3(b.status, 40);
        if (!VALID_REQUEST_STATUSES2.has(s3)) {
          res.status(400).json({ error: "Invalid status value." });
          return;
        }
        nextStatus = s3;
      }
      const updated = await updateHrLocatorStatus(id, {
        status: nextStatus,
        approverName: b.approverName !== void 0 ? str3(b.approverName, 140) : void 0,
        approverRemarks: b.approverRemarks !== void 0 ? str3(b.approverRemarks, 600) : void 0,
        postedToDtr: typeof b.postedToDtr === "boolean" ? b.postedToDtr : void 0
      });
      if (!updated) {
        res.status(404).json({ error: "Locator slip not found." });
        return;
      }
      emitSchoolHeadFilingEvent({
        type: "filing_updated",
        kind: "locator",
        id: updated.id,
        controlNo: updated.controlNo,
        employeeName: updated.employeeName,
        status: updated.status
      });
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to update locator slip."
      });
    }
  });
  router.delete("/locators/:id", async (req, res) => {
    try {
      const id = parsePositiveInt2(String(req.params.id || ""));
      if (!id) {
        res.status(400).json({ error: "Invalid locator slip ID." });
        return;
      }
      const ok = await deleteHrLocatorSlip(id);
      if (!ok) {
        res.status(404).json({ error: "Locator slip not found." });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to delete locator slip."
      });
    }
  });
  router.get("/accounts", async (_req, res) => {
    try {
      const items = await listHrEmployeeAccounts();
      res.json({ items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load employee portal accounts."
      });
    }
  });
  router.put("/accounts/:employeeKey", async (req, res) => {
    try {
      const employeeKey = str3(req.params.employeeKey, 160);
      if (!employeeKey) {
        res.status(400).json({ error: "Employee key is required." });
        return;
      }
      const b = req.body || {};
      const employeeName = str3(b.employeeName, 180);
      if (!employeeName) {
        res.status(400).json({ error: "Employee name is required." });
        return;
      }
      const userCheck = validateEmployeeUsername(str3(b.username, 60));
      if (!userCheck.ok) {
        res.status(400).json({ error: userCheck.error });
        return;
      }
      const rawGoogle = str3(b.googleEmail, 180);
      const googleEmail = rawGoogle ? normalizeEmail(rawGoogle) : "";
      if (rawGoogle && !googleEmail) {
        res.status(400).json({ error: "Enter a valid Google email address." });
        return;
      }
      const rawPassword = typeof b.newPassword === "string" ? b.newPassword : "";
      let passwordHash;
      let mustChangePassword;
      if (rawPassword.trim().length > 0) {
        const pwdCheck = validateEmployeePassword(rawPassword);
        if (!pwdCheck.ok) {
          res.status(400).json({ error: pwdCheck.error });
          return;
        }
        passwordHash = hashEmployeePassword(rawPassword);
        mustChangePassword = b.mustChangePassword !== false;
      }
      const active = b.active !== false;
      const saved = await upsertHrEmployeeAccount({
        employeeKey,
        employeeName,
        empNo: str3(b.empNo, 80),
        department: str3(b.department, 40) || "JHS",
        positionTitle: str3(b.positionTitle, 140),
        username: userCheck.value,
        passwordHash,
        googleEmail,
        active,
        mustChangePassword
      });
      if (!active || passwordHash !== void 0) {
        revokeEmployeeSessions2?.(employeeKey);
      }
      res.json({ item: saved });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to save employee portal account.";
      const status = /already assigned/i.test(msg) ? 409 : 500;
      res.status(status).json({ error: msg });
    }
  });
  router.delete("/accounts/:employeeKey", async (req, res) => {
    try {
      const employeeKey = str3(req.params.employeeKey, 160);
      if (!employeeKey) {
        res.status(400).json({ error: "Employee key is required." });
        return;
      }
      const ok = await deleteHrEmployeeAccount(employeeKey);
      revokeEmployeeSessions2?.(employeeKey);
      if (!ok) {
        res.status(404).json({ error: "Employee portal account not found." });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to delete employee portal account."
      });
    }
  });
  return router;
}

// src/routes/hrSyncRoutes.ts
import dns from "node:dns/promises";
import express3 from "express";

// src/db/hrSyncHelpers.ts
import { and as and2, eq as eq2 } from "drizzle-orm";
var VALID_REQUEST_STATUSES3 = /* @__PURE__ */ new Set([
  "Pending",
  "Endorsed",
  "Approved",
  "Disapproved",
  "Cancelled",
  "Completed"
]);
var VALID_DOC_STATUSES3 = /* @__PURE__ */ new Set(["Pending", "Verified", "Needs Renewal"]);
function s2(v, max = 400) {
  return String(v ?? "").trim().slice(0, max);
}
async function applySyncSnapshotToDb(payload) {
  if (!isCloudSqlConfigured()) {
    return applySyncSnapshotToSqlite(payload);
  }
  let personnelUpserted = 0;
  for (const p of payload.personnel) {
    const key = s2(p.employeeKey, 160);
    const fullName = s2(p.fullName, 180);
    if (!key || !fullName) continue;
    await upsertHrPersonnel({
      employeeKey: key,
      empNo: s2(p.empNo, 80),
      fullName,
      department: s2(p.department, 40) || "JHS",
      positionTitle: s2(p.positionTitle, 140),
      plantillaItemNo: s2(p.plantillaItemNo, 100),
      employmentStatus: s2(p.employmentStatus, 60) || "Permanent",
      salaryGrade: s2(p.salaryGrade, 40),
      stepIncrement: s2(p.stepIncrement, 30) || "Step 1",
      dateOfOriginalAppointment: isValidIsoDate(s2(p.dateOfOriginalAppointment, 20)) ? s2(p.dateOfOriginalAppointment, 20) : "",
      dateOfLastPromotion: isValidIsoDate(s2(p.dateOfLastPromotion, 20)) ? s2(p.dateOfLastPromotion, 20) : "",
      tin: s2(p.tin, 60),
      gsisNo: s2(p.gsisNo, 60),
      philhealthNo: s2(p.philhealthNo, 60),
      pagibigNo: s2(p.pagibigNo, 60),
      prcLicenseNo: s2(p.prcLicenseNo, 60),
      prcExpiryDate: isValidIsoDate(s2(p.prcExpiryDate, 20)) ? s2(p.prcExpiryDate, 20) : "",
      highestEducation: s2(p.highestEducation, 160),
      eligibility: s2(p.eligibility, 160),
      bloodType: s2(p.bloodType, 20),
      mobileNumber: s2(p.mobileNumber, 40),
      email: s2(p.email, 160),
      residentialAddress: s2(p.residentialAddress, 300),
      emergencyContactName: s2(p.emergencyContactName, 140),
      emergencyContactRelation: s2(p.emergencyContactRelation, 80),
      emergencyContactPhone: s2(p.emergencyContactPhone, 40),
      notes: s2(p.notes, 1e3)
    });
    personnelUpserted += 1;
  }
  const existingDocs = await db.select({
    id: hr201Documents.id,
    employeeKey: hr201Documents.employeeKey,
    category: hr201Documents.category,
    documentTitle: hr201Documents.documentTitle,
    documentNumber: hr201Documents.documentNumber,
    createdAt: hr201Documents.createdAt
  }).from(hr201Documents);
  const existingDocByKey = /* @__PURE__ */ new Map();
  for (const row of existingDocs) {
    existingDocByKey.set(
      buildDocumentSyncKey({
        employeeKey: row.employeeKey,
        category: row.category,
        documentTitle: row.documentTitle,
        documentNumber: row.documentNumber,
        createdAt: row.createdAt ? row.createdAt.toISOString() : ""
      }),
      row.id
    );
  }
  let documentsUpserted = 0;
  for (const d of payload.documents) {
    const employeeKey = s2(d.employeeKey, 160);
    const employeeName = s2(d.employeeName, 180);
    const documentTitle = s2(d.documentTitle, 180);
    if (!employeeKey || !employeeName || !documentTitle) continue;
    const rawDataUrl = typeof d.fileDataUrl === "string" ? d.fileDataUrl.trim() : "";
    const validFile = rawDataUrl ? validate201FileDataUrl(rawDataUrl) : { ok: true, mimeType: s2(d.mimeType, 80), approxBytes: Number(d.fileSizeBytes) || 0 };
    const safeDataUrl = validFile.ok ? rawDataUrl : "";
    const status = VALID_DOC_STATUSES3.has(s2(d.verificationStatus, 40)) ? s2(d.verificationStatus, 40) : "Pending";
    const syncKey = buildDocumentSyncKey({
      employeeKey,
      category: s2(d.category, 60),
      documentTitle,
      documentNumber: s2(d.documentNumber, 100),
      createdAt: s2(d.createdAt, 40)
    });
    const existingId = existingDocByKey.get(syncKey);
    if (existingId) {
      await db.update(hr201Documents).set({
        verificationStatus: status,
        remarks: s2(d.remarks, 500),
        ...safeDataUrl ? {
          fileDataUrl: safeDataUrl,
          mimeType: validFile.mimeType || s2(d.mimeType, 80),
          fileSizeBytes: validFile.approxBytes || Number(d.fileSizeBytes) || 0
        } : {}
      }).where(eq2(hr201Documents.id, existingId));
    } else {
      const createdAtDate = d.createdAt && !Number.isNaN(Date.parse(d.createdAt)) ? new Date(d.createdAt) : /* @__PURE__ */ new Date();
      const [inserted] = await db.insert(hr201Documents).values({
        employeeKey,
        employeeName,
        category: s2(d.category, 60) || "other",
        documentTitle,
        documentNumber: s2(d.documentNumber, 100),
        dateIssued: isValidIsoDate(s2(d.dateIssued, 20)) ? s2(d.dateIssued, 20) : "",
        expiryDate: isValidIsoDate(s2(d.expiryDate, 20)) ? s2(d.expiryDate, 20) : "",
        fileName: sanitizeUploadFileName(s2(d.fileName, 140)),
        mimeType: validFile.mimeType || s2(d.mimeType, 80),
        fileSizeBytes: safeDataUrl ? validFile.approxBytes : Number(d.fileSizeBytes) || 0,
        fileDataUrl: safeDataUrl,
        verificationStatus: status,
        remarks: s2(d.remarks, 500),
        uploadedBy: s2(d.uploadedBy, 100) || "Cloud Sync",
        createdAt: createdAtDate
      }).returning({ id: hr201Documents.id });
      existingDocByKey.set(syncKey, inserted.id);
    }
    documentsUpserted += 1;
  }
  let leavesUpserted = 0;
  for (const l of payload.leaves) {
    const controlNo = s2(l.controlNo, 60);
    const employeeKey = s2(l.employeeKey, 160);
    if (!controlNo || !employeeKey) continue;
    const status = VALID_REQUEST_STATUSES3.has(s2(l.status, 40)) ? s2(l.status, 40) : "Pending";
    const now = l.updatedAt && !Number.isNaN(Date.parse(l.updatedAt)) ? new Date(l.updatedAt) : /* @__PURE__ */ new Date();
    const existing = await db.select({ id: hrLeaveApplications.id }).from(hrLeaveApplications).where(eq2(hrLeaveApplications.controlNo, controlNo)).limit(1);
    if (existing.length > 0) {
      await db.update(hrLeaveApplications).set({
        status,
        approverName: s2(l.approverName, 140),
        approverRemarks: s2(l.approverRemarks, 500),
        decidedAt: s2(l.decidedAt, 40),
        postedToDtr: Boolean(l.postedToDtr),
        updatedAt: now
      }).where(eq2(hrLeaveApplications.id, existing[0].id));
    } else {
      await db.insert(hrLeaveApplications).values({
        controlNo,
        employeeKey,
        employeeName: s2(l.employeeName, 180) || employeeKey,
        empNo: s2(l.empNo, 80),
        department: s2(l.department, 40) || "JHS",
        positionTitle: s2(l.positionTitle, 140),
        monthlySalary: Number(l.monthlySalary) || 0,
        leaveTypeId: s2(l.leaveTypeId, 60) || "sl_paid",
        leaveTypeLabel: s2(l.leaveTypeLabel, 120) || "Leave",
        withPay: Boolean(l.withPay),
        dateFiled: isValidIsoDate(s2(l.dateFiled, 20)) ? s2(l.dateFiled, 20) : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
        startDate: isValidIsoDate(s2(l.startDate, 20)) ? s2(l.startDate, 20) : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
        endDate: isValidIsoDate(s2(l.endDate, 20)) ? s2(l.endDate, 20) : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
        workingDays: Number(l.workingDays) || 1,
        commutation: l.commutation === "Requested" ? "Requested" : "Not Requested",
        locationDetail: s2(l.locationDetail, 200),
        reason: s2(l.reason, 800),
        creditBalanceAtFiling: Number(l.creditBalanceAtFiling) || 0,
        status,
        approverName: s2(l.approverName, 140),
        approverRemarks: s2(l.approverRemarks, 500),
        decidedAt: s2(l.decidedAt, 40),
        postedToDtr: Boolean(l.postedToDtr),
        updatedAt: now
      });
    }
    leavesUpserted += 1;
  }
  let travelsUpserted = 0;
  for (const t of payload.travels) {
    const controlNo = s2(t.controlNo, 60);
    const employeeKey = s2(t.employeeKey, 160);
    if (!controlNo || !employeeKey) continue;
    const status = VALID_REQUEST_STATUSES3.has(s2(t.status, 40)) ? s2(t.status, 40) : "Pending";
    const now = t.updatedAt && !Number.isNaN(Date.parse(t.updatedAt)) ? new Date(t.updatedAt) : /* @__PURE__ */ new Date();
    const existing = await db.select({ id: hrTravelAuthorities.id }).from(hrTravelAuthorities).where(eq2(hrTravelAuthorities.controlNo, controlNo)).limit(1);
    if (existing.length > 0) {
      await db.update(hrTravelAuthorities).set({
        status,
        approverName: s2(t.approverName, 140),
        approverRemarks: s2(t.approverRemarks, 500),
        decidedAt: s2(t.decidedAt, 40),
        postedToDtr: Boolean(t.postedToDtr),
        updatedAt: now
      }).where(eq2(hrTravelAuthorities.id, existing[0].id));
    } else {
      const accompanying = Array.isArray(t.accompanyingPersonnel) ? t.accompanyingPersonnel.slice(0, 50).map((p) => ({
        employeeKey: s2(p?.employeeKey, 160),
        name: s2(p?.name, 180),
        positionTitle: s2(p?.positionTitle, 140)
      })) : [];
      await db.insert(hrTravelAuthorities).values({
        controlNo,
        employeeKey,
        employeeName: s2(t.employeeName, 180) || employeeKey,
        empNo: s2(t.empNo, 80),
        department: s2(t.department, 40) || "JHS",
        positionTitle: s2(t.positionTitle, 140),
        accompanyingPersonnel: accompanying,
        dateFiled: isValidIsoDate(s2(t.dateFiled, 20)) ? s2(t.dateFiled, 20) : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
        travelScope: s2(t.travelScope, 60) || "Within Division",
        travelType: s2(t.travelType, 60) || "Official Business",
        destination: s2(t.destination, 200),
        venue: s2(t.venue, 200),
        purpose: s2(t.purpose, 800),
        memoReference: s2(t.memoReference, 140),
        startDate: isValidIsoDate(s2(t.startDate, 20)) ? s2(t.startDate, 20) : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
        endDate: isValidIsoDate(s2(t.endDate, 20)) ? s2(t.endDate, 20) : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
        estimatedDays: Number(t.estimatedDays) || 1,
        fundSource: s2(t.fundSource, 80) || "School MOOE",
        estimatedExpense: Number(t.estimatedExpense) || 0,
        itineraryNotes: s2(t.itineraryNotes, 600),
        status,
        approverName: s2(t.approverName, 140),
        approverRemarks: s2(t.approverRemarks, 500),
        decidedAt: s2(t.decidedAt, 40),
        postedToDtr: Boolean(t.postedToDtr),
        updatedAt: now
      });
    }
    travelsUpserted += 1;
  }
  let accountsUpserted = 0;
  for (const a of payload.accounts) {
    const employeeKey = s2(a.employeeKey, 160);
    const username = s2(a.username, 60).toLowerCase();
    if (!employeeKey || !username) continue;
    const existing = await db.select({ id: hrEmployeeAccounts.id }).from(hrEmployeeAccounts).where(eq2(hrEmployeeAccounts.employeeKey, employeeKey)).limit(1);
    if (existing.length > 0) {
      await db.update(hrEmployeeAccounts).set({
        employeeName: s2(a.employeeName, 180) || employeeKey,
        empNo: s2(a.empNo, 80),
        department: s2(a.department, 40) || "JHS",
        positionTitle: s2(a.positionTitle, 140),
        googleEmail: s2(a.googleEmail, 180).toLowerCase(),
        active: Boolean(a.active),
        lastLoginAt: s2(a.lastLoginAt, 40),
        updatedAt: /* @__PURE__ */ new Date()
      }).where(eq2(hrEmployeeAccounts.id, existing[0].id));
    } else {
      const taken = await db.select({ id: hrEmployeeAccounts.id }).from(hrEmployeeAccounts).where(and2(eq2(hrEmployeeAccounts.username, username))).limit(1);
      if (taken.length === 0) {
        await db.insert(hrEmployeeAccounts).values({
          employeeKey,
          employeeName: s2(a.employeeName, 180) || employeeKey,
          empNo: s2(a.empNo, 80),
          department: s2(a.department, 40) || "JHS",
          positionTitle: s2(a.positionTitle, 140),
          username,
          passwordHash: "",
          googleEmail: s2(a.googleEmail, 180).toLowerCase(),
          active: Boolean(a.active),
          mustChangePassword: Boolean(a.mustChangePassword),
          lastLoginAt: s2(a.lastLoginAt, 40),
          updatedAt: /* @__PURE__ */ new Date()
        });
      }
    }
    accountsUpserted += 1;
  }
  return {
    personnelUpserted,
    documentsUpserted,
    leavesUpserted,
    travelsUpserted,
    accountsUpserted
  };
}

// src/routes/hrSyncRoutes.ts
var SYNC_TIMEOUT_MS = 2e4;
var MAX_DOWNLOAD_FILES = 30;
var MAX_SINGLE_FILE_BYTES = 5 * 1024 * 1024;
async function assertPublicHost(origin) {
  const parsed = new URL(origin);
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  let addresses = [];
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch {
    throw new Error("Could not reach the portal hostname. Check the URL and internet connection.");
  }
  if (!addresses.length) {
    throw new Error("Could not resolve the portal hostname.");
  }
  for (const entry of addresses) {
    if (isPrivateOrLoopbackIp(entry.address)) {
      throw new Error("Portal URL resolved to an internal/private network address and was blocked.");
    }
  }
}
async function fetchWithTimeout(url, init = {}, timeoutMs = SYNC_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      redirect: "manual",
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}
async function loginRemoteAdmin(origin, username, password) {
  const res = await fetchWithTimeout(`${origin}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password })
  });
  let body = {};
  try {
    body = await res.json();
  } catch {
    body = {};
  }
  if (!res.ok || !body.token) {
    throw new Error(
      res.status === 401 ? "Invalid administrator username or password on the hosted portal." : body.error || `Remote portal sign-in failed (HTTP ${res.status}).`
    );
  }
  return body.token;
}
async function logoutRemoteAdmin(origin, token) {
  try {
    await fetchWithTimeout(
      `${origin}/api/auth/logout`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      },
      5e3
    );
  } catch {
  }
}
async function fetchRemoteJson(origin, path5, token) {
  const res = await fetchWithTimeout(`${origin}${path5}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store"
  });
  if (!res.ok) {
    let errMsg = `Remote request failed (${path5}, HTTP ${res.status}).`;
    try {
      const b = await res.json();
      if (b.error) errMsg = b.error;
    } catch {
    }
    throw new Error(errMsg);
  }
  return await res.json();
}
function getLocalOriginHint(req) {
  const proto = req.get("x-forwarded-proto") || req.protocol || "http";
  const host = req.get("x-forwarded-host") || req.get("host") || "";
  return `${proto}://${host}`.toLowerCase();
}
function createHrSyncRouter(requireAdminAuth2, largeJsonParser2) {
  const router = express3.Router();
  router.use(requireAdminAuth2);
  router.post("/test", async (req, res) => {
    try {
      const b = req.body || {};
      const urlCheck = validateSyncServerUrl(String(b.serverUrl || ""));
      if (!urlCheck.ok) {
        res.status(400).json({ error: urlCheck.error });
        return;
      }
      if (urlCheck.origin.toLowerCase() === getLocalOriginHint(req)) {
        res.status(400).json({ error: "You are already viewing this portal directly \u2014 no sync is needed." });
        return;
      }
      const username = String(b.username || "").trim();
      const password = String(b.password || "");
      if (!username || !password) {
        res.status(400).json({ error: "Enter the hosted portal administrator username and password." });
        return;
      }
      await assertPublicHost(urlCheck.origin);
      const token = await loginRemoteAdmin(urlCheck.origin, username, password);
      try {
        const summary = await fetchRemoteJson(
          urlCheck.origin,
          "/api/hr/summary",
          token
        );
        res.json({ ok: true, origin: urlCheck.origin, summary });
      } finally {
        await logoutRemoteAdmin(urlCheck.origin, token);
      }
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Unable to connect to the hosted portal."
      });
    }
  });
  router.post("/pull", async (req, res) => {
    try {
      const b = req.body || {};
      const urlCheck = validateSyncServerUrl(String(b.serverUrl || ""));
      if (!urlCheck.ok) {
        res.status(400).json({ error: urlCheck.error });
        return;
      }
      if (urlCheck.origin.toLowerCase() === getLocalOriginHint(req)) {
        res.status(400).json({ error: "You are already viewing this portal directly \u2014 records are already live." });
        return;
      }
      const username = String(b.username || "").trim();
      const password = String(b.password || "");
      const includeFiles = b.includeFiles !== false;
      if (!username || !password) {
        res.status(400).json({ error: "Enter the hosted portal administrator username and password." });
        return;
      }
      await assertPublicHost(urlCheck.origin);
      const token = await loginRemoteAdmin(urlCheck.origin, username, password);
      let snapshot;
      let filesDownloaded = 0;
      try {
        const [pRes, dRes, lRes, tRes, aRes] = await Promise.all([
          fetchRemoteJson(urlCheck.origin, "/api/hr/personnel", token),
          fetchRemoteJson(urlCheck.origin, "/api/hr/documents", token),
          fetchRemoteJson(urlCheck.origin, "/api/hr/leaves", token),
          fetchRemoteJson(urlCheck.origin, "/api/hr/travels", token),
          fetchRemoteJson(urlCheck.origin, "/api/hr/accounts", token)
        ]);
        const docs = Array.isArray(dRes.items) ? dRes.items.map((d) => ({ ...d })) : [];
        if (includeFiles) {
          for (const doc of docs) {
            if (filesDownloaded >= MAX_DOWNLOAD_FILES) break;
            if (!doc.hasFile || !doc.id) continue;
            if (doc.fileSizeBytes && doc.fileSizeBytes > MAX_SINGLE_FILE_BYTES) continue;
            try {
              const fileRes = await fetchWithTimeout(
                `${urlCheck.origin}/api/hr/documents/${encodeURIComponent(String(doc.id))}/download`,
                {
                  method: "GET",
                  headers: { Authorization: `Bearer ${token}` },
                  cache: "no-store"
                }
              );
              if (!fileRes.ok) continue;
              const arrBuf = await fileRes.arrayBuffer();
              if (arrBuf.byteLength === 0 || arrBuf.byteLength > MAX_SINGLE_FILE_BYTES) continue;
              const mime = (fileRes.headers.get("content-type") || doc.mimeType || "application/pdf").split(";")[0].trim();
              doc.fileDataUrl = `data:${mime};base64,${Buffer.from(arrBuf).toString("base64")}`;
              filesDownloaded += 1;
            } catch {
            }
          }
        }
        snapshot = {
          schemaVersion: 1,
          exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
          sourceUrl: urlCheck.origin,
          personnel: Array.isArray(pRes.items) ? pRes.items : [],
          documents: docs,
          leaves: Array.isArray(lRes.items) ? lRes.items : [],
          travels: Array.isArray(tRes.items) ? tRes.items : [],
          accounts: Array.isArray(aRes.items) ? aRes.items : []
        };
      } finally {
        await logoutRemoteAdmin(urlCheck.origin, token);
      }
      let persistedToDatabase = false;
      try {
        await applySyncSnapshotToDb(snapshot);
        persistedToDatabase = true;
      } catch (dbErr) {
        console.warn("HR sync could not persist to local database (returning snapshot for offline view):", dbErr);
      }
      res.json({
        ok: true,
        counts: {
          personnel: snapshot.personnel.length,
          documents: snapshot.documents.length,
          filesDownloaded,
          leaves: snapshot.leaves.length,
          travels: snapshot.travels.length,
          accounts: snapshot.accounts.length,
          persistedToDatabase
        },
        snapshot: {
          ...snapshot,
          // Avoid sending huge base64 scans back to browser unless running offline without DB
          documents: persistedToDatabase ? snapshot.documents.map(({ fileDataUrl: _drop, ...meta }) => meta) : snapshot.documents
        }
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Unable to sync from hosted portal."
      });
    }
  });
  router.get("/export", async (_req, res) => {
    try {
      const [personnel, documents, leaves, travels, accounts] = await Promise.all([
        listHrPersonnel(),
        listHr201Documents(),
        listHrLeaveApplications(),
        listHrTravelAuthorities(),
        listHrEmployeeAccounts()
      ]);
      res.json({
        schemaVersion: 1,
        exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
        personnel,
        documents,
        leaves,
        travels,
        accounts
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to export HR snapshot."
      });
    }
  });
  router.post("/import", largeJsonParser2, async (req, res) => {
    try {
      const check = validateSyncSnapshotPayload(req.body);
      if (!check.ok || !check.snapshot) {
        res.status(400).json({ error: check.error || "Invalid snapshot file." });
        return;
      }
      const counts = await applySyncSnapshotToDb(check.snapshot);
      res.json({
        ok: true,
        counts: {
          personnel: counts.personnelUpserted,
          documents: counts.documentsUpserted,
          filesDownloaded: 0,
          leaves: counts.leavesUpserted,
          travels: counts.travelsUpserted,
          accounts: counts.accountsUpserted,
          persistedToDatabase: true
        }
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to import HR snapshot."
      });
    }
  });
  return router;
}

// src/routes/employeeRoutes.ts
import express4 from "express";
var SESSION_TTL_MS2 = 12 * 60 * 60 * 1e3;
var LOGIN_WINDOW_MS2 = 10 * 60 * 1e3;
var MAX_LOGIN_ATTEMPTS2 = 8;
var VALID_201_CATEGORIES2 = new Set(HR_201_CHECKLIST.map((c) => c.id));
var employeeSessions = /* @__PURE__ */ new Map();
var loginAttempts2 = /* @__PURE__ */ new Map();
function str4(val, maxLen = 400) {
  return String(val ?? "").trim().slice(0, maxLen);
}
function parsePositiveInt3(raw) {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
function extractBearer2(req) {
  const authHeader = String(req.headers.authorization || "");
  if (!authHeader.startsWith("Bearer ")) return "";
  return authHeader.slice(7).trim();
}
function cleanupExpiredSessions2() {
  const now = Date.now();
  for (const [token, rec] of employeeSessions.entries()) {
    if (rec.expiresAt <= now) employeeSessions.delete(token);
  }
}
function revokeEmployeeSessions(employeeKey) {
  for (const [token, rec] of employeeSessions.entries()) {
    if (rec.employeeKey === employeeKey) {
      employeeSessions.delete(token);
    }
  }
}
function checkRateLimit2(key) {
  const now = Date.now();
  const entry = loginAttempts2.get(key);
  if (!entry || entry.resetAt <= now) {
    loginAttempts2.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS2 });
    return true;
  }
  if (entry.count >= MAX_LOGIN_ATTEMPTS2) return false;
  entry.count += 1;
  return true;
}
function clearRateLimit2(key) {
  loginAttempts2.delete(key);
}
function requireEmployeeAuth(req, res, next) {
  cleanupExpiredSessions2();
  const token = extractBearer2(req);
  if (!token) {
    res.status(401).json({ error: "Employee sign-in required." });
    return;
  }
  const session = employeeSessions.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    if (token) employeeSessions.delete(token);
    res.status(401).json({ error: "Your employee session has expired. Please sign in again." });
    return;
  }
  req.employeeSession = session;
  next();
}
function createEmployeeRouter(largeJsonParser2, getSchoolHeader) {
  const router = express4.Router();
  router.post("/auth/login", async (req, res) => {
    try {
      const b = req.body || {};
      const identifier = normalizeLoginIdentifier(String(b.username || ""));
      const password = String(b.password || "");
      if (!identifier || !password) {
        res.status(400).json({ error: "Enter your username / employee number and password." });
        return;
      }
      const rateKey = `${req.ip || "ip"}:${identifier}`;
      if (!checkRateLimit2(rateKey)) {
        res.status(429).json({
          error: "Too many sign-in attempts. Please wait a few minutes and try again."
        });
        return;
      }
      const account = await getHrEmployeeAccountByLogin(identifier);
      if (!account || !account.active) {
        res.status(401).json({ error: "Invalid credentials or account is disabled." });
        return;
      }
      if (!account.passwordHash || !verifyEmployeePassword(password, account.passwordHash)) {
        res.status(401).json({ error: "Invalid credentials or account is disabled." });
        return;
      }
      clearRateLimit2(rateKey);
      const token = generateOpaqueSessionToken();
      const session = {
        token,
        expiresAt: Date.now() + SESSION_TTL_MS2,
        employeeKey: account.employeeKey,
        employeeName: account.employeeName,
        empNo: account.empNo,
        department: account.department,
        positionTitle: account.positionTitle,
        username: account.username,
        googleEmail: account.googleEmail,
        authMethod: "password",
        hasPassword: true,
        mustChangePassword: account.mustChangePassword
      };
      employeeSessions.set(token, session);
      void touchHrEmployeeLastLogin(account.employeeKey);
      const { token: _t, expiresAt: _e, ...publicSession } = session;
      res.json({ token, session: publicSession });
    } catch (err) {
      console.error("Employee password login error:", err);
      res.status(500).json({ error: "Unable to complete sign-in right now." });
    }
  });
  router.post("/auth/google", async (req, res) => {
    try {
      const b = req.body || {};
      const idToken = String(b.idToken || "").trim();
      if (!idToken) {
        res.status(400).json({ error: "Google sign-in token is missing." });
        return;
      }
      const identity = await verifyFirebaseIdToken(idToken);
      const verifiedEmail = identity.email.toLowerCase();
      const account = await getHrEmployeeAccountByGoogleEmail(verifiedEmail);
      if (account) {
        if (!account.active) {
          res.status(403).json({
            error: "Your employee portal account has been disabled. Please contact your HR office."
          });
          return;
        }
        const token = generateOpaqueSessionToken();
        const session = {
          token,
          expiresAt: Date.now() + SESSION_TTL_MS2,
          employeeKey: account.employeeKey,
          employeeName: account.employeeName,
          empNo: account.empNo,
          department: account.department,
          positionTitle: account.positionTitle,
          username: account.username,
          googleEmail: account.googleEmail || verifiedEmail,
          authMethod: "google",
          hasPassword: Boolean(account.passwordHash),
          mustChangePassword: false
        };
        employeeSessions.set(token, session);
        void touchHrEmployeeLastLogin(account.employeeKey);
        const { token: _t, expiresAt: _e, ...publicSession } = session;
        res.json({ token, session: publicSession });
        return;
      }
      const matchingRecords = await findHrPersonnelByEmail(verifiedEmail);
      if (matchingRecords.length === 1) {
        const rec = matchingRecords[0];
        const linkedAcct = await getHrEmployeeAccountByKey(rec.employeeKey);
        if (linkedAcct && !linkedAcct.active) {
          res.status(403).json({
            error: "Your employee portal account has been disabled. Please contact your HR office."
          });
          return;
        }
        const token = generateOpaqueSessionToken();
        const session = {
          token,
          expiresAt: Date.now() + SESSION_TTL_MS2,
          employeeKey: rec.employeeKey,
          employeeName: rec.fullName,
          empNo: rec.empNo,
          department: rec.department,
          positionTitle: rec.positionTitle,
          username: linkedAcct?.username || rec.empNo || verifiedEmail,
          googleEmail: verifiedEmail,
          authMethod: "google",
          hasPassword: Boolean(linkedAcct?.passwordHash),
          mustChangePassword: false
        };
        employeeSessions.set(token, session);
        if (linkedAcct) void touchHrEmployeeLastLogin(rec.employeeKey);
        const { token: _t, expiresAt: _e, ...publicSession } = session;
        res.json({ token, session: publicSession });
        return;
      }
      res.status(403).json({
        error: matchingRecords.length > 1 ? "Multiple personnel records share this email. Ask HR to link your Google email under Portal Access." : `No active employee record matches ${verifiedEmail}. Ask your HR office to link this email or issue a login password.`
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : "Unable to verify Google sign-in."
      });
    }
  });
  router.post("/auth/logout", (req, res) => {
    const token = extractBearer2(req);
    if (token) employeeSessions.delete(token);
    res.json({ ok: true });
  });
  router.get("/auth/me", requireEmployeeAuth, (req, res) => {
    const s3 = req.employeeSession;
    const { token: _t, expiresAt: _e, ...publicSession } = s3;
    res.json({ session: publicSession });
  });
  router.post(
    "/auth/change-password",
    requireEmployeeAuth,
    async (req, res) => {
      try {
        const s3 = req.employeeSession;
        const account = await getHrEmployeeAccountByKey(s3.employeeKey);
        if (!account) {
          res.status(404).json({
            error: "No password account is linked to your profile yet. Ask HR to enable password access."
          });
          return;
        }
        const b = req.body || {};
        const currentPassword = String(b.currentPassword || "");
        const newPassword = String(b.newPassword || "");
        if (!s3.mustChangePassword && account.passwordHash) {
          if (!verifyEmployeePassword(currentPassword, account.passwordHash)) {
            res.status(400).json({ error: "Current password is incorrect." });
            return;
          }
        }
        const check = validateEmployeePassword(newPassword);
        if (!check.ok) {
          res.status(400).json({ error: check.error });
          return;
        }
        await updateHrEmployeePassword(s3.employeeKey, hashEmployeePassword(newPassword), false);
        s3.mustChangePassword = false;
        s3.hasPassword = true;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Unable to update password."
        });
      }
    }
  );
  router.get("/me", requireEmployeeAuth, async (req, res) => {
    try {
      const s3 = req.employeeSession;
      const [profile, documents, leaveApplications, travelAuthorities, locatorSlips, schoolHeader] = await Promise.all([
        getHrPersonnelByKey(s3.employeeKey),
        listHr201Documents(s3.employeeKey),
        listHrLeaveApplicationsForEmployee(s3.employeeKey),
        listHrTravelAuthoritiesForEmployee(s3.employeeKey),
        listHrLocatorSlipsForEmployee(s3.employeeKey),
        getSchoolHeader()
      ]);
      const { token: _t, expiresAt: _e, ...publicSession } = s3;
      res.json({
        session: {
          ...publicSession,
          employeeName: profile?.fullName || publicSession.employeeName,
          empNo: profile?.empNo || publicSession.empNo,
          department: profile?.department || publicSession.department,
          positionTitle: profile?.positionTitle || publicSession.positionTitle
        },
        profile,
        documents,
        leaveApplications,
        travelAuthorities,
        locatorSlips,
        schoolHeader
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to load your employee portal."
      });
    }
  });
  router.patch("/profile", requireEmployeeAuth, async (req, res) => {
    try {
      const s3 = req.employeeSession;
      const updates = pickSelfServiceProfileFields(req.body || {});
      const saved = await updateHrPersonnelSelfService(
        s3.employeeKey,
        {
          fullName: s3.employeeName,
          empNo: s3.empNo,
          department: s3.department,
          positionTitle: s3.positionTitle
        },
        updates
      );
      res.json({ profile: saved });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to update contact details."
      });
    }
  });
  router.post(
    "/documents",
    requireEmployeeAuth,
    largeJsonParser2,
    async (req, res) => {
      try {
        const s3 = req.employeeSession;
        const b = req.body || {};
        const category = str4(b.category, 60);
        const documentTitle = str4(b.documentTitle, 180);
        if (!VALID_201_CATEGORIES2.has(category)) {
          res.status(400).json({ error: "Invalid 201 document category." });
          return;
        }
        if (!documentTitle) {
          res.status(400).json({ error: "Document title is required." });
          return;
        }
        const rawDataUrl = typeof b.fileDataUrl === "string" ? b.fileDataUrl.trim() : "";
        if (!rawDataUrl) {
          res.status(400).json({ error: "Attach a PDF, JPEG, PNG, or WebP scan to upload." });
          return;
        }
        const fileCheck = validate201FileDataUrl(rawDataUrl);
        if (!fileCheck.ok) {
          res.status(400).json({ error: fileCheck.error || "Invalid attachment file." });
          return;
        }
        const profile = await getHrPersonnelByKey(s3.employeeKey);
        const created = await createHr201Document({
          employeeKey: s3.employeeKey,
          employeeName: profile?.fullName || s3.employeeName,
          category,
          documentTitle,
          documentNumber: str4(b.documentNumber, 100),
          dateIssued: isValidIsoDate(str4(b.dateIssued, 20)) ? str4(b.dateIssued, 20) : "",
          expiryDate: isValidIsoDate(str4(b.expiryDate, 20)) ? str4(b.expiryDate, 20) : "",
          fileName: sanitizeUploadFileName(str4(b.fileName, 140)),
          mimeType: fileCheck.mimeType,
          fileSizeBytes: fileCheck.approxBytes,
          fileDataUrl: rawDataUrl,
          remarks: str4(b.remarks, 500),
          uploadedBy: `${profile?.fullName || s3.employeeName} (Self-Service)`
        });
        res.status(201).json({ item: created });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Unable to upload 201 document."
        });
      }
    }
  );
  router.get(
    "/documents/:id/download",
    requireEmployeeAuth,
    async (req, res) => {
      try {
        const s3 = req.employeeSession;
        const id = parsePositiveInt3(String(req.params.id || ""));
        if (!id) {
          res.status(400).json({ error: "Invalid document ID." });
          return;
        }
        const doc = await getHr201DocumentById(id);
        if (!doc || doc.employeeKey !== s3.employeeKey || !doc.fileDataUrl) {
          res.status(404).json({ error: "Document not found." });
          return;
        }
        const fileCheck = validate201FileDataUrl(doc.fileDataUrl);
        if (!fileCheck.ok) {
          res.status(422).json({ error: "Stored file format is invalid." });
          return;
        }
        const commaIdx = doc.fileDataUrl.indexOf(",");
        const b64 = commaIdx >= 0 ? doc.fileDataUrl.slice(commaIdx + 1) : "";
        const buffer = Buffer.from(b64, "base64");
        const safeName = sanitizeUploadFileName(doc.fileName || "document");
        res.setHeader("Content-Type", fileCheck.mimeType || "application/octet-stream");
        res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.send(buffer);
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Unable to download document."
        });
      }
    }
  );
  router.delete(
    "/documents/:id",
    requireEmployeeAuth,
    async (req, res) => {
      try {
        const s3 = req.employeeSession;
        const id = parsePositiveInt3(String(req.params.id || ""));
        if (!id) {
          res.status(400).json({ error: "Invalid document ID." });
          return;
        }
        const doc = await getHr201DocumentById(id);
        if (!doc || doc.employeeKey !== s3.employeeKey) {
          res.status(404).json({ error: "Document not found." });
          return;
        }
        if (doc.verificationStatus !== "Pending") {
          res.status(403).json({
            error: "Verified or reviewed documents can only be removed by your HR office."
          });
          return;
        }
        await deleteHr201Document(id);
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Unable to delete document."
        });
      }
    }
  );
  router.post("/leaves", requireEmployeeAuth, async (req, res) => {
    try {
      const s3 = req.employeeSession;
      const b = req.body || {};
      const leaveTypeId = str4(b.leaveTypeId, 60);
      const leaveTypeLabel = str4(b.leaveTypeLabel, 140);
      const startDate = str4(b.startDate, 20);
      const endDate = str4(b.endDate, 20);
      if (!leaveTypeId || !leaveTypeLabel) {
        res.status(400).json({ error: "Select a leave type." });
        return;
      }
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
        res.status(400).json({ error: "Enter valid inclusive start and end dates." });
        return;
      }
      const workingDays = calculateWorkingDaysInclusive(startDate, endDate);
      if (workingDays <= 0 || workingDays > 365) {
        res.status(400).json({
          error: "Selected dates must include at least one working weekday (Mon\u2013Fri)."
        });
        return;
      }
      const profile = await getHrPersonnelByKey(s3.employeeKey);
      const created = await createHrLeaveApplication({
        employeeKey: s3.employeeKey,
        employeeName: profile?.fullName || s3.employeeName,
        empNo: profile?.empNo || s3.empNo,
        department: profile?.department || s3.department || "JHS",
        positionTitle: profile?.positionTitle || s3.positionTitle,
        monthlySalary: 0,
        leaveTypeId,
        leaveTypeLabel,
        withPay: Boolean(b.withPay),
        dateFiled: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
        startDate,
        endDate,
        workingDays,
        commutation: b.commutation === "Requested" ? "Requested" : "Not Requested",
        locationDetail: str4(b.locationDetail, 240),
        reason: str4(b.reason, 800),
        creditBalanceAtFiling: 0
      });
      emitSchoolHeadFilingEvent({
        type: "filing_created",
        kind: "leave",
        id: created.id,
        controlNo: created.controlNo,
        employeeName: created.employeeName,
        status: created.status
      });
      res.status(201).json({ item: created });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to submit leave application."
      });
    }
  });
  router.post(
    "/leaves/:id/cancel",
    requireEmployeeAuth,
    async (req, res) => {
      try {
        const s3 = req.employeeSession;
        const id = parsePositiveInt3(String(req.params.id || ""));
        if (!id) {
          res.status(400).json({ error: "Invalid leave application ID." });
          return;
        }
        const existing = await getHrLeaveById(id);
        if (!existing || existing.employeeKey !== s3.employeeKey) {
          res.status(404).json({ error: "Leave application not found." });
          return;
        }
        if (existing.status !== "Pending") {
          res.status(403).json({
            error: "Only pending leave applications can be cancelled by the employee."
          });
          return;
        }
        const updated = await updateHrLeaveStatus(id, { status: "Cancelled" });
        res.json({ item: updated });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Unable to cancel leave application."
        });
      }
    }
  );
  router.post("/travels", requireEmployeeAuth, async (req, res) => {
    try {
      const s3 = req.employeeSession;
      const b = req.body || {};
      const destination = str4(b.destination, 200);
      const purpose = str4(b.purpose, 800);
      const startDate = str4(b.startDate, 20);
      const endDate = str4(b.endDate, 20);
      if (!destination || !purpose) {
        res.status(400).json({ error: "Destination and purpose of travel are required." });
        return;
      }
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
        res.status(400).json({ error: "Enter valid inclusive departure and return dates." });
        return;
      }
      const estimatedDays = calculateCalendarDaysInclusive(startDate, endDate);
      if (estimatedDays <= 0 || estimatedDays > 365) {
        res.status(400).json({ error: "Travel duration must be between 1 and 365 days." });
        return;
      }
      const rawScope = str4(b.travelScope, 60);
      const travelScope = HR_TRAVEL_SCOPES.includes(rawScope) ? rawScope : "Within Division";
      const rawType = str4(b.travelType, 60);
      const travelType = HR_TRAVEL_TYPES.includes(rawType) ? rawType : "Official Business";
      const rawFund = str4(b.fundSource, 60);
      const fundSource = HR_TRAVEL_FUND_SOURCES.includes(rawFund) ? rawFund : "School MOOE";
      const rawExpense = Number(b.estimatedExpense || 0);
      const profile = await getHrPersonnelByKey(s3.employeeKey);
      const created = await createHrTravelAuthority({
        employeeKey: s3.employeeKey,
        employeeName: profile?.fullName || s3.employeeName,
        empNo: profile?.empNo || s3.empNo,
        department: profile?.department || s3.department || "JHS",
        positionTitle: profile?.positionTitle || s3.positionTitle,
        accompanyingPersonnel: [],
        dateFiled: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
        travelScope,
        travelType,
        destination,
        venue: str4(b.venue, 200),
        purpose,
        memoReference: str4(b.memoReference, 180),
        startDate,
        endDate,
        estimatedDays,
        fundSource,
        estimatedExpense: Number.isFinite(rawExpense) && rawExpense >= 0 ? rawExpense : 0,
        itineraryNotes: str4(b.itineraryNotes, 1e3)
      });
      emitSchoolHeadFilingEvent({
        type: "filing_created",
        kind: "travel",
        id: created.id,
        controlNo: created.controlNo,
        employeeName: created.employeeName,
        status: created.status
      });
      res.status(201).json({ item: created });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to submit travel request."
      });
    }
  });
  router.post(
    "/travels/:id/cancel",
    requireEmployeeAuth,
    async (req, res) => {
      try {
        const s3 = req.employeeSession;
        const id = parsePositiveInt3(String(req.params.id || ""));
        if (!id) {
          res.status(400).json({ error: "Invalid travel authority ID." });
          return;
        }
        const existing = await getHrTravelById(id);
        if (!existing || existing.employeeKey !== s3.employeeKey) {
          res.status(404).json({ error: "Travel authority not found." });
          return;
        }
        if (existing.status !== "Pending") {
          res.status(403).json({
            error: "Only pending travel requests can be cancelled by the employee."
          });
          return;
        }
        const updated = await updateHrTravelStatus(id, { status: "Cancelled" });
        res.json({ item: updated });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Unable to cancel travel request."
        });
      }
    }
  );
  router.post("/locators", requireEmployeeAuth, async (req, res) => {
    try {
      const s3 = req.employeeSession;
      const b = req.body || {};
      const locatorDate = str4(b.locatorDate, 20);
      const destination = str4(b.destination, 240);
      const purpose = str4(b.purpose, 600);
      if (!isValidIsoDate(locatorDate) || !destination || !purpose) {
        res.status(400).json({ error: "Valid date, destination, and purpose are required." });
        return;
      }
      const rawType = str4(b.locatorType, 40);
      const locatorType = HR_LOCATOR_TYPES.includes(rawType) ? rawType : "On Official Business";
      const profile = await getHrPersonnelByKey(s3.employeeKey);
      const created = await createHrLocatorSlip({
        employeeKey: s3.employeeKey,
        employeeName: profile?.fullName || s3.employeeName,
        empNo: profile?.empNo || s3.empNo,
        department: profile?.department || s3.department || "JHS",
        positionTitle: profile?.positionTitle || s3.positionTitle,
        permanentStation: str4(b.permanentStation, 180),
        dateFiled: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
        locatorDate,
        timeRange: str4(b.timeRange, 100),
        locatorType,
        destination,
        purpose
      });
      emitSchoolHeadFilingEvent({
        type: "filing_created",
        kind: "locator",
        id: created.id,
        controlNo: created.controlNo,
        employeeName: created.employeeName,
        status: created.status
      });
      res.status(201).json({ item: created });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Unable to submit locator slip."
      });
    }
  });
  router.post(
    "/locators/:id/cancel",
    requireEmployeeAuth,
    async (req, res) => {
      try {
        const s3 = req.employeeSession;
        const id = parsePositiveInt3(String(req.params.id || ""));
        if (!id) {
          res.status(400).json({ error: "Invalid locator slip ID." });
          return;
        }
        const existing = await getHrLocatorById(id);
        if (!existing || existing.employeeKey !== s3.employeeKey) {
          res.status(404).json({ error: "Locator slip not found." });
          return;
        }
        if (existing.status !== "Pending") {
          res.status(403).json({
            error: "Only pending locator slips can be cancelled by the employee."
          });
          return;
        }
        const updated = await updateHrLocatorStatus(id, { status: "Cancelled" });
        res.json({ item: updated });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : "Unable to cancel locator slip."
        });
      }
    }
  );
  return router;
}

// server.ts
var currentFile = typeof __filename === "string" && __filename ? __filename : fileURLToPath2(import.meta.url);
var currentDir = typeof __dirname === "string" && __dirname ? __dirname : path4.dirname(currentFile);
var PORT = Number(process.env.PORT || 3e3);
var HOST = process.env.BIND_HOST || "0.0.0.0";
var distDir = process.env.DIST_DIR ? path4.resolve(process.env.DIST_DIR) : path4.resolve(currentDir, "dist");
var isProduction = process.env.NODE_ENV === "production";
var cachedGeminiClient = null;
var cachedGeminiKey = "";
function getGeminiClient(forceRecreate = false) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (forceRecreate || !cachedGeminiClient || cachedGeminiKey !== apiKey) {
    cachedGeminiKey = apiKey;
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { "User-Agent": "aistudio-build" },
        timeout: 9e4,
        // Disable internal Request.clone() retries; outer loop sends fresh requests cleanly
        // to avoid Node undici "TypeError: unusable" errors on large base64 PDF uploads.
        retryOptions: { attempts: 1 }
      }
    });
  }
  return cachedGeminiClient;
}
var app = express5();
app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});
var defaultJsonParser = express5.json({ limit: "1mb" });
var largeJsonParser = express5.json({ limit: "150mb" });
var LARGE_JSON_ROUTES = /* @__PURE__ */ new Set([
  "PUT:/api/db/workspace",
  "PUT:/api/db/sheets",
  "POST:/api/db/history",
  "POST:/api/db/import-file",
  "POST:/api/parse-dtr",
  "POST:/api/hr/documents",
  "POST:/api/hr/sync/import",
  "POST:/api/employee/documents"
]);
app.use((req, res, next) => {
  if (LARGE_JSON_ROUTES.has(`${req.method}:${req.path}`)) {
    next();
    return;
  }
  defaultJsonParser(req, res, next);
});
var modelCooldownUntil = /* @__PURE__ */ new Map();
var MAX_CONCURRENT_GEMINI = 3;
var activeGeminiCalls = 0;
var geminiWaitQueue = [];
async function acquireGeminiSlot() {
  if (activeGeminiCalls < MAX_CONCURRENT_GEMINI) {
    activeGeminiCalls += 1;
    return;
  }
  await new Promise((resolve) => geminiWaitQueue.push(resolve));
  activeGeminiCalls += 1;
}
function releaseGeminiSlot() {
  activeGeminiCalls = Math.max(0, activeGeminiCalls - 1);
  const next = geminiWaitQueue.shift();
  if (next) next();
}
function isDailyQuotaMessage(message) {
  return /per day|requests per day|daily/i.test(message);
}
function parseRetryDelayMs(message) {
  const retryMatch = message.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (retryMatch && (retryMatch[1] || retryMatch[2] || retryMatch[3])) {
    const hrs = Number(retryMatch[1] || 0);
    const mins = Number(retryMatch[2] || 0);
    const secs = Number(retryMatch[3] || 0);
    const totalMs = Math.ceil((hrs * 3600 + mins * 60 + secs) * 1e3);
    if (totalMs > 0) return totalMs;
  }
  return 0;
}
function parseDailyCooldownMs(message) {
  const parsed = parseRetryDelayMs(message);
  if (parsed > 0) return parsed;
  if (isDailyQuotaMessage(message)) {
    return 60 * 60 * 1e3;
  }
  return 0;
}
app.get("/api/health", (_req, res) => {
  res.status(200).json({ ok: true });
});
app.get("/api/app/version", (_req, res) => {
  res.status(200).json({
    version: "1.0.2",
    appName: "Payroll Reports Generator",
    releasedAt: "2026-12-25",
    cloudOcrAvailable: Boolean(process.env.GEMINI_API_KEY)
  });
});
var ADMIN_AUTH_DIR = process.env.APP_DATA_DIR ? path4.resolve(process.env.APP_DATA_DIR) : path4.resolve(currentDir, ".data");
var dataEnvFile = path4.join(ADMIN_AUTH_DIR, ".env");
if (dataEnvFile.startsWith(ADMIN_AUTH_DIR + path4.sep) && fs4.existsSync(dataEnvFile)) {
  dotenv.config({ path: dataEnvFile, override: false });
}
var ADMIN_AUTH_FILE = path4.join(ADMIN_AUTH_DIR, "admin-auth.json");
var SESSION_TTL_MS3 = 12 * 60 * 60 * 1e3;
var MAX_LOGIN_ATTEMPTS3 = 5;
var LOGIN_WINDOW_MS3 = 10 * 60 * 1e3;
var SCRYPT_KEYLEN2 = 64;
var adminSessions = /* @__PURE__ */ new Map();
var loginAttempts3 = /* @__PURE__ */ new Map();
function hashPasswordScrypt2(password, saltHex) {
  const salt = saltHex ? Buffer.from(saltHex, "hex") : crypto3.randomBytes(16);
  const derived = crypto3.scryptSync(password, salt, SCRYPT_KEYLEN2);
  return {
    salt: salt.toString("hex"),
    hash: derived.toString("hex")
  };
}
function verifyPasswordScrypt2(password, saltHex, expectedHashHex) {
  try {
    const { hash } = hashPasswordScrypt2(password, saltHex);
    const actual = Buffer.from(hash, "hex");
    const expected = Buffer.from(expectedHashHex, "hex");
    if (actual.length !== expected.length) return false;
    return crypto3.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
function safeEqualStrings2(a, b) {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    crypto3.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto3.timingSafeEqual(bufA, bufB);
}
function isEnvAdminConfigured() {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);
}
var ADMIN_EMAIL_RE = /^[^\s@<>(),;:"']+@[^\s@<>(),;:"']+\.[^\s@<>(),;:"']+$/;
function isValidAdminEmail(email) {
  const clean = email.trim();
  return clean.length >= 5 && clean.length <= 254 && ADMIN_EMAIL_RE.test(clean);
}
function normalizeSecurityAnswer(answer) {
  return String(answer || "").trim().replace(/\s+/g, " ").toLowerCase();
}
function validateAndHashSecurityQuestions(rawQuestions) {
  if (!Array.isArray(rawQuestions) || rawQuestions.length !== 2) {
    return { ok: false, error: "Please provide 2 distinct security questions and answers." };
  }
  const items = [];
  const seenQuestions = /* @__PURE__ */ new Set();
  for (let i = 0; i < rawQuestions.length; i += 1) {
    const entry = rawQuestions[i] || {};
    const question = String(entry.question || "").trim();
    const rawAnswer = String(entry.answer || "");
    const normalizedAnswer = normalizeSecurityAnswer(rawAnswer);
    if (question.length < 5 || question.length > 160) {
      return {
        ok: false,
        error: `Security question ${i + 1} must be between 5 and 160 characters.`
      };
    }
    const qKey = question.toLowerCase();
    if (seenQuestions.has(qKey)) {
      return {
        ok: false,
        error: "Please choose 2 different security questions."
      };
    }
    seenQuestions.add(qKey);
    if (normalizedAnswer.length < 2 || normalizedAnswer.length > 120) {
      return {
        ok: false,
        error: `Answer for security question ${i + 1} must be between 2 and 120 characters.`
      };
    }
    const { salt, hash } = hashPasswordScrypt2(normalizedAnswer);
    items.push({ question, salt, hash });
  }
  return { ok: true, items };
}
function readStoredAdmin() {
  try {
    if (!fs4.existsSync(ADMIN_AUTH_FILE)) return null;
    const raw = fs4.readFileSync(ADMIN_AUTH_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed.username || !parsed.salt || !parsed.hash) return null;
    const securityQuestions = Array.isArray(parsed.securityQuestions) ? parsed.securityQuestions.filter(
      (q) => Boolean(q && typeof q.question === "string" && typeof q.salt === "string" && typeof q.hash === "string")
    ).map((q) => ({
      question: q.question,
      salt: q.salt,
      hash: q.hash
    })) : void 0;
    return {
      username: String(parsed.username),
      ...typeof parsed.email === "string" && parsed.email.trim() ? { email: parsed.email.trim() } : {},
      salt: String(parsed.salt),
      hash: String(parsed.hash),
      updatedAt: String(parsed.updatedAt || ""),
      ...securityQuestions && securityQuestions.length > 0 ? { securityQuestions } : {}
    };
  } catch {
    return null;
  }
}
function writeStoredAdmin(cred) {
  fs4.mkdirSync(ADMIN_AUTH_DIR, { recursive: true, mode: 448 });
  fs4.writeFileSync(ADMIN_AUTH_FILE, JSON.stringify(cred, null, 2), {
    encoding: "utf8",
    mode: 384
  });
}
function issueSession(username, email = "") {
  const now = Date.now();
  for (const [tok, sess] of adminSessions.entries()) {
    if (sess.expiresAt <= now) adminSessions.delete(tok);
  }
  const token = crypto3.randomBytes(32).toString("base64url");
  adminSessions.set(token, { username, email: email.trim(), expiresAt: now + SESSION_TTL_MS3 });
  return token;
}
function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return null;
  const tok = header.slice(7).trim();
  return tok || null;
}
function getValidSession(req) {
  const token = extractBearerToken(req);
  if (!token) return null;
  const session = adminSessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    adminSessions.delete(token);
    return null;
  }
  return { token, session };
}
function requireAdminAuth(req, res, next) {
  const valid = getValidSession(req);
  if (!valid) {
    res.status(401).json({ error: "Administrator sign-in required." });
    return;
  }
  next();
}
function getClientKey(req) {
  return String(req.ip || req.socket.remoteAddress || "unknown");
}
function checkLoginThrottle(clientKey) {
  const now = Date.now();
  const entry = loginAttempts3.get(clientKey);
  if (!entry || entry.resetAt <= now) return { allowed: true, retryAfterSec: 0 };
  if (entry.count >= MAX_LOGIN_ATTEMPTS3) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1e3)) };
  }
  return { allowed: true, retryAfterSec: 0 };
}
function recordFailedLogin(clientKey) {
  const now = Date.now();
  const entry = loginAttempts3.get(clientKey);
  if (!entry || entry.resetAt <= now) {
    loginAttempts3.set(clientKey, { count: 1, resetAt: now + LOGIN_WINDOW_MS3 });
  } else {
    entry.count += 1;
  }
}
function clearFailedLogins(clientKey) {
  loginAttempts3.delete(clientKey);
}
function verifyAdminCredentials(username, password) {
  const trimmedUser = username.trim();
  if (isEnvAdminConfigured()) {
    const envUser = (process.env.ADMIN_USERNAME || "admin").trim();
    const envPass = process.env.ADMIN_PASSWORD || "";
    const userOk2 = safeEqualStrings2(trimmedUser.toLowerCase(), envUser.toLowerCase());
    const passOk2 = safeEqualStrings2(password, envPass);
    return { ok: userOk2 && passOk2, canonicalUser: envUser };
  }
  const stored = readStoredAdmin();
  if (!stored) return { ok: false, canonicalUser: "" };
  const userOk = safeEqualStrings2(trimmedUser.toLowerCase(), stored.username.toLowerCase());
  const passOk = verifyPasswordScrypt2(password, stored.salt, stored.hash);
  return { ok: userOk && passOk, canonicalUser: stored.username };
}
app.get("/api/auth/status", (req, res) => {
  const envConfigured = isEnvAdminConfigured();
  const stored = envConfigured ? null : readStoredAdmin();
  const needsSetup = !envConfigured && !stored;
  const valid = getValidSession(req);
  res.json({
    needsSetup,
    configuredViaEnv: envConfigured,
    hasSecurityQuestions: Boolean(stored?.securityQuestions && stored.securityQuestions.length >= 2),
    username: valid?.session.username || "",
    email: valid ? valid.session.email || stored?.email || "" : "",
    authenticated: Boolean(valid)
  });
});
app.post("/api/auth/setup", (req, res) => {
  if (isEnvAdminConfigured() || readStoredAdmin()) {
    res.status(409).json({
      error: "Administrator account is already configured. Please sign in instead."
    });
    return;
  }
  const body = req.body || {};
  const username = String(body.username || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  if (username.length < 3 || username.length > 48 || !/^[a-zA-Z0-9._-]+$/.test(username)) {
    res.status(400).json({
      error: "Username must be 3\u201348 characters using letters, numbers, dots, underscores, or hyphens."
    });
    return;
  }
  if (!isValidAdminEmail(email)) {
    res.status(400).json({
      error: "Please enter a valid email address (such as your DepEd, school, or Gmail address)."
    });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: "Password must be between 8 and 128 characters." });
    return;
  }
  const sqCheck = validateAndHashSecurityQuestions(body.securityQuestions);
  if (sqCheck.ok === false) {
    res.status(400).json({ error: sqCheck.error });
    return;
  }
  const { salt, hash } = hashPasswordScrypt2(password);
  writeStoredAdmin({
    username,
    email,
    salt,
    hash,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    securityQuestions: sqCheck.items
  });
  const token = issueSession(username, email);
  res.status(201).json({
    token,
    username,
    email,
    configuredViaEnv: false,
    hasSecurityQuestions: true
  });
});
app.post("/api/auth/login", async (req, res) => {
  const clientKey = getClientKey(req);
  const throttle = checkLoginThrottle(clientKey);
  if (!throttle.allowed) {
    res.status(429).json({
      error: `Too many failed sign-in attempts. Please wait ${throttle.retryAfterSec} seconds and try again.`
    });
    return;
  }
  if (!isEnvAdminConfigured() && !readStoredAdmin()) {
    res.status(409).json({
      error: "No administrator account exists yet. Complete initial setup first."
    });
    return;
  }
  const body = req.body || {};
  const username = String(body.username || "").trim();
  const password = String(body.password || "");
  if (!username || !password) {
    res.status(400).json({ error: "Enter both username and password." });
    return;
  }
  const check = verifyAdminCredentials(username, password);
  if (!check.ok) {
    recordFailedLogin(clientKey);
    await new Promise((r) => setTimeout(r, 350));
    res.status(401).json({ error: "Invalid administrator username or password." });
    return;
  }
  clearFailedLogins(clientKey);
  const envConfigured = isEnvAdminConfigured();
  const stored = envConfigured ? null : readStoredAdmin();
  const email = envConfigured ? String(process.env.ADMIN_EMAIL || "").trim() : stored?.email || "";
  const token = issueSession(check.canonicalUser, email);
  res.json({
    token,
    username: check.canonicalUser,
    email,
    configuredViaEnv: envConfigured,
    hasSecurityQuestions: Boolean(stored?.securityQuestions && stored.securityQuestions.length >= 2)
  });
});
app.post("/api/auth/logout", (req, res) => {
  const token = extractBearerToken(req);
  if (token) adminSessions.delete(token);
  res.json({ ok: true });
});
app.post("/api/auth/change-password", requireAdminAuth, (req, res) => {
  if (isEnvAdminConfigured()) {
    res.status(409).json({
      error: "Password is managed by the ADMIN_PASSWORD server secret. Update it in Settings > Secrets."
    });
    return;
  }
  const stored = readStoredAdmin();
  if (!stored) {
    res.status(404).json({ error: "Administrator credential record not found." });
    return;
  }
  const body = req.body || {};
  const currentPassword = String(body.currentPassword || "");
  const newPassword = String(body.newPassword || "");
  if (!currentPassword || !newPassword) {
    res.status(400).json({ error: "Enter both your current password and a new password." });
    return;
  }
  if (!verifyPasswordScrypt2(currentPassword, stored.salt, stored.hash)) {
    res.status(401).json({ error: "Current password is incorrect." });
    return;
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    res.status(400).json({ error: "New password must be between 8 and 128 characters." });
    return;
  }
  if (newPassword === currentPassword) {
    res.status(400).json({ error: "New password must be different from your current password." });
    return;
  }
  const { salt, hash } = hashPasswordScrypt2(newPassword);
  writeStoredAdmin({
    ...stored,
    salt,
    hash,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  const current = getValidSession(req);
  for (const tok of adminSessions.keys()) {
    if (tok !== current?.token) adminSessions.delete(tok);
  }
  res.json({ ok: true, message: "Administrator password updated successfully." });
});
app.post("/api/auth/security-questions", requireAdminAuth, (req, res) => {
  if (isEnvAdminConfigured()) {
    res.status(409).json({
      error: "Administrator credentials are managed by the ADMIN_PASSWORD server secret in Settings > Secrets."
    });
    return;
  }
  const stored = readStoredAdmin();
  if (!stored) {
    res.status(404).json({ error: "Administrator credential record not found." });
    return;
  }
  const body = req.body || {};
  const currentPassword = String(body.currentPassword || "");
  if (!currentPassword) {
    res.status(400).json({ error: "Enter your current password to save security questions." });
    return;
  }
  if (!verifyPasswordScrypt2(currentPassword, stored.salt, stored.hash)) {
    res.status(401).json({ error: "Current password is incorrect." });
    return;
  }
  const sqCheck = validateAndHashSecurityQuestions(body.securityQuestions);
  if (sqCheck.ok === false) {
    res.status(400).json({ error: sqCheck.error });
    return;
  }
  writeStoredAdmin({
    ...stored,
    securityQuestions: sqCheck.items,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  res.json({
    ok: true,
    hasSecurityQuestions: true,
    message: "Security questions saved for password recovery."
  });
});
app.post("/api/auth/forgot/questions", async (req, res) => {
  const clientKey = getClientKey(req);
  const throttle = checkLoginThrottle(clientKey);
  if (!throttle.allowed) {
    res.status(429).json({
      error: `Too many recovery attempts. Please wait ${throttle.retryAfterSec} seconds and try again.`
    });
    return;
  }
  if (isEnvAdminConfigured()) {
    res.status(409).json({
      error: "Administrator password is managed by the ADMIN_PASSWORD server secret in Settings > Secrets."
    });
    return;
  }
  const stored = readStoredAdmin();
  if (!stored) {
    res.status(409).json({
      error: "No administrator account exists yet. Complete first-use sign up first."
    });
    return;
  }
  const body = req.body || {};
  const username = String(body.username || "").trim();
  if (!username) {
    res.status(400).json({ error: "Enter your administrator username." });
    return;
  }
  const userOk = safeEqualStrings2(username.toLowerCase(), stored.username.toLowerCase());
  const questions = stored.securityQuestions || [];
  if (!userOk || questions.length < 2) {
    recordFailedLogin(clientKey);
    await new Promise((r) => setTimeout(r, 350));
    if (userOk && questions.length < 2) {
      res.status(400).json({
        error: "Security questions have not been set up for this account yet. Sign in and add them in School Settings."
      });
      return;
    }
    res.status(404).json({
      error: "No matching administrator account with configured security questions was found."
    });
    return;
  }
  res.json({
    username: stored.username,
    questions: questions.map((q) => q.question)
  });
});
app.post("/api/auth/forgot/reset", async (req, res) => {
  const clientKey = getClientKey(req);
  const throttle = checkLoginThrottle(clientKey);
  if (!throttle.allowed) {
    res.status(429).json({
      error: `Too many recovery attempts. Please wait ${throttle.retryAfterSec} seconds and try again.`
    });
    return;
  }
  if (isEnvAdminConfigured()) {
    res.status(409).json({
      error: "Administrator password is managed by the ADMIN_PASSWORD server secret in Settings > Secrets."
    });
    return;
  }
  const stored = readStoredAdmin();
  const questions = stored?.securityQuestions || [];
  if (!stored || questions.length < 2) {
    res.status(409).json({
      error: "Security-question password recovery is not configured for this account."
    });
    return;
  }
  const body = req.body || {};
  const username = String(body.username || "").trim();
  const answers = Array.isArray(body.answers) ? body.answers : [];
  const newPassword = String(body.newPassword || "");
  if (!username || answers.length !== questions.length) {
    res.status(400).json({ error: "Enter your username and answer all security questions." });
    return;
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    res.status(400).json({ error: "New password must be between 8 and 128 characters." });
    return;
  }
  const userOk = safeEqualStrings2(username.toLowerCase(), stored.username.toLowerCase());
  let answersOk = true;
  for (let i = 0; i < questions.length; i += 1) {
    const normalizedAns = normalizeSecurityAnswer(String(answers[i] ?? ""));
    if (!normalizedAns || !verifyPasswordScrypt2(normalizedAns, questions[i].salt, questions[i].hash)) {
      answersOk = false;
    }
  }
  if (!userOk || !answersOk) {
    recordFailedLogin(clientKey);
    await new Promise((r) => setTimeout(r, 350));
    res.status(401).json({ error: "One or more security question answers did not match." });
    return;
  }
  clearFailedLogins(clientKey);
  const { salt, hash } = hashPasswordScrypt2(newPassword);
  writeStoredAdmin({
    ...stored,
    salt,
    hash,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  adminSessions.clear();
  const email = stored.email || "";
  const token = issueSession(stored.username, email);
  res.json({
    token,
    username: stored.username,
    email,
    configuredViaEnv: false,
    hasSecurityQuestions: true
  });
});
var MOTHER_AUTH_FILE = path4.join(ADMIN_AUTH_DIR, "mother-admin.json");
var motherSessions = /* @__PURE__ */ new Map();
var motherLoginAttempts = /* @__PURE__ */ new Map();
function isEnvMotherConfigured() {
  return Boolean(
    process.env.MOTHER_ADMIN_PASSWORD && process.env.MOTHER_ADMIN_PASSWORD.trim().length > 0
  );
}
function validateAndHashSingleSecurityQuestion(rawQuestion, rawAnswer) {
  const question = String(rawQuestion || "").trim();
  const normalizedAnswer = normalizeSecurityAnswer(String(rawAnswer || ""));
  if (question.length < 5 || question.length > 160) {
    return {
      ok: false,
      error: "Please nominate a security question between 5 and 160 characters."
    };
  }
  if (normalizedAnswer.length < 2 || normalizedAnswer.length > 120) {
    return {
      ok: false,
      error: "Security question answer must be between 2 and 120 characters."
    };
  }
  const { salt, hash } = hashPasswordScrypt2(normalizedAnswer);
  return { ok: true, item: { question, salt, hash } };
}
function readStoredMotherAdmin() {
  try {
    if (!fs4.existsSync(MOTHER_AUTH_FILE)) return null;
    const raw = fs4.readFileSync(MOTHER_AUTH_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed.username || !parsed.salt || !parsed.hash) return null;
    const sq = parsed.securityQuestion;
    const validSq = sq && typeof sq.question === "string" && typeof sq.salt === "string" && typeof sq.hash === "string" ? { question: sq.question, salt: sq.salt, hash: sq.hash } : void 0;
    return {
      username: String(parsed.username),
      salt: String(parsed.salt),
      hash: String(parsed.hash),
      updatedAt: String(parsed.updatedAt || ""),
      ...validSq ? { securityQuestion: validSq } : {}
    };
  } catch {
    return null;
  }
}
function writeStoredMotherAdmin(cred) {
  fs4.mkdirSync(ADMIN_AUTH_DIR, { recursive: true, mode: 448 });
  fs4.writeFileSync(MOTHER_AUTH_FILE, JSON.stringify(cred, null, 2), {
    encoding: "utf8",
    mode: 384
  });
}
function issueMotherSession(username) {
  const now = Date.now();
  for (const [tok, sess] of motherSessions.entries()) {
    if (sess.expiresAt <= now) motherSessions.delete(tok);
  }
  const token = crypto3.randomBytes(32).toString("base64url");
  motherSessions.set(token, { username, expiresAt: now + SESSION_TTL_MS3 });
  return token;
}
function getValidMotherSession(req) {
  const token = extractBearerToken(req);
  if (!token) return null;
  const session = motherSessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    motherSessions.delete(token);
    return null;
  }
  return { token, session };
}
function requireMotherAuth(req, res, next) {
  if (!getValidMotherSession(req)) {
    res.status(401).json({ error: "Mother Administrator sign-in required." });
    return;
  }
  next();
}
function checkMotherThrottle(clientKey) {
  const now = Date.now();
  const entry = motherLoginAttempts.get(clientKey);
  if (!entry || entry.resetAt <= now) return { allowed: true, retryAfterSec: 0 };
  if (entry.count >= MAX_LOGIN_ATTEMPTS3) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1e3))
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}
function recordMotherFailure(clientKey) {
  const now = Date.now();
  const entry = motherLoginAttempts.get(clientKey);
  if (!entry || entry.resetAt <= now) {
    motherLoginAttempts.set(clientKey, { count: 1, resetAt: now + LOGIN_WINDOW_MS3 });
  } else {
    entry.count += 1;
  }
}
function clearMotherFailures(clientKey) {
  motherLoginAttempts.delete(clientKey);
}
function verifyMotherCredentials(username, password) {
  const trimmedUser = username.trim();
  if (isEnvMotherConfigured()) {
    const envUser = (process.env.MOTHER_ADMIN_USERNAME || "owner").trim();
    const envPass = process.env.MOTHER_ADMIN_PASSWORD || "";
    const userOk2 = safeEqualStrings2(trimmedUser.toLowerCase(), envUser.toLowerCase());
    const passOk2 = safeEqualStrings2(password, envPass);
    return { ok: userOk2 && passOk2, canonicalUser: envUser };
  }
  const stored = readStoredMotherAdmin();
  if (!stored) return { ok: false, canonicalUser: "" };
  const userOk = safeEqualStrings2(trimmedUser.toLowerCase(), stored.username.toLowerCase());
  const passOk = verifyPasswordScrypt2(password, stored.salt, stored.hash);
  return { ok: userOk && passOk, canonicalUser: stored.username };
}
app.get("/api/mother-auth/status", (req, res) => {
  const envConfigured = isEnvMotherConfigured();
  const stored = envConfigured ? null : readStoredMotherAdmin();
  const needsSetup = !envConfigured && !stored;
  const valid = getValidMotherSession(req);
  res.json({
    needsSetup,
    configuredViaEnv: envConfigured,
    hasSecurityQuestion: Boolean(stored?.securityQuestion),
    username: valid?.session.username || "",
    authenticated: Boolean(valid)
  });
});
app.post("/api/mother-auth/setup", (req, res) => {
  if (isEnvMotherConfigured() || readStoredMotherAdmin()) {
    res.status(409).json({
      error: "Mother Administrator account is already configured. Please sign in instead."
    });
    return;
  }
  const body = req.body || {};
  const username = String(body.username || "").trim();
  const password = String(body.password || "");
  if (username.length < 3 || username.length > 48 || !/^[a-zA-Z0-9._-]+$/.test(username)) {
    res.status(400).json({
      error: "Username must be 3\u201348 characters using letters, numbers, dots, underscores, or hyphens."
    });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: "Password must be between 8 and 128 characters." });
    return;
  }
  const sqCheck = validateAndHashSingleSecurityQuestion(
    body.securityQuestion,
    body.securityAnswer
  );
  if (sqCheck.ok === false) {
    res.status(400).json({ error: sqCheck.error });
    return;
  }
  const { salt, hash } = hashPasswordScrypt2(password);
  writeStoredMotherAdmin({
    username,
    salt,
    hash,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    securityQuestion: sqCheck.item
  });
  const token = issueMotherSession(username);
  res.status(201).json({
    token,
    username,
    configuredViaEnv: false,
    hasSecurityQuestion: true
  });
});
app.post("/api/mother-auth/login", async (req, res) => {
  const clientKey = getClientKey(req);
  const throttle = checkMotherThrottle(clientKey);
  if (!throttle.allowed) {
    res.status(429).json({
      error: `Too many failed sign-in attempts. Please wait ${throttle.retryAfterSec} seconds and try again.`
    });
    return;
  }
  if (!isEnvMotherConfigured() && !readStoredMotherAdmin()) {
    res.status(409).json({
      error: "No Mother Administrator account exists yet. Complete first-time setup first."
    });
    return;
  }
  const body = req.body || {};
  const username = String(body.username || "").trim();
  const password = String(body.password || "");
  if (!username || !password) {
    res.status(400).json({ error: "Enter both username and password." });
    return;
  }
  const check = verifyMotherCredentials(username, password);
  if (!check.ok) {
    recordMotherFailure(clientKey);
    await new Promise((r) => setTimeout(r, 350));
    res.status(401).json({ error: "Invalid Mother Administrator username or password." });
    return;
  }
  clearMotherFailures(clientKey);
  const envConfigured = isEnvMotherConfigured();
  const stored = envConfigured ? null : readStoredMotherAdmin();
  const token = issueMotherSession(check.canonicalUser);
  res.json({
    token,
    username: check.canonicalUser,
    configuredViaEnv: envConfigured,
    hasSecurityQuestion: Boolean(stored?.securityQuestion)
  });
});
app.post("/api/mother-auth/logout", (req, res) => {
  const token = extractBearerToken(req);
  if (token) motherSessions.delete(token);
  res.json({ ok: true });
});
app.post("/api/mother-auth/change-password", requireMotherAuth, (req, res) => {
  if (isEnvMotherConfigured()) {
    res.status(409).json({
      error: "Password is managed by the MOTHER_ADMIN_PASSWORD server secret. Update it in Settings > Secrets."
    });
    return;
  }
  const stored = readStoredMotherAdmin();
  if (!stored) {
    res.status(404).json({ error: "Mother Administrator account record not found." });
    return;
  }
  const body = req.body || {};
  const currentPassword = String(body.currentPassword || "");
  const newPassword = String(body.newPassword || "");
  if (!currentPassword || !newPassword) {
    res.status(400).json({ error: "Enter both your current password and a new password." });
    return;
  }
  if (!verifyPasswordScrypt2(currentPassword, stored.salt, stored.hash)) {
    res.status(401).json({ error: "Current password is incorrect." });
    return;
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    res.status(400).json({ error: "New password must be between 8 and 128 characters." });
    return;
  }
  if (newPassword === currentPassword) {
    res.status(400).json({ error: "New password must be different from your current password." });
    return;
  }
  const { salt, hash } = hashPasswordScrypt2(newPassword);
  writeStoredMotherAdmin({
    ...stored,
    salt,
    hash,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  const current = getValidMotherSession(req);
  for (const tok of motherSessions.keys()) {
    if (tok !== current?.token) motherSessions.delete(tok);
  }
  res.json({ ok: true, message: "Mother Administrator password updated successfully." });
});
app.post(
  "/api/mother-auth/security-question",
  requireMotherAuth,
  (req, res) => {
    if (isEnvMotherConfigured()) {
      res.status(409).json({
        error: "Credentials are managed by the MOTHER_ADMIN_PASSWORD server secret in Settings > Secrets."
      });
      return;
    }
    const stored = readStoredMotherAdmin();
    if (!stored) {
      res.status(404).json({ error: "Mother Administrator account record not found." });
      return;
    }
    const body = req.body || {};
    const currentPassword = String(body.currentPassword || "");
    if (!currentPassword) {
      res.status(400).json({ error: "Enter your current password to update the security question." });
      return;
    }
    if (!verifyPasswordScrypt2(currentPassword, stored.salt, stored.hash)) {
      res.status(401).json({ error: "Current password is incorrect." });
      return;
    }
    const sqCheck = validateAndHashSingleSecurityQuestion(
      body.securityQuestion,
      body.securityAnswer
    );
    if (sqCheck.ok === false) {
      res.status(400).json({ error: sqCheck.error });
      return;
    }
    writeStoredMotherAdmin({
      ...stored,
      securityQuestion: sqCheck.item,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    res.json({
      ok: true,
      hasSecurityQuestion: true,
      message: "Nominated security question updated."
    });
  }
);
app.post("/api/mother-auth/forgot/question", async (req, res) => {
  const clientKey = getClientKey(req);
  const throttle = checkMotherThrottle(clientKey);
  if (!throttle.allowed) {
    res.status(429).json({
      error: `Too many recovery attempts. Please wait ${throttle.retryAfterSec} seconds and try again.`
    });
    return;
  }
  if (isEnvMotherConfigured()) {
    res.status(409).json({
      error: "Mother Administrator password is managed by the MOTHER_ADMIN_PASSWORD server secret in Settings > Secrets."
    });
    return;
  }
  const stored = readStoredMotherAdmin();
  if (!stored) {
    res.status(409).json({
      error: "No Mother Administrator account exists yet. Complete first-time setup first."
    });
    return;
  }
  const body = req.body || {};
  const username = String(body.username || "").trim();
  if (!username) {
    res.status(400).json({ error: "Enter your Mother Administrator username." });
    return;
  }
  const userOk = safeEqualStrings2(username.toLowerCase(), stored.username.toLowerCase());
  if (!userOk || !stored.securityQuestion) {
    recordMotherFailure(clientKey);
    await new Promise((r) => setTimeout(r, 350));
    res.status(404).json({
      error: "No matching Mother Administrator account with a security question was found."
    });
    return;
  }
  res.json({
    username: stored.username,
    question: stored.securityQuestion.question
  });
});
app.post("/api/mother-auth/forgot/reset", async (req, res) => {
  const clientKey = getClientKey(req);
  const throttle = checkMotherThrottle(clientKey);
  if (!throttle.allowed) {
    res.status(429).json({
      error: `Too many recovery attempts. Please wait ${throttle.retryAfterSec} seconds and try again.`
    });
    return;
  }
  if (isEnvMotherConfigured()) {
    res.status(409).json({
      error: "Mother Administrator password is managed by the MOTHER_ADMIN_PASSWORD server secret in Settings > Secrets."
    });
    return;
  }
  const stored = readStoredMotherAdmin();
  if (!stored || !stored.securityQuestion) {
    res.status(409).json({
      error: "Security question password recovery is not configured for this account."
    });
    return;
  }
  const body = req.body || {};
  const username = String(body.username || "").trim();
  const normalizedAns = normalizeSecurityAnswer(String(body.answer || ""));
  const newPassword = String(body.newPassword || "");
  if (!username || !normalizedAns) {
    res.status(400).json({ error: "Enter your username and answer your security question." });
    return;
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    res.status(400).json({ error: "New password must be between 8 and 128 characters." });
    return;
  }
  const userOk = safeEqualStrings2(username.toLowerCase(), stored.username.toLowerCase());
  const ansOk = verifyPasswordScrypt2(
    normalizedAns,
    stored.securityQuestion.salt,
    stored.securityQuestion.hash
  );
  if (!userOk || !ansOk) {
    recordMotherFailure(clientKey);
    await new Promise((r) => setTimeout(r, 350));
    res.status(401).json({ error: "Security question answer did not match." });
    return;
  }
  clearMotherFailures(clientKey);
  const { salt, hash } = hashPasswordScrypt2(newPassword);
  writeStoredMotherAdmin({
    ...stored,
    salt,
    hash,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  motherSessions.clear();
  const token = issueMotherSession(stored.username);
  res.json({
    token,
    username: stored.username,
    configuredViaEnv: false,
    hasSecurityQuestion: true
  });
});
function isPlainObject(val) {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}
app.get("/api/db/state", requireAdminAuth, async (_req, res) => {
  try {
    const state = await loadAllSqliteState();
    res.json(state);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to load SQLite database state."
    });
  }
});
app.put("/api/db/workspace", requireAdminAuth, largeJsonParser, async (req, res) => {
  try {
    const body = req.body || {};
    if (body.employees !== void 0 && !Array.isArray(body.employees)) {
      res.status(400).json({ error: "Invalid employees list." });
      return;
    }
    if (body.settings !== void 0 && !isPlainObject(body.settings)) {
      res.status(400).json({ error: "Invalid school settings payload." });
      return;
    }
    if (body.dataSetStartRow !== void 0 && (typeof body.dataSetStartRow !== "number" || !Number.isInteger(body.dataSetStartRow) || body.dataSetStartRow < 1 || body.dataSetStartRow > 1e4)) {
      res.status(400).json({ error: "Invalid DataSet start row." });
      return;
    }
    if (body.dataSetEndRow !== void 0 && body.dataSetEndRow !== null && (typeof body.dataSetEndRow !== "number" || !Number.isInteger(body.dataSetEndRow) || body.dataSetEndRow < 1 || body.dataSetEndRow > 1e5)) {
      res.status(400).json({ error: "Invalid DataSet end row." });
      return;
    }
    const dbStats = await saveSqliteWorkspace({
      employees: body.employees,
      settings: body.settings,
      dataSetStartRow: body.dataSetStartRow,
      dataSetEndRow: body.dataSetEndRow
    });
    res.json({ ok: true, dbStats });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to save workspace to SQLite."
    });
  }
});
app.put("/api/db/sheets", requireAdminAuth, largeJsonParser, async (req, res) => {
  try {
    const body = req.body || {};
    if (typeof body.monthKey === "string") {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(body.monthKey)) {
        res.status(400).json({ error: "Invalid monthKey format (expected YYYY-MM)." });
        return;
      }
      if (!isPlainObject(body.monthSheets)) {
        res.status(400).json({ error: "Invalid monthSheets payload." });
        return;
      }
      const dbStats = await saveSqliteMonthSheets(body.monthKey, body.monthSheets);
      res.json({ ok: true, dbStats });
      return;
    }
    if (isPlainObject(body.sheetsByMonth)) {
      const dbStats = await saveAllSqliteSheets(
        body.sheetsByMonth
      );
      res.json({ ok: true, dbStats });
      return;
    }
    res.status(400).json({ error: "Provide either monthKey + monthSheets or sheetsByMonth." });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to save DTR sheets to SQLite."
    });
  }
});
app.post("/api/db/history", requireAdminAuth, largeJsonParser, async (req, res) => {
  try {
    const body = req.body || {};
    const snap = isPlainObject(body.snapshot) ? body.snapshot : null;
    if (!snap || typeof snap.id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(snap.id) || typeof snap.title !== "string" || !snap.title.trim() || typeof snap.month !== "number" || !Number.isInteger(snap.month) || snap.month < 1 || snap.month > 12 || typeof snap.year !== "number" || !Number.isInteger(snap.year) || snap.year < 2e3 || snap.year > 2100 || typeof snap.createdAt !== "string" || typeof snap.updatedAt !== "string" || !Array.isArray(snap.employees)) {
      res.status(400).json({ error: "Invalid report history snapshot payload." });
      return;
    }
    const dbStats = await upsertSqliteHistorySnapshot({
      ...snap,
      id: snap.id,
      title: snap.title.trim(),
      month: snap.month,
      year: snap.year,
      note: typeof snap.note === "string" ? snap.note : void 0,
      autoSaved: Boolean(snap.autoSaved),
      createdAt: snap.createdAt,
      updatedAt: snap.updatedAt
    });
    res.json({ ok: true, dbStats });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to save report history snapshot."
    });
  }
});
app.delete("/api/db/history/:id", requireAdminAuth, async (req, res) => {
  try {
    const rawId = String(req.params.id || "");
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
      res.status(400).json({ error: "Invalid snapshot ID." });
      return;
    }
    const dbStats = await deleteSqliteHistorySnapshot(rawId);
    res.json({ ok: true, dbStats });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to delete snapshot from SQLite."
    });
  }
});
app.get("/api/db/export-file", requireAdminAuth, async (_req, res) => {
  try {
    const { buffer, fileName } = await exportSqliteDatabaseBuffer();
    res.setHeader("Content-Type", "application/x-sqlite3");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.setHeader("Content-Length", String(buffer.length));
    res.send(buffer);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to export SQLite database."
    });
  }
});
app.post("/api/db/import-file", requireAdminAuth, largeJsonParser, async (req, res) => {
  try {
    const body = req.body || {};
    if (typeof body.fileBase64 !== "string" || !body.fileBase64.trim()) {
      res.status(400).json({ error: "Missing SQLite database file payload." });
      return;
    }
    const raw = body.fileBase64.trim();
    const cleanB64 = raw.includes(",") ? raw.slice(raw.indexOf(",") + 1) : raw;
    const maxEncodedLen = Math.ceil(25 * 1024 * 1024 * 4 / 3) + 16;
    if (cleanB64.length > maxEncodedLen) {
      res.status(413).json({ error: "SQLite database file must be 25 MB or smaller." });
      return;
    }
    const buffer = Buffer.from(cleanB64, "base64");
    if (buffer.length > 25 * 1024 * 1024) {
      res.status(413).json({ error: "SQLite database file must be 25 MB or smaller." });
      return;
    }
    const dbStats = await importSqliteDatabaseBuffer(buffer);
    res.json({ ok: true, dbStats });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Could not import SQLite database file."
    });
  }
});
var ALLOWED_MIME_TYPES = /* @__PURE__ */ new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp"
]);
var DTR_CACHE_MAX = 100;
var dtrParseCache = /* @__PURE__ */ new Map();
function getCachedDtr(key) {
  const hit = dtrParseCache.get(key);
  if (!hit) return null;
  dtrParseCache.delete(key);
  dtrParseCache.set(key, hit);
  return hit;
}
function setCachedDtr(key, records) {
  if (records.length === 0) return;
  if (dtrParseCache.size >= DTR_CACHE_MAX) {
    const oldest = dtrParseCache.keys().next().value;
    if (oldest) dtrParseCache.delete(oldest);
  }
  dtrParseCache.set(key, records);
}
function normalizeServerDtrTime(raw) {
  const s3 = (raw || "").trim().toUpperCase().replace(/\bA\.?\s*M\.?(?=$|\s)/g, "AM").replace(/\bP\.?\s*M\.?(?=$|\s)/g, "PM").replace(/\b(NN|NOON)\b/g, "PM");
  if (!s3 || s3 === "-" || s3 === "--" || s3 === "\u2014" || s3 === "N/A" || s3 === "NONE") return "";
  const m = s3.match(/^(\d{1,2})[:.;](\d{2})(?::\d{2})?\s*(AM|PM|A|P)?$/);
  if (!m) return "";
  let hh = Number(m[1]);
  const mm = Number(m[2]);
  const meridiem = m[3];
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || mm < 0 || mm > 59) return "";
  if (meridiem === "AM" || meridiem === "A") {
    if (hh === 12) hh = 0;
  } else if (meridiem === "PM" || meridiem === "P") {
    if (hh < 12) hh += 12;
  }
  if (hh < 0 || hh > 23) return "";
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}
function serverTimeToMinutes(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}
function repairServerOutOfOrderDtrPunches(punches) {
  const slots = [punches.amIn, punches.amOut, punches.pmIn, punches.pmOut];
  const occupied = [];
  for (const s3 of slots) {
    const m = serverTimeToMinutes(s3);
    if (s3 && m !== null) occupied.push({ time: s3, mins: m });
  }
  if (occupied.length < 2) return punches;
  let outOfOrder = false;
  for (let i = 1; i < occupied.length; i++) {
    if (occupied[i].mins < occupied[i - 1].mins) {
      outOfOrder = true;
      break;
    }
  }
  if (!outOfOrder) return punches;
  const firstMins = occupied[0].mins;
  const lastMins = occupied[occupied.length - 1].mins;
  const hasMiddayPunch = occupied.some((o) => o.mins >= 10 * 60 && o.mins < 17 * 60);
  if (!hasMiddayPunch && firstMins >= 18 * 60 && lastMins <= 8 * 60) {
    return punches;
  }
  const sorted = [...occupied].sort((a, b) => a.mins - b.mins);
  if (sorted.length >= 4) {
    return {
      amIn: sorted[0].time,
      amOut: sorted[1].time,
      pmIn: sorted[2].time,
      pmOut: sorted[3].time
    };
  }
  if (sorted.length === 3) {
    const m02 = sorted[0].mins;
    const m12 = sorted[1].mins;
    const m2 = sorted[2].mins;
    if (m02 >= 11 * 60 + 30) {
      return { amIn: "", amOut: sorted[0].time, pmIn: sorted[1].time, pmOut: sorted[2].time };
    }
    if (m12 < 12 * 60 && m2 >= 13 * 60) {
      return { amIn: sorted[0].time, amOut: sorted[1].time, pmIn: "", pmOut: sorted[2].time };
    }
    if (m12 >= 12 * 60 && m2 >= 13 * 60 && m2 - m12 >= 60) {
      return { amIn: sorted[0].time, amOut: "", pmIn: sorted[1].time, pmOut: sorted[2].time };
    }
    return { amIn: sorted[0].time, amOut: sorted[1].time, pmIn: sorted[2].time, pmOut: "" };
  }
  const m0 = sorted[0].mins;
  const m1 = sorted[1].mins;
  if (m0 >= 12 * 60) {
    return { amIn: "", amOut: "", pmIn: sorted[0].time, pmOut: sorted[1].time };
  }
  if (m1 < 12 * 60 + 30) {
    return { amIn: sorted[0].time, amOut: sorted[1].time, pmIn: "", pmOut: "" };
  }
  return { amIn: sorted[0].time, amOut: "", pmIn: "", pmOut: sorted[1].time };
}
function parseCompactRowLine(line) {
  const parts = String(line || "").split("|");
  const day = Number((parts[0] || "").trim());
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  const repaired = repairServerOutOfOrderDtrPunches({
    amIn: normalizeServerDtrTime(parts[1] || ""),
    amOut: normalizeServerDtrTime(parts[2] || ""),
    pmIn: normalizeServerDtrTime(parts[3] || ""),
    pmOut: normalizeServerDtrTime(parts[4] || "")
  });
  const { amIn, amOut, pmIn, pmOut } = repaired;
  const rawRemark = parts.slice(5).join("|").trim();
  const cleanRemark = /^[-–—]+$/.test(rawRemark) ? "" : rawRemark;
  const hasPunch = Boolean(amIn || amOut || pmIn || pmOut);
  const isPureWeekend = !hasPunch && /^(sat(urday)?|sun(day)?)\.?$/i.test(cleanRemark);
  if (isPureWeekend || !hasPunch && !cleanRemark) return null;
  return { day, amIn, amOut, pmIn, pmOut, rawRemark: cleanRemark };
}
app.post("/api/parse-dtr", requireAdminAuth, largeJsonParser, async (req, res) => {
  try {
    const ai = getGeminiClient();
    if (!ai) {
      const isDesktop = Boolean(process.env.APP_DATA_DIR);
      res.status(503).json({
        error: isDesktop ? "Cloud OCR is not active on this PC; built-in offline OCR will be used automatically." : "Cloud OCR is temporarily unavailable."
      });
      return;
    }
    const body = req.body;
    const rawBase64 = body.fileBase64?.trim();
    const rawMime = (body.mimeType || "application/pdf").toLowerCase().trim();
    const normalizedMime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
    if (!rawBase64) {
      res.status(400).json({ error: "Missing file data." });
      return;
    }
    if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
      res.status(400).json({
        error: `Unsupported file type (${rawMime}). Upload a PDF, PNG, JPEG, or WebP DTR.`
      });
      return;
    }
    const base64Data = rawBase64.includes(",") ? rawBase64.slice(rawBase64.indexOf(",") + 1) : rawBase64;
    const nowDate = /* @__PURE__ */ new Date();
    const rawDefaultMonth = Number(body.defaultMonth);
    const rawDefaultYear = Number(body.defaultYear);
    const defaultMonth = Number.isInteger(rawDefaultMonth) && rawDefaultMonth >= 1 && rawDefaultMonth <= 12 ? rawDefaultMonth : nowDate.getMonth() + 1;
    const defaultYear = Number.isInteger(rawDefaultYear) && rawDefaultYear >= 2e3 && rawDefaultYear <= 2100 ? rawDefaultYear : nowDate.getFullYear();
    const cacheKey = crypto3.createHash("sha256").update("v2:").update(base64Data).update(`:${defaultMonth}:${defaultYear}`).digest("hex");
    const safeFileName = String(body.fileName || "DTR.pdf").replace(/[\r\n\t\x00-\x1F\x7F"]/g, " ").trim().slice(0, 120) || "DTR.pdf";
    const cached = getCachedDtr(cacheKey);
    if (cached) {
      res.json({
        fileName: safeFileName,
        records: cached,
        cached: true
      });
      return;
    }
    const promptText = `Extract each distinct employee DTR from this Philippine Form 48 / biometric DTR ("${safeFileName}").

RULES:
1. If TWO identical copies appear side-by-side (LEFT and RIGHT), read ONLY the LEFT copy and ignore the RIGHT copy completely.
2. Copy employeeName and empNo verbatim as printed ("" if missing). Read the exact printed Month (1-12) and 4-digit Year from the "For the Month of ..." header; use ${defaultMonth}/${defaultYear} only if no month/year is printed.
3. For each day 1-31 that has ANY punch OR non-weekend remark (OB, Holiday, Leave, SL, VL, Absent, Travel, Suspended, Power Interruption), emit ONE compact pipe-delimited string in "rows":
   "day|A.M. Arrival|A.M. Departure|P.M. Arrival|P.M. Departure|remark"
   - Read columns strictly LEFT-TO-RIGHT: Day, A.M. Arrival (even if lightly shaded gray!), A.M. Departure, P.M. Arrival, P.M. Departure. Do NOT skip a shaded A.M. Arrival cell or move it to P.M. Departure!
   - For standard daytime rows, times increase strictly left-to-right (amIn < amOut <= pmIn < pmOut).
   - Ignore the rightmost UNDERTIME Hrs / Min columns completely.
   - Copy EVERY printed time VERBATIM including seconds and AM/PM if printed (e.g. "3|06:40:51 AM|11:21:31 AM|11:52:22 AM|02:40:12 PM|"). Do NOT convert AM/PM or drop seconds yourself \u2014 copy exact digits as printed.
   - Blank/"-" cells -> leave empty between pipes (e.g. "8|||||Regular Holiday").
   - OMIT completely blank rows AND pure Saturday/Sunday rows with no punches or special remarks.`;
    const contentBlock = normalizedMime === "application/pdf" ? {
      type: "document",
      mime_type: "application/pdf",
      data: base64Data
    } : {
      type: "image",
      mime_type: normalizedMime,
      data: base64Data
    };
    const responseFormat = {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          records: {
            type: "array",
            items: {
              type: "object",
              properties: {
                employeeName: { type: "string" },
                empNo: { type: "string" },
                month: { type: "integer" },
                year: { type: "integer" },
                note: { type: "string" },
                rows: {
                  type: "array",
                  items: { type: "string" }
                }
              },
              required: ["employeeName", "empNo", "month", "year", "note", "rows"]
            }
          }
        },
        required: ["records"]
      }
    };
    const extractErrorStatus = (err) => typeof err === "object" && err !== null && "status" in err ? Number(err.status) : 500;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const runModel = async (model, thinkingLevel, forceNewClient = false) => {
      const client = forceNewClient ? getGeminiClient(true) : ai;
      if (!client) throw new Error("Server Gemini API key is not configured.");
      await acquireGeminiSlot();
      try {
        return await client.interactions.create({
          model,
          store: false,
          generation_config: { thinking_level: thinkingLevel },
          input: [
            { ...contentBlock },
            {
              type: "text",
              text: promptText
            }
          ],
          response_format: responseFormat
        });
      } finally {
        releaseGeminiSlot();
      }
    };
    const primaryModel = "gemini-3.5-flash-lite";
    const fallbackModel = "gemini-helium";
    const primaryBackoffs = [0, 1500, 3e3, 5e3];
    let interaction = null;
    let lastErr = null;
    const isTransientClientError = (msg) => /unusable|unexpected http client error|fetch failed|econnreset|etimedout|socket hang up|terminated|network/i.test(
      msg
    );
    let needFreshClient = false;
    const primaryAvailable = (modelCooldownUntil.get(primaryModel) || 0) <= Date.now();
    if (primaryAvailable) {
      for (let i = 0; i < primaryBackoffs.length; i++) {
        if (primaryBackoffs[i] > 0) await sleep(primaryBackoffs[i]);
        try {
          interaction = await runModel(primaryModel, "low", needFreshClient);
          needFreshClient = false;
          break;
        } catch (err) {
          lastErr = err;
          const status = extractErrorStatus(err);
          const msg = err instanceof Error ? err.message : "";
          if (status === 403 || status === 400 && /api[_ ]?key/i.test(msg)) throw err;
          const isRateLimit = status === 429 || /rate limit|resource_exhausted|quota/i.test(msg);
          if (isRateLimit && isDailyQuotaMessage(msg)) {
            const cooldownMs = parseDailyCooldownMs(msg);
            if (cooldownMs > 0) {
              modelCooldownUntil.set(primaryModel, Date.now() + cooldownMs);
            }
            console.warn(`DTR parse: ${primaryModel} daily quota reached; checking fallback.`);
            break;
          }
          const clientNetErr = isTransientClientError(msg);
          if (clientNetErr) {
            needFreshClient = true;
          }
          const isRetryable = isRateLimit || clientNetErr || status === 503 || status === 500 || status === 502 || status === 504 || /overloaded|unavailable/i.test(msg);
          if (!isRetryable) throw err;
          if (isRateLimit) {
            const hintDelay = Math.min(8e3, parseRetryDelayMs(msg));
            if (hintDelay > 0 && i < primaryBackoffs.length - 1) {
              await sleep(hintDelay);
            }
          }
          console.warn(
            `DTR parse: ${primaryModel} transient ${clientNetErr ? "http-client" : `status ${status}`} (attempt ${i + 1}/${primaryBackoffs.length}); retrying.`
          );
        }
      }
    }
    if (!interaction && (modelCooldownUntil.get(fallbackModel) || 0) <= Date.now()) {
      try {
        interaction = await runModel(fallbackModel, "low", needFreshClient);
      } catch (err) {
        lastErr = err;
        const status = extractErrorStatus(err);
        const msg = err instanceof Error ? err.message : "";
        if (status === 403 || status === 400 && /api[_ ]?key/i.test(msg)) throw err;
        const isRateLimit = status === 429 || /rate limit|resource_exhausted|quota/i.test(msg);
        if (isRateLimit && isDailyQuotaMessage(msg)) {
          const cooldownMs = parseDailyCooldownMs(msg);
          if (cooldownMs > 0) {
            modelCooldownUntil.set(fallbackModel, Date.now() + cooldownMs);
          }
          console.warn(`DTR parse: ${fallbackModel} daily quota reached; skipping until reset.`);
        }
      }
    }
    if (!interaction) {
      if (lastErr) throw lastErr;
      res.status(429).json({
        error: "Daily free-tier limit reached for document scanning right now. Please try again later, or select a billing-enabled API key in Settings > Secrets to increase your quota."
      });
      return;
    }
    const jsonText = "output_text" in interaction && typeof interaction.output_text === "string" ? interaction.output_text.trim() : "";
    if (!jsonText) {
      res.status(502).json({
        error: "The parser returned an empty response for this document."
      });
      return;
    }
    const cleanedJsonText = jsonText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    const parsed = JSON.parse(cleanedJsonText);
    const rawRecords = Array.isArray(parsed.records) ? parsed.records : [];
    const recordIndexByKey = /* @__PURE__ */ new Map();
    const dedupedRecords = [];
    for (let idx = 0; idx < rawRecords.length; idx++) {
      const rec = rawRecords[idx];
      const entries = [];
      const seenDays = /* @__PURE__ */ new Set();
      for (const line of Array.isArray(rec.rows) ? rec.rows : []) {
        const entry = parseCompactRowLine(line);
        if (!entry || seenDays.has(entry.day)) continue;
        seenDays.add(entry.day);
        entries.push(entry);
      }
      entries.sort((a, b) => a.day - b.day);
      const normName = String(rec.employeeName || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Z0-9]/g, "");
      if (!normName && entries.length === 0) continue;
      const recMonth = Number.isInteger(rec.month) && rec.month >= 1 && rec.month <= 12 ? rec.month : defaultMonth;
      const recYear = Number.isInteger(rec.year) && rec.year >= 2e3 && rec.year <= 2100 ? rec.year : defaultYear;
      const key = normName ? `${normName}_${recMonth}_${recYear}` : `unnamed_${idx}`;
      const existingIdx = recordIndexByKey.get(key);
      if (existingIdx !== void 0) {
        const target = dedupedRecords[existingIdx];
        const existingDays = new Set(target.entries.map((e) => e.day));
        const newEntries = entries.filter((e) => !existingDays.has(e.day));
        const overlapCount = entries.length - newEntries.length;
        if (newEntries.length > 0 && overlapCount < entries.length * 0.7) {
          target.entries = [...target.entries, ...newEntries].sort((a, b) => a.day - b.day);
          if (!target.empNo && rec.empNo) target.empNo = String(rec.empNo).trim();
        }
        continue;
      }
      recordIndexByKey.set(key, dedupedRecords.length);
      const cleanedEmployeeName = String(rec.employeeName || "").replace(/\(\s*\d{1,8}\s*\)/g, "").replace(/\s+/g, " ").trim();
      dedupedRecords.push({
        employeeName: cleanedEmployeeName,
        empNo: String(rec.empNo || "").trim(),
        month: recMonth,
        year: recYear,
        note: String(rec.note || "").trim(),
        entries
      });
    }
    setCachedDtr(cacheKey, dedupedRecords);
    res.json({
      fileName: safeFileName,
      records: dedupedRecords
    });
  } catch (err) {
    const status = typeof err === "object" && err !== null && "status" in err ? Number(err.status) : 500;
    const message = err instanceof Error ? err.message : "Failed to parse DTR document.";
    if (status === 429 || /rate limit|resource_exhausted|quota/i.test(message)) {
      const isDaily = isDailyQuotaMessage(message);
      console.warn(`DTR parse rate-limited (HTTP 429, daily=${isDaily}).`);
      res.status(429).json({
        error: isDaily ? "Daily free-tier limit reached for document scanning right now. Please try again later, or select a billing-enabled API key in Settings > Secrets to increase your quota." : "Rate limit reached while reading PDFs. Wait a moment and try again."
      });
      return;
    }
    console.error("Error parsing DTR PDF:", message);
    if (status === 403 || status === 400 && /api[_ ]?key/i.test(message)) {
      res.status(status).json({
        error: "API key error while reading the PDF. Please check your key in Settings > Secrets."
      });
      return;
    }
    if (/unusable|unexpected http client error|fetch failed|econnreset|etimedout|socket hang up|terminated/i.test(message)) {
      res.status(503).json({
        error: "Temporary connection error while scanning this DTR. Please re-upload the skipped file."
      });
      return;
    }
    res.status(500).json({ error: message });
  }
});
var getSchoolHeaderInfo = async () => {
  try {
    const state = await loadAllSqliteState();
    const s3 = state.settings || {};
    return {
      schoolName: String(s3.schoolName || ""),
      regionDivision: String(s3.regionDivision || ""),
      divisionHeaderLine: String(s3.divisionHeaderLine || ""),
      districtName: String(s3.districtName || ""),
      schoolAddress: String(s3.schoolAddress || ""),
      schoolMotto: String(s3.schoolMotto || ""),
      schoolEmail: String(s3.schoolEmail || ""),
      schoolPhone: String(s3.schoolPhone || ""),
      schoolFacebook: String(s3.schoolFacebook || ""),
      schoolLogoDataUrl: String(s3.schoolLogoDataUrl || ""),
      hrmoName: String(s3.hrmoName || ""),
      hrmoTitle: String(s3.hrmoTitle || ""),
      certifiedByName: String(s3.certifiedByName || ""),
      approvedByName: String(s3.approvedByName || ""),
      approvedByTitle: String(s3.approvedByTitle || "")
    };
  } catch {
    return {
      schoolName: "",
      regionDivision: "",
      divisionHeaderLine: "",
      districtName: "",
      schoolAddress: "",
      schoolMotto: "",
      schoolEmail: "",
      schoolPhone: "",
      schoolFacebook: "",
      schoolLogoDataUrl: "",
      hrmoName: "",
      hrmoTitle: "",
      certifiedByName: "",
      approvedByName: "",
      approvedByTitle: ""
    };
  }
};
app.use("/api/hr/sync", createHrSyncRouter(requireAdminAuth, largeJsonParser));
app.use("/api/hr", createHrRouter(requireAdminAuth, largeJsonParser, revokeEmployeeSessions));
app.use("/api/employee", createEmployeeRouter(largeJsonParser, getSchoolHeaderInfo));
app.use("/api/school-head", createSchoolHeadRouter(ADMIN_AUTH_DIR, getSchoolHeaderInfo));
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});
app.use(
  (err, req, res, next) => {
    if (!req.path.startsWith("/api")) {
      next(err);
      return;
    }
    if (err?.type === "entity.too.large" || err?.status === 413) {
      res.status(413).json({
        error: "Uploaded file is too large. Please upload a smaller PDF or image (under ~20 MB)."
      });
      return;
    }
    if (err?.type === "entity.parse.failed") {
      res.status(400).json({ error: "Invalid request payload." });
      return;
    }
    const statusCode = err?.status && err.status >= 400 ? err.status : 500;
    res.status(statusCode).json({
      error: statusCode >= 500 ? "Unexpected server error." : err?.message || "Request failed."
    });
  }
);
async function startServer() {
  if (process.env.PRG_REQUIRE_DESKTOP_GATE === "1" && !process.versions.electron) {
    throw new Error("Desktop server must be launched by the licensed Payroll Reports Generator runtime.");
  }
  await initSqliteStore(ADMIN_AUTH_DIR);
  const hasBuiltDist = fs4.existsSync(path4.join(distDir, "index.html"));
  const serveStatic = isProduction || process.env.NODE_ENV !== "development" && hasBuiltDist && path4.basename(currentFile) === "server.js";
  if (!serveStatic) {
    const { createServer: createViteServer } = await import("vite");
    const enableHmr = process.env.ENABLE_HMR === "true" && process.env.DISABLE_HMR !== "true";
    const vite = await createViteServer({
      plugins: enableHmr ? [] : [
        {
          name: "disable-vite-client-ws",
          enforce: "post",
          transform(code, id) {
            const cleanId = id.split("?")[0].replace(/\\/g, "/");
            if (cleanId.endsWith("/vite/dist/client/client.mjs")) {
              return {
                code: code.replace(
                  /transport\.connect\(createHMRHandler\(handleMessage\)\);?/g,
                  "/* HMR WebSocket disabled */"
                ).replace(
                  /else\s+throw\s+new\s+SendBeforeConnectError\("send was called before connect"\);?/g,
                  "else return;"
                ),
                map: null
              };
            }
            if (cleanId.includes("pwa-entry-point-loaded")) {
              return {
                code: code.replace(
                  /import\.meta\.hot\.send\([^)]*\);?/g,
                  "/* dev SW HMR message skipped while HMR is disabled */"
                ),
                map: null
              };
            }
            return null;
          }
        }
      ],
      server: {
        middlewareMode: true,
        hmr: enableHmr,
        ws: enableHmr ? void 0 : false,
        watch: enableHmr ? {} : null
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express5.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(".mjs")) {
            res.setHeader("Content-Type", "application/javascript; charset=utf-8");
          }
        }
      })
    );
    app.get("*", (_req, res) => {
      const indexHtml = path4.join(distDir, "index.html");
      fs4.readFile(indexHtml, "utf8", (err, html) => {
        if (err) {
          if (err.code === "ENOENT") {
            res.status(404).send("Build output not found. Run npm run build first.");
            return;
          }
          console.error("Failed to read index.html:", err);
          res.status(500).send("Unable to read application entry page.");
          return;
        }
        res.status(200).setHeader("Content-Type", "text/html; charset=utf-8");
        res.send(html);
      });
    });
  }
  app.listen(PORT, HOST, () => {
    console.log(`Payroll Reports Generator server listening on http://${HOST}:${PORT}`);
  });
  if (HOST === "127.0.0.1") {
    try {
      const ipv6LoopbackServer = http.createServer(app);
      ipv6LoopbackServer.on("error", () => {
      });
      ipv6LoopbackServer.listen(PORT, "::1");
    } catch {
    }
  }
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
