# Discord App Verification + Privileged Intents — готовите отговори (v3.17.0)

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

> Supreme Bot is a server management app for Discord communities. It provides ticket
> support (private channels or threads, with a transcript for the server's
> administrators), application forms and review, member verification, reaction roles,
> autoroles, welcome messages, scheduled and sticky messages, polls and giveaways, an
> optional server activity log, an optional spam-bot trap channel, server structure
> backup and restore, a knowledge base and an optional community game (Server
> Season). Server administrators configure everything from a web dashboard (Discord
> OAuth2 login). Premium features are sold through Discord Premium Apps; card
> subscriptions from before that model are honoured until they are cancelled, and no
> new card subscription is sold. The app uses no artificial intelligence and sends no
> message content to any model provider. Optional White-label lets a customer run the
> same software under a Discord application that the customer registers and owns; we
> act only as their service provider. Operated by Carbon Stealth VCC (Bulgaria, EU);
> data is hosted in the EU. Privacy Policy: https://supremebot.carbonstealth.eu/privacy
> — Terms: https://supremebot.carbonstealth.eu/terms — data deletion for any user:
> `/privacy delete` in Discord.

Код: функциите — `bot/src/commands/`, `bot/src/utils/` (`bait.js`, `game.js`, `reactionRoles.js`),
`backend/src/routes/`; плащанията — `backend/src/lib/billing.js` (`BILLING_PROVIDER=discord` →
Stripe checkout връща 410); white-label — `bot/src/services/clientManager.js`. „No new card
subscription is sold“ е вярно само при `BILLING_PROVIDER=discord` на живо (§8).

## 3. Privileged Intents — use case per intent (копирай)

Ревюто сравнява декларираното с реалното поведение. Копира се само текстът в
цитатите (`>`); редовете „Код:“ под тях са за нас — ревюерът няма достъп до репото.
Пресверено ред по ред на 16.12.2026 (3.15.2) от двама агенти (Кодаджията — кода,
Дискорджията — твърденията срещу кода и docs.discord.com) и пренаписано за 3.17.0 след
промените, които махат две употреби: броенето вече не чете обикновени съобщения (Р1), а
разпределянето по ред не тегли списъка с членове (Р5). Списъкът с членове се тегли само на
едно място — `bot/src/utils/memberCacheWarm.js`; `backend/src/services/roundRobin.js` вече
проверява по един човек от изричния списък. Гейтът `discordCompliance.test.js` го пази.

### 3.1 Message Content (`GatewayIntentBits.MessageContent`, `bot/src/index.js`)

**Which features require it (two, nothing else):**

> 1. **Ticket transcripts.** When a member opens a support ticket, the bot creates
>    a private channel or thread. New and edited messages inside that ticket
>    channel are recorded (author id, author name, text, attachment URLs, message
>    id) so that the server's administrators get a transcript when the ticket
>    closes — the record of the support case. Edits keep the original text and
>    deletions are marked, not erased. Before any text leaves the bot, the bot asks
>    our backend, sending only the channel id, whether the channel is a ticket. In
>    every other channel the message is ignored and its text is never sent anywhere
>    or stored.
> 2. **Server activity log, "messages" category (opt-in, off by default).** The
>    activity log is disabled by default and the "messages" category is not among
>    its default categories; only an administrator with Manage Server can turn it
>    on. When it is on, the text of an edited message (before and after) and of a
>    deleted message is posted as a summary to a log channel in the same server, so
>    that the server's moderators can review edits and deletions. Ticket channels,
>    open or closed, are skipped, because their text belongs to the ticket's own record, and so is
>    any channel whose status the bot cannot confirm. The text is not stored in our
>    database and never shown in our dashboard; messages from bots are skipped.
>
> **Not a use of this intent:** the counting mini-game (members count with the
> `/count` command or by mentioning the app with the number, for example
> "@Supreme Bot 12"; a plain number is not read), form answers collected in DMs,
> the "open ticket from this message" context-menu command and the bot's own
> messages fall under Discord's exceptions for interactions, messages that mention
> the app, DMs, message context-menu commands and messages the app sends. Levels
> and XP count message events with a cooldown and never read text. No message
> content is sent to a model provider or used to train models.

