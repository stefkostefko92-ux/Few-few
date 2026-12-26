// Група „Изкуствен интелект (AI)“: екраните към 12-те урока на /ai.
// Екранът на помощника е опростен (по надписите в българската Помощ за Gemini:
// „Добавяне на файлове“, „Камера“, „Снимки“, „Файлове“) и е БЕЗ логото на Gemini —
// само името като текст. Отговорите са примерни. Няма лица на истински хора: във
// „фалшивото видео“ лекарят е силует. Имена, номера и писма са измислени; телефоните
// са със закрити цифри. Готовите изречения съвпадат с prisma/seed-ai-data.ts.
// Снимки (CC0, вече в assets/): messaging/flowers.jpg, more/village.jpg — виж assets/credits/ai.md
// Стартиране (от zabobovdol/):  node scripts/howto-mockups/gen-ai.js   (ONLY=име1,име2 — само избрани)
const { phone, scene, ms, tip, photo, render } = require("./_shell");

const S = {};
const H = 700;
const C = { on: "#1f1f1f", sub: "#444746", gray: "#5f6368", pill: "#e9eef6", blue: "#0b57d0" };
const W = (inner, css = "") => `<div style="position:relative;height:${H}px;overflow:hidden;${css}">${inner}</div>`;
const circ = (s, bg, inner, x = "") =>
  `<div style="width:${s}px;height:${s}px;border-radius:50%;background:${bg};display:flex;align-items:center;justify-content:center;flex-shrink:0;${x}">${inner}</div>`;
// Етикетите тук са по-едри от общите (17px): четат ги възрастни хора, на телефон.
const note = (t, css, arrow, at = "50%") => tip(t, `max-width:none;font-size:17px;line-height:1.3;padding:10px 14px;${css}`, arrow ? { arrow, at } : {});

// ───────── екран на AI помощника ─────────
const top = `<div style="display:flex;align-items:center;gap:14px;height:60px;padding:0 16px">${ms("menu", { size: 26, color: C.on })}
  <div style="flex:1;font-size:21px;color:${C.on}">Gemini</div>${circ(34, "#7a5ea8", `<span style="color:#fff;font-size:16px;font-weight:500">М</span>`)}</div>`;
// o: {text (написано в полето); plus, mic, send, box (цялото поле) — кое да е с червен контур}
const field = (o = {}) => `<div ${o.box ? 'class="ring"' : ""} style="position:absolute;left:12px;right:12px;bottom:12px;border-radius:28px;background:#fff;box-shadow:0 1px 6px rgba(32,33,36,.28);padding:14px 14px 10px">
  <div style="font-size:16.5px;line-height:1.4;color:${o.text ? C.on : C.gray};padding:0 6px 10px">${o.text || "Попитайте Gemini"}</div>
  <div style="display:flex;align-items:center;gap:8px"><span ${o.plus ? 'class="ring ringr"' : ""} style="display:flex;padding:8px">${ms("add", { size: 26, color: C.sub })}</span><span style="flex:1"></span>
  <span ${o.mic ? 'class="ring ringr"' : ""} style="display:flex;padding:8px">${ms("mic", { size: 26, color: C.sub })}</span>
  ${o.text ? `<span ${o.send ? 'class="ring ringr"' : ""} style="display:flex;padding:8px;border-radius:50%;background:#d3e3fd">${ms("send", { size: 22, fill: 1, color: "#041e49" })}</span>` : ""}</div></div>`;
const you = (html) => `<div style="align-self:flex-end;max-width:84%;background:${C.pill};border-radius:22px 22px 6px 22px;padding:11px 16px;font-size:16px;line-height:1.4;color:${C.on}">${html}</div>`;
const ai = (html, ring) => `<div style="display:flex;gap:10px;align-items:flex-start"><span style="display:flex;padding-top:2px">${ms("auto_awesome", { size: 22, fill: 1, color: "#4a6fd8" })}</span>
  <div ${ring ? 'class="ring"' : ""} style="flex:1;font-size:16px;line-height:1.48;color:${C.on};${ring ? "border-radius:16px;padding:8px 10px;margin:-8px 0" : ""}">${html}</div></div>`;
