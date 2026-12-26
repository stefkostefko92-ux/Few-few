import { Worker } from 'node:worker_threads';
import { errorMessage, logger } from '../logger.js';
import type { PdfScan } from './pdf-scan.js';

/**
 * Проверката на PDF в отделна нишка с таван на времето и паметта (одитът от 22.12.2026, №1): каквото и да има в
 * качения файл, сървърът отговаря на останалите. Изтекло време, препълнена памет или паднала нишка = нечетим
 * файл, никога пропуск. Едновременно — най-много две нишки (контейнерът е с едно ядро и 512 MB).
 */
const TIMEOUT_MS = 10_000;
const MAX_RUNNING = 2;
const HEAP_MB = 192;
const UNREADABLE: PdfScan = { ok: false, reason: 'unreadablePdf' };

// В `dist` работникът е .js; под tsx (разработка и тестове) се пуска самият .ts — нишката наследява зареждането.
const WORKER = new URL(
  import.meta.url.endsWith('.ts') ? './pdf-worker.ts' : './pdf-worker.js',
  import.meta.url,
);

let running = 0;
const waiting: Array<() => void> = [];

async function acquire(): Promise<void> {
  if (running < MAX_RUNNING) running += 1;
  // Освободилият мястото го предава направо — броячът не се пипа.
  else await new Promise<void>((resolve) => waiting.push(resolve));
}

function release(): void {
  const next = waiting.shift();
  if (next) next();
  else running -= 1;
}

export async function runPdfScan(
  file: Buffer,
  code: string | null,
  options: { timeoutMs?: number; worker?: URL } = {},
): Promise<PdfScan> {
  await acquire();
  try {
    return await scanInWorker(
      file,
      code,
      options.worker ?? WORKER,
      options.timeoutMs ?? TIMEOUT_MS,
    );
  } finally {
    release();
  }
}

function scanInWorker(
  file: Buffer,
  code: string | null,
  script: URL,
  timeoutMs: number,
): Promise<PdfScan> {
  return new Promise((resolve) => {
    // `env: {}` — нишката чете недоверен файл и няма защо да вижда ключовете на сървъра.
    const worker = new Worker(script, {
      workerData: { file, code },
      env: {},
      resourceLimits: { maxOldGenerationSizeMb: HEAP_MB },
    });
    const finish = (result: PdfScan, problem?: string) => {
      clearTimeout(timer);
      worker.removeAllListeners();
      // Прекъсната нишка може още да съобщи грешка — без слушател тя би свалила процеса.
      worker.on('error', () => undefined);
      if (problem) logger.warn({ err: problem, size: file.length }, 'проверката на PDF не завърши');
      void worker.terminate().then(() => resolve(result));
    };
    const timer = setTimeout(() => finish(UNREADABLE, 'изтекло време'), timeoutMs);
    worker.once('message', (result: PdfScan) => finish(result));
    worker.once('error', (error) => finish(UNREADABLE, errorMessage(error)));
    worker.once('exit', () => finish(UNREADABLE, 'нишката спря без отговор'));
  });
}
