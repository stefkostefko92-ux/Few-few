// projects.mjs — реалните проекти: карта (ползва се и в хъба) + страница /proekti/ · /projects/ · /progetti/.
// Снимка = реален скрийншот (public/img/projects/<id>.webp); без снимка → типографска обложка със стека.
import { esc, jsonLd, ORG, PATHS, SITE } from "../lib/html.mjs";
import { I18N } from "../i18n/index.mjs";
import { PROJECTS, CASE_STUDY_PATH } from "../projects.mjs";
import { page, pageHead, crumbs, contact } from "./layout.mjs";

const initials = (name) => name.replace(/[„“"]/g, "").split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();

/** Един проект. full = ред на страницата (с фактите и стека); иначе — плоча в лентата на началната. */
export function projectCard(lang, pr, ui, full) {
  const t = pr.t[lang], p = ui.projects, h = full ? "h2" : "h3";
  const img = pr.shot
    ? `<img class="pj-shot" src="/img/projects/${pr.id}-sm.webp" srcset="/img/projects/${pr.id}-sm.webp 960w, /img/projects/${pr.id}.webp 1920w" sizes="${full ? "(max-width:900px) 92vw, 54vw" : "(max-width:640px) 80vw, 500px"}" alt="${esc(t.name)} — ${esc(t.category)}" width="960" height="600" loading="lazy" decoding="async">`
    : `<span class="pj-type" aria-hidden="true">${esc(initials(t.name))}</span>`;
  const cover = `<a class="pj-cover" href="${pr.url}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">${img}</a>`;
  const links = `<p class="pj-links"><a href="${pr.url}" target="_blank" rel="noopener" aria-label="${esc(p.visit)}: ${esc(t.name)}">${esc(p.visit)}</a>${pr.caseStudy ? `<a href="${CASE_STUDY_PATH[lang](pr.caseStudy)}" target="_blank" rel="noopener" aria-label="${esc(p.caseStudy)}: ${esc(t.name)}">${esc(p.caseStudy)}</a>` : ""}</p>`;
  if (!full) return `<article class="pj">${cover}<h3>${esc(t.name)}</h3><p class="cat">${esc(t.category)}</p><p>${esc(t.desc)}</p>${links}</article>`;
  return `<article class="pj">${cover}<div class="tx"><p class="cat">${esc(t.category)}</p><${h}>${esc(t.name)}</${h}><p>${esc(t.desc)}</p><ul class="pj-facts">${t.facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul><p class="st-l">${esc(p.stack)}: ${esc(pr.stack.join(", "))}</p>${links}</div></article>`;
}

function schema(lang, ui, path) {
  return jsonLd({ "@context": "https://schema.org", "@graph": [
    ORG,
    { "@type": "CollectionPage", "@id": SITE + path, url: SITE + path, name: ui.meta.projectsTitle, description: ui.meta.projectsDesc, inLanguage: lang, isPartOf: { "@id": `${SITE}/#website` }, publisher: { "@id": ORG["@id"] },
      hasPart: PROJECTS.map((pr) => ({ "@type": "CreativeWork", name: pr.t[lang].name, url: pr.url, about: pr.t[lang].category, description: pr.t[lang].desc, creator: { "@id": ORG["@id"] } })) },
    { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Carbon Stealth Portfolio", item: SITE + PATHS.hub[lang] }, { "@type": "ListItem", position: 2, name: ui.nav.projects, item: SITE + path }] },
  ] });
}

export function renderProjects(lang) {
  const ui = I18N[lang], p = ui.projects, path = PATHS.projects[lang];
  return page(lang, {
    title: ui.meta.projectsTitle, description: ui.meta.projectsDesc, keywords: ui.meta.projectsKeywords, path, paths: PATHS.projects, schema: schema(lang, ui, path), css: ["/assets/page.css"],
    main: pageHead(lang, { crumb: crumbs(lang, [[null, p.eyebrow]]), h1: p.title, lede: esc(p.pageLede), scene: "street" })
      + `<div class="pg">${PROJECTS.map((pr) => projectCard(lang, pr, ui, true)).join("")}</div>` + contact(lang, ui),
  });
}
