// a11y.mjs — декларация за достъпност (BG/EN/IT). Числата идват от a11y/report.json (tools/a11y.mjs) —
// реалният резултат от последната автоматична проверка; липсва ли докладът, редът с резултата не се показва.
import { esc, jsonLd, PATHS, SITE, ORG, dateFmt } from "../lib/html.mjs";
import { I18N } from "../i18n/index.mjs";
import { page, pageHead, crumbs, row } from "./layout.mjs";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REPORT_FILE = fileURLToPath(new URL("../../a11y/report.json", import.meta.url));
export const A11Y_REPORT = existsSync(REPORT_FILE) ? JSON.parse(readFileSync(REPORT_FILE, "utf8")) : null;

const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : `{${k}}`));

export function renderA11y(lang) {
  const ui = I18N[lang], a = ui.a11y, path = PATHS.a11y[lang];
  const r = A11Y_REPORT;
  const vars = r ? { date: dateFmt(r.date, lang), pages: r.summary.pages, errors: r.summary.errors, warnings: r.summary.warnings } : { date: "" };
  const list = (items) => `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  return page(lang, {
    title: a.title, description: a.metaDesc, keywords: a.keywords, path, paths: PATHS.a11y, css: ["/assets/page.css"], schema: jsonLd({ "@context": "https://schema.org", "@type": "WebPage", url: SITE + path, name: a.h1, inLanguage: lang, publisher: ORG, ...(r ? { dateModified: r.date } : {}) }),
    main: pageHead(lang, { crumb: crumbs(lang, [[null, a.eyebrow]]), h1: esc(a.h1), lede: esc(a.intro) })
      + `<div class="pg lgl">${row(esc(a.statusTitle), `<p>${esc(a.status)}</p>`)}${row(esc(a.checkTitle), `<p>${esc(a.checkLede)}</p>${r ? `<p class="a11y-result"><strong>${esc(fill(a.result, vars))}</strong></p>` : ""}`)}${row(esc(a.featuresTitle), list(a.features))}${row(esc(a.limitsTitle), list(a.limits))}${row(esc(a.feedbackTitle), `<p>${esc(a.feedback)}</p><p class="tiny">${esc(fill(a.prepared, vars))}</p>`)}</div>`,
  });
}
