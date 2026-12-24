// Заглавия, описания и структурирани данни за услугите и местния бизнес —
// чиста логика (без база). Одит от 22.12.2026: 52 такива страници бяха почти
// празни, с описания като „Фризьорски услуги.“, а НОИ Кюстендил се обявяваше
// с адрес в Бобов дол.
import { parseHours } from "@/lib/hours";
import { plainText } from "@/lib/markdown";
import { formatPhoneBg, isDialablePhone, splitPhones } from "@/lib/phone";
import { SITE } from "@/lib/site";

export type DirectoryRecord = {
  name: string;
  description?: string;
  address?: string;
  phone?: string;
  hours?: string;
};

const HOME = SITE.geo.city;
const TITLE_MAX = 60;
const DESCRIPTION_MAX = 155;

/** Таксиметрова фирма — не „данъци и такси“ (множествено число на „такса“). */
export const isTaxi = (name: string) => /такси/i.test(name) && !/данъ|такса|такси и|и такси/i.test(name);

/** Първият верен номер, за показване; "" ако няма („000 000 000“, липсва). */
export function displayPhone(phone?: string): string {
  const p = phone ? splitPhones(phone).find(isDialablePhone) : undefined;
  return p ? formatPhoneBg(p) : "";
}

// „гр. Дупница“, „гр.Дупница“, „град Сапарева баня“, „гр. Бобов дол“.
const CITY_RX = /(?:^|[\s,(])(?:гр\.\s*|(?:гр|град)\s+)(\p{Lu}\p{L}+(?:\s+(?:дол|баня|\p{Lu}\p{L}+))?)/u;
const NEARBY = ["Кюстендил", "Дупница", "София", "Перник", "Благоевград", "Рила", "Сапарева баня", "Радомир", "Невестино"];

/**
 * Населеното място по адреса, иначе по името. null = национална линия без
 * адрес (112, БДЖ) — тогава в схемата не слагаме адрес, вместо да измисляме.
 */
export function localityOf(r: DirectoryRecord): { city: string; home: boolean } | null {
  const address = r.address?.trim() ?? "";
  const m = CITY_RX.exec(address);
  if (m) return { city: m[1], home: m[1] === HOME };
  // Без „гр.“: само познат град наблизо като отделна част от адреса — не „ул. Софийска“.
  const known = address.split(",").map((x) => x.trim()).find((x) => NEARBY.includes(x));
  if (known) return { city: known, home: false };
  if (address.includes(HOME) || r.name.includes(HOME) || isTaxi(r.name)) return { city: HOME, home: true };
  // Адрес без град — справочникът е местен.
  return address ? { city: HOME, home: true } : null;
}

/** „Буров Такси, Бобов дол“ — градът се добавя само ако липсва и мястото е тук. */
function nameWithCity(r: DirectoryRecord): string {
  const name = r.name.trim();
  const loc = localityOf(r);
  return loc?.home && !name.includes(HOME) ? `${name}, ${HOME}` : name;
}

/** „НОИ — Кюстендил: телефон, адрес“ — до 60 знака, за да не се реже в резултатите. */
export function directoryTitle(r: DirectoryRecord): string {
  const base = nameWithCity(r);
  const sep = base.includes(" — ") ? ": " : " — ";
  const have = [displayPhone(r.phone) && "телефон", r.address?.trim() && "адрес", r.hours?.trim() && "работно време"].filter(Boolean) as string[];
  for (let n = have.length; n > 0; n--) {
    const t = `${base}${sep}${have.slice(0, n).join(", ")}`;
    if (t.length <= TITLE_MAX) return t;
  }
  return base.length <= TITLE_MAX ? base : r.name.trim();
}

/** Отговорът отпред: телефон, адрес и работно време, после какво е мястото. */
export function directoryDescription(r: DirectoryRecord): string {
  const phone = displayPhone(r.phone);
  // „Приемно време: …“ вече си има етикет — не го удвояваме.
  const hours = (r.hours ?? "").trim().replace(/^(?:работно|приемно) време[^:]*:\s*/i, "");
  const facts = [phone && `телефон ${phone}`, r.address?.trim() && `адрес ${r.address.trim()}`, hours && `работно време ${hours}`].filter(Boolean);
  const base = nameWithCity(r);
  let out = facts.length ? `${base}: ${facts[0]}` : `${base}.`;
  for (const f of facts.slice(1)) if (`${out}, ${f}.`.length <= DESCRIPTION_MAX) out += `, ${f}`;
  if (facts.length) out = `${out.replace(/\.$/, "")}.`;
  const tail = [plainText(r.description ?? "", Infinity), `Още телефони и услуги — в справочника „${SITE.name}“.`];
  for (const t of tail) {
    if (!t) continue;
    if (`${out} ${t}`.length <= DESCRIPTION_MAX) out += ` ${t}`;
    else if (out.length < 90) out = plainText(`${out} ${t}`, DESCRIPTION_MAX);
  }
  return out;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export type OpeningHoursLd = { "@type": "OpeningHoursSpecification"; dayOfWeek: string[]; opens: string; closes: string };

/** Работното време като schema.org; null, ако текстът не се разбира уверено. */
export function openingHoursLd(raw?: string): OpeningHoursLd[] | null {
  const parsed = raw ? parseHours(raw) : null;
  if (parsed === null) return null;
  // Седмицата почва от понеделник, както е прието тук.
  const names = (days: Iterable<number>) => [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAYS[d]);
  if (parsed === "always") {
    return [{ "@type": "OpeningHoursSpecification", dayOfWeek: names([0, 1, 2, 3, 4, 5, 6]), opens: "00:00", closes: "23:59" }];
  }
  return parsed.flatMap((g) =>
    g.intervals.map((iv) => ({
      "@type": "OpeningHoursSpecification" as const,
      dayOfWeek: names(g.days),
      opens: hhmm(iv.start),
      closes: hhmm(iv.end),
    })),
  );
}

const SERVICE_BY_NAME: [RegExp, string][] = [
  [/аптека/i, "Pharmacy"],
  [/зъболекар|стоматолог/i, "Dentist"],
  // Без \b — той не работи с кирилица; „Тързийска“ не е РЗИ.
  [/здравна каса|(?:^|[^\p{L}])(?:рзок|рзи)(?!\p{L})/iu, "GovernmentOffice"],
  [/полиция|мвр/i, "PoliceStation"],
  [/детска градина|^дг\s/i, "Preschool"],
  [/читалище|^нч\s|библиотека/i, "Library"],
  [/easypay|изипей/i, "FinancialService"],
];
const SERVICE_BY_CATEGORY: Record<string, string> = {
  ADMIN: "GovernmentOffice",
  SOCIAL: "GovernmentOffice",
  EMERGENCY: "EmergencyService",
  HEALTH: "MedicalClinic",
  EDUCATION: "School",
  UTILITY: "Organization",
  TRANSPORT: "Organization",
  OTHER: "LocalBusiness",
};

/** Типът на услугата по schema.org: първо по името, после по категорията. */
export function serviceSchemaType(category: string, name: string): string {
  if (isTaxi(name)) return "LocalBusiness";
  return SERVICE_BY_NAME.find(([rx]) => rx.test(name))?.[1] ?? SERVICE_BY_CATEGORY[category] ?? "Organization";
}

const BUSINESS_BY_TEXT: [RegExp, string][] = [
  [/банкомат/i, "AutomatedTeller"],
  [/(?:^|\s)банка(?:\s|$)/i, "BankOrCreditUnion"],
  [/аптека/i, "Pharmacy"],
  [/фризьор/i, "HairSalon"],
  [/маникюр/i, "NailSalon"],
  [/бензиностанция/i, "GasStation"],
  [/ресторант/i, "Restaurant"],
  [/супермаркет|хранителни стоки|за месо|market/i, "GroceryStore"],
];

/** Типът на фирмата — само когато името или описанието го казва ясно. */
export function businessSchemaType(category: string, name: string, description = ""): string {
  const hit = (s: string) => BUSINESS_BY_TEXT.find(([rx]) => rx.test(s))?.[1];
  // Описанието важи само за магазините: „производство и търговия с хранителни
  // стоки“ при МАГ ООД не я прави супермаркет.
  return hit(name) ?? (category === "SHOP" ? hit(description) : undefined) ?? "LocalBusiness";
}
