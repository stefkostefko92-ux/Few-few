// HMAC подпис на audit редовете: детерминизъм + откриване на манипулация.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  firmaAudit,
  verificaAudit,
  type RigaAudit,
  verificaConRotazione,
  VERSIONE_CORRENTE,
  canonico,
  serializzaStabile,
  firmaAncora,
  verificaAncora,
  dettagliPerFirma,
} from "../audit-hmac";

const CHIAVE = "test-chiave-hmac-abbastanza-lunga-32+";
const riga: RigaAudit = {
  azione: "UPDATE",
  entita: "impianti",
  entitaId: "abc-123",
  dettagli: { prima: { stato: "ATTIVO" }, dopo: { stato: "FERMO" } },
  ip: "203.0.113.5",
  userAgent: "Mozilla/5.0",
  utenteId: "user-1",
  createdAt: new Date("2026-07-25T10:00:00.000Z"),
};

test("подписът е детерминистичен и се верифицира", () => {
  const h1 = firmaAudit(riga, CHIAVE);
  const h2 = firmaAudit(riga, CHIAVE);
  assert.equal(h1, h2);
  assert.equal(verificaAudit(riga, h1, CHIAVE), true);
});

test("промяна на което и да е поле чупи подписа", () => {
  const h = firmaAudit(riga, CHIAVE);
  assert.equal(verificaAudit({ ...riga, azione: "DELETE" }, h, CHIAVE), false);
  assert.equal(verificaAudit({ ...riga, entitaId: "xyz" }, h, CHIAVE), false);
  assert.equal(
    verificaAudit({ ...riga, dettagli: { prima: {}, dopo: {} } }, h, CHIAVE),
    false,
  );
  assert.equal(
    verificaAudit(
      { ...riga, createdAt: new Date("2026-07-25T10:00:01.000Z") },
      h,
      CHIAVE,
    ),
    false,
  );
  // ip/userAgent също са под подписа
  assert.equal(verificaAudit({ ...riga, ip: "10.0.0.1" }, h, CHIAVE), false);
  assert.equal(
    verificaAudit({ ...riga, userAgent: "curl/8" }, h, CHIAVE),
    false,
  );
});

test("грешен ключ не верифицира", () => {
  const h = firmaAudit(riga, CHIAVE);
  assert.equal(
    verificaAudit(riga, h, "chiave-sbagliata-ma-abbastanza-lunga"),
    false,
  );
});

test("невалиден hex не хвърля", () => {
  assert.equal(verificaAudit(riga, "не-hex", CHIAVE), false);
});

test("подписът е устойчив на пренареждане на ключовете (Postgres jsonb)", () => {
  // jsonb НЕ пази реда на вмъкване — прочетеният обект идва с друг ред.
  const scritto = {
    ...riga,
    dettagli: { campi: ["a", "b"], valori: { x: 1 } },
  };
  const letto = { ...riga, dettagli: { valori: { x: 1 }, campi: ["a", "b"] } };
  const h = firmaAudit(scritto, CHIAVE);
  assert.equal(
    verificaAudit(letto, h, CHIAVE),
    true,
    "същото съдържание с друг ред на ключовете трябва да се верифицира",
  );
});

test("вложените обекти също се канонизират", () => {
  const a = { ...riga, dettagli: { v: { z: 1, a: { m: 1, b: 2 } } } };
  const b = { ...riga, dettagli: { v: { a: { b: 2, m: 1 }, z: 1 } } };
  assert.equal(verificaAudit(b, firmaAudit(a, CHIAVE), CHIAVE), true);
});

// ── Верига и ротация на ключа ───────────────────────────────────────────────

test("версия 3 включва подписа на предходния ред в канона", () => {
  const base = {
    azione: "CREATE",
    entita: "fatture",
    entitaId: "x",
    dettagli: null,
    ip: null,
    userAgent: null,
    utenteId: "u",
    createdAt: new Date("2026-07-25T10:00:00Z"),
  };
  const a = firmaAudit({ ...base, hmacPrecedente: "aaa" }, CHIAVE, 3);
  const b = firmaAudit({ ...base, hmacPrecedente: "bbb" }, CHIAVE, 3);
  // Един и същ ред с различен предходник дава РАЗЛИЧЕН подпис — това е
  // цялата идея на веригата.
  assert.notEqual(a, b);

  // Версия 2 не гледа предходника: подписът е един и същ.
  assert.equal(
    firmaAudit({ ...base, hmacPrecedente: "aaa" }, CHIAVE, 2),
    firmaAudit({ ...base, hmacPrecedente: "bbb" }, CHIAVE, 2),
  );
});

