# Discord App Verification + Privileged Intents — готовите отговори (v3.15.2)

Един документ за трите формуляра в Developer Portal, които собственикът попълва
**сам**: App Verification, Privileged Intent review (при 10 000+ потребители и
после **всяка година**) и Premium Apps onboarding. Отговорите са на английски
(езикът на формулярите) и са **сверени с кода** — гейтът
`backend/src/__tests__/discordCompliance.test.js` пада, ако intents/правата в
кода се разминат с този документ. Промениш ли intent или право — първо кода,
после тук, после гейта.

**Източници (сверени 18.09.2026; ревюто на intents — пресверено 16.12.2026):**
- „How Do I Get My App Verified?" — help-center статия 23926564536471 (edited 2024-08-30)
- „What are Privileged Intents?" — 6207308062871 (2026-06-10); „How do I get Privileged
  Intents for my bot?" — 6205754771351 (2026-06-11); „Changes to Privileged Intent Access
  for Discord Apps" — 40281523410967 (2026-06-11)
- Guides: `docs.discord.com/developers/gateway/getting-started-with-privileged-intent-review`
  и `…/you-might-not-need-a-privileged-intent`
- `docs.discord.com/developers/events/gateway` → „Message Content Intent“ (кои съобщения идват
  със съдържание и без intent-а) и „List of Intents“; `…/events/gateway-events` → „Request Guild
  Members“ (целият списък иска GUILD_MEMBERS); `…/resources/guild` → „List Guild Members“ (иска
  intent-а), „Get Guild Member“ и „Search Guild Members“ (без бележка за intent) — 16.12.2026
- „Premium Apps Onboarding" — 17708927296663 (2024-12-12); „App Directory Inclusion
  Guidelines" — 8852009977879 (2025-10-09); „App Discovery: Content Requirements Policy" —
  9489299950487 (2026-09-09)
- Кодът: `bot/src/index.js` (intents), `bot/src/utils/permissionCheck.js` (покана),
  `backend/src/jobs/dataRetention.js` (ретенция), `legal/ROPA.md`, `legal/DPA.md`,
  `legal/breach-procedure.md`, `docs/DISCORD_COMPLIANCE.md`

Правните изводи тук не са правен съвет.

## 0. Какво важи днес (правилата от 10.06.2026)

| Факт | Стойност | Следствие за нас |
|---|---|---|
| Заверката е задължителна над | **100 сървъра** | Прави се веднъж; чеклист в Portal → App Verification; Stripe Identity на собственика на Team-а |
| Привилегированите intents под | **10 000 уникални потребители** (сбор по сървърите) | Просто се включват от Bot → Privileged Gateway Intents; **без** заявка |
| Над 10 000 | известие по имейл/DM + в портала; **90 дни** за въпросник | Отговорите са в §3–§4; ботът продължава да работи и да влиза в сървъри по време на ревюто |
| Годишно | повторна заявка за всеки одобрен intent | Обновяваш §3 ако употребите са се променили, и подаваш пак |
| Заверка и intent review | **отделни** процеси | Едното не чака другото |

Ползваме **два** от трите привилегировани intent-а: **Message Content** и **Server
Members**. **Presence НЕ се иска** и не се включва — нямаме употреба.

## 1. App Verification — чеклистът в портала

Портал → App → **App Verification**. Стъпките, които зависят от нас:

| Стъпка | Стойност / къде |
|---|---|
| Team-owned app | приложението в Team; собственикът 18+; 2FA и потвърдени имейли на всички членове |
| Privacy Policy URL | `https://supremebot.carbonstealth.eu/privacy` (General Information) |
| Terms of Service URL | `https://supremebot.carbonstealth.eu/terms` (General Information) |
| App description | §2 по-долу |
| Identity | Stripe Identity на собственика на Team-а (може да поиска повторно) |
| Slash команди | да — всички команди са application commands (`/commands` на сайта) |
| Съдържание | без възрастово/насилствено/IP-нарушаващо съдържание в име, описание, команди |

## 2. App description (копирай)