Код: 1 — `bot/src/utils/ticketChannel.js` (`ticketChannelState`), `bot/src/events/messageCreate.js`,
`bot/src/events/messageUpdate.js`, `bot/src/events/messageDelete.js`, `backend/src/routes/bot.js`
(`/ticket-message/:id`: оригиналът при първа редакция, `deletedAt` при изтриване). 2 —
`messageUpdate.js`, `messageDelete.js`, `messageDeleteBulk.js` (само броят), `bot/src/utils/serverEventLog.js`
(каналът е от същия guild, нищо в базата); логът тръгва само при състояние `"none"` — тикет
канал или неизвестно състояние (грешка от бекенда) не влиза (Р6, 3.17.0); по подразбиране —
`backend/prisma/schema.prisma` (`eventLogEnabled false`, категории `voice/members/moderation`).
Броенето — `bot/src/utils/minigames.js` (`!mentionsMe(message)` и каналът се проверяват преди
`parseMentionCount(message.content`), `bot/src/commands/count.js`, `backend/src/lib/game/counting.js`.
Автоматичният първи отговор е махнат в 3.16.0 (гейт `backend/src/__tests__/aiRemoved.test.js`).
Изключения — `bot/src/utils/formSession.js` (ЛС), `interactionCreate.js` (`targetMessage`).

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
>
> Where an interaction is enough, we use one: the counting game moved to `/count`
> and app mentions in version 3.17.0. Prefix commands are not used anywhere: every
> command is a slash command.

**Data handling:**

> Message text is stored only for ticket channels, as part of the ticket record.
> The rendered transcript is encrypted at rest at application level (AES-256-GCM).
> Each server's administrators choose how long closed tickets keep their messages
> and transcript: 7, 14 or 30 days on the Free tier (30 by default), and also 90,
> 180 or 365 days or no limit on Premium. After that period the messages and the
> transcript are deleted; only the ticket number, the opener's id, the status and
> the rating remain. If a paid plan ends, a longer period falls back to 30 days
> once the 30-day export window has passed. Administrators can also delete any
> closed ticket from the dashboard at any time; the bot then also deletes the
> ticket's channel or thread in Discord (if it cannot, the ticket is still deleted
> and the dashboard asks the administrator to delete the channel by hand). When the bot is removed from a
> server, the server's personal data is purged 30 days later. The library keeps
> recent messages in the bot's memory (its default: up to 200 per channel) for
> every channel the app can see, whether or not the activity log is on. This cache
> is never written to disk, and the bot reads message text from it only for the two uses above: the
> ticket record and the "before" text in the activity log. When a message is
> deleted, the bot sends our backend only the message id and the server id, so that
> a reaction-role panel posted on that message can be marked as removed; no text.
> Activity-log text is only posted to the server's own log channel and is not
> stored by us. Any user can run `/privacy delete` in Discord
> (no dashboard needed): one button removes their identity from our data across
> all servers and regenerates the transcripts without it; a second button also
> replaces the text of their ticket messages and their application answers with
> "[erased]". Billing records required by law are kept. Message content is never
> used to train machine-learning models, never sold and never shared for
> advertising.

Код: `backend/src/lib/transcriptAtRest.js`, `backend/src/lib/archiveCleanup.js` (срокът на сървъра →
съобщенията се трият, HTML-ът става маркер), `backend/src/routes/servers.js` (`RETENTION_FREE`,
`RETENTION_PAID`), `backend/src/lib/premium.js` (при сваляне `null` или над 30 → 30),
`backend/src/routes/tickets.js` (`DELETE /:serverId/:ticketId`, само затворен, одит `TICKET_DELETED`; от 3.17.0 каналът/нишката на тикета се трие през бота, а при неуспех редът пак се трие и таблото иска ръчно триене на канала),
`backend/src/jobs/dataRetention.js` (Free 30 дни; чистене на сървъра), кешът — подразбирането на
discord.js (`Options.DefaultMakeCacheSettings`: `MessageManager: 200`; `bot/src/index.js` не го
сменя), `backend/src/lib/dsr.js` (`identity` и `full`; заявките не са ограничени по сървър),
`bot/src/commands/privacy.js` (двата бутона, `full` само за `interaction.user.id`).

