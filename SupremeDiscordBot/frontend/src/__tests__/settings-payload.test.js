// frontend/src/__tests__/settings-payload.test.js
// Настройките на сървъра се пазят на части — всяка страница праща САМО своите полета.
//
// Одит (07.08.2026): целият premium блок в SettingsPage висеше на `isPremium`,
// а той е ИСТИНА и за обикновен Premium — план, който НЕ включва white-label.
// Бекендът (`servers.js`) отказва с 403, щом полето ПРИСЪСТВА в тялото
// (`v !== undefined`), а `customBotName: null` е присъствие. Резултат: Premium
// клиент не можеше да запази НИКАКВА настройка — всеки запис връщаше 403.
//
// От 12.11.2026 дългата страница „Настройки“ е разделена (Посрещане и роли,
// Дневник, Настройки). Едно PUT /servers/:id приема частично тяло,
// затова тестът вече е поведенчески: какво точно отива към сървъра от всяка част.
// 3.16.0: AI отговорите са махнати — полетата им не се пращат от никоя част.
// 3.17.0: разпределянето е по изричен списък с хора (ролята не се праща), а
// срокът на транскриптите е нова част; платен срок не се праща на Free.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { SECTIONS, buildForm, buildPayload } from "../components/settings/fields";

const ALL = Object.keys(SECTIONS);
const WHITE_LABEL = ["customBotName", "customBotAvatar", "customBotToken"];
const PREMIUM = ["roundRobinEnabled", "roundRobinStaffIds"];

const server = (over = {}) => ({
  id: "100000000000000001",
  isPremium: false,
  hasWhiteLabel: false,
  logChannelId: "200000000000000001",
  archiveChannelId: null,
  language: "bg",
  customBotName: "Моят бот",
  customBotAvatar: null,
  // Стар запис отпреди 3.16.0 — полетата може още да идват от кеша на браузъра.
  aiRepliesEnabled: true,
  aiRepliesPrompt: "Питай за номер на поръчка.",
  roundRobinEnabled: true,
  roundRobinRoleId: "300000000000000001",
  roundRobinStaffIds: ["400000000000000001", "400000000000000002"],
  archiveRetentionDays: 30,
  welcomerEnabled: true,
  welcomerChannelId: "200000000000000002",
  welcomerMessage: "Здравей, {user}!",
  welcomerEmbedColor: "#112233",
  welcomerDmEnabled: false,
  welcomerDmMessage: null,
  autoroleIds: ["300000000000000002", "300000000000000003"],
  autoroleBotIds: [],
  stickyRolesEnabled: true,
  eventLogEnabled: true,
  eventLogChannelId: "200000000000000003",
  eventLogCategories: ["voice", "moderation"],
  eventLogChannels: { voice: "200000000000000004", messages: "200000000000000005" },
  ...over,
});

describe("настройките на части — точен флаг за всяка функция", () => {
  it("безплатен сървър: нито едно платено поле не присъства в тялото", () => {
    const s = server();
    const payload = buildPayload(buildForm(s, ALL), s, ALL);
    for (const f of [...PREMIUM, ...WHITE_LABEL]) {
      expect(f in payload, `${f} не бива да се праща на Free — бекендът връща 403`).toBe(false);
    }
  });

  it("Premium без white-label: разпределянето се праща, white-label и старите AI полета — не", () => {
    const s = server({ isPremium: true });
    const payload = buildPayload(buildForm(s, ALL), s, ALL);
    for (const f of PREMIUM) expect(f in payload, f).toBe(true);
    for (const f of ["aiRepliesEnabled", "aiRepliesPrompt"]) {
      expect(f in payload, `${f} — AI е махнат в 3.16.0`).toBe(false);
    }
    for (const f of WHITE_LABEL) {
      expect(f in payload, `${f} е под isPremium — Premium клиент ще получава 403`).toBe(false);
    }
  });

  it("white-label план: името и аватарът се пращат; токенът — само когато е въведен нов", () => {
    const s = server({ isPremium: true, hasWhiteLabel: true });
    const form = buildForm(s, ALL);
    expect(form.customBotToken, "токенът никога не се зарежда във формата").toBe("");
    const blank = buildPayload(form, s, ALL);
    expect(blank.customBotName).toBe("Моят бот");
    expect("customBotToken" in blank, "празен токен би изтрил записания").toBe(false);
    const withToken = buildPayload({ ...form, customBotToken: "нов-токен" }, s, ALL);
    expect(withToken.customBotToken).toBe("нов-токен");
  });
});

