import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createWorker, type Worker } from 'tesseract.js';
import type { ParsedDtrRecordFromApi } from '../types/dtr';
import { extractRecordFromLines } from './offlineDtrPdfParser';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
  import.meta.url
).href;

const MAX_OCR_PAGES = 6;
const MAX_CANVAS_DIMENSION = 2200;
const WORKER_IDLE_TIMEOUT_MS = 60_000;

let sharedWorkerPromise: Promise<Worker> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let ocrQueue: Promise<unknown> = Promise.resolve();

function scheduleWorkerCleanup() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (sharedWorkerPromise) {
      const p = sharedWorkerPromise;
      sharedWorkerPromise = null;
      void p.then((w) => w.terminate()).catch(() => {});
    }
  }, WORKER_IDLE_TIMEOUT_MS);
}

async function getOcrWorker(): Promise<Worker> {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  if (!sharedWorkerPromise) {
    sharedWorkerPromise = (async () => {
      const worker = await createWorker('eng');
      await worker.setParameters({
        preserve_interword_spaces: '1',
      });
      return worker;
    })().catch((err) => {
      sharedWorkerPromise = null;
      throw err;
    });
  }
  return sharedWorkerPromise;
}

/**
 * Serializes OCR calls onto a single WASM worker to avoid exhausting RAM
 * when schools drop 40+ scanned Form 48 PDFs at once.
 */
function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = ocrQueue.then(fn, fn);
  ocrQueue = next.catch(() => {});
  return next;
}

function boostCanvasContrast(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  try {
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      // Gentle linear contrast boost keeps faint thermal/ink timestamps sharp
      const stretched = Math.max(0, Math.min(255, (gray - 128) * 1.45 + 140));
      d[i] = stretched;
      d[i + 1] = stretched;
      d[i + 2] = stretched;
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Ignore if canvas pixel access is unavailable
  }
}

async function renderImageToCanvas(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Could not decode image ${file.name}`));
      el.src = url;
    });
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const scale = Math.min(2, MAX_CANVAS_DIMENSION / Math.max(srcW, srcH, 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(srcW * scale));
    canvas.height = Math.max(1, Math.round(srcH * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable for OCR');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    boostCanvasContrast(canvas);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function cropCanvasHalf(
  src: HTMLCanvasElement,
  side: 'left' | 'right'
): HTMLCanvasElement {
  const halfW = Math.floor(src.width / 2);
  const out = document.createElement('canvas');
  out.width = side === 'left' ? halfW : src.width - halfW;
  out.height = src.height;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(
      src,
      side === 'left' ? 0 : halfW,
      0,
      out.width,
      src.height,
      0,
      0,
      out.width,
      src.height
    );
  }
  return out;
}

function cleanOcrTextLines(rawText: string): string[] {
  return rawText
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/[|¦]/g, ' ')
        // Common OCR digit-confusion fixes inside HH:MM tokens
        .replace(/\b([0-2]?[0-9OoIl])[;:.]([0-5OoIl][0-9OoIl])\b/g, (_m, h, mm) => {
          const cleanH = String(h).replace(/[Oo]/g, '0').replace(/[Il]/g, '1');
          const cleanM = String(mm).replace(/[Oo]/g, '0').replace(/[Il]/g, '1');
          return `${cleanH}:${cleanM}`;
        })
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean);
}

async function ocrCanvasToRecord(
  worker: Worker,
  canvas: HTMLCanvasElement,
  defaultMonth: number,
  defaultYear: number,
  fileName: string
): Promise<ParsedDtrRecordFromApi | null> {
  const {
    data: { text },
  } = await worker.recognize(canvas);
  const lines = cleanOcrTextLines(text || '');
  let rec = extractRecordFromLines(lines, defaultMonth, defaultYear, fileName);

  // Many DepEd Form 48 PDFs place two identical copies side-by-side on one sheet.
  // If full-page OCR yielded few rows on a landscape/wide scan, try the left half alone.
  if ((!rec || rec.entries.length < 4) && canvas.width >= canvas.height * 0.85) {
    const leftCanvas = cropCanvasHalf(canvas, 'left');
    const leftResult = await worker.recognize(leftCanvas);
    const leftLines = cleanOcrTextLines(leftResult.data.text || '');
    const leftRec = extractRecordFromLines(leftLines, defaultMonth, defaultYear, fileName);
    if (leftRec && (!rec || leftRec.entries.length > rec.entries.length)) {
      rec = leftRec;
    }
  }

  if (rec) {
    rec.note = 'Parsed via built-in OCR';
  }
  return rec;
}

export async function parseDtrFileWithLocalOcr(
  file: File,
  defaultMonth: number,
  defaultYear: number
): Promise<ParsedDtrRecordFromApi[]> {
  return runSerialized(async () => {
    const worker = await getOcrWorker();
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const records: ParsedDtrRecordFromApi[] = [];

    try {
      if (!isPdf) {
        const canvas = await renderImageToCanvas(file);
        const rec = await ocrCanvasToRecord(
          worker,
          canvas,
          defaultMonth,
          defaultYear,
          file.name
        );
        if (rec) records.push(rec);
        return records;
      }

      const buffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
      const pagesToRead = Math.min(pdf.numPages, MAX_OCR_PAGES);

      for (let p = 1; p <= pagesToRead; p++) {
        const page = await pdf.getPage(p);
        const baseViewport = page.getViewport({ scale: 1 });
        const maxSide = Math.max(baseViewport.width, baseViewport.height, 1);
        const scale = Math.min(2.2, MAX_CANVAS_DIMENSION / maxSide);
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        boostCanvasContrast(canvas);

        const rec = await ocrCanvasToRecord(
          worker,
          canvas,
          defaultMonth,
          defaultYear,
          file.name
        );
        if (rec) records.push(rec);
      }
      return records;
    } finally {
      scheduleWorkerCleanup();
    }
  });
}
