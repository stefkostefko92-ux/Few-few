/**
 * Сигналът „нов или поет сигнал от шофьор“ от потока на живо (SPEC инв. 81) към изскачащия прозорец. Само id —
 * данните се четат през API-то.
 */
type Listener = (reportId: string) => void;
const listeners = new Set<Listener>();

export function onReportSignal(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function emitReportSignal(reportId: string): void {
  for (const fn of listeners) fn(reportId);
}
