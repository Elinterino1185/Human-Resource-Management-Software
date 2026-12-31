import { createWorker, PSM, type Worker } from 'tesseract.js';
import { ensurePdfJsReady, pdfjsLib } from './pdfjsSetup';
import type { ParsedDtrRecordFromApi } from '../types/dtr';
import {
  cleanOcrTextLines,
  extractRecordFromLines,
} from './offlineDtrPdfParser';

const MAX_OCR_PAGES = 6;
const MAX_CANVAS_DIMENSION = 2400;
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
        // Treat structured Form 48 tables as a uniform block read straight left-to-right
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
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
 * Serializes OCR calls onto a single WASM worker so RAM stays flat
 * even when dropping 40+ scanned Form 48 PDFs at once.
 */
function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = ocrQueue.then(fn, fn);
  ocrQueue = next.catch(() => {});
  return next;
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Gentle grayscale percentile stretch preserves thin ink digits on scanned DTRs
 * instead of clipping faint strokes to pure white.
 */
function normalizeCanvasForOcr(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  try {
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imgData.data;
    const hist = new Uint32Array(256);
    const totalPixels = Math.floor(d.length / 4);
    for (let i = 0; i < d.length; i += 4) {
      const gray = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      hist[gray] += 1;
    }

    const lowTarget = Math.floor(totalPixels * 0.015);
    const highTarget = Math.floor(totalPixels * 0.90);
    let acc = 0;
    let low = 0;
    let high = 255;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= lowTarget) {
        low = v;
        break;
      }
    }
    acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= highTarget) {
        high = v;
        break;
      }
    }

    const range = Math.max(40, high - low);
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const stretched = Math.max(0, Math.min(255, ((gray - low) * 255) / range));
      d[i] = stretched;
      d[i + 1] = stretched;
      d[i + 2] = stretched;
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Ignore if canvas pixel access is unavailable
  }
}

/**
 * Detects a vertical white gutter in the central band [42%, 58%] of a page,
 * which indicates two side-by-side DepEd Form 48 copies printed on one sheet.
 * Cropping the left copy alone doubles effective DPI AND roughly doubles OCR speed.
 */
function detectTwoUpVerticalGutterX(canvas: HTMLCanvasElement): number | null {
  if (canvas.width < canvas.height * 0.85) return null;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  try {
    const startX = Math.floor(canvas.width * 0.42);
    const endX = Math.floor(canvas.width * 0.58);
    const sampleYStart = Math.floor(canvas.height * 0.15);
    const sampleHeight = Math.floor(canvas.height * 0.7);
    const bandW = endX - startX;
    if (bandW <= 8 || sampleHeight <= 40) return null;

    const data = ctx.getImageData(startX, sampleYStart, bandW, sampleHeight).data;
    // Measure average darkness per column inside the middle band
    const colDark = new Float32Array(bandW);
    for (let y = 0; y < sampleHeight; y += 2) {
      const rowOffset = y * bandW * 4;
      for (let x = 0; x < bandW; x++) {
        const idx = rowOffset + x * 4;
        const lum = data[idx];
        if (lum < 215) colDark[x] += 1;
      }
    }

    const sampleRows = Math.ceil(sampleHeight / 2);
    // Find the cleanest near-empty vertical strip at least 1.5% of page width wide
    const minStripWidth = Math.max(6, Math.floor(canvas.width * 0.015));
    let bestLen = 0;
    let bestCenter = -1;
    let runStart = -1;
    for (let x = 0; x < bandW; x++) {
      const darkRatio = colDark[x] / sampleRows;
      if (darkRatio < 0.025) {
        if (runStart < 0) runStart = x;
      } else if (runStart >= 0) {
        const len = x - runStart;
        if (len > bestLen) {
          bestLen = len;
          bestCenter = runStart + Math.floor(len / 2);
        }
        runStart = -1;
      }
    }
    if (runStart >= 0) {
      const len = bandW - runStart;
      if (len > bestLen) {
        bestLen = len;
        bestCenter = runStart + Math.floor(len / 2);
      }
    }

    if (bestLen >= minStripWidth && bestCenter >= 0) {
      return startX + bestCenter;
    }
    return null;
  } catch {
    return null;
  }
}

