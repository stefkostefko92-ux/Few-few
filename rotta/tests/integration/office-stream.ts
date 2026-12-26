import { ORIGIN, type Harness } from './harness.js';

/** Потокът на събитията на офиса (SSE, SPEC инв. 47) в интеграционните тестове. */

export interface Stream {
  status: number;
  events: { type: string; data: Record<string, unknown> }[];
  closed: () => boolean;
  close: () => void;
}

export async function openStream(h: Harness, cookie?: string): Promise<Stream> {
  const ac = new AbortController();
  const res = await fetch(`${h.base}/api/v1/events`, {
    headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
    signal: ac.signal,
  });
  const events: Stream['events'] = [];
  let closed = res.status !== 200;
  if (res.status === 200 && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const type = /^event: (.+)$/m.exec(chunk)?.[1];
            const data = /^data: (.+)$/m.exec(chunk)?.[1];
            if (type && data)
              events.push({ type, data: JSON.parse(data) as Record<string, unknown> });
          }
        }
      } catch {
        // abort
      }
      closed = true;
    })();
  } else {
    await res.arrayBuffer().catch(() => undefined);
  }
  return { status: res.status, events, closed: () => closed, close: () => ac.abort() };
}

export async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return cond();
}
