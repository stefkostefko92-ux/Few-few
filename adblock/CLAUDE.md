# Supreme AdBlock — `adblock/`

Chrome extension (Manifest V3) за блокиране на реклами. Част от моно-репото на
Carbon Stealth; няма общ код с другите продукти.

- **Стек:** vanilla JS (без билд стъпка), `declarativeNetRequest` + content scripts.
- **Домейн:** самостоятелно разширение · публикува се в Chrome Web Store.
- **Език:** UI е на английски (глобална аудитория); коментарите/комитите на BG.

## Структура

```
manifest.json           MV3 конфигурация (версията живее само тук + package.json)
background.js           service worker — рулсети, allowlist, статистики, съобщения
theme.js                прилага Carbon Stealth / светла тема
content.js / .css       козметика (вкл. процедурни селектори) + Smart Detection
cosmetic_generic.css    EasyList генерична козметика (гейтната с html[data-tbab-on])
meta.js                 Facebook / Instagram / Threads sponsored постове (етикетът за екранния четец, ~70 езика)
gpc.js + rules/gpc.json Global Privacy Control: navigator.globalPrivacyControl (MAIN, регистриран от SW) +
                        Sec-GPC: 1 (статичен рулсет, приоритет 1 — разрешен сайт/пауза са над него)
cookies.js / .css       затваряне на cookie/consent банери (вкл. Shadow DOM)
antiadblock.js / .css   махане на "disable adblocker" стени
picker.js / .css        element picker (ръчно скриване) + zapper (еднократно)
scriptlets/             scriptlet engine (##+js): policy.js (ЕДИНСТВЕН източник на
                        политиката — инлайнва се в engine-а, importScripts в SW, content
                        script ПРЕДИ content.js в изолирания свят, vm в билда) + engine.js
                        (clean-room код) + list.txt (данни) → main.js
                        (пече се от build_scriptlets.mjs; MAIN world при document_start) + ubo/dNN.js + ubo_engine.js
                        (6.5: данните на uBO по домейн от първо ниво — `sa-ubo-dNN` на `*://*.<tld>/*` по ubo_index.json,
                        всички рамки; низове: 256 кофи по FNV-1a на хоста + директивите по 32 на низ, `tools/ubo_data.mjs`;
                        engine-ът в ролята „парче“ търси само веригата от хостове на страницата (`uboLookup`) и спира ПРЕДИ
                        политиката, ако я няма. Разборът струва ~7 µs на KB във всяка рамка — .com е 476 KB (не се дели
                        с шаблон), другите TLD са в групи ≤ 64 KB. До 6.4: 64 парчета на 16 817 шаблона — Chrome копира
                        всеки регистриран шаблон във всеки renderer, ~9 MB на процес на страница; не връщай шаблони по хост)
youtube_loader.js       подава live добавките (данни) на youtube_main чрез DOM събитие
youtube_main.js         MAIN world (регистриран от SW) — маха рекламите от player/feed отговорите като текст;
                        5.7: скок над вшита реклама (SSAP), формите на /player след отказ, „abnormality“ колбекът
youtube_skip.js         auto-skip + enforcement fallback (видеото винаги зарежда)
youtube.css             (manifest) само backdrop/scroll на enforcement диалога — остава и при bypass
youtube_ads.css         рекламните UI елементи на YouTube — регистрира го SW заедно с youtube_main (sa-youtube-css)
twitch_main.js          MAIN world (регистриран от SW, sa-twitch) — обвива Worker-а на плейъра; вшитите реклами в HLS →
                        чист поток от друг тип плейър, иначе рекламните сегменти се махат
rules/                  DNR статични правила: ad_rules + youtube_rules +
                        easylist/easyprivacy/urlhaus/removeparam (билднати от
                        tools/build_filters.mjs) + козметичен bundle + counts
lib/who.js · rules/who.json  6.0 „Кого спряхме“ (Настройки): блокираните заявки по компания и ден, 31 дни, само на
                        устройството. Chrome казва само КОЕ правило е блокирало — rules/who.json („правило → компания“)
                        се ГЕНЕРИРА: `node tools/build_who.mjs` след build_filters/generate_rules и след промяна на
                        popup/companies.js (`--check` е в tests/who.test.mjs); броенето е в refreshBadge (getMatchedRules,
                        по timeStamp, белегът на раздела в storage.session), картата — options/who.js
search_trackers.js · rules/site_trackers.json  6.2.0 „Тракери в търсенето“: значка „Тракери: N“ до резултатите в
                        Google/Bing/DuckDuckGo (manifest, include_globs, idle, само top frame). Данните — WhoTracks.me
                        (CC BY 4.0) през `node tools/build_search_trackers.mjs` (пише и блока в THIRD_PARTY_NOTICES;
                        build_filters го пази). Страницата пита SW (`searchTrackers` — content-script съобщение); SW
                        отговаря само от пакета и само ако функцията е включена, няма пауза, сайтът не е разрешен и не
                        е на Basic. Селекторите могат да дойдат от liveConfig.search (данни, без `<>{}`).
icons/ui/ · server/img/ PNG маски вместо SVG (правилото „никога SVG“, 6.2.0): `tools/ui_icons.mjs` ги рисува (Path2D в
                        Chromium); `tests/no-svg.test.mjs` пада при `<svg`/`.svg`. Нова икона = ред в ui_icons.mjs.
lib/managed.js          6.1 политики за организации (managed_schema.json): clean/apply/allows/locks; UI — options/managed.js
lib/modes.js            6.0 режими Basic/Standard/Strict (глобално + `siteModes` по сайт): чист планер (SA_MODES) —
                        кои страницови скриптове къде (`pageScriptPlan`, id `sa-page-*`); SW, Firefox background,
                        manifest-ът преди meta.js и tests/modes.test.mjs го ползват
