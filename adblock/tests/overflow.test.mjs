// 6.2.3: static-rule overflow in applyState drops lists step by step instead of every list at once.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, done, loadBackground } from "./_harness.mjs";
import { makeChrome } from "./_chrome.mjs";

const LIST_COST = { ubo: 7046, plowe: 4, "ag-base": 2000, "ag-base-more": 6995, "ag-social": 612, "reg-zh": 6143, "reg-in": 5426, "reg-ru": 5302, "reg-de": 1833 };
const CORE = 9000; // the core rulesets that are never dropped
const cost = (id) => (id.startsWith("list_") ? LIST_COST[id.slice(5)] || 0 : { ad_rules: 238, easylist: 3747, easyprivacy: 4000, surrogates: 14, headers: 1, privacy: 3, gpc: 1 }[id] || 0);

let bg = null;
async function scenario(limit, lists) {
  const mock = makeChrome({ storage: { enabled: true, lists, allowlist: [] } });
  const attempts = [];
  let enabled = new Set();
  mock.chrome.declarativeNetRequest.updateEnabledRulesets = async ({ enableRulesetIds = [], disableRulesetIds = [] }) => {
    attempts.push([...enableRulesetIds]);
    const next = new Set(enabled); enableRulesetIds.forEach((i) => next.add(i)); disableRulesetIds.forEach((i) => next.delete(i));
    const total = [...next].reduce((n, id) => n + cost(id), 0);
    if (total > limit) throw new Error("Rule count exceeded: " + total);
    enabled = next;
  };
  mock.chrome.declarativeNetRequest.getEnabledRulesets = async () => [...enabled];
  const CATALOG = JSON.parse(readFileSync(join(ROOT, "rules", "lists.json"), "utf8"));
  globalThis.fetch = async (u) => (String(u).endsWith("rules/lists.json") ? { ok: true, json: async () => CATALOG } : { ok: false, status: 404, text: async () => "", json: async () => [] });
  globalThis.chrome = mock.chrome;
  bg = bg || loadBackground({ chrome: mock.chrome, exports: "applyState" });
  await bg.applyState();
  return { enabled: [...enabled], store: mock.store, attempts };
}
const lst = (e) => e.filter((i) => i.startsWith("list_")).sort();
const ON = { "ag-base-more": true, "reg-zh": true, "reg-in": true, "reg-ru": true, "reg-de": true };
// enabled core (no lists) = 4000+3747+238+14+1+3+1+ (queries) ~ 8004; + ubo 7046 + plowe 4 + ag-base 2000 + ag-social 612 = 17666 default.

let r = await scenario(1e9, ON);
ok("no overflow → every list stays, nothing recorded as dropped", lst(r.enabled).length === 9 && !(r.store.get("listsDropped") || []).length && r.store.get("listsError") === "");

r = await scenario(36500, ON); // without ag-base-more: 36370 fits
ok("overflow of ag-base-more only: just that list is dropped, regional + defaults stay",
  JSON.stringify(r.store.get("listsDropped")) === JSON.stringify(["ag-base-more"]) && lst(r.enabled).includes("list_reg-zh") && lst(r.enabled).includes("list_ag-base") && lst(r.enabled).includes("list_ubo"));
r = await scenario(31000, ON); // needs ag-base-more (6995) + reg-zh (6143) gone: 43365-13138 = 30227
ok("then the regional lists, the biggest first (reg-zh before reg-in)", JSON.stringify(r.store.get("listsDropped")) === JSON.stringify(["ag-base-more", "reg-zh"]) &&
  lst(r.enabled).includes("list_reg-in") && !lst(r.enabled).includes("list_reg-zh"));
r = await scenario(19000, ON); // 43365 → without ag-base-more and the three biggest regionals 19499 still over → reg-de too → 17666
ok("all regional lists dropped before ag-base/ag-social/ubo are touched", ["reg-zh", "reg-in", "reg-ru", "reg-de"].every((x) => !lst(r.enabled).includes("list_" + x)) &&
  lst(r.enabled).includes("list_ag-base") && lst(r.enabled).includes("list_ag-social") && lst(r.enabled).includes("list_ubo"));
r = await scenario(15800, {}); // defaults 17666 over: ag-base (2000) goes first → 15666 fits
ok("then ag-base, then ag-social: ag-base first", JSON.stringify(r.store.get("listsDropped")) === JSON.stringify(["ag-base"]) && lst(r.enabled).includes("list_ag-social") && lst(r.enabled).includes("list_ubo"));
r = await scenario(15000, {}); // after ag-base 15666 still over → ag-social gone: 15054 still over → 15000 forces all lists
ok("and last every list; core rulesets keep working", lst(r.enabled).length === 0 && r.enabled.includes("easylist") && r.enabled.includes("ad_rules") &&
  r.store.get("listsDropped").includes("ubo") && r.store.get("listsError") !== "");
ok("the attempts walk down one step at a time (not straight to 'no lists')", r.attempts.length === 4 && r.attempts[1].some((i) => i === "list_ubo") && r.attempts[1].length < r.attempts[0].length && r.attempts.at(-1).every((i) => !i.startsWith("list_")));
r = await scenario(1e9, ON);
ok("a later successful run clears the record", (r.store.get("listsDropped") || []).length === 0);

// 6.2.4: когато Chrome откаже и последния опит (само ядрото), нищо не се е сменило — Настройки не бива да
// казват „всички листи са изключени“. Грешката остава видима (listsError).
r = await scenario(5000, ON);
ok("every attempt refused (even the core alone): nothing is recorded as dropped, the error stays visible",
  Array.isArray(r.store.get("listsDropped")) && r.store.get("listsDropped").length === 0 && r.store.get("listsError") !== "" && r.enabled.length === 0);

// 6.2.4: два applyState един след друг (превключване от popup, докато стълбата още върви) не се преплитат —
// последният прочетен избор е и последният приложен.
{
  const mock = makeChrome({ storage: { enabled: true, lists: ON, allowlist: [] } });
  let enabled = new Set(), started;
  const firstCall = new Promise((res) => { started = res; });
  mock.chrome.declarativeNetRequest.updateEnabledRulesets = async ({ enableRulesetIds = [], disableRulesetIds = [] }) => {
    started(); // първият applyState вече е прочел избора си
    await new Promise((res) => setTimeout(res, 1)); // Chrome отговаря асинхронно
    const next = new Set(enabled); enableRulesetIds.forEach((i) => next.add(i)); disableRulesetIds.forEach((i) => next.delete(i));
    const total = [...next].reduce((n, id) => n + cost(id), 0);
    if (total > 31000) throw new Error("Rule count exceeded: " + total);
    enabled = next;
  };
  mock.chrome.declarativeNetRequest.getEnabledRulesets = async () => [...enabled];
  globalThis.chrome = mock.chrome;
  const first = bg.applyState(); // ON → стълбата: три опита
  await firstCall;
  mock.store.set("lists", {}); // потребителят изключва регионалните листи, докато стълбата върви
  const second = bg.applyState();
  await Promise.all([first, second]);
  ok("concurrent applyState runs one after another: the latest choice wins (no regional list left on)",
    !lst([...enabled]).some((i) => i.startsWith("list_reg-")) && (mock.store.get("listsDropped") || []).length === 0);
}

done();
