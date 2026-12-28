# Външни умения — произход, лицензи и присъди

Всяко външно умение тук е **адаптирано копие**, не внесено наготово. Минало е два независими прегледа без
изпълнение на чужд код (партиди 2026-10-28 и 2026-10-31): първи — Кодаджията и Разбивача; втори, върху
адаптираните копия — Разбивача наново и Правния Разбирач. Партида 2026-11-08 (последните три реда и
karpathy-guidelines) е минала и двата прегледа (втори: Разбивача + Правния Разбирач, 2026-11-08). Партида 2026-11-14 (рийл „30 Claude плъгина“: четирите реда до `archify-diagrams`) — същите два прегледа на 2026-11-14. Партида 2026-11-23 (рийл „Codex plugins + skills“: `model-na-zaplahite` и `igrovo-studio`) — същите два прегледа на 2026-11-23. Партида 2026-11-24 (рийл „9 skills para animar con Claude“: `animacia`) — първото външно умение с изпълним код; първи преглед Кодаджията и Разбивача, втори върху адаптираното копие — Разбивача, Правния Разбирач и Кодаджията, 2026-11-24; кодът е покрит с тест от край до край (`tools/video/animacia.test.mjs`). Партида 2026-12-27 (`blender`, по изрична заявка на собственика): два кръга прегледи на 27.12.2026. Първият — Кодаджията, Разбивача и Правния Разбирач, върху адаптираното копие и със суровия източник под ръка; вторият, върху поправките — Разбивача (`SKILL.md`, `scene_report.py`, `meshy-3d`, `reference-image-match.md`: чисто) и Правния Разбирач (правният му прочит, поправките са нанесени). Прозата на 95-те ръководства не е четена ред по ред. Кодът на `meshy-3d` е покрит с тест (`tools/skills/blender.test.mjs`). Правните умения от двете партиди ползват общ
„Наш профил“ и общи предпазители (генерирани от един източник). Партида 2026-12-28 (motion: `gsap`, двете справки в `animacia/references/`, `tools/video/prehodi/`), по изрично „да“ на собственика: закотвени копия и два прегледа — Разбивача и Правния Разбирач, върху адаптираното копие, после преглед на PR #717 от Кодаджията и AI-джията; шейдърите са покрити с тест (`tools/video/prehod.test.mjs`). Всеки файл е сверен по sha256 с raw.githubusercontent.com при
закотвения commit. Пътят е описан в `tools/agents/CLAUDE.md` („Външно умение влиза само по този път“).

Всеки променен файл носи видима бележка за промяната в началото си (при Apache-2.0 — изискване на §4(b)); пълният
текст на лиценза е в `LICENSE.txt`, `LICENSE` или `LICENSE-<източник>` до всяко умение.

## Вписани

