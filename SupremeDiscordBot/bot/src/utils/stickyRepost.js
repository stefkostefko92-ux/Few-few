// bot/src/utils/stickyRepost.js — преизпращане на sticky съобщение с debounce и заключване
// по канал (одит за готовност, 14.12.2026).
//
// Преди: всяко съобщение в канал със sticky → fetch + delete + send + PATCH, без заключване.
// В натоварен канал това е опашка срещу лимита на Discord (5 съобщения / 5 s на канал), а две
// едновременни съобщения четяха един и същ currentMessageId и оставяха дубликат.
// Сега: рояк съобщения → едно преизпращане STICKY_DEBOUNCE_MS след последното; докато тече
// преизпращане, нови съобщения нареждат точно още едно след него. Различни канали са независими.

export const STICKY_DEBOUNCE_MS = 2500;

/** channelId → { timer, running, pending, run } */
const state = new Map();

/** Само за тестове. */
export function _resetStickyRepost() {
  for (const s of state.values()) if (s.timer) clearTimeout(s.timer);
  state.clear();
}

/**
 * @param {string} channelId
 * @param {() => Promise<void>} run  последната версия на преизпращането (ползва се най-новата)
 */
export function scheduleStickyRepost(channelId, run, delayMs = STICKY_DEBOUNCE_MS) {
  let s = state.get(channelId);
  if (!s) { s = { timer: null, running: false, pending: false, run }; state.set(channelId, s); }
  s.run = run;
  if (s.running) { s.pending = true; return; }
  if (s.timer) clearTimeout(s.timer);
  s.timer = setTimeout(async () => {
    s.timer = null;
    s.running = true;
    try {
      await s.run();
    } catch {
      /* не фатално: каналът не бива да остане заключен */
    } finally {
      s.running = false;
      if (s.pending) {
        s.pending = false;
        scheduleStickyRepost(channelId, s.run, delayMs);
      } else if (!s.timer) {
        state.delete(channelId);
      }
    }
  }, delayMs);
}