test("изтрит ред къса веригата", () => {
  const riga = (i: number, prec: string | null) => ({
    azione: "UPDATE",
    entita: "impianti",
    entitaId: `id-${i}`,
    dettagli: null,
    ip: null,
    userAgent: null,
    utenteId: "u",
    createdAt: new Date(Date.UTC(2026, 6, 25, 10, i)),
    hmacPrecedente: prec,
  });

  const r1 = riga(1, null);
  const h1 = firmaAudit(r1, CHIAVE, 3);
  const r2 = riga(2, h1);
  const h2 = firmaAudit(r2, CHIAVE, 3);
  const r3 = riga(3, h2);
  const h3 = firmaAudit(r3, CHIAVE, 3);

  // Всеки ред поотделно е валиден…
  assert.equal(verificaAudit(r3, h3, CHIAVE, 3), true);
  // …но ако r2 бъде изтрит, r3 сочи подпис, който вече го няма в поредицата.
  const poredicaBezR2 = [
    { r: r1, h: h1 },
    { r: r3, h: h3 },
  ];
  assert.notEqual(poredicaBezR2[1].r.hmacPrecedente, poredicaBezR2[0].h);
});

test("ротацията приема стария ключ при ПРОВЕРКА", () => {
  const VECCHIA = "chiave_precedente_di_almeno_32_caratteri!";
  const r = {
    azione: "LOGIN",
    entita: "users",
    entitaId: "u",
    dettagli: null,
    ip: "10.0.0.1",
    userAgent: "node",
    utenteId: "u",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    hmacPrecedente: null,
  };
  const firmatoConVecchia = firmaAudit(r, VECCHIA, 3);

  // С новия ключ сам по себе си — невалиден.
  assert.equal(verificaAudit(r, firmatoConVecchia, CHIAVE, 3), false);

  // С ротация — валиден, и се знае, че е със стария ключ.
  const esito = verificaConRotazione(r, firmatoConVecchia, {
    corrente: CHIAVE,
    precedente: VECCHIA,
  });
  assert.equal(esito.valida, true);
  assert.equal(esito.conChiavePrecedente, true);

  // Без конфигуриран стар ключ — пак невалиден (не се приема мълчаливо).
  assert.equal(
    verificaConRotazione(r, firmatoConVecchia, { corrente: CHIAVE }).valida,
    false,
  );
});

test("текущата версия на канона е 3", () => {
  assert.equal(VERSIONE_CORRENTE, 3);
});

test("подпис, който изобщо НЕ е низ, се отказва вместо да гърми", () => {
  // Стойността идва от колона в базата. Типът обещава низ, но ред отпреди
  // въвеждането на веригата може да носи `null` — а проверката на целостта е
  // точно това, което НЕ бива да пада с 500: тя се вика от маршрута, който
  // отговаря на въпроса „непокътнат ли е регистърът".
  // Редът на аргументите е (ред, ПОДПИС, ключ) — подписът е вторият.
  for (const cattivo of [undefined, null, 42, {}])
    assert.equal(
      verificaAudit(riga, cattivo as unknown as string, CHIAVE),
      false,
      String(cattivo),
    );
  // И празният низ: дължината не съвпада, сравнението не се прави.
  assert.equal(verificaAudit(riga, "", CHIAVE), false);
});