| Умение | Източник @ commit | Лиценз · притежател | Агент |
|---|---|---|---|
| `frontend-design` | anthropics/skills (2026-09-24; commit не е записан — за проверка) | Apache-2.0 · Anthropic | Дизайнера |
| `dpa-review` | anthropics/claude-for-legal @ `4a6c651889c9` · `privacy-legal/skills/dpa-review` | Apache-2.0 · Copyright 2026 Anthropic PBC | Правния Разбирач |
| `dsar-response` | същото · `privacy-legal/skills/dsar-response` | Apache-2.0 · Anthropic PBC | Правния Разбирач |
| `pia-generation` | същото · `privacy-legal/skills/pia-generation` | Apache-2.0 · Anthropic PBC | Правния Разбирач |
| `aia-generation` | същото · `ai-governance-legal/skills/aia-generation` | Apache-2.0 · Anthropic PBC | Правния Разбирач |
| `vendor-ai-review` | същото · `ai-governance-legal/skills/vendor-ai-review` | Apache-2.0 · Anthropic PBC | Правния Разбирач |
| `marketing-claims-review` | същото · `product-legal/skills/marketing-claims-review` | Apache-2.0 · Anthropic PBC | Правния Разбирач |
| `use-case-triage` | същото · `privacy-legal/skills/use-case-triage` (31.10) | Apache-2.0 · Anthropic PBC | Правния Разбирач |
| `reg-gap-analysis` | същото · `privacy-legal/skills/reg-gap-analysis` (31.10) | Apache-2.0 · Anthropic PBC | Правния Разбирач |
| `ai-inventory` | същото · `ai-governance-legal/skills/ai-inventory` (31.10) | Apache-2.0 · Anthropic PBC | Правния Разбирач |
| `saas-msa-review` | същото · `commercial-legal/skills/saas-msa-review` (31.10) | Apache-2.0 · Anthropic PBC | Правния Разбирач |
| `nda-review` | същото · `commercial-legal/skills/nda-review` (31.10) | Apache-2.0 · Anthropic PBC | Правния Разбирач |
| `vendor-agreement-review` | същото · `commercial-legal/skills/vendor-agreement-review` (31.10) | Apache-2.0 · Anthropic PBC | Правния Разбирач |
| `stakeholder-summary` | същото · `commercial-legal/skills/stakeholder-summary` (31.10) | Apache-2.0 · Anthropic PBC | Правния Разбирач |
| `oss-review` | същото · `ip-legal/skills/oss-review` (31.10) | Apache-2.0 · Anthropic PBC | Правния Разбирач |
| `ip-clause-review` | същото · `ip-legal/skills/ip-clause-review` (31.10) | Apache-2.0 · Anthropic PBC | Правния Разбирач |
| `humanizer` | blader/humanizer @ `0ef9fe5bc357` | MIT · Siqi Chen; откъсите от Wikipedia — CC BY-SA 4.0 (виж по-долу) | Летописеца, Социалджията |
| `test-driven-development` | obra/superpowers @ `2ce8aa15d05b` | MIT · Jesse Vincent | Изпитателя |
| `seo-geo` | AgriciDaniel/claude-seo @ `6be93f45064f` | MIT · agricidaniel | SEO |
| `seo-hreflang` | същото | MIT · agricidaniel | SEO |
| `pricing` | coreyhaines31/marketingskills @ `0cd9b3a0ef4c` | MIT · Corey Haines | Продавача |
| `receiving-code-review` | obra/superpowers @ `22f0b463e7a5` · `skills/receiving-code-review` (08.11) | MIT · Jesse Vincent | Изпитателя |
| `discernment-nudge` | anthropics/skills @ `2c5958ecac7c` · `skills/discernment-nudge` (08.11) | Apache-2.0 · Copyright 2026 Anthropic, PBC | AI-джията (само ръчно) |
| `improve-codebase-architecture` | mattpocock/skills @ `4ae2317ddb22` · `skills/engineering/improve-codebase-architecture` (+ `HTML-REPORT.md` → `references/REPORT.md`) + `codebase-design` като `references/` (08.11) | MIT · Matt Pocock | Качествения (само ръчно) |
| karpathy-guidelines → **доктрина, не умение** | multica-ai/andrej-karpathy-skills @ `2c606141936f` · `skills/karpathy-guidelines/SKILL.md` (08.11). README сочи `forrestchang/andrej-karpathy-skills` — вероятно предишно име или притежател на същото хранилище (непотвърдено: GitHub 403/504 на 2026-11-08) | MIT (по SKILL.md:4 и README.md:169-171); носител на правата не е посочен | всички агенти през `PROCEDURE.md` |
| `ponytail-review` (+ режим одит в `references/audit.md`) | DietrichGebert/ponytail @ `96608e078b2d` · `skills/ponytail-review` + `skills/ponytail-audit` (14.11) | MIT · DietrichGebert | Качествения |
| `observability-and-instrumentation` (+ `references/observability-checklist.md`) | addyosmani/agent-skills @ `39b723ceebf8` · `skills/observability-and-instrumentation` + `references/observability-checklist.md` (14.11) | MIT · Addy Osmani | Наблюдателят |
| `deprecation-and-migration` | addyosmani/agent-skills @ `39b723ceebf8` · `skills/deprecation-and-migration` (14.11) | MIT · Addy Osmani | Качествения |
| `ui-ux-pro-max` (каталог + локална търсачка) | nextlevelbuilder/ui-ux-pro-max-skill @ `6ae86f61f520` · `.claude/skills/ui-ux-pro-max/` без тестовете и `validate_data.py` (14.11); данни: метаданни на иконки от `@phosphor-icons/core` 2.1.1 (MIT, по-долу), метаданни от google/fonts и Google Fonts API (без файлове на шрифтове) | MIT · Next Level Builder | Дизайнера |
| `archify-diagrams` | tt-a1i/archify @ `e37848822238` · цялата папка `archify/` (14.11; 187 от 191 сверени файла вградени, каналите за обновления и марки по мрежа махнати — виж бележката на файла и по-долу) | Apache-2.0 · Copyright (c) 2026 tt-a1i (Archify) + (c) 2025 Cocoon AI | Летописецът |
| `model-na-zaplahite` | openai/skills @ `49f948faa925` · `skills/.curated/security-threat-model` (без `agents/openai.yaml`) (23.11) | Apache-2.0 · хранилище на OpenAI; носител не е посочен (`LICENSE.txt:189` е шаблонът), NOTICE в източника няма | Стражата |
| `igrovo-studio` | openai/plugins @ `981b02c0c440` · `plugins/game-studio` — 9 умения слети в едно + 16 справочника; без `scripts/`, `assets/`, `.codex-plugin/`, `agents/openai.yaml` (23.11) | MIT — обявен само в `.codex-plugin/plugin.json` (`"license": "MIT"`, автор OpenAI; sha256 `edd750d7ab6d…`); LICENSE файл в източника няма — нашият `LICENSE` е стандартният текст, произходът е в `NOTICE` | Дизайнера (плейтест — Изпитателя) |
| `animacia` (+ `manim/` справочник) | cth9191/animate @ `7e5eb56feb2d` · `plugins/animate/skills/animate/` без `tools/capture.mjs` и `examples/history-of-ai` (реални хора); `tools/` → `scripts/` + наш `scripts/safe.mjs` (браузър без мрежа и без WebRTC, пътища и след symlink, парче със symlink → отказ, числа за ffmpeg, JSON в `<script>`); героят на crosshatch — без звездичката и теракотата на Anthropic, образците на crosshatch и isometric — наново от нашите демота · awesome-skills/manim-skill @ `f8479fa475aa` → `manim/` (24.11) | MIT · cth9191 (`LICENSE`); MIT · awesome-skills (`manim/LICENSE`) | AI Studio |
| `animacia/references/` (две справки: `dvizheniya-ui.md`, `loop-i-dostavka.md`) | charlie947/motion-graphics-skills @ `66e3609353f4` · преработени на български откъси от `motion-effects/references/effects.md`, `loop-cover`, `reel-export`, `milestone-reveal` (28.12); без `npx`, мрежа, SVG, чужди стилове и запис в CLAUDE.md | MIT · Charlie Hills (`animacia/LICENSE-motion-graphics`) | AI Studio |
| `gsap` (`SKILL.md` — наш; осем справки) | greensock/gsap-skills @ `aed9cfd32777` · `skills/gsap-{core,timeline,scrolltrigger,plugins,utils,react,performance,frameworks}` (28.12); без препоръката „ползвай GSAP“, инсталирането от мрежата, SVG плъгините и примерите | MIT · GreenSock (`gsap/LICENSE`) — за **текста** на уменията; самата библиотека GSAP е под „Standard no charge license“, не е MIT | Дизайнера |
| `tools/video/prehodi/` (14 GLSL прехода — инструмент, не умение) | gl-transitions/gl-transitions @ `938f483816ad` · `transitions/`: Fade, FadeColor, FilmDissolve, DirectionalWipe, DirectionalEased, Directional, WhipPan, LensPush, ParallaxPush, InsetWipe, CircleOpen, SimpleZoom, InkBleed, PaperTear (28.12). Променен: `CircleOpen` — кръг при всяко съотношение (бележка във файла) | MIT · gl-transitions contributors; авторът е в началото на всеки файл (`tools/video/prehodi/LICENSE`) | AI Studio |
| `blender` (95 ръководства в `references/` + наш `scripts/scene_report.py`) | arjun988/blender-skills @ `357fc8f940ec` · `.claude/skills/` (95 умения + общите справочници), без `mcp-*.md`, `.mcp.json`, `.cursor/`, `.claude-plugin/`, `site/`, `scripts/` (27.12, по изрична заявка на собственика: „всичките 95, без MCP“) | MIT · blender-skills contributors (arjun988) | AI Studio, Геймъра |
| `spravochnik-kod` · `spravochnik-inzhenerstvo` · `spravochnik-biznes` | affaan-m/ECC @ `88e768f59660` · `skills/`, `agents/`, `commands/`, `rules/` и три ръководства — само текстовите файлове, без код, куки и инсталатори (27.12, по изрична заявка на собственика: „всичко което е добро“) | MIT · Copyright (c) 2026 Affaan Mustafa; осем справки Apache-2.0 · evos; вградени трети страни — виж по-долу | по темата на справочника |

