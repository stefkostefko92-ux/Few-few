// bot/src/utils/messageDedupe.js
// И3: едно съобщение се обработва ВЕДНЪЖ за неидемпотентни ефекти (counting),
// дори когато главният и white-label ботът са в един сървър.
//
// ЗАЩО: event модулите се закачат и на главния клиент (index.js), и на всеки
// white-label клиент (services/clientManager.js) без филтър по guild. И двата
// клиента са в ЕДИН процес и ползват ЕДИН екземпляр на този модул — затова
// проста карта с TTL е достатъчна. Първият, който „заяви“ id-то, обработва;
// вторият получава false. Без това второто извикване виждаше expected=6 за
// същото „5“, нулираше броенето и публично обвиняваше невинния член.
const TTL_MS = 60_000;
const MAX_ENTRIES = 5000;
const seen = new Map(); // key → expiresAt

/** true ако това е ПЪРВОТО виждане на ключа в рамките на TTL (и го заявява). */
export function firstSeen(key, now = Date.now()) {
  if (seen.size > 0) {
    // Метене на изтеклите — картата е малка (само съобщения в counting канал).
    for (const [k, exp] of seen) { if (exp <= now) seen.delete(k); else break; }
  }
  const exp = seen.get(key);
  if (exp !== undefined && exp > now) return false;
  if (seen.size >= MAX_ENTRIES) seen.delete(seen.keys().next().value); // най-старото
  seen.set(key, now + TTL_MS);
  return true;
}

// ─── Събития, които могат да се повторят наистина ───────────────────────────
// Влизане и излизане от гласов канал два пъти за минута са ДВЕ събития, а при два наши бота в сървъра
// идват четири пъти. Затова се брои по клиент: n-тото от единия е копие, щом другият вече е видял n.
// Единият може да е пропуснал събития (рестарт, без право). Тогава броят му изостава и новите събития
// изглеждаха като копия. Затова копие е само онова, което водещият е видял току-що.
const byClient = new Map(); // key → { counts: Map(clientId → n), at: Map(clientId → ms), expiresAt }
const SAME_EVENT_MS = 10_000;

/** true ако събитието още не е обработено през друг наш бот (3.19.0, Д18.16). */
export function firstSeenBy(key, clientId, now = Date.now()) {
  for (const [k, e] of byClient) { if (e.expiresAt <= now) byClient.delete(k); else break; }
  const entry = byClient.get(key) || { counts: new Map(), at: new Map() };
  let n = (entry.counts.get(clientId) || 0) + 1;
  const most = Math.max(0, ...entry.counts.values());
  const justSeen = [...entry.counts].some(([id, c]) => id !== clientId && c >= n && now - entry.at.get(id) <= SAME_EVENT_MS);
  if (n <= most && !justSeen) n = most + 1;
  entry.counts.set(clientId, n);
  entry.at.set(clientId, now);
  entry.expiresAt = now + TTL_MS;
  byClient.delete(key); // най-новото отзад — метенето спира на първото живо
  if (byClient.size >= MAX_ENTRIES) byClient.delete(byClient.keys().next().value);
  byClient.set(key, entry);
  return n > most;
}

/** Само за тестове. */
export const __test = { seen, TTL_MS, MAX_ENTRIES };
