import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { HttpError } from '../auth/guards.js';
import { safeEqual } from '../crypto.js';
import { LOGO_MAX_BYTES } from '../documents/logo.js';
import { VERIFICATION_FILE_MAX, VERIFICATION_MAX_FILES } from '../verification/files.js';

/**
 * Качването на файлове (multipart, в паметта): логото (до 1 MB), входяща е-фактура и банково извлечение
 * (до 2 MB). csrf() пуска multipart само към разрешените
 * адреси и без да вижда тялото — тук, след разчитането, се проверява токенът (полето `_csrf` е първо във
 * формата). Грешка на качването (твърде голям или повреден файл) е грешка на формата, не 500.
 */
export type UploadStatus = 'ok' | 'tooLarge' | 'bad';
const statuses = new WeakMap<Request, UploadStatus>();

function upload(field: string, maxBytes: number, maxFiles = 1) {
  const instance = multer({
    storage: multer.memoryStorage(),
    // Имената на файловете — UTF-8 (браузърите ги пращат така; по подразбиране busboy чете latin1 и
    // кирилицата се разваля).
    defParamCharset: 'utf8',
    limits: {
      fileSize: maxBytes,
      files: maxFiles,
      fields: 8,
      fieldSize: 4096,
      parts: maxFiles + 8,
    },
  });
  const parse = maxFiles === 1 ? instance.single(field) : instance.array(field, maxFiles);
  return (req: Request, res: Response, next: NextFunction): void => {
    parse(req, res, (error: unknown) => {
      const body: unknown = req.body;
      const token =
        typeof body === 'object' &&
        body !== null &&
        '_csrf' in body &&
        typeof body._csrf === 'string'
          ? body._csrf
          : '';
      if (!req.principal || !safeEqual(token, req.principal.csrfToken)) {
        return next(new HttpError(403, 'CSRF'));
      }
      statuses.set(
        req,
        !error
          ? 'ok'
          : error instanceof multer.MulterError &&
              (error.code === 'LIMIT_FILE_SIZE' || error.code === 'LIMIT_FILE_COUNT')
            ? 'tooLarge'
            : 'bad',
      );
      next();
    });
  };
}

export function logoUpload() {
  return upload('logo', LOGO_MAX_BYTES);
}

/** Входяща е-фактура или банково извлечение (SPEC 54–55): един файл до 2 MB, полето `file`. */
export const DOCUMENT_UPLOAD_MAX_BYTES = 2 * 1024 * 1024;
export function documentUpload() {
  return upload('file', DOCUMENT_UPLOAD_MAX_BYTES);
}

/**
 * Документите за проверка на фирмата (SPEC 102): до 3 файла по 10 MB в полето `files` (общият таван от
 * 11 MB — в src/verification/submit.ts; nginx пуска 12 MB).
 */
export function verificationUpload() {
  return upload('files', VERIFICATION_FILE_MAX, VERIFICATION_MAX_FILES);
}

export function uploadStatus(req: Request): UploadStatus {
  return statuses.get(req) ?? 'bad';
}