> Supreme Bot is a server management app for Discord communities: a ticket system
> (private support channels or threads with an HTML transcript for the server
> owner), application forms, member verification (captcha / account-age gate),
> reaction roles, autoroles and welcome messages, scheduled messages, an optional
> server activity log, and an optional automatic AI first reply (labelled as AI)
> for support tickets. Server administrators configure everything from a web dashboard
> (Discord OAuth2 login). Premium features are sold only through Discord Premium
> Apps (monthly guild subscriptions). Operated by Carbon Stealth VCC (Bulgaria, EU);
> data is hosted in the EU. Privacy Policy: https://supremebot.carbonstealth.eu/privacy —
> Terms: https://supremebot.carbonstealth.eu/terms — data deletion for any user:
> `/privacy delete` in Discord.

## 3. Privileged Intents — use case per intent (копирай)

Ревюто сравнява декларираното с реалното поведение. Копира се само текстът в
цитатите (`>`); редовете „Код:“ под тях са за нас — ревюерът няма достъп до репото.
Пресверено ред по ред на 16.12.2026 (3.15.2) от двама агенти (Кодаджията — кода,
Дискорджията — твърденията срещу кода и docs.discord.com). Предишният текст твърдеше
неверни неща: че AI отговорът чете съобщения, че списъкът с членове никога не се тегли
(тегли се на две места — `bot/src/utils/memberCacheWarm.js` и
`backend/src/services/roundRobin.js`), и пропускаше, че редакциите от всеки канал стигаха
до бекенда. Поправено е (кодът или текстът); гейтът `discordCompliance.test.js` го пази.

### 3.1 Message Content (`GatewayIntentBits.MessageContent`, `bot/src/index.js`)

**Which features require it (three, nothing else):**

> 1. **Ticket transcripts.** When a member opens a support ticket, the bot creates
>    a private channel or thread. New and edited messages inside that ticket
>    channel are recorded (author id, author name, text, attachment URLs, message
>    id) so that the server owner gets a transcript when the ticket closes — the
>    record of the support case. Edits keep the original text and deletions are
>    marked, not erased. Before any text leaves the bot, the bot asks our backend,
>    sending only the channel id, whether the channel is an open ticket. In every
>    other channel the message is ignored and its text is never sent anywhere or
>    stored.
> 2. **Server activity log, "messages" category (opt-in, off by default).** The
>    activity log is disabled by default and the "messages" category is not among
>    its default categories; only an administrator with Manage Server can turn it
>    on. When it is on, the text of an edited message (before and after) and of a
>    deleted message is posted as a summary to a log channel in the same server, so
>    that the server's moderators can review edits and deletions. The text is not
>    stored in our database and never shown in our dashboard; messages from bots
>    are skipped.
> 3. **Counting mini-game (opt-in, off by default).** An administrator can
>    designate one channel as the counting channel. The bot reads messages in that
>    channel only, to check whether each one is the next number in the chain; the
>    channel is checked before the text is read. The text is evaluated and
>    discarded: we keep only the current number, the server's record and the id of
>    the last member who counted. Levels and XP count message events with a
>    cooldown and never read text.
>
> **Not a use of this intent:** the optional automatic AI first reply in a new
> ticket does not use Message Content. Its only input is the optional reason a
> member types into the `/new` slash command; no message received through the
> gateway is ever sent to the AI provider. Form answers collected in DMs, the
> "open ticket from this message" context-menu command and the bot's own messages
> fall under Discord's exceptions for DMs, message context-menu commands and
> messages the app sends.

Код: 1 — `bot/src/utils/ticketChannel.js`, `bot/src/events/messageCreate.js`,
`bot/src/events/messageUpdate.js`, `backend/src/routes/bot.js` (`/ticket-message/:id`: оригиналът
при първа редакция, `deletedAt` при изтриване). 2 — `bot/src/events/messageUpdate.js`,
`messageDelete.js`, `messageDeleteBulk.js` (само броят), `bot/src/utils/serverEventLog.js`
(каналът е от същия guild, нищо в базата); по подразбиране — `backend/prisma/schema.prisma`
(`eventLogEnabled false`, категории `voice/members/moderation`). 3 — `bot/src/utils/minigames.js`,
`backend/src/lib/game/counting.js`, `bot/src/utils/game.js`. AI — `bot/src/commands/new.js` →
`interactionCreate.js` (`openReason`) → `backend/src/routes/bot.js` (`firstMessage`) →
`backend/src/services/aiReply.js`. Изключения — `bot/src/utils/formSession.js` (ЛС),
`interactionCreate.js` (`targetMessage`).

