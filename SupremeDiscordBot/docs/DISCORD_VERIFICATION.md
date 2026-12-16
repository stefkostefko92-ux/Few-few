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

Ревюто сравнява декларираното с реалното поведение. Всяка употреба по-долу сочи
файл; няма употреба, която да не е в кода, и няма код, който да ползва intent-а
извън изброеното. Пресверено ред по ред на 16.12.2026 (3.15.2): предишният текст
твърдеше две неверни неща — че AI отговорът чете съобщения и че списъкът с членове
никога не се тегли — и пропускаше, че редакциите от всеки канал стигаха до бекенда.
Трите са поправени (кодът или текстът), гейтът ги пази.

### 3.1 Message Content (`GatewayIntentBits.MessageContent`, `bot/src/index.js`)

**Which features require it (three, nothing else):**

> 1. **Ticket transcripts.** When a member opens a support ticket, the bot creates
>    a private channel or thread. New and edited messages *inside that ticket
>    channel* are recorded (author id, author name, text, attachment URLs, message
>    id) so the server owner receives an HTML transcript when the ticket closes —
>    the audit record of the support case. Edits keep the original text and
>    deletions are marked, not erased. Before any text leaves the bot, the bot asks
>    our backend — sending only the channel id — whether the channel is an open
>    ticket; in every other channel the message is ignored and its text is never
>    sent anywhere or stored (`bot/src/utils/ticketChannel.js`,
>    `bot/src/events/messageCreate.js`, `bot/src/events/messageUpdate.js`).
> 2. **Server activity log, "messages" category (opt-in, off by default).** The
>    activity log is disabled by default and the "messages" category is not among
>    its default categories. Only an administrator with Manage Server can turn it
>    on. When on, the text of an edited message (before and after) and of a deleted
>    message is posted as a summary to a log channel *in the same server*, so the
>    server's moderators can review edits and deletions. The text is not stored in
>    our database and never shown in our dashboard; messages from bots are skipped
>    (`bot/src/events/messageUpdate.js`, `messageDelete.js`, `messageDeleteBulk.js`,
>    `bot/src/utils/serverEventLog.js`).
> 3. **Counting mini-game channel (opt-in).** If an administrator designates one
>    channel as the counting channel in the dashboard, the bot reads messages
>    *in that channel only* to check whether each one is the next number in the
>    chain (`bot/src/utils/minigames.js` — the channel id is compared before
>    `message.content` is touched). The text is not stored: the backend keeps only
>    the current number, the server record and the id of the last member who
>    counted (`backend/src/lib/game/counting.js`). Levels and XP count message
>    *events* with a cooldown and never read text (`bot/src/utils/game.js`).
>
> **Not a use of this intent:** the optional automatic AI first reply in a new
> ticket does not use Message Content. Its only input is the optional reason a
> member types into the `/new` slash command (`bot/src/commands/new.js`); no message
> received through the gateway is ever sent to the AI provider. Form answers
> collected in DMs, the "open ticket from this message" context-menu command and
> the bot's own messages are covered by Discord's exceptions for DMs, message
> context-menu commands and messages the app sends.

**Why interactions cannot replace it:**

> 1. A ticket is a free-form conversation between a member and the server's staff
>    in a channel, not a command. Slash commands, modals and context menus capture
>    one explicit input, not an ongoing multi-party exchange, and the transcript
>    must reflect exactly what was said, including edits. The "mentions the app"
>    exception does not help: members talk to staff, not to the bot.
> 2. The activity log records edits and deletions made by members in the
>    server's channels. Those messages are not addressed to the bot, and Discord's
>    own audit log does not contain the text of edited or deleted messages.
> 3. In the counting game the message itself is the move: members type the next
>    number in the channel. Requiring a slash command for every number would turn
>    the game into a form.
>
> Prefix commands are not used anywhere: every command is a slash command.

**Data handling:**

