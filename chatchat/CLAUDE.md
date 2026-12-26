# CLAUDE.md — ChatChat (AI техническа поддръжка за табла на асансьори)

Платформа за техници на място и вътрешна поддръжка на производител на табла за управление на
асансьори (quadri di manovra): въпрос → търсене във версионирана база знания (документи, кодове за
грешка, приложимост по модел/HW/FW) → Claude предлага диагноза с цитати → **детерминистичен Safety
Gate** → техникът вижда проверими стъпки или ескалира с тикет. Изпълнява спецификацията „AI Technical
Support Platform v1.1“ (09.10.2026), фази F1 (MVP), F2 и F3 от пътната карта §18 (премиум: тикети и §11.2, жизнен цикъл на знанието, схеми по табло, криптиране в покой,
helpdesk конектори, фирмен вход (OIDC), пакетно приемане с OCR и worker, няколко инстанции, мониторинг и staging). Самостоятелен продукт —
`cd chatchat/` за всичко. Домейн: chatchat.carbonstealth.eu (порт 4330).

## Стек

Node ≥22 · TypeScript strict (ESM, `NodeNext`) · Express 5 · Zod 4 на всеки външен вход · Prisma 6 +
PostgreSQL 16 (пълнотекстово `tsvector` + GIN; семантично pgvector `vector(768)` + HNSW, косинус) · Redis 7 (опашки
BullMQ, pub/sub между инстанциите, общи лимити — по избор) · pino (без съдържание и PII) · Argon2id · openid-client (OIDC) ·
mammoth (DOCX) · pdftoppm + tesseract (OCR, само в образа, `execFile` без shell) · Claude през
`@anthropic-ai/vertex-sdk` **само в ЕС** (`VERTEX_REGION` = `eu` или изброените ЕС региони — без Лондон `europe-west2` и Цюрих `europe-west6`) · UI: ванилови ES модули
в `public/` без билд, строг CSP (`script-src 'self'`, без inline) · тестове `node:test` през tsx.

## Команди (гейтът)

```bash
npm ci
npm run gate              # prettier + typecheck (src + tests) + unit тестове + build — „готово“ = зелено
npm test                  # unit: AI оркестратор (фалшив модел), речник за безопасност, gate, retrieval
npm run test:integration  # иска жива PostgreSQL: DATABASE_URL=postgresql://…/chatchat_test + ролите
                          # chatchat_app/chatchat_system (TEST_APP_DATABASE_URL/TEST_SYSTEM_DATABASE_URL по избор)
npm run dev               # :4330, чете .env (PUBLIC_BASE_URL, DATABASE_URL, SESSION_PEPPER, MFA_ENC_KEY; VERTEX_* по избор)
npm run tenant:create     # след build: клиент + първи потребител от средата (TENANT_*, USER_*);
                          # без USER_PASSWORD печата еднократен линк /reset#… (72 ч)
npm run user:create       # нов потребител в съществуващ клиент (същото)
npm run user:reset        # USER_EMAIL → нов линк за парола (24 ч); RESET_MFA=1 нулира и TOTP
npm run retention         # дневно: стари сесии; затворени случаи само с RETENTION_CASE_DAYS; файлове-сираци
npm run embed             # след build: вектори за публикуваните парчета без вектор (или от друг модел)
npm run eval -- --set evals/sample.json [--db <url с „test“>]   # оценъчен набор §16 → evals/reports/
npm run files:status|files:encrypt|files:rekey|files:verify   # криптирането на файловете в покой (след build)
npm run worker            # след build: опашките от Redis (приемане, OCR, вектори); без REDIS_URL всичко е в процеса
npm run audit:verify      # веригата на одита: 0 цяла · 2 счупена · 1 не завърши (таймерът на мониторинга)
npm run sso:off           # TENANT_SLUG=… аварийно: фирменият вход → OPTIONAL (SSO_DISABLE=1 — изключен + сесиите отнети)
npm run sso:verify-domain # TENANT_SLUG=… SSO_DOMAIN=… SSO_VERIFY_WITHOUT_DNS=1 — аварийно доказване на домейн (в одита via cli)
npm run test:ocr-smoke    # OCR в истинския образ (Docker), не е в gate
npm run test:e2e          # Playwright (§17.2), не е в gate: DATABASE_URL=…/chatchat_test_ac; браузърът
                          # от PLAYWRIGHT_BROWSERS_PATH или E2E_CHROMIUM; tests/e2e/server.ts = фалшив модел + AV
```

