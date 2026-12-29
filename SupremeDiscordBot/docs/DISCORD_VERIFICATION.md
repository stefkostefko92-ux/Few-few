# Discord App Verification + Privileged Intents — готовите отговори (v3.25.1)

Един документ за трите формуляра в Developer Portal, които собственикът попълва
**сам**: App Verification, Privileged Intent review (при 10 000+ потребители и
после **всяка година**) и Premium Apps onboarding. Отговорите са на английски
(езикът на формулярите) и са **сверени с кода** — гейтът
`backend/src/__tests__/discordCompliance.test.js` пада, ако intents/правата в
кода се разминат с този документ. Промениш ли intent или право — първо кода,
после тук, после гейта.

**Източници (сверени на живо 27.12.2026 — нито една статия не е сменена от предишната сверка; датата в скобите е последната им редакция. „Request Guild Members“ и `…/resources/guild` — 16.12.2026):**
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

**Заверката вече е минала:** публичните данни на приложението (`GET /applications/{id}/rpc`, прочетени на
27.12.2026) показват `is_verified: true`. Остава прегледът на intents (§3–§4). §1 и §2 са за справка и ако порталът
поиска нещо пак.

Ползваме **два** от трите привилегировани intent-а: **Message Content** и **Server
Members**. **Presence НЕ се иска** и не се включва — нямаме употреба.

## 1. App Verification — чеклистът в портала

Портал → App → **App Verification**. Стъпките, които зависят от нас:

| Стъпка | Стойност / къде |
|---|---|
| Team-owned app | приложението в Team; собственикът 18+; 2FA и потвърдени имейли на всички членове |
| Privacy Policy URL | `https://supremebot.carbonstealth.eu/privacy` (General Information) |
| Terms of Service URL | `https://supremebot.carbonstealth.eu/terms` (General Information) |
| App description | §2 по-долу — късият вариант: полето в портала побира 400 знака |
| Identity | Stripe Identity на собственика на Team-а (може да поиска повторно) |
| Slash команди | да — всички команди са application commands (`/commands` на сайта) |
| Съдържание | без възрастово/насилствено/IP-нарушаващо съдържание в име, описание, команди |

## 2. App description (копирай)

**Short, for the description field in the portal (up to 400 characters):**

> Ticket support, application forms, member verification, reaction and temporary
> roles, welcome and scheduled messages, polls, giveaways, activity log, server
> backups and a community game. No AI. Privacy:
> https://supremebot.carbonstealth.eu/privacy Terms:
> https://supremebot.carbonstealth.eu/terms Delete your data: /privacy delete

**Long, for a question about what the app does:**