**Какво сменихме навсякъде:** описание на български; „Наши предпазители“ най-отгоре (те печелят пред
останалия текст и оцеляват при компактиране); нищо не се изпълнява, инсталира или записва извън
scratchpad-а; подпис, изпращане и публикуване са на човек. В правните умения конфигурационният
`CLAUDE.md` на оригинала е заменен с раздел „Наш профил“ само за четене, с ЕС/БГ юрисдикция по
подразбиране. Подробният списък е в бележката в началото на всеки файл.

**karpathy-guidelines — преразказ, не копие.** Четирите правила (питай, не гадай · най-простото решение ·
хирургични промени · критерий и проверка) са преразказани със свои думи в `.claude/agents/_memory/PROCEDURE.md`
(фази 1 и 3 на Цикъла, red line (9), Договорът за завършване) и стигат до всеки агент през `agent-doctrine`.
Поправки спрямо оригинала: „невъзможен случай“ се доказва, валидацията на границата и fail-closed са
задължителни; цикълът спира на блокер (хистерезис). Отделна папка в `.claude/skills/` няма — нов булет в
префикса струва ~4k т на вълна, а изведеният таван на `flow-cost` имаше запас 12 т, затова правилата са
вплетени в съществуващите редове: префиксът е 4816 → 4821 т, нетно +5 т (запас 7 т; мерено с
`flow-cost --check` след втория преглед). Оригиналът носи само „license: MIT“ без файл с носителя на авторското право. Дословен цитат
няма; няколко кратки правила са преведени близо до оригинала (`PROCEDURE.md` фази 1 и 3, red line (9) ↔
`SKILL.md:27-28,40-49`), затова пълната MIT бележка е тук, като застраховка:

