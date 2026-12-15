/**
 * Тактът на worker-а: всяка задача има свой срок и своя грешка. Една постоянно падаща задача (напр. правата на
 * диска при триенето на тахографа) не спира следващите (напомнянията за сроковете) и не се пуска на всеки такт —
 * повторът е след `min(срок, retryMs)`.
 */

export interface ScheduledTask {
  name: string;
  /** 0 — на всеки такт. */
  everyMs: number;
  run: () => Promise<void>;
}

interface SchedulerOptions {
  retryMs: number;
  onError: (name: string, e: unknown) => void;
}

export function scheduler(
  tasks: readonly ScheduledTask[],
  opts: SchedulerOptions,
): (now: number) => Promise<void> {
  const next = new Map<string, number>();
  return async (now) => {
    for (const t of tasks) {
      if (now < (next.get(t.name) ?? Number.NEGATIVE_INFINITY)) continue;
      try {
        await t.run();
        next.set(t.name, now + t.everyMs);
      } catch (e) {
        opts.onError(t.name, e);
        next.set(t.name, now + Math.min(t.everyMs, opts.retryMs));
      }
    }
  };
}
