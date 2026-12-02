import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';

export const MAX_PDF_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PDF_SIZE_BYTES,
    files: 1,
  },
  fileFilter(_req, file, callback) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const isPdfMime =
      file.mimetype === 'application/pdf' ||
      file.mimetype === 'application/x-pdf';
    if (ext !== '.pdf' && !isPdfMime) {
      callback(new Error('Only PDF (.pdf) files are allowed.'));
      return;
    }
    callback(null, true);
  },
}).single('file');

export function handlePdfUploadMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  upload(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({
          error: 'PDF file exceeds the 15 MB size limit.',
        });
        return;
      }
      res.status(400).json({ error: `Upload error: ${err.message}` });
      return;
    }

    const message =
      err instanceof Error ? err.message : 'Invalid file upload.';
    res.status(400).json({ error: message });
  });
}
