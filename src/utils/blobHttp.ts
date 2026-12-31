import type { Response } from 'express';
import fs from 'fs';
import { resolveBlobDownloadTarget } from '../../serverSqlite.ts';
import { sanitizeUploadFileName } from './hrRules.ts';

export function sendStoredFileResponse(
  res: Response,
  params: {
    storedRef: string;
    fileName: string;
    mimeType?: string;
    inline?: boolean;
    notFoundMessage?: string;
    validateDataUrl: (dataUrl: string) => {
      ok: boolean;
      mimeType: string;
    };
  }
): void {
  const target = resolveBlobDownloadTarget(params.storedRef, params.mimeType);
  if (!target) {
    res.status(404).json({ error: params.notFoundMessage || 'Attachment file not found.' });
    return;
  }

  const safeName = sanitizeUploadFileName(params.fileName || 'document');
  const disposition = params.inline ? 'inline' : 'attachment';

  if (target.kind === 'file') {
    let fileStat: fs.Stats;
    try {
      fileStat = fs.statSync(target.filePath);
    } catch {
      res.status(404).json({ error: params.notFoundMessage || 'Attachment file not found.' });
      return;
    }
    res.setHeader('Content-Type', target.mimeType || 'application/octet-stream');
    res.setHeader('Content-Length', String(fileStat.size));
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const stream = fs.createReadStream(target.filePath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Unable to read stored attachment file.' });
      } else {
        res.destroy();
      }
    });
    res.on('close', () => {
      stream.destroy();
    });
    stream.pipe(res);
    return;
  }

  const check = params.validateDataUrl(target.dataUrl);
  if (!check.ok) {
    res.status(422).json({ error: 'Stored file format is invalid.' });
    return;
  }
  const commaIdx = target.dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? target.dataUrl.slice(commaIdx + 1) : '';
  const buffer = Buffer.from(b64, 'base64');
  res.setHeader('Content-Type', check.mimeType || target.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(buffer);
}