const talk = (items, f = {}, tips = "") =>
  phone(W(`${top}<div style="padding:8px 16px;display:flex;flex-direction:column;gap:18px">${items.join("")}</div>${field(f)}${tips}`, "background:#fff"), "#fff");
const ol = (a) => `<ol style="margin:6px 0 0;padding-left:22px">${a.map((x) => `<li style="margin-bottom:5px">${x}</li>`).join("")}</ol>`;
const ul = (a) => ol(a).replace(/^<ol/, "<ul").replace(/ol>$/, "ul>");

// ───────── 1. Фалшиво видео с лекар ─────────
S["ai-falshivo-video"] = phone(W(`
  <div style="display:flex;align-items:center;gap:12px;height:56px;padding:0 14px;background:#fff;border-bottom:1px solid #e4e6eb"><div style="flex:1;font-size:24px;font-weight:700;color:#1877f2">facebook</div>${circ(36, "#e4e6eb", ms("search", { size: 22, color: "#050505" }))}</div>
  <div style="background:#fff;margin-top:8px"><div style="display:flex;gap:10px;align-items:center;padding:12px 14px">${circ(40, "#2e7d6b", ms("ecg_heart", { size: 24, fill: 1, color: "#fff" }))}<div style="flex:1"><div style="font-size:15.5px;font-weight:500;color:#050505">Здраве Днес Пример</div><div style="font-size:13px;color:#65676b">Спонсорирано</div></div>${ms("more_horiz", { size: 24, color: "#65676b" })}</div>
  <div style="padding:0 14px 10px;font-size:16px;line-height:1.4;color:#050505">Известен професор разкри тайната! <b>Забравете за диабета за 7 дни.</b> Само днес, последни бройки!</div>
  <div style="position:relative;height:236px;background:linear-gradient(160deg,#cfe0ea,#8fb0c2);overflow:hidden">
    <div style="position:absolute;left:50%;top:32px;transform:translateX(-50%);width:104px;height:122px;border-radius:52px;background:#6f8796"></div>
    <div style="position:absolute;left:50%;top:150px;transform:translateX(-50%);width:230px;height:130px;border-radius:90px 90px 0 0;background:#fff"></div>
    <div style="position:absolute;left:50%;top:150px;transform:translateX(-50%);width:44px;height:90px;background:#7fa7bd;clip-path:polygon(0 0,100% 0,50% 100%)"></div>
    <div style="position:absolute;left:50%;top:110px;transform:translateX(-50%);width:60px;height:26px;border-radius:13px;background:rgba(255,255,255,.55);filter:blur(4px)"></div>
    <div style="position:absolute;left:0;right:0;bottom:0;padding:8px 12px;display:flex;align-items:center;gap:8px;color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.6));font-size:13px">${ms("pause", { size: 22, fill: 1, color: "#fff" })}<span style="flex:1;height:4px;border-radius:2px;background:linear-gradient(90deg,#fff 34%,rgba(255,255,255,.4) 34%)"></span>0:21</div></div>
  <div style="display:flex;align-items:center;gap:10px;padding:10px 14px;background:#f0f2f5"><div style="flex:1;font-size:14px;color:#65676b;line-height:1.3">chudo-lek.example<br><b style="color:#050505;font-size:15px">Поръчайте с име и телефон</b></div><div class="ring" style="background:#e4e6eb;border-radius:8px;padding:10px 14px;font-size:15px;font-weight:600;color:#050505">Поръчай</div></div></div>
  ${note("Лицето и гласът може да са подправени", "left:12px;top:206px;width:148px", "r", "50%")}
  ${note("Не поръчвайте. Първо питайте в аптеката или личния си лекар", "left:50%;top:586px;width:330px;transform:translateX(-50%)", "u", "80%")}`, "background:#c9ccd1"), "#fff");