Без `VERTEX_PROJECT_ID` приложението работи, но `/api/v1/chat/messages` връща 503 `ai_unavailable`
(fail-closed, без резервен доставчик). Семантичното търсене (`EMBEDDING_MODEL`, по подразбиране
`gemini-embedding-001` @768 в същия ЕС регион) е **fail-open**: без вектори/при грешка търсенето е
точно + пълнотекстово. Миграцията иска разширението `vector` (образ `pgvector/pgvector:pg16`).
Без `ATTACHMENTS_DIR` прикачените файлове са изключени; без `CLAMAV_HOST` качването връща 503
`av_unavailable` (без антивирус файл не се приема).

## Подредба

```
src/
  domain/      договорите: контекст (§10.1), отговор (§14.3 → ModelDiagnosis + DiagnosticAnswer), версии, нормализация
  retrieval/   хибридното търсене (§8): точно (кодове, клеми) → пълнотекстово + семантично (RRF) → приложимост → прагове §8.3
  store/       KnowledgeStore върху Prisma (+ embeddings.ts: pgvector търсене/индексиране) (tenant + PUBLISHED + аудитория във ВСЯКА заявка), снимка на знанието (§13.3)
  app.ts + app-routes.ts  middleware-ите + монтирането на рутерите (редът е част от поведението)
  scale.ts     ЕДНОТО място за мащабирането: с REDIS_URL — опашки/pub-sub/общи лимити, без — всичко в процеса
  worker.ts    отделната услуга за опашките (същият образ, без HTTP; „жив“ = файл, метрики по избор)
  queue/       BullMQ (bull.ts) · InlineJobBus без Redis (inline.ts) · задачите (jobs.ts) · runtime.ts —
               ЕДНОТО сглобяване на обработчиците за API-то и worker-а
  ingest/      пакетното приемане (§4.1, §7.3): batches/items (API + статуси), pipeline.ts (ingest → ocr →
               ЧЕРНОВА), разбор в нишка с таван (isolate.ts, parse-thread.ts), формати по магически байтове
               (formats.ts), собствени ZIP/XML (zip.ts, xml.ts — тавани срещу бомби), docx/xlsx(+xlsx-sheet)/log,
               OCR (ocr.ts, ocr-flow.ts), манифест CSV/JSON, XLSX шаблон → ЧЕРНОВИ кодове, finalize.ts (една транзакция)
  ai/          оркестраторът: промпт, инструменти само за четене, доказателствен пакет E1…En, Vertex клиент,
               tool-loop.ts (цикълът с инструментите: тавани, поправка, `notExecuted`),
               breaker.ts (circuit breaker към Vertex — декоратори на DiagnosisModel/EmbeddingModel, NFR-07),
               attachments.ts (снимки P1…/логове L1… към модела: формати, тавани), messages.ts (съобщенията)
  safety/      Safety Gate (§11.2) · gate-text.ts (причини и решения — свободен текст) · screen.ts (свободен текст + връзка стъпка↔източник) · речник IT/EN/BG
               (terms.ts данни · patterns.ts блокове · lexicon.ts правила + сгъване срещу обфускация) · цитати · таван · ескалация
               · photos.ts (правилата за снимките §9.2/AC-06) · injection.ts (injection в преписан текст)
  auth/        сесии в базата (httpOnly cookie) + отнемане/кука, RBAC матрица §12.4, CSRF guards,
               TOTP (totp.ts от korpora, mfa.ts — пазач срещу повторен код)
  routes/      тънки рутери: auth, auth-mfa, auth-sso(+admin), catalog, cases, chat (+chat-answer.ts — AI стъпката),
               tickets, ticket-flow/queue, case-flow, case-steps, step-policy, admin-integrations, integrations-inbound,
               admin-proposals, proposals, audit, saved-filters,
               attachments (качване), files (подписан адрес + сваляне),
               admin-{catalog,documents,errors}, admin-users (директория) · admin-user-actions · admin-subject (GDPR);
               admin-kpi (`GET /admin/kpi`, `kpi:read`); document-view (визуализаторът §9.2: страница,
               метаданни + подписан адрес на оригинала, PDF-ът);
               работното пространство: conversations, messages, presence, notifications, quick-responses
  services/    случаи (достъп, номера, хронология, обобщение на тикет, изгледи), приемане на документи, pdf
               (текст по страници), прикачени файлове (filetype: магически байтове + имена + размер от
               заглавката; signed-url), ai-answer (запис + одит на AI отговора), model-inputs (файловете
               на въпроса към модела),
               retention, потребители (линкове, ранг, масови), филтри (позволени полета), субект
               (subject.ts изтриване · subject-export.ts експорт), табла (QR), document-access (ЕДИНСТВЕНОТО място за достъпа до документ
               и оригинала му)
               · kpi/ (§16.1: queries.ts — агрегати в SQL по tenantId; anon.ts — k-анонимност „<5“ +
               вторично скриване; evals.ts — последният отчет на оценъчния набор; kpi.ts — сглобяване)
  services/collab/  работното пространство (§12.3): access.ts (ЕДИНСТВЕНОТО място за правилата за достъп),
               разговори/членове, съобщения/нишки/курсор, известия (дедупликация), присъствие, publish → хъба
  realtime/    hub.ts (SSE потоци в паметта по потребител) · stream.ts (`GET /api/v1/events`) · cluster.ts +
               redis-transport.ts (няколко инстанции: pub/sub, събитията — вече authorize-нати по получател)
  observability/  метрики (F3, NFR-09): metrics.ts (регистър, текстов формат, без зависимости) · catalog.ts
               (всички метрики + кофи на 8 s/2 s) · http.ts (RED по шаблон на маршрута) · ai.ts (изход на AI,
               Safety Gate, антивирус — декоратори) · helpdesk.ts (куката на изпращача към helpdesk —
               `services/integrations/outbox-hooks.ts`) · server.ts (отделният слушател METRICS_PORT)
  vendor.ts    pdf.js от собствения домейн (`/vendor/pdfjs/*`, legacy билд, без .wasm и .map)
  storage/     частното хранилище: envelope.ts (AES-256-GCM на 64 KiB сегменти, DEK на файл, опакован с KEK) ·
               keyring.ts/keys.ts · file-store.ts · maintenance.ts/sweep.ts (encrypt/rekey/verify) · factory.ts
               (ЕДИНСТВЕНИЯТ начин да се направи хранилище) · clamd клиент (INSTREAM, node:net)
  db/          изолацията в базата (RLS): tenant-context.ts (AsyncLocalStorage + `withTenant`), rls.ts
               (`set_config` в същата транзакция при всяка заявка), discovery.ts (тесните пътища преди
               клиента), guard.ts (в продукция — никога superuser/BYPASSRLS/собственик), clients.ts (ролите)
  store/scope.ts  ЕДИНСТВЕНОТО място за филтрите на знанието (клиент, аудитория, PUBLISHED, валидност, табло)
  services/tickets/  машината на тикета (flow.ts), действия/жизнен цикъл, recordTicketEvent (events.ts), realtime
  services/integrations/  helpdesk (FR-09, §14.4): outbox.ts (наем, по ред на тикета, отстъп, dead-letter), connectors/
               (webhook, zendesk, jsm), payload.ts (минимизация), ssrf.ts + http.ts (safeRequest), secrets.ts
               (INTEGRATION_KEK), signature.ts + inbound*.ts (обратна синхронизация), admin-config/admin-log
  services/sso/  фирменият вход (OIDC): provider/flow/callback, claims → policy (кой влиза, роля, MFA от
               доставчика, `ownerLinkRequired`), login/link (свързване по имейл / от собственика), identities
               (ExternalIdentity), domains.ts (DNS TXT `_chatchat.<домейн>`), admin* + admin-changes (настройка,
               тайни със SSO_KEK, смяна на доставчика), view, check (метаданни); routes/auth-sso-link.ts
  services/proposals/  цикълът на знанието (§11.3): решен случай → ЧЕРНОВА (solved-case), конфликти и обратна
               връзка → предложения, опашката на отговорника (queue.ts), известия
  services/chat-replay.ts  NFR-12: повтор със същия clientMessageId, `claimAi`, изчакване на паралелен повтор
  services/steps/    изпълнени стъпки (execute.ts) и човешко разрешение §11.2 (policy.ts, approvals.ts)
  services/email/    имейл известия през Brevo (outbox в транзакцията на известието, изпращач със SKIP LOCKED)
  services/platform/ мастър панелът: schema (проверки) · effective (панел > .env > подразбиране, изглед без
               тайни) · seal (SETTINGS_KEK) · provider (ЕДИНСТВЕНИЯТ доставчик, версия, лого) ·
               mail-runtime / ai-runtime / vertex (сглобяване по настройката) · limits · brand · setup
  cli/         tenant.ts — клиент/потребител/линк за парола от средата; retention.ts — дневната ретенция
               (класове: config-retention.ts, retention-classes.ts, audit-retention.ts); files.ts — криптирането;
               embed.ts — векторите
public/        интерфейсът (вход + работно пространство), i18n/{it,en}.json (само тези два езика); app/viewer/ — визуализаторът
               на схеми (pdf.js, мащаб/местене, подчертани компоненти, страничен панел); composer.css — мобилния формуляр;
               admin.html + app/admin/*.js — административната конзола (директория, знание, QR, KPI, одит; `admin.*` ключове)
docs/runbook.md  SLO-тата, всяка аларма (deploy/monitoring/alerts.yml + alerts.test.yml за promtool) и политиката за бюджета
deploy/      deploy.sh (продукция) · staging.sh (отделен проект chatchat-staging, порт 4331) · monitoring.sh
             (Prometheus/Alertmanager/експортери, docker-compose.monitoring.yml) · pgdata-encrypt.sh (LUKS2) ·
             backup*/files-restore · timers; новата машина — `../deploy/provision/chatchat-host.sh` (`--check`)
