/**
 * Покани за игра между приятели. Приемането важи само за покана, която
 * поканващият НАИСТИНА е изпратил (и не е изтекла): иначе всеки приятел
 * можеше да прати INVITE_ACCEPT от твое име и да те сложи на маса 1 срещу 1,
 * дори офлайн — ботът играе мястото ти, а мачът се рейтингува.
 */
export interface InviteStore {
  set(key: string, value: string, mode: "EX", seconds: number): Promise<unknown>;
  getdel(key: string): Promise<string | null>;
}

/** Колко живее изпратената покана (известието при поканения стои дотогава). */
export const INVITE_TTL_SEC = 300;

export const inviteKey = (fromUserId: string, toUserId: string, game: string): string =>
  `invite:${fromUserId}:${toUserId}:${game}`;

export async function rememberInvite(store: InviteStore, from: string, to: string, game: string): Promise<void> {
  await store.set(inviteKey(from, to, game), "1", "EX", INVITE_TTL_SEC);
}

/** Атомарно (GETDEL): една покана се приема веднъж. */
export async function consumeInvite(store: InviteStore, from: string, to: string, game: string): Promise<boolean> {
  return (await store.getdel(inviteKey(from, to, game))) !== null;
}

/**
 * Може ли ръкостискането на сокета да мине. Браузърът винаги праща Origin при
 * WebSocket и при заявка от друг сайт — `cors` на Socket.IO важи само за
 * polling, затова Origin се проверява тук. Без Origin: не-браузър или
 * same-origin GET на polling транспорта.
 */
export function socketOriginAllowed(origin: string | undefined, allowed: readonly string[]): boolean {
  return origin === undefined || allowed.includes(origin);
}