// ───────── 2. Семейна тайна дума ─────────
S["ai-tayna-duma"] = phone(W(`
  <div style="text-align:center;padding-top:44px;color:#fff"><div style="font-size:16px;opacity:.85">Входящ разговор · 00:18</div><div style="font-size:30px;margin-top:8px">Непознат номер</div></div>
  <div style="display:flex;justify-content:center;margin-top:26px">${circ(112, "rgba(255,255,255,.16)", ms("person", { size: 70, fill: 1, color: "#fff" }))}</div>
  <div style="margin:30px 26px 0;background:rgba(255,255,255,.95);border-radius:20px 20px 20px 6px;padding:14px 18px;font-size:17.5px;line-height:1.4;color:#1f1f1f">„Бабо, аз съм! Катастрофирах, трябват ми пари веднага. Не казвай на мама!“</div>
  ${note("Попитайте: „Коя е нашата тайна дума?“", "left:50%;top:424px;width:330px;transform:translateX(-50%);font-size:19px", "u", "24%")}
  <div style="position:absolute;left:0;right:0;bottom:48px;display:flex;justify-content:center"><span class="ring ringr" style="display:flex;padding:7px">${circ(72, "#d93025", ms("call_end", { size: 36, fill: 1, color: "#fff" }))}</span></div>
  ${note("Не я знае? Затворете и звъннете вие", "left:50%;top:506px;width:340px;transform:translateX(-50%)", "d", "50%")}`), "linear-gradient(#26364f,#101a2b)", "#fff");

// ───────── 3. Какво не се пише ─────────
const hid = (w) => `<span style="display:inline-block;width:${w}px;height:17px;border-radius:4px;background:#1f1f1f;vertical-align:-2px"></span>`;
S["ai-lichni-danni"] = talk(
  [you(`Аз съм мъж на 72 години. Какви документи трябват за нова лична карта?`), ai(`Обикновено са нужни старата лична карта и заявление, което се попълва на място. Проверете точния списък и таксата на сайта на МВР.`)],
  { text: `Казвам се ${hid(118)}, ЕГН ${hid(96)}, картата ми е ${hid(140)}`, box: true },
  note("Така може: без име и без номера", "left:50%;top:304px;width:300px;transform:translateX(-50%)") +
    note("Име, ЕГН, карта, парола — изтрийте ги, преди да изпратите", "left:50%;top:446px;width:340px;transform:translateX(-50%)", "d", "50%"));

// ───────── 4. Първи разговор ─────────
S["ai-parvi-razgovor"] = phone(W(`${top}
  <div style="padding:104px 28px 0"><div style="font-size:32px;line-height:1.25;color:#4a6fd8;font-weight:500">Здравейте!</div><div style="font-size:26px;line-height:1.3;color:#80868b;margin-top:4px">С какво да ви помогна?</div></div>
  ${note("Докоснете микрофона и говорете на български", "left:52px;top:462px;width:306px", "d", "92%")}
  ${field({ mic: true })}`, "background:#fff"), "#fff");

// ───────── 5. Проверете отговора ─────────
S["ai-proveri-otgovora"] = talk(
  [you("Кой е телефонът на моята банка?"), ai(`Можете да се обадите на <span class="ring" style="border-radius:10px;padding:2px 8px;white-space:nowrap;color:${C.blue}">0700 •• •••</span><br>денонощно, за съдействие с картата.`),
    you("Откъде знаеш това? Покажи ми официалния източник."), ai("Намерих го в интернет, но не мога да потвърдя, че е на банката. Проверете номера на гърба на картата си.")],
  {}, note("Не звънете веднага! Телефонът на банката е на гърба на картата ви", "left:50%;top:486px;width:340px;transform:translateX(-50%)"));

// ───────── 6. Писмо ─────────
const letter = `<div style="width:236px;background:#fffef9;border-radius:6px;box-shadow:0 1px 5px rgba(0,0,0,.25);padding:14px 14px 12px;font-family:'Noto Serif','DejaVu Serif',Georgia,serif;font-size:11px;line-height:1.45;color:#222;position:relative">
  <b style="font-size:12.5px">„Водоснабдяване Пример“</b><br>До: ${hid(96).replace("#1f1f1f", "#fff;box-shadow:0 0 0 1px #c9c9c9").replace("17px", "13px")}<br>
  <div style="margin-top:6px"><b>ПОКАНА ЗА ПЛАЩАНЕ</b><br>Уведомяваме Ви, че към настоящия момент имате непогасено задължение в размер на <b>18,40 €</b>, дължимо в срок до <b>15 януари</b>.</div></div>`;