**Why interactions cannot replace it:**

> 1. A ticket is a free-form conversation between a member and the server's staff
>    in a channel, not a command. Slash commands, modals and context menus capture
>    one explicit input, not an ongoing exchange between several people, and the
>    transcript must reflect what was said, including edits. The "mentions the app"
>    exception does not help: members talk to staff, not to the bot. Reading the
>    channel history through the REST API when the ticket closes does not help
>    either: without the intent Discord returns empty message content there too.
> 2. The activity log records edits and deletions that members make in the
>    server's channels. Those messages are not addressed to the bot, and Discord's
>    own audit log does not contain the text of edited or deleted messages.
> 3. In the counting game the message itself is the move: members type the next
>    number in the channel. The feature is opt-in, off by default and bound to the
>    one channel an administrator designates.
>
> Prefix commands are not used anywhere: every command is a slash command.

**Data handling:**

> Message text is stored only for ticket channels, as part of the ticket record.
> The rendered transcript is encrypted at rest at application level
> (AES-256-GCM). On the Free tier, the messages of a closed ticket are deleted 30
> days after it closes. On Premium they are kept until the server operator deletes
> them, and the Free-tier rule applies once the subscription has ended and its
> 30-day export window has passed. When the bot is removed from a server, the
> server's personal data is purged 30 days later. Activity-log text is only posted
> to the server's own log channel and is not stored by us; counting text is
> evaluated and discarded. Any user can run `/privacy delete` in Discord (no
> dashboard needed): their identity is removed from our data and transcripts are
> regenerated without it; the ticket text itself stays as the server's support
> record, because the server operator is the controller, unless the user asks us
> by e-mail for full erasure. Message content is never used to train
> machine-learning models, never sold and never shared for advertising.

Код: `backend/src/lib/transcriptAtRest.js`, `backend/src/jobs/dataRetention.js` (Free 30 дни → редовете
се трият; Premium + прозорец за експорт; чистене на сървъра), `backend/src/lib/dsr.js`
(`identity` от `/privacy delete`, `full` само от админ конзолата).

### 3.2 Server Members (`GatewayIntentBits.GuildMembers`, `bot/src/index.js`)

**Which features require it:**

> Each of these features is switched on per server by its administrators.
> 1. **Welcome messages and autoroles** when a member joins. Autoroles work
>    together with verification panels, for example an "Unverified" role that the
>    panel removes after verification.
> 2. **Sticky roles:** a member's role ids are saved when they leave and given back
>    when they rejoin. They are not saved when a kick or a ban is detected.
> 3. **Closing a departed member's open tickets** (a ticket-panel option).
> 4. **Server activity log, "members" category:** joins, leaves, kicks, role and
>    nickname changes and timeouts, posted to a log channel in the same server.
> 5. **Member list over the gateway, only for Sticky roles.** discord.js includes a
>    leaving member's roles in the leave event only if that member is in the bot's
>    memory cache. On servers where an administrator has enabled Sticky roles, the
>    bot therefore requests the server's member list once per bot start: one
>    server at a time, with a 3-second pause between servers. Servers that enable
>    the feature later are picked up within 10 minutes. The list is kept only in
>    the bot's memory cache, where it gives the leave event its roles and lets the
>    "members" log show role and nickname changes. It is not written to our
>    database. On servers without Sticky roles the bot never requests the list over
>    the gateway.
> 6. **Round-robin ticket assignment (Premium, opt-in).** When a ticket is created
>    on a server that has enabled round-robin, our backend lists the server's
>    members through Discord's REST API (List Guild Members, at most 10 pages of
>    1,000) with the bot's token. It keeps only the ids of non-bot members who hold
>    the staff role the administrator chose, and assigns the ticket to the next of
>    them in turn. The list is processed in memory and discarded; only a rotation
>    counter and the ticket's assignee are saved.

