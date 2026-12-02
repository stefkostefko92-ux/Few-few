# Социални мрежи — промо клиповете

Сценарият и съветите за платформите са на Социалджията (2026-10-09). Реализацията е в
`tools/promo/` (`film-social.html` за вертикалния клип, `film.html` за хоризонталния).

## Файлове (в `dist/`, не се комитват)

| Файл | Формат | За какво |
|---|---|---|
| `supreme-adblock-promo-<версия>-social.mp4` | 1080×1920 (9:16), 21 s, loop, −14 LUFS | Instagram Reels, TikTok, YouTube Shorts, Facebook Reels |
| `supreme-adblock-promo-<версия>-social-4x5.mp4` | 1080×1350 (4:5) | Facebook / Instagram feed (изрез от вертикалния) |
| `supreme-adblock-promo-<версия>-social-cover.png` | 1080×1920 | Корица: мигът на удара + „This ad just died.“ |
| `supreme-adblock-promo-<версия>.mp4` | 1920×1080 (16:9), 43 s | YouTube, сайтът, X, LinkedIn |
| `supreme-adblock-promo-<версия>-store.mp4` | 1920×1080, 35 s | **Само** за Chrome Web Store |
| `supreme-adblock-promo-<версия>-youtube.mp4` | 1920×1080 (16:9), 42 s, −14 LUFS | YouTube (дълъг формат): ъпдейтите 6.0 → 6.2.0, по-грубият клип |
| `supreme-adblock-promo-<версия>-youtube-cover.jpg` | 1280×720, < 2 MB | Миниатюра за YouTube: „Ads. Shattered.“ |

> **Клиповете не се обновяват повече** (решение на собственика, 2026-10-15): нито за нова версия, нито
> при промени. Публикуват се вече рендерираните; командите долу са само за изрично искане на собственика.
> Такова искане: 2026-12-01 — „нов, по-брутален клип за YouTube, който рекламира последните ъпдейти“ →
> cut `youtube` (`film-youtube.html` + `.js`; сценарий: Социалджията). Старите три клипа не са пипнати
> (звукът им е байт по байт същият — проверено при добавянето на новите ефекти в `audio.py`).

```bash
PW_ROOT=$(npm root -g) PYTHONPATH=<numpy> FFMPEG=$(command -v ffmpeg) node tools/promo/render.mjs --cut social
PW_ROOT=$(npm root -g) PYTHONPATH=<numpy> FFMPEG=$(command -v ffmpeg) node tools/promo/render.mjs              # 16:9
PW_ROOT=$(npm root -g) PYTHONPATH=<numpy> FFMPEG=$(command -v ffmpeg) node tools/promo/render.mjs --cut youtube # 16:9, YouTube
# музиката на youtube cut-а (6.2.2): тейк от ACE-Step 1.5 в tools/promo/music/ (MIT; seed, prompt и хеш в .json до него),
# монтиран от audio.py по timeline.json — трябва само ffmpeg (FFMPEG=…). Друг cut без music.file → music.py (FluidSynth)
# преглед, без видео: --only-frames --every 6 (всеки 6-и кадър в dist/promo/frames-social/)
```

## Правила

- **„Free“ и генеричният рекламен плейър са само в социалния клип.** В медиите за Chrome Web Store
  не се ползват никога (там е `--cut store`; `tests/store.test.mjs` пази това).
- **„130 of 132“ не влиза във вертикалния клип**, защото надписът с източника на телефон е нечетлив.
  Ползва се само с източник и дата на екрана (хоризонталният клип; отделен пост за X или LinkedIn).
- **Без „best“, „#1“, „fastest“.**
- **Безопасна зона за текста:** x 120–880, y 290–1470; под y 840 нищо важно вдясно от x 780
  (колоната с бутоните). Числата са от рекламни шаблони, а не официални за органични постове.
  Преди първото публикуване провери с чернова в самото приложение.
- **Мълниите** са на ≥ 2 s една от друга (WCAG 2.3.1), гейт в `tests/store.test.mjs`.
- **Етикет за AI:** картината е анимация от код, без синтетично лице или глас. **Музиката на YouTube клипа
  (6.2.2) е генерирана с AI** (ACE-Step 1.5) — в описанието: „Music: generated with ACE-Step 1.5“. Дали YouTube
  иска отметката „Altered or synthetic content“ за фонова AI музика — провери в YouTube Studio при качване;
  при съмнение я отметни. Правилата се сменят.
- **Линкът** е в bio, в закачен коментар или в първия reply. В клипа пише „Search the name.“,
  защото URL в клипа не се кликва.
- **Качване:** нативно във всяка платформа (без watermark на друга). Draft-first: човек одобрява и насрочва.

## Caption-и и хаштагове (EN)

**TikTok**
> Ad blocker for Chrome that catches ads no list knows yet. No account, no telemetry. Free. Supreme AdBlock by Carbon Stealth.

`#adblock #chrome #privacy #browser #techtok`. Линк в bio.

**Instagram Reels**
> Ads stopped at the source. Supreme AdBlock for Chrome, Edge and Brave: no account, no telemetry, free.

`#adblocker #privacy #chromeextension #browsersecurity`. В закачения коментар: „Send this to someone who hates ads.“

**YouTube Shorts.** Заглавие `Ad blocker that catches what lists miss`, описанието като в TikTok.
`#shorts #adblock #chrome #privacy`.

**Facebook** (същият Reel; за feed — 4:5)
> Free ad blocker for Chrome, Edge and Brave. No account, no telemetry.

Без външен линк в самия пост.

