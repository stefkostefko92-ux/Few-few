// backend/src/__tests__/aiRemoved.test.js
// v3.16.0 — „Премахни напълно AI, не искам да го предлагаме като услуга“ (собственикът,
// 16.12.2026). Гейт срещу ВРЪЩАНЕ на AI по който и да е път: код, база, бот, табло, сайт,
// правни текстове, документи. Спецификация: docs/AI_REMOVAL_SPEC.md.
//
// Позволено: AI ботовете в robots.txt и редът за тях в llms.txt — това е кой обхожда сайта,
// не функция на продукта. Историята (CHANGELOG, deploy/RELEASE-*.md, старите миграции) не се пипа.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (p) => readFileSync(join(ROOT, p), "utf-8");
const rel = (p) => relative(ROOT, p).split("\\").join("/");

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name === "__tests__" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(jsx?|mjs|json|txt|md|html|xml|conf|example)$/.test(name)) out.push(p);
  }
  return out;
}

// Идентификатори и доставчикът — нито един не бива да остане.
const CODE_BANNED = [
  /gemini/i,
  /aiRepl/i,
  /AI_REPLY/,
  /generativelanguage/i,
  /ai\.disclosure/,
  /AiReplies/,
  /aiTrainingAttested/,
  /AI_MODEL_NAME/,
];
// Обещания към клиента — на английски (сайтът, таблото, правните текстове).
const CLAIM_BANNED = [
  /\bAI[\s-]+(auto[\s-]?)?(repl|answer|first|assist|support|powered|generated|draft|inference)/i,
  /(labelled|labeled) as AI/i,
  /\bthe AI (answers|replies|responds|says)/i,
  /\bAI Act\b/,
];

// Съкращенията — с точен регистър и Unicode граници: италианското „ai“ (предлог) и
// полското „Buźki“ не са AI. Пълните наименования — без значение на регистъра и с
// окончанията („изкуствения интелект“, „künstlichen Intelligenz“).
const abbr = /(?<![\p{L}\p{N}_])(AI|KI|IA|ИИ)(?![\p{L}\p{N}_])/u;
const full = /изкуствен\p{L}* интелект|künstlich\p{L}* intelligenz|inteligencia artificial|intelligence artificielle|intelligenza artificiale|sztuczn\p{L}* inteligencj|kunstmatige intelligentie|artificial intelligence/iu;

const SCANNED = [
  "backend/src", "backend/.env.example", "backend/prisma/schema.prisma",
  "bot/src", "bot/.env.example",
  "frontend/src", "frontend/public", "frontend/index.html", "frontend/scripts", "frontend/nginx.conf",
];
const files = () => SCANNED.flatMap((p) => {
  const abs = join(ROOT, p);
  if (!existsSync(abs)) return [];
  return statSync(abs).isDirectory() ? walk(abs) : [abs];
});
const allowed = (file, line) =>
  (file === "frontend/public/robots.txt") ||
  (file === "frontend/public/llms.txt" && /AI crawler/.test(line));