Код: 1 — `bot/src/events/guildMemberAdd.js` (autorole, приветствие, `rolesRemovedByVerified`).
2 — `bot/src/events/guildMemberRemove.js` (одитният дневник + повторен опит + `bans.fetch`),
`guildMemberAdd.js`, `guildBanAdd.js`. 3 — `guildMemberRemove.js` (`autoCloseOnLeave`).
4 — `guildMemberUpdate.js`, `guildMemberAdd.js`, `guildMemberRemove.js`; банът е в категория
„moderation“ през непривилегирования GuildModeration (`guildBanAdd.js`). 5 —
`bot/src/utils/memberCacheWarm.js` (единственото `members.fetch()` без аргумент; входове:
`ready`, `guildCreate.js`, `/internal/member-cache-warm`, всеки white-label клиент). 6 —
`backend/src/services/roundRobin.js`, викан от `backend/src/routes/bot.js` при създаване на тикет.

**Why the REST alternatives are not enough:**

> Items 1–5 react to joins, leaves and member updates at the moment they happen.
> There is no interaction to hook into, no user id known in advance, and no REST
> endpoint that reports these events. For item 6, Discord's API has no endpoint
> that lists the members of one role, so the holders of the staff role can only be
> found by listing the members. Where a single lookup is enough, the bot already
> uses one: permission checks, verification, forms, giveaway draws (each entrant
> looked up by id), the dashboard's "add member to ticket" search (Discord's member
> search, at most 10 results) and the display names of game players on the
> operator's dashboard (looked up per id, never stored). Discord's documentation
> lists no intent requirement for these single lookups.

**Data handling:**

> Only what the enabled feature needs. Sticky-role snapshots hold role ids and are
> deleted when the roles are given back, on a ban, when the server turns the
> feature off, on an erasure request, or after 180 days. Activity-log events are
> posted to the server's own log channel and not stored by us. The member list for
> Sticky roles lives only in the bot's memory, and the round-robin list only for
> the duration of one request. No presence data, no profile scraping. Everything
> is scoped to the server that installed the bot.

Код: `backend/src/jobs/dataRetention.js` (180 дни), `backend/src/routes/bot.js` (`DELETE
/member-roles`), `bot/src/events/guildBanAdd.js`, `backend/src/routes/servers.js` (изключено →
трие), `backend/src/lib/dsr.js`.

### 3.3 Presence — not requested

> Not enabled in the Developer Portal and not requested by the gateway client.
> No feature reads status or activity.

## 4. Data security and privacy questions (копирай)

**Where and how is the data stored?**

> PostgreSQL on a dedicated VPS at netcup GmbH (Germany, EU); Redis for
> short-lived counters and form sessions. All services listen on localhost behind
> a TLS-terminating reverse proxy (HTTPS only, HSTS with preload). The application
> containers (API, bot and web) run with all Linux capabilities dropped and
> no-new-privileges. Secrets live only on the server (mode 600), never in the
> repository or the deploy archive.

**Encryption:**

> In transit: HTTPS everywhere. At rest, at application level with AES-256-GCM:
> Discord OAuth tokens, white-label bot tokens, webhook secrets, staff TOTP
> secrets and the rendered ticket transcripts. Individual ticket message rows are
> stored in PostgreSQL until the retention rules delete them. Database volume
> encryption is the hosting layer's responsibility.

**Who has access?**

> Staff access to the admin console requires Discord OAuth2 login plus a TOTP
> second factor (mandatory for staff roles), a fresh re-verification for
> destructive actions and an optional admin IP allowlist. Sessions are
> server-side, in httpOnly, secure, sameSite cookies, for 7 days. All admin actions
> are written to an audit log (2-year retention). Brute-force protection escalates
> from per-IP to per-subnet blocks and alerts the owner.

**Retention and deletion:**

