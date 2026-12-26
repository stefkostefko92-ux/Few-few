import { parentPort, workerData } from 'node:worker_threads';
import { scanPdf } from './pdf-scan.js';

/** Нишката за един качен PDF (pdf-runner.ts): без база, без мрежа, без настройките на сървъра. */
const { file, code } = workerData as { file: Uint8Array; code: string | null };
parentPort!.postMessage(scanPdf(Buffer.from(file.buffer, file.byteOffset, file.byteLength), code));