describe("всяка страница праща само своите полета", () => {
  const s = server({ isPremium: true, hasWhiteLabel: true });

  it("„Запазване на роли“ праща едно поле", () => {
    const form = buildForm(s, ["roleSaver"]);
    expect(buildPayload({ ...form, stickyRolesEnabled: false }, s, ["roleSaver"])).toEqual({ stickyRolesEnabled: false });
  });

  it("„Посрещане и роли“ не пипа дневника, езика и бота", () => {
    const keys = ["welcome", "autoroles", "roleSaver"];
    const payload = buildPayload(buildForm(s, keys), s, keys);
    expect(Object.keys(payload).sort()).toEqual([
      "autoroleBotIds", "autoroleIds", "stickyRolesEnabled", "welcomerChannelId", "welcomerDmEnabled",
      "welcomerDmMessage", "welcomerEmbedColor", "welcomerEnabled", "welcomerMessage",
    ]);
    expect(payload.autoroleIds).toEqual(["300000000000000002", "300000000000000003"]);
    expect(payload.autoroleBotIds).toEqual([]);
  });

  it("„Настройки“ пращат само общите полета, езика, разпределянето, срока и бота", () => {
    const keys = ["general", "language", "roundRobin", "retention", "whiteLabel"];
    const payload = buildPayload(buildForm(s, keys), s, keys);
    expect(Object.keys(payload).sort()).toEqual([
      "archiveChannelId", "archiveRetentionDays", "customBotAvatar", "customBotName", "language", "logChannelId",
      "roundRobinEnabled", "roundRobinStaffIds",
    ]);
    expect(payload.roundRobinStaffIds).toEqual(["400000000000000001", "400000000000000002"]);
    expect(payload.archiveChannelId, "празен избор е null, не празен низ").toBeNull();
  });

  it("частите заедно покриват всичко, което пращаше старата обща форма", () => {
    const payload = buildPayload(buildForm(s, ALL), s, ALL);
    expect(Object.keys(payload).sort()).toEqual([
      "archiveChannelId", "archiveRetentionDays", "autoroleBotIds", "autoroleIds",
      "customBotAvatar", "customBotName", "eventLogCategories", "eventLogChannelId", "eventLogChannels",
      "eventLogEnabled", "language", "logChannelId", "roundRobinEnabled", "roundRobinStaffIds",
      "stickyRolesEnabled", "welcomerChannelId", "welcomerDmEnabled", "welcomerDmMessage",
      "welcomerEmbedColor", "welcomerEnabled", "welcomerMessage",
    ]);
  });
});

describe("разпределяне по списък с хора (3.17.0, Р3.2)", () => {
  it("старата роля не се праща — бекендът ползва само списъка", () => {
    const s = server({ isPremium: true });
    const payload = buildPayload(buildForm(s, ["roundRobin"]), s, ["roundRobin"]);
    expect(payload).toEqual({ roundRobinEnabled: true, roundRobinStaffIds: ["400000000000000001", "400000000000000002"] });
  });

  it("сървър само с роля и празен списък: формата знае за подканата, списъкът е празен", () => {
    const s = server({ isPremium: true, roundRobinStaffIds: undefined });
    const form = buildForm(s, ["roundRobin"]);
    expect(form.roundRobinStaffIds).toEqual([]);
    expect(form.roundRobinLegacyRole).toBe(true);
  });
});