> Ticket messages on the Free tier: deleted 30 days after the ticket closes. On
> Premium: kept until the server operator deletes them; the Free-tier rule applies
> once the subscription has ended and its 30-day export window has passed. When the
> bot is removed from a server, the server's personal data (tickets and their
> messages, forms, settings, game data) is purged 30 days later, unless the server
> still holds an active paid subscription or is within its export window; billing
> and audit records are kept as the law requires. Sticky-role snapshots: 180 days.
> Verification attempts: 90 days. Sessions: 7 days. Error monitoring: 30 days.
> Deletion on request: `/privacy delete` in Discord for any user (identity
> anonymized, transcripts regenerated without it); dashboard self-service (GDPR
> Art. 15 export and Art. 17 deletion); the admin console for requests received by
> e-mail at info@carbonstealth.eu (target ≤72 h).

**Sharing with third parties:**

> No sale, no advertising, no data brokers. Sub-processors under DPA/SCC only:
> netcup (hosting, EU), Discord (delivery and seller of record for Premium Apps),
> Google Gemini (only when a server administrator enables AI replies, and only if
> the operator has attested a paid tier that does not train on submitted content —
> otherwise AI replies stay off), Sentry (error monitoring, no message content).
> Message content is never used to train machine-learning models.

**Incident response:**

> A documented breach procedure: containment, assessment, notification of the
> supervisory authority within 72 h, of affected users, and of Discord (Developer
> Terms §5(c)). Security alerts (blocks, MFA changes, denied admin access) are
> delivered to the owner in real time.

Код: `docker-compose.yml` (`cap_drop: ALL` + `no-new-privileges` на backend/bot/frontend;
postgres и redis — без), `frontend/nginx-security-headers.conf` (HSTS preload),
`backend/src/lib/crypto.js`, `backend/src/lib/transcriptAtRest.js` (само `archiveHtml`),
`backend/src/jobs/dataRetention.js`, `backend/src/services/aiReply.js`
(`AI_REPLY_TRAINING_ATTESTED`), `backend/src/instrument.js` (`beforeSend`),
`legal/breach-procedure.md`. TLS версията е на хост проксито — не е в репото.

**Screenshots to attach (reviewers value them):** a ticket channel and the closing
transcript; the Server Activity Logging settings with the categories off by
default; the counting-channel setting; the Sticky Roles toggle; the round-robin
setting; the `/privacy delete` flow; the AI replies toggle with its attestation
notice (to show that the AI input is the `/new` reason, not channel messages).
Short screen recordings per feature are even better (§8).

## 5. Bot invite — правата, които искаме (без Administrator)

Поканата (`bot/src/utils/permissionCheck.js`, `frontend/src/lib/invite.js`)
иска `permissions=2252195219238032`, тоест точно тези 14 права:

| Право | За какво |
|---|---|
| View Channels, Send Messages, Embed Links, Attach Files, Read Message History | тикети, панели, приветствия, транскрипти |
| Manage Channels | създаване/затваряне на тикет канали |
| Manage Threads, Create Private Threads, Send Messages in Threads | тикети в нишки |
| Manage Messages | лепкави съобщения, чистене на панели |
| Manage Roles | верификация, autorole, reaction roles, sticky roles |
| View Audit Log | актьорът в Server Activity Logging |
| Create Public Threads | нишка под всяко съобщение за преглед на кандидатура (3.14.0, `CREATE_PUBLIC_THREADS`, 1<<35). Препоръчително: без него кандидатурата се публикува, само нишка няма — ботът дори не опитва. |
| Pin Messages | закачане на приветствието в тикета. От 2026 закачането е отделно право (`PIN_MESSAGES`, 1<<51) и не идва с Manage Messages. Препоръчително, не задължително: сървър, поканил бота по-рано, го няма и тикетите му работят — само приветствието не се закача. |

За канал-стръвта (`/bait`) се искат още **Ban Members** (изгонване, бан) или **Timeout Members**
(заглушаване). Те **не са** в поканата: дават се ръчно на ролята на бота само от сървър, който включи стръвта.

Промяна на правата = промяна на числото на двете места (`permissionCheck.js`, `lib/invite.js`) + тук;
гейтът (`discordCompliance.test.js`) сверява трите и търси разминало се число из фронтенда и README.

## 6. Premium Apps onboarding — след заверката

