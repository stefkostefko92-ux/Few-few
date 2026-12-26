// backend/src/__tests__/discordCompliance.test.js
// Картата на съответствието (docs/DISCORD_COMPLIANCE.md) не е проза — всяка
// автоматизируема точка се проверява тук срещу КОДА и ДОКУМЕНТИТЕ. Пада ли
// нещо, картата лъже (или кодът е регресирал). Правният текст на Discord е
// сверен на 13.09.2026; при промяна на Terms/Policy се обновяват и двете.
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (p) => readFileSync(join(ROOT, p), "utf-8");

describe("Developer Terms §5(b) — лесно достъпен път за изтриване", () => {
  it("/privacy команда в бота с info + delete, обявена в каталога (и трите копия)", () => {
    const cmd = read("bot/src/commands/privacy.js");
    expect(cmd).toContain('.setName("privacy")');
    expect(cmd).toContain('.setName("delete")');
    expect(cmd).toContain("/bot/dsr/erase");
    for (const f of ["bot/src/utils/commandsCatalog.js", "backend/src/data/commandsCatalog.js", "frontend/src/data/commandsCatalog.js"]) {
      expect(read(f), f).toContain('"/privacy delete"');
    }
  });

  it("backend приема заявката от бота и от админ конзолата през ЕДНО определение (lib/dsr.js)", () => {
    expect(existsSync(join(ROOT, "backend/src/lib/dsr.js"))).toBe(true);
    expect(read("backend/src/routes/bot.js")).toMatch(/router\.post\("\/dsr\/erase"/);
    expect(read("backend/src/routes/adminOps.js")).toMatch(/router\.post\("\/dsr\/:discordId\/erase"/);
    const dsr = read("backend/src/lib/dsr.js");
    expect(dsr).toContain("DSR_ERASED");
    expect(dsr).toContain('scope === "full"');
  });

  it("таблото пази самообслужването по чл. 15/17 и пътя за сигнали (Policy: way to report issues)", () => {
    const gdpr = read("backend/src/routes/gdpr.js");
    expect(gdpr).toMatch(/router\.get\("\/export"/);
    expect(gdpr).toMatch(/router\.post\("\/delete-account"/);
    expect(gdpr).toMatch(/router\.post\("\/report-abuse"/);
  });
});

describe("Developer Terms §5(a) — политика за поверителност, публично достъпна", () => {
  it("има /privacy и /terms маршрути и footer линкове в index.html", () => {
    const app = read("frontend/src/App.jsx");
    expect(app).toContain('path="/privacy"');
    expect(app).toContain('path="/terms"');
    // Футърите на публичната страница и на таблото (index.html е SPA обвивка).
    // Публичният футър е ЕДИН компонент (LandingFooter в LandingParts.jsx,
    // 10.10.2026) — английският и преведените лендинги го рендерират, вместо
    // всеки да пази свое копие на правните връзки.
    for (const f of ["frontend/src/components/LandingParts.jsx", "frontend/src/components/Layout.jsx"]) {
      const src = read(f);
      expect(src, f).toMatch(/(href|to)="\/privacy"/);
      expect(src, f).toMatch(/(href|to)="\/terms"/);
    }
    for (const f of ["frontend/src/pages/Login.jsx", "frontend/src/pages/LandingLocalized.jsx"]) {
      expect(read(f), `${f} не рендерира общия футър с правните връзки`).toMatch(/<LandingFooter\b/);
    }
  });
});

describe("Developer Terms §5(c) — сигурност и уведомяване на Discord", () => {
  it("процедурата за пробив има стъпка за Discord (Developer Support)", () => {
    const proc = read("legal/breach-procedure.md");
    expect(proc).toMatch(/Discord notification/);
    expect(proc).toMatch(/Developer Terms §5\(c\)/);
    expect(proc).toMatch(/dis\.gd\/contact/);
  });

  it("шифриране при покой: TOTP тайна, OAuth токени и бранд токени минават през lib/crypto.js", () => {
    expect(read("backend/src/routes/mfa.js")).toMatch(/mfaSecret:\s*encrypt\(/);
    expect(read("backend/src/routes/auth.js")).toMatch(/encrypt\(/);
    expect(read("backend/src/routes/bot.js")).toMatch(/decrypt\(/);
  });

  it("staff достъпът до /api/admin минава през requireMfa; разрушителните — през step-up", () => {
    const admin = read("backend/src/routes/admin.js");
    expect(admin).toMatch(/router\.use\(requireAuth, loadUser, adminIpAllowlist, requireSuperUser, requireMfa\)/);
    for (const route of ['router.delete("/users/:userId"', 'router.delete("/servers/:serverId"', 'router.post("/audit-logs/purge"', 'router.patch("/users/:userId/role"', 'router.patch("/servers/:serverId"', 'router.post("/servers/:serverId/broadcast"']) {
      const i = admin.indexOf(route);
      expect(i, route).toBeGreaterThan(-1);
      expect(admin.slice(i, i + 160), `${route} без step-up`).toContain("stepUp");
    }
    const ops = read("backend/src/routes/adminOps.js");
    expect(ops).toMatch(/router\.use\(requireAuth, loadUser, adminIpAllowlist, requireSuperUser, requireMfa\)/);
    for (const route of ['"/security/unblock"', '"/security/apikeys/:id"', '"/billing/reconcile"', '"/fleet/reconcile"', '"/dsr/:discordId/erase"', '"/users/:userId/mfa/reset"']) {
      const i = ops.indexOf(route);
      expect(i, route).toBeGreaterThan(-1);
      expect(ops.slice(i, i + 80), `${route} без MAIN_OWNER+step-up`).toMatch(/requireMainOwner, stepUp/);
    }
  });

  it("платформеният bypass на per-server правата важи само с потвърден втори фактор", () => {
    const auth = read("backend/src/middleware/auth.js");
    const i = auth.indexOf("Platform-level admins bypass");
    expect(auth.slice(i, i + 700)).toContain("mfaSessionState(req.session).verified");
  });
});

describe("Developer Terms §3(b)/§12(a) — white-label токените", () => {
  it("EULA §8.6 обявява Service Provider отношението и изтриването при край", () => {
    const eula = read("frontend/src/pages/EulaPage.jsx");
    expect(eula).toContain("8.6 Service Provider relationship");
    expect(eula).toMatch(/Section 12\(a\)/);
    // Срокът е на едно място — 8.4 (3.19.0, Д18.19); 8.6 сочи към него.
    const flat = eula.replace(/\s+/g, " ");
    expect(flat).toMatch(/deletes it as described in Section 8\.4\. Other API Data of your server is kept and deleted as described in Section 8 of the Privacy Policy/);
    expect(flat).toMatch(/8\.4 Termination\..*?delete your bot token, together with the bot's name and avatar, from its live systems within 30 days after your White-label right ends/);
  });
});

describe("Developer Policy §21 — съдържание от Discord не храни обучение на модели", () => {
  // 3.16.0: AI е махнат напълно (решение на собственика). Няма доставчик на модели, към
  // който да тръгне съдържание; пълният гейт срещу връщане е aiRemoved.test.js.
  it("няма доставчик на модели — картата го казва, кодът го потвърждава", () => {
    expect(existsSync(join(ROOT, "backend/src/services/aiReply.js"))).toBe(false);
    expect(read("backend/.env.example")).not.toMatch(/GEMINI|AI_REPLY/);
    const row = read("docs/DISCORD_COMPLIANCE.md").split("\n").find((l) => l.startsWith("| 21 |"));
    expect(row).toMatch(/няма изкуствен интелект/);
  });
});

describe("Developer Policy §5–6 — без нежелани DM и маркетинг", () => {
  it("dmUser се ползва само за транзакционни известия (никакъв маркетинг модул)", () => {
    for (const f of ["backend/src/services/scheduler.js", "backend/src/jobs/dunning.js", "backend/src/routes/stripe.js", "backend/src/routes/discordEntitlements.js"]) {
      if (!existsSync(join(ROOT, f))) continue;
      expect(read(f), f).not.toMatch(/newsletter|promo(tion)?|marketing campaign/i);
    }
  });
});

// ─── docs/DISCORD_VERIFICATION.md — отговорите за портала срещу КОДА ──────────
// Ревюто на Discord сравнява декларираното с реалното поведение; документът е
// това, което собственикът копира във формуляра. Разминаване между него и
// intents/правата в кода е точно грешката, която води до отказ.
describe("docs/DISCORD_VERIFICATION.md е сверен с кода", () => {
  const PRIVILEGED = ["MessageContent", "GuildMembers", "GuildPresences"];
  const intentsInCode = () => {
    const src = read("bot/src/index.js");
    const block = src.slice(src.indexOf("intents: ["), src.indexOf("],", src.indexOf("intents: [")));
    return [...block.matchAll(/^\s*GatewayIntentBits\.(\w+)/gm)].map((m) => m[1]);
  };

  it("всеки привилегирован intent в кода има свой раздел с употреби; неползван — не се иска", () => {
    const doc = read("docs/DISCORD_VERIFICATION.md");
    const used = intentsInCode().filter((i) => PRIVILEGED.includes(i));
    expect(used.length, "поне един привилегирован intent (тикетите четат съдържание)").toBeGreaterThan(0);
    for (const i of used) {
      expect(doc, `${i} липсва като раздел в документа`).toContain(`(\`GatewayIntentBits.${i}\`, \`bot/src/index.js\`)`);
    }
    for (const i of PRIVILEGED.filter((p) => !used.includes(p))) {
      expect(doc, `${i} не е в кода, но документът не казва изрично, че не се иска`).toMatch(new RegExp(`${i === "GuildPresences" ? "Presence" : i}[^\\n]*not requested`, "i"));
      expect(doc).not.toContain(`(\`GatewayIntentBits.${i}\``);
    }
  });

  it("употребите на Message Content сочат файлове, които съществуват и правят това", () => {
    // Транскриптът: и новото съобщение, и редакцията минават през „тикет ли е каналът“ ПРЕДИ
    // текстът да напусне бота (3.15.2 — редакциите от всеки канал отиваха към бекенда).
    expect(read("bot/src/events/messageCreate.js")).toContain("resolveTicketId(");
    // 3.17.0 (Р6): трите състояния „тикет / не / не знам“ — същото определение.
    const upd = read("bot/src/events/messageUpdate.js");
    expect(upd.indexOf("ticketChannelState(")).toBeGreaterThan(-1);
    expect(upd.indexOf("ticketChannelState(")).toBeLessThan(upd.indexOf("markTicketMessage("));
    expect(read("bot/src/utils/ticketChannel.js")).toContain("ticketChannelCache");
    // Counting (3.17.0, Р1): съдържанието се чете САМО в обявения канал И само когато
    // съобщението споменава бота — двете проверки стоят ПРЕДИ message.content; XP брои
    // събития, не текст. Иначе /count.
    const minigames = read("bot/src/utils/minigames.js");
    const readAt = minigames.indexOf("parseMentionCount(message.content");
    expect(readAt).toBeGreaterThan(-1);
    expect(minigames.indexOf("countingChannelId !== message.channelId")).toBeLessThan(readAt);
    expect(minigames.indexOf("!mentionsMe(message)")).toBeLessThan(readAt);
    expect(read("docs/DISCORD_VERIFICATION.md")).toContain("bot/src/utils/minigames.js");
    expect(read("bot/src/utils/game.js")).not.toMatch(/message\.content/);
    for (const f of ["bot/src/events/messageUpdate.js", "bot/src/events/messageDelete.js", "bot/src/events/messageDeleteBulk.js"]) {
      expect(existsSync(join(ROOT, f)), f).toBe(true);
    }
  });

  // 3.15.2: AI първият отговор НЕ е употреба на Message Content — входът му е причината от
  // 3.16.0: AI вече го няма; документът и коментарът на intent-а не бива да го споменават.
  it("AI не е деклариран като употреба на Message Content (функцията е махната)", () => {
    for (const f of ["bot/src/events/messageCreate.js", "bot/src/events/messageUpdate.js"]) {
      expect(read(f), f).not.toMatch(/auto-?reply|generateAutoReply|\/ai\b/i);
    }
    const idx = read("bot/src/index.js");
    const comment = idx.slice(idx.indexOf("Привилегирован intent (1<<15)"), idx.indexOf("GatewayIntentBits.MessageContent,"));
    expect(comment.length).toBeGreaterThan(0);
    expect(comment).not.toMatch(/\bAI\b|LLM/);
    const doc = read("docs/DISCORD_VERIFICATION.md");
    const mc = doc.slice(doc.indexOf("### 3.1 Message Content"), doc.indexOf("### 3.2 Server Members"));
    expect(mc).not.toMatch(/LLM|\bAI\b|artificial intelligence/i);
    // Политиката казва същото (иначе ревюер, който чете и нея, вижда противоречие).
    const privacy = read("frontend/src/pages/PrivacyPage.jsx");
    expect(privacy).not.toMatch(/message content from newly created tickets/i);
    expect(privacy).not.toMatch(/Gemini|AI auto-repl/i);
  });

  // Всяко `members.fetch` в бота, не четири избрани файла: гейтът пропускаше утилитите и
  // документът твърдеше „само по един id“, докато два файла теглеха масово (одит 16.12.2026).
  it("списъкът с членове се тегли само на двете декларирани места; навсякъде другаде — по един член", () => {
    const walk = (dir) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (["node_modules", "__tests__"].includes(e.name) ? [] : walk(join(dir, e.name))) : [join(dir, e.name)]);
    const files = walk("bot/src").filter((f) => f.endsWith(".js"));
    expect(files.length).toBeGreaterThan(20);
    const noArg = [], bad = [];
    // Коментарите не са код: memberCacheWarm.js описва извикването си в коментар.
    const code = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
    // Един член = идентификатор, завършващ на id/Id (`user.id`, `userId`, `id`), или
    // `{ user: <такъв>[, force|cache: …] }`. Всичко друго — масив, променлива със списък, limit,
    // query, извикване без аргумент — е гейтуейна заявка (opcode 8) и влиза в `bad`.
    // Хваща и `guild?.members?.fetch?.(…)` (Кодаджията: ticketLifecycle.js го ползва).
    const ONE_ID = /^[\w$]+(\??\.[\w$]+)*$/;
    const endsInId = (x) => /(^|\.)id$|Id$/.test(x);
    for (const f of files) {
      const src = code(read(f));
      for (const m of src.matchAll(/members\??\.fetch\??\.?\(\s*([^)]*?)\s*\)/g)) {
        const arg = m[1];
        if (arg === "") { noArg.push(`${f}@${m.index}`); continue; }
        if (arg.startsWith("{")) {
          const u = arg.match(/^\{\s*user:\s*([\w$.?]+)\s*(,\s*(force|cache):\s*[\w$!.]+\s*)*,?\s*\}$/);
          if (!u || !ONE_ID.test(u[1]) || !endsInId(u[1])) bad.push(`${f}: ${m[0]}`);
          continue;
        }
        if (!ONE_ID.test(arg) || !endsInId(arg)) bad.push(`${f}: ${m[0]}`);
      }
      if (/members\??\.list\??\.?\(|withPresences/.test(src)) bad.push(`${f}: members.list/withPresences`);
    }
    expect(bad, "масово теглене на членове извън memberCacheWarm.js").toEqual([]);
    expect(noArg).toHaveLength(1);
    expect(noArg[0]).toMatch(/^bot\/src\/utils\/memberCacheWarm\.js@/);
    // …и само там, където собственикът е включил запазването на роли
    expect(read("bot/src/utils/memberCacheWarm.js")).toContain("stickyRolesEnabled");
    expect(read("bot/src/utils/giveawayMembers.js")).not.toMatch(/user:\s*ids|members\.fetch\(\s*\{/);

    // Бекендът също говори с Discord с токена на бота (Дискорджията, 16.12.2026): REST „List Guild
    // Members“ (GET /guilds/{id}/members) иска GUILD_MEMBERS. От 3.17.0 (Р5) НЯМА такова място:
    // разпределянето по ред проверява изброените хора по един (Get Guild Member).
    const backendFiles = walk("backend/src").filter((f) => f.endsWith(".js"));
    const lists = backendFiles.filter((f) => /guilds\/\$\{[^}]+\}\/members(\?|`|\/search)/.test(code(read(f))));
    expect(lists).toEqual([]);
    expect(read("backend/src/services/roundRobin.js")).toMatch(/guilds\/\$\{guildId\}\/members\/\$\{userId\}/);

    // Документът го казва честно: без „никога“ и с двете места.
    const doc = read("docs/DISCORD_VERIFICATION.md");
    expect(doc).not.toMatch(/full member list is never requested|only place in the code that requests the member list|list is never requested/i);
    expect(doc).toContain("bot/src/utils/memberCacheWarm.js");
    expect(doc).toContain("backend/src/services/roundRobin.js");
  });

  it("white-label ботовете искат същите привилегировани intents като главния (едно деклариране)", () => {
    const priv = (src, start) => {
      const block = src.slice(src.indexOf(start), src.indexOf("];", src.indexOf(start)));
      return [...block.matchAll(/^\s*GatewayIntentBits\.(\w+)/gm)].map((m) => m[1]).filter((i) => PRIVILEGED.includes(i)).sort();
    };
    expect(priv(read("bot/src/services/clientManager.js"), "SHARED_INTENTS = [")).toEqual(intentsInCode().filter((i) => PRIVILEGED.includes(i)).sort());
  });

  // Собственикът, 16.12.2026: Sentry пази грешките 30 дни — едно число навсякъде.
  it("ретенцията на Sentry е 30 дни във всички правни текстове", () => {
    for (const f of ["frontend/src/pages/PrivacyPage.jsx", "legal/ROPA.md", "legal/TIA.md", "docs/DISCORD_VERIFICATION.md"]) {
      expect(read(f), f).not.toMatch(/90 days \(Sentry|90-дневно съхранение|error[\s>]+monitoring:?[\s>]+90 days/i);
    }
    expect(read("frontend/src/pages/PrivacyPage.jsx")).toMatch(/30 days \(Sentry retention\)/);
    expect(read("legal/ROPA.md")).toMatch(/30 days \(Sentry retention\)/);
    expect(read("docs/DISCORD_VERIFICATION.md")).toMatch(/error[\s>]+monitoring:?[\s>]+30 days/i);
  });

  it("числото на правата в поканата е ЕДНО — код, фронтенд и документ", () => {
    const m = read("bot/src/utils/permissionCheck.js").match(/INVITE_PERMISSIONS_INT = (\d+)/);
    expect(m, "INVITE_PERMISSIONS_INT липсва").toBeTruthy();
    const n = m[1];
    // Фронтендът има ЕДНО място за числото (12.11.2026): преди беше изписано в
    // шест файла, а гейтът гледаше само един — петте можеха да изостанат тихо.
    expect(read("frontend/src/lib/invite.js")).toContain(`INVITE_PERMISSIONS = "${n}"`);
    // Никъде другаде няма друго число. `permissions=8` се споменава в README
    // само като „никога не кани с Administrator“.
    const walk = (dir) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (["node_modules", "dist"].includes(e.name) ? [] : walk(join(dir, e.name))) : [join(dir, e.name)]);
    const files = [...walk("frontend/src"), ...walk("frontend/scripts"), "frontend/index.html", "README.md"]
      .filter((f) => /\.(jsx?|mjs|html|md)$/.test(f));
    const stray = files.flatMap((f) => [...read(f).matchAll(/permissions=(\d+)/g)]
      .filter((x) => x[1] !== n && x[1] !== "8").map((x) => `${f}: ${x[1]}`));
    expect(stray, `число на поканата, различно от ${n}`).toEqual([]);
    expect(read("docs/DISCORD_VERIFICATION.md")).toContain(`permissions=${n}`);
  });

  it("документът носи адресите, които портала иска, и пътя за изтриване", () => {
    const doc = read("docs/DISCORD_VERIFICATION.md");
    expect(doc).toContain("https://supremebot.carbonstealth.eu/privacy");
    expect(doc).toContain("https://supremebot.carbonstealth.eu/terms");
    expect(doc).toContain("/privacy delete");
    expect(doc).toContain("discordCompliance.test.js");
    expect(doc).toMatch(/10 000/);
  });
});

describe("документът е синхронизиран", () => {
  it("картата цитира датите на сверяване и двете статии на Discord", () => {
    const doc = read("docs/DISCORD_COMPLIANCE.md");
    expect(doc).toContain("8562894815383");
    expect(doc).toContain("8563934450327");
    expect(doc).toMatch(/13\.09\.2026/);
    expect(doc).toContain("discordCompliance.test.js");
  });
});

describe("3.18.0 — картата следва кода (К11, текст при покой, метла на белия токен)", () => {
  const doc = () => read("docs/DISCORD_COMPLIANCE.md");

  it("К11: картата сочи двата dmPurposes.js и всяка разрешена цел с получателя ѝ", () => {
    const d = doc();
    expect(d).toContain("backend/src/lib/dmPurposes.js");
    expect(d).toContain("bot/src/utils/dmPurposes.js");
    expect(d).toContain("К11");
    const src = read("backend/src/lib/dmPurposes.js");
    const purposes = [...src.matchAll(/^\s+([A-Z_]+): Object\.freeze\(\{ recipient: "([a-z_]+)" \}\)/gm)];
    expect(purposes.length).toBeGreaterThanOrEqual(5);
    for (const [, key, recipient] of purposes) {
      expect(d, `цел ${key}`).toContain(key);
      expect(d, `получател ${recipient}`).toContain(recipient);
    }
  });

  it("§5(c): текстът на тикетите при покой (lib/textAtRest.js) е в картата", () => {
    expect(existsSync(join(ROOT, "backend/src/lib/textAtRest.js"))).toBe(true);
    expect(doc()).toContain("lib/textAtRest.js");
  });

  it("§3(b): 28-дневната метла на белия токен (jobs/whitelabelToken.js) е в картата", () => {
    expect(existsSync(join(ROOT, "backend/src/jobs/whitelabelToken.js"))).toBe(true);
    const d = doc();
    expect(d).toContain("jobs/whitelabelToken.js");
    expect(d).toMatch(/28[ -]днев/);
  });

  it("датата на Developer Policy е една и съща в картата и в монетизацията", () => {
    for (const f of ["docs/DISCORD_COMPLIANCE.md", "docs/DISCORD_MONETIZATION.md"]) {
      const d = read(f);
      expect(d, f).toContain("June 6, 2024");
      expect(d, f).not.toContain("11.09.2026");
    }
  });
});
