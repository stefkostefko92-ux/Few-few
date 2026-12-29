# Data Processing Agreement (DPA) — Supreme Bot

- **Version:** 1.8 (29 December 2026). The changes are listed at the end, under “Version history”.
- **Controller:** the person or organisation that accepts the Supreme Bot Terms of Service and adds the bot to a Discord server ("Customer")
- **Processor:** Carbon Stealth VCC, EIK 208725180, VAT BG208725180, ul. Samuil 3, 2670 Bobov dol, Bulgaria ("Supreme Bot")

---

## 1. Subject Matter and Duration

1.1 This DPA governs the processing of personal data by Supreme Bot on behalf of the Customer when the Customer uses the Supreme Bot service. It is part of the Supreme Bot Terms of Service (the "Service Agreement"), and the Customer accepts it together with them.

1.2 This DPA applies from the day the Customer accepts the Service Agreement and for as long as Supreme Bot processes personal data on the Customer's behalf, until the deletion in Section 9 is complete.

## 2. Nature and Purpose of Processing

2.1 **Purpose:** Supreme Bot processes personal data solely to provide the contracted service (Discord server management, ticket systems, application forms, white-label bot functionality, and — where the Customer enables it — the optional in-server "Server Season" game: activity-based levels, sparks, companions, server quests, counting and trivia).

2.2 **Nature:** Collection, storage, organization, retrieval, consultation, disclosure to Customer's authorized staff, erasure.