> Supreme Bot is a server management app for Discord communities. It provides ticket
> support (private channels or threads, with a transcript for the server's
> administrators), application forms and review, member verification, reaction
> roles, autoroles, temporary roles, welcome messages, scheduled and sticky
> messages, polls and giveaways, an optional server activity log, an optional
> spam-bot trap channel, server structure backup and restore, a knowledge base and
> an optional community game (Server Season). Server administrators configure
> everything from a web dashboard (Discord OAuth2 login). Premium features will be
> sold only through Discord Premium Apps, once monetization is set up; card
> subscriptions from before that model are honoured until they are cancelled, and no
> new card subscription is sold. The app uses no artificial intelligence and sends
> no message content to any model provider. Optional White-label lets a customer run
> the same software under a Discord application that the customer registers and
> owns; we act only as their service provider. Operated by Carbon Stealth VCC
> (Bulgaria, EU); data is hosted in the EU. Privacy Policy:
> https://supremebot.carbonstealth.eu/privacy — Terms:
> https://supremebot.carbonstealth.eu/terms — data deletion for any user: `/privacy
> delete` in Discord.

Код: функциите — `bot/src/commands/`, `bot/src/utils/` (`bait.js`, `game.js`, `reactionRoles.js`),
`backend/src/routes/`; плащанията — `backend/src/lib/billing.js` (`BILLING_PROVIDER=discord` →
Stripe checkout връща 410); white-label — `bot/src/services/clientManager.js`. „No new card
subscription is sold“ е вярно само при `BILLING_PROVIDER=discord` на живо (§8).

## 3. Privileged Intents — use case per intent (копирай)

Ревюто сравнява декларираното с реалното поведение. Копира се само текстът в
цитатите (`>`); редовете „Код:“ под тях са за нас — ревюерът няма достъп до репото.
Пресверено ред по ред на 16.12.2026 (3.15.2) от двама агенти (Кодаджията — кода,
Дискорджията — твърденията срещу кода и docs.discord.com); изреченията за данните (шифроване,
`/privacy delete`, Redis, ЛС, подизпълнители, ретенция) са пренаписани за 3.18.0 на 17.12.2026.
Сверено пак ред по ред с кода на 27.12.2026 (3.24.1): добавени са тикетите в нишки, ролите за приоритет,
местенето в друга категория и какво точно остава от тикета след срока. 3.24.2: махнат от екипа отворил не се връща
при местене и тикетът помни само „да“ или „не“. 3.25.0: приоритет с категория мести тикета по същите правила — без нови
данни, права или intents; в §4 е добавено, че тикетът може да се премести и сам. 3.25.1: изтриването работи и при
активен абонамент; допълнено е какво се трие (гласове, участия, броячи на форми).
Текстът за 3.17.0 е пренаписан след
промените, които махат две употреби: броенето вече не чете обикновени съобщения (Р1), а
разпределянето по ред не тегли списъка с членове (Р5). Списъкът с членове се тегли само на
едно място — `bot/src/utils/memberCacheWarm.js`; `backend/src/services/roundRobin.js` вече
проверява по един човек от изричния списък. Гейтът `discordCompliance.test.js` го пази.

### 3.1 Message Content (`GatewayIntentBits.MessageContent`, `bot/src/index.js`)

**Which features require it (two, nothing else):**

> 1. **Ticket transcripts.** When a support ticket is opened (by a member, or by
>    staff for a member), the bot creates a private channel or thread; staff can
>    also open a private discussion channel for an application, which is handled as
>    a ticket. Messages that people post or edit inside that ticket channel are
>    recorded (author id, author name, text, attachment URLs, message id) so that
>    the server's administrators get a transcript when the ticket closes — the
>    record of the support case. The message text and the attachment URLs are stored
>    encrypted (AES-256-GCM). A shareable transcript link expires 30 days after it
>    is issued; staff get a new link from the dashboard. Edits keep the original
>    text and deletions are marked, not erased. Before any text leaves the bot, the
>    bot asks our backend, sending only the channel id, whether the channel is a
>    ticket. The transcript feature ignores messages in every other channel: it does
>    not send their text to our backend or store it.
> 2. **Server activity log, "messages" category (opt-in, off by default).** The
>    activity log is disabled by default and the "messages" category is not among
>    its default categories; only an administrator with Manage Server can turn it
>    on. When it is on, the text of an edited message (before and after) and of a
>    deleted message is posted as a summary to a log channel in the same server, so
>    that the server's moderators can review edits and deletions. Ticket channels,
>    open or closed, are skipped, because their text belongs to the ticket's own
>    record, and so is any channel whose status the bot cannot confirm. The text is
>    not stored in our database and never shown in our dashboard; messages from bots
>    are skipped.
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

> Message text is stored only for ticket channels, as part of the ticket record. The
> rendered transcript, every ticket message (text, the original text of edits and
> attachment URLs), the close reason, the feedback comment, application answers and
> review notes are encrypted at rest at application level (AES-256-GCM). Rows
> written before this encryption was added are sealed by a nightly job. Each
> server's administrators choose how long closed tickets keep their messages and
> transcript: 7, 14 or 30 days on the Free tier (30 by default), and also 90, 180 or
> 365 days or no limit on Premium. After that period the messages, the transcript,
> the close reason and the feedback comment are deleted. The ticket record stays
> until the server's data is purged: its number, the Discord IDs of the opener, the
> assignee and the person who closed it, the channel, category and support-role IDs,
> the panel, form and linked application IDs, a channel name set with a rename,
> status, priority, dates, reopen count, whether staff removed the opener, rating and the transcript link (the
> transcript behind it is gone). Staff can move an open ticket to another category
> of the same server, and an administrator can set a category for a ticket priority, so that a ticket which gets that
> priority moves there: the roles that the category's permission settings give access
> to then see the ticket and its history, the person who opened it keeps seeing it
> while it is open, unless staff removed them from it, and the ticket is never opened to @everyone. The category ID and the IDs of the roles that handle the ticket are
> stored with it. If a paid plan ends, a longer period falls back to 30 days once
> the 30-day export window has passed. Administrators can also delete any closed
> ticket from the dashboard at any time; the bot then also deletes the ticket's
> channel or thread in Discord (if it cannot, the ticket is still deleted and the
> dashboard asks the administrator to delete the channel by hand). When the bot is
> removed from a server, the server's personal data is purged 30 days later, unless
> the server still has an active paid plan or free grant, or is within its export
> window. The library keeps recent messages in the bot's memory (its default: up to
> 200 per channel) for every channel the app can see, whether or not the activity
> log is on. This cache is never written to disk, and the bot reads message text
> from it only for the two uses above: the ticket record and the "before" text in
> the activity log. When a message is deleted, the bot sends our backend no text,
> only ids: the channel id to check whether it is a ticket, the message id to mark a
> deleted ticket message, and, for a bot's or an uncached message, the message and
> server ids so that a reaction-role panel posted on it can be marked as removed.
> Activity-log text is only posted to the server's own log channel and is not stored
> by us. Any user can run `/privacy delete` in Discord (no dashboard needed): the
> first button anonymises their profile and their author signature on ticket
> messages, deletes their sessions, role snapshots, verification attempts,
> memberships, poll votes, giveaway entries, form counters and game data, takes back
> their temporary roles where the bot is able to, removes them from round-robin staff
> lists and revokes their API keys, across all servers; for servers they own it also wipes the custom bot token, name and
> avatar; the transcripts are then rebuilt without their name. A second button also
> replaces the text of their ticket messages and their application answers with
> "[erased]", and deletes their feedback comments, the close reasons of their tickets
> and the review notes on their applications. This works at once, even while a
> subscription is active; only our own platform staff accounts must give up the staff
> role first. Their Discord ID remains as a plain number: on their profile record
> (name, avatar and email removed), in tickets they opened, were assigned or closed,
> in the author field of ticket messages, in applications they submitted or
> reviewed, on server items they created (polls, giveaways, scheduled and sticky
> messages, saved replies, webhooks, knowledge-base articles), on their revoked API
> keys, in audit and billing records, and as owner ID of servers they own. Billing
> records required by law are kept. Message content is never used to train
> machine-learning models, never sold and never shared for advertising.

Код: `backend/src/lib/transcriptAtRest.js`, `backend/src/lib/archiveCleanup.js` (срокът на сървъра →
съобщенията се трият, HTML-ът става маркер), `backend/src/routes/servers.js` (`RETENTION_FREE`,
`RETENTION_PAID`), `backend/src/lib/premium.js` (при сваляне `null` или над 30 → 30),
`backend/src/routes/tickets.js` (`DELETE /:serverId/:ticketId`, само затворен, одит `TICKET_DELETED`; от 3.17.0 каналът/нишката на тикета се трие през бота, а при неуспех редът пак се трие и таблото иска ръчно триене на канала),
`backend/src/jobs/dataRetention.js` (Free 30 дни; чистене на сървъра), кешът — подразбирането на
discord.js (`Options.DefaultMakeCacheSettings`: `MessageManager: 200`; `bot/src/index.js` не го
сменя), `backend/src/lib/dsr.js` (`identity` и `full`; заявките не са ограничени по сървър),
`bot/src/commands/privacy.js` (двата бутона, `full` само за `interaction.user.id`).
Код (3.18.0): шифроване на текста — `backend/src/lib/textAtRest.js:4-10` (`enc1:`, AES-256-GCM),
стари редове — `backend/src/lib/atRestBackfill.js` (нощна задача 04:30; от 3.24.1 и готовите преписи
отпреди шифроването, `Ticket.archiveHtml`); срок на линка —
`backend/src/lib/archiveToken.js:17,29,47` (`ARCHIVE_LINK_DAYS = 30`); какво остава след
`/privacy delete` — `bot/src/commands/privacy.js:29-31,116-128,172`, `frontend/src/pages/PrivacyPage.jsx` (раздел 7),
`backend/src/lib/dsr.js:14-22` (бисквитните сесии и името в одита — 3.18.1, `dsr.js` стъпки `webSessions`,
`auditActorTags`; транскриптите и на назначените тикети — `regenerateTranscriptsFor`; от 3.18.4 и на
затворените от човека тикети, които показват „Closed by“).

### 3.2 Server Members (`GatewayIntentBits.GuildMembers`, `bot/src/index.js`)

**Which features require it:**

> Features 1–5 and 7 are switched on per server by its administrators. Feature 6
> needs no switch: the /tr command is available on every server to members with the
> Manage Roles permission.
> 1. **Welcome messages and autoroles** when a member joins. The welcome is posted
>    in a channel of the server; the bot sends no direct message on join. Autoroles
>    work together with verification panels, for example an "Unverified" role that
>    the panel removes after verification.
> 2. **Sticky roles:** a member's role ids are saved when they leave and given back
>    when they rejoin. They are not saved when a kick or a ban is detected. A saved
>    snapshot is also deleted on a detected kick or ban and on an unban that the bot
>    sees. If the member rejoined while the bot was offline, the roles that are still
>    safe to give are given back when it reconnects, unless the audit log shows a
>    kick or ban.
> 3. **Closing a departed member's open tickets** (a ticket-panel option).
> 4. **Server activity log, "members" category:** joins, leaves, kicks, role and
>    nickname changes and timeouts, posted to a log channel in the same server.
> 5. **Member list over the gateway, only for Sticky roles.** discord.js includes a
>    leaving member's roles in the leave event only if that member is in the bot's
>    memory cache. On servers where an administrator has enabled Sticky roles, the
>    bot therefore requests the server's member list once per gateway session of each
>    of our bots in that server (the main bot and, for White-label servers, the
>    server's own bot), again if Discord makes the server available again after an
>    outage, because discord.js then clears its cache, and again if a request fails.
>    Servers that enable the feature later are picked up within 10 minutes. The list
>    is kept only in the bot's memory cache, where it gives the leave event its
>    roles, shows which members with saved roles are back, and lets the "members" log
>    show role and nickname changes. It is not written to our database. On servers
>    without Sticky roles the bot never requests the list.
>    This is the only place where the server's member list is requested.
> 6. **Temporary roles:** a member with the Manage Roles permission gives someone a
>    role for a number of hours or days. The join event gives the role back for the
>    time that is left. The update event shows that a moderator removed the role by
>    hand, so the record is deleted. A ban or an unban that the bot receives, and a
>    kick or ban it can detect when the member leaves, delete the record (detecting a
>    kick needs the View Audit Log permission). After any other leave the role is
>    given back on rejoin, if the bot can still give it.
> 7. **Thread tickets** (a ticket-panel option): a thread has no role permissions of
>    its own, so when a ticket opens as a private thread, or moves to another panel,
>    the bot adds the members of the support roles that are already in its memory
>    cache; it does not request the server's member list for this. When such a ticket
>    closes, the bot requests the list of that thread's members (Discord's List
>    Thread Members, which needs this intent) and removes those who are not staff.
>    The list is not stored.
>
> **Catching up** (features 2 and 6): Discord does not replay events that the bot
> missed while it had no session. After a restart, a new gateway session, a server
> outage, a re-invite or a failed request, the bot checks only servers that hold a
> saved or temporary role. If it has the View Audit Log permission, it first reads
> the kicks and bans in the audit log (at most the latest 2,000 of each; Discord
> keeps entries for 45 days, and members removed by a prune are not identified) and
> deletes the records of the members it finds there. Records older than the oldest
> entry it could read are left as they are, unless the bot saw the member leave with
> the role. Without that permission, a kick
> that happened while the bot was offline looks like an ordinary leave, and the
> roles are given back.
> It then looks up members with a temporary role one at a time by user id; where a
> Sticky roles server has saved roles waiting, it uses the member list from item 5
> instead. Saved roles are given back to members who are in the server again, only
> if the role is still safe to give. For a temporary role, the date the member last
> joined is compared with the time the role was confirmed: if they joined later, the
> role is given back; if they did not and no longer have it, it was removed by hand
> and the record is deleted. A role removed by hand shortly before the member left,
> while the bot was offline, cannot be told apart and is given back. The join date
> and the audit log entries are not stored.

Код: 1 — `bot/src/events/guildMemberAdd.js` (autorole, приветствие в канала, `rolesRemovedByVerified`;
без `user.send`/`createDM` — гейт Р4.4). 2 — `bot/src/events/guildMemberRemove.js` (одитният дневник
+ повторен опит + `bans.fetch`), `guildMemberAdd.js`, `guildBanAdd.js`. 3 — `guildMemberRemove.js`
(`autoCloseOnLeave`). 4 — `guildMemberUpdate.js`, `guildMemberAdd.js`, `guildMemberRemove.js`; банът
е в категория „moderation“ през непривилегирования GuildModeration (`guildBanAdd.js`). 5 —
`bot/src/utils/memberCacheWarm.js` (единственото `members.fetch()` без аргумент; входове: `ready`,
`guildCreate.js`, `/internal/member-cache-warm`, всеки white-label клиент; от 3.23.0 и `roleCatchUp.js`, щом
`GuildAvailable` покаже, че кешът е изчистен — `roleGaps.js`). 6 — `bot/src/utils/tempRoles.js`
(`restoreOnJoin`, `noteRolesChanged`, `forgetMember`; изтеклата роля от магазина — `backend/src/lib/game/shopExpiry.js`), викани от `guildMemberAdd.js`, `guildMemberUpdate.js`,
`guildMemberRemove.js` и `guildBanAdd.js`; за сървър без временни роли събитията не питат бекенда. Пропуснатото
(3.23.0) — `bot/src/utils/roleCatchUp.js`, `stickyRoles.js`, `fetchPunishments` в `serverEventLog.js`, критерии
ВР8 в `docs/TEMP_ROLES_SPEC.md`. 7 — `interactionCreate.js` (`role.members` при нов тикет в нишка) и
`ticketLifecycle.js` (`moveTicketToPanel`): само членове от кеша, без заявка за списък; при затваряне —
`hideClosedThread` (`thread.members.fetch()` = List Thread Members; документацията го ограничава с `GUILD_MEMBERS`).

**Why the REST alternatives are not enough:**

> Items 1–6 react to joins, leaves and member updates at the moment they happen.
> There is no interaction to hook into, no user id known in advance, and no REST
> endpoint that reports these events. The check after downtime only gives back
> roles or deletes records for user ids we already hold; it cannot replace the
> events, for example to save the roles of a member who is leaving. Where a single
> lookup is enough, the app uses one: permission checks, verification, forms,
> reaction roles, temporary roles, the check after the bot was offline, application
> decisions, giveaway draws (each entrant looked up by id), round-robin
> ticket assignment (Premium, opt-in: the administrator picks up to 25 staff members
> in the dashboard, and for a new ticket our backend looks up only those members by
> id, in turn, to skip anyone who has left or who holds none of the support roles
> that the panel or form sets; a lookup that returns no roles counts as no match),
> the dashboard's member search for picking a person, for example to add to a
> ticket, to the round-robin list or to a temporary role (Discord's member search,
> at most 10 results) and the display names of members shown on dashboard pages such
> as the game, temporary roles and analytics (looked up per id, never stored).
> Discord's documentation lists no intent requirement for these single lookups.

Код: разпределянето — `backend/src/services/roundRobin.js` (`roundRobinStaffIds`, по един Get Guild
Member `GET /guilds/{guild}/members/{user}`, най-много 5 проверки на тикет, нула `members?limit`;
от 3.18.0 същата справка проверява и ролите — `roundRobin.js:36,56-62,158-166`: получава тикета само
избран член със поне една от поддръжните роли на панела/формата, ако такива са зададени; липсващо
поле `roles` = няма съвпадение),
викан от `backend/src/routes/bot.js` при създаване на тикет; търсенето — `bot/src/utils/ticketManage.js`
(`guild.members.search({ query, limit: 10 })` = Search Guild Members през REST); раздаването —
по един член (3.15.2). Документацията (`…/resources/guild`) има бележка за intent само при List
Guild Members; при Get и Search Guild Member такава няма (сверено 16.12.2026). Затова формулировката
е „lists no intent requirement“, а не „does not require“.

**Data handling:**

> Only what the enabled feature needs. Sticky-role snapshots hold role ids and are
> deleted when the roles are given back (a role that has been deleted, is managed by an
> integration, has moderation or administrator permissions or is above the bot is
> dropped; one that cannot be given for another reason stays saved for a later
> attempt), on an unban, on a ban or a kick that the bot detects, when the
> server turns the feature off, on an erasure request, after 180 days, or
> 30 days after the bot is removed from the server (later if a paid plan, free grant
> or export window is still running). A temporary role stores the member's id, the
> role id, the end time and the id of who gave it (an expired role from the server's
> game shop that the bot could not take back yet is kept the same way), until the
> role is removed or deleted, the member is kicked, banned or unbanned, the role turns
> out to have been removed by hand, or the data is erased on request; if the bot
> cannot remove it, at most 30 days after its end. If our backend is unreachable,
> the role ids of a leaving member (on any server, because the setting is read by the
> backend) and pending deletions are held in the bot's memory until the backend
> answers; they are lost if the bot restarts, and are dropped after about two hours
> if the backend keeps answering with an error. The audit
> log keeps who gave which role to whom and for how long, for 2 years. Activity-log
> events are posted to the server's own log channel and not stored by us. The member
> list for Sticky roles lives only in the bot's memory. The round-robin setting
> stores only the ids of the staff members the administrator picked. When a ticket
> is opened from a form, the bot sends our backend the ids of the roles that the
> member holds; they are compared once with the priority roles the administrator set
> on that form and are not stored. No presence
> data, no profile scraping. Everything is scoped to the server that installed the
> bot.

Код: `backend/src/jobs/dataRetention.js` (180 дни; 3б — `memberRoleSnapshot` при сървър без бот,
3.17.0), `backend/src/routes/bot.js` (`DELETE /member-roles`), `bot/src/events/guildBanAdd.js`,
`backend/src/routes/servers.js` (изключено → трие; `roundRobinStaffSchema`, до 25 ID), `backend/src/lib/dsr.js`; приоритет по роля —
`interactionCreate.js` (`creatorRoleIds`) → `backend/src/lib/ticketSettings.js` (`priorityForRoles`), нищо не се записва.

### 3.3 Presence — not requested

> Not enabled in the Developer Portal and not requested by the gateway client.
> No feature reads status or activity.

## 4. Data security and privacy questions (копирай)

**Where and how is the data stored?**

> PostgreSQL on a dedicated VPS at netcup GmbH (Germany, EU); Redis, used only as a
> memory cache (no snapshots and no append-only file; any old dump files are deleted
> on start), for short-lived counters and form sessions. Forms in progress and
> rate-limit counters (keyed by IP or user) are lost when Redis restarts and are
> never written to disk. All services listen on localhost behind
> a TLS-terminating reverse proxy (HTTPS only, HSTS with preload). The application
> containers (API, bot and web) run with all Linux capabilities dropped and
> no-new-privileges. Secrets live only on the server (mode 600), never in the
> repository or the deploy archive.

**Encryption:**

> In transit: HTTPS everywhere. At rest, at application level with AES-256-GCM:
> Discord OAuth tokens, white-label bot tokens, outgoing webhook URLs and secrets,
> staff TOTP secrets, the rendered ticket transcripts, ticket messages (text,
> original text of edits, attachment URLs), ticket close reasons and feedback
> comments, and application answers and review notes. Webhook URLs are shown only as
> a masked preview. Ticket message rows are stored in PostgreSQL in encrypted form
> and are deleted by the retention rules; rows written before this encryption was
> added are sealed by a nightly job. Internal staff notes (admin notes, blacklist
> reasons, verification answers) are not encrypted. Database volume encryption is
> the hosting layer's responsibility.

**Who has access?**

> Staff access to the admin console requires Discord OAuth2 login plus a TOTP second
> factor (mandatory for staff roles), a fresh re-verification for destructive
> actions and an optional admin IP allowlist. Sessions are server-side, in httpOnly,
> secure, sameSite cookies, for 7 days. All admin actions are written to an audit
> log (normally kept for 2 years, including the records of erasure requests; abuse
> reports for 1 year; records of a data export from the dashboard and of the purge
> of a removed server's data have no automatic deletion); ticket close reasons and
> application review notes appear there only as hasReason/hasNote flags, not as
> text, and the person who acted is recorded by Discord ID, not by username.
> Brute-force protection escalates from per-IP to per-subnet blocks and alerts the
> owner.

**Retention and deletion:**

> Ticket messages, transcripts, close reasons and feedback comments: kept for the
> period each server's administrators choose — 7, 14 or 30 days after the ticket closes on the Free tier (30 by
> default), and also 90, 180 or 365 days or no limit on Premium. If a paid plan
> ends, a longer period falls back to 30 days once the 30-day export window has
> passed. The ticket record itself (number, Discord IDs, status, priority, dates and
> rating; listed in full in the Message Content answer) stays until the server's
> data is purged. Administrators can delete any closed ticket from the dashboard, together
> with its channel or thread in Discord. When the bot is removed from a server, the
> server's personal data (tickets and their messages, applications, forms, panels,
> API keys, webhooks, scheduled and sticky messages, polls and giveaways, the
> round-robin staff list of up to 25 Discord IDs, sticky-role snapshots, temporary
> roles, game data, the white-label bot token, name and avatar, and the welcome
> texts) is purged 30 days later, unless the server still has an active paid plan or
> free grant, or is within its export window. The server record (server ID, name,
> owner ID, settings) is kept, and so are billing and audit records as the law
> requires. Sticky-role snapshots: 180 days. Temporary roles: until the role is
> removed, or at most 30 days after its end if the bot cannot remove it.
> Verification attempts: 90 days. Sessions: 7 days. Error monitoring: 30 days.
> White-label bot token, name and avatar: destroyed no later than 30 days after the
> White-label right ends, and at once when the customer removes it. Shareable
> transcript links: 30 days. Request logs keep only IP, time, method, path and
> status, and rotate at 30 MB (3 files of 10 MB). Rate-limit counters expire with
> their window. Database backups: daily encrypted backups are deleted after 30 days;
> snapshots taken before a software update or a restore are encrypted the same way,
> kept in an administrator-only folder and deleted after 30 days. Data deleted in
> the live system leaves the backups only when they rotate out. Deletion on request:
> `/privacy delete` in Discord for any user (the first button anonymises the profile
> and message signatures, deletes sessions, snapshots, verification attempts,
> memberships, poll votes, giveaway entries, form counters and game data, takes back
> temporary roles where the bot is able to, revokes their API keys and, for owned servers, wipes the custom bot token, name
> and avatar; a second button also erases the text of their ticket messages and
> application answers; it works at once, even while a subscription is active, and does
> not cancel the subscription: the user cancels that in Discord; only our own platform
> staff accounts must give up the staff role first; the user's Discord ID remains as a plain number on their
> profile record, in tickets they opened, were assigned or closed, in the author
> field of ticket messages, in applications they submitted or reviewed, on server
> items they created (polls, giveaways, scheduled and sticky messages, saved
> replies, webhooks, knowledge-base articles), on their revoked API keys, in audit
> and billing records, and as owner ID of servers they own; internal team notes are
> deleted; an active platform block, its dates and its reason are kept until the
> block ends); dashboard self-service (GDPR Art. 15 export and Art. 17 deletion);
> the admin console for requests received by e-mail at info@carbonstealth.eu (target
> ≤72 h).

**Direct messages (all of them):**

> Every direct message follows an action of the recipient, belongs to a ticket the
> server's staff opened for that member, or is a service notice to the people who
> run the server or the service. On a member's own action: the server's rules after
> the member presses "Send me the rules" under the welcome; a confirmation when they
> open a ticket or pass verification; a form that they start themselves with a
> button, a menu or a command; the decision on an application they submitted; the
> closing notice and rating request for a ticket they opened. When a staff member
> opens a ticket on a member's behalf, the member receives the same optional ticket
> messages (opening notice, closing notice, rating request) that the server's
> administrators set on that panel. To the server's staff and owner, sent by the
> bot: a ticket assigned to the staff member, and setup guidance to the server owner
> when the bot has just been added and no channel is writable. Sent by our backend,
> for only six fixed purposes, each with one possible recipient: payment-failed,
> Premium-off (dunning), Premium-ended and strong-customer-authentication notices go
> to the server owner; a response-time (SLA) alert goes to the assigned staff member, or to the
> server owner if nobody is assigned. Security alerts go only to our own product
> owner, never to a server's staff or owner. Customer service notices are sent by
> email, not by direct message, and only once email is switched on. Optional and off
> by default: a notice to an account caught in the spam-bot trap channel, before the
> action the administrator configured. The bot sends no direct message when a member
> joins, and no marketing.

**Sharing with third parties:**

> No sale, no advertising, no data brokers. Sub-processors under DPA/SCC only:
> netcup (hosting, EU), Discord (delivery and seller of record for Premium Apps),
> Stripe (legacy card subscriptions only, EU), Sentry (error monitoring, no message
> content, no request bodies, cookies, authentication headers or query strings),
> Brevo (Sendinblue SAS, France, EU; service notices by email; in use from the day
> the email key is set; it receives the server owner's Discord-confirmed email
> address and the subject and text of the notice; plain-text emails; any open and
> click statistics are anonymised; no marketing). The app uses no artificial
> intelligence: message content is never sent to a model provider and never used to
> train machine-learning models. Our use of this data is consistent with the Discord
> Developer Terms of Service and Developer Policy.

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

Код (3.18.0, §4): Redis без диск — `docker-compose.yml:82-97`; шифроване — `backend/src/lib/textAtRest.js:4-8`,
`backend/src/routes/webhooks.js:25-30,51,58`, `backend/src/lib/atRestBackfill.js:4-13`; одит без свободен текст —
`backend/src/lib/auditLog.js:31-43,118-123` (флаговете вместо текст; без потребителско име при известно ID — 3.18.1, миграция v68), `backend/src/jobs/dataRetention.js:145-163` (2 години, вкл. `DSR_ERASED`; без автоматично триене са само `GDPR_DATA_EXPORT` и `SERVER_DATA_PURGED`; докладите за злоупотреба — 1 година в стъпка 3); изчистване след махане на бота —
`backend/src/jobs/dataRetention.js:234-345`; бял токен — `backend/src/jobs/whitelabelToken.js:4-6,22-25`; линк —
`backend/src/lib/archiveToken.js:17`; логове — `docker-compose.yml:41-42`, `frontend/nginx.conf:15-16`;
Brevo — `backend/src/lib/mailer.js:8,17,64-80` (пощата е изключена без `BREVO_API_KEY`), `legal/DPA.md:77,79`,
`legal/ROPA.md` (Activity 1, „Recipients“ и „Email use“); Sentry без тела/бисквитки/query и без съобщенията на Prisma — `backend/src/instrument.js:16,34-81`; редът за грешка — `backend/src/lib/redactUrl.js` (`errorLogArgs`, `stackFrames`).

Код (ЛС, 3.18.0): целите на ЛС от backend-а — `backend/src/lib/dmPurposes.js:19-26`, `bot/src/utils/dmPurposes.js:7-19`;
`SECURITY_ALERT` само до собственика на продукта — `backend/src/lib/securityAlerts.js:2,61`; имейл вместо ЛС —
`backend/src/lib/customerNotice.js:2-7,101`; ЛС при назначаване — `bot/src/index.js` (`/internal/ticket-assigned`).

Код (ЛС): гейтът Р4.4 (`bot/src/__tests__/reviewReadiness317.test.js`, `DM_ALLOWED`) брои
всяко `user.send(`/`createDM(` по файл и иска причина: `utils/welcomeRules.js`, `utils/bait.js`
(`dmUser` по подразбиране `false`, v64), `events/interactionCreate.js`, `utils/ticketLifecycle.js`,
`utils/formSession.js`, `index.js`, `events/guildCreate.js`, `services/guildScope.js`. Ново ЛС без запис → червено.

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
| Manage Channels | създаване/затваряне на тикет канали; местене в друга категория (`/ticket move`, 3.24.0; сам, когато приоритетът на тикета има категория във формата, 3.25.0); триене на канала на затворен тикет, когато администраторът го изтрие от таблото (3.17.0; при неуспех тикетът пак се трие от базата, а таблото иска ръчно триене на канала); създаване на частния канал `discuss-…` за кандидатура; създаване на канала капан за спам ботове (`/bait`) |
| Manage Threads, Create Private Threads, Send Messages in Threads | тикети в нишки; триене на нишката на затворен тикет, изтрит от таблото (3.17.0 — за нишка Discord иска Manage Threads, не Manage Channels) |
| Manage Messages | (1) триене на всяко съобщение, пуснато в канала-капан — спам бот, или член от екипа, когото капанът пощадява (`utils/bait.js`); (2) махане на реакцията на член под съобщение за роли — при „една роля наведнъж“ и при отказана опасна роля (`events/messageReactionAdd.js`, `reaction.users.remove`); (3) махане на емоджи за ВСИЧКИ членове, когато администраторът е изтрил двойката му от съобщението за роли в таблото — синхронизацията по `/internal/reaction-role-update` вика `MessageReaction.remove()` (Delete All Reactions for Emoji, изисква Manage Messages; `index.js`); (4) правото се дава на екипа в тикет каналите (`interactionCreate.js`, `ticketLifecycle.js`) и, в отделния частен текстов канал `discuss-…` за кандидатурата (не в нишка — на нишки не се дават права по канал), на проверяващия и на ролите-мениджъри от `managerRoleIds` (`index.js`) — ботът може да даде само право, което има. Собствените съобщения на бота (лепкави, панели) се трият и без него; закачането е Pin Messages. |
| Manage Roles | верификация, autorole, reaction roles, sticky roles, временни роли; ролите при одобрена кандидатура (`index.js`) и от играта — за ниво и от магазина (`utils/game.js`); правата по канал в тикетите — при отваряне, `/ticket add`, `/ticket remove`, `/ticket move`, `/escalate` и затваряне (`interactionCreate.js`, `ticketManage.js`, `ticketCategory.js`, `ticketLifecycle.js`); връщане на достъпа на човека, отворил тикета, когато администратор премести или синхронизира канала на ръка, освен ако екипът го е махнал (`ticketHandMove.js`, 3.24.2) |
| View Audit Log | актьорът в Server Activity Logging; изгонен или баннат не си получава ролите обратно |
| Create Public Threads | нишка под всяко съобщение за преглед на кандидатура (3.14.0, `CREATE_PUBLIC_THREADS`, 1<<35). Препоръчително: без него кандидатурата се публикува, само нишка няма — ботът дори не опитва. |
| Add Reactions | ✅/❌ под числото в канала за броене и ролите по реакция (3.17.0, `ADD_REACTIONS`, 1<<6). Препоръчително: Discord го иска само за първата реакция с дадено емоджи под съобщение; без него тази реакция липсва, всичко останало работи. |
| Pin Messages | закачане на приветствието в тикета. От 2026 закачането е отделно право (`PIN_MESSAGES`, 1<<51) и не идва с Manage Messages. Препоръчително, не задължително: сървър, поканил бота по-рано, го няма и тикетите му работят — само приветствието не се закача. |

За канал-стръвта (`/bait`) се искат още **Ban Members** (изгонване, бан) или **Timeout Members**
(заглушаване). Те **не са** в поканата: администраторът ги дава ръчно на ролята на бота, ако иска тази функция. Има ли
ботът Ban Members, ползва го и за още нещо: пита Discord дали човек, който току-що е излязъл, е баннат
(`events/guildMemberRemove.js`, `bans.fetch` по един човек), за да не му върне ролите. Текст за формуляра, ако питат:

> Ban Members and Timeout Members are not in the invite. A server's administrator
> grants them by hand for the optional spam-bot trap channel. Where the bot has Ban
> Members, it also uses it to check whether a member who has just left was banned, so
> that their saved or temporary roles are not given back.

**Mention Everyone не се иска.** Роля без „Allow anyone to @mention this role“ не се известява от бота, освен ако
администратор сам не му даде това право; таблото предупреждава за това.

В каналите за тикети и кандидатури, които създава или мести, ботът добавя запис за себе си само с права, които вече има в сървъра
(`bot/src/utils/ticketAccess.js`) — каналът е затворен за @everyone и без записа ботът сам не го вижда. Нови права
не се искат.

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

### 8.1 Публичният профил — готов (проверено на живо 27.12.2026)

Ревюерът вижда профила на бота. Двете противоречия с отговорите вече са поправени в портала:

- [x] Описанието не обещава AI и изброява само функции, които ботът има.
- [x] Бутонът „Add App“ иска 15-те права от §5 (`2252195219238096`), без Administrator.

Смениш ли нещо там, провери пак: първо излиза описанието (без „AI“), после правата (не `"8"`):

```bash
curl -s https://discord.com/api/v10/applications/1495342622670323743/rpc | jq '.description, .install_params.permissions, .custom_install_url'
```

### 8.2 Потвърди (иначе текстът в §3–§4 е неверен)

- [ ] **Sentry пази грешките до 30 дни.** Провери срока в настройките на Sentry. Ако е друг, не подавай —
      кажи и текстът се сменя.
- [ ] **Шифроване на диска.** §4 казва, че томът е отговорност на хостинга. Ако netcup шифрова диска или включиш
      LUKS, кажи и изречението се добавя.
- [ ] **Имейл през Brevo — само ако го включваш.** Преди `BREVO_API_KEY`: поискай от Brevo да изключи
      проследяването и си прати тестово писмо (`deploy/RELEASE-3.18.0.md` §1.8). Без ключа текстът е верен.
- [ ] **Сървърите с роля за разпределяне** трябва да си изберат хора в таблото. До избора тикетите не се назначават.
- [ ] **3.25.1 е деплойната**, преди да подадеш: текстът описва нея.
- [ ] **Магазинът в Discord.** §2 казва, че платените планове още не се продават. Отвориш ли го преди подаването,
      кажи и изречението се сменя.

Вече потвърдено: `/api/health` е наред, `/privacy` и `/terms` се отварят, картови абонаменти не се продават
(`/api/billing/config` → `purchasesEnabled: false`) — всичко на 27.12.2026;
старите редове са запечатани и логът на хост проксито е изключен (17.12.2026).

### 8.3 Снимки и записи

- [ ] Тестов сървър с бота и включени: тикет панел, лог „messages“ + „members“, counting канал,
      приветствие с бутона, Sticky roles, round-robin със списък от хора, една временна роля и формуляр с
      бутон (първият въпрос трябва да дойде в ЛС).
- [ ] Кратки записи на екрана (по 20–40 s): тикет → транскрипт; редакция в обикновен канал (влиза
      само в лога, ако „messages“ е включен) и в тикет канал (влиза в транскрипта, не в лога);
      counting — голо число не се брои, `/count` и „@Supreme Bot 12“ се броят; нов член → бутон
      „Send me the rules“ → ЛС; член излиза и влиза пак → ролите се връщат; `/tr @user 1h` →
      съобщението в канала → човекът излиза и влиза → ролята е пак там за оставащото време;
      срок на транскриптите и изтриване на затворен тикет; `/privacy delete` с двата бутона. Тествай и с втори акаунт.
- [ ] Снимките от §4.

**Във формуляра:** избери **Message Content** и **Server Members**; **Presence — не**.
Копирай §3.1 и §3.2 в полетата за всеки intent, §4 — във въпросите за данните. Само текста в
цитатите — без редовете „Код:“. Точните въпроси и лимитът на полетата във въпросника не са публикувани. Ако поле
има лимит, съкрати „Data handling“, не списъка с употребите.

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