### 3.2 Server Members (`GatewayIntentBits.GuildMembers`, `bot/src/index.js`)

**Which features require it:**

> Each of these features is switched on per server by its administrators.
> 1. **Welcome messages and autoroles** when a member joins. The welcome is posted
>    in a channel of the server; the bot sends no direct message on join. Autoroles
>    work together with verification panels, for example an "Unverified" role that
>    the panel removes after verification.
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
>    database. On servers without Sticky roles the bot never requests the list.
>    This is the only place where a member list is requested.

Код: 1 — `bot/src/events/guildMemberAdd.js` (autorole, приветствие в канала, `rolesRemovedByVerified`;
без `user.send`/`createDM` — гейт Р4.4). 2 — `bot/src/events/guildMemberRemove.js` (одитният дневник
+ повторен опит + `bans.fetch`), `guildMemberAdd.js`, `guildBanAdd.js`. 3 — `guildMemberRemove.js`
(`autoCloseOnLeave`). 4 — `guildMemberUpdate.js`, `guildMemberAdd.js`, `guildMemberRemove.js`; банът
е в категория „moderation“ през непривилегирования GuildModeration (`guildBanAdd.js`). 5 —
`bot/src/utils/memberCacheWarm.js` (единственото `members.fetch()` без аргумент; входове: `ready`,
`guildCreate.js`, `/internal/member-cache-warm`, всеки white-label клиент).

**Why the REST alternatives are not enough:**

> Items 1–5 react to joins, leaves and member updates at the moment they happen.
> There is no interaction to hook into, no user id known in advance, and no REST
> endpoint that reports these events. Where a single lookup is enough, the app
> uses one: permission checks, verification, forms, giveaway draws (each entrant
> looked up by id), round-robin ticket assignment (Premium, opt-in: the
> administrator picks up to 25 staff members in the dashboard, and for a new
> ticket our backend looks up only those members by id, in turn, to skip anyone who
> has left), the dashboard's member search for adding someone to a ticket or to the
> round-robin list (Discord's member search, at most 10 results) and the display
> names of game players on the dashboard (looked up per id, never stored).
> Discord's documentation lists no intent requirement for these single lookups.

Код: разпределянето — `backend/src/services/roundRobin.js` (`roundRobinStaffIds`, по един Get Guild
Member `GET /guilds/{guild}/members/{user}`, най-много 5 проверки на тикет, нула `members?limit`),
викан от `backend/src/routes/bot.js` при създаване на тикет; търсенето — `bot/src/utils/ticketManage.js`
(`guild.members.search({ query, limit: 10 })` = Search Guild Members през REST); раздаването —
по един член (3.15.2). Документацията (`…/resources/guild`) има бележка за intent само при List
Guild Members; при Get и Search Guild Member такава няма (сверено 16.12.2026). Затова формулировката
е „lists no intent requirement“, а не „does not require“.

**Data handling:**

> Only what the enabled feature needs. Sticky-role snapshots hold role ids and are
> deleted when the roles are given back, on a ban, when the server turns the
> feature off, on an erasure request, after 180 days, or 30 days after the bot is
> removed from the server. Activity-log events are posted to the server's own log
> channel and not stored by us. The member list for Sticky roles lives only in the
> bot's memory. The round-robin setting stores only the ids of the staff members
> the administrator picked. No presence data, no profile scraping. Everything is
> scoped to the server that installed the bot.

Код: `backend/src/jobs/dataRetention.js` (180 дни; 3б — `memberRoleSnapshot` при сървър без бот,
3.17.0), `backend/src/routes/bot.js` (`DELETE /member-roles`), `bot/src/events/guildBanAdd.js`,
`backend/src/routes/servers.js` (изключено → трие; `roundRobinStaffSchema`, до 25 ID), `backend/src/lib/dsr.js`.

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

> Ticket messages and transcripts: kept for the period each server's
> administrators choose — 7, 14 or 30 days after the ticket closes on the Free
> tier (30 by default), and also 90, 180 or 365 days or no limit on Premium. If a
> paid plan ends, a longer period falls back to 30 days once the 30-day export
> window has passed. Administrators can delete any closed ticket from the
> dashboard, together with its channel or thread in Discord. When the bot is
> removed from a server, the server's personal data (tickets and their messages,
> forms, panels, the round-robin staff list of up to 25 Discord IDs, sticky-role
> snapshots, game data) is purged 30 days later, unless the server still holds an active paid
> subscription or is within its export window; billing and audit records are kept
> as the law requires. Sticky-role snapshots: 180 days. Verification attempts: 90
> days. Sessions: 7 days. Error monitoring: 30 days. Database backups: daily
> encrypted backups are deleted after 30 days; the last five snapshots taken before
> a software update are kept in an administrator-only folder and can outlive 30
> days on a rarely updated service. Data deleted in the live system leaves the
> backups only when they rotate out. Deletion on request:
> `/privacy delete` in Discord for any user (identity removed across all servers
> and transcripts regenerated without it; a second button also erases the text of
> their ticket messages and application answers); dashboard self-service (GDPR
> Art. 15 export and Art. 17 deletion); the admin console for requests received by
> e-mail at info@carbonstealth.eu (target ≤72 h).