function cropCanvasLeft(src: HTMLCanvasElement, splitX: number): HTMLCanvasElement {
  const outW = Math.max(1, Math.min(src.width, Math.floor(splitX)));
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = src.height;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, 0, 0, outW, src.height, 0, 0, outW, src.height);
  }
  return out;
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
    normalizeCanvasForOcr(canvas);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function looksLikeDoubledTwoUpText(rawText: string): boolean {
  const lines = rawText.split(/\r?\n/);
  for (const line of lines) {
    const tokens = line
      .toUpperCase()
      .replace(/[^A-Z\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 4);
    if (tokens.length >= 4 && tokens.length % 2 === 0) {
      const half = tokens.length / 2;
      if (tokens[0] === tokens[half] && tokens[1] === tokens[half + 1]) {
        return true;
      }
    }
  }
  return false;
}

async function ocrCanvasToRecord(
  worker: Worker,
  canvas: HTMLCanvasElement,
  defaultMonth: number,
  defaultYear: number,
  fileName: string
): Promise<ParsedDtrRecordFromApi | null> {
  const gutterX = detectTwoUpVerticalGutterX(canvas);
  if (gutterX !== null) {
    const leftCanvas = cropCanvasLeft(canvas, gutterX);
    try {
      const leftResult = await worker.recognize(leftCanvas);
      const leftLines = cleanOcrTextLines(leftResult.data.text || '');
      const leftRec = extractRecordFromLines(
        leftLines,
        defaultMonth,
        defaultYear,
        fileName
      );
      if (leftRec && leftRec.entries.length >= 5) {
        leftRec.note = 'Parsed via built-in OCR (left Form 48 copy)';
        return leftRec;
      }
    } finally {
      releaseCanvas(leftCanvas);
    }
  }

  const {
    data: { text },
  } = await worker.recognize(canvas);
  const fullText = text || '';
  const lines = cleanOcrTextLines(fullText);
  let rec = extractRecordFromLines(lines, defaultMonth, defaultYear, fileName);

  // If no bright center gutter was found (e.g. faint center fold line) yet OCR read
  // two identical names side-by-side, crop strictly down the center and re-read the left card.
  if (
    gutterX === null &&
    canvas.width >= canvas.height * 0.85 &&
    looksLikeDoubledTwoUpText(fullText)
  ) {
    const leftCanvas = cropCanvasLeft(canvas, Math.floor(canvas.width / 2));
    try {
      const leftResult = await worker.recognize(leftCanvas);
      const leftLines = cleanOcrTextLines(leftResult.data.text || '');
      const leftRec = extractRecordFromLines(
        leftLines,
        defaultMonth,
        defaultYear,
        fileName
      );
      if (leftRec && (!rec || leftRec.entries.length >= rec.entries.length)) {
        leftRec.note = 'Parsed via built-in OCR (left Form 48 copy)';
        return leftRec;
      }
    } finally {
      releaseCanvas(leftCanvas);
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
        try {
          const rec = await ocrCanvasToRecord(
            worker,
            canvas,
            defaultMonth,
            defaultYear,
            file.name
          );
          if (rec) records.push(rec);
        } finally {
          releaseCanvas(canvas);
        }
        return records;
      }

      await ensurePdfJsReady();
      const buffer = await file.arrayBuffer();
      const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
      const pdf = await loadingTask.promise;
      try {
        const pagesToRead = Math.min(pdf.numPages, MAX_OCR_PAGES);
        for (let p = 1; p <= pagesToRead; p++) {
          const page = await pdf.getPage(p);
          const baseViewport = page.getViewport({ scale: 1 });
          const maxSide = Math.max(baseViewport.width, baseViewport.height, 1);
          const scale = Math.min(2.6, MAX_CANVAS_DIMENSION / maxSide);
          const viewport = page.getViewport({ scale });

          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(viewport.width));
          canvas.height = Math.max(1, Math.round(viewport.height));
          try {
            const ctx = canvas.getContext('2d');
            if (!ctx) continue;

            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: ctx, viewport, canvas }).promise;
            normalizeCanvasForOcr(canvas);

            const rec = await ocrCanvasToRecord(
              worker,
              canvas,
              defaultMonth,
              defaultYear,
              file.name
            );
            if (rec) records.push(rec);
          } finally {
            releaseCanvas(canvas);
            try {
              page.cleanup();
            } catch {
              // Ignore cleanup errors
            }
          }
        }
      } finally {
        await loadingTask.destroy().catch(() => {});
      }
      return records;
    } finally {
      scheduleWorkerCleanup();
    }
  });
}