S["ai-obyasni-pismo"] = talk(
  [`<div style="align-self:flex-end">${letter}</div>`, you("Обясни ми това писмо с прости думи."),
    ai(`Писмото е от водното дружество.${ul(["Дължите <b>18,40 €</b> за вода.", "Платете до <b>15 януари</b>.", "На гишето носете писмото."])}`)],
  {}, note("Закрийте името и адреса с лист", "left:22px;top:118px;width:120px;font-size:15px;padding:9px 10px", "r", "34%") +
    note("Сверете сумата и датата с писмото", "left:50%;top:500px;width:330px;transform:translateX(-50%)", "u", "40%"));

S["ai-dobavi-snimka"] = phone(W(`${top}
  <div style="padding:70px 28px 0"><div style="font-size:26px;line-height:1.3;color:#80868b">С какво да ви помогна?</div></div>
  <div style="position:absolute;inset:0;background:rgba(0,0,0,.32)"></div>
  <div style="position:absolute;left:0;right:0;bottom:0;background:#f0f4f9;border-radius:28px 28px 0 0;padding:14px 18px 30px"><div style="width:36px;height:4px;border-radius:2px;background:#a8abae;margin:0 auto 18px"></div>
    <div style="font-size:19px;color:${C.on};margin-bottom:16px">Добавяне на файлове</div>
    <div style="display:flex;gap:12px">${[["photo_camera", "Камера", 1], ["photo_library", "Снимки", 0], ["attach_file", "Файлове", 0]].map(([i, l, r]) => `<div ${r ? 'class="ring"' : ""} style="flex:1;background:#fff;border-radius:20px;padding:18px 6px 14px;display:flex;flex-direction:column;align-items:center;gap:8px;font-size:16px;color:${C.on}">${ms(i, { size: 32, color: C.blue })}${l}</div>`).join("")}</div></div>
  ${note("Първо докоснете „+“ до полето за писане, после „Камера“", "left:16px;top:376px;width:320px", "d", "18%")}`, "background:#fff"), "#fff");

// ───────── 7. Измама ли е ─────────
S["ai-izmama-li-e"] = talk(
  [`<div style="align-self:flex-end;width:270px;background:#fff;border:1px solid #d5d9de;border-radius:14px;padding:10px 12px"><div style="font-size:12px;color:${C.gray};margin-bottom:6px">Непознат номер · 11:32</div><div style="background:#e8edf5;border-radius:14px;padding:9px 12px;font-size:14px;line-height:1.4;color:${C.on}">Пратката Ви е задържана! Платете 1,99 € до 1 час: <span style="color:${C.blue};text-decoration:underline">pratka-bg.example</span></div></div>`,
    you("Прилича ли на измама и по какво личи?"),
    ai(`<b>Да, прилича на измама:</b>${ul(["бърза ви — „до 1 час“;", "иска карта за малка сума;", "адресът не е на куриера."])}Не отваряйте връзката.`)],
  {}, note("И при отговор „не е измама“ — не натискайте връзката. Звъннете сами на фирмата", "left:50%;top:482px;width:350px;transform:translateX(-50%)"));

// ───────── 8. Напиши вместо мен ─────────
S["ai-napishi-molba"] = talk(
  [you("Напиши учтива молба до общината: уличната лампа пред блока не свети от две седмици."),
    ai(`Уважаеми госпожи и господа,<br>Моля да бъде поправена уличната лампа пред нашия блок. Тя не свети от две седмици и вечер е опасно за хората.<br>Благодаря Ви предварително.<br>С уважение,<br><span style="color:${C.gray}">[вашето име]</span>`, true),
    `<div style="display:flex;gap:18px;padding-left:34px;margin-top:-4px">${ms("thumb_up", { size: 22, color: C.sub })}<span class="ring ringr" style="display:flex;padding:7px;margin:-7px">${ms("content_copy", { size: 22, color: C.sub })}</span>${ms("more_vert", { size: 22, color: C.sub })}</div>`],
  {}, note("Прочетете, копирайте и чак накрая сложете името си", "left:50%;top:506px;width:320px;transform:translateX(-50%)", "u", "20%"));

