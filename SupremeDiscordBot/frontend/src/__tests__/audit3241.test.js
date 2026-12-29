// frontend/src/__tests__/audit3241.test.js
// 3.24.1 — проверката на таблото: провалена заявка не бива да изглежда като „няма нищо“ или като
// „работи“, прозорецът за тикет помни записаното, а полетата с роли казват границата си.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { MutationObserver, QueryClient, QueryObserver, onlineManager } from "@tanstack/react-query";
import { ROLE_LIMITS } from "../components/ticketSettings.js";
import { QUERY_OPTIONS } from "../lib/queryOptions.js";

const root = new URL("../", import.meta.url);
const src = (p) => readFileSync(new URL(p, root), "utf8");
const files = (dir) => readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === "__tests__" ? [] : files(`${dir}${e.name}/`)) : /\.jsx?$/.test(e.name) ? [`${dir}${e.name}`] : []);
const LANGS = ["bg", "en", "de", "es", "fr", "it", "nl", "pl"];

// Заявки, при които провалът е безобиден: екранът не твърди нищо невярно без тях.
const SILENT = {
  "components/GraceBanner.jsx": "банер — без данни просто го няма",
  "components/PastDueBanner.jsx": "банер — без данни просто го няма",
  "components/MemberName.jsx": "име вместо id — остава id-то",
  "components/backups/RestoreProgress.jsx": "има начални данни и се чете пак на 2.5 s",
  "components/Layout.jsx": "менюто: списъкът със сървъри се отчита в Dashboard.jsx",
  "hooks/usePremium.js": "заключванията; правата ги пази бекендът",
  "pages/BackupsPage.jsx": "само името на сървъра, има резервно",
};

describe("№3 — всяка заявка има отговор за „не се зареди“", () => {
  const silent = [];
  for (const f of files("")) {
    const s = src(f);
    for (const m of s.matchAll(/const\s+(\{[^}]*\}|\w+)\s*=\s*useQuery\(/g)) {
      const names = m[1];
      const handled = names.startsWith("{")
        ? /\b(isError|isLoadingError|error)\b/.test(names)
        : new RegExp(`\\b${names}\\.(isError|isLoadingError|error)\\b`).test(s);
      if (!handled) silent.push(f);
    }
  }
  it("няма заявка, която мълчи при провал, освен изброените с причина", () => {
    expect([...new Set(silent)].filter((f) => !SILENT[f])).toEqual([]);
  });
  it("изключенията са живи — без остарели редове", () => {
    for (const f of Object.keys(SILENT)) expect(silent, f).toContain(f);
  });
  it("взетата грешка се и ползва", () => {
    for (const f of files("")) {
      const s = src(f);
      for (const m of s.matchAll(/\b(?:isError|isLoadingError):\s*(\w+)/g)) {
        expect(s.match(new RegExp(`\\b${m[1]}\\b`, "g")).length, `${f}: ${m[1]}`).toBeGreaterThan(1);
      }
    }
  });
});

describe("LoadFailed — един вид на всички страници", () => {
  it("съобщава се на екранния четец и дава „Опитай пак“", () => {
    const c = src("components/LoadFailed.jsx");
    expect(c).toContain('role="alert"');
    expect(c).toContain('t("common.loadFailed")');
    expect(c).toContain('t("common.retry")');
    expect(c).toMatch(/onClick=\{\(\) => onRetry\(\)\}/);
  });
  it.each(LANGS)("%s: текстовете са преведени", async (lang) => {
    const dict = (await import(`../i18n/dashboard/${lang}.js`)).default;
    const en = (await import("../i18n/dashboard/en.js")).default;
    for (const k of ["common.loadFailed", "picker.limit"]) {
      expect(dict[k], `${lang}:${k}`).toBeTruthy();
      if (lang !== "en") expect(dict[k], `${lang}:${k} е на английски`).not.toBe(en[k]);
    }
    expect(dict["picker.limit"]).toContain("{max}");
  });
});

describe("Начало и състояние — без лъжливи твърдения", () => {
  it("„ботът не е добавен“ се казва само при 404", () => {
    const s = src("pages/ServerHome.jsx");
    expect(s).toMatch(/response\?\.status === 404/);
    expect(s).toContain("<LoadFailed");
  });
  it("страницата за състоянието не показва последния добър отговор като текущ", () => {
    const s = src("pages/StatusPage.jsx");
    expect(s).toMatch(/isError \? undefined : /);
  });
});