> Message text is stored only for ticket channels, as part of the ticket record.
> Transcripts (`archiveHtml`) are encrypted at rest at application level
> (AES-256-GCM, `backend/src/lib/transcriptAtRest.js`). Retention: on the Free
> tier, closed tickets are anonymised 30 days after closing; on Premium they are
> kept until the server operator deletes them, and the Free-tier rule applies
> once the subscription has ended and its 30-day export window has passed; all
> data of a server is purged 30 days after the bot is removed
> (`backend/src/jobs/dataRetention.js`). Activity-log text is only posted to the
> server's own log channel and is not stored by us. Counting text is compared and
> discarded. Any user can run `/privacy delete` in Discord (no dashboard needed):
> their identity is removed from our data and transcripts are regenerated without
> it; the ticket text itself stays as the server's support record (the server
> operator is the controller) unless a full erasure is requested from us by e-mail
> (`backend/src/lib/dsr.js`). Message content is never used to train
> machine-learning models, never sold and never shared for advertising.

### 3.2 Server Members (`GatewayIntentBits.GuildMembers`, `bot/src/index.js`)

**Which features require it:**

> The member events (`GUILD_MEMBER_ADD` / `UPDATE` / `REMOVE`) power these
> features, each switched on per server by its administrators:
> 1. **Welcome messages and autoroles** when a member joins, including the
>    verification role on join (`bot/src/events/guildMemberAdd.js`).
> 2. **Sticky roles:** the member's role ids are saved when they leave
>    voluntarily and given back when they rejoin; nothing is saved on a kick or
>    a ban (`bot/src/events/guildMemberRemove.js`, `guildMemberAdd.js`,
>    `guildBanAdd.js`).
> 3. **Closing a departed member's open tickets** (a ticket-panel option,
>    `bot/src/events/guildMemberRemove.js`).
> 4. **Server activity log, "members" category:** joins, leaves, kicks, bans,
>    role and nickname changes and timeouts, posted to a log channel in the same
>    server (`bot/src/events/guildMemberUpdate.js`, `guildMemberAdd.js`,
>    `guildMemberRemove.js`).
> 5. **Member list request, only for Sticky roles.** discord.js includes a
>    leaving member's roles in the leave event only if that member is in the
>    bot's memory cache. On servers where an administrator has enabled Sticky
>    roles, the bot therefore requests the server's member list once per bot
>    start: one server at a time, with a 3-second pause between servers, and
>    servers that enable the feature later are picked up within 10 minutes.
>    This is the only place in the code that requests the member list
>    (`bot/src/utils/memberCacheWarm.js`; a test fails if a second one appears).
>    The list is kept only in the bot's memory cache, so that the leave event
>    carries the roles; it is not written to our database and not used for
>    anything else. On servers without Sticky roles the list is never requested.

**Why the REST alternatives are not enough:**

> These features react to joins, leaves and member updates at the moment they
> happen. There is no interaction to hook into, no user id known in advance, and
> no REST endpoint that reports them. Where a single lookup is enough, the bot
> already uses one and does not rely on the intent: permission checks,
> verification, forms, giveaway draws (each entrant looked up by id), the
> dashboard's "add member to ticket" search (Discord's member search, at most 10
> results) and the display names of game players on the operator's dashboard
> (looked up per id, never stored).

**Data handling:**

> Only what the enabled feature needs. Sticky-role snapshots hold role ids and
> are deleted when the roles are given back, on a ban, when the server turns the
> feature off, on an erasure request, or after 180 days. Activity-log events are
> posted to the server's own log channel and not stored by us. The member list
> for Sticky roles lives only in the bot's memory. No presence data, no profile
> scraping. Everything is scoped to the server that installed the bot and is
> deleted 30 days after the bot is removed.

### 3.3 Presence — not requested

> Not enabled in the Developer Portal and not requested by the gateway client.
> No feature reads status or activity.