// ───────── 9. Въпроси за лекаря ─────────
S["ai-vaprosi-lekar"] = talk(
  [you("Утре съм на преглед за високо кръвно. Кои пет въпроса да задам на лекаря?"),
    ai(`Ето пет въпроса:${ol(["Какво кръвно е добро за мен?", "Колко пъти на ден да меря?", "Кога да пия лекарството?", "Какво да не ям?", "При какви стойности да звъня?"])}`, true)],
  {}, note("Препишете ги на лист и го вземете на прегледа", "left:50%;top:398px;width:330px;transform:translateX(-50%)", "u", "30%") +
    note("Болка в гърдите или задух? Не питайте AI — звъннете на 112", "left:50%;top:488px;width:350px;transform:translateX(-50%)"));

// ───────── 10. Снимай и питай ─────────
S["ai-snimay-i-pitay"] = talk(
  [`<div style="align-self:flex-end">${photo("messaging/flowers.jpg", { w: 220, h: 156, radius: 18 })}</div>`, you("Как се казва това цвете и колко често се полива?"),
    ai("Това са <b>лалета</b>. Във ваза сменяйте водата на два дни. В саксия поливайте, когато пръстта отгоре изсъхне.")],
  {}, note("Никога не питайте така за гъби и за лекарства!", "left:50%;top:490px;width:330px;transform:translateX(-50%)"));

// ───────── 11. Стара снимка (преди/след) ─────────
const scratches = `<div style="position:absolute;inset:0;background:
  linear-gradient(97deg,transparent 31%,rgba(255,255,255,.85) 31.2%,rgba(255,255,255,.85) 31.6%,transparent 31.8%),
  linear-gradient(83deg,transparent 68%,rgba(255,255,255,.7) 68.2%,rgba(255,255,255,.7) 68.5%,transparent 68.7%),
  linear-gradient(12deg,transparent 54%,rgba(255,255,255,.75) 54.2%,rgba(255,255,255,.75) 54.8%,transparent 55%),
  radial-gradient(circle at 82% 22%,rgba(255,250,235,.8) 0 14px,transparent 26px),radial-gradient(circle at 14% 80%,rgba(120,80,30,.45) 0 22px,transparent 44px)"></div>`;
const frame = (label, inner) => `<div style="background:#fbf7ec;padding:12px 12px 14px;box-shadow:0 10px 26px rgba(15,23,42,.24);border-radius:4px"><div style="position:relative;width:340px;height:204px;overflow:hidden">${inner}</div><div style="text-align:center;margin-top:10px;font-size:19px;font-weight:600;color:#1f2937">${label}</div></div>`;
S["ai-stara-snimka"] = scene(`<div style="display:flex;flex-direction:column;align-items:center;gap:20px;width:372px">
  ${frame("Преди", photo("more/village.jpg", { w: 340, h: 204, style: "filter:sepia(.75) contrast(.62) brightness(1.18) blur(.7px)" }) + scratches)}
  ${ms("arrow_downward", { size: 40, color: "#475569" })}
  ${frame("След", photo("more/village.jpg", { w: 340, h: 204, style: "filter:sepia(.35) contrast(1.04)" }))}
  <div style="position:static;background:#c62828;color:#fff;border-radius:14px;padding:12px 18px;font-size:17px;font-weight:600;line-height:1.35;text-align:center">Пазете оригинала — AI понякога измисля това, което липсва</div>
  <div style="font-size:16px;color:#334155;text-align:center">Нагласен пример, не е истински резултат от AI</div>
  <div style="font-size:12px;color:#64748b">Снимка: Justine.toms, Wikimedia Commons (CC0)</div></div>`, { pad: 28 });

// ───────── 12. Рецепта ─────────
S["ai-retsepta"] = talk(
  [you("Имам картофи, яйца и сирене. Какво да сготвя за двама за половин час, без пържене?"),
    ai(`<b>Картофи със сирене и яйца на фурна</b>${ol(["Сварете 3 картофа на кубчета — 10 минути.", "Сложете ги в тавичка с натрошено сирене.", "Залейте с 2 разбити яйца.", "Печете 15 минути на 200°."])}Да напиша ли списък за пазаруване?`)],
  { text: "Да, но без много сол", send: true }, note("Не ви харесва? Поискайте друго или добавете условие", "left:50%;top:474px;width:330px;transform:translateX(-50%)", "d", "40%"));

render(S);
