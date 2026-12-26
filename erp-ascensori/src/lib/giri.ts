// Обиколки по зони (docs/spec/giri.md) — чистата логика: зона, адрес, ред и
// връзките за маршрута. Без карта и без доставчик: зоната идва от общината,
// а маршрутът се отваря в Maps на телефона на техника.

export interface Visita {
  id: string;
  numero: string;
  data: Date;
  tecnicoId: string | null;
  matricola: string | null;
  /** Общината на импианта (чл. 12 D.P.R. 162/1999). */
  comune: string | null;
  indirizzo: string | null;
  condominio: { indirizzo: string; citta: string; cap: string | null } | null;
}

export const SENZA_ZONA = "Senza zona";

/**
 * Изписване, нормализирано САМО когато е механично (всичко главни или всичко
 * малки): „ MILANO " → „Milano". Смесеното се пази — „Cassano d'Adda" не
 * бива да стане „Cassano D'adda".
 */
function pulito(v: string | null | undefined): string | null {
  const t = (v ?? "").trim().replace(/\s+/g, " ");
  if (!t) return null;
  if (t !== t.toUpperCase() && t !== t.toLowerCase()) return t;
  return t
    .toLowerCase()
    .replace(
      /(^|[\s-])(\p{L})/gu,
      (_, sep: string, c: string) => sep + c.toUpperCase(),
    );
}

/** Т. 2: общината на импианта → градът на кондоминиума → „Senza zona". */
export function zonaDi(v: Visita): string {
  return pulito(v.comune) ?? pulito(v.condominio?.citta) ?? SENZA_ZONA;
}

/** Адресът за маршрута: на импианта с общината, иначе на кондоминиума. */
export function indirizzoCompleto(v: Visita): string | null {
  const proprio = pulito(v.indirizzo);
  if (proprio) {
    const comune = pulito(v.comune);
    // Градът вече е в адреса („Via Torino 8, Milano") — не се добавя втори път.
    return comune && !proprio.toLowerCase().includes(comune.toLowerCase())
      ? `${proprio}, ${comune}`
      : proprio;
  }
  const c = v.condominio;
  if (!c || !c.indirizzo.trim()) return null;
  const luogo = [c.cap?.trim(), pulito(c.citta)].filter(Boolean).join(" ");
  return luogo ? `${c.indirizzo.trim()}, ${luogo}` : c.indirizzo.trim();
}

export interface Zona {
  zona: string;
  visite: Visita[];
  /** Колко чакат техник — това е, което диспечерът разпределя. */
  daAssegnare: number;
}

/**
 * Т. 3: зоните по азбучен ред („Senza zona" накрая), в зоната — по адрес
 * (съседните входове една след друга), после по дата.
 */
export function raggruppaPerZona(visite: readonly Visita[]): Zona[] {
  const gruppi = new Map<string, Zona>();
  for (const v of visite) {
    const nome = zonaDi(v);
    const chiave = nome.toLowerCase();
    const g = gruppi.get(chiave) ?? { zona: nome, visite: [], daAssegnare: 0 };
    g.visite.push(v);
    if (!v.tecnicoId) g.daAssegnare++;
    gruppi.set(chiave, g);
  }
  const confronta = new Intl.Collator("it", {
    sensitivity: "base",
    numeric: true,
  });
  for (const g of gruppi.values())
    g.visite.sort(
      (a, b) =>
        confronta.compare(
          indirizzoCompleto(a) ?? "~",
          indirizzoCompleto(b) ?? "~",
        ) || a.data.getTime() - b.data.getTime(),
    );
  return [...gruppi.values()].sort((a, b) =>
    a.zona === SENZA_ZONA
      ? 1
      : b.zona === SENZA_ZONA
        ? -1
        : confronta.compare(a.zona, b.zona),
  );
}

/** Спирките на една връзка — ограничението на Google Maps (8 + целта). */
export const MAX_TAPPE = 9;

/**
 * Т. 5: връзки към маршрут в Maps, по 9 спирки, в реда на зоната. „|" е
 * разделителят на спирките в адреса на Maps — в самия адрес става „/".
 */
export function percorsiMaps(indirizzi: readonly string[]): string[] {
  const puliti = indirizzi
    .map((i) => i.replace(/\|/g, "/").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const url: string[] = [];
  for (let i = 0; i < puliti.length; i += MAX_TAPPE) {
    const tappe = puliti.slice(i, i + MAX_TAPPE);
    const p = new URLSearchParams({
      api: "1",
      destination: tappe[tappe.length - 1],
    });
    if (tappe.length > 1) p.set("waypoints", tappe.slice(0, -1).join("|"));
    url.push(`https://www.google.com/maps/dir/?${p}`);
  }
  return url;
}
