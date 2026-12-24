#!/usr/bin/env python3
"""Заглавия, описания и ключови думи по адрес — един източник за страниците, които носят клиенти.

Фразите са проверени на 22.12.2026 с подсказките на Google (it/bg/en): хората наистина ги пишат. Обеми на
търсене няма — за тях трябва Search Console или Semrush. Всяка основна фраза принадлежи на ЕДНА страница,
за да не се състезават помежду си (виж docs/KEYWORDS.md).

Прави три неща на статичните страници:
  1. PAGES: <title>, description, keywords, og:/twitter: заглавие и описание, по желание H1;
  2. всяко друго заглавие над 60 знака губи наставката „| Carbon Stealth“ (Google я реже, а името на сайта
     и без това го показва отделно);
  3. хъбовете: картите веднага след H1 получават aria-level="2" (иначе нивото прескача от 1 на 3).
Цените идват от src/pricing.json. Идемпотентно. Пуска се след seo-keywords.py:  python3 scripts/seo-titles.py
Началната (/) не е тук: нейните тагове са в index.html.
"""
import glob
import html
import json
import re

BRAND = "Carbon Stealth"
MAX_TITLE = 60
DESC = (70, 165)

_p = json.load(open("src/pricing.json", encoding="utf-8"))
_price = {x["id"]: x["price"] for x in _p["tiers"] + _p["addons"]}


def eur(kind, lang):
    """€1.825 (it) · €1,825 (en) · €2190 (bg)"""
    n = _price[kind][lang]
    if n < 1000 or lang == "bg":
        return f"€{n}"
    return "€" + f"{n:,}".replace(",", "." if lang == "it" else ",")


def I(k): return eur(k, "it")
def E(k): return eur(k, "en")
def B(k): return eur(k, "bg")