> MIT License — Copyright (c) the authors of andrej-karpathy-skills (носител не е посочен @ `2c606141936f`).
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
> documentation files (the "Software"), to deal in the Software without restriction, including without limitation
> the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
> to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above
> copyright notice and this permission notice shall be included in all copies or substantial portions of the
> Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
> LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT
> SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
> OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
> DEALINGS IN THE SOFTWARE.

**ui-ux-pro-max и Phosphor.** `data/phosphor-icons-upstream.json` и `data/icons.csv` съдържат метаданни (имена,
категории, тагове, без SVG геометрия) от `@phosphor-icons/core` 2.1.1; пълният подбор е съществена част, затова
бележката на Phosphor пътува с каталога. Самите шрифтове не са в каталога: при самостоятелно хостване на избран
шрифт лицензът му (OFL / Apache-2.0 / UFL) стои до файловете.

> MIT License — Copyright (c) 2023 Phosphor Icons.
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
> documentation files (the "Software"), to deal in the Software without restriction, including without limitation
> the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
> to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above
> copyright notice and this permission notice shall be included in all copies or substantial portions of the
> Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
> LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT
> SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
> OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
> DEALINGS IN THE SOFTWARE.

**archify-diagrams и вградените му компоненти.** Умението носи собствените си `LICENSE` (Apache-2.0),
`NOTICE`, `LICENSE-MIT` (историческите MIT грантове до commit `25cf3708`) и `THIRD_PARTY_NOTICES.md` —
те пътуват с папката и остават меродавни. Вградени трети страни: **Pele** (`explainer/vendor/pele/`,
MIT · © 2026 kepano); **JetBrains Mono** (`assets/JetBrainsMono-OFL.txt`, SIL OFL 1.1 · © 2020 JetBrains
Mono Project Authors) — вграден като subset през Google Fonts в изведените артефакти; **марки** в
`renderers/shared/generated-brand-marks.mjs` — повечето от Simple Icons 16.28.0 (CC0-1.0 за сбора, но не
за всяка икона), а отделни носят свои условия: **Vue.js** (CC-BY-NC-SA-4.0 — некомерсиално и share-alike),
**Rust** и **Jenkins** (CC-BY-SA-3.0/4.0 — share-alike), **Angular** (CC-BY-4.0), **OpenAI** (само по
бранд-насоките). Пълната таблица по марка е в `THIRD_PARTY_NOTICES.md` на умението. Марките са опционална
авторска идентичност в диаграмата, не заместват типа/цвета/връзките на възела, и внасянето им по мрежа е
изключено в нашия вариант (само вградените пресети по име).

