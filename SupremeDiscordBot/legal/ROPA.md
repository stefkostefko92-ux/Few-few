# Record of Processing Activities (ROPA)

**GDPR Article 30 compliance document**  
**Controller/Processor:** Carbon Stealth VCC  
**EIK:** 208725180 · **VAT (ЗДДС):** BG208725180  
**Address:** ul. Samuil 3, Bobov Dol, Kyustendil Province, Bulgaria  
**Contact:** info@carbonstealth.eu  
**Last updated:** 2026-12-29  
**Version:** 1.22 — version 3.25.1: Activity 25 added (poll votes, giveaway entries and form limits; stored before too, but not listed). Activity 2 — recipients after a ticket is moved. Activities 2 and 3 — the legal basis is stated as in the Privacy Policy (processed on behalf of the operator, Article 28). Activity 3 — the Terms now forbid collecting sensitive data through forms. Activity 4 — the seller for buyers in the EEA may be Discord Netherlands BV. Activity 6 — votes on top.gg. Activity 21 — the record of a restore. Activity 7 — the reporter's ID is required and their IP address is recorded. An erasure request is no longer refused while a paid subscription is active: the identity is erased at once and the subscription record stays with the server  
**Version:** 1.21 — version 3.24.2: Activity 2 — the ticket record also says whether staff removed the person who opened it (yes or no, no reason and no staff ID), so that moving or reopening the ticket does not bring them back  
**Version:** 1.20 — version 3.24.1: Activity 2 — the list of what stays in the ticket record after the retention period is complete (staff IDs, channel, category, role, panel, form and application IDs, a renamed channel's name, priority, dates, reopen count and the transcript link were stored before too, but were not listed). Activity 6 — the retention of each kind of audit entry is stated as the code enforces it. Transcripts written before they were encrypted are now sealed by the nightly job. The notice to a server owner whose plan ended is recorded in the audit log (server ID and time); nothing else new is stored  
**Version:** 1.19 — version 3.24.0: Activity 2 — when a member opens a ticket from a form, the bot sends the role IDs the member holds to the backend, which compares them with the roles the operator set for ticket priority; the role IDs are used for this one check and are not stored  
**Version:** 1.18 — version 3.23.0: Activities 13 and 24 — after the bot was offline it checks the members with a saved or temporary role, against their current state in Discord (are they in the server, when they last joined, which roles they hold) and, first, against the kicks and bans in the server's audit log (Discord keeps it for 45 days). Nothing new is stored; records of people who were kicked or banned in the meantime are now deleted too, and lifting a ban deletes both kinds of record  
**Version:** 1.17 — version 3.22.1: Activity 24 — an expired role from the server's game shop that the bot could not remove is kept in the same record until it is removed, at most 30 days; `/privacy delete` tells the person how many roles could not be removed; the export of the person who gave a role no longer carries the recipient's ID in the audit log entries  
**Version:** 1.16 — version 3.22.0: Activity 24 — the answer to `/trleft` is posted in the channel where the command is used, like the answer to `/tr` (before: shown only to the person who asked)  
**Version:** 1.15 — version 3.20.0: Activity 24 added (temporary roles: who has which role, until when and who gave it; retention, recipients, what an erasure request does)  
**Version:** 1.14 — version 3.19.0: Activity 23 added (platform blocks and internal team notes: legal basis, retention, what stays after an erasure request)  
**Version:** 1.13 — version 3.18.0 (compliance with Discord and GDPR): every retention period now cites the code that enforces it or says "no automatic deletion" (three terms that the code does not enforce were replaced by the real ones: Activity 1 account retention, Activity 3 applications and Activity 7 abuse reports); Activity 22 added (request logs and rate-limit counters); Activity 1 and the sub-processor list name email for service notices and Brevo (planned); Activities 2 and 3 record that ticket messages and application answers are encrypted in the database and that transcript links expire after 30 days; Activity 16 names the Discord IDs in webhook payloads and the recipient outside our control; the `/privacy delete` scope text says that the Discord ID remains; Redis is a cache only  
**Version:** 1.12 — version 3.17.1: the section "Database backups" — the pre-update snapshot is now encrypted like the daily backup and deleted after 30 days (before: not encrypted separately, the last five kept regardless of age); the pre-restore snapshot is added (encrypted, 30 days); the daily backup is deleted at the first daily run after it is 30 days old (before: up to about 32 days); snapshots are pruned even when the daily backup fails; transition rule for the old unencrypted snapshots; off-site copy conditions  
**Version:** 1.11 — final review of 3.17.0: Activities 19 (bait channel), 20 (welcome rules button) and 21 (server structure backups) added; the round-robin staff list (Activity 2) now names its data subjects and retention, and is processed on behalf of the operator (Art. 28), not under contract; the section "Database backups" states the real period and encryption of the backups; "encrypted database volume" removed from Activities 17 and 18 (disk encryption is not confirmed); Activity 2 notes that deleting a closed ticket also deletes its channel or thread in Discord; DPIA note covers the bait channel  
**Version:** 1.10 — version 3.17.0: Activity 2 retention is the period the server operator chooses (7/14/30 days on Free; also 90/180/365 days or no limit on a paid plan), the operator can delete a closed ticket, and the round-robin staff list (Discord IDs picked by the operator) is listed; the `/privacy delete` channel also offers the full scope (message text and application answers); Activity 18 — the counting game no longer reads ordinary messages (`/count` or a mention of the bot)  
**Version:** 1.9 — Activity 5 (AI auto-replies) discontinued: the feature was withdrawn in version 3.16.0, its stored settings were deleted (database migration v62) and the language-model provider (USA) is no longer a recipient; Activity 5 also records the period, the former recipients (Art. 15(1)(c)) and the residual data. Activities 2 and 3 name the transfer to Discord (USA) that their channels and transcripts already involve (TIA transfer 1), and Activity 2 states the actual retention and encryption. Activity numbers are kept so that references to Activities 6–18 stay valid  
**Version:** 1.8 — Sentry (error monitoring) retention set to 30 days, matching the Privacy Policy (the two texts said 90 and 30); Activity 5 states the actual AI input (the `/new` reason, not ticket messages)  
**Version:** 1.7 — Activity 18 extended: companion stats and battles between members (battle records with both Discord IDs, the sparks reward and the sparks lost by the loser, 30-day retention), a per-member battle opt-out, and members' Discord display names shown live (not stored) on the operator's Game page  
**Version:** 1.6 — Activity 18 (Server Season game: activity-based progress, sparks, companions, server quests, counting, trivia — off by default, enabled per server by the operator) added  
**Version:** 1.5 — Activity 17 (verification attempts, 90-day retention) added; ticket transcripts encrypted at rest at application level (Activity 2 security measures); DSR erasure regenerates transcripts  
**Version:** 1.4 — data subject rights channels added (Discord `/privacy`, admin DSR console); TOTP second factor for staff (Activity 1 security measures)  
**Version:** 1.3 — Activity 4 rewritten: subscriptions are sold only through Discord's Premium Apps store (Discord Inc. = seller of record; entitlement/subscription identifiers as data categories); Stripe demoted to legacy subscriptions; free trial removed (no trial data processed)  
**Version:** 1.2 (2026-09-02) — added Activities 13–16 (sticky roles, server activity logging, public API keys, outbound webhooks), which had been live in the product without a record entry

---

## Entity Information

- **Legal name:** Carbon Stealth VCC <!-- ТОЧНАТА правна форма: потвърди с юриста (въпрос №11 от досието) -->
- **Registration:** EIK 208725180, VAT BG208725180, Bulgaria
- **Representative:** Stefan Lyubomirov Kostadinov (Managing Director)
- **Data Protection Officer:** Not yet appointed (threshold Article 37 not yet met; volunteer designation planned)
- **DPO email:** info@carbonstealth.eu (interim)

## Data subject rights — channels (Discord Developer Terms §5(b), GDPR Art. 15–17)

| Channel | Who | Scope | Record |
|---|---|---|---|
| `/privacy info` · `/privacy delete` in Discord | any Discord user the bot has data about (no dashboard account needed) | identity: profile, message author signature, sessions (OAuth and dashboard login), role snapshots, temporary roles (Activity 24), verification attempts, memberships, poll votes, giveaway entries and form counters (Activity 25), the place in round-robin staff lists, the identity in structure backups and restore records, the custom bot token, name and avatar of owned servers, actor name in the audit log, internal team notes (an active platform block stays, see Activity 23); revokes the user's API keys; game (Activity 18): progress counters, reward keys, companions, purchases, quest contributions, trivia answers (wins and catches anonymised). Second button (3.17.0): full — also the user's ticket message text and application answers → "[erased]"; only for the user who runs the command | audit `DSR_ERASED` (via: bot, scope) |
| Dashboard → Privacy settings | dashboard users | Art. 15 export, Art. 17 account deletion, Art. 7(3) consent withdrawal | audit `GDPR_DATA_EXPORT`, `GDPR_CONSENT_WITHDRAWN`; account deletion: `DSR_ERASED` (via: dashboard) |
| info@carbonstealth.eu → Admin console → Compliance | anyone; handled by Main Owner with a fresh second factor | identity or full (also ticket message text and application answers → "[erased]") | audit `DSR_ERASED` (via: admin, note = request reference, encrypted at rest since 3.18.0) |

Target: handled promptly, ≤72 h. Only Supreme Bot staff accounts are refused, until the staff role is removed. An active paid subscription does not stop the erasure and is not cancelled by it; the subscription record stays with the server.

**Deletion after the bot is removed.** Wherever this record says that data is purged or deleted 30 days after the bot is removed from a server, a server that still has an active paid plan or free grant, or is within its export window, is purged once that ends (`backend/src/jobs/dataRetention.js`).

## Processing Activity 1 — Supreme Bot Account Management

| Field | Value |
|---|---|
| **Purpose** | Provide user authentication, session management, dashboard access |
| **Legal basis** | Article 6(1)(b) — Contract performance |
| **Data categories** | Discord user ID, username, avatar URL, email (if provided and confirmed by Discord), OAuth tokens (encrypted) |
| **Data subjects** | Dashboard users (server admins, moderators) |
| **Recipients** | Internal staff with RBAC access; Stripe (billing data); Discord (authentication handshake); Brevo (Sendinblue SAS, France) — sub-processor for email service notices, in use from the day the email key is set (not before 3.18.0); plain-text emails; any open and click statistics are anonymised |
| **3rd country transfers** | USA (Discord) — SCC safeguards |
| **Retention period** | No automatic deletion: until the person deletes the account (dashboard or `/privacy delete`; `backend/src/lib/dsr.js` anonymises the profile and erases email, sessions and OAuth tokens). The Discord ID remains in tickets, message authors, applications, audit logs, billing records and as owner ID of servers. Sessions are deleted at logout (`backend/src/routes/auth.js`) |
| **Security measures** | Encrypted cookies, httpOnly, SameSite=Lax, session pruning, MFA for admin |
| **Email use (3.18.0)** | The email address is used only for service notices: changes of sub-processors (DPA 4.3), security incidents that affect the data (DPA 7.3, GDPR Art. 34), and material changes to the Terms, the EULA, the DPA and the plans. No marketing. Sent through Brevo from the day the email key is set (`backend/src/lib/mailer.js`); email is off until then |

## Processing Activity 2 — Ticket System

| Field | Value |
|---|---|
| **Purpose** | Manage customer support tickets for Customer's Discord communities |
| **Legal basis** | Processed on behalf of the server operator (controller) under Article 28; the operator's basis is typically Article 6(1)(f) |
| **Data categories** | Ticket content (messages), Discord IDs of participants, attachments URLs, timestamps; the role IDs held by the member who opens a ticket from a form (compared once with the form's priority roles, not stored); Discord IDs of the staff members the operator picks for round-robin assignment (up to 25, in the server's settings) |
| **Data subjects** | Discord community members who open tickets; the Customer's staff members picked for round-robin assignment (processed on behalf of the Customer under Article 28, typically Article 6(1)(f) — not under a contract with the staff member) |
| **Recipients** | Customer's authorized staff; after a ticket is moved (by staff, or automatically because of its priority), every role that the new category gives access to; Supreme Bot internal staff for technical support (rare) |
| **3rd country transfers** | USA (Discord Inc.) — the ticket channel itself is on Discord and the bot posts the closing transcript to the server's archive channel; SCC (TIA transfer 1). Ticket records kept by Supreme Bot are stored in the EU (netcup, Germany) |
| **Retention period** | The period the server operator chooses (`archiveRetentionDays`): 7, 14 or 30 days after close on the Free tier (30 by default); on a paid plan also 90, 180 or 365 days or no limit. After it the messages, transcript, close reason and feedback comment are deleted (the ticket record — number; Discord IDs of the creator, the assignee and the person who closed it; channel, category and support-role IDs; panel, form and linked application IDs; a channel name set with a rename; status, priority, dates, reopen count, whether staff removed the creator, rating and the transcript link, which no longer opens a transcript — stays until the server's data is purged). If a paid plan ends, a period above 30 days becomes 30 days after the 30-day export window. The operator can delete a closed ticket at any time (audit `TICKET_DELETED`); the bot then also deletes the ticket's channel or thread in Discord, and if it cannot, the ticket is still deleted and the dashboard asks the operator to delete the channel by hand. **Round-robin staff list:** kept until the operator removes the person from it; a person's ID is removed from every server's list on `/privacy delete`, and `/privacy info` and the data export show the lists a person is on; the list is cleared 30 days after the bot is removed from the server, unless the server still has an active paid plan or free grant, or is within its export window. Purged 30 days after the bot is removed from the server, unless the server still has an active paid plan or free grant, or is within its export window (`backend/src/jobs/dataRetention.js`); identity anonymized, or with the full scope also the text erased, on an erasure request (`backend/src/lib/dsr.js`). The Discord ID of the creator and of message authors remains in the ticket records until the purge. **Transcript link:** opens without signing in; expires 30 days after it is created (`ARCHIVE_LINK_DAYS` in `backend/src/lib/archiveToken.js`); staff get a new one from the dashboard |
| **Security measures** | Transcripts encrypted at application level (AES-256-GCM); ticket messages (text, earlier text of edits, attachment links), close reason and feedback comment encrypted in the database (`backend/src/lib/textAtRest.js`); TLS; channel-level Discord permissions |

## Processing Activity 3 — Application Forms

| Field | Value |
|---|---|
| **Purpose** | Collect and review applications for Customer's Discord communities (staff applications, membership, etc.) |
| **Legal basis** | Processed on behalf of the server operator (controller) under Article 28; the operator's basis is typically Article 6(1)(f) |
| **Data categories** | Form answers (may include free-text with PII), Discord IDs, application status |
| **Data subjects** | Applicants to Customer's communities |
| **Recipients** | Customer's authorized reviewers |
| **3rd country transfers** | USA (Discord Inc.) — applications are submitted through Discord and the bot posts them to the server's review channel; SCC (TIA transfer 1). Application records kept by Supreme Bot are stored in the EU (netcup, Germany) |
| **Retention period** | No automatic deletion while the bot is on the server: until the server operator deletes the application. Purged 30 days after the bot is removed from the server, unless the server still has an active paid plan or free grant, or is within its export window (`backend/src/jobs/dataRetention.js`); on an erasure request with the full scope the answers are replaced with "[erased]" (`backend/src/lib/dsr.js`). Answers and the review note are encrypted in the database (`backend/src/lib/textAtRest.js`) |
| **Special categories** | Not allowed: Section 7 of the Terms forbids collecting special categories, payment details, government identity numbers and passwords through forms and tickets. If such data is submitted anyway, it is deleted with the rest of the record |

## Processing Activity 4 — Billing and Payments

| Field | Value |
|---|---|
| **Purpose** | Grant and revoke paid tiers for purchases made in Discord's Premium Apps store; service legacy Stripe subscriptions |
| **Legal basis** | Article 6(1)(b) — Contract; Article 6(1)(c) — Legal obligation (tax records) |
| **Data categories** | Discord entitlement ID, SKU ID, subscription ID, subscription status and period end (all new purchases); legacy: Stripe customer ID, subscription ID, payment status, invoice metadata |
| **Data subjects** | Paying customers |
| **Recipients** | Discord Inc., or Discord Netherlands BV for buyers in the EEA (seller of record — collects payment, assesses VAT, issues receipts, handles refunds); Stripe (legacy subscriptions only); Bulgarian tax authorities (annual declarations) |
| **3rd country transfers** | Discord Inc. (USA) — SCC; Stripe Payments Europe Ltd (Ireland) for legacy subscriptions |
| **Retention period** | No automatic deletion: billing records are kept for at least 7 years, as accounting law requires. For former Agency plans, the invoices are kept in our Stripe account, not in Supreme's database. Discord holds the originals of Discord purchases |
| **Security measures** | No payment instrument data reaches Supreme Bot systems (Discord and Stripe hold it); entitlement events accepted only from the bot (shared secret); Stripe webhooks signature-verified |

## Processing Activity 5 — Discontinued (2026-12-16)

| Field | Value |
|---|---|
| **Status** | Discontinued. This number was used for automated first replies to tickets, written by a language model. The feature was withdrawn in version 3.16.0 on the owner's decision; the stored settings were deleted by database migration v62 |
| **Purpose** | None — no processing takes place |
| **Legal basis** | Not applicable — no processing |
| **Period of processing** | Until version 3.16.0 (released 2026-12-16). The feature predates version 3.0.0 (2026-08-07), when the second provider replaced the first; its exact start is not recorded in the version history. From version 3.4.0 (2026-09-13) a request was sent only when the deployment was configured with an attested paid plan that excludes training on inputs |
| **Data categories** | None now. Formerly, when a Premium server had turned the feature on: the reason a member typed when opening a ticket (up to 500 characters), the server name and the server's custom instructions |
| **Data subjects** | None now. Formerly: members who opened a ticket in a server that had the feature on |
| **Recipients** | None now. No data is sent to any model provider |
| **Former recipients** | Two language-model providers (USA) in succession — one until version 3.0.0 (2026-08-07), the other from then until 3.16.0. Their identities are recorded in the product's version history and are disclosed to a data subject on request (Art. 15(1)(c) GDPR) |
| **Residual data** | Requests sent before the withdrawal may remain with the former providers for their own stated retention periods. The controller revokes the API key and deletes the provider project when 3.16.0 is deployed and keeps a record of both |
| **Retention period** | Not applicable — the per-server settings (on/off flag and custom instructions) were deleted by migration v62 |
| **Note** | The number is kept so that references to Activities 6–18 in other documents stay valid |

## Processing Activity 6 — Audit Logs

| Field | Value |
|---|---|
| **Purpose** | Security investigation, compliance evidence, dispute resolution |
| **Legal basis** | Article 6(1)(f) — Legitimate interest (platform security) |
| **Data categories** | Actor ID, action type, target ID, timestamp, metadata JSON, IP address; for a vote on top.gg: the voter's Discord ID, the time and whether it was a weekend vote |
| **Data subjects** | Anyone performing privileged actions on the platform; people who vote for Supreme Bot on top.gg |
| **Recipients** | Internal staff for investigations; law enforcement on valid legal request |
| **3rd country transfers** | None |
| **Retention period** | 2 years (`backend/src/jobs/dataRetention.js`, step 2); this includes the records of erasure requests, `DSR_ERASED`. `ABUSE_REPORT`: 1 year (step 3, see Activity 7). `GDPR_DATA_EXPORT` and `SERVER_DATA_PURGED`: no automatic deletion |
| **Security measures** | Append-only table, no update/delete endpoints exposed |

## Processing Activity 7 — Abuse Reports (DSA)

| Field | Value |
|---|---|
| **Purpose** | Receive and investigate reports of illegal content or platform abuse |
| **Legal basis** | Article 6(1)(c) — Legal obligation (Digital Services Act); Article 6(1)(f) — Legitimate interest |
| **Data categories** | Reporter's Discord ID and IP address, reported target type and ID, reason and details (encrypted) |
| **Data subjects** | Reporters; reported parties |
| **Recipients** | Internal moderation team; competent authorities if content is illegal |
| **3rd country transfers** | None |
| **Retention period** | 1 year after the report was filed (`backend/src/jobs/dataRetention.js`, step 3) |

## Processing Activity 8 — Analytics (Internal)

| Field | Value |
|---|---|
| **Purpose** | Product improvement, usage pattern understanding |
| **Legal basis** | Article 6(1)(f) — Legitimate interest (aggregate, not individual tracking) |
| **Data categories** | Aggregated metrics (ticket counts, resolution times) — no PII |
| **Data subjects** | N/A (aggregated) |
| **Recipients** | Internal only |
| **3rd country transfers** | None |
| **Retention period** | No automatic deletion while the bot is on the server (aggregated, non-personal); purged 30 days after the bot is removed (`backend/src/jobs/dataRetention.js`) |
| **Note** | No third-party analytics (Google Analytics, Mixpanel, etc.) are used |

---

## Processing Activity 9 — Error Monitoring and Performance Tracing

| Field | Value |
|---|---|
| **Purpose** | Detecting and diagnosing faults; performance tracing |
| **Legal basis** | Article 6(1)(f) — Legitimate interest (service availability and security) |
| **Data categories** | Stack traces, request metadata, Discord/server identifiers appearing in error context. Secrets and message content are filtered before transmission |
| **Data subjects** | Dashboard users; Discord members whose identifiers appear in a failing request |
| **Recipients** | Functional Software, Inc. (Sentry) |
| **3rd country transfers** | USA — Standard Contractual Clauses (EU region selected where available) |
| **Retention period** | Up to 30 days (Sentry retention). Request bodies, cookies and authentication headers are removed in `beforeSend` (`backend/src/instrument.js`) before transmission |

---

## Processing Activity 10 — Server-side Session Storage

| Field | Value |
|---|---|
| **Purpose** | Keeping dashboard administrators signed in |
| **Legal basis** | Article 6(1)(b) — Necessary to provide the contracted service |
| **Data categories** | Session identifier, Discord user id, expiry timestamp (`ExpressSession` table) |
| **Data subjects** | Dashboard users (server administrators) |
| **Recipients** | Internal only (own EU PostgreSQL) |
| **3rd country transfers** | None |
| **Retention period** | Until expiry; expired rows pruned hourly (`pruneSessionInterval` in `backend/src/index.js`); deleted at logout (`backend/src/routes/auth.js`) |

---

## Processing Activity 11 — Ticket Activity Timestamps

| Field | Value |
|---|---|
| **Purpose** | Inactivity auto-close and first-response SLA measurement |
| **Legal basis** | Article 6(1)(f) — Legitimate interest (support operations); processed on behalf of the Customer as controller |
| **Data categories** | Timestamp of the last message in a ticket (`Ticket.lastActivityAt`) — no message content |
| **Data subjects** | Discord members participating in a ticket |
| **Recipients** | Internal only |
| **3rd country transfers** | None |
| **Retention period** | Same as the parent ticket (`backend/src/jobs/dataRetention.js`) |

---

## Processing Activity 12 — White-label Avatar Retrieval

| Field | Value |
|---|---|
| **Purpose** | Applying the Customer's chosen bot name and avatar to their own Discord bot |
| **Legal basis** | Article 6(1)(b) — Necessary to provide the White-label tier |
| **Data categories** | Image supplied by the Customer at a URL of their choosing; fetched transiently and forwarded to Discord |
| **Data subjects** | N/A (brand asset, not personal data by design) |
| **Recipients** | Discord Inc. |
| **3rd country transfers** | USA (Discord) — Standard Contractual Clauses |
| **Retention period** | Not stored — held in memory for the duration of the request only |

---

## Processing Activity 13 — Sticky Roles (Discord role snapshots)

| Field | Value |
|---|---|
| **Purpose** | Restore a member's Discord roles when they rejoin a server that enabled the feature |
| **Legal basis** | Article 6(1)(f) — Legitimate interest of the Customer (server administration); processed on behalf of the Customer as controller. Opt-in per server (`stickyRolesEnabled`, default off) — nothing is stored while the feature is off (Article 5(1)(c)) |
| **Data categories** | Discord user ID, server ID, list of Discord role IDs held at the moment of leaving, capture timestamp (`MemberRoleSnapshot`) |
| **Data subjects** | Discord members who leave a server with the feature enabled |
| **Recipients** | Internal only; roles are re-applied via Discord on rejoin, or when the bot reconnects if the member rejoined while it was offline (`bot/src/utils/roleCatchUp.js`; the join date and the audit log entries it reads are not stored) |
| **3rd country transfers** | USA (Discord) — Standard Contractual Clauses |
| **Retention period** | 180 days after capture (`backend/src/jobs/dataRetention.js`, step 2б), or immediately on successful restore, on a kick or ban (also one that happened while the bot was offline, if it can read the audit log, within Discord's 45 days), when a ban is lifted (if the bot sees it), or on erasure request (Article 17); a role that can no longer safely be given is dropped from the snapshot; included in the Article 15 export. If the backend does not answer when a member leaves, the role IDs wait in the bot's memory until it does (also on servers where the feature is off, because the setting is read by the backend, which then stores nothing); they are lost if the bot restarts first and dropped after about two hours of errors. A kick or ban that could not be recorded at once is completed the same way, before anything is given back |
| **Security measures** | Roles with dangerous permissions, managed roles, and roles above the bot are never restored (same guard as autorole, applied at restore time); no foreign key to the User table by design |

---

## Processing Activity 14 — Server Activity Logging (event log)

| Field | Value |
|---|---|
| **Purpose** | Post member events (voice join/leave/mute, role and nickname changes, timeouts, bans/kicks, message edits/deletes, channel changes) to a Discord channel chosen by the Customer |
| **Legal basis** | Article 6(1)(f) — Legitimate interest of the Customer (moderation); the Customer is controller and must inform its members. Opt-in per server and per category |
| **Data categories** | Event type, Discord user ID and display name, timestamps, and — for the *Messages* category only — message content of edits and deletions |
| **Data subjects** | Members of the Customer's server |
| **Recipients** | The Customer's own Discord channel(s) |
| **3rd country transfers** | USA (Discord) — Standard Contractual Clauses |
| **Retention period** | **Not stored by Supreme Bot.** Events are forwarded to Discord and exist only there, under Discord's and the Customer's retention. Only the configuration (enabled flag, categories, channel IDs) is stored |

---

## Processing Activity 15 — Public API Keys

| Field | Value |
|---|---|
| **Purpose** | Let Customers integrate their own systems with the REST API |
| **Legal basis** | Article 6(1)(b) — Contract performance (Premium feature) |
| **Data categories** | Key name, SHA-256 hash of the key, first 8 characters (prefix) for identification, scopes, creator's Discord user ID, creation/last-use/expiry/revocation timestamps, request count (`ApiKey`) |
| **Data subjects** | Dashboard users who create keys |
| **Recipients** | Internal only |
| **3rd country transfers** | None |
| **Retention period** | Until revoked or expired by the Customer; revoked keys keep their metadata for the audit trail (no automatic deletion), except that the keys of a server are deleted 30 days after the bot is removed (`backend/src/jobs/dataRetention.js`); included in the Article 15 export (metadata only — never the hash) |
| **Security measures** | Plaintext shown once at creation, never stored; failed key attempts throttled by the anti-brute-force ladder; scoped to a single server |

---

## Processing Activity 16 — Outbound Webhooks

| Field | Value |
|---|---|
| **Purpose** | Deliver ticket/application events to an HTTPS endpoint chosen by the Customer |
| **Legal basis** | Article 6(1)(b) — Contract performance (Premium feature); the Customer is controller for what it does with the payload |
| **Data categories** | Endpoint URL (stored encrypted), optional HMAC-SHA256 signing secret, subscribed event types, creator's Discord user ID, last delivery status/time and failure count (`Webhook`); delivered payloads contain ticket/application data as described in Activities 2–3, including the Discord user IDs of the ticket creator, the assignee and the staff member who closed, reopened or deleted it and, depending on the event, the applicant, reviewer, verified member or giveaway winners, and free text (close reason, review note), which is delivered in clear to the endpoint the operator chose |
| **Data subjects** | Members whose ticket/application events are delivered; dashboard users who configure webhooks |
| **Recipients** | The Customer's own endpoint — chosen and controlled by the Customer; the recipient is not a sub-processor of Supreme Bot. The same holds for the public API and the data exports, which carry Discord user IDs to the tools the Customer picks |
| **3rd country transfers** | Determined by the Customer's endpoint location; Supreme Bot does not choose it. The endpoint may be outside the EU/EEA and no transfer safeguard of ours covers it |
| **Retention period** | Configuration until deleted by the Customer; **payloads are not stored** after delivery; no automatic deletion of the configuration while the bot is on the server, and deleted 30 days after the bot is removed (`backend/src/jobs/dataRetention.js`); included in the Article 15 export (name and timestamps only — never URL or secret) |
| **Security measures** | HTTPS only; SSRF guard rejects private, loopback, link-local, metadata, NAT64/6to4/Teredo ranges (binary comparison, re-checked at connect time against DNS rebinding); delivery gated on an active Premium tier at *execution* time. The signing secret is stored **encrypted at rest** (AES-256-GCM, same key discipline as OAuth tokens) and is **never returned** by the API after entry — the dashboard sees only whether one is set; rows written before 2026-09-08 remain readable and are re-encrypted on their next change |

---

## Database backups (all activities)

| Field | Value |
|---|---|
| **Daily backup** | Whole PostgreSQL database (`pg_dump`), every day at 03:00 UTC, encrypted with GPG (AES-256) with a passphrase held by the administrator; stored on our server in the EU (netcup, Germany) in a folder only the administrator can read; deleted after **30 days**, and only after a new backup succeeded (`deploy/backup-postgres.sh`) |
| **Pre-update snapshot** | A `pg_dump` taken just before each software update that may change the database (`deploy/autodeploy.sh`); encrypted the same way as the daily backup (GPG, AES-256, same passphrase) before it reaches the disk; same folder; at most the **last five** are kept, and each is deleted once it is **30 days** old (by the next update or by the daily backup job, which prunes snapshots even when its own backup fails); if the snapshot cannot be made and verified, the update stops — except when the database container is not running (first deployment or a stopped stack), when no snapshot is taken |
| **Pre-restore snapshot** | A `pg_dump` of the live database taken just before a backup is restored (`deploy/restore-postgres.sh`, a manual administrator action); encrypted the same way; same folder; deleted once it is **30 days** old by the daily backup job |
| **Effect of deletion** | Data deleted in the live system (retention period or erasure request) leaves the backups and snapshots only when they rotate out: about 30–31 days, since deletion runs once a day; daily backups can stay longer only while the daily backup is failing, because old ones are deleted only after a new one succeeds |
| **Transition (3.17.1)** | Unencrypted snapshots from before 16.12.2026 (`pre-deploy-*.dump`, `pre-restore-*.dump`) are deleted by the administrator right after the 3.17.1 update; any left are deleted automatically once they are 30 days old |
| **Off-site copy** | Not enabled by default (`OFFSITE_CMD`). If enabled, the destination must be in the EU and must delete copies older than 30 days; this record and the DPA are updated before it is enabled |
| **Not confirmed** | Encryption of the database disk itself (hosting layer) |

## Data Protection Impact Assessment (DPIA) Status

Per Article 35, DPIA is required for high-risk processing. Current assessment:

- **Large-scale processing:** Not yet reached threshold (<10,000 subjects)
- **Special category data:** Not intentionally processed
- **Automated decision-making with legal effect:** Not implemented for tickets and applications (decided by people; the service uses no artificial intelligence). One optional feature acts without a person looking at the case: the bait channel (Activity 19), off by default, whose action the Customer configures. The Customer is the controller and decides any appeal; the action affects only the account's participation in that server. Whether it is "similarly significant" under Article 22 depends on the community and is for the Customer to assess; this is not legal advice
- **Systematic monitoring of public areas:** No

**Conclusion:** DPIA not currently mandatory. Will be conducted if platform reaches 10,000+ subjects or introduces high-risk features.

## Data Breach Register

Maintained separately at `legal/breach-register.md`. Format:
- Breach ID
- Date discovered
- Nature and scope
- Authorities notified (date, reference)
- Subjects notified (if applicable)
- Remediation actions

Current entries: None.

## Review Schedule

This ROPA is reviewed:
- Annually (mandatory)
- After any material change in processing
- After any personal data breach
- Upon new sub-processor onboarding

---

**Prepared by:** Stefan Lyubomirov Kostadinov, Managing Director  
**Next review:** 2027-04-22

## Processing Activity 17 — Member Verification (captcha / age gate)

| Field | Value |
|---|---|
| **Purpose** | Prove a joining member is human / meets the operator's account-age rule before roles are granted |
| **Legal basis** | Processed on behalf of the server operator (controller) under Article 28; the operator's basis is typically Article 6(1)(f) (protecting the community from bots) |
| **Data categories** | Discord user ID, verification panel ID, outcome (success/failure), captcha answer text, timestamp. IP is not collected (bot interactions carry none) |
| **Data subjects** | Members joining a customer's Discord server |
| **Recipients** | None outside Supreme Bot systems; the operator sees aggregated daily counts |
| **3rd country transfers** | None (netcup, Germany) |
| **Retention period** | **90 days** (`VERIFICATION_ATTEMPT_RETENTION_DAYS`, nightly retention job); deleted immediately on a data subject request (`/privacy delete`, admin DSR) |
| **Security measures** | Bot-secret-gated ingestion; multi-tenant scoping by server; stored in the EU (netcup, Germany) |

## Processing Activity 18 — Server Season game (levels, sparks, companions, quests, counting, trivia)

| Field | Value |
|---|---|
| **Purpose** | Provide the optional in-server game the operator can enable: member levels/XP earned from activity **events**, a daily reward with streak, a server shop paid with in-game "sparks", collectible companions, cooperative weekly server quests, a counting channel and trivia rounds. Off by default; enabled per server in the dashboard ("Game") |
| **Legal basis** | Processed on behalf of the server operator (controller) under Article 28; the operator's basis is typically Article 6(1)(f) (community engagement) or 6(1)(b) where the game is part of the community's terms. Supreme Bot does not use the data for its own purposes |
| **Data categories** | Discord user ID, server ID; counters (XP, level, season XP, sparks, daily streak, message-event count, voice minutes); one-off reward keys (which poll/giveaway/application/ticket/verification/counting milestone/trivia round already granted XP); shop purchases (item, price in sparks, expiry); caught companions (catalog ID, stage, sparks fed, optional nickname, trained stat levels, battle wins/losses), spawn events and trade offers between two members; battles between two members' companions (both Discord IDs, the two companions, their stats at that moment, the result, the sparks reward, the sparks lost by the loser — 1–3 % of their balance — and the random seed) and a per-member opt-out from battles; quest contributions (amount per member); trivia answers (chosen option, correct/incorrect) and round winners; counting state per server (current number, record, ID of the last member who counted). **No message content is stored or read for XP** — only the fact that a message event occurred. Counting (3.17.0): members count with `/count` or by mentioning the bot with the number in the operator-designated counting channel; ordinary messages are not read |
| **Data subjects** | Members of a customer's Discord server that has the game enabled |
| **Recipients** | Other members of the same server see leaderboards, level-up/quest/trivia announcements, companion catches and battle results by design (in-server visibility, like any Discord activity); the operator sees leaderboards, purchases, quest history and trivia statistics in the dashboard, with members' current Discord display names looked up live per id through the bot (Get Guild Member) and never stored. No third parties. Companion images are static files served from our own frontend |
| **3rd country transfers** | None (netcup, Germany) |
| **Retention period** | While the member is in the server and the game is enabled (`backend/src/jobs/dataRetention.js`); **30 days after the bot is removed** from the server all game rows of that server are purged (nightly retention job); battle records are deleted **30 days** after the battle (cooldowns only need the last 24 hours; the win/loss count stays on the companion); a member's rows are deleted immediately on request (`/privacy delete`, admin DSR) — trivia wins and companion catches are anonymised (user ID removed) rather than deleted so server statistics stay consistent |
| **Security measures** | Bot-secret-gated ingestion; every query scoped by server ID (multi-tenant isolation); conditional updates for all races (catch, purchase, quest completion, trivia win, stat training, battles); battles are simulated on the server with a cryptographically random seed, never one supplied by the client; no gambling or purchasable currency (App Discovery content rules); stored in the EU (netcup, Germany) |

## Processing Activity 19 — Bait channel (anti-spam)

| Field | Value |
|---|---|
| **Purpose** | Protect the customer's server from spam bots and hacked accounts: an account that writes in the operator's bait channel is removed automatically. Optional, off by default, set up by the operator (`/bait` or the dashboard) |
| **Legal basis** | Processed on behalf of the server operator (controller) under Article 28; the operator's basis is typically Article 6(1)(f) (protecting the community from spam). Supreme Bot does not use the data for its own purposes |
| **Data categories** | Discord user ID, tag, avatar and account creation date of the account that writes in the bait channel, posted **only** to the log channel the operator sets; the text of the message is not read (the channel alone decides) and the message is deleted. In our database only a count of caught accounts and the time of the last one, with no personal data. If the operator turns the notice on (off by default), the user ID is used to send that account one direct message before the action |
| **Data subjects** | Accounts that write in a customer's bait channel (members, spam bots, hacked accounts) |
| **Recipients** | The operator, through the log channel it chose in its own Discord server; no one else |
| **3rd country transfers** | USA (Discord Inc.) — the channel, the removal and the log message are on Discord; SCC (TIA transfer 1). Nothing is kept by Supreme Bot |
| **Automated action** | The action the operator chose, applied without human review: softban (ban and immediate unban; Discord deletes the account's messages from the last hour; the default), ban, or a 24-hour timeout. The server owner and members with Administrator, Manage Server, Manage Messages, Timeout Members or Ban Members are excluded: only their message is deleted and noted in the log. The operator decides any appeal; the action affects only participation in that server |
| **Retention period** | Not stored by Supreme Bot. The log message stays in the operator's Discord channel under the operator's control; the count of caught accounts (no personal data) stays with the server's bait settings |
| **Security measures** | Per-server settings behind the bot secret; the direct message is capped at 30 per minute; the bait is switched off if its warning cannot be kept in place |

## Processing Activity 20 — Welcome rules button

| Field | Value |
|---|---|
| **Purpose** | Send the server's rules by direct message to a member who presses "Send me the rules" under the welcome message. The bot sends no direct message when a member joins |
| **Legal basis** | Processed on behalf of the server operator (controller) under Article 28; the operator's basis is typically Article 6(1)(f); the member starts the delivery by pressing the button |
| **Data categories** | Discord user ID, only to deliver the message. **Not stored — held in memory:** a 60-second throttle per member and server (`bot/src/utils/welcomeRules.js`), lost on restart |
| **Data subjects** | Members of a customer's Discord server who press the button |
| **Recipients** | None |
| **3rd country transfers** | USA (Discord Inc.) — delivery of the message; SCC (TIA transfer 1). Nothing is kept by Supreme Bot |
| **Retention period** | None (not stored); the in-memory throttle entry is lost on restart |
| **Security measures** | Button bound to its own server; 60-second throttle; the message is sent only when the operator has turned it on |

## Processing Activity 21 — Server structure backups

| Field | Value |
|---|---|
| **Purpose** | Let the server operator restore the server's structure (roles, categories, channels and their permission overwrites). Optional |
| **Legal basis** | Processed on behalf of the server operator (controller) under Article 28; the operator's basis is typically Article 6(1)(f) |
| **Data categories** | Server name, roles, categories, channels and their role permission overwrites — no messages, members or member roles; the Discord ID of the server owner and of the person who made the copy; for a restore, the Discord ID of the person who started the restore, the servers involved and the result (`BackupRestore`) |
| **Data subjects** | The server owner and the operator staff member who made the copy |
| **Recipients** | The operator who restores it |
| **3rd country transfers** | USA (Discord Inc.) when the structure is read from or restored to the server; SCC (TIA transfer 1). Copies kept by Supreme Bot are stored in the EU (netcup, Germany) |
| **Retention period** | Until the operator deletes the copy (automatic copies rotate); 90 days after the bot is removed from the server, then deleted (`BACKUP_KEEP_AFTER_REMOVAL_DAYS` in `backend/src/lib/backups.js`). The record of a restore: 90 days after it ends (`RESTORE_HISTORY_DAYS`). An erasure request removes the person's identity from the copies and from these records |
| **Security measures** | The copy is encrypted at application level (AES-256-GCM); the server name and the two Discord IDs are stored next to it unencrypted; a copy can be restored into another server only by its recorded owner |

## Processing Activity 22 — Request logs and rate-limit counters

| Field | Value |
|---|---|
| **Purpose** | Security, abuse prevention, fault diagnosis and rate limiting of the dashboard and the API |
| **Legal basis** | Article 6(1)(f) — Legitimate interest (security of the Service) |
| **Data categories** | Request logs written by the web server and the backend: IP address, time, method, path and status of each request (secrets in the query string are masked or left out). The browser (user agent) and the referrer are not recorded. Rate-limit counters kept in Redis, keyed by IP address or user |
| **Data subjects** | Visitors and users of the dashboard and the API |
| **Recipients** | Internal staff with server access; none outside Supreme Bot systems |
| **3rd country transfers** | None (own EU server) |
| **Retention period** | Request logs: until the logs of the service reach 30 MB (3 × 10 MB), then the oldest are overwritten (`docker-compose.yml`, log driver options). Counters: expire at the end of their window in Redis (`backend/src/lib/rateLimitStore.js`); Redis is only a cache and is not written to disk |
| **Security measures** | Access to the server on a need-to-know basis; logs are not shipped to a third party |
---

## Processing Activity 23 — Platform blocks and internal team notes

| Field | Value |
|---|---|
| **Purpose** | Prevent abuse of the Service (platform block) and handle support (internal notes) |
| **Legal basis** | Article 6(1)(f) — Legitimate interest (security, support) |
| **Data categories** | Whether the person is blocked, the date of the block, its end date and its reason; internal notes the platform team writes about the account |
| **Data subjects** | Discord users who used the Service and were blocked, or about whom the team wrote a note |
| **Recipients** | Platform staff with a second factor (`backend/src/middleware/mfa.js`); none outside Supreme Bot systems |
| **3rd country transfers** | None (own EU server) |
| **Retention period** | Block, dates and reason: until the block ends — an expired block is cleared by the nightly job (`backend/src/jobs/dataRetention.js`); a block without an end date has no automatic deletion and stays until the team lifts it. Notes: no automatic deletion — until the team removes them or on an erasure request (`backend/src/lib/dsr.js`). An active block survives an erasure request: the data are still necessary for the purpose they were collected for (Art. 17(1)(a) does not apply) and rest on Art. 6(1)(f). If the person objects (Art. 21(1)), the team assesses the objection individually and erases the block and its reason unless there are overriding legitimate grounds (Art. 17(1)(c)). A blocked person can still use `/privacy info` and `/privacy delete` |
| **Security measures** | Shown only in the admin console, after the second factor, and to the person in their own data export (`backend/src/routes/gdpr.js`); the audit log records that a reason exists, not its text. The reason and the notes are not encrypted at application level; database backups are encrypted and deleted after 30 days |

---

## Processing Activity 24 — Temporary roles

| Field | Value |
|---|---|
| **Purpose** | Remove a Discord role that a server's staff gave for a number of hours, and show how much time is left |
| **Legal basis** | Article 6(1)(f) — Legitimate interest of the Customer (server administration); processed on behalf of the Customer as controller (Article 28). Nothing is stored until someone with the Manage Roles permission gives a temporary role with `/tr` or from the dashboard |
| **Data categories** | Discord user ID, server ID, role ID, end time, Discord ID of the person who gave the role, whether Discord confirmed it, number of removal attempts and a reason code from a fixed list (`TempRole`). No free text. The same record holds an expired role from the server's game shop that the bot could not remove yet (`backend/src/lib/game/shopExpiry.js`); nobody is recorded as the giver |
| **Data subjects** | Discord members who hold a temporary role; the staff member who gave it |
| **Recipients** | Any member of the same server sees a member's temporary roles and their end with `/trleft` (not who gave them); the server's administrators see the list in the dashboard, with who gave each role. The answers to `/tr` and `/trleft` are posted in the channel where the command is used. Role changes are applied through Discord |
| **3rd country transfers** | USA (Discord) — Standard Contractual Clauses |
| **Retention period** | Until the role is removed (`backend/src/lib/tempRoles.js`, checked every minute). If it cannot be removed, 30 days after it was due to end (`backend/src/jobs/dataRetention.js`, step 2в). Deleted at once when the member is kicked, banned or unbanned, the role is deleted or someone removes the role by hand, while the bot is online. After the bot was offline, the next check deletes the records of members whose kick or ban is in the audit log (View Audit Log permission, 45 days) and of present members from whom the role was removed by hand (`bot/src/utils/roleCatchUp.js`); other records are deleted at their end; 30 days after the bot is removed from the server (step 3б). A member who leaves keeps the record until its end, so that the remaining time applies if they rejoin. An erasure request (Article 17) removes the role in Discord and deletes the record; for the person who gave roles, their ID is cleared from the records (`backend/src/lib/dsr.js`). Included in the Article 15 export, without the other person's ID. Giving, changing and removing a temporary role is recorded in the audit log (its own retention applies) |
| **Security measures** | The bot checks the server-wide Manage Roles permission and the role hierarchy live in Discord on every change, for the command and for the dashboard alike; roles with moderation or administrator permissions, managed roles and roles above the bot are refused; every query is scoped by server |

---

## Processing Activity 25 — Polls, giveaways and form limits

| Field | Value |
|---|---|
| **Purpose** | Run the polls and giveaways a server's staff start, and apply the limits the operator sets for a form (cooldown, number of submissions) |
| **Legal basis** | Processed on behalf of the server operator (controller) under Article 28; the operator's basis is typically Article 6(1)(f) |
| **Data categories** | Discord user ID with the chosen option and time (`PollVote`); Discord user ID and time of entry (`GiveawayEntry`) and the winners' IDs in the giveaway; for each form a member sends, Discord user ID with the number of submissions and the time of the last one (`FormCooldown`; kept for every form, used when the operator sets a limit). No free text |
| **Data subjects** | Members of the Customer's Discord server who vote, enter a giveaway or send a form |
| **Recipients** | The Customer's authorized staff; giveaway winners are announced in the server's channel |
| **3rd country transfers** | USA (Discord Inc.) — votes and entries are made through Discord; SCC (TIA transfer 1). Records kept by Supreme Bot are stored in the EU (netcup, Germany) |
| **Retention period** | Until the operator deletes the poll, the giveaway or the form. Purged 30 days after the bot is removed from the server, unless the server still has an active paid plan or free grant, or is within its export window (`backend/src/jobs/dataRetention.js`). On an erasure request the votes, entries and counters are deleted and the person's ID is taken out of the winners (`backend/src/lib/dsr.js`) |
| **Security measures** | Access scoped by server; TLS; encrypted database backups |