Портал → Monetization. Чеклистът на Discord (статия 17708927296663): заверено
приложение · Team · собственик 18+ · 2FA + имейли · slash команди · Terms +
Privacy линкове · без вредно съдържание · payout с валиден метод · приети
Monetization Terms и Policy. После: две месечни **guild** SKU-та
(`docs/DISCORD_MONETIZATION.md` §3) → `DISCORD_SKU_PREMIUM` и
`DISCORD_SKU_WHITELABEL` в `backend/.env` и `bot/.env` → деплой →
`GET /api/billing/config` връща `"configured":true` и smoke минава 10/10.

## 7. Годишното подновяване — какво се обновява

1. Сравни §3 с `bot/src/index.js` и `bot/src/events/`. Гейтът пада при нов или махнат
   intent, при второ място с пълния списък с членове, при текст на съобщение, който тръгва
   преди проверката „тикет ли е“, и при AI, обявен като употреба на Message Content. Нова
   УПОТРЕБА на същия intent (нов `message.content` в нов файл) гейтът не я хваща — нея я
   четеш ти: `grep -rn "\.content\b" bot/src --include=*.js | grep -v __tests__`.
2. Обнови ретенцията в §4, ако `dataRetention.js` или `legal/ROPA.md` са сменени.
3. Свери датите на източниците горе през help-center API-то
   (`…/api/v2/help_center/en-us/articles/<id>.json`, поле `edited_at`).
4. Не подавай преди известието на Discord; после имаш 90 дни, а достъпът се пази по време
   на ревюто.

## 8. Чеклист за собственика — преди „Submit“ (срок 15.03.2027)

Подаваш **ти** (Developer Portal → приложението → известието за ревю). Аз само подготвям.

**Преди да подадеш — потвърди (иначе текстът в §3–§4 е неверен):**
- [ ] **Sentry пази грешките до 30 дни.** Политиката, ROPA, TIA и §4 вече казват 30 (решение от
      16.12.2026). Провери срока в настройките на Sentry. Ако планът ти пази повече и не се
      сменя — кажи ми и връщам текста; не подавай с 30, ако не е 30.
- [ ] **3.15.2 е деплойнат.** Поправките „редакции само от тикет канали“ и „раздаване по един
      член“ трябва да са на живо преди ревюто — декларираме поведението от 3.15.2.
- [ ] **`AI_REPLY_TRAINING_ATTESTED`** на сървъра: `true` само ако Gemini е на платен слой, който
      не обучава върху данните. Иначе AI отговорите стоят изключени и текстът пак е верен.
- [ ] **Хостингът** е netcup, Германия (§4 го казва).
- [ ] **Round-robin.** Декларираме го (§3.2 т.6): бекендът тегли списъка с членове през REST при
      всеки нов тикет на сървър с включено разпределяне по ред. Ако предпочиташ да го няма във
      формуляра, функцията трябва да се смени (напр. изричен списък от хора вместо „всички с
      роля“) — кажи ми преди подаването.
- [ ] `https://supremebot.carbonstealth.eu/privacy` и `/terms` се отварят.

**Какво да приготвиш:**
- [ ] Тестов сървър с бота и включени: тикет панел, лог „messages“ + „members“, counting канал,
      Sticky roles, round-robin.
- [ ] Кратки записи на екрана (по 20–40 s): тикет → транскрипт; редакция в обикновен канал (не
      влиза никъде) и в тикет канал (влиза); лог „messages“ включен/изключен; counting; член
      излиза и влиза пак → ролите се връщат; `/privacy delete`.
- [ ] Снимките от §4.

**Във формуляра:** избери **Message Content** и **Server Members**; **Presence — не**.
Копирай §3.1 и §3.2 в полетата за всеки intent, §4 — във въпросите за данните. Само текста в
цитатите — без редовете „Код:“. Ако поле има лимит на дължината, съкрати „Data handling“, не
списъка с употребите.

**White-label ботове:** всеки е отделно приложение с отделен Dev Portal. Ако някой стигне
10 000 потребители, получава свое известие — същите отговори важат (същите intents, гейтът
го пази), подава собственикът на онзи бот.