# адрес: (title, description, [ключови думи без марката], H1 или None)
PAGES = {
 # ── италиански: услуги ──────────────────────────────────────────
 "/servizi/sviluppo-siti-web/": (
  f"Realizzazione siti web professionali da {I('start')} + IVA",
  f"Realizzazione siti web professionali con prezzi pubblici: landing page da {I('start')}, sito aziendale {I('business')} + IVA. SEO incluso, consegna in 10-15 giorni lavorativi.",
  ["realizzazione siti web", "realizzazione siti web professionali", "realizzazione siti web prezzi", "costo sito web aziendale", "sito vetrina", "web agency", "preventivo sito web"], None),
 "/servizi/ecommerce/": (
  f"Realizzazione siti e-commerce: prezzi da {I('ecommerce')} + IVA",
  f"Realizzazione siti e-commerce con WooCommerce, Shopify o React e Stripe, da {I('ecommerce')} + IVA. Più lingue e valute, pagamenti integrati. Preventivo in 24 ore.",
  ["realizzazione siti e-commerce", "realizzazione siti e-commerce prezzi", "costo sito e-commerce", "negozio online", "sviluppo e-commerce", "WooCommerce", "Shopify"], None),
 "/servizi/sviluppo-software/": (
  "Sviluppo software su misura: costi da €2.000",
  "Sviluppo software su misura per aziende: automazioni, integrazioni API, dashboard e web app. Costi da €2.000, preventivo gratuito in 24 ore.",
  ["sviluppo software su misura", "software su misura costo", "sviluppo web app", "costo sviluppo web app", "software house", "integrazione API", "automazione processi aziendali"], None),
 "/servizi/erp/": (
  "ERP per PMI e gestionale su misura: costo da €5.000",
  "Software ERP per PMI su misura: contabilità, magazzino, CRM e produzione. Già in uso presso un produttore italiano. Da €5.000, demo gratuita.",
  ["ERP per PMI", "software ERP per PMI", "ERP su misura", "gestionale su misura", "ERP produzione", "gestionale magazzino e produzione"], "ERP per PMI e gestionale su misura"),
 "/servizi/app-mobile/": (
  "Sviluppo app mobile iOS e Android: costi da €3.000",
  "Sviluppo app mobile per iOS e Android con React Native e Flutter, dal design alla pubblicazione negli store. Costi da €3.000, preventivo gratuito in 24 ore.",
  ["sviluppo app mobile", "costo sviluppo app mobile", "sviluppo app iOS e Android", "creare app aziendale", "React Native", "Flutter"], None),
 "/servizi/seo/": (
  "Ottimizzazione SEO e GEO: farsi trovare su Google e ChatGPT",
  f"Ottimizzazione SEO e GEO del sito per Google, Bing, ChatGPT e Perplexity: controllo tecnico, contenuti, dati strutturati, SEO locale. Da {I('seo')}/mese + IVA.",
  ["ottimizzazione SEO", "ottimizzazione SEO sito web", "ottimizzazione SEO e GEO", "SEO per AI", "posizionamento su Google", "SEO locale", "AEO"], "Ottimizzazione SEO e GEO per Google e le risposte AI"),
 "/servizi/hosting/": (
  f"Hosting gestito {I('hosting')}/mese, manutenzione sito {I('maintenance')} + IVA",
  f"Hosting gestito su server nell'UE da {I('hosting')}/mese + IVA e manutenzione del sito web a {I('maintenance')}/mese + IVA: SSL, backup giornalieri, aggiornamenti e monitoraggio.",
  ["hosting gestito", "manutenzione sito web", "manutenzione sito web costo", "contratto manutenzione sito web", "hosting VPS gestito", "hosting in Europa"], "Hosting gestito e manutenzione siti web"),
 # ── италиански: решения, браншове, инструменти ──────────────────
 "/soluzioni/": (
  "Soluzioni software, AI e web per aziende | Carbon Stealth",
  "Cinque aree: software gestionale ed ERP, reverse engineering e stampa 3D, siti web ed e-commerce, intelligenza artificiale per aziende, giochi browser.",
  ["soluzioni software per aziende", "software su misura per aziende", "intelligenza artificiale per aziende", "software gestionale", "reverse engineering", "siti web aziendali"], None),
 "/soluzioni/software-aziendale/": (
  "Software gestionale personalizzato ed ERP | Carbon Stealth",
  "Software gestionale personalizzato per aziende con processi propri: commesse, produzione, magazzino, fatture e ruoli in un unico sistema. ERP da €5.000.",
  ["software gestionale personalizzato", "gestionale personalizzato", "quanto costa un software gestionale personalizzato", "software aziendale", "gestionale commesse", "gestionale produzione"], "Software gestionale personalizzato per aziende"),
 "/soluzioni/tecnologia-industriale/": (
  "Reverse engineering 3D e stampa 3D ricambi | Carbon Stealth",
  "Reverse engineering 3D di pezzi meccanici, ricostruzione CAD, stampa 3D di ricambi e prototipi, software per file CNC (DXF e G-code). Preventivo gratuito.",
  ["reverse engineering 3D", "stampa 3D ricambi", "stampa 3D pezzi di ricambio", "ricostruzione CAD", "scansione 3D pezzi meccanici", "software CNC", "G-code"], "Reverse engineering, stampa 3D e software per la produzione"),
 "/soluzioni/siti-ecommerce/": (
  "Siti web aziendali ed e-commerce | Carbon Stealth",
  f"Siti web aziendali, negozi online, app e SEO con prezzi pubblici: sito da {I('start')}, e-commerce {I('ecommerce')} + IVA, 12 mesi di hosting in UE inclusi.",
  ["siti web aziendali", "sito web aziendale", "siti e-commerce", "negozio online", "web agency", "SEO"], None),
 "/soluzioni/intelligenza-artificiale/": (
  "Intelligenza artificiale per aziende: agenti e chatbot AI",
  "Agenti e chatbot AI per aziende e un LLM privato sul nostro server nell'UE per i dati riservati. Prima la sicurezza informatica, decide sempre una persona.",
  ["intelligenza artificiale per aziende", "agenti AI per aziende", "chatbot AI per aziende", "chatbot AI per sito web", "LLM privato", "AI on premise", "assistenza clienti con AI"], None),
 "/soluzioni/game-interattivo/": (
  "Sviluppo giochi browser multiplayer e anti-cheat",
  "Giochi browser multiplayer in tempo reale con le regole sul server: Nexus Dominion, MMO con React, Node.js, Socket.IO, PostgreSQL e Redis. E FiveM Bulgaria.",
  ["sviluppo giochi browser", "giochi browser multiplayer", "MMO browser", "anti-cheat FiveM", "risorse FiveM"], None),
 "/settori/ascensori/": (
  "Gestionale per ascensoristi: ERP, rilievi e siti B2B",
  "Software per ascensoristi e produttori di ascensori: ERP di produzione, rilievi impianti da telefono e siti B2B con catalogo. Tre sistemi reali in uso.",
  ["gestionale per ascensoristi", "software per ascensoristi", "software ascensori", "ERP produzione ascensori", "rilievo impianti ascensori", "sito web ascensoristi"], "Gestionale e software per ascensoristi"),
 "/settori/produzione-industria/": (
  "Gestionale produzione ed ERP per aziende manifatturiere",
  "Gestionale di produzione su misura per aziende manifatturiere: distinte base, ordini di lavoro, magazzino, fatture. Più sito B2B con catalogo. ERP da €5.000.",
  ["gestionale produzione", "software gestionale produzione", "gestionale produzione meccanica", "gestionale magazzino e produzione", "ERP produzione", "sito B2B con catalogo"], "Gestionale produzione, ERP e siti B2B per l'industria"),
 "/strumenti/preventivo/": (
  "Preventivo sito web online: calcola il prezzo gratis",
  "Preventivo sito web online e gratuito: scegli tipo di progetto, pagine e funzionalità e vedi subito una stima di prezzo per sito, e-commerce, app o ERP.",
  ["preventivo sito web", "preventivo sito web online", "preventivo sito web esempio", "calcolo costo sito web", "quanto costa un sito web", "preventivo e-commerce"], "Preventivo sito web online"),
 "/strumenti/": (
  "Strumenti gratuiti per siti web: preventivo e meta tag",
  "Strumenti online gratuiti per il tuo sito web: calcolatore di preventivo e generatore di meta tag. Funzionano nel browser, senza registrazione.",
  ["strumenti gratuiti sito web", "preventivo sito web online", "generatore meta tag", "strumenti SEO gratuiti", "calcolatore costo sito web"], "Strumenti gratuiti per il tuo sito web"),
 "/test/": (
  "Analisi sito web gratis online: velocità, SEO e AI",
  "Analisi del sito web gratis in 30 secondi: test velocità, SEO, Core Web Vitals e leggibilità per le AI, con i dati di Google PageSpeed Insights.",
  ["analisi sito web gratis", "analisi sito web online", "test velocità sito web", "analisi SEO gratis", "Core Web Vitals", "controllo sito web"], None),
 "/prezzi/": (
  f"Prezzi siti web 2026: da {I('start')}, sito aziendale {I('business')} + IVA",
  None,
  ["prezzi siti web", "realizzazione siti web prezzi", "costo sito web", "costo sito web aziendale", "prezzi e-commerce", "listino web agency"], None),
 "/portfolio/": (
  "Portfolio: 14 siti web e software online | Carbon Stealth",
  None,
  ["portfolio web agency", "esempi siti web aziendali", "progetti software su misura", "siti web realizzati", "case study"], None),

 # ── английски: услуги ───────────────────────────────────────────
 "/en/": (
  "Custom software, websites & AI for business | Carbon Stealth",
  f"Software company and web agency in Bulgaria, working across the EU: custom ERP and business software, websites from {E('start')} + VAT, online stores, apps and AI.",
  ["software company Bulgaria", "custom software for small business", "web design Bulgaria", "custom ERP software", "web agency", "AI for business"], None),
 "/en/services/web-development/": (
  f"Website design & development from {E('start')} + VAT",
  f"Website design and development with public prices: landing page from {E('start')}, business website {E('business')} + VAT. SEO included, delivered in 10-15 working days.",
  ["website design and development", "business website cost", "web design Bulgaria", "website development company", "landing page design", "multilingual website"], None),
 "/en/services/ecommerce/": (
  f"E-commerce website development from {E('ecommerce')} + VAT",
  f"E-commerce website development with WooCommerce, Shopify or React and Stripe, from {E('ecommerce')} + VAT. Several currencies and languages, payments built in.",
  ["e-commerce website development", "online store development", "ecommerce website cost", "WooCommerce development", "Shopify development", "Stripe integration"], None),
 "/en/services/software-development/": (
  "Custom software development: cost from €2,000",
  "Custom software development for small businesses: automation, API integrations, dashboards and web apps. Cost from €2,000, free quote within 24 hours.",
  ["custom software development", "custom software development cost", "custom software for small business", "web app development", "API integration", "business process automation"], None),
 "/en/services/erp/": (
  "Custom ERP software for small business from €5,000",
  "Custom ERP software for small and mid-sized companies: accounting, warehouse, CRM and production. In use at an Italian manufacturer. From €5,000, free demo.",
  ["custom ERP software", "custom ERP software development cost", "ERP for small business", "manufacturing ERP", "warehouse software", "business management software"], "Custom ERP and business management software"),
 "/en/services/mobile-apps/": (
  "Mobile app development for iOS and Android from €3,000",
  "Mobile app development for iOS and Android with React Native and Flutter, from design to store release. Cost from €3,000, free quote within 24 hours.",
  ["mobile app development", "mobile app development cost", "iOS app development", "Android app development", "React Native", "Flutter"], None),
 "/en/services/seo/": (
  "SEO and GEO services: visibility on Google and in AI search",
  f"SEO and GEO services for Google, Bing, ChatGPT and Perplexity: technical checks, content, structured data and local SEO. From {E('seo')}/month + VAT.",
  ["SEO services", "GEO services", "generative engine optimization", "SEO vs GEO", "AI search optimization", "local SEO", "AEO"], "SEO and GEO services for Google and AI search"),
 "/en/services/hosting/": (
  f"Managed hosting {E('hosting')}/month, website care {E('maintenance')} + VAT",
  f"Website hosting and maintenance services: managed hosting in the EU from {E('hosting')}/month and website maintenance at {E('maintenance')}/month + VAT, with SSL and daily backups.",
  ["website hosting and maintenance", "website maintenance cost per month", "managed hosting", "managed VPS hosting", "website maintenance services", "EU hosting"], "Managed hosting and website maintenance"),
 # ── английски: решения, браншове, инструменти ───────────────────
 "/en/solutions/": (
  "Software, AI and web solutions for business | Carbon Stealth",
  "Five areas of work: custom business software and ERP, reverse engineering and 3D printing, websites and e-commerce, AI for business and browser games.",
  ["software solutions for business", "custom business software", "AI for business", "reverse engineering services", "business websites", "browser games"], None),
 "/en/solutions/business-software/": (
  "Custom business management software & ERP | Carbon Stealth",
  "Custom business management software for companies with their own processes: orders, production, stock, invoices and roles in one system. ERP from €5,000.",
  ["custom business management software", "custom business software", "job order management", "production management software", "custom ERP", "inventory software"], "Custom business management software"),
 "/en/solutions/industrial-technology/": (
  "Reverse engineering & 3D printing services | Carbon Stealth",
  "Reverse engineering and 3D printing services: CAD reconstruction of parts, spare parts and prototypes, plus software that outputs CNC files (DXF, G-code).",
  ["reverse engineering and 3D printing services", "reverse engineering 3D printing", "3D printed spare parts", "CAD reconstruction", "CNC software", "DXF and G-code"], "Reverse engineering, 3D printing and software for production"),
 "/en/solutions/websites-ecommerce/": (
  "Business websites and online stores | Carbon Stealth",
  f"Business websites, online stores, apps and SEO with public prices: sites from {E('start')}, e-commerce {E('ecommerce')} + VAT, 12 months of EU hosting included.",
  ["business websites", "online stores", "business website cost", "ecommerce website", "web agency", "SEO"], None),
 "/en/solutions/artificial-intelligence/": (
  "AI agents and private LLM for business | Carbon Stealth",
  "AI agents, website chatbots and a private LLM on our EU server for confidential data. Cybersecurity first, and a person always makes the call.",
  ["AI agents for small business", "private LLM for business", "private LLM hosting", "AI chatbot for website", "AI customer support", "on premise AI", "penetration testing"], None),
 "/en/solutions/games-interactive/": (
  "Browser game development and anti-cheat | Carbon Stealth",
  None,
  ["browser game development", "multiplayer browser game", "browser MMO", "FiveM anti-cheat", "FiveM resources"], None),
 "/en/industries/ascensori/": (
  "Elevator company software: ERP, surveys and B2B sites",
  "Software for elevator and lift companies: production ERP, on-site surveys from a phone and B2B websites with a catalogue. Three real systems in use.",
  ["elevator company software", "lift company software", "lift management software", "elevator software", "elevator manufacturing ERP", "lift survey app"], "Software for elevator and lift companies"),
 "/en/industries/produzione-industria/": (
  "Production management software & ERP for manufacturers",
  "Custom production management software for manufacturers: bills of materials, work orders, stock and invoices, plus B2B websites with a catalogue. ERP from €5,000.",
  ["production management software", "manufacturing ERP", "ERP for small manufacturers", "work order software", "bill of materials software", "B2B website with catalogue"], "Production software, ERP and B2B websites for manufacturers"),
 "/en/tools/quote-calculator/": (
  "Website cost calculator: free online estimate",
  "Free website cost calculator: pick the project type, pages and features and see an instant price estimate for a website, online store, app or ERP.",
  ["website cost calculator", "website quote calculator", "website price calculator free", "ecommerce website cost calculator", "website cost estimator", "how much does a website cost"], "Website cost calculator"),
 "/en/tools/": (
  "Free website tools: cost calculator and meta tags",
  "Free online tools for your website: a website cost calculator and a meta tag generator. They run in your browser, with no sign-up.",
  ["free website tools", "website cost calculator", "meta tag generator", "free SEO tools", "Open Graph generator"], "Free tools for your website"),
 "/en/test/": (
  "Free website analysis: speed, SEO and AI readiness",
  "Free 30-second website analysis: speed test, SEO, Core Web Vitals and how well AI systems can read your pages, with Google PageSpeed Insights data.",
  ["free website analysis", "website speed test", "free SEO check", "Core Web Vitals test", "website checker"], None),
 "/en/pricing/": (
  f"Website pricing 2026: from {E('start')}, business site {E('business')} + VAT",
  None,
  ["website pricing", "how much does a website cost", "business website cost", "ecommerce website cost", "web agency prices", "website maintenance cost"], None),
 "/en/portfolio/": (
  "Portfolio: 14 live websites and software | Carbon Stealth",
  None,
  ["web agency portfolio", "business website examples", "custom software projects", "three.js website examples", "case studies"], None),

 # ── български: услуги ───────────────────────────────────────────
 "/bg/": (
  "Изработка на сайтове, софтуер и AI за фирми | Carbon Stealth",
  f"Софтуерна фирма и уеб агенция от България: изработка на сайтове от {B('start')} с ДДС, онлайн магазини, софтуер по поръчка, ERP системи и AI. Оферта до 24 часа.",
  ["изработка на сайтове", "софтуерна фирма", "фирма за софтуер", "софтуер по поръчка", "уеб агенция", "изработка на онлайн магазин", "ERP система"], None),
 "/bg/uslugi/web-razrabotka/": (
  f"Изработка на сайт: цени от {B('start')} с ДДС | Carbon Stealth",
  f"Изработка на уеб сайт с публични цени: лендинг страница от {B('start')}, фирмен сайт {B('business')} с ДДС. SEO е включено, готов за 10–15 работни дни.",
  ["изработка на сайт", "изработка на уеб сайт цена", "изработка на сайт цени", "направа на сайт", "фирмен сайт", "лендинг страница", "уеб дизайн"], "Изработка на сайт и уеб дизайн"),
 "/bg/uslugi/ecommerce/": (
  f"Изработка на онлайн магазин: цена от {B('ecommerce')} с ДДС",
  f"Изработка на онлайн магазин с WooCommerce, Shopify или React и Stripe от {B('ecommerce')} с ДДС. Няколко езика и валути, плащания с карта и наложен платеж.",
  ["изработка на онлайн магазин", "изработка на онлайн магазин цена", "онлайн магазин", "електронен магазин", "електронна търговия", "WooCommerce", "Shopify"], None),
 "/bg/uslugi/softuer/": (
  "Софтуер по поръчка за фирми от €2000 | Carbon Stealth",
  "Софтуер по поръчка за фирми: автоматизация, връзки между програми, табла за управление и уеб приложения. От €2000, безплатна оферта до 24 часа.",
  ["софтуер по поръчка", "софтуер за фирми", "разработка на софтуер", "уеб приложения", "автоматизация на процеси", "софтуерна фирма"], None),
 "/bg/geo/kyustendil/": (
  f"Изработка на сайт Кюстендил: цена от {B('start')} с ДДС",
  f"Изработка на сайтове, онлайн магазини и софтуер за фирми в Кюстендил. От {B('start')} с ДДС, безплатна оферта до 24 часа.",
  ["изработка на сайт Кюстендил", "изработка на сайт", "изработка на онлайн магазин", "уеб дизайн", "SEO оптимизация"], None),
 "/bg/uslugi/erp/": (
  "ERP система за малък и среден бизнес: цена от €5000",
  "ERP система по поръчка: счетоводство, склад, CRM и производство на едно място. Вече работи при италиански производител. Цена от €5000, безплатна демонстрация.",
  ["ERP система", "ERP система цена", "складов софтуер", "складова програма за производство", "софтуер за управление на производството", "програма за фактури"], "ERP системи и складов софтуер по поръчка"),
 "/bg/uslugi/seo/": (
  f"SEO оптимизация на сайт: цена от {B('seo')}/месец с ДДС",
  f"SEO оптимизация на сайт за Google, Bing, ChatGPT и Perplexity: техническа проверка, съдържание, структурирани данни, локално SEO. От {B('seo')}/месец с ДДС.",
  ["SEO оптимизация", "SEO оптимизация на сайт", "SEO оптимизация на сайт цена", "оптимизация за Google", "локално SEO", "GEO", "AEO"], "SEO оптимизация на сайт за Google и AI търсачки"),
 "/bg/uslugi/hosting/": (
  f"Поддръжка на сайт {B('maintenance')}/мес. и хостинг {B('hosting')}/мес. с ДДС",
  f"Поддръжка на сайт за {B('maintenance')} на месец и управляван хостинг в ЕС от {B('hosting')} на месец с ДДС: обновления, SSL, ежедневни бекъпи и мониторинг.",
  ["поддръжка на сайт", "цена за поддръжка на сайт", "месечна поддръжка на сайт", "поддръжка на WordPress сайт", "управляван хостинг", "уеб хостинг"], "Поддръжка на сайт и управляван хостинг"),
 "/bg/uslugi/mobilni-prilozheniya/": (
  "Изработка на мобилно приложение: цена от €3000",
  "Изработка на мобилно приложение за iOS и Android с React Native и Flutter – от дизайна до публикуването в магазините. Цена от €3000, оферта до 24 часа.",
  ["изработка на мобилно приложение", "изработка на мобилно приложение цена", "мобилно приложение", "приложение за Android", "приложение за iPhone", "Flutter"], "Изработка на мобилно приложение за iOS и Android"),
 # ── български: решения, браншове, инструменти ───────────────────
 "/bg/resheniya/": (
  "Софтуер, AI и сайтове за фирми: решения | Carbon Stealth",
  "Петте ни направления: бизнес софтуер и ERP, 3D сканиране и печат, сайтове и онлайн магазини, изкуствен интелект за фирми и браузър игри.",
  ["софтуер за фирми", "решения за бизнеса", "изкуствен интелект за фирми", "3D сканиране", "изработка на сайтове", "ERP система"], None),
 "/bg/resheniya/biznes-softuer/": (
  "Софтуер за склад, производство и фактури | Carbon Stealth",
  "Софтуер за управление на бизнеса по поръчка: поръчки, производство, склад, фактури и роли в една система. ERP от €5000 без ДДС.",
  ["софтуер за управление на бизнеса", "софтуер за склад", "складов софтуер", "софтуер за управление на производството", "програма за фактури", "бизнес софтуер"], "Бизнес софтуер за склад, производство и фактури"),
 "/bg/resheniya/industrialni-tehnologii/": (
  "3D сканиране, 3D печат и обратен инженеринг | Carbon Stealth",
  "3D сканиране и печат на части, прототипи и резервни части, CAD реконструкция без чертеж и софтуер за CNC файлове (DXF, G-code). Проекти: Korpora и Panev Ascensori.",
  ["3D сканиране", "3D сканиране и принтиране", "3D сканиране цена", "3D печат", "обратен инженеринг", "reverse engineering", "резервни части по поръчка", "CNC"], "3D сканиране, 3D печат и софтуер за производството"),
 "/bg/resheniya/saytove-i-magazini/": (
  "Фирмени сайтове и онлайн магазини | Carbon Stealth",
  f"Фирмени сайтове, онлайн магазини, приложения и SEO с публични цени: сайт от {B('start')}, магазин {B('ecommerce')} с ДДС, хостинг в ЕС за 12 месеца.",
  ["фирмен сайт", "онлайн магазин", "изработка на фирмен сайт", "уеб агенция", "SEO оптимизация", "мобилно приложение"], None),
 "/bg/resheniya/izkustven-intelekt/": (
  "AI чатбот и AI агенти за фирми | Carbon Stealth",
  "AI чатбот за сайт, AI агенти и частен LLM на наш сървър в ЕС за поверителни данни. Киберсигурността е на първо място, а решава винаги човек.",
  ["AI чатбот", "AI чатбот за сайт", "AI агенти", "AI агенти за фирми", "изкуствен интелект за фирми", "частен LLM", "тест за проникване"], None),
 "/bg/resheniya/igri-i-interaktiv/": (
  "Разработка на браузър игри и anti-cheat | Carbon Stealth",
  None,
  ["разработка на браузър игри", "мултиплейър игра", "браузър MMO", "FiveM anti-cheat", "FiveM сървър"], None),
 "/bg/branshove/ascensori/": (
  "Софтуер за асансьорни фирми: ERP, огледи, B2B сайт",
  "Софтуер за асансьорни фирми: ERP за производството, огледи на уредби от телефона и B2B сайтове с каталог. Три реални системи в употреба.",
  ["софтуер за асансьорни фирми", "софтуер за асансьори", "ERP за асансьори", "оглед на асансьорни уредби", "сайт за асансьорна фирма"], "Софтуер и сайтове за асансьорни фирми"),
 "/bg/branshove/produzione-industria/": (
  "Софтуер за управление на производството и ERP",
  "Софтуер за управление на производството по поръчка: спецификации, работни поръчки, склад и фактури, плюс B2B сайт с каталог. ERP от €5000.",
  ["софтуер за управление на производството", "складова програма за производство", "ERP за производство", "работни поръчки", "B2B сайт с каталог"], "Софтуер за управление на производството, ERP и B2B сайтове"),
 "/bg/instrumenti/kalkulator-oferta/": (
  "Калкулатор: цена за изработка на сайт | Carbon Stealth",
  "Безплатен калкулатор за цена на сайт: изберете тип проект, страници и функции и вижте веднага ориентировъчна цена за сайт, магазин, приложение или ERP.",
  ["цена за изработка на сайт", "изработка на сайт цена", "калкулатор за цена на сайт", "колко струва изработката на сайт", "колко струва онлайн магазин", "оферта за сайт"], "Калкулатор: цена за изработка на сайт"),
 "/bg/instrumenti/": (
  "Безплатни инструменти за сайт: цена и meta тагове",
  "Безплатни онлайн инструменти за вашия сайт: калкулатор за цена и генератор на meta тагове. Работят в браузъра, без регистрация.",
  ["безплатни инструменти за сайт", "калкулатор за цена на сайт", "генератор на meta тагове", "SEO инструменти", "Open Graph"], "Безплатни инструменти за вашия сайт"),
 "/bg/test/": (
  "Безплатен анализ на сайт: скорост, SEO и AI",
  "Безплатен анализ на сайт за 30 секунди: скорост, SEO, Core Web Vitals и доколко го четат AI системите, с данни от Google PageSpeed Insights.",
  ["анализ на сайт", "безплатен анализ на сайт", "тест за скорост на сайт", "SEO анализ", "Core Web Vitals"], None),
 "/bg/ceni/": (
  f"Цени за изработка на сайт 2026: от {B('start')} с ДДС",
  f"Цени за изработка на сайт: лендинг {B('start')}, фирмен сайт {B('business')}, премиум {B('premium')}, онлайн магазин {B('ecommerce')} – всички с 20% ДДС. Оферта до 24 часа.",
  ["изработка на сайт цени", "цени за изработка на сайт", "колко струва изработката на сайт", "цена на онлайн магазин", "фирмен сайт цена", "поддръжка на сайт цена"], None),
 "/bg/portfolio/": (
  "Портфолио: 14 сайта и системи на живо | Carbon Stealth",
  None,
  ["портфолио уеб агенция", "примери за фирмени сайтове", "софтуерни проекти", "изработени сайтове", "кейс стъдита"], None),

 # ── блог ────────────────────────────────────────────────────────
 "/blog/": (
  "Blog: costi dei siti web, ERP, SEO e AI | Carbon Stealth",
  "Guide pratiche per aziende: quanto costa un sito web, un e-commerce o un'app, quando serve un ERP, come farsi trovare su Google e nelle risposte AI.",
  ["quanto costa un sito web", "ERP per PMI", "guida SEO", "costo app mobile", "blog web agency"], "Blog: guide su siti web, software e SEO"),
 "/en/blog/": (
  "Blog: website costs, ERP, SEO and AI | Carbon Stealth",
  "Practical guides for businesses: what a website, online store or app costs, when you need an ERP, how to get found on Google and in AI answers.",
  ["how much does a website cost", "ERP for small business", "SEO guide", "app development cost", "web agency blog"], "Blog: guides on websites, software and SEO"),
 "/bg/blog/": (
  "Блог: цени на сайтове, ERP, SEO и AI | Carbon Stealth",
  "Практични ръководства за фирми: колко струва сайт, онлайн магазин или приложение, кога ви трябва ERP и как да ви намират в Google и в AI отговорите.",
  ["колко струва изработката на сайт", "ERP система какво е", "SEO за малкия бизнес", "мобилно приложение цена", "блог уеб агенция"], "Блог: ръководства за сайтове, софтуер и SEO"),
 "/blog/erp-per-pmi/": (None, None, ["ERP per PMI", "software ERP per PMI", "quanto costa un ERP", "ERP su misura", "gestionale o ERP", "ERP produzione"], None),
 "/en/blog/erp-per-pmi/": (None, None, ["ERP for small business", "custom ERP software development cost", "when do you need an ERP", "custom ERP", "ERP for manufacturers"], None),
 "/bg/blog/erp-per-pmi/": (None, None, ["ERP система за малка фирма", "ERP система цена", "ERP система какво е", "софтуер за производство", "складов софтуер"], None),
 "/blog/aeo-guida-completa/": (None, None, ["come comparire su ChatGPT", "essere citati da ChatGPT", "differenza tra SEO GEO e AEO", "ottimizzazione SEO per AI", "GEO", "AEO"], None),
 "/en/blog/aeo-guida-completa/": (None, None, ["how to get your website cited by ChatGPT", "SEO vs GEO vs AEO", "what is AEO", "generative engine optimization", "AI search optimization"], None),
 "/bg/blog/aeo-guida-completa/": (None, None, ["как да ви цитира ChatGPT", "SEO GEO AEO", "какво е AEO", "оптимизация за ChatGPT", "AI търсачки"], None),
 "/blog/react-seo-2026/": (None, None, ["React SEO", "SEO per siti React", "prerendering React", "Next.js SEO", "JavaScript SEO", "SSR o SSG"], None),
 "/en/blog/react-seo-2026/": (None, None, ["React SEO best practices", "React SEO", "React prerendering", "Next.js SEO", "JavaScript SEO", "SSR vs SSG"], None),
 "/bg/blog/react-seo-2026/": (None, None, ["React SEO", "SEO за React сайт", "prerendering", "Next.js SEO", "JavaScript SEO"], None),
 "/blog/threejs-corporate-websites/": (None, None, ["Three.js", "siti web 3D", "Three.js esempi", "sito aziendale 3D", "WebGL", "configuratore 3D"], None),
 "/en/blog/threejs-corporate-websites/": (None, None, ["three.js website examples", "3D website", "Three.js performance", "WebGL website", "3D product viewer"], None),
 "/bg/blog/threejs-corporate-websites/": (None, None, ["Three.js", "3D сайт", "фирмен сайт с 3D", "WebGL", "3D изглед на продукт"], None),
 "/blog/fivem-anticheat-guide/": (None, None, ["anti cheat FiveM", "anti cheat FiveM ESX", "anti cheat FiveM QBCore", "script anti cheat FiveM", "sicurezza server FiveM"], None),
 "/en/blog/fivem-anticheat-guide/": (None, None, ["FiveM anti cheat", "FiveM anti cheat script", "FiveM anti cheat system", "ESX anti cheat", "QBCore anti cheat", "FiveM server security"], None),
 "/bg/blog/fivem-anticheat-guide/": (None, None, ["FiveM anti cheat", "защита на FiveM сървър", "ESX anti cheat", "QBCore anti cheat", "FiveM скриптове"], None),
}