test("каноничният запис е СТАБИЛЕН при разбъркан ред на ключовете", () => {
  // Подписът покрива този низ. Ако сериализацията зависи от реда, в който
  // JavaScript изброява ключовете, същият ред получава два различни подписа —
  // и проверката на целостта обявява непокътнат регистър за подправен.
  assert.equal(
    serializzaStabile({ b: 1, a: 2, c: { z: 1, y: 2 } }),
    serializzaStabile({ c: { y: 2, z: 1 }, a: 2, b: 1 }),
  );
  // Масивите ЗАПАЗВАТ реда си — там редът е част от смисъла.
  assert.notEqual(serializzaStabile([1, 2]), serializzaStabile([2, 1]));
  // Различните стойности дават различен запис.
  assert.notEqual(serializzaStabile({ a: 1 }), serializzaStabile({ a: 2 }));
});

test("каноничният вид на реда включва всичко подписано", () => {
  const c = canonico(riga, VERSIONE_CORRENTE);
  for (const parte of [riga.azione, riga.entita, riga.entitaId, riga.utenteId])
    assert.ok(c.includes(String(parte)), String(parte));
  // Адресът и браузърът СА част от подписа: без тях следата може да се
  // пренапише с друг произход, без подписът да се промени.
  assert.ok(c.includes(riga.ip!));
  assert.ok(c.includes(riga.userAgent!));
});

test("котвата: подписът върви с фирмата, поредния номер и звеното — и само с тях", () => {
  const f = firmaAncora("", 42n, "abc", CHIAVE);
  assert.equal(verificaAncora("", 42n, "abc", f, { corrente: CHIAVE }), true);
  // Друга позиция, друго звено, друга фирма — подписът не става.
  assert.equal(verificaAncora("", 41n, "abc", f, { corrente: CHIAVE }), false);
  assert.equal(verificaAncora("", 42n, "abd", f, { corrente: CHIAVE }), false);
  assert.equal(
    verificaAncora("t1", 42n, "abc", f, { corrente: CHIAVE }),
    false,
  );
  // При ротация на ключа старата котва се приема с предишния ключ.
  assert.equal(
    verificaAncora("", 42n, "abc", f, {
      corrente: "altra-chiave-abbastanza-lunga-32+",
      precedente: CHIAVE,
    }),
    true,
  );
  assert.equal(
    verificaAncora("", 42n, "abc", "corta", { corrente: CHIAVE }),
    false,
  );
});

// ПОДПИСВА СЕ ТОВА, КОЕТО СЕ ЗАПИСВА. Ключ със стойност `undefined` (напр.
// `{ da, dopo, nota }` без бележка) се подписваше като `"nota":null`, а jsonb
// го записва БЕЗ ключа — проверката смяташе друг низ и законният ред излизаше
// „подправен" (фалшива тревога, точно каквото коментарът на
// `serializzaStabile` казва, че не бива да има). Видяно 2026-12-01: всяка смяна
// на статус на ордин без бележка.
test("dettagliPerFirma: undefined изчезва, датата става низ — като в jsonb", () => {
  const d = new Date("2026-12-01T10:00:00.000Z");
  assert.deepEqual(
    dettagliPerFirma({
      da: "EMESSO",
      dopo: "CONFERMATO",
      nota: undefined,
      quando: d,
    }),
    { da: "EMESSO", dopo: "CONFERMATO", quando: "2026-12-01T10:00:00.000Z" },
  );
  assert.equal(dettagliPerFirma(undefined), null);
  assert.equal(dettagliPerFirma(null), null);
  assert.deepEqual(dettagliPerFirma([1, undefined]), [1, null]);
});

test("ред с бележка undefined се проверява след запис и прочитане", () => {
  const chiave = "k".repeat(32);
  const scritto = {
    azione: "STATE_CHANGE",
    entita: "ordini_lavoro",
    entitaId: "x",
    dettagli: dettagliPerFirma({
      da: "EMESSO",
      dopo: "CONFERMATO",
      nota: undefined,
    }),
    ip: null,
    userAgent: null,
    utenteId: "u",
    createdAt: new Date("2026-12-01T10:00:00.000Z"),
    hmacPrecedente: null,
  };
  const firma = firmaAudit(scritto, chiave);
  // Каквото връща jsonb: обектът без ключа `nota`.
  const letto = {
    ...scritto,
    dettagli: JSON.parse(JSON.stringify(scritto.dettagli)),
  };
  assert.equal(firmaAudit(letto, chiave), firma);
});