**humanizer и CC BY-SA.** Няколко примера „Before“ в §12–§18 са цитирани (някои съкратени) от
„Wikipedia:Signs of AI writing“ © Wikipedia contributors. Тези откъси, със съкращенията, са под
CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/), не под MIT; атрибуцията е в раздел Source.

**prehodi и вградените откъси.** `hash()` в `InkBleed` и `LensPush` следва „Hash without Sine“ — Copyright (c) 2014
David Hoskins (MIT, shadertoy.com/view/4djSRW); изкривяването на шума в `InkBleed` следва „Domain warping“ на Inigo
Quilez (MIT, iquilezles.org/articles/warp). Текстът на MIT е в `tools/video/prehodi/LICENSE`.

**Справочниците от ECC и вградените им първоизточници.** Apache-2.0 (автор evos; променени от Carbon Stealth VCC):
carrier-relationship-management, customs-trade-compliance, energy-procurement, inventory-demand-planning,
logistics-exception-management, production-scheduling, quality-nonconformance, returns-reverse-logistics.
MIT от трети страни: context-and-decisions — Copyright (c) 2026 Matt Pocock; angular-developer — Copyright 2026
Google LLC (angular/skills); react-performance — Vercel (vercel-labs/agent-skills); postgres-patterns и
agent-database-reviewer — Supabase (supabase/agent-skills); cmd-prp-* — Rasmus Widing (Wirasm/PRPs-agentic-eng);
frontend-slides — вдъхновено от zarazhangrui/frontend-slides (Zara Zhang). Текстът на MIT е в `LICENSE`, на
Apache-2.0 — в `spravochnik-biznes/LICENSE-APACHE`. Изключени по права: osint-investigation (CC BY-SA 4.0) и
remotion-video-creation (без потвърден лиценз на първоизточника). Първоизточниците на останалите справки,
означени в ECC като „community“, не са сверявани една по една; при претенция на носител на права справката се маха.

## Прегледани и невписани