# къси/дълги описания без друга промяна
DESCRIPTIONS = {
 "/en/cookie/": "Cookie policy of Carbon Stealth VCC: which cookies the site uses, how long they last, how to change your choice and how to withdraw consent.",
 "/termini/": "Termini e condizioni di servizio di Carbon Stealth VCC: preventivi, pagamenti, consegna, assistenza, responsabilità e legge applicabile.",
 "/blog/google-business-profile-guida/": "Google Business Profile: come farti trovare nelle ricerche locali con configurazione, recensioni, foto e post, e gli errori che fanno perdere posizioni.",
 "/bg/blog/email-marketing-pmi/": "Имейл маркетинг за малкия бизнес стъпка по стъпка: как се събира списък, кой инструмент да изберете и как да пишете имейли, които се отварят.",
 "/bg/blog/reverse-engineering-stampa-3d/": "Как reverse engineering и 3D печатът връщат спрени от производство резервни части: от счупената част през CAD модела до готовия детайл.",
 "/en/industries/studi-medici/": f"Website, online booking, schedule management and privacy compliance for clinics, dentists and medical practices. From {E('start')} + VAT, quote in 24 hours.",
 "/en/industries/servizi-professionali/": f"Website, consultation booking, client management and invoicing for consultants, accountants and firms. From {E('start')} + VAT, quote in 24 hours.",
 "/en/case-studies/treti-mart/": "Treti Mart case study: a Bulgarian marketplace for vehicles, real estate and services with free ads and secure payments, on React, Node.js and Stripe.",
}

