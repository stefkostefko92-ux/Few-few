// frontend/src/pages/PrivacyPage.jsx
import Seo from "../components/Seo";
import { SUPPORT_URL } from "../lib/support";

export default function PrivacyPage() {
  const COMPANY    = import.meta.env.VITE_COMPANY_NAME || "Carbon Stealth VCC";
  const EMAIL      = import.meta.env.VITE_CONTACT_EMAIL || "info@carbonstealth.eu";
  const COUNTRY    = import.meta.env.VITE_COMPANY_COUNTRY || "Bulgaria";

  return (
    <LegalPage title="Privacy Policy" updated="29 December 2026">
      <Seo
        title="Privacy Policy — Supreme Bot"
        description="Privacy Policy for Supreme Bot: what data we process, EU data residency, GDPR rights, subprocessors, and retention periods."
        path="/privacy"
      />

      <div className="bg-cs-cyan/10 border border-cs-cyan/20 rounded-lg p-4 mb-8 text-sm text-cs-text">
        <strong className="text-cs-text">Summary:</strong> We collect only the data necessary to run the
        Service. We do not sell your data. We do not serve ads. We use Discord (including Discord's store for
        subscriptions) and Stripe for legacy subscriptions to provide our features. We do not use artificial intelligence and do not send your content to any model provider. You can request deletion of your data at any time.
      </div>

      <S title="1. Data Controller">
        <p>
          The data controller responsible for your personal data is <strong>{COMPANY}</strong>,
          registered in {COUNTRY}: UIC (ЕИК) 208725180, ul. Samuil 3, 2670 Bobov dol.
        </p>
        <p>
          Contact for data protection matters:{" "}
          <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a>
        </p>
        <p>
          Where we process personal data of your Discord server members on your behalf (e.g.,
          ticket messages, application answers), you are the <strong>data controller</strong> and
          we act as your <strong>data processor</strong> under Article 28 GDPR, on the terms of
          our <a href="/dpa" className="text-cs-cyan hover:underline">Data Processing Agreement (DPA)</a>.
        </p>
      </S>

      <S title="2. What Personal Data We Collect and Why">
        <p>
          We receive this data from Discord, from you and from the operators of the servers you use,
          and from top.gg if you vote for Supreme Bot there. You need to sign in with Discord to use the dashboard; without your Discord identity data we
          cannot give you access to it.
        </p>

        <div className="overflow-x-auto mt-2">
          <table className="w-full min-w-[52rem] text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/10">
                {/* Долна граница за колоната: дълга клетка в „Retention“ иначе смачква
                    категорията до дума на ред (mobile-proof, 3.17.0). */}
                <Th className="min-w-[9rem]">Category</Th>
                <Th>Data collected</Th>
                <Th>Purpose</Th>
                <Th>Legal basis (GDPR Art. 6)</Th>
                <Th>Retention</Th>
              </tr>
            </thead>
            <tbody className="text-cs-muted">
              <Tr>
                <Td>Identity</Td>
                <Td>Discord user ID, username, avatar hash, discriminator, email address</Td>
                <Td>Authenticate you; display your profile in dashboard; contact you about your subscription and service notices</Td>
                <Td>Art. 6(1)(b) — contract performance</Td>
                <Td>Until account deletion</Td>
              </Tr>
              <Tr>
                <Td>Authentication tokens</Td>
                <Td>Discord OAuth2 access token, refresh token, expiry</Td>
                <Td>Fetch your server list; authenticate API calls to Discord on your behalf</Td>
                <Td>Art. 6(1)(b) — contract performance</Td>
                <Td>Token TTL (~7 days), automatically renewed; deleted when you log out and when you delete your account</Td>
              </Tr>
              <Tr>
                <Td>Session data</Td>
                <Td>Session ID (opaque, stored in cookie)</Td>
                <Td>Maintain your login state across page loads</Td>
                <Td>Art. 6(1)(b) — contract performance</Td>
                <Td>7 days (cookie maxAge); cleared on logout</Td>
              </Tr>
              <Tr>
                <Td>Server configuration</Td>
                <Td>Discord guild IDs, guild names, channel IDs, role IDs, panel/form settings</Td>
                <Td>Provide the bot management service</Td>
                <Td>Art. 6(1)(b) — contract performance</Td>
                <Td>Until the operator removes it. After the bot is removed from the server, its settings, panels and forms are purged (section 8); the server record itself (server ID, name, owner's Discord ID and other settings) is kept. Deleting your own account does not delete a server you own, except its custom bot token, name and avatar</Td>
              </Tr>
              <Tr>
                <Td>Round-robin staff list (optional)</Td>
                <Td>If the operator turns on round-robin ticket assignment: the Discord user IDs of the staff members the operator picks (up to 25)</Td>
                <Td>Hand new tickets to the operator's staff in turn</Td>
                <Td>Processed on behalf of the server operator (controller) under Art. 28 — typically Art. 6(1)(f)</Td>
                <Td>Until the operator removes the person from the list. When a person uses <code>/privacy delete</code>, their ID is removed from every server's list. <code>/privacy info</code> and the data export show the lists a person is on. The list is cleared 30 days after the bot is removed from the server, unless the server still has an active paid plan or free grant, or is within its export window</Td>
              </Tr>
              <Tr>
                <Td>Ticket & message data</Td>
                <Td>Discord user IDs of ticket creators, of the staff member assigned and of the person who closed the ticket, message content, attachment URLs; when a ticket is opened from a form, the IDs of the roles the member holds — compared once with the roles the operator set for ticket priority, not stored</Td>
                <Td>Provide ticket system; generate transcripts; if the server operator turns them on for a panel, send the member the ticket is for a direct message when it opens and closes and a rating request — also when staff opened the ticket on the member's behalf. Staff can move an open ticket to another category, and the operator can make it move by itself when it gets a certain priority; roles with access to the new category then see the ticket and its history. The audit log records who moved it, from which category to which and whether the priority caused it</Td>
                <Td>Processed on behalf of the server operator (controller) under Art. 28 — the operator determines the legal basis (typically Art. 6(1)(f))</Td>
                <Td>The server operator chooses the period: 7, 14 or 30 days after the ticket closes on the Free tier (30 by default), and also 90, 180 or 365 days or no limit on a paid plan. After it, the messages, the transcript, the close reason and the feedback comment are deleted; the ticket record itself (its number, the Discord IDs of the person who opened it, the staff member it was assigned to and the person who closed it, the channel, category and support-role IDs, the panel, form and linked application IDs, a channel name set with a rename, status, priority, dates, reopen count, whether staff removed the person who opened it, rating and the transcript link, which no longer opens a transcript) stays until the server's data is purged. If a paid plan ends, a period longer than 30 days becomes 30 days once its 30-day export window has passed. The operator can delete a closed ticket at any time; the bot then also deletes the ticket's channel or thread in Discord (if it cannot, the ticket is still deleted and the operator is asked to delete the channel by hand). Purged 30 days after the bot is removed from the server, unless the server still has an active paid plan or free grant, or is within its export window. Deleted earlier on request (section 7)</Td>
              </Tr>
              <Tr>
                <Td>Polls, giveaways and form limits</Td>
                <Td>Discord user ID with the option you voted for, the giveaways you entered or won, and, for each form you send, how many times and when you last sent it (used for the limits the operator may set)</Td>
                <Td>Run the poll or the giveaway; apply the limit the operator set for the form</Td>
                <Td>Processed on behalf of the server operator (controller) under Art. 28 — typically Art. 6(1)(f)</Td>
                <Td>Until the operator deletes the poll, the giveaway or the form, or 30 days after the bot is removed from the server, unless the server still has an active paid plan or free grant, or is within its export window. Earlier when you use <code>/privacy delete</code></Td>
              </Tr>
              <Tr>
                <Td>Verification attempts</Td>
                <Td>Discord user ID, verification panel, outcome, captcha answer, timestamp</Td>
                <Td>Human/age verification before roles are granted</Td>
                <Td>Processed on behalf of the server operator (controller) under Art. 28 — typically Art. 6(1)(f)</Td>
                <Td>90 days, then deleted automatically; immediately on request</Td>
              </Tr>
              <Tr>
                <Td>Sticky roles (optional, off by default)</Td>
                <Td>Discord user ID, server ID, the role IDs a member held when leaving, timestamp</Td>
                <Td>Give the roles back when the member rejoins the server</Td>
                <Td>Processed on behalf of the server operator (controller) under Art. 28 — typically Art. 6(1)(f)</Td>
                <Td>180 days, or earlier when the roles are restored, the member is kicked, banned or unbanned, the operator turns the feature off, or on an erasure request</Td>
              </Tr>
              <Tr>
                <Td>Temporary roles (only when someone gives you one, or when a role you got for a limited time in the server’s game shop has expired and the bot could not remove it yet)</Td>
                <Td>Discord user ID, server ID, role ID, when the role ends, the Discord ID of the person who gave it, when Discord confirmed the role and, if it could not be removed, a short reason code</Td>
                <Td>Remove the role when its time is up; show how much time is left, to any member of the server with <code>/trleft</code>, whose answer is posted in the channel where it is used, and to the server's administrators in the dashboard</Td>
                <Td>Processed on behalf of the server operator (controller) under Art. 28 — typically Art. 6(1)(f)</Td>
                <Td>Until the role is removed. If the bot cannot remove it, at most 30 days after it was due to end. Earlier if the member is kicked, banned or unbanned, the role is deleted or removed by hand, or on an erasure request</Td>
              </Tr>
              <Tr>
                <Td>Server structure backups (optional)</Td>
                <Td>Server name, roles, categories, channels and their role permission overwrites — no messages, members or member roles; the Discord IDs of the server owner and of the person who made the copy; for a restore, the Discord ID of the person who started it, the servers and the result</Td>
                <Td>Let the server operator restore the server's structure</Td>
                <Td>Processed on behalf of the server operator (controller) under Art. 28 — typically Art. 6(1)(f)</Td>
                <Td>The copy is encrypted (AES-256-GCM); the server name and the two Discord IDs are stored alongside it unencrypted. Until the operator deletes it (automatic copies rotate); 90 days after the bot is removed, then deleted. The record of a restore: 90 days after it ends. An erasure request removes your identity from the copies and from these records</Td>
              </Tr>
              <Tr>
                <Td>Application form answers</Td>
                <Td>Text answers submitted by Discord users in application forms</Td>
                <Td>Provide application management feature</Td>
                <Td>Processed on behalf of the server operator (controller) under Art. 28 — the operator determines the legal basis (typically Art. 6(1)(f))</Td>
                <Td>Encrypted in the database. Until the server operator deletes them, or the server's data is purged 30 days after the bot is removed, unless the server still has an active paid plan or free grant, or is within its export window; replaced with “[erased]” when the applicant uses the second button of <code>/privacy delete</code></Td>
              </Tr>
              <Tr>
                <Td>Welcome rules button (optional)</Td>
                <Td>Discord user ID, used only to deliver the message; nothing is stored (the 60-second limit on the rules button is kept in memory)</Td>
                <Td>Send the server's rules by direct message to a member who presses “Send me the rules” under the welcome</Td>
                <Td>Processed on behalf of the server operator (controller) under Art. 28 — typically Art. 6(1)(f)</Td>
                <Td>Not stored. The bot sends no direct message when a member joins</Td>
              </Tr>
              <Tr>
                <Td>Bait channel (optional, off by default)</Td>
                <Td>Discord user ID, tag, avatar and account creation date of the account that writes in the bait channel. They go only to the log channel the operator sets and are not stored by us; we keep only a count of caught accounts, without personal data. The text of the message is not read. If the operator turns the notice on, the user ID is also used to send that account a direct message before the action</Td>
                <Td>Protect the server from spam bots. Whoever writes in the bait channel is removed automatically, by the action the operator chooses: a softban (ban and immediate unban, which makes Discord delete the account's messages from the last hour; the default), a ban, or a 24-hour timeout. The server owner and members with Administrator, Manage Server, Manage Messages, Timeout Members or Ban Members are not removed: the bot only deletes their message and notes it in the log</Td>
                <Td>Processed on behalf of the server operator (controller) under Art. 28 — the operator determines the legal basis (typically Art. 6(1)(f))</Td>
                <Td>Not stored by us. The log message stays in the operator's Discord channel, under the operator's control</Td>
              </Tr>
              <Tr>
                <Td>Service and action-triggered direct messages</Td>
                <Td>Discord user ID, used only to deliver the message; the content comes from the feature that sends it (ticket, application, form, verification)</Td>
                <Td>Messages that follow an action of the member: a confirmation when they open a ticket or pass verification, a form they start by pressing a button, the decision on an application they submitted, the closing notice and rating request for a ticket they opened. To the people who run the server: a ticket assigned to them, response-time (SLA) alerts, service, billing and security notices, and setup guidance to the owner who has just added the bot when no channel is writable</Td>
                <Td>Member messages: processed on behalf of the server operator (controller) under Art. 28 — typically Art. 6(1)(f). Notices to the people who run the server: Art. 6(1)(b) — contract performance</Td>
                <Td>Not stored by us beyond the ticket or application record the message belongs to. No marketing messages are sent</Td>
              </Tr>
              <Tr>
                <Td>Server activity events (optional, off by default)</Td>
                <Td>Member actions the server operator chooses to log — voice mute/deaf/join, role &amp; nickname changes, timeouts, bans/kicks, channel changes; and, only if the operator enables the <em>Messages</em> category, the text of edited and deleted messages</Td>
                <Td>Server moderation and audit trail, enabled and configured by the server operator</Td>
                <Td>Processed on behalf of the server operator (controller) under Art. 28 — the operator enables the feature and determines the legal basis and member notice</Td>
                <Td>Relayed in real time to the operator's chosen Discord channel only — not stored in our database</Td>
              </Tr>
              <Tr>
                <Td>Server Season game data (optional, off by default)</Td>
                <Td>Discord user ID with per-server counters (XP, level, season XP, sparks, daily streak, message-event count, voice minutes), one-off reward keys, shop purchases, caught companions with their trained stats, trades and battles between members (who fought whom, the result, the reward and the sparks the loser lost), quest contributions, trivia answers and wins, and the counting channel's current number and last counter. <strong>No message content is stored or read to award XP</strong> — only that a message event happened. Members count with the <code>/count</code> command or by mentioning the bot with the number in the counting channel the operator designates; ordinary messages are not read, and the number is not stored beyond the current count</Td>
                <Td>Provide the in-server leveling and collecting game (levels, shop, companions and their battles, server quests, counting, trivia) when the server operator enables it</Td>
                <Td>Processed on behalf of the server operator (controller) under Art. 28 — the operator enables the game and determines the legal basis (typically Art. 6(1)(f))</Td>
                <Td>While the game is enabled in that server; battle records 30 days; purged 30 days after the bot is removed from the server, unless the server still has an active paid plan or free grant, or is within its export window; deleted on your request (<code>/privacy delete</code>) — trivia wins and companion catches are anonymised so server statistics stay consistent</Td>
              </Tr>
              <Tr>
                <Td>Operator integrations (webhooks, public API, exports)</Td>
                <Td>Discord user IDs and ticket data that the server operator sends out or reads: webhook events carry the Discord user IDs of the ticket creator, the assignee and the staff member who closed, reopened or deleted it and, depending on the event, the applicant, reviewer, verified member or giveaway winners, and free text (close reason, review note), which is delivered in clear to the endpoint the operator chose; the public API and the data exports return tickets, applications and member data of that server, including Discord user IDs. The webhook address and its secret are stored encrypted</Td>
                <Td>Let the server operator connect the server to their own tools</Td>
                <Td>Processed on behalf of the server operator (controller) under Art. 28 — the operator decides what is sent and to whom, and determines the legal basis</Td>
                <Td>Until the operator deletes the webhook or the API key; purged 30 days after the bot is removed from the server, unless the server still has an active paid plan or free grant, or is within its export window. The recipients the operator chooses are not our sub-processors, we do not control what they do with the data, and they may be outside the EU/EEA</Td>
              </Tr>
              <Tr>
                <Td>Request logs and rate-limit counters</Td>
                <Td>IP address, time, method, path and status of each request to the dashboard and the API (secrets in the query string are masked or left out). The browser (user agent) and the referrer are not recorded</Td>
                <Td>Security, abuse prevention, fault diagnosis and rate limiting</Td>
                <Td>Art. 6(1)(f) — legitimate interest (security)</Td>
                <Td>Request logs are kept until the logs of the service reach 30 MB (3 × 10 MB), then the oldest are overwritten. Rate-limit counters in Redis expire at the end of their window</Td>
              </Tr>
              <Tr>
                <Td>Billing data</Td>
                <Td>Discord entitlement ID, SKU ID, subscription ID, status and period end; for legacy subscriptions: Stripe customer ID, subscription ID, payment status, invoice amounts</Td>
                <Td>Process payments; manage subscription state; provide invoices</Td>
                <Td>Art. 6(1)(b) — contract; Art. 6(1)(c) — legal obligation (tax records)</Td>
                <Td>Billing records are not deleted automatically: we keep them for at least 7 years, as accounting law requires. For former Agency plans, the invoices are kept in our Stripe account, not in Supreme&apos;s database.</Td>
              </Tr>
              <Tr>
                <Td>Custom bot token</Td>
                <Td>Discord bot token (Premium white-label feature)</Td>
                <Td>Operate your custom branded bot instance</Td>
                <Td>Art. 6(1)(b) — contract performance</Td>
                <Td>Deleted at once when you remove it, and when you delete your account (for servers you own). Otherwise deleted no later than 30 days after the right to the white-label bot ends (our daily job starts on day 28). Removing the bot from the server does not delete it while that right is active, so the bot works again when you add it back. Servers that lost the white-label right (for example former Agency seats) have their custom bot stopped, and the token is deleted 28 days after our job first sees the server without the right, even if the bot has not been removed from the server; for servers that lost the right before version 3.18.0, that clock starts at the first run of the job</Td>
              </Tr>
              <Tr>
                <Td>Audit logs</Td>
                <Td>Action type, actor ID, timestamp, target resource ID, and (for security/abuse events) IP address. If you vote for Supreme Bot on top.gg, top.gg may send us your Discord user ID; we then keep it with the time of the vote</Td>
                <Td>Security audit trail; fraud prevention; compliance</Td>
                <Td>Art. 6(1)(f) — legitimate interest (security)</Td>
                <Td>2 years, including the records of erasure requests; abuse reports: 1 year; records of a data export from the dashboard and of the purge of a removed server&apos;s data: no automatic deletion</Td>
              </Tr>
              <Tr>
                <Td>Platform blocks and team notes</Td>
                <Td>Whether you are blocked from Supreme Bot, the dates and the reason; internal notes our team writes about your account</Td>
                <Td>Prevent abuse; handle support</Td>
                <Td>Art. 6(1)(f) — legitimate interest (security, support)</Td>
                <Td>Block, dates and reason: until the block ends (a block without an end date: until our team lifts it). Notes: until our team removes them or you ask for erasure. A block does not stop <code>/privacy info</code> and <code>/privacy delete</code>. If a block keeps you out of the dashboard, ask for a copy of your data at {EMAIL}</Td>
              </Tr>
              <Tr>
                <Td>Error / diagnostic data</Td>
                <Td>Stack traces, error messages and request metadata — pseudonymised: Discord and server IDs may appear; request bodies, cookies, authentication headers and query strings are removed</Td>
                <Td>Debug and improve the Service (Sentry)</Td>
                <Td>Art. 6(1)(f) — legitimate interest (service quality)</Td>
                <Td>Up to 30 days (Sentry retention)</Td>
              </Tr>
            </tbody>
          </table>
        </div>
      </S>

      <S title="3. Sensitive Data">
        <p>
          We do not intentionally collect special categories of personal data as defined in
          Article 9 GDPR (e.g., health data, racial or ethnic origin, political opinions,
          religious beliefs, sexual orientation). You should not submit such data through the
          Service. If such data is inadvertently submitted (e.g., in a ticket message), it will
          be processed solely to provide the requested service and deleted according to the
          standard retention schedule.
        </p>
      </S>

      <S title="4. How We Store and Protect Your Data">
        <p><strong>4.1 Infrastructure.</strong> Data is stored in PostgreSQL databases and Redis
        cache. All data at rest is stored on servers located within the EU. Daily database backups are
        encrypted (AES-256) and kept for 30 days on our server in the EU. The snapshots taken just
        before each software update and before a backup is restored are encrypted the same way,
        stored in the same place and also deleted after 30 days (see section 8).</p>

        <p><strong>4.1a Redis is only a cache.</strong> Redis keeps forms in progress and
        rate-limit counters as a cache and does not write them to disk. When Redis restarts, forms in
        progress and the counters are lost; users start the form again and the counters start
        from zero. We accept this and do not keep a copy.</p>

        <p><strong>4.2 Encryption.</strong> All data in transit is protected by TLS 1.2+. Custom
        Discord bot tokens and Discord OAuth2 tokens are encrypted at rest using AES-256-GCM
        before storage (see 4.3a).</p>

        <p><strong>4.3 Access control.</strong> Access to production systems is restricted to
        authorised personnel on a need-to-know basis. Administrative actions are logged in the
        audit trail.</p>

        <p><strong>4.3a Text at rest.</strong> Ticket transcripts are encrypted
        with AES-256-GCM before they are stored. Ticket messages (the text, the earlier text of
        edited messages and the attachment links), application answers and review notes, the
        ticket close reason and the feedback comment are encrypted in the database with
        AES-256-GCM too; the key is kept in the server's environment, not in the database. Bot
        tokens, OAuth tokens, webhook addresses and secrets and two-factor secrets are encrypted
        the same way. Notes that our own team writes about a user (admin notes, block reasons)
        and verification answers are not encrypted. The retention rules in section 8 delete the
        text.</p>

        <p><strong>4.3c Transcript links.</strong> A transcript link opens without signing in
        for anyone who has it. The bot posts the link in the archive channel the server operator
        sets. The link expires 30 days after it is created. Server staff get a new link from the
        dashboard when they need one.</p>

        <p><strong>4.3b The bot's working memory.</strong> Like other bots built on the same
        Discord library, the bot keeps recent messages (up to 200 per channel) in memory for the
        channels it can see, and the server members it has seen — the full member list only on
        servers where an administrator has turned on Sticky roles. This memory is never written to
        disk, is cleared when the bot restarts, and is used only for the purposes in section 2: the
        ticket record, the before and after text in a server's activity log, and giving roles back
        to returning members. After the bot has been offline, it reads the join date and current
        roles of members who have a saved or temporary role, and the kicks and bans in the server's
        audit log, to decide whether to give roles back; the join date and the log entries are not
        stored. If our backend is unreachable, the role IDs of members who leave wait in this memory
        until they can be saved.</p>

        <p><strong>4.4 Payment data.</strong> We do not store credit card numbers or payment
        instrument details. Subscriptions are purchased through Discord's store, where Discord
        Inc. collects the payment; we receive only entitlement and subscription identifiers and
        status. Legacy card subscriptions are processed by Stripe, Inc., which is PCI DSS Level 1
        certified.</p>
      </S>

      <S title="5. Third-Party Processors">
        <p>
          We engage the following sub-processors to provide the Service. Each processes data under
          a Data Processing Agreement with appropriate GDPR safeguards. Brevo is in use from the day
          the email key is set (not before version 3.18.0). Emails are sent as plain text and each recipient is marked as not consenting to tracking, so any open and click statistics are anonymised. Where Discord sells a
          subscription as seller of record, it acts as an independent controller under its own
          privacy policy:
        </p>
        <div className="overflow-x-auto mt-2">
          <table className="w-full min-w-[44rem] text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/10">
                <Th>Processor</Th>
                <Th>Purpose</Th>
                <Th>Data transferred</Th>
                <Th>Location</Th>
                <Th>Safeguards</Th>
              </tr>
            </thead>
            <tbody className="text-cs-muted">
              <Tr>
                <Td>netcup GmbH</Td>
                <Td>Infrastructure hosting; database; backups</Td>
                <Td>All platform data (at rest)</Td>
                <Td>Germany (EU)</Td>
                <Td>Within EEA; ISO 27001 certified</Td>
              </Tr>
              <Tr>
                <Td>Discord, Inc.</Td>
                <Td>Authentication; bot operation</Td>
                <Td>User ID, username, OAuth tokens; bot messages</Td>
                <Td>USA</Td>
                <Td>SCC (Standard Contractual Clauses)</Td>
              </Tr>
              <Tr>
                <Td>Discord, Inc. (seller of record; for buyers in the EEA possibly Discord Netherlands BV)</Td>
                <Td>Payment processing for all subscriptions purchased through Discord's Premium Apps store</Td>
                <Td>Discord user ID, entitlement, SKU and subscription identifiers, status, period end</Td>
                <Td>USA</Td>
                <Td>SCC (Standard Contractual Clauses); Discord acts as merchant of record</Td>
              </Tr>
              <Tr>
                <Td>Stripe Payments Europe, Ltd.</Td>
                <Td>Payment processing for legacy card subscriptions only (no new subscriptions)</Td>
                <Td>Email (if provided), billing amounts, subscription metadata</Td>
                <Td>Ireland (EU)</Td>
                <Td>Within EEA; PCI DSS Level 1</Td>
              </Tr>
              <Tr>
                <Td>Brevo (Sendinblue&nbsp;SAS)</Td>
                <Td>Service notices by email (from the day the email key is set)</Td>
                <Td>Email address (the one Discord confirmed), subject and text of the notice</Td>
                <Td>France (EU)</Td>
                <Td>Within EEA; plain-text emails; any open and click statistics are anonymised</Td>
              </Tr>
              <Tr>
                <Td>Functional Software, Inc. (Sentry)</Td>
                <Td>Error monitoring (optional)</Td>
                <Td>Pseudonymised stack traces and request metadata (no request bodies, cookies or authentication headers)</Td>
                <Td>USA/EU</Td>
                <Td>SCC; optional EU region</Td>
              </Tr>
            </tbody>
          </table>
        </div>
        <p className="mt-3">
          <strong>Email is for service notices only.</strong> Once email is switched on, we use the
          confirmed address only to tell you about changes to our sub-processors, security
          incidents that affect your data, and material changes to the Terms, the EULA, the DPA
          and the plans. We send no marketing.
        </p>
        <p className="mt-3">
          <strong>No artificial intelligence.</strong> The Service does not use artificial
          intelligence or machine-learning models and does not send ticket content, messages or any
          other data to a model provider. Before version 3.16.0, Premium servers could turn on an
          automatic first reply written by a language model; when it was on, the reason a member
          typed when opening a ticket (up to 500 characters) was sent to the model provider (USA).
          That feature has been removed together with the settings it stored. To find out whether
          your data was sent and to whom, write to us at {EMAIL}.
        </p>
      </S>

      <S title="6. International Transfers">
        <p>
          Some of our sub-processors (Discord, Sentry) are located in the
          United States. Transfers of personal data to these processors are governed by Standard
          Contractual Clauses (SCCs) approved by the European Commission under Article 46(2)(c)
          GDPR, supplemented by technical and organisational measures assessed in our Transfer
          Impact Assessments.
        </p>
        <p>
          We only transfer the minimum data necessary for each processor to perform its function.
        </p>
      </S>

      <S title="7. Your Rights Under GDPR">
        <p>
          If you are in the EU/EEA/UK, you have the following rights under the GDPR (and where
          applicable, the UK GDPR):
        </p>
        <div className="overflow-x-auto mt-2">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/10">
                <Th>Right</Th>
                <Th>Article</Th>
                <Th>What it means</Th>
              </tr>
            </thead>
            <tbody className="text-cs-muted">
              <Tr>
                <Td>Access</Td>
                <Td>Art. 15</Td>
                <Td>Request a copy of all personal data we hold about you</Td>
              </Tr>
              <Tr>
                <Td>Rectification</Td>
                <Td>Art. 16</Td>
                <Td>Request correction of inaccurate data</Td>
              </Tr>
              <Tr>
                <Td>Erasure ("right to be forgotten")</Td>
                <Td>Art. 17</Td>
                <Td>Request deletion of your data (subject to legal retention obligations)</Td>
              </Tr>
              <Tr>
                <Td>Restriction of processing</Td>
                <Td>Art. 18</Td>
                <Td>Request that we limit processing while a dispute is resolved</Td>
              </Tr>
              <Tr>
                <Td>Data portability</Td>
                <Td>Art. 20</Td>
                <Td>Receive your data in a structured, machine-readable format (JSON)</Td>
              </Tr>
              <Tr>
                <Td>Objection</Td>
                <Td>Art. 21</Td>
                <Td>Object to processing based on legitimate interest</Td>
              </Tr>
              <Tr>
                <Td>Withdraw consent</Td>
                <Td>Art. 7(3)</Td>
                <Td>Where processing is based on consent, withdraw it at any time</Td>
              </Tr>
              <Tr>
                <Td>Automated decisions</Td>
                <Td>Art. 22</Td>
                <Td>Not to be subject to solely automated decisions with legal effects</Td>
              </Tr>
            </tbody>
          </table>
        </div>
        <p className="mt-3">
          To exercise any right, contact us at{" "}
          <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a>.
          We will respond within <strong>30 days</strong> as required by Article 12 GDPR.
          We may need to verify your identity before processing your request.
        </p>
        <p>
          <strong>What deletion (erasure) actually does:</strong> when you delete your account we
          replace your username and avatar with a placeholder and erase your email address,
          sessions, OAuth tokens and two-factor data, and we revoke your API keys. Your Discord user
          ID is not deleted. It remains as a plain number in records that belong to other people or
          that we must keep: your profile record (with the placeholder name), the tickets you opened,
          were assigned or closed, the author field of ticket messages (shown with the placeholder, not your
          username), the applications you submitted or reviewed, server items you created (polls,
          giveaways, scheduled and sticky messages, saved replies, webhooks, knowledge-base articles),
          your revoked API keys, audit log entries, invoice and transaction records (kept for at least
          7 years, as accounting law requires), and as owner ID of the servers you own. Anyone who
          knows your Discord ID can match it to those
          records. Notes our team wrote about you are deleted; if you asked us by email, a reference to
          your request stays, encrypted, in the audit log. If you are blocked from Supreme Bot, we
          keep the block, its dates and its reason until the block ends, to prevent abuse. You can
          object at {EMAIL}. For servers you own, the custom bot token, name and avatar are erased; the
          servers and their data stay with the server. Erasure does not cancel a paid subscription:
          you keep being charged until you cancel it in Discord (User Settings → Subscriptions). To
          cancel a legacy Stripe subscription, sign in and use the Premium page of your server. The
          record of an active subscription stays with the server.
        </p>
        <p>
          <strong>In Discord, without the dashboard:</strong> any user can run{" "}
          <code>/privacy info</code> to see what the bot stores about them and{" "}
          <code>/privacy delete</code> to erase it across every server that uses Supreme Bot. The
          first button removes your identity (profile, author signature on ticket messages,
          sessions, role snapshots, temporary roles (the bot also removes the role itself where it is able to, and tells you if it could not), verification attempts, memberships, poll votes, giveaway entries, form limits, game data, your ID in round-robin staff lists and, for servers you own, the custom bot token, name and avatar),
          revokes your API keys and rebuilds the transcripts without your name. The second button does the same and also replaces
          the text of your ticket messages and your application answers with “[erased]”, and deletes your
          feedback comments, the close reasons of your tickets and the review notes on your
          applications. Your Discord ID remains in the records described above. Billing
          records required by law are kept. Server operators can also delete a closed ticket, with
          its messages, transcript and Discord channel or thread, from the dashboard.
        </p>
        <p>
          You also have the right to lodge a complaint with the supervisory authority in the
          EU member state of your habitual residence, place of work, or the place of the alleged
          infringement. A list of supervisory authorities is available at:{" "}
          <a href="https://edpb.europa.eu/about-edpb/about-edpb/members_en"
            target="_blank" rel="noopener noreferrer"
            className="text-cs-cyan hover:underline">
            edpb.europa.eu
          </a>. In Bulgaria, where we are established, it is the Commission for Personal Data
          Protection (КЗЛД),{" "}
          <a href="https://www.cpdp.bg/" target="_blank" rel="noopener noreferrer"
            className="text-cs-cyan hover:underline">cpdp.bg</a>.
        </p>
      </S>

      <S title="8. Data Retention">
        <p>We retain personal data only as long as necessary for the stated purpose:</p>
        <ul>
          <li><strong>Account data</strong> — Until you request deletion (you can delete your account at any time from the dashboard);</li>
          <li><strong>Discord OAuth2 tokens</strong> — Encrypted at rest; automatically refreshed; expired sessions are cleaned up regularly and deleted when you log out and when you delete your account;</li>
          <li><strong>Ticket transcripts and messages</strong> — The period the server operator chooses: 7, 14 or 30 days after ticket closure on the Free tier (30 by default), and also 90, 180 or 365 days or no limit on a paid plan. After it they are purged together with the close reason and the feedback comment; the ticket record (its number, the Discord IDs of the person who opened it, the staff member it was assigned to and the person who closed it, the channel, category and support-role IDs, the panel, form and linked application IDs, a channel name set with a rename, status, priority, dates, reopen count, whether staff removed the person who opened it, rating and the transcript link, which no longer opens a transcript) stays until the server's data is purged. If a paid plan ends, a period longer than 30 days becomes 30 days once the 30-day export window has passed. The operator can delete a closed ticket at any time, together with its channel or thread in Discord;</li>
          <li><strong>A server's data after the bot is removed</strong> — Tickets and their messages, applications, forms, panels, API keys, webhooks and game data are purged 30 days later, unless the server still has an active paid plan or free grant, or is within its export window. At the same time the custom bot token, name and avatar (if the server has no active white-label right), the round-robin staff list and the welcome texts are cleared. The server record (server ID, name, owner's Discord ID and other settings) is kept, as are audit log entries and billing records for their own periods;</li>
          <li><strong>Custom bot token</strong> — Deleted, together with the bot's name and avatar, no later than 30 days after the right to the white-label bot ends (our daily job starts on day 28). Removing the bot from the server does not delete it while that right is active, so the bot works again when you add it back. Servers that lost the white-label right (for example former Agency seats) have their custom bot stopped, and the token is deleted 28 days after our job first sees the server without the right, even if the bot has not been removed from the server; deleted at once when you remove it or delete your account;</li>
          <li><strong>Database backups</strong> — Daily backups and the snapshots taken before a software update or a restore are encrypted and deleted once they are 30 days old. Deletion runs once a day, so a copy can last about a day longer. Old daily backups are deleted only after a new daily backup has succeeded, so that a failing backup never leaves us without one. Data deleted in the live system (by a retention period or on request) leaves these backups only when they rotate out;</li>
          <li><strong>Server structure backups</strong> — Until deleted by the server operator; 90 days after the bot is removed, then deleted; the record of a restore: 90 days after it ends;</li>
          <li><strong>Polls, giveaways and form limits</strong> — Until the operator deletes the poll, the giveaway or the form, or purged with the server's data (see above); your entries are deleted earlier when you use <code>/privacy delete</code>;</li>
          <li><strong>Verification attempts</strong> — 90 days;</li>
          <li><strong>Sticky-role snapshots</strong> — 180 days, or earlier when restored, on a kick, ban or unban, when the feature is turned off, or on request;</li>
          <li><strong>Temporary roles</strong> — Until the role is removed; earlier on a kick, ban or unban, if the role is deleted or removed by hand, or on request; if the bot cannot remove it, at most 30 days after it was due to end;</li>
          <li><strong>Application data</strong> — Until deleted by the server operator or purged with the server's data (see above); encrypted in the database;</li>
          <li><strong>Server Season game data</strong> — While the game is enabled in the server; purged 30 days after the bot leaves the server, unless the server still has an active paid plan or free grant, or is within its export window; deleted (or anonymised where a record is shared, e.g. a trivia win) on your <code>/privacy delete</code> request;</li>
          <li><strong>Billing records</strong> are not deleted automatically: we keep them for at least 7 years, as accounting law requires. For former Agency plans, the invoices are kept in our Stripe account, not in Supreme&apos;s database.</li>
          <li><strong>Audit logs</strong> — 2 years, including the records of erasure requests; abuse reports: 1 year; records of a data export from the dashboard and of the purge of a removed server&apos;s data: no automatic deletion;</li>
          <li><strong>Platform blocks and team notes</strong> — The block, its dates and its reason: until the block ends (without an end date: until our team lifts it). Notes: until our team removes them or you ask for erasure;</li>
          <li><strong>Request logs</strong> — Until the logs of the service reach 30 MB (3 × 10 MB), then the oldest are overwritten; rate-limit counters in Redis expire at the end of their window;</li>
          <li><strong>Error logs (Sentry)</strong> — 30 days;</li>
          <li><strong>Session cookies</strong> — 7 days from last login.</li>
        </ul>
      </S>

      <S title="9. Children's Privacy">
        <p>
          The Service is not directed at children under 14, or under the higher minimum age set by
          Discord or by the law of your country. We do not knowingly collect personal data from
          children below that age. If we become aware that we have collected data from a child below
          that age, we will delete it promptly. If you believe
          we have collected such data, contact us at{" "}
          <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a>.
        </p>
        <p>
          In the EU, processing of children's data for online services is lawful only where the
          child is at least 16 years of age (or such lower age as set by the member state's law,
          minimum 13), or with parental consent (Article 8 GDPR). In <strong>Bulgaria</strong>,
          where we are established, that age threshold is <strong>14</strong> (Personal Data
          Protection Act): children under 14 require parental consent.
        </p>
      </S>

      <S title="10. Automated Decision-Making and Profiling">
        <p>
          We do not use your personal data for automated decision-making that produces legal
          effects or similarly significantly affects you, as defined in Article 22 GDPR. We do
          not engage in profiling for advertising or marketing purposes.
        </p>
        <p>
          Applications and tickets are always decided by people (server staff). The Service does
          not use artificial intelligence to assess members or their messages.
        </p>
        <p>
          One optional feature acts automatically: the bait channel. If a server operator turns it
          on (it is off by default), an account that writes in that channel is removed at once by
          the action the operator configured, without a person looking at the case. The operator
          is the controller for it and decides any appeal; we act as processor. The action affects
          only that account's participation in that one server. The bot does not read the message,
          and the owner and staff of the server are not removed.
        </p>
      </S>

      <S title="11. Data Breaches">
        <p>
          In the event of a personal data breach that is likely to result in a risk to your
          rights and freedoms, we will notify the relevant supervisory authority within 72 hours
          of becoming aware of the breach, in accordance with Article 33 GDPR. Where the breach
          is likely to result in a high risk to your rights and freedoms, we will also notify
          you directly without undue delay, in accordance with Article 34 GDPR.
        </p>
      </S>

      <S title="12. Cookies">
        <p>
          We use cookies. For full details, see our{" "}
          <a href="/cookies" className="text-cs-cyan hover:underline">Cookie Policy</a>.
          In summary, we use one strictly necessary session cookie and two small settings in your
          browser&apos;s local storage. We do not use advertising
          or tracking cookies.
        </p>
      </S>

      <S title="13. Changes to This Policy">
        <p>
          We may update this Privacy Policy periodically. Material changes that affect your
          rights will be communicated via the dashboard notification or Support Server at least
          14 days before taking effect. The "Last updated" date at the top of this page reflects
          the most recent revision. If you do not agree with a change, you can stop using the
          Service and delete your account before it takes effect.
        </p>
        <p>
          Where required by GDPR, we will obtain fresh consent for any material changes to
          processing based on consent.
        </p>
      </S>

      <S title="14. Contact — Data Protection Matters">
        <p>
          For any questions about this Privacy Policy, to exercise your rights, or to contact
          our Data Protection contact:
        </p>
        <ul>
          <li>Email: <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a></li>
          <li>Support: <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className="text-cs-cyan hover:underline">Support Server</a></li>
        </ul>
        <p>
          We aim to respond to all data subject requests within 30 days. For complex requests,
          we may extend this by a further 2 months and will notify you accordingly.
        </p>
      </S>
    </LegalPage>
  );
}

function LegalPage({ title, updated, children }) {
  return (
    <div className="min-h-screen bg-cs-bg text-cs-text" role="main" id="main-content">
      <div className="max-w-4xl mx-auto px-6 py-16">
        <div className="mb-2">
          <a href="/" className="text-sm text-cs-muted hover:text-cs-text transition-colors">← Back to home</a>
        </div>
        <h1 className="text-3xl font-bold text-cs-text mb-2 mt-4">{title}</h1>
        <p className="text-cs-muted text-sm mb-12">Last updated: {updated}</p>
        <div>{children}</div>
      </div>
    </div>
  );
}

function S({ title, children }) {
  return (
    <section className="mb-10">
      <h2 className="text-base font-semibold text-cs-text mb-3 pb-1 border-b border-white/5">{title}</h2>
      <div className="text-sm text-cs-muted leading-relaxed space-y-3 [&_ul]:list-disc [&_ul]:list-inside [&_ul]:space-y-1 [&_ul]:my-2 [&_ul]:text-cs-muted">
        {children}
      </div>
    </section>
  );
}
function Th({ children, className = "" }) {
  return <th className={`text-left py-2 px-3 text-cs-muted font-semibold border-b border-white/5 ${className}`}>{children}</th>;
}
function Td({ children }) {
  return <td className="py-2 px-3 border-b border-white/5 align-top">{children}</td>;
}
function Tr({ children }) {
  return <tr className="hover:bg-white/[0.02] transition-colors">{children}</tr>;
}