describe("код и конфигурация — нула AI", () => {
  it("услугата към доставчика и тестът ѝ ги няма", () => {
    expect(existsSync(join(ROOT, "backend/src/services/aiReply.js"))).toBe(false);
    expect(existsSync(join(ROOT, "backend/src/__tests__/aiReply.test.js"))).toBe(false);
    expect(existsSync(join(ROOT, "frontend/src/components/settings/AiRepliesCard.jsx"))).toBe(false);
  });

  it("нито един файл не носи идентификатор или доставчик на AI", () => {
    const hits = [];
    for (const abs of files()) {
      const f = rel(abs);
      readFileSync(abs, "utf-8").split("\n").forEach((line, i) => {
        if (allowed(f, line)) return;
        for (const re of CODE_BANNED) if (re.test(line)) hits.push(`${f}:${i + 1} ${re}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it("нито един текст не обещава AI отговори", () => {
    const hits = [];
    for (const abs of files()) {
      const f = rel(abs);
      readFileSync(abs, "utf-8").split("\n").forEach((line, i) => {
        if (allowed(f, line)) return;
        for (const re of CLAIM_BANNED) if (re.test(line)) hits.push(`${f}:${i + 1} ${re}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it("преводите (бот, табло, сайт) нямат AI на нито един от 8-те езика", () => {
    const dirs = ["bot/src/i18n", "frontend/src/i18n"];
    const hits = [];
    for (const d of dirs) for (const abs of walk(join(ROOT, d))) {
      readFileSync(abs, "utf-8").split("\n").forEach((line, i) => {
        if (abbr.test(line) || full.test(line)) hits.push(`${rel(abs)}:${i + 1}`);
      });
    }
    expect(hits).toEqual([]);
  });

  // 3.16.0 след ревюто на Дискорджията: коментар в bot/src/index.js още описваше
  // „първия отговор на изкуствения интелект“. Кодът на бота и бекенда (без
  // тестовете, които описват самия гейт) не споменава AI дори в коментар.
  it("кодът на бота и бекенда не споменава AI дори в коментар", () => {
    const hits = [];
    for (const d of ["bot/src", "backend/src"]) for (const abs of walk(join(ROOT, d))) {
      const f = rel(abs);
      if (f.includes("/__tests__/")) continue;
      readFileSync(abs, "utf-8").split("\n").forEach((line, i) => {
        if (abbr.test(line) || full.test(line)) hits.push(`${f}:${i + 1}`);
      });
    }
    expect(hits).toEqual([]);
  });
});

describe("нов тикет — нищо не тръгва към доставчик", () => {
  it("бекендът не чете причината от /new, ботът не я праща", () => {
    // Причината беше нужна само за AI отговора. Без него — минимизация (чл. 5(1)(в) ОРЗД).
    const create = read("backend/src/routes/bot.js");
    const block = create.slice(create.indexOf('router.post("/ticket/create"'), create.indexOf("router.post", create.indexOf('router.post("/ticket/create"') + 10));
    expect(block).not.toMatch(/firstMessage/);
    expect(read("bot/src/utils/api.js")).not.toMatch(/firstMessage/);
  });

  it("ботът няма маршрут за AI отговор", () => {
    expect(read("bot/src/index.js")).not.toMatch(/\/internal\/ai/);
  });
});

describe("база — двете колони се махат", () => {
  it("моделът Server няма AI полета", () => {
    const schema = read("backend/prisma/schema.prisma");
    const server = schema.slice(schema.indexOf("model Server {"), schema.indexOf("}", schema.indexOf("model Server {")));
    expect(server).not.toMatch(/aiReplies/);
  });

  it("миграцията v62 ги маха с DROP COLUMN IF EXISTS от servers", () => {
    const dir = readdirSync(join(ROOT, "backend/prisma/migrations")).find((d) => /_v62_remove_ai_replies$/.test(d));
    expect(dir, "липсва миграция *_v62_remove_ai_replies").toBeTruthy();
    const sql = read(`backend/prisma/migrations/${dir}/migration.sql`);
    expect(sql).toMatch(/ALTER TABLE "servers"[\s\S]*DROP COLUMN IF EXISTS "aiRepliesEnabled"/);
    expect(sql).toMatch(/DROP COLUMN IF EXISTS "aiRepliesPrompt"/);
    // Само махане — без други промени, скрити в същата миграция.
    expect(sql.replace(/--.*$/gm, "")).not.toMatch(/CREATE|UPDATE|DELETE|INSERT|RENAME/i);
  });
});

describe("сайтът — нов адрес на страницата и постоянно пренасочване", () => {
  const OLD = "/features/discord-support-bot-ai";
  const NEW = "/features/discord-support-desk";

  it("страницата е на новия адрес; старият не се среща никъде освен в пренасочването", () => {
    const fp = read("frontend/src/data/featurePages.js");
    expect(fp).toContain(`path: "${NEW}"`);
    expect(fp).toContain('slug: "discord-support-desk"');
    const hits = files().map(rel).filter((f) => f !== "frontend/nginx.conf" && read(f).includes("discord-support-bot-ai"));
    expect(hits).toEqual([]);
  });

  it("nginx връща 301 от стария адрес (с и без наклонена черта) към новия", () => {
    const conf = read("frontend/nginx.conf");
    const m = conf.match(/location ~ \^\/features\/discord-support-bot-ai\/\?\$ \{([\s\S]*?)\}/);
    expect(m, "липсва location за стария адрес").toBeTruthy();
    expect(m[1]).toContain(`return 301 ${NEW};`);
    expect(m[1]).toContain("include /etc/nginx/security-headers.conf;");
  });

  it("sitemap има новия адрес и няма стария", () => {
    const sm = read("frontend/public/sitemap.xml");
    expect(sm).toContain(`https://supremebot.carbonstealth.eu${NEW}</loc>`);
    expect(sm).not.toContain(OLD);
  });
});

describe("правни текстове — Google/Gemini не е обработващ, AI раздел няма", () => {
  const LEGAL = [
    "frontend/src/pages/PrivacyPage.jsx", "frontend/src/pages/EulaPage.jsx", "frontend/src/pages/PrivacySettingsPage.jsx",
    "legal/DPA.md", "legal/ROPA.md", "legal/TIA.md", "legal/breach-procedure.md",
  ];

  it("никъде не се изброява Google като обработващ или получател", () => {
    for (const f of LEGAL) {
      const src = read(f);
      expect(src, f).not.toMatch(/gemini/i);
      // „Google Analytics“ в ROPA е изречението „не ползваме“ — то остава.
      expect(src.replace(/Google Analytics/g, ""), f).not.toMatch(/\bGoogle\b/);
    }
  });

  it("EULA няма раздел за AI и разделите вървят подред", () => {
    const eula = read("frontend/src/pages/EulaPage.jsx");
    expect(eula).not.toMatch(/AI Auto-Reply/i);
    const nums = [...eula.matchAll(/<S title="(\d+)\./g)].map((m) => Number(m[1]));
    expect(nums.length).toBeGreaterThan(5);
    nums.forEach((n, i) => expect(n, `раздел №${i + 1}`).toBe(i + 1));
  });

  it("ROPA няма дейност „AI Auto-Replies“, TIA няма трансфер към Google", () => {
    expect(read("legal/ROPA.md")).not.toMatch(/Processing Activity \d+ — AI/);
    expect(read("legal/TIA.md")).not.toMatch(/AI автоотговори/);
  });
});

describe("документите — AI не е декларирана употреба", () => {
  it("DISCORD_VERIFICATION и DISCORD_COMPLIANCE не описват AI отговори", () => {
    for (const f of ["docs/DISCORD_VERIFICATION.md", "docs/DISCORD_COMPLIANCE.md", "README.md", "CLAUDE.md"]) {
      const src = read(f);
      expect(src, f).not.toMatch(/gemini/i);
      expect(src, f).not.toMatch(/AI_REPLY_TRAINING_ATTESTED/);
      expect(src, f).not.toMatch(/\bAI[\s-]+(auto[\s-]?)?repl/i);
    }
  });
});