lib/foreign.js          внос от uBlock Origin / AdGuard / Adblock Plus (Настройки + welcome): само разделя
                        текста на сайтове и редове; SW проверява всичко отново (`importForeign` →
                        parseImportedList — правило с път НИКОГА не става блок на целия домейн)
lib/abp2dnr.js          ЕДИНСТВЕН ABP/uBO → DNR конвертор (класически скрипт, root.ABP2DNR):
                        билдът го ползва през vm, SW през importScripts (листите от автора)
popup/ · options/       UI (popup + настройки; карти „Филтър-листи" и „Фокус"). Popup-ът има 3D щит:
                        popup/img/*.webp = ПРЕРЕНДЕРИРАН three.js (tools/popup_shield3d.mjs, комитва се;
                        статичен кадър в CSS, показва се веднага), popup/shield3d.js = ~8 KB собствен
                        WebGL2 (без библиотека) САМО за преосветяване по курсора — след първото
                        рисуване, не при reduced-motion/-data/автоматизация/софтуерен GL. Състоянието
                        идва от `#hero[data-state]` (protected|paused|off|allowed), пише го popup.js.
                        Liquid Glass 2: фонът е жив — popup/aurora.js (canvas 2D, метабол петна, зарежда го
                        popup.js СЛЕД първото рисуване; първият кадър е CSS body::before; reduced-motion → статичен кадър;
                        палитрата се чете от --lq-* ) + стъкло с дебелина (::before тяло + ::after ръб със свой backdrop-filter —
                        НЕ влагай backdrop-filter в родител с backdrop-filter: би бил корен и детето не вижда фона) +
                        --mx/--my от popup.js. Текстът върху петната се мери по пиксели (--plate), не само с axe.
                        prefers-reduced-transparency → плътни панели.
                        НЕ ползвай localStorage в popup-а (първият достъп ~40 ms) и не връщай three.js в пакета.
                        **↶ N** (5.5.0, отмяна на picker-а) е бутон до „Скрий елемент“, не отделен ред: пълното
                        изречение е aria-label/title; ако редът прелее, `.actions.squeeze` оставя на Settings само
                        зъбното колело (fitPopup()). Отделен ред за нещо ново = над 600 px на 9 езика (измерено).
                        **Таван 600 px** (Chrome): fitPopup() стяга отстоянията (`html.tight`) само ако съдържанието
                        го мине, а долната лента остава само с икони (`.foot.compact`); всичките 73 локала — гейт в
                        tests/browser/popup-fit.browser.mjs. Нещо ново в popup-а → провери там, не само на английски.
                        **Отзив в CWS (5.1.8):** ★ в долната лента + карта (лист отдолу, покритото — inert), най-много
                        2 пъти през ≥ 60 дни, след ≥ 7 дни и ≥ 1000 блокирани, само при работеща защита. Решава SW
                        (`reviewDue`/`reviewUrl` — линк само при инсталация от CWS), popup-ът рисува; ключът
                        `reviewAsk` в Настройки маха всичко. БЕЗ стимули, без филтър по мнение, никога по сайтовете
                        или като известие (CWS Program Policies) — не добавяй „оцени с 5 звезди“ или награди.
                        **Картите (5.6):** „Сайтовете се чупят?“ (helpDue — веднъж, при признаци) и месечната разписка
                        (receiptOf — веднъж на месец, данните „около“) са същият лист; **най-много една карта на отваряне,
                        отзивът с предимство** (showCard), а reviewDue НЕ гледа признаците (иначе е филтър по мнение) —
                        гейт в tests/cards.test.mjs. „Сподели“ копира чистия адрес на листинга само за CWS инсталация.
                        **YouTube bypass (6.5.1):** на раздел с YouTube, докато рекламите там са разрешени (`getStats.ytBypass`),
                        същият лист казва докога + „Try again now“ (`ytBypassEnd` → SW, презарежда раздела); идва след отзива,
                        но SW не иска отзив на такъв раздел (`reviewAsk` гледа `ytHere`). 6.6.0: `ytBypass.clip` → „…on this video“, само на раздела с този клип. Никога вграден ред — 595 px от 600.
blocked/                страницата вместо опасен сайт: динамично redirect правило (regexSubstitution →
                        chrome.runtime.getURL — затова е WAR БЕЗ use_dynamic_url), приоритет 2 (под разрешен сайт,
                        пауза и YouTube bypass). „Продължи“ само през SW (`proceedDangerous`: http(s), хост от URLhaus)
                        → едно session allow правило; в рамка страницата не прави нищо (click-jacking). Статичното
                        правило на URLhaus без resourceTypes НЕ хваща main_frame — затова съществува това.
report/                 „Сайтът е счупен?" — бързи поправки (вкл. „за 1 час“ → allowUntil + аларма allow-expire) + mailto доклад
welcome/                първо пускане: бързи избори (setFeatures/setList — features се праща ЦЯЛ), вносът, клавишите
icons/ · _locales/      икони · локализация
tools/                  build_filters.mjs (EasyList→DNR + каталога tools/lists.json → rules/list_<id>.json,
                        rules/cosmetic_<id>.json, rules/cosmetic/<id>/NN.json + keys.bin, rules/lists.json, THIRD_PARTY_NOTICES.txt;
                        синхронизира rule_resources в manifest-а) + build_scriptlets.mjs (+ uBO scriptlet-ите в
                        scriptlets/ubo/dNN.js по TLD) + генератори + package.sh (Chrome + Firefox zip)
                        + compare_blockers.mjs (публични тестове срещу конкурентите — числата за landing-а)
                        + promo/ (промо клипове в стила на boy/: film.html 16:9 за YouTube/сайта/CWS (`--cut store`
                        — без сравнение и без „free“) + film-social.html 9:16 за Reels/TikTok/Shorts (`--cut social`:
                        hook „рекламата умира“ в първата секунда, loop, −14 LUFS, корица, 4:5 изрез; „Free“ и
                        рекламният плейър — НИКОГА в медиите на CWS) + timeline.json; бурята идва от
                        server/index.html, popup/панелите от store генератора, звукът е генериран;
                        `PW_ROOT=$(npm root -g) PYTHONPATH=<numpy> FFMPEG=$(command -v ffmpeg) node tools/promo/render.mjs [--cut social]`;
                        caption-и и правила за публикуване → docs/SOCIAL.md)
                        **Клиповете НЕ се обновяват повече** (решение на собственика, 2026-10-15): нито при нова
                        версия, нито при промяна в popup-а/сайта/текстовете — не пускай render.mjs, не предлагай
                        нов рендер и не пиши стъпки „смени клипа“ в кита/документите. Последният рендер е store
                        cut 5.1.8. Инструментите остават в репото само за изрично искане на собственика.
                        Изрично искане 2026-12-01 → cut `youtube` (film-youtube.html + .js, 42 s, ъпдейтите
                        6.0 → 6.2.0, по-грубият: удари/тръс/тъмен удар, бийт; без SVG — пукнатините са canvas;
                        сравнението с източник и дата; гейт tests/promo.test.mjs). Новите звуци в audio.py
                        (slam/hit/riser/glitch, beat, ducks, rain/drone) са само за cut, който ги поиска —
                        звукът на старите три е байт по байт същият. Музиката (`music.py`, хибриден трейлър:
                        струнни ostinato, валдхорни/тромбони, брас, хор, тимпани/тайко, барабани, пиано) е
                        композирана в код и се свири от ЗАПИСАНИ инструменти — MuseScore General през FluidSynth
                        (`midi.py`; `apt-get install fluidsynth musescore-general-soundfont`); синтезът звучеше като
                        игра от 80-те (собственикът, 2026-12-01) — не връщай осцилаторите за мелодия/акорди.
                        + popup_shield3d.mjs (three.js от CDN САМО в инструмента → popup/img/; `PW_ROOT=$(npm root -g) node tools/popup_shield3d.mjs`;
                        `--hero <png>` = голям щит за промото)
                        + store_promo.mjs (промо плочка 440×280 + marquee 1400×560: 3D щитът, ударен от мълния — БЕЗ текст,
                        наситени, запълнени; правилата на Google „Supplying Images“) + generate_icons.py (иконите; 128 = 96×96
                        рисунка + 16 px отстъп + светъл ореол само по външния силует — install диалогът и магазинът)
                        + e2e_redirect.mjs (истински Chromium през Playwright: DNR redirect → resources/*
                        smoke; `PW_ROOT=$(npm root -g) node tools/e2e_redirect.mjs "$PWD" <url> <global>`)
tests/                  npm test — engine/билд/DNR/паритет на политиката (нула зависимости)
store/ · docs/          store графики + листинг/submission текстове. Скрийншотите: `python3 store/screenshots/build.py`
                        (английските, комитват се) и `--locales` (другите 62 езика на магазина → dist/, JPEG,
                        надписи в store/screenshots/i18n.json, нужни са Noto шрифтовете) — минимум текст, истинският
                        popup на съответния език. store/cws-unlisted.json = 10-те езика, които магазинът не показва.
server/                 сайтът adblock.carbonstealth.eu: index, privacy, support, youtube-ad-blocker,
                        cookie-banner-blocker, ublock-origin-alternative, for-it-admins, how-we-measure, accessibility,
                        press, status, bye (+ sitemap, llms.txt, robots, filters.json, sources/). Страниците по намерение
                        (permissions, block-youtube-shorts, pop-up-blocker, malware-protection, block-trackers,
                        manifest-v3-ad-blockers, twitch-ad-blocker, compare, vs-*) се ГЕНЕРИРАТ: `node tools/site_pages.mjs`
                        от tools/site-pages/pages.mjs (`--check` в site.test) — не ги пипай на ръка; твърдения за
                        конкуренти — само с източник и дата. **Нова страница =**
                        кратък адрес в nginx.conf И Caddyfile + файлът в списъка на deploy/autodeploy.sh + IndexNow
                        `urlList` там + llms.txt + `node tools/sitemap.mjs` (sitemap.xml се ГЕНЕРИРА от страниците: без
                        noindex, lastmod = dateModified, hreflang на езиковата група) — `tests/site.test.mjs` гейтва
                        всичко това. **/status** се генерира: `node tools/status_page.mjs` (версия, листите, filters.json,
                        ръчният ред за YouTube от tools/status.json — сменѝ го след ръчна проверка и пусни генератора).
                        **Езиковите страници** server/<bg|de|it|es|fr|pt-br>/index.html се ГЕНЕРИРАТ:
                        `node tools/site_lang.mjs` от tools/site-lang/<език>.json (en.json е източникът) със стиловете
                        на youtube-ad-blocker.html — не ги пипай на ръка (`--check` е в site.test). hreflang групата
                        (английската + 6 + x-default) е взаимна; нов език = JSON + LANGS в генератора + `for l in`
                        в autodeploy.sh + nginx/Caddy `/<език>` → `/<език>/` + IndexNow + sitemap + llms.txt.
                        **/bye** (5.5.1) — страницата след деинсталиране (`setUninstallURL`, фиксиран адрес БЕЗ
                        параметри): `noindex` → сервира се (nginx/Caddy/deploy), но НЕ е в sitemap, IndexNow и
                        llms.txt; site.test пази и двете посоки. Без скрипт, без форма, без брояч на причините.
                        **UTM:** всеки `<a>` към CWS носи затворения речник от `docs/METRICS.md`
                        (`utm_source=site&utm_medium=<страница>`, езиковите — `home_<език>`); JSON-LD — чистия адрес.
                        Нова стойност = ред в METRICS.md първо (site.test). Без брояч/GA4 на сайта, без UTM изключение
                        в removeparam.