**Direct messages (all of them):**

> Every direct message follows an action of the recipient, belongs to a ticket the
> server's staff opened for that member, or is a service notice to the people who
> run the server. On a member's own action: the server's rules after the member
> presses "Send me the rules" under the welcome; a confirmation when they open a
> ticket or pass verification; a form that they start by pressing a button; the
> decision on an application they submitted; the closing notice and rating request
> for a ticket they opened. When a staff member opens a ticket on a member's behalf,
> the member receives the same optional ticket messages (opening notice, closing
> notice, rating request) that the server's administrators set on that panel. To
> the server's staff and owner: a ticket assigned to them, response-time (SLA)
> alerts, service, billing and security notices, and setup guidance to the owner
> who has just added the bot when no channel is writable.
> Optional and off by default: a notice to an account caught in the spam-bot trap
> channel, before the action the administrator configured. The bot sends no
> direct message when a member joins, and no marketing.

**Sharing with third parties:**

> No sale, no advertising, no data brokers. Sub-processors under DPA/SCC only:
> netcup (hosting, EU), Discord (delivery and seller of record for Premium Apps),
> Stripe (legacy card subscriptions only, EU), Sentry (error monitoring, no message
> content). The app uses no artificial
> intelligence: message content is never sent to a model provider and never used to
> train machine-learning models.

**Incident response:**

> A documented breach procedure: containment, assessment, notification of the
> supervisory authority within 72 h, of affected users, and of Discord (Developer
> Terms §5(c)). Security alerts (blocks, MFA changes, denied admin access) are
> delivered to the owner in real time.

Код: `docker-compose.yml` (`cap_drop: ALL` + `no-new-privileges` на backend/bot/frontend;
postgres и redis — без), `frontend/nginx-security-headers.conf` (HSTS preload),
`backend/src/lib/crypto.js`, `backend/src/lib/transcriptAtRest.js` (само `archiveHtml`),
`backend/src/jobs/dataRetention.js`, `backend/src/instrument.js` (`beforeSend`),
`legal/breach-procedure.md`. TLS версията е на хост проксито — не е в репото.

Код (ЛС): гейтът Р4.4 (`bot/src/__tests__/reviewReadiness317.test.js`, `DM_ALLOWED`) брои
всяко `user.send(`/`createDM(` по файл и иска причина: `utils/welcomeRules.js`, `utils/bait.js`
(`dmUser` по подразбиране `false`, v64), `events/interactionCreate.js`, `utils/ticketLifecycle.js`,
`utils/formSession.js`, `index.js`, `events/guildCreate.js`. Ново ЛС без запис → червено.