HUBS = [p + "index.html" for p in (
 "public/case-study/", "public/en/case-studies/", "public/bg/keys-studii/", "public/settori/", "public/en/industries/", "public/bg/branshove/",
 "public/soluzioni/", "public/en/solutions/", "public/bg/resheniya/", "public/blog/", "public/en/blog/", "public/bg/blog/",
 "public/glossario/", "public/en/glossary/", "public/bg/rechnik/", "public/strumenti/", "public/en/tools/", "public/bg/instrumenti/")]

def esc(s):
    return html.escape(s, quote=True)


def meta(s, attr, name, value):
    """Сменя content на съществуващ meta таг; липсващ не се добавя."""
    return re.sub(rf'(<meta {attr}="{re.escape(name)}" content=")[^"]*(")', lambda m: m.group(1) + esc(value) + m.group(2), s)


def set_title(s, t):
    s = re.sub(r"<title>.*?</title>", lambda m: f"<title>{html.escape(t, quote=False)}</title>", s, count=1, flags=re.S)
    return meta(meta(s, "property", "og:title", t), "name", "twitter:title", t)


def set_desc(s, d):
    for attr, name in (("name", "description"), ("property", "og:description"), ("name", "twitter:description")):
        s = meta(s, attr, name, d)
    return s


def set_keywords(s, kws):
    kws = [k for k in kws if k != BRAND] + [BRAND]
    assert len(kws) >= 5, kws
    if 'name="keywords"' in s:
        return meta(s, "name", "keywords", ", ".join(kws))
    tag = f'<meta name="keywords" content="{esc(", ".join(kws))}">'
    return re.sub(r'(<meta name="description" content="[^"]*"\s*/?>)', lambda m: m.group(1) + "\n" + tag, s, count=1)