```

## Качествен гейт (преди „готово")

```
node -c *.js popup/*.js options/*.js tools/*.mjs   # syntax на всички скриптове
python3 -c "import json; json.load(...)"     # валиден manifest/rules/locale
npm test                                      # tests/: engine + билд + DNR правила + YouTube + cookies
PW_ROOT=$(npm root -g) npm run test:browser   # реален Chromium: cookies.js фикстури + истинското разширение + YouTube + back/forward
                                              # cache + axe (WCAG 2.2 AA, popup (и с картата за отзив)/настройки/welcome/report, двете
                                              # теми; axe-core през AXE_PATH или до Playwright) + молбата за отзив + popup ≤ 600 px на
                                              # 73 локала — не е в CI
PW_ROOT=$(npm root -g) npm run landing:assets # server/*.webp: бранд щитът + РЕАЛНИЯТ popup (след промяна на popup/версия)
PW_ROOT=$(npm root -g) node tools/perf_speedtest.mjs [--old <разархивиран zip>]  # цена на главната нишка (Speedtest-подобно); след промяна в content scripts/CSS
node tools/build_scriptlets.mjs --check       # scriptlets/main.js свеж спрямо list.txt
bash tools/package.sh                         # билд + самопроверка на пакета; пада, ако вградена листа е по-стара от 14 дни (tools/lists_age.mjs; URLhaus — предупреждение, 90 дни — отказ)
PW_ROOT=$(npm root -g) node tools/twitch_check.mjs  # ПРЕДИ издание, ръчно, на живо: worker-ът на плейъра още има amazon-ivs-wasmworker и нашата обвивка го подменя; twitchWorker чисти жив рекламен плейлист (изход 3 = не е имало реклама — пусни пак). Не е в CI
```

## Инварианти (не чупи)

- **Режими (6.0).** content.js/.css, cosmetic_generic.css, cookies, antiadblock и picker НЕ са в manifest-а:
  SW ги регистрира по `lib/modes.js` (`syncPageScripts`, persistAcrossSessions). Basic — нищо наше на страницата
  (и без main.js/uBO данните/gpc.js, без meta.js; YouTube/Twitch остават — свой превключвател: изключват се САМО
  за разрешен сайт, никога по Basic — 6.1.1, гейт в tests/twitch.test.mjs + youtube.browser); Standard — само
  top frame + cookies.js в рамките на CMP-тата (`CMP_FRAME_HOSTS` == регекса в cookies.js, гейт); Strict — всички
  рамки (поведението на 5.8). **main.js следва същия план** (`-content` записите: Standard — главната рамка,
  Strict — всички, id `sa-scriptlets[-strict|-standard]`); uBO данните (`sa-ubo-dNN`) остават във всички рамки (поправки по
  хост). **Изключение от Basic (честно):** uBO entity данните
  (`scriptlets/ubo/entities.js`, `example.*`) са статичен manifest скрипт с ~1 600 `include_globs` (MAIN, всички рамки) и се
  зареждат на съвпадащите хостове и при Basic — по-тесен механизъм няма (`registerContentScripts` няма `includeGlobs`, а
  шаблон за съвпадение не замества наставката). Преместването им при `main.js` (6.2.3 опит) струваше +0,7 MB на всяка Standard
  страница и CPU на всяко зареждане — отхвърлено. Нов страницов скрипт = ред в `PAGE_SCRIPTS`, не в manifest-а. Всяко писане на mode/siteModes вика
  `syncPageScripts` + `syncScriptlets` само (без storage слушател — двойна работа: всяко scripting извикване
  струва на Chrome ~0,6 s, смяна на режим ≈ 2 s). И двете минават през ЕДНА опашка (`scriptingChain`), всяко
  извикване — през `scripting()` с таймаут 20 s (обещание, което Chrome не разреши, не държи опашката вечно), и
  не пипат нищо, ако вече е регистрирано точно така (`sameRegistrations` — всеки старт на браузъра). Popup-ът
  има ЕДИН ред „Protection here“ — заместил „Hide ad boxes here“ (старият `noCosmetics` се сгъва в Basic при
  ъпдейт/внос, `foldNoCosmetics`); нов ред = над 600 px. Гейт: tests/modes.test.mjs + extension.browser (режимите
  в истински Chromium).

- **Броене (6.1).** „Блокирани“, значката, дневната графика, „спестени“ и „Кого спряхме“ броят САМО блокиращи
  правила: `getMatchedRules` докладва и изключенията на листите, allowlist-а, паузата и хедърите (GPC/Topics върху
  всяка заявка — 1 блокирана заявка показваше 7). `blocks()` = `logListKey() !== null` и не е в `rules/passive.json`
  (генерира го `tools/build_who.mjs` с who.json; `--check` в tests/who.test.mjs — пусни го след build_filters).
  Белегът по раздел е в `storage.session` (`countBlocked`), никога в паметта на SW.
- **Козметиката по сайт е на части (6.5).** `rules/cosmetic/<src>/NN.json` (по FNV-1a на ключа, ~40 KB) + `keys.bin`
  (сортираните хешове на ключовете, uint32 LE); `cosmetic_<id>.json`/`cosmetic_specific.json` носят само `{css, parts}`.
  SW (`cosmeticFromParts`) чете част САМО за ключ от `keys.bin` и пази ≤ 48 части (LRU) — никога цял лист в паметта
  (6.4: 4,8 MB JSON → ~42 MB от процеса и ~100 ms при всяко събуждане). `cosmeticHash`/`cosmeticPart` са в SW и в
  build_filters.mjs (MIT) — еднакви, гейт в tests/cosmetic_parts.test.mjs.
- **Allow правила по двойки (6.1).** `allowAllRequests` се закача за рамката при потвърждаване на навигацията —
  ранна заявка може да мине покрай него (измерено: 1/6 паузи, 1/10 разрешавания). Паузата = 69999 allowAllRequests
  + 69997 `allow` с празно условие; всеки разрешен сайт = 90000+2i allowAllRequests + 90000+2i+1 `allow` по
  `initiatorDomains`. Нов вид „разреши“ → същото. Всички записи на динамични правила (без отдалечените листи) — през
  `inDnrQueue`.
- **Вложени нива (6.1).** `excludeMatches` винаги бие `matches`: планът в `lib/modes.js` е по региони с отделна
  регистрация за всяко ниво на влагане (`sa-page-<ниво>[N]-*`); uBO данните/gpc изключват Basic родител само
  точно, ако под него има сайт с друго ниво (`basicExcludes`). Гейт: случайните дървета в tests/modes.test.mjs.
- **Препълване на статичните правила (6.2.3).** `applyState`: при отказ на Chrome листите падат по стъпки (`listDropLadder`):
  `ag-base-more` → регионалните (най-голямата първа, по `network` в lists.json) → `ag-base`, `ag-social` → всички; ядрото никога.
  Паднало = `listsDropped` в storage → health. Нов списък с рулсет влиза в стълбата по `group` — не го оставяй без `network`.
  Гейт: tests/overflow.test.mjs.

- **Политики за организации (6.1, `docs/ENTERPRISE.md`).** `chrome.storage.managed` → `lib/managed.js`
  (`clean` → `apply` в storage.local → `allows` във всеки обработчик, `locks` за UI). Налага се при инсталация,
  старт, внос, синхронизация и промяна на политиката (`storage.onChanged` area "managed"). Нов потребителски път към
  заключваема настройка → `SA_MANAGED.allows` в SW, не само изключен контрол в UI. Firefox: `storage` ключът се
  маха от manifest-а (package.sh). Ръчен тест с истинска политика иска root (`/etc/opt/chrome/policies/managed`) —
  browser тестът подменя само източника (`managedPolicy`).

- **Единствена цел** (Web Store): блокиране на реклами/тракери. **Без remote
  code, никога.** Единствените мрежови заявки са дневен GET на
  `adblock.carbonstealth.eu/filters.json` (+ `.sig` — Ed25519 подпис, проверява
  се при конфигуриран ключ) — само ДАННИ (домейни, CSS селектори, YT полета),
  които се валидират строго и не се изпълняват. Данни са разрешени в MV3; код не е.
- **filters.json на живо ≠ server/filters.json.** Публикуваният файл се генерира на сървъра два пъти на ден
  (`tools/live_filters.mjs` + `deploy/adblock-filters/`): ръчните полета от репото + новите домейни (само голи `||домейн^`) от
  EasyList, EasyPrivacy и uBO, които пакетът няма. Версията там е `ГГГГММДДNN` и само расте; `version` в репото остава малка.
  Нов ключ във файла → `KEYS` в `check()` (иначе publish.sh отказва) + `sanitizeConfig`. Подробно: `server/README.md`. Гейтове:
  `tests/live_filters.test.mjs`, `tools/vps/adblock-filters.test.mjs`.
- **Scriptlets (`##+js`):** точно uBOL моделът — КОДЪТ (`scriptlets/engine.js`) е
  фиксиран в пакета; per-site директивите се **пекат при билда** от `list.txt` в
  `scriptlets/main.js` (+ `scriptlets/ubo/`). **От 5.1.4 няма канал на живо:** нито код,
  нито директиви идват от мрежата; engine-ът не слуша никакво DOM събитие, а ключ
  `scriptlets` във `filters.json` се игнорира (CWS: нищо изтеглено не управлява MAIN
  world). Нула eval.
  **Веригата от хостове (6.2.0):** пълният хост, после родителите (`www.reddit.com` → `www.reddit.com`,
  `reddit.com`); дубликат тича веднъж. Хостове, чиято работа върши наш код, се махат от uBO данните при билда
  (`OWN_HOSTS` в build_scriptlets: днес `www.youtube.com` → `youtube_main.js`). `set-constant` по верига слага
  капана и върху обекта, който страницата присвоява по-късно (тест в engine.test).
  Билд-валидаторът е allowlist на имена + строга проверка на аргументите;
  `set-constant` стойностите — само от фиксиран речник. **След промяна на
  engine.js или list.txt пусни `node tools/build_scriptlets.mjs`** и препакетирай.
- YouTube (5.1.3, след „блокира след 3 клипа“): **не** блокираме `googlevideo.com`, `/ptracking`
  (playback пинг на съдържанието) и `/api/stats/atr` изобщо — плейър, който не докладва, е
  сигнал за „трите удара“. `youtube_main.js` е **регистриран от SW** (MAIN world, document_start,
  `sa-youtube`), не инжектиран с `<script src>`; махнат е от web_accessible_resources. Рекламите се
  махат като ТЕКСТ преди парсване (`"adPlacements"/"adSlots"/"playerAds"` → `"no_ads"`, метода на
  uBO), не с глобален `JSON.parse` хук. **Всяка подменена функция — тук и в `scriptlets/engine.js`
  (`cloak`) — е Proxy на родната с маскиран `Function.prototype.toString`**: `fetch.toString()` трябва
  да е точно `function fetch() { [native code] }` (тестове + browser проверка). Свежите iframe-и
  получават същите куки (YouTube взема „чист“ fetch от iframe). Само ATR пингът с рекламното
  състояние (регексът на uBO) се отговаря локално; таймерът 17000 ms (fake buffering) → 17 ms.
  **Без** request флагове по подразбиране (isInlinePlaybackNoAd на watch страница е сигнал);
  filters.json `requestFlags` може да ги пусне, с plain-retry резервата. `youtube_skip` само mute +
  родния Skip — **никога** 16× (YouTube го брои). Ако YouTube все пак откаже, bypass-ът маха
  и `sa-youtube`, и scriptlet-ите — от 6.6.0 само от страниците на отказания клип (виж „Bypass по клип“).
- **YouTube 5.7 (флагнат клиент: вшита реклама, отказ, 0x0, изкуствено забавяне).** По метода на поддръжниците на uBO,
  като НАШ код в `youtube_main.js` (само www.youtube.com, не за Premium): реклама, вшита в потока („SSAP, AD“ в
  `getStatsForNerds`) → `seekTo` до края ѝ през API-то на плейъра — единственото позволено превъртане, и никога ако
  „продължителността на рекламата“ е тази на клипа; `<video>` не се пипа. Отказ (UNPLAYABLE → answer/3037019 +
  WEB_PAGE_TYPE_UNKNOWN, без captcha) или засядане на 0x0 → `loadVideoById` на място със следващата форма, всяка
  веднъж, изчаква новия отговор (8 s); ПРЕДИ отказ/засядане заявката не се пипа. **6.1.1 — формите са тези на uBO
  quick-fixes (6.2.3: 2026-12-04):** watch channel → oaeb (params oAEBogYBLg) → eafg (eAFgAQ) → както е; embed channel →
  eafg; `yahi`/`inline` са махнати (uBO ги няма; провален опит = 1–10 s черен екран, isInlinePlaybackNoAd е сигнал).
  uBO носи формата в userAgent на ytcfg (и чисти `createCommentParams`); ние пипаме само тялото на /player и
  **никога user-agent-а** — не го променяй (тест „no marker“). Всяка с `#reloadxhr` referer (по него отговор на оформена заявка се познава в
  `videostatsPlaybackUrl`). Смени ли uBO реда — същото тук + tests/youtube.test.mjs. Засядането: щом плейърът го
  каже (`Map.prototype.has("onSnackbarMessage")` или самостоятелен Uint8Array от 104/105 байта в `push` — куките
  само записват часа, четат през родните getter-и) и засядането се задържи 1 s, иначе след 10 s; дума отпреди
  отговора на последния опит не се брои. Куките стоят САМО докато клипът тръгва (watch/embed, нов клип, опит) и се
  махат след 2 s игра — `push` е най-горещата функция на страницата. Списъкът с форми е по клип. Всеки опит праща `tbab-yt-retry` на документа
  (родният dispatchEvent, взет преди страницата) → `youtube_skip` рестартира часовника си (25 s спиране и 8 s
  Playback ID; най-много 1/s и 20 на страница): bypass-ът е само след изчерпани опити. **6.2.3:** засядане и Playback ID са „два удара“ (първият е един обикновен
  reload, вторият в 3 мин → bypass); bypass по засядане е **30 мин** (`reason:"stall"`, отделен
  брояч до 12), колко и докъде за другите — „Bypass по клип“; скрит таб не е засядане. Отказ завършва с
  един опит „както е“; засядане — с формите и после заявки както са, без нов опит. След опит в плейлист плейлистът се връща.
  **Вграденият `ytInitialPlayerResponse` (пълно зареждане)** го чисти `youtube_main` при присвояване (неприсвоен
  капан се маха при DOMContentLoaded) — правилата на uBO
  за `www.youtube.com` се махат нарочно още при билда (`OWN_HOSTS` в tools/build_scriptlets.mjs — `youtube_main.js`
  върши тяхната работа; от 6.2.0 двигателят иначе намира www-ключовете през `hostChain`, 20 такива днес) и на
  Basic изобщо ги няма. „abnormality“ колбекът (иглата е сглобена, за да не я съдържа нашата функция) не тича. Аварийни стопове —
  `youtube.noShapes` / `youtube.noSsapJump` (булеви). **Изключение от „никога googlevideo“:** само фалшивата заявка с
  `expire` в миналото — динамично правило 69998 от днешната дата (`fakeGvRule`, опреснява се на 12 ч), НИКОГА фиксиран
  регекс (този на uBO хваща истински заявки от януари 2027); RE2 има 2 KB лимит — `tests/ytrules.test.mjs`.
- **Bypass по клип (6.6.0) — рекламата ПРЕДИ клипа.** До 6.5.1 един провален клип пускаше рекламите във всеки YouTube раздел
  за 30 мин–6 ч. Сега `ytBypassStep(reason, clip, past, again, now)` в SW решава колко широко: първи отказ → само този клип,
  30 мин; същият клип пак, без id или още един до час (засядане — още два) → целият YouTube 30 мин; трети отказ за 6 ч →
  6 ч (засядане — никога). Storage: `ytBypassUntil`, `ytBypassReason`, `ytBypassClips` (id-та, САМО докато трае; празно = целият
  YouTube), `ytBypassPast` (часове, ≤ 20, без id). Клипът се изключва с `excludeMatches` (`ytClipPatterns` — шаблоните на Chrome
  покриват и query-то) и правило 70000 с `regexFilter` + `isUrlFilterCaseSensitive` (id-тата различават главни/малки).
  Решава адресът, с който документът е ЗАРЕДЕН: `youtube_skip` (`leftCleanPage`) презарежда веднъж при следващ клип в чист
  документ и при връщане към bypass-натия клип в защитен. Клип, който засяда и чист → `ytBypassFailed` (само reason stall): bypass-ът
  пада (от няколко клипа — само този), 30 мин клипът не се пипа, и при диалога на YouTube. Засядане и Playback ID се гледат само на
  адрес с клип: визуализация на началната страница не отваря нищо. Бележките в `sessionStorage` са `ytps_*` — без наше име, ключовете
  са видими за страницата (гейт в yt_preroll.test). `syncScriptlets` сменя `excludeMatches` на място (`updateContentScripts`) — разрегистриране +
  регистриране оставяше другите раздели миг без защита.
- **Пробила реклама (6.6.0).** `ad-showing` при включена защита → `reload()` на същия клип от `clipAt`, ВЕДНЪЖ на клип
  (`adTried`); SSAP не се презарежда (границите са на потока). Опитите свършат → `tbab-yt-spent` / `tbab-yt-refused` на документа →
  `youtube_skip` чака 4 s (не 25) или иска bypass веднага. `youtube_ads.css` не крие `.video-ads`, докато върви реклама (Skip).
- **Празни рамки (6.6.0).** `sa-youtube` е с `matchOriginAsFallback`: в about:blank/srcdoc/blob рамка скриптът само чете
  `window.frameElement.contentWindow` → куките слага РОДИТЕЛСКОТО копие (един комплект, една карта за toString). Второ копие
  в рамката би се видяло. Кука, която чете адрес от обект, го чете ВЕДНЪЖ и праща прочетеното.
- **Домейните от filters.json са в `liveDomains`, не в `liveConfig` (6.6.0).** `liveConfig` се чете във ВСЯКА рамка (content.js,
  youtube_loader, youtube_skip) — в него само козметика, YouTube имена, търсачки и броят (`domains`). Нов голям списък → отделен ключ.
- **Дневник на YouTube (6.5.1).** `storage.local.ytLog` — последните 50 `{t, k, n?, r?}`: вид от затворен списък
  (`YT_PAGE_EVENTS` от страницата през `ytEvent`; `bypass`/`bypass-end` пише само SW), число (секунди/минути), причина от
  `YT_BYPASS_REASONS`. **Никога адрес, заглавие, id на клип или текстът на грешката** (носи Playback ID). `ytEvent` — само
  YouTube рамка, бюджет 30/10 s в SW + `MAX_PAGE_EVENTS` в youtube_skip; записите през една опашка (`ytLogChain`). Не е в
  `EXPORT_KEYS`; „Reset statistics“ го трие; изброен в PRIVACY.md и server/privacy.html. Показва го options/ytlog.js.
  `ytBypass` винаги носи `reason` (stall | playback | enforcement); пази се `ytBypassReason` — тази, която е определила края.
  Всяка промяна на bypass-а (`ytBypass`, `endYtBypass`, `reconcileYtBypass`) — през `ytState` (една опашка): засечени
  „Try again now“ и нов bypass иначе разминават storage и правило 70000. `endYtBypass("expired")` при `until` в бъдещето
  само превъоръжава алармата.
  Гейт: tests/yt_bypass.test.mjs + събитията в tests/youtube.test.mjs.
- **Невидимост (5.7).** Всяка кука (youtube_main, twitch_main, `cloak` в engine.js) маха своите `chrome-extension://`
  редове от `e.stack` при хвърляне — `Function.prototype.toString.call({})` трябва да хвърля като родния. **Никакви
  обвивки на `appendChild`/`insertBefore`/`append`/`prepend`** в YouTube: под всеки вмъкнат елемент стоеше наш кадър;
  iframe-ите се закачат през `contentWindow`/`contentDocument` getter-ите и при вмъкване (MutationObserver). На YouTube
  нищо наше не се пише по страницата: `content.js` там е `genericHideHost` (без AD_SELECTORS, unhide маркери, Smart
  Detection), рекламното CSS е стил на разширението (`youtube_ads.css`, регистриран — го няма в `document.styleSheets`), `data-tbab-yt-bypass` — само при
  `attrForced`. Browser гейт: `tests/browser/youtube.browser.mjs`.
- **Twitch (5.7).** `twitch_main.js` обвива `Worker` само за IVS worker-а на плейъра (blob с
  `amazon-ivs-wasmworker`): новият blob = изходният текст на `twitchWorker` от САМИЯ файл + JSON константи + скриптът на
  плейъра непроменен (синхронен XHR на blob-а). Нищо в blob-а не идва от мрежата; без eval/Function. В worker-а:
  реклама в media плейлистата → токен за embed/popout/autoplay от gql.twitch.tv (публичният client id, БЕЗ
  Authorization и бисквитки) → същото качество; качеството остава на другия поток за сесията (v3 срещу v6), нов токен
  само след грешка (нов токен = нова сесия = скок). Всички с реклама → `strip` (сегментите + техните тагове, ad
  DATERANGE, PREFETCH; MEDIA-SEQUENCE остава верен). Заявки САМО към Twitch. Наш код, който хвърли, не спира плейъра
  (`try` около него в blob-а). Изключване: разрешен twitch.tv / пауза / `features.twitch: false`. Гейт:
  `tests/twitch.test.mjs` (истинският blob срещу фалшив Twitch) + `tests/browser/twitch.browser.mjs`.
- `rules/ad_rules.json` и `rules/youtube_rules.json` идват **само** от `tools/generate_rules.py` — правило се
  добавя там, не в JSON-а. Id-тата са фиксирани (изваден id не се ползва повторно: YouTube 1001/1003);
  `tests/generate_rules.test.mjs` ребилдва във временна папка и сравнява байт по байт.
- Всички `chrome.*.on*.addListener` се регистрират **синхронно на top level** в
  service worker-а.
- **„Връзки на страницата“** (popup): content.js чете Resource Timing САМО при отваряне на кутията, само в top
  frame, само за нашето съобщение `getConnections`; „Блокирай тук“ = `siteBlocks[site]` → едно правило на сайт
  (60000+, `initiatorDomains`, приоритет 5000: над изключенията на листите ≤ 5, под allowlist 10000). Защитен хост
  (SA_POLICY.protectedHost) никога; импортът минава през `cleanSiteBlocks`. Нов диапазон динамични id → провери
  `logListKey` и getHealth (бюджетът на Chrome е в „Състояние на ядрото“).
- **Клавишни комбинации** (manifest `commands`): само `Alt+Shift+<буква>` / `MacCtrl+Shift+<буква>`
  (Option+Shift пише знаци на Mac). Никога буква, която Chrome пази и тихо отказва като suggested key
  (B — лентата с отметки, C, P, W, X, Z; измерено в Chromium), нито менютата на Google Docs/Sheets/Slides
  (F E V I O T H A N D X S R). Днес U (сайтът) и Q (пауза); picker-ът е без клавиш. Гейт в
  `tests/control.test.mjs`, реалното присвояване — в `tests/browser/control.browser.mjs`.
- Smart Detection крие само cross-origin iframe с точен IAB рекламен размер —
  консервативно, за да няма false positives.
- **cookies.js кликва само CMP-специфични бутони глобално**; всичко генерично (текст,
  aria-label, test-id) — само вътре в контейнер, който говори за бисквитки, никога бутон,
  който изпраща форма, никога линк навън, нищо генерично на страници за вход/OAuth/плащане.
  Нов генеричен селектор НИКОГА в глобалния слой (гейтнато от `tests/cookies.test.mjs`).
- **Главната нишка на страницата е чужда.** `cosmetic_generic.css` — само индексируеми
  правила (вложен блок, генерира го `tools/generic_css.mjs`), НИКОГА голям `:is()` списък
  (~47× по-скъп style recalc; докладвано Speedtest 900 → 150 Mbps). MutationObserver-ите не
  сканират целия документ при всяка промяна: само добавените поддървета, промени само на
  текст не струват нищо, една `querySelectorAll` на списък, не на селектор.
- **Content script ≠ страница на разширението:** SW приема от content script само
  `smartHit`, `getCosmetic`, `saveCustomSelector`, `ytBypass`, `ytBypassFailed`, `ytEvent`, `cookieRejected`, `searchTrackers`; всичко
  друго (вкл. `undoHidden`, `importForeign`, `setAllow` с `minutes`, `siteBlock`, `proceedDangerous`) — само от
  popup/options/report/welcome/blocked
  (`sender.url` на разширението).
- **Листи: в пакета само ясно лицензирани.** Лист без лиценз за разпространение (BG, PL NC,
  Dandelicence) никога не влиза в пакета — сваля се от автора САМО при включване от
  потребителя, конвертира се локално като данни (динамични правила ≥ 200000). **Точният текст** на всяка
  вградена листа отива в `server/sources/<sha256>.txt.gz` при билда (GPL/AGPL/MPL — изходният вид да е
  достъпен; деплоят не трие старите), бележките сочат адреса, а `tools/package.sh` пада, ако лиценз от
  THIRD_PARTY_NOTICES.txt липсва в пакета. **URLhaus** е с Auth-Key и с условията на abuse.ch (не CC0, не се
  преиздава, не се архивира): `ABUSECH_AUTH_KEY=<ключ> node tools/build_filters.mjs` — ключът само от средата,
  НИКОГА във файл (`docs/LICENSES.md`); без него остава записаното копие. След `build_filters.mjs`
  винаги `build_scriptlets.mjs` (uBO листът се сменя). Един
  невалиден `urlFilter` проваля ЦЕЛИЯ ruleset в Chrome — `tests/rules.test.mjs` и
  реалното зареждане в browser теста го пазят.
- **AdGuard Base + Social (6.2.3):** `ag-base` (вариантът `2_without_easylist.txt` — НЕ `2.txt`: EasyList вече е наш) и `ag-social`,
  група `general`, `default: on`, GPL-3.0; заглавията в Настройки са данни на каталога (не `messages.json`). Билдът ги дедуплицира спрямо
  включените по подразбиране рулсети (`dedupe`), реже мрежовата част до `netCap` (2000) за `list_ag-base`, а остатъкът отива в
  `list_ag-base-more` (`default: off`, `splitTo`). **Бюджетът е твърд:** по подразбиране ≤ 27 000 и с най-голямата регионална ≤ 29 900
  (`tests/rules.test.mjs`) — ако седмичният билд го наруши, смалява се `netCap`, не се маха гейтът. Козметика: само `##`; процедурен
  оператор във `:has(...)` (LinkedIn „Sponsored“) **се изпълнява** от content.js (6.2.3: `<proc-engine>` блок, `inc` вериги — само добавените поддървета,
  бюджет 4 000 елемента/кадър) и билдът пропуска САМО формите, които парсерът му връща `null` (комбинатор след `:has()`, `:has(+ …)`, действие/`:xpath` вътре,
  `:not(процедурно)`); нов оператор в engine-а → пази гейта `tests/procedural_has.test.mjs`. `AG_COSMETIC_DENY` държи един ред, твърде широк за нас. Scriptlet-ите
  им са във ВЪТРЕШНИЯ файл на uBO (`scriptlets/list_ubo.txt`) и следват превключвателя на uBO листа. Никога „AdGuard“ в листинга/сайта, лого или
  „от/одобрено от AdGuard“ (само бележки и docs); `tests/adguard.test.mjs`.
- **Езици:** ≥54 (днес **70 езика = 73 папки**: es/es_419, pt_BR/pt_PT, zh_CN/zh_TW са варианти; магазинът
  показва 63, защото af, be, bs, cy, gl, is, kk, km, mn, zu не са в листинга му — Chrome пак ги ползва). **Сайтът,
  llms.txt и описанието за магазина твърдят 63** — числото на самия магазин (собственикът, 2026-12-09; папките без
  `store/cws-unlisted.json`, гейт в `tests/store.test.mjs`). Всеки език е с пълни ключове и същите `$1` плейсхолдъри
  (`tests/i18n.test.mjs`). Нов ключ → във ВСИЧКИ `_locales`. CSS — логически свойства
  (`margin-inline-start`, `inset-inline-*`), за да работи RTL.
- **Името (`extName` = заглавието в магазина):** марката „Supreme AdBlock“ не се превежда; от 5.5.1 само
  en/bg/de/it носят родова дума след „ – “ (`NAMED` в `tests/i18n.test.mjs`), другите езици — само марката.
  Към още езици — само ако Impressions в тези четири покажат ръст (`docs/METRICS.md`). Резюмето
  (`extDescription`) започва с родово съществително, ≤ 132 знака, без превъзходни степени (`tests/store.test.mjs`).
  `docs/listing/*.txt` отиват и в Edge — никога „Chrome“ в тях (store.test).
