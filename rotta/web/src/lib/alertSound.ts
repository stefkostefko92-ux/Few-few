import { useEffect, useRef } from 'react';

/**
 * Звукът и известието на работния плот при сигнал от шофьор (SPEC инв. 81). Звукът е синтезиран (без файл);
 * браузър, който спира звука до първото щракване в страницата, остава тих — прозорецът се вижда и така.
 */
let ctx: AudioContext | null = null;

export async function playAlert(): Promise<void> {
  try {
    if (typeof AudioContext === 'undefined') return;
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') await ctx.resume();
    const t0 = ctx.currentTime;
    [880, 660].forEach((hz, i) => {
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = hz;
      const start = t0 + i * 0.22;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.21);
    });
  } catch {
    // Без звук: прозорецът стига.
  }
}

/** Известие само ако потребителят го е разрешил и разделът не се вижда; без имена — само видът. */
export function notifyDesktop(title: string, body: string, tag: string): void {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    if (document.visibilityState === 'visible') return;
    const n = new Notification(title, { body, tag });
    n.onclick = () => window.focus();
  } catch {
    // Браузърът отказа — прозорецът в страницата остава.
  }
}

/**
 * Звъни само един раздел: този, който държи заключването `rotta-report-sound` (Web Locks). Без Web Locks всеки
 * раздел звъни сам.
 */
export function useSoundLeader(enabled: boolean): () => boolean {
  const leader = useRef(false);
  useEffect(() => {
    if (!enabled) return;
    const locks = 'locks' in navigator ? navigator.locks : undefined;
    if (!locks) {
      leader.current = true;
      return () => {
        leader.current = false;
      };
    }
    const abort = new AbortController();
    let release: () => void = () => undefined;
    locks
      .request(
        'rotta-report-sound',
        { signal: abort.signal },
        () =>
          new Promise<void>((resolve) => {
            leader.current = true;
            release = resolve;
          }),
      )
      .catch(() => undefined);
    return () => {
      abort.abort();
      leader.current = false;
      release();
    };
  }, [enabled]);
  return () => leader.current;
}