**Screenshots to attach (reviewers value them):** a ticket channel and the closing
transcript; the transcript retention setting and the delete-ticket dialog; the
Server Activity Logging settings with the categories off by default; `/count` and
an "@Supreme Bot 12" mention in the counting channel; the welcome with its "Send me
the rules" button; the Sticky Roles toggle; the round-robin staff list; the
`/privacy delete` flow with both buttons.
Short screen recordings per feature are even better (§8).

## 5. Bot invite — правата, които искаме (без Administrator)

Поканата (`bot/src/utils/permissionCheck.js`, `frontend/src/lib/invite.js`)
иска `permissions=2252195219238096`, тоест точно тези 15 права:

| Право | За какво |
|---|---|
| View Channels, Send Messages, Embed Links, Read Message History | тикети, панели, приветствия, транскрипти |
| Attach Files | правото се дава на отворилия тикета, на екипа и на кандидата в техните канали, за да прикачват файлове (`interactionCreate.js`, `index.js`); ботът сам не качва файлове, но може да даде само право, което има |
| Manage Channels | създаване/затваряне на тикет канали; триене на канала на затворен тикет, когато администраторът го изтрие от таблото (3.17.0; при неуспех тикетът пак се трие от базата, а таблото иска ръчно триене на канала); създаване на частния канал `discuss-…` за кандидатура |
| Manage Threads, Create Private Threads, Send Messages in Threads | тикети в нишки; триене на нишката на затворен тикет, изтрит от таблото (3.17.0 — за нишка Discord иска Manage Threads, не Manage Channels) |
| Manage Messages | (1) триене на всяко съобщение, пуснато в канала-капан — спам бот, или член от екипа, когото капанът пощадява (`utils/bait.js`); (2) махане на реакцията на член под съобщение за роли — при „една роля наведнъж“ и при отказана опасна роля (`events/messageReactionAdd.js`, `reaction.users.remove`); (3) махане на емоджи за ВСИЧКИ членове, когато администраторът е изтрил двойката му от съобщението за роли в таблото — синхронизацията по `/internal/reaction-role-update` вика `MessageReaction.remove()` (Delete All Reactions for Emoji, изисква Manage Messages; `index.js`); (4) правото се дава на екипа в тикет каналите (`interactionCreate.js`, `ticketLifecycle.js`) и, в отделния частен текстов канал `discuss-…` за кандидатурата (не в нишка — на нишки не се дават права по канал), на проверяващия и на ролите-мениджъри от `managerRoleIds` (`index.js`) — ботът може да даде само право, което има. Собствените съобщения на бота (лепкави, панели) се трият и без него; закачането е Pin Messages. |
| Manage Roles | верификация, autorole, reaction roles, sticky roles |
| View Audit Log | актьорът в Server Activity Logging |
| Create Public Threads | нишка под всяко съобщение за преглед на кандидатура (3.14.0, `CREATE_PUBLIC_THREADS`, 1<<35). Препоръчително: без него кандидатурата се публикува, само нишка няма — ботът дори не опитва. |
| Add Reactions | ✅/❌ под числото в канала за броене и ролите по реакция (3.17.0, `ADD_REACTIONS`, 1<<6). Препоръчително: Discord го иска само за първата реакция с дадено емоджи под съобщение; без него тази реакция липсва, всичко останало работи. |
| Pin Messages | закачане на приветствието в тикета. От 2026 закачането е отделно право (`PIN_MESSAGES`, 1<<51) и не идва с Manage Messages. Препоръчително, не задължително: сървър, поканил бота по-рано, го няма и тикетите му работят — само приветствието не се закача. |

За канал-стръвта (`/bait`) се искат още **Ban Members** (изгонване, бан) или **Timeout Members**
(заглушаване). Те **не са** в поканата: дават се ръчно на ролята на бота само от сървър, който включи стръвта.