2.3 **Categories of personal data processed:**
- Discord user IDs (pseudonymous identifiers)
- Discord usernames and avatars (public Discord profile data)
- Ticket and application content (as submitted by end users)
- IP addresses (for rate limiting and security)
- Session identifiers (for authentication)
- Payment metadata (Discord entitlement and subscription IDs; for legacy subscriptions, Stripe customer and subscription IDs)
- Temporary roles that the Customer's staff give (member, role, end time and who gave it)
- Role snapshots, where the Customer turns on Sticky roles (the role IDs a member held when leaving)
- Verification attempts (member, panel, outcome, captcha answer, time)
- Round-robin staff list (Discord user IDs of the staff the Customer picks)
- Poll votes, giveaway entries and giveaway winners, and, for each form a member sends, how many times and when it was last sent
- Server activity events and bait-channel events, where the Customer turns them on (relayed to the Customer's Discord channel, not stored)
- Server structure backups (roles, categories, channels and their role permissions; the Discord IDs of the server owner and of the person who made the copy)
- Data the Customer sends out or reads through webhooks, the public API and exports
- Game progress data, only where the Customer enables the Server Season game (per-member counters such as XP, level, sparks and streak; shop purchases; caught companions with their trained stats, trades and battles between members; quest contributions; trivia answers; the counting channel's current number and last counter). Message content is never stored or read for the game; members count with the `/count` command or by mentioning the bot with the number in the Customer-designated counting channel

2.4 **Categories of data subjects:**
- Customer's Discord server members
- Customer's staff (ticket handlers, reviewers)
- Customer's administrators

2.5 **Retention of ticket content set by the Customer:** the Customer chooses in the dashboard how long closed tickets keep their messages and transcript (7, 14 or 30 days; on a paid plan also 90, 180 or 365 days or no limit) and may delete a closed ticket at any time. At the end of the chosen period Supreme Bot deletes the messages, the transcript, the close reason and the feedback comment. The ticket record remains until the server's data is deleted under Section 9: its number, the Discord IDs of the person who opened it, the assignee and the person who closed it, the channel, category and support-role IDs, the panel, form and linked application IDs, a channel name set with a rename, status, priority, dates, reopen count, whether staff removed the person who opened it, rating and the transcript link, which no longer opens a transcript. If a paid plan ends, a period longer than 30 days becomes 30 days after the export window in Section 9.1.

## 3. Controller and Processor Obligations

3.1 **Customer (Controller) shall:**
- Ensure that Customer has a valid legal basis for processing (Article 6 GDPR)
- Provide appropriate privacy notices to its end users
- Respond to data subject requests directed to Customer
- Not instruct Supreme Bot to process data outside the scope of this DPA
- Not collect through tickets, forms and applications the sensitive data listed in Section 7 of the Service Agreement

3.2 **Supreme Bot (Processor) shall:**
- Process personal data only on documented instructions from Customer, including with regard to transfers of personal data to a third country, unless EU or Member State law to which Supreme Bot is subject requires otherwise. In that case Supreme Bot informs Customer of that legal requirement before processing, unless that law prohibits this on important grounds of public interest. The Service Agreement, this DPA and the settings the Customer chooses in the dashboard and in Discord are those instructions
- Inform Customer immediately if, in its opinion, an instruction infringes the GDPR or other data protection law of the EU or a Member State
- Ensure confidentiality obligations bind all personnel with data access
- Implement appropriate technical and organizational measures (Section 5)
- Assist Customer in fulfilling data subject rights
- Assist Customer in meeting its obligations under Articles 32 to 36 GDPR (security, breach notification, impact assessment and prior consultation), taking into account the nature of the processing and the information available to Supreme Bot
- Make available to Customer the information needed to show compliance with Article 28 GDPR (Section 10)
- Notify Customer of a personal data breach without undue delay, and in any event within 48 hours of becoming aware of it (Section 7)
- Delete or return data upon termination (Section 9)

## 4. Sub-processors

4.1 Customer hereby provides general authorization for Supreme Bot to engage sub-processors subject to the conditions in this Section.

4.2 **Current sub-processors:**

| Sub-processor | Role | Location | Safeguard |
|---|---|---|---|
| netcup GmbH | Infrastructure hosting | Germany (EU) | Within EEA |
| Stripe Payments Europe Ltd | Payment processing for legacy subscriptions only (no new purchases) | Ireland (EU) | Within EEA |
| Discord Inc. | Authentication + bot delivery; seller of record (for buyers in the EEA possibly Discord Netherlands BV) for subscriptions purchased in Discord's Premium Apps store (entitlement/subscription identifiers) | USA | Standard Contractual Clauses |
| Functional Software, Inc. (Sentry) | Error monitoring and performance tracing | USA / EU region | Standard Contractual Clauses |
| Brevo (Sendinblue SAS) — **in use from the day the email key is set (not before 3.18.0); plain-text emails; any open and click statistics are anonymised** | Sending service notices by email (see 4.3): the email address of the server owner confirmed by Discord, subject and text of the notice | France (EU) | Within EEA |

4.3 Supreme Bot will provide 30 days' notice of any intended changes to sub-processors (via email to the Customer's admin contact) and publish an updated list at the Customer's dashboard under Privacy Settings. Brevo (4.2) is used from the day the email key is set on the server, which is not before version 3.18.0 takes effect. Emails are sent as plain text and each recipient is marked as not consenting to tracking, so any open and click statistics are anonymised. Before email is switched on, the operator asks Brevo to disable tracking for the account and checks a test email. The email channel is used only for service notices: changes to sub-processors (this clause), security incidents that affect the Customer's data (clause 7.3 and GDPR Art. 34), and material changes to the Terms, the EULA, this DPA and the plans. It is not used for marketing, and no marketing is sent through it.

4.4 Customer may object to new sub-processors in writing within 14 days of notice. If the objection cannot be resolved, Customer may terminate the Service Agreement.

4.5 Supreme Bot imposes on each sub-processor, by contract, the same data protection obligations as in this DPA. Where a sub-processor fails to meet them, Supreme Bot remains fully liable to Customer for the performance of that sub-processor's obligations.

## 5. Security Measures

5.1 Supreme Bot implements:

- **Encryption at rest:** AES-256-GCM at application level for sensitive fields (custom bot tokens, Discord OAuth tokens, webhook addresses and secrets, two-factor secrets, ticket transcripts, ticket messages, application answers and review notes, ticket close reasons and feedback comments); public API keys are stored only as SHA-256 hashes
- **Encryption in transit:** TLS 1.2+ (TLS 1.3 preferred) for all client-server and inter-service communication
- **Access control:** Role-based access control (RBAC). Dashboard sign-in uses Discord OAuth2, so the Customer's multi-factor authentication is governed by its own Discord account settings and Supreme Bot operates no separate password. Supreme Bot staff access to the admin console additionally requires a TOTP second factor, with fresh re-verification for destructive actions
- **Audit logging:** Audit log of privileged operations, kept for 2 years (exceptions in 9.2)
- **Session security:** HTTP-only secure cookies, SameSite=Lax, automatic token rotation
- **Rate limiting:** Multi-tier rate limits preventing brute-force and DoS attacks
- **Vulnerability management:** Dependency scanning (npm audit), automated security patches monthly
- **Network isolation:** Docker bridge networks, database bound to localhost only, no public ports except HTTPS
- **Backup:** Daily PostgreSQL backups, 30-day retention, encrypted at rest

5.2 Supreme Bot conducts security reviews at least annually.

## 6. Data Subject Rights

6.1 Supreme Bot provides self-service endpoints for data subjects:
- In the dashboard (Privacy settings): Article 15 (access) and Article 20 (portability) through the data export, Article 17 (erasure) through account deletion, Article 7(3) (consent withdrawal)
- Article 15 and 17 in Discord, for any end user, without a dashboard account: `/privacy info` and `/privacy delete` (identity; or, with the second button, also the text of the user's ticket messages and application answers, replaced with "[erased]")

6.2 For requests that cannot be fulfilled through self-service, Supreme Bot responds to Customer-forwarded requests within 30 days (Article 12(3)).

## 7. Personal Data Breach Notification

7.1 Supreme Bot shall notify Customer without undue delay, and in any event within 48 hours of becoming aware of a personal data breach affecting Customer's data.

7.2 Notification shall include:
- Nature of the breach
- Categories and approximate number of data subjects affected
- Likely consequences
- Measures taken or proposed to address the breach

7.3 Notification will be sent to the Customer's registered admin email (service notices only, see 4.3) and posted in the Supreme Bot status page at https://supremebot.carbonstealth.eu/status.

## 8. International Transfers

8.1 The database and its backups are stored in the EU (Germany).

8.2 Where transfers to sub-processors outside the EEA are necessary (Discord, Sentry — both US), Supreme Bot relies on:
- EU Standard Contractual Clauses (Commission Implementing Decision (EU) 2021/914)
- Supplementary technical measures (encryption in transit)

## 9. Return or Deletion

9.1 When the service ends, Supreme Bot returns or deletes, at Customer's choice, the personal data it processes on Customer's behalf. On a paid plan, and for 30 days after the paid period ends, Customer's administrators can download the ticket list and the applications (CSV) and individual ticket transcripts (PDF) from the dashboard. A Customer without this access, for example on the Free tier, can request a copy at info@carbonstealth.eu before the deletion in 9.2.

9.2 Supreme Bot deletes the server's personal data 30 days after the bot is removed from the server, unless the server still has an active paid plan or free grant or is within the export window in 9.1. Server structure backups are deleted 90 days after the bot is removed. What remains:

- The server record: server ID, name, owner's Discord ID and other settings
- Billing records are not deleted automatically: we keep them for at least 7 years, as accounting law requires. For former Agency plans, the invoices are kept in our Stripe account, not in Supreme's database.
- Audit log entries, which contain Discord IDs, for 2 years. Abuse reports are kept for 1 year. Records of a data export from the dashboard and of the deletion of a removed server's data are not deleted automatically
- Records of structure restores (the Discord ID of the person who started the restore, the servers involved and the result), for 90 days after the restore ends
- Encrypted database backups, until they are 30 days old

9.3 Deletion is confirmed in writing on request (info@carbonstealth.eu).

## 10. Audit Rights

10.1 Supreme Bot will provide Customer with:
- Annual third-party security attestation reports (when available)
- Evidence of compliance measures upon reasonable written request
- Cooperation with supervisory authority audits

10.2 Customer, or another auditor mandated by Customer, may conduct an audit, including an inspection, once per year with 30 days' written notice, and also when a supervisory authority requires it. Supreme Bot allows for and contributes to such audits. Costs borne by Customer unless audit reveals material non-compliance.

## 11. Liability and Indemnification

11.1 Liability is governed by the Service Agreement. Nothing in this DPA limits statutory liability under GDPR.

11.2 Each party indemnifies the other for administrative fines, damages, and legal costs arising from its own non-compliance with GDPR.

## 12. Miscellaneous

12.1 This DPA prevails in case of conflict with the Service Agreement on data protection matters.

12.2 Governing law: Republic of Bulgaria. Exclusive jurisdiction: Sofia City Court.

12.3 This DPA may be updated by Supreme Bot with 30 days' notice; the 14-day period in Section 16 of the Terms of Service does not apply to it. Material changes require Customer's written acceptance; until then the previous version applies.

---

**Accepted electronically, together with the Supreme Bot Terms of Service.**

For questions regarding this DPA: **info@carbonstealth.eu**

This document is not a substitute for legal counsel. Customer should have its own legal team review it.

## Version history

- **1.8** (2026-12-29) — The DPA is published on the website and is part of the Terms of Service. More exact text, with no new sub-processor and no new processing: categories of data (2.3), what remains of a ticket (2.5), transfers, assistance and unlawful instructions (3.2), sub-processor obligations (4.5), return of data (9.1), what is deleted and what remains after the bot is removed (9.2), audits (10.2). New for the Customer: sensitive data that must not be collected through tickets and forms (3.1, Terms Section 7). It applies to every Customer who first accepts the Terms of Service while this version is published on the website. For a Customer who accepted an earlier version, the new obligation in 3.1 is a material change: version 1.8 applies to that Customer once 30 days have passed since notice and the Customer has accepted it in writing (12.3). Signing in again is not that acceptance.
- **1.7** (2026-12-24) — Data category: temporary roles. No new sub-processor was added. This text was first published with the number 1.3 by mistake; it is not version 1.3 of 25 November 2026.
- **1.6** (2026-12-17) — Version 3.18.0 of the service: Brevo (Sendinblue SAS, France) is named as a sub-processor for email service notices (4.2), with the notice channel and its limits in 4.3; ticket messages and application answers are encrypted in the database (5.1); data subject self-service points to the dashboard and `/privacy delete` (6.1); the breach notice channel is stated in 7.3. In force from the day 3.18.0 is released; the 30-day notice under 12.3 and 4.3 applies to later changes.
- **1.5** (2026-12-16) — Version 3.17.0 of the service: the counting game no longer reads ordinary messages (members count with a command or by mentioning the bot); the Customer can set the ticket retention period and delete closed tickets (new Section 2.5); end users can also erase the text of their own ticket messages and application answers from Discord (Section 6.1). No new sub-processor and no new category of personal data.
- **1.4** (2026-12-16) — Sub-processor removed: the language-model provider (USA) used for automated first replies. That feature was withdrawn from the service in version 3.16.0 and its stored settings were deleted. No new sub-processor was added. This change only narrows processing and takes effect on publication (Section 12.3). Also corrected: Section 5.1 now describes the staff second factor and the fields encrypted at rest.
- **1.3** (2026-11-25) — Infrastructure hosting sub-processor: netcup GmbH replaces Hetzner Online GmbH.
- **1.2** (2026-10-09) — Game data categories: companion stats and battles between members. No new sub-processor was added.
- **1.1** (2026-09-13) — Sub-processor table: Discord Inc. also acts as seller of record for subscriptions purchased in its Premium Apps store; Stripe limited to legacy subscriptions. No new sub-processor was added.
- **1.0** (2026-04-22) — First version.