describe("Прозорецът „Управлявай“", () => {
  const dialog = src("components/tickets/TicketManageDialog.jsx");
  it("№1: бутонът за приоритет сравнява с последно записаното, не със снимката при отварянето", () => {
    expect(dialog).not.toMatch(/disabled=\{prio\.isPending \|\| priority === \(ticket\.priority/);
    expect(dialog).toMatch(/disabled=\{prio\.isPending \|\| priority === savedPriority\}/);
    expect(dialog).toMatch(/setSavedPriority\(/);
  });
  it("№1: преместен в категория тикет може веднага да се върне в панела си", () => {
    expect(dialog).toMatch(/setMoved\(true\)/);
    expect(dialog).toMatch(/!!ticket\.movedCategoryId \|\| moved/);
  });
  it("№2: бележките стигат до човека и ако е затворил прозореца", () => {
    expect(dialog).toMatch(/const tell = \(notes, show\) => \{ if \(open\.current\) show\(notes\); else if \(notes\.length\) toast\.error\(notes\.join\(" "\)\); \};/);
    const at = dialog.indexOf("const moveCategory");
    expect(dialog.slice(at, dialog.indexOf("const member", at))).toContain("tell(notes, setMoveNotes)");
    // 3.25.0: и бележките от приоритет с категория.
    const prio = dialog.indexOf("const prio = useMutation");
    expect(dialog.slice(prio, dialog.indexOf("const release", prio))).toMatch(/tell\(.+, setPrioNotes\)/);
  });
  it("№4: закъснял отговор не затваря прозореца на друг тикет", () => {
    expect(src("pages/TicketsPage.jsx")).toMatch(/setManaging\(\(cur\) => \(cur === managing \? null : cur\)\)/);
  });
});

describe("№5 — границата на ролите се казва преди записа", () => {
  const picker = src("components/DiscordPicker.jsx");
  const backend = readFileSync(new URL("../../../backend/src/lib/ticketSettings.js", import.meta.url), "utf8");
  const num = (name) => Number(backend.match(new RegExp(`const ${name} = (\\d+);`))[1]);
  it("границите са тези на бекенда", () => {
    expect(ROLE_LIMITS).toEqual({ list: num("ROLE_MAX"), ping: num("PING_MAX") });
  });
  it("избирачът спира на границата и обяснява защо", () => {
    expect(picker).toMatch(/max(?: = [^,}]+)?, /);
    expect(picker).toContain('t("picker.limit", { max })');
    expect(picker).toMatch(/disabled=\{full && !on\}/);
  });
  it("всяко поле с много роли носи граница", () => {
    const limited = { "components/TicketSettingsFields.jsx": 7, "components/settings/WelcomeCards.jsx": 2, "components/automation/GiveawaysTab.jsx": 1 };
    for (const [f, n] of Object.entries(limited)) {
      const tags = [...src(f).matchAll(/<RoleField\b[\s\S]*?(?:\/>|(?<!=)>\n)/g)].map((m) => m[0]).filter((x) => /\bmulti\b/.test(x));
      expect(tags.length, f).toBe(n);
      for (const tag of tags) expect(tag, f).toMatch(/\bmax=\{/);
    }
    expect(src("pages/FormsPage.jsx")).toMatch(/value=\{form\.reminderRoleIds\}[\s\S]{0,220}max=\{10\}/);
  });
});

describe("Помощните текстове казват и неудобното", () => {
  // Разбивача №5: роля, която хората си взимат сами, им дава сами да си вдигнат приоритета.
  const SELF = { bg: "сами", en: "themselves", de: "selbst", es: "solos", fr: "eux-mêmes", it: "da soli", nl: "zelf", pl: "samemu|sami|sam" };
  it.each(LANGS)("%s: автоматичният приоритет предупреждава за роли, които хората си взимат сами", async (lang) => {
    const dict = (await import(`../i18n/dashboard/${lang}.js`)).default;
    expect(dict["help.ticket.autoPriority"]).toMatch(new RegExp(SELF[lang]));
  });
  it.each(LANGS)("%s: краят на плана казва какво се трие след датата", async (lang) => {
    const dict = (await import(`../i18n/dashboard/${lang}.js`)).default;
    expect(dict["premium.exportWindow"]).toContain("{date}");
    expect(dict["premium.exportWindow"]).toContain("{days}");
    expect(dict["premium.exportWindow"]).not.toMatch(/30/);
  });
});

describe("без интернет — „не се зареди“, а не „няма нищо“", () => {
  const wait = async (ok) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => { setTimeout(r, 5); }); expect(ok()).toBe(true); };
  const client = () => { const c = new QueryClient({ defaultOptions: { ...QUERY_OPTIONS, queries: { ...QUERY_OPTIONS.queries, retry: false } } }); c.mount(); return c; };
  const offline = async (fn) => { onlineManager.setOnline(false); try { await fn(); } finally { onlineManager.setOnline(true); } };
  it("„Опитай пак“ и първо отваряне offline дават грешка, а върналата се връзка зарежда сама", async () => {
    let up = false;
    const o = new QueryObserver(client(), { queryKey: ["forms"], queryFn: async () => { if (!up) throw new Error("Network Error"); return ["форма"]; } });
    const stop = o.subscribe(() => {});
    await offline(async () => {
      await wait(() => o.getCurrentResult().isLoadingError);
      o.refetch();
      await wait(() => o.getCurrentResult().isLoadingError && o.getCurrentResult().fetchStatus === "idle");
      up = true;
    });
    await wait(() => o.getCurrentResult().data?.length === 1);
    stop();
  });
  it("запис offline отказва веднага, вместо да чака мълчаливо", async () => {
    await offline(async () => {
      const m = new MutationObserver(client(), { mutationFn: async () => { throw new Error("Network Error"); } });
      await expect(m.mutate()).rejects.toThrow("Network Error");
    });
  });
  it("приложението ползва точно тези настройки", () => {
    expect(src("App.jsx")).toMatch(/new QueryClient\(\{ defaultOptions: QUERY_OPTIONS \}\)/);
  });
});

describe("„Преглед“ без достъп до сървъра", () => {
  it.each(LANGS)("%s: казва защо, без бутон, който не може да помогне", async (lang) => {
    const dict = (await import(`../i18n/dashboard/${lang}.js`)).default;
    expect(dict["overview.noAccess.title"]).toBeTruthy();
    expect(dict["overview.noAccess.body"]).toBeTruthy();
  });
  it("403 има свой изглед преди общото „не се зареди“", () => {
    const s = src("pages/ServerHome.jsx");
    expect(s.indexOf("overview.noAccess.title")).toBeGreaterThan(-1);
    expect(s.indexOf("overview.noAccess.title")).toBeLessThan(s.indexOf("<LoadFailed onRetry={refetchServer}"));
  });
});

describe("известията", () => {
  it("са плътни: върху отворен прозорец текстът се чете", () => {
    const host = src("components/ToastHost.jsx");
    expect(host).toContain("!bg-cs-panel");
    expect(host).not.toMatch(/\bbg-[a-z-]+\/\d+/);
  });
});