describe("срок на транскриптите (3.17.0, Р3.3)", () => {
  it("null в базата е „без срок“ във формата и обратно", () => {
    const s = server({ isPremium: true, archiveRetentionDays: null });
    const form = buildForm(s, ["retention"]);
    expect(form.archiveRetentionDays).toBe("forever");
    expect(buildPayload(form, s, ["retention"])).toEqual({ archiveRetentionDays: null });
  });

  it("липсваща стойност е 30 дни (подразбирането на схемата)", () => {
    const s = server({ archiveRetentionDays: undefined });
    expect(buildForm(s, ["retention"]).archiveRetentionDays).toBe("30");
  });

  it("Free: 7/14/30 се пращат като число, платен срок — изобщо не (бекендът би върнал 403)", () => {
    const s = server();
    expect(buildPayload({ archiveRetentionDays: "14" }, s, ["retention"])).toEqual({ archiveRetentionDays: 14 });
    for (const v of ["90", "180", "365", "forever"]) {
      expect(buildPayload({ archiveRetentionDays: v }, s, ["retention"]), v).toEqual({});
    }
  });

  it("Premium: 365 дни се праща като число", () => {
    const s = server({ isPremium: true });
    expect(buildPayload({ archiveRetentionDays: "365" }, s, ["retention"])).toEqual({ archiveRetentionDays: 365 });
  });

  // KD2 (финално ревю, Кодаджията): админ конзолата приема всеки срок 1–3650 (напр. 60).
  // Такава стойност се пращаше при всеки запис, бекендът връщаше 400 и операторът не
  // можеше да запише НИЩО на страницата. Нестандартен срок не се праща, докато не се смени.
  it("KD2: нестандартен срок (60) от админ конзолата не се праща и не блокира записа", () => {
    for (const isPremium of [true, false]) {
      const s = server({ isPremium, archiveRetentionDays: 60 });
      const form = buildForm(s, ["retention"]);
      expect(form.archiveRetentionDays).toBe("60");
      expect(buildPayload(form, s, ["retention"]), String(isPremium)).toEqual({});
    }
  });

  it("KD2: смени ли го с позволен срок — праща се", () => {
    const s = server({ isPremium: true, archiveRetentionDays: 60 });
    expect(buildPayload({ archiveRetentionDays: "90" }, s, ["retention"])).toEqual({ archiveRetentionDays: 90 });
    expect(buildPayload({ archiveRetentionDays: "forever" }, s, ["retention"])).toEqual({ archiveRetentionDays: null });
  });

  it("KD2: картата показва текущия нестандартен срок вместо да подмени избора с „7 дни“", () => {
    const src = readFileSync(new URL("../components/settings/ServerCards.jsx", import.meta.url), "utf8");
    const card = src.slice(src.indexOf("export function TranscriptRetentionCard"), src.indexOf("export function WhiteLabelCard"));
    expect(card).toMatch(/isStandardRetention\(/);
    expect(card).toMatch(/<option[^>]*value=\{form\.archiveRetentionDays\}/);
  });
});

describe("дневник на сървъра", () => {
  const s = server();

  it("формата се попълва от категориите и каналите на сървъра", () => {
    const form = buildForm(s, ["activityLog"]);
    expect(form.eventLogCat_voice).toBe(true);
    expect(form.eventLogCat_members).toBe(false);
    expect(form.eventLogCh_voice).toBe("200000000000000004");
  });

  it("канал се праща само за ВКЛЮЧЕНА категория — изключената не оставя висящ канал", () => {
    const payload = buildPayload(buildForm(s, ["activityLog"]), s, ["activityLog"]);
    expect(payload.eventLogCategories).toEqual(["voice", "moderation"]);
    // „messages“ има записан канал, но категорията е изключена.
    expect(payload.eventLogChannels).toEqual({ voice: "200000000000000004" });
  });
});

describe("стара невалидна стойност за канал не спира записа (3.22.1)", () => {
  // Бекендът приема само Discord ID, а страницата праща всичките си полета наведнъж. Избирачът показва такава
  // стойност като празна, затова и формата я чете така: следващият запис я изчиства.
  const FIELDS = ["logChannelId", "archiveChannelId", "welcomerChannelId", "eventLogChannelId"];
  const find = (field) => Object.keys(SECTIONS).filter((k) => field in SECTIONS[k].toForm(server()));
  it.each(FIELDS)("%s", (field) => {
    const [part] = find(field);
    const sent = (value) => SECTIONS[part].toPayload(SECTIONS[part].toForm(server({ [field]: value })), server())[field];
    expect(sent("#welcome")).toBeNull();
    expect(sent("323456789012345678 ")).toBe("323456789012345678");
    expect(sent("323456789012345678")).toBe("323456789012345678");
    expect(sent(null)).toBeNull();
  });
});