**X.** Вертикалният или хоризонталният MP4. Линкът е в първия reply. В първите 30 min отговаряй на
коментарите. `#adblock #privacy`. Тук може и измереното сравнение (хоризонталният клип, с източник и дата).

**LinkedIn** (4:5 или 9:16)
> How a lightning strike became our product demo: Supreme AdBlock by Carbon Stealth.

Линкът е в първия коментар.

**YouTube (дълъг формат).** От 2026-12-01 — клипът `-youtube.mp4` (42 s, ъпдейтите 6.0 → 6.2.0); старият
хоризонтален (43 s) остава за сайта, X и LinkedIn. Текстовете (Социалджията, 2026-12-01):

- **Заглавие:** `Supreme AdBlock 6.2: joint first in both public ad-block tests`
  (алтернативи: `Supreme AdBlock 6.2.1: YouTube ads, trackers, 21 hosts fixed`, `New in Supreme AdBlock 6.0 to 6.2.1, in 42 seconds`)
- **Описание:**

  ```
  Supreme AdBlock 6.2.1: first on both public ad-block tests, tracker counts in your search results, filter fixes for 21 hosts.
  Free, no account, no telemetry, no paid tier. Made in the EU. Chrome · Edge · Brave.
  Get it: https://adblock.carbonstealth.eu/?utm_source=youtube&utm_medium=video

  What is new from 6.0 to 6.2.0
  - 6.2.0: "Trackers: N" badge on Google, Bing and DuckDuckGo results (average trackers per page, WhoTracks.me data, CC BY 4.0, bundled, nothing sent out).
  - 6.2.0: uBlock filter fixes now also run on www addresses, 21 hosts.
  - 6.1.1: YouTube, no ads after reload; a stalled start is retried in under 1.5 s instead of 10 s.
  - 6.0: Basic / Standard / Strict protection (global and per site), "Who we stopped" (on your device), lighter pages.
  - 5.7: Twitch stitched-in ads, YouTube stitched-in ads skipped.

  Measured comparison, 1 Dec 2026, default settings, clean profile, two rounds each, versions the Chrome Web Store served that day (Supreme AdBlock 6.2.1, AdGuard 5.6.2.9, Ghostery 10.6.15, uBlock Origin Lite 2026.1124.1811, Adblock Plus 4.53.0):
  - Turtlecute, hosts blocked of 130: Supreme AdBlock 130, AdGuard 130, Ghostery 96, uBlock Origin Lite 81-82, Adblock Plus 29, no blocker 8-9.
  - adblock-tester, score of 100: Supreme AdBlock 96, Ghostery 96, uBlock Origin Lite 91, AdGuard 75, Adblock Plus 75, no blocker 35-41.
  First on both tests, shared with AdGuard on one and Ghostery on the other; no other blocker is first on both. On its Strict level Supreme AdBlock scored 130 of 130 and 100 of 100. Test pages change; numbers from another day will differ. Method: https://adblock.carbonstealth.eu/how-we-measure?utm_source=youtube&utm_medium=video

  Created and Designed by Carbon Stealth VCC.
  ```
- **Глави:** без — при 42 s главите на YouTube (първа на 00:00, ≥ 3, всяка ≥ 10 s) носят малко.
- **Тагове:** Supreme AdBlock, adblock, ad blocker, YouTube ads, Chrome extension, Edge extension, Brave,
  tracker blocker, privacy, Carbon Stealth, Twitch ads.
- **Закачен коментар:** `What should we fix next? Which site still shows ads or trackers for you? Tell us the page, we read every one. Free, no account: https://adblock.carbonstealth.eu/?utm_source=youtube&utm_medium=video`
- **Миниатюра:** `-youtube-cover.jpg` („Ads. Shattered.“ върху счупената реклама).
- **Внимание:** сравнението е от 1.12.2026 и е на **6.2.1** (по 2 кръга на Standard и на Strict —
  `tools/compare_blockers.mjs [--mode=strict]`) → **публикувай клипа едва когато 6.2.1 е живо в Chrome Web
  Store** (иначе зрителят инсталира 6.2.0, която има 128/130 и 95). Първото място е споделено (AdGuard / Ghostery)
  и това е на екрана; „First in both“ се проверява от данните в `tests/promo.test.mjs`. Firefox и Opera не се
  споменават, докато листингите не са живи. Флаш тест: прегледай на 0.25× преди публикуване.

## Сезонен календар (текстови постове, без нови клипове)

Клиповете не се обновяват (решение на собственика, 2026-10-15) — тук са поводите за **текстов** пост
или кратък отговор в съществуваща тема, с линк от речника на `docs/METRICS.md`
(`utm_source=<мрежа>&utm_medium=post`). Всеки пост — „аз съм разработчикът“, правилата на мястото се
четат преди публикуване, без кросспост на един и същ текст. Без „best“, без сравнения с чужди марки.

| Дата | Повод | Ъгъл |
|------|-------|------|
| 27.11.2026 | Черен петък | пазаруване без изскачащи прозорци и тракери; бисквитките — „Отхвърли“, когато банерът го предлага |
| януари 2027 | нови навици | Фокус: без чат балончета, бюлетини, известия; YouTube Shorts скрити по избор |
| 28.01.2027 | Ден на защитата на личните данни | без акаунт, без телеметрия; „Провери сам“ (`/privacy#verify`) |
| 09.02.2027 | Ден за безопасен интернет | предупреждението за известни зловредни сайтове (URLhaus) — описано като предупреждение, не като „защита от всичко“ |

Преди всеки повод: провери датата на живо (Safer Internet Day се обявява всяка година) и дали
функцията, за която говориш, е в текущата версия (`CHANGELOG.md`).