| Кандидат | Присъда | Защо |
|---|---|---|
| multica-ai/andrej-karpathy-skills · `README.md` | не влиза | Инструктира `curl … >> CLAUDE.md` от `main` (постоянен канал в инструкциите на агента, rug-pull) и `/plugin marketplace add forrestchang/…` — притежател, различен от закотвения `multica-ai`. Взети са само 4-те правила от `SKILL.md`, преразказани. |
| heygen-com/hyperframes | отхвърлен | Продукт от ~9 400 файла, CLI с телеметрия, инсталиране през `npx`; промо клиповете са замразени по решение на собственика. |
| PleasePrompto/notebooklm-skill | отхвърлен | Автоматизира браузър с маскиране (patchright) и пази постоянен Google профил с бисквитки. |
| JuliusBrussee/caveman | отхвърлен | Телеметрия, включена по подразбиране; инсталиране с `curl \| bash`/`npx`; куки, MCP и двоични файлове. Стилът caveman вече е наш. |
| garrytan/gstack | отхвърлен | Кука на UserPromptSubmit праща заявките към външен CLI; телеметрия; ~4 300 файла. |
| openai/codex-plugin-cc | отхвърлен | Праща кода към Codex CLI на OpenAI — против правилото ни Claude само в ЕС. |
| alirezarezvani/claude-skills | отхвърлен | ~14 000 файла и 2 036 умения, Python куки на SessionStart/UserPromptSubmit, `.mcp.json`, zip архиви — не може да се провери. |
| coreyhaines31/marketingskills · `social` | отхвърлен | Агентът насрочва публикации сам; чете LinkedIn/X с влязла сесия (недоверен поток + действащ браузър); масово събиране на профили. |
| coreyhaines31/marketingskills · `analytics` | отхвърлен | Meta Pixel без проверка за съгласие (ePrivacy чл. 5(3)); покупки и `transaction_id` към трети страни. |
| anthropics/skills · `webapp-testing` | отхвърлен | `with_server.py`: увисва при пълен буфер, фалшиво „готов“ при зает порт, оставя процеси сираци и подава низ на `shell=True` (минаваше покрай нашия `guard-dangerous`); казва на агента да пуска скрипта, без да го чете. |
| anthropics/financial-services-plugins | чист, невписан | Нямаме агент или продукт за финансов анализ. |
| coleam00/second-brain-starter | чист, невписан | Лична система за бележки — без съответствие в нашите продукти. |
| antfu/skills | чист, невписан | Умения за стека на antfu (Vue, Nuxt, Pinia, UnoCSS, VitePress); продуктите ни са на Next.js/React/Express, а Vitest и pnpm вече се покриват от Изпитателя и `quality-gate`. |
| rampstackco/claude-skills | чист, невписан | 321 умения, които се застъпват с маркетинговите; добра хигиена, но без нужда. |
| DietrichGebert/ponytail · `skills/ponytail` + куките | не влиза | Режим „за цялата сесия“ и куки за много агенти; правилата му вече са в `PROCEDURE.md` (Karpathy, red line 9). Взети са само прегледът и одитът. |
| thedotmack/claude-mem · headroomlabs-ai/headroom · Panniantong/Agent-Reach · mvanhorn/last30days-skill · pbakaus/impeccable | отхвърлени (триаж по README, 14.11) | Телеметрия по подразбиране и облачна синхронизация; прокси пред целия трафик към Claude (против „Claude само в ЕС“); копиране на влезлия логин в Chrome; X с бисквитки и scraping; телеметрия, двоичен файл и Claude с изключен sandbox. |
| affaan-m/everything-claude-code · Egonex-AI/Understand-Anything · Graphify-Labs/graphify · hugohe3/ppt-master · calesthio/OpenMontage · santifer/career-ops | отхвърлени или отложени (триаж по README, 14.11) | Непроверим обем (71 агента, 314 умения) и diff към OpenAI; скъп петагентен конвейер; graphify — отложен, избира LLM доставчик по наличния ключ (вкл. извън ЕС), без измерена нужда; външни доставчици за картинки; AGPL и замразените промо клипове; scraping на кариерни страници. **everything-claude-code — преразгледано на 27.12: взет е само текстът, виж „Вписани“.** |
| Nutlope/hallmark | само идеята (триаж 26.11) | „Под“ от твърди правила + статична проверка → наш `tools/design/design-lint.mjs` (код и правила — наши). Самото умение не влиза: шрифтове от Google Fonts/Fontshare и снимки от Wikimedia по подразбиране, картинки през Together AI (извън ЕС), кука в `~/.claude/settings.json`. |
| wheresryan22/anatomy · affaan-m/ECC (бивш everything-claude-code) | отхвърлени (триаж, 26.11) | anatomy дублира `animacia` (изометричен стил), а `publish.mjs` прави `git push --force` и праща промпта и логина във външна галерия; ECC — 328 умения, `/astra-review` праща кода към OpenAI, куки в `~/.claude/settings.json`. impeccable — причините от 14.11 важат. **ECC — преразгледано на 27.12: взет е само текстът, виж „Вписани“.** |
| bmad-code-org/BMAD-METHOD · gsd-build/get-shit-done · ayghri/i-have-adhd · leonxlnx/taste-skill | дублират наше (триаж, 14.11) | Процедурата, екипите и веригата план → спецификация → тест; GSD е архивиран (26.06.2026); стилът е нашият терсен; `frontend-design`. |
