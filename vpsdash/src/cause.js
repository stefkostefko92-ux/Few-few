// ЗАЩО падна услугата — в самата аларма.
//
// „portfolio-api.service е failed" праща човека по SSH за едно изречение, което
// панелът вече има под ръка. Затова последните редове от журнала вървят с
// алармата. Две уговорки, защото текстът е чужд и напуска машината:
//   · минава през същото чистене като всичко към Discord (тайни, имейли, IP);
//   · medqr — нищо (чл. 9 ОРЗД), а редовете DETAIL/CONTEXT на Postgres носят цели
//     редове от базата и отпадат отвсякъде.
import { run as realRun } from './exec.js';
import { clean } from './discord.js';
import { assertUnit, parseShowKv } from './services.js';

const PRIVATE = /medqr/i;
const ROW_DATA = /^\s*(DETAIL|CONTEXT|STATEMENT|HINT|QUERY|COPY)\b/i;
// Думата на systemd за жизнения цикъл: „тръгна, падна, пак тръгна". Не казва защо.
const LIFECYCLE =
  /^(Started|Starting|Stopped|Stopping|Finished|Reloading|Deactivated|Failed to start) |: (Scheduled restart job|Main process exited|Control process exited|Failed with result|Consumed |Deactivated|Start request repeated)/;
const MAX_LINES = 4;
const MAX_LINE = 220;
const MAX = 600;

const stripTime = (l) => l.replace(/\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d[.\d]*Z?/g, '').trim();

export function pickReason(unit, text) {
  if (PRIVATE.test(unit)) return '';
  const all = String(text || '').split('\n').map((l) => l.trim()).filter((l) => l && !ROW_DATA.test(l));
  const own = all.filter((l) => !LIFECYCLE.test(l));
  // Услугата е мълчала → оставаме с последното, което systemd знае.
  const from = own.length ? own : all.slice(-2);
  const seen = new Set();
  const out = [];
  for (const l of [...from].reverse()) {
    const key = stripTime(l);
    if (seen.has(key)) continue;
    seen.add(key);
    out.unshift(clean(l, MAX_LINE));
    if (out.length === MAX_LINES) break;
  }
  return clean(out.join('\n'), MAX);
}

export async function unitCause(unit, { run = realRun } = {}) {
  try {
    assertUnit(unit);
  } catch {
    return null;
  }
  const [show, log] = await Promise.all([
    run('systemctl', ['show', unit, '-p', 'Result', '-p', 'ExecMainStatus'], { timeout: 6000 }),
    run('journalctl', ['-u', unit, '-n', '60', '-o', 'cat', '--no-pager'], { timeout: 8000 }),
  ]);
  const kv = show.ok ? parseShowKv(show.stdout) : {};
  const head = [
    kv.Result && kv.Result !== 'success' ? `Result=${kv.Result}` : '',
    Number(kv.ExecMainStatus) ? `ExecMainStatus=${kv.ExecMainStatus}` : '',
  ].filter(Boolean).join(' · ');
  const why = log.ok ? pickReason(unit, log.stdout) : '';
  return [head, why].filter(Boolean).join('\n') || null;
}