**Отделната покана с Administrator (само за възстановяване).** `frontend/src/lib/invite.js`
(`RESTORE_PERMISSIONS = "8"`), ползвана от `RestoreDialog.jsx` и `MyBackupsPage.jsx`. Причината е в
документацията на Discord (`docs/BACKUP_SPEC.md`): бот дава на роли и канали само правата, които
има, а `MANAGE_ROLES` по канали може само администратор — без Administrator ролите и правата по
каналите не се връщат точно. Текст за формуляра, ако питат:

> The base invite never requests Administrator. A separate, optional "restore"
> invite requests Administrator. It is used only when a server's administrator
> restores a structure backup (roles, channels and their permission overwrites),
> because Discord lets a bot grant only the permissions it holds and lets only
> administrators set role-management overwrites on channels. Nothing in the app
> needs Administrator after the restore, and the server's administrators can
> remove it at any time.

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
   преди проверката „тикет ли е“, и при връщане на AI по който и да е път (`aiRemoved.test.js`). Нова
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
- [ ] **3.16.0 и 3.17.0 са деплойнати.** Декларираме поведението на 3.17.0: броене с `/count` или
      споменаване, приветствие с бутон вместо ЛС, капанът без ЛС по подразбиране, разпределяне по
      списък с хора, логът без тикет каналите, срок и триене на тикети от таблото, двата бутона на
      `/privacy delete`. Преди деплоя на 3.17.0 — нищо от това не е на живо.
- [ ] **`BILLING_PROVIDER=discord` на живо.** §2 казва „no new card subscription is sold“ — вярно е
      само тогава. Провери `backend/.env` на сървъра.
- [ ] **Хостингът** е netcup, Германия (§4 го казва).
- [ ] **Шифроване на диска (T7).** §4 казва вярното днес: AES-256-GCM за транскриптите и тайните,
      а за томa — „hosting layer's responsibility“. Ако netcup шифрова диска (или включиш LUKS),
      кажи ми и добавям изречението; без потвърждение не го пишем.
- [ ] **Сървърите с роля за разпределяне.** След 3.17.0 разпределянето работи само по списък с
      хора. Сървър, който е имал само роля, вижда подкана в таблото, а до избора тикетите не се
      назначават на никого.
- [ ] `https://supremebot.carbonstealth.eu/privacy` и `/terms` се отварят.

**Какво да приготвиш:**
- [ ] Тестов сървър с бота и включени: тикет панел, лог „messages“ + „members“, counting канал,
      приветствие с бутона, Sticky roles, round-robin със списък от хора.
- [ ] Кратки записи на екрана (по 20–40 s): тикет → транскрипт; редакция в обикновен канал (влиза
      само в лога, ако „messages“ е включен) и в тикет канал (влиза в транскрипта, не в лога);
      counting — голо число не се брои, `/count` и „@Supreme Bot 12“ се броят; нов член → бутон
      „Send me the rules“ → ЛС; член излиза и влиза пак → ролите се връщат; срок на транскриптите
      и изтриване на затворен тикет; `/privacy delete` с двата бутона. Тествай и с втори акаунт.
- [ ] Снимките от §4.

**Във формуляра:** избери **Message Content** и **Server Members**; **Presence — не**.
Копирай §3.1 и §3.2 в полетата за всеки intent, §4 — във въпросите за данните. Само текста в
цитатите — без редовете „Код:“. Ако поле има лимит на дължината, съкрати „Data handling“, не
списъка с употребите.

**White-label ботове:** всеки е отделно приложение с отделен Dev Portal. Ако някой стигне
10 000 потребители, получава свое известие — същите отговори важат (същите intents, гейтът
го пази), подава собственикът на онзи бот. Ако ревюерът пита за white-label (T10, без
твърдения за проверка на собствеността — тя още я няма, M8 е за следваща версия):

> White-label is an optional paid feature. The customer registers their own Discord
> application and gives us that application's bot token, which is a developer
> credential, not a user's login token. We act only as the customer's service
> provider, use the token only to run their bot, and keep it encrypted at rest
> (AES-256-GCM). The customer is responsible for enabling the privileged intents and
> for any review required for their own application.
