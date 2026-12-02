import { isIP } from 'node:net';
import { z } from 'zod';

/**
 * „Cerca nel gestionale“ — връзката с ERP Ascensori, етап 3, път B (договорът: `erp-ascensori/docs/spec/rilievi.md`).
 * Rilievi пита публичното API на гестионала за импианта с дадена матрикула и отваря новата карта попълнена —
 * през СЪЩАТА връзка като път A (`daGestionale` в routes/schede.ts), значи попълването е един код. Отговорът е
 * чужд вход: схема, таван, подредба по точната матрикула. Чисто, без база и без мрежа (мрежата е в
 * `gestionale-client.ts`).
 */

/** Ключът на публичното API на ERP Ascensori: `ea_live_` + 32 байта в base64url (43 знака). */
const RE_CHIAVE = /^ea_live_[A-Za-z0-9_-]{43}$/;

export const chiaveGestionaleValida = (v: unknown): v is string =>
  typeof v === 'string' && RE_CHIAVE.test(v);

/** Показва се само началото — в настройките и в регистъра; ключът никога. */
export const prefissoChiaveGestionale = (chiave: string): string => `${chiave.slice(0, 16)}…`;

/** Колко импианта се показват за избор (повечето съвпадения — „напиши по-точно“). */
export const MAX_RISULTATI = 10;

const testo = (max: number) => z.string().max(max).nullable().optional();
const numero = z.number().nullable().optional();

const impiantoSchema = z.object({
  id: z.string().min(1).max(64),
  matricola: z.string().min(1).max(80),
  marca: testo(200),
  modello: testo(200),
  anno: numero,
  indirizzo: testo(300),
  portata: numero,
  persone: numero,
  fermate: numero,
  condominio: z
    .object({ nome: z.string().max(300), citta: testo(200) })
    .nullable()
    .optional(),
});
export type ImpiantoGestionale = z.infer<typeof impiantoSchema>;

const rispostaSchema = z.object({
  righe: z.array(impiantoSchema).max(100),
  totale: z.number().int().min(0),
});

/** Отговорът на `GET /api/pubblica/v1/impianti` — или импиантите, или null (чужда форма). */
export function rispostaImpianti(json: unknown): ImpiantoGestionale[] | null {
  const r = rispostaSchema.safeParse(json);
  return r.success ? r.data.righe : null;
}

const norm = (m: string) => m.toUpperCase().replace(/\s+/g, '');

/** Точното съвпадение по матрикула (без главни/малки и интервали) е първо; останалите — в реда на гестионала. */
export function ordinaPerMatricola(
  righe: ImpiantoGestionale[],
  matricola: string,
): ImpiantoGestionale[] {
  const cercata = norm(matricola);
  const esatte = righe.filter((r) => norm(r.matricola) === cercata);
  const altre = righe.filter((r) => norm(r.matricola) !== cercata);
  return [...esatte, ...altre].slice(0, MAX_RISULTATI);
}

/** Само точните съвпадения — с едно новата карта се отваря направо. */
export const esatte = (righe: ImpiantoGestionale[], matricola: string) =>
  righe.filter((r) => norm(r.matricola) === norm(matricola));

const intero = (v: number | null | undefined) =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 ? String(v) : null;

/**
 * Импиантът → връзката на път A с имената на полетата на картата (`fields.ts`). Отрязването и проверката на
 * стойностите остават на `daGestionale` и на формата при запис — тук само се подреждат.
 */
export function linkNuovaSchedaDa(r: ImpiantoGestionale, aziendaId: string): string {
  const q = new URLSearchParams({ azienda: aziendaId, matricola: r.matricola });
  for (const [k, v] of [
    ['indirizzo', r.indirizzo],
    ['marca', r.marca],
  ] as const)
    if (v?.trim()) q.set(k, v.trim());
  for (const [k, v] of [
    ['portataKg', r.portata],
    ['capienzaPersone', r.persone],
    ['fermate', r.fermate],
    ['annoInstallazione', r.anno],
  ] as const) {
    const n = intero(v);
    if (n) q.set(k, n);
  }
  return `/schede/nuova?${q}`;
}

/** IPv4 като число или null. */
function ipv4(ip: string): number | null {
  const p = ip.split('.').map(Number);
  return p.length === 4 && p.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
    ? ((p[0]! << 24) | (p[1]! << 16) | (p[2]! << 8) | p[3]!) >>> 0
    : null;
}

const in4 = (n: number, base: string, bits: number) => {
  const b = ipv4(base)!;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (n & mask) === (b & mask);
};

const PRIVATI_V4: Array<[string, number]> = [
  ['0.0.0.0', 8], // „този“ хост
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // CGNAT
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local — метаданните на облака
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // запазени и broadcast
];

/**
 * Може ли сървърът на Rilievi да се свърже с този адрес. Адресът на гестионала го пише администраторът на
 * фирмата — без тази проверка порталът би станал път към собствената си мрежа (SSRF): базата, метаданните на
 * облака, услугите на 127.0.0.1. Проверява се ВСЕКИ разрешен адрес при свързването (`gestionale-client.ts`),
 * не името — иначе DNS, който сменя отговора между проверката и връзката, минава.
 */
export function indirizzoConsentito(ip: string): boolean {
  const tipo = isIP(ip);
  if (tipo === 4) {
    const n = ipv4(ip)!;
    return !PRIVATI_V4.some(([b, bits]) => in4(n, b, bits));
  }
  if (tipo !== 6) return false;
  const v = ip.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  if (mapped) return indirizzoConsentito(mapped[1]!);
  if (v === '::' || v === '::1') return false;
  // fc00::/7 (ULA), fe80::/10 (link-local), ff00::/8 (multicast), 64:ff9b::/96 (NAT64 към IPv4 — неизвестно къде).
  return !/^(f[cd]|fe[89ab]|ff|64:ff9b:)/.test(v);
}