## 4. Data security and privacy questions (копирай)

**Where and how is the data stored?**

> PostgreSQL on a dedicated VPS at netcup GmbH (Germany, EU); Redis for
> short-lived counters and form sessions. All services listen on localhost behind
> a TLS-terminating reverse proxy (TLS 1.2+, HSTS preload). Containers run with
> all Linux capabilities dropped. Secrets live only on the server (mode 600),
> never in the repository or deploy archive.

**Encryption:**

> In transit: HTTPS everywhere. At rest, at application level with AES-256-GCM:
> Discord OAuth tokens, white-label bot tokens, webhook secrets, staff TOTP
> secrets and ticket transcripts (`backend/src/lib/crypto.js`,
> `backend/src/lib/transcriptAtRest.js`). Database volume encryption is the
> hosting layer's responsibility (confirmed by the operator).

**Who has access?**

> Staff access to the admin console requires Discord OAuth2 login **plus** a
> TOTP second factor (mandatory for staff roles), with a fresh re-verification
> for destructive actions and an optional admin IP allowlist. Sessions are
> server-side, httpOnly/secure/sameSite cookies, 7 days. All admin actions are
> written to an audit log (2-year retention). Brute-force protection escalates
> from per-IP to per-subnet blocks and alerts the owner.

**Retention and deletion:**

> Ticket transcripts: 30 days after close on Free tier, operator-controlled on
> Premium; a server's data is purged 30 days after the bot leaves; sticky-role
> snapshots 180 days; verification attempts 90 days; sessions 7 days; error
> monitoring 30 days. Deletion on request: `/privacy delete` in Discord for any
> user (identity anonymized, transcripts regenerated without it), dashboard self-service
> (GDPR Art. 15 export / Art. 17 deletion), admin console for requests received
> by e-mail at info@carbonstealth.eu (target ≤72 h).

**Sharing with third parties:**

> No sale, no advertising, no data brokers. Sub-processors under DPA/SCC only:
> netcup (hosting, EU), Discord (delivery and seller of record for Premium Apps),
> Google Gemini (only when the server administrator enables AI replies and only
> after the training attestation), Sentry (error monitoring, no message content).
> Message content is never used to train machine-learning models.

**Incident response:**

> Documented breach procedure (`legal/breach-procedure.md`): containment,
> assessment, notification of the supervisory authority within 72 h, of affected
> users, **and of Discord** (Developer Terms §5(c)). Security alerts (blocks, MFA
> changes, denied admin access) are delivered to the owner in real time.

**Screenshots to attach (reviewers value them):** a ticket channel and the closing
transcript; the Server Activity Logging settings with the categories off by
default; the counting-channel setting; the Sticky Roles toggle; the `/privacy
delete` flow; the AI replies toggle with its attestation notice (to show that
the AI input is the `/new` reason, not channel messages). Short screen
recordings per feature are even better (§8).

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
- [ ] `https://supremebot.carbonstealth.eu/privacy` и `/terms` се отварят.

**Какво да приготвиш:**
- [ ] Тестов сървър с бота и включени: тикет панел, лог „messages“ + „members“, counting канал,
      Sticky roles.
- [ ] Кратки записи на екрана (по 20–40 s): тикет → транскрипт; редакция в обикновен канал (не
      влиза никъде) и в тикет канал (влиза); лог „messages“ включен/изключен; counting; член
      излиза и влиза пак → ролите се връщат; `/privacy delete`.
- [ ] Снимките от §4.

**Във формуляра:** избери **Message Content** и **Server Members**; **Presence — не**.
Копирай §3.1 и §3.2 в полетата за всеки intent, §4 — във въпросите за данните.

**White-label ботове:** всеки е отделно приложение с отделен Dev Portal. Ако някой стигне
10 000 потребители, получава свое известие — същите отговори важат (същите intents, гейтът
го пази), подава собственикът на онзи бот.