def short(t):
    """Маха марката от заглавие, което Google би отрязал."""
    if len(t) <= MAX_TITLE:
        return t
    return re.sub(r"\s*(\||–|—)\s*Carbon Stealth( VCC)?$", "", t)


def hub(s):
    """H1 → H3 прескача ниво: картите преди първия H2 се обявяват за ниво 2; видът не се пипа."""
    a, first = s.find("<h1"), s.find("<h2")
    end = first if first > a else len(s)
    return s[:a] + s[a:end].replace("<h3>", '<h3 aria-level="2">') + s[end:]


def main():
    seen, changed = {}, 0
    for url, (t, d, kw, h1) in PAGES.items():
        assert t is None or len(t) <= MAX_TITLE, f"{url}: {len(t)} знака — {t}"
        assert d is None or DESC[0] <= len(d) <= DESC[1], f"{url}: описание {len(d)} знака"
    for f in sorted(glob.glob("public/**/*.html", recursive=True)):
        s = o = open(f, encoding="utf-8").read()
        if "<title>" not in s:
            continue
        url = "/" + f[len("public/"):].replace("index.html", "")
        t, d, kw, h1 = PAGES.get(url, (None, None, None, None))
        d = d or DESCRIPTIONS.get(url)
        old = html.unescape(re.search(r"<title>(.*?)</title>", s, re.S).group(1))
        new = t or short(old)
        if new != old:
            s = set_title(s, new)
        elif t:
            s = set_title(s, t)            # og/twitter да са същите
        if d:
            s = set_desc(s, d)
        if kw:
            s = set_keywords(s, kw)
        if h1:
            s = re.sub(r"(<h1[^>]*>).*?(</h1>)", lambda m: m.group(1) + html.escape(h1, quote=False) + m.group(2), s, count=1, flags=re.S)
        if f in HUBS:
            s = hub(s)
        if s != o:
            open(f, "w", encoding="utf-8").write(s)
            changed += 1
        seen[url] = True
    missing = [u for u in list(PAGES) + list(DESCRIPTIONS) if u not in seen]
    assert not missing, f"няма такива страници: {missing}"
    print(f"seo-titles: {len(PAGES)} страници в картата, променени {changed} файла")


if __name__ == "__main__":
    main()