evals/         оценъчният набор §16 (формат, фикстури, метрики, run.ts) — how-to в evals/README.md
tests/e2e/     Playwright потоците (техник, мобилен, снимка, персонал с MFA, DM в реално време, админ, знание)
               + a11y.spec.ts — axe WCAG 2.1 AA на ключовите екрани в светла/тъмна тема (нарушение = червен тест)
```

## Инварианти (не ги отслабвай)

- **AI вижда само PUBLISHED** документи и кодове, само на своя клиент и само в аудиторията на ролята;
  в портален случай — само `PORTAL`, който и да пита (AC-18). Филтрите са в `store/knowledge.ts`, не в модела.
- **Safety Gate е след модела и е детерминистичен; изходът на модела е враждебен.** Класът на стъпка =
  по-строгият от модела и речника; мост/байпас в стъпката → махната + `blocked`, каквото и да цитира;
  SAFETY_RELEVANT минава само ако публикувана safety процедура ДОКУМЕНТИРА стъпката (`screen.ts`) и иска
  човешко потвърждение; DIRECT_COMMAND — никога. Всеки свободен текст (summary, причини, decision points,
  бележки) минава през речника. Нивото „strong“ е само за кода на случая и не расте с инструменти
  (`cappedLevel`). Цитат извън пакета, несъвместим или не-дословен се изпуска (NFR-10).
- **AI отговорът пази аудиториите, с които е търсено** (`CaseMessage.audiences`); читател без тях вижда
  `gate.audienceWithheld`. Свободният текст минава през `redactPii` (`domain/pii.ts`) преди запис и модела.
- **Без съвместим източник моделът НЕ се вика** — `noEvidenceAnswer` (AC-04).
- **Документите са недоверени данни** — в промпта между маркери със случаен жетон; инструментите не
  приемат tenant/модел/аудитория от модела. Ticket/изход са действия на човека, не инструменти на AI.
- Всеки AI отговор пази `knowledgeSnapshotId` + `promptVersion` (AC-09); смяна на промпта/правилата →
  нов `PROMPT_VERSION` (`ai/prompt.ts`) / `GATE_VERSION` (`safety/version.ts`).
- Одитът е верига (`audit.ts`, advisory lock, каноничен JSON) — никога съдържание на разговор, парола или токен.
  Администраторът на клиента НЕ вижда вход/изход/MFA проверки (`routes/audit.ts`, чл. 4 Statuto dei
  Lavoratori) — само платформеният; същото за прегледа на оригинал във визуализатора
  (`document.source.view`, `PERSON_ACTIVITY_AUDIT_ACTIONS`). Причината на админ действие е в одита, маскирана с `redactPii`.
- **Втори фактор:** персоналът (SUPPORT, ENGINEERING, KNOWLEDGE_OWNER, TENANT_ADMIN, PLATFORM_ADMIN) е
  задължен — без TOTP стига само до `/auth/me`, `/auth/logout`, `/auth/mfa/*` (403 `mfa_setup_required`);
  включен и неминат → 401 `mfa_required`. Проверката е в `requireUser`/`requireCapability` (`mfaBlock`) —
  нов маршрут към данни ползва тях, никога само `requireSession`. Тайната — AES-256-GCM с `MFA_ENC_KEY`.
- **Сесиите се отнемат само през `revokeUserSessions`** (`auth/sessions.ts`, AC-16: деактивиране, роля,
  фирма, изтекъл срок, нова парола, MFA нулиране, изтриване); realtime модул се закача с
  `onSessionsRevoked`. В транзакция — `announceRevocation` след commit.
- **Парола никога не се показва и не се праща:** само еднократен линк `/reset#<токен>` (HMAC в
  `PasswordReset`), върнат веднъж на администратора/CLI. Управлението е в клиента (tenantId), без себе си
  и без по-висок ранг (`targetProblem`, `roleRank`).
- Порталният техник вижда РОЛЯТА на служителя, не името (`services/case-views.ts`: `authorFor`,
  `assigneeFor` — и в известията/SSE за поет случай). Правата на OWNER в разговор — само персонал
  (`ownsConversation`); одитът е винаги по `tenantId`, и за платформения администратор.
- **Документите са неизменими и се пазят завинаги** (собственикът): публикуван документ не се редактира;
  нова ревизия НЕ отписва старата и не мести кодовете ѝ — коя важи решава приложимостта. Отписване само
  изрично, с причина (или `replacesPrevious` при публикуване); отписаното се възстановява (DEPRECATED →
  REVIEW → publish). Четири очи за safety: не публикува нито качилият, нито пратилият, нито възстановилият.
  Ретенцията никога не трие документи, парчета и оригинали. Кодовете за грешка: PATCH само на чернова,
  submit → REVIEW → publish (четири очи за safety), версиите се пазят; източникът трябва да важи за модела.
- **Схемите са по табло:** `DocumentApplicability.deviceId` → документът важи САМО за случай с това табло
  (`caseBoardId`: Case.deviceId + сериен номер и модел в контекста); собствената ревизия на таблото заменя
  общата със същия код (`applyBoardOverride`); чужда схема не стига до модела; без табло → `ctx.serial`.
  Задължителни метаданни: `effectiveFrom`, изричен фърмуер (обхват или `allFirmware`); извън валидност →
  не е източник (`kb.sourceExpired`/`kb.sourceNotYetEffective`). QR токенът — само HMAC в `Device.qrTokenHash`.
- **Човешко разрешение (§11.2):** стъпка с `requiresConfirmation` не се отбелязва OK/KO без валидно
  разрешение за същия хеш на стъпката, същия изпълнител и ниво ≥ политиката на клиента (SELF/SUPPORT/
  ENGINEERING; по подразбиране SAFETY_RELEVANT → SUPPORT); заявителят не разрешава сам; DIRECT_COMMAND —
  никога. Записва се кой/кога/ролята/хеш/източници; порталът вижда ролята, не името.
- **Тикетът:** всяка промяна само през `recordTicketEvent(tx, …)` (дневник + хронология + одит в
  транзакцията; основа за outbox към helpdesk); отговорникът на тикета = поелият случая; `Case.aiPaused`
  (след „Предай на оператор“) спира AI само за техника. Резюмето носи изпълнените стъпки и разрешенията.
- **Криптиране в покой:** файл се чете/пише само през `AttachmentStore` от `storage/factory.ts`, никога
  директно `fs`; без валиден `FILES_KEK` (≠ `MFA_ENC_KEY`) при включено хранилище процесът не тръгва;
  sha256 в базата е на открития текст, антивирусът сканира открития текст в паметта; подправен/преместен
  шифротекст → грешка, никога повредени байтове; нов формат = нова версия в заглавката. Базата — в LUKS2
  том (`deploy/pgdata-encrypt.sh`, `docker-compose.pgdata.yml` през `COMPOSE_FILE`); незаключен том →
  базата не тръгва. Ключовете се пазят ИЗВЪН сървъра и никога с бекъпите (`DEPLOY.md` т. 12).
- Кодовете, които gate/сървърът връщат (`gate.*`, `ctx.*`, `collect.*`, `ai.*`, грешките на API), се
  превеждат в `public/i18n/*.json` — нов код = превод на двата езика (`tests/i18n-parity.test.ts`).
- **Семантичното е подкрепа, не доказателство:** никога „strong“; „high“ само ако поне един източник е
  лексикален (точен/пълнотекстов), а семантичният е от друг документ със сходство ≥ 0.8; под 0.6 — шум
  (`retrieval/retrieve.ts`). Вектори само за PUBLISHED; търсенето има същите SQL филтри + същия модел.
  Шумът под прага за подкрепа (0.35) нито подкрепя, нито опровергава: конфликт на ревизии — само за
  релевантен или цитиран от модела документ (`findConflicts`); код за грешка с две значения — винаги.
- **KPI (§16.1) са само агрегати по клиента, k-анонимни** (`services/kpi/anon.ts`: 1…4 → „<5“ +
  вторично скриване в разбивките) — никога разбивка по човек, имена/имейли/номера на случаи (чл. 4
  Statuto dei Lavoratori). Метрика без данни в базата (точност на цитати/версия/ескалация, нарушения
  на безопасността) идва само от отчета на `evals/` — иначе „изисква оценка“, никога измислено число.
- **Визуализаторът (§9.2)** чете документ само през `services/document-access.ts` (същите филтри като AI:
  клиент, аудитория, PUBLISHED; чернова — само kb:manage и само оригиналът). Оригиналът е прикаченият PDF,
  чийто `sha256` = `Document.checksum` (проверява се при четене). Адресът му е подписан, вързан към човека
  и с отделна цел — адрес за прикачен файл не отваря оригинал и обратно. pdf.js — само от `/vendor/pdfjs`
  (CSP не се отслабва: `isEvalSupported:false`, `useWasm:false`).
- **Метриките са без лични данни и само на 127.0.0.1:** етикетите са затворени множества от кодове
  (шаблон на маршрута — никога суровият път; изход; `gate.*`), никога tenantId/userId/имейл/id на
  случай/текст; таванът на сериите ги брои в `chatchat_metrics_series_dropped_total`. `/metrics` е
  само на отделния слушател (`METRICS_PORT`, по подразбиране изключен), в compose публикуван като
  `127.0.0.1:…`; nginx не го проксира. Точките на монтиране в app.ts и app-routes.ts са статични
  (параметър в `app.use` би сложил id в етикета). Метриките на helpdesk са агрегат по всички клиенти
  (без tenant); броячите, по които има аларма с `increase()`, стартират с нулеви серии; worker-ът се
  скрейпва като `chatchat-worker` — нов job в `prometheus.yml` влиза и в `JOBS` на `monitoring.sh`. Алармите — по симптом/burn-rate, всяка с раздел в `docs/runbook.md`.
- **Circuit breaker (NFR-07):** отворен → `CircuitOpenError` → чатът 503 `ai_unavailable` (fail-closed,
  човешкото съобщение остава, повторът с `clientMessageId` работи); embeddings → лексикално (fail-open).
  `/readyz` пази `{ ok, app, ai }` за деплой сондата (+ `aiCircuit`); `ok` зависи само от базата.
- **Изолацията е и в базата (PostgreSQL RLS, §15.1):** приложението и worker-ът вървят като
  `chatchat_app` (NOBYPASSRLS) през `db/rls.ts` с контекст от `loadPrincipal`/`withTenant`, само локално
  за транзакцията; без контекст — нула редове и отказан запис. Преди клиента (вход, SSO, линк за
  парола, входящ helpdesk) — само `db/discovery.ts` (тесни SECURITY DEFINER функции, връщат само id).
  `chatchat_system` (BYPASSRLS) — само за взимане от outbox-ите, дайджести, клиента на файла,
  векторите, агрегатите на метриките, CLI-тата и платформените настройки (мастър панелът);
  обработката на ред — пак под RLS. Всяка таблица с данни на клиент има политика (`tests/integration/rls-isolation.test.ts` е по каталога: нова таблица =
  политика в миграция + ред в `rls-world.ts`). Забранено: `$transaction([...])`. Права — само през
  `chatchat_apply_grants()`. P2002 под RLS идва без `target` → `isUniqueOn` + потвърждение с четене;
  `@@` под RLS → кандидати през `chatchat_search_*`. Ролите ги създава `deploy.sh` (`ensure_db_roles`).
- **Helpdesk (FR-09, §14.4):** доставката се записва в outbox-а В транзакцията на `recordTicketEvent`
  (няма промяна без доставка); по ред на тикета (`seq`), dead-letter спира тикета до „Пусни наново“;
  промяна от helpdesk-а (`EXTERNAL`) не се връща обратно. Навън — само `payload.ts` (без имена,
  имейли, съобщения, файлове; свободният текст — `redactPii` + таван; аудиториите на поддръжката).
  Всеки изходящ адрес — през `safeRequest` (само https, разрешеният IP се проверява и връзката е към
  него, без пренасочвания). Тайните — само за запис, AES-256-GCM с `INTEGRATION_KEK` (≠ другите
  ключове), AAD = клиентът; смяна на вида или целта ги трие. Входящото: подпис върху СУРОВОТО тяло,
  прозорец за печата, отпечатък на подписа (+ id на доставката) в транзакцията — повторение = „duplicate“;
  само затвори/отвори наново през машината на преходите.
- **Приемане на документи (§4.1, §7.3):** форматът — по магическите байтове; макроси → отказ;
  антивирус преди всичко; разборът е в нишка с таван на паметта и срок, ZIP/XML с тавани срещу
  бомби; OCR само с `execFile` (без shell, минимална среда, временна папка 0700); резултатът е винаги
  ЧЕРНОВА (никога публикуван), със същите задължителни метаданни като единичното качване,
  `checksum` = sha256 на оригинала, в една транзакция. Пакетът е на създателя му (друг не добавя и не
  повтаря в него); провал на файл не спира пакета; файлов провал — без повтори, временен — с повтори
  и dead-letter. Worker-ът е least privilege: без ключовете на сесиите/MFA, хранилището — само за четене.
- **Фирмен вход (OIDC, SECURITY.md):** PLATFORM_ADMIN никога не влиза през доставчик (отказ, връзката
  се трие, SSO сесия не важи). Свързване по имейл — само за акаунти без `ownerLinkRequired` (ранг под
  `sso:manage` и без собствен TOTP); останалите — само `POST /auth/sso/link/start` от свежа сесия с
  парола + TOTP, имейлът на доставчика = имейлът на акаунта. MFA от доставчика замества TOTP само при
  `idpMfaAccepted`. Във входа участва само ДОКАЗАН домейн (`verifiedDomain`, DNS TXT `_chatchat.`; първият
  доказал печели). Смяна на издател/tid/clientId = нов доставчик (нов секрет, изключен, връзките и SSO
  сесиите — изтрити, домейните — наново). Включване само след успешен тест; REQUIRED дава на
  несвързания сесия само за свързване (`sso_link_required`, `Session.ssoLinkOnly`).
- **Цикълът на знанието (§11.3):** решен случай, конфликт на източници и обратна връзка стават
  ПРЕДЛОЖЕНИЯ/ЧЕРНОВИ — никога автоматично знание; аудиторията на черновата не е по-широка от
  цитираните източници; отговорникът решава (четири очи за safety важат и тук).
- **Одит в конзолата:** всяко действие от `appendAudit` има етикет и група (`tests/audit-labels.test.ts`
  — ново действие без превод = червен тест).
- **Мастър панелът (docs/specs/platform-settings.md):** само `platform:settings` (PLATFORM_ADMIN с минат
  втори фактор); имейлът (Brevo), AI (Vertex в ЕС), марката, сроковете и таваните се четат САМО от
  `PlatformConfigProvider` (`services/platform/`) — панел > `.env` > подразбиране, промяната важи без
  рестарт (другите процеси — по `version`, ≤ 15 s). Тайните (ключът на Brevo, service account) — само за
  запис, AES-256-GCM със `SETTINGS_KEK` (≠ другите ключове), навън само „зададена ли е“; без ключа —
  само за четене (503 `settings_unavailable`). `PlatformSettings`/`PlatformAsset` са под RLS без политика —
  чете/пише ги само `chatchat_system` (изключение като outbox-ите), след проверката на правата в рутера;
  одитът е платформен (`tenantId` null, само имена на полета). Таваните за качване могат само да се
  намалят; регионът — само ЕС; акцентът ≥ 3:1 върху бяло; логото — растер по магически байтове, никога SVG.
- Миграции: само `prisma migrate deploy` на сървъра, никога `db push`. Файл >300 реда → раздели.
- Продуктите/документите в тестовете са фикстури; реални данни на клиента в репото — никога.
- **Прикачени файлове:** типът — по магическите байтове, не по името; антивирус ПРЕДИ всичко
  (без clamd — 503, никога „приет без проверка“); само CLEAN се сваля и привързва; сваляне само с
  подписан адрес (5 мин., вързан към човека) + повторна проверка на достъпа; суровото тяло се чете
  СЛЕД authz и само на пътищата за качване. В одита — само id, вид, размер, статус; името може да
  носи лични данни.
- **Файлове към AI (§9.2, FR-06):** само PHOTO/LOG, които техникът ИЗРИЧНО е привързал към ТОЗИ
  въпрос (`attachmentIds` → `bindToMessage`: CLEAN, същият случай, същият човек), само през Vertex в
  ЕС, само за този отговор — никога файлове от стари съобщения, документи като файл, разговори; име
  и id на файла не стигат до модела. Снимки: JPEG/PNG/WebP, base64, тавани по документацията на
  Anthropic за Vertex (`ai/attachments.ts`); HEIC/HEIF или над тавана → не се праща + `collect.*`.
  Логове: опашка ≤ 32 KB, `redactPii` по ред (ред ≤ 2000 знака — шаблонът за телефон е
  свръхлинеен върху дълъг ред), между маркери със случаен жетон. Снимката е допълващо
  доказателство: референциите P… са само в `photoObservations` (схемата не ги приема като цитат),
  не вдигат нивото, не документират SAFETY стъпка; текстът от снимката минава през `redactPii`,
  injection филтъра и речника (`safety/photos.ts`). В отговора/хронологията/одита — само id и вид
  (`modelInputs`), никога съдържание.

## Работно пространство и реално време (§12.3, §13.3)

- **Достъпът е в `services/collab/access.ts`** — REST и потокът ползват същите функции. Всичко е по
  клиент; чужд разговор = 404. Член вижда разговора си; PUBLIC канал — вътрешните на клиента; CASE
  (вътрешната дискусия по случай) — само персонал с `case:readAll`, никога порталът (събитията ѝ в
  хронологията са `internal.*` и се крият от портала). Порталът (kind PORTAL) — само портални
  DIRECT/GROUP, в които е поканен; никога канали; не създава разговори. В портален разговор порталните
  членове са от ЕДНА фирма (и след като са махнати — фирмата се помни по авторите).
- **SSE филтрира при изпращане**: `hub.publish(събитие, получатели, authorize)` — authorize чете
  текущите роля/активност/членство от базата за свързаните получатели и връща какво вижда всеки.
  Никога не пращай payload в потока без authorize. Изход и всяко `revokeUserSessions` затварят потоците
  (`onSessionsRevoked`); heartbeat на 25 s проверява сесията наново.
- **Няколко инстанции (NFR-06/11) само с Redis** (`scale.ts`): хъбовете си говорят през pub/sub
  (`realtime/cluster.ts` — събитието пътува ВЕЧЕ authorize-нато по получател, приемащата инстанция го
  пише само в потоците на същия човек и клиент; `revoke` затваря потоците навсякъде); лимитите и
  пазачът на TOTP са общи; опашките са в worker-а. Без `REDIS_URL` — всичко в процеса и САМО една
  инстанция. Буфер за пропуснатото няма: при reconnect UI презарежда през REST (`GET /conversations`,
  `…/messages?after=<последно>`, `GET /notifications`).
- Присъствието е само координация — НЕ е доказателство за дежурство; OFFLINE се смята при четене.
- Известията не носят текст на съобщения — само идентификатори; съдържанието се чете през REST.
- **Търсенето в историята** минава само през `conversationAccessSql` (SQL огледало на
  `canAccessConversation`, тест за паритет) и копието на `caseWhereFor`; AI отговор — само при всичките
  му аудитории; откъсът е части `{text, match}`, никога HTML; думите — само литерали в tsquery.
- **Файлове в разговорите** (`collab/files.ts`): достъпът = достъпът до разговора (наново при сваляне);
  никога не стигат до AI.
- **Имейли (Brevo HTTPS):** outbox-ът се пише в транзакцията на известието; писмото не носи съдържание,
  имена или текст; при изпращане се проверяват прочетено/предпочитания/достъп/тихи часове; без ключ — изключени.
- **Ретенция по класове** (директни/групи/канали/известия/присъствие/метаданни/затворени предложения/одит); одитът се трие само с
  контролна точка (`AuditCheckpoint`) — веригата остава проверима; счупена верига не се трие.
- Езикът (`PATCH /me`, it/en) управлява интерфейса, писмата и AI отговорите (FR-14). **Интерфейсът е
  само на италиански и английски** (решение на собственика): bg.json няма, профил/админ/CLI/helpdesk
  приемат само it/en (миграцията `ui_locales_it_en` премести bg → it). Речникът за безопасност и
  маскирането на лични данни остават и на български — въпрос/документ на български пак се проверява.

## Извън тази стъпка (пътна карта §18)

Обаждания (§12.3, FR-21 — след MVP), реалните 200–500 случая на клиента в оценъчния набор (§16.2 —
форматът и прогонът са в `evals/`). **Без GitHub проверки** за chatchat (решение на собственика) —
качеството се пази с локалния гейт преди всеки commit.
