// frontend/src/pages/EulaPage.jsx
// End User License Agreement — Supreme Bot Discord SaaS Platform
// Covers: SaaS access, bot deployment in Discord, data processing,
// premium features, white-label, API usage, and enforcement.

import Seo from "../components/Seo";
import { SUPPORT_URL, SUPPORT_LABEL } from "../lib/support";

export default function EulaPage() {
  const COMPANY = import.meta.env.VITE_COMPANY_NAME || "Carbon Stealth VCC";
  const EMAIL   = import.meta.env.VITE_CONTACT_EMAIL || "info@carbonstealth.eu";
  const SUPPORT = SUPPORT_URL;
  const COUNTRY = import.meta.env.VITE_COMPANY_COUNTRY || "Bulgaria";

  return (
    <LegalPage title="End User License Agreement (EULA)" updated="29 December 2026">
      <Seo
        title="End User License Agreement — Supreme Bot"
        description="End User License Agreement for Supreme Bot: SaaS access, bot deployment, premium features, white-label terms, and API usage."
        path="/eula"
      />

      <div className="bg-cs-cyan/10 border border-cs-cyan/20 rounded-lg p-4 mb-8 text-sm text-cs-text">
        <strong className="text-cs-text">Important:</strong> This End User License Agreement ("EULA")
        governs your right to access and use the {COMPANY} software platform. Please read it carefully.
        By authenticating via Discord OAuth2, subscribing to any plan, or using any feature of the
        Service, you agree to be legally bound by this EULA. If you do not agree, you must not use
        the Service.
      </div>

      <S title="1. Definitions">
        <p>For the purposes of this EULA, the following terms have the meanings set out below:</p>
        <ul>
          <li><strong className="text-cs-text">"Agreement"</strong> means this End User License Agreement, together with the Terms of Service, Data Processing Agreement, Privacy Policy, and Cookie Policy, all of which are incorporated herein by reference.</li>
          <li><strong className="text-cs-text">"Licensor"</strong> means <strong>{COMPANY}</strong>, registered in {COUNTRY}.</li>
          <li><strong className="text-cs-text">"Licensee"</strong> or <strong>"you"</strong> means the individual or legal entity accessing the Service, including in the capacity of a Discord server administrator.</li>
          <li><strong className="text-cs-text">"Service"</strong> means the {COMPANY} software-as-a-service platform, including the web dashboard, Discord bot, backend API, all associated software, documentation, and content.</li>
          <li><strong className="text-cs-text">"Software"</strong> means the underlying proprietary code, algorithms, database schemas, and infrastructure constituting the Service.</li>
          <li><strong className="text-cs-text">"Discord Server"</strong> means any Discord guild to which you have connected the Service's bot.</li>
          <li><strong className="text-cs-text">"End Users"</strong> means the members of your Discord Server(s) who interact with the bot, including by submitting tickets or applications.</li>
          <li><strong className="text-cs-text">"User Content"</strong> means all data, messages, form answers, configurations, and other content created by you or your End Users through the Service.</li>
          <li><strong className="text-cs-text">"Premium Features"</strong> means features accessible only to Licensees with an active Premium subscription, as described in Section 7.</li>
          <li><strong className="text-cs-text">"Subscription Term"</strong> means the period during which you have an active, paid Premium subscription.</li>
          <li><strong className="text-cs-text">"Free Tier"</strong> means the no-cost access to the Service subject to the limitations described in Section 6.</li>
          <li><strong className="text-cs-text">"White-label Bot"</strong> means the White-label-tier feature permitting a Licensee to operate the bot under a custom Discord application token, name, and avatar.</li>
          <li><strong className="text-cs-text">"API"</strong> means the application programming interface exposed by the backend service.</li>
          <li><strong className="text-cs-text">"Effective Date"</strong> means the date on which you first authenticate via Discord OAuth2 or begin using the Service, whichever is earlier.</li>
        </ul>
      </S>

      <S title="2. Grant of License">
        <p>
          Subject to your compliance with this Agreement and payment of applicable fees,
          the Licensor grants you a <strong>limited, non-exclusive, non-transferable,
          non-sublicensable, revocable licence</strong> to:
        </p>
        <ul>
          <li>Access and use the Service through the web dashboard for the purpose of managing your Discord Server(s);</li>
          <li>Invite and operate the Service's Discord bot within your Discord Server(s);</li>
          <li>Access Premium Features during an active Subscription Term;</li>
          <li>Store User Content within the Service subject to the retention limits applicable to your plan.</li>
        </ul>
        <p>
          This licence is granted solely for your personal or internal business use and does
          not permit commercial redistribution, resale, or white-labelling of the Service
          itself except as expressly set out in Section 8.
        </p>
        <p>
          <strong className="text-cs-text">No ownership transfer.</strong> The licence granted
          hereunder does not constitute a sale or transfer of any intellectual property rights in
          the Software. The Licensor retains all rights not expressly granted.
        </p>
      </S>

      <S title="3. Licence Restrictions">
        <p>You must not, and must not permit any third party to:</p>
        <ul>
          <li>Copy, modify, adapt, translate, reverse-engineer, disassemble, decompile, or attempt to derive the source code of any part of the Software;</li>
          <li>Create derivative works based on the Software or any part thereof;</li>
          <li>Sublicense, sell, resell, transfer, assign, or otherwise dispose of your rights under this Agreement without prior written consent;</li>
          <li>Use the Service to build a competing product or service;</li>
          <li>Use the Service to provide managed services to third parties without the Licensor's written consent;</li>
          <li>Remove, alter, or obscure any copyright, trademark, or other proprietary notices from the Software or its documentation;</li>
          <li>Access the Software by any means other than the interfaces expressly provided (including by scraping, crawling, or automated tools not approved by the Licensor);</li>
          <li>Circumvent or attempt to circumvent any access controls, authentication mechanisms, rate limits, or usage restrictions;</li>
          <li>Use the Service in any manner that violates Discord's Terms of Service, Community Guidelines, or Developer Policy;</li>
          <li>Use the Service to engage in any illegal activity or to facilitate illegal activity by third parties;</li>
          <li>Introduce malware, viruses, Trojan horses, worms, or any other malicious or destructive code into the Service;</li>
          <li>Interfere with or disrupt the integrity or performance of the Service or any related infrastructure;</li>
          <li>Access any component of the Service that you are not authorised to access, including the administrative interface, other users' data, or server-side infrastructure;</li>
          <li>Attempt to probe, scan, or test the vulnerability of the Service without prior written authorisation from the Licensor;</li>
          <li>Use the Service to process data on behalf of third parties as a data processor without entering into a Data Processing Agreement with the Licensor.</li>
        </ul>
      </S>

      <S title="4. Intellectual Property">
        <p>
          <strong className="text-cs-text">4.1 Ownership of Software.</strong>{" "}
          The Service, including all Software, code, algorithms, designs, databases, user interface
          elements, documentation, and all updates and modifications thereto, is and shall remain the
          exclusive intellectual property of the Licensor. The Service is protected by copyright,
          trade secret, and other applicable intellectual property laws.
        </p>
        <p>
          <strong className="text-cs-text">4.2 Trademarks.</strong>{" "}
          "{COMPANY}", the {COMPANY} logo, and all related names, logos, product and service names,
          designs, and slogans are trademarks of the Licensor. You must not use such marks without
          the prior written permission of the Licensor.
        </p>
        <p>
          <strong className="text-cs-text">4.3 User Content Licence.</strong>{" "}
          You retain all right, title, and interest in User Content. By using the Service, you grant
          the Licensor a worldwide, royalty-free, non-exclusive licence to host, store, process,
          display, and transmit User Content solely to the extent necessary to provide the Service.
          This licence terminates upon deletion of the User Content or termination of your account,
          subject to any legal retention obligations.
        </p>
        <p>
          <strong className="text-cs-text">4.4 Feedback.</strong>{" "}
          If you submit suggestions, ideas, enhancement requests, recommendations, or other
          feedback about the Service ("Feedback"), you grant the Licensor a perpetual, irrevocable,
          royalty-free, worldwide licence to use, incorporate, and exploit such Feedback in any
          manner without any obligation to you.
        </p>
        <p>
          <strong className="text-cs-text">4.5 Third-Party Components.</strong>{" "}
          The Service incorporates certain open-source and third-party components, each of which is
          subject to its own licence terms. These licences do not affect your rights under this
          EULA, but you acknowledge that the Licensor has no control over such third-party software.
        </p>
      </S>

      <S title="5. Acceptable Use Policy">
        <p>
          You are responsible for all activity conducted through your account and Discord Server(s).
          You agree to use the Service only for lawful purposes and in accordance with this Agreement.
        </p>
        <p>
          <strong className="text-cs-text">5.1 Prohibited Content.</strong>{" "}
          You must not use the Service to store, transmit, or facilitate:
        </p>
        <ul>
          <li>Content that infringes or misappropriates any third party's intellectual property rights;</li>
          <li>Content that is defamatory, harassing, abusive, threatening, or discriminatory;</li>
          <li>Content that promotes violence, self-harm, or illegal activities;</li>
          <li>Child sexual abuse material or any content that sexually exploits or harms minors;</li>
          <li>Unsolicited commercial communications (spam);</li>
          <li>Content that constitutes illegal surveillance or stalking.</li>
        </ul>
        <p>
          <strong className="text-cs-text">5.2 Security.</strong>{" "}
          You are responsible for maintaining the security of your Discord account credentials and
          any custom bot token you store in the Service. You must notify the Licensor immediately
          upon becoming aware of any unauthorised access to your account or any security vulnerability
          in the Service.
        </p>
        <p>
          <strong className="text-cs-text">5.3 Responsibility for End Users.</strong>{" "}
          If you operate a Discord Server with the Service, you are responsible for ensuring that
          your End Users comply with this Acceptable Use Policy. You must take prompt action to
          remove any content that violates this policy and to prevent repeat violations.
        </p>
        <p>
          <strong className="text-cs-text">5.4 Enforcement.</strong>{" "}
          The Licensor reserves the right, but has no obligation, to monitor your use of the
          Service for compliance with this policy. The Licensor may, at its sole discretion,
          remove User Content and/or suspend or terminate access for violations.
        </p>
      </S>

      <S title="6. Free Tier — Scope and Limitations">
        <p>
          The Free Tier grants access to the Service at no charge, subject to the following
          limitations, which the Licensor may modify with reasonable prior notice:
        </p>
        <div className="overflow-x-auto mt-2">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/10">
                <Th>Feature</Th>
                <Th>Free Tier Limit</Th>
              </tr>
            </thead>
            <tbody className="text-cs-muted">
              <Tr><Td>Ticket panels</Td><Td>1 panel</Td></Tr>
              <Tr><Td>Forms</Td><Td>Up to 2 forms</Td></Tr>
              <Tr><Td>Questions per form</Td><Td>Up to 5 questions</Td></Tr>
              <Tr><Td>Verification panels</Td><Td>1 panel</Td></Tr>
              <Tr><Td>Ticket transcript retention</Td><Td>You choose 7, 14 or 30 days after ticket closure (30 by default), then automatically deleted</Td></Tr>
              <Tr><Td>Round-Robin assignment</Td><Td>Not available</Td></Tr>
              <Tr><Td>White-label bot</Td><Td>Not available</Td></Tr>
              <Tr><Td>CSV / PDF export</Td><Td>Not available</Td></Tr>
              <Tr><Td>Slash commands</Td><Td>Core commands only</Td></Tr>
            </tbody>
          </table>
        </div>
        <p className="mt-3">
          <strong className="text-cs-text">No SLA on Free Tier.</strong> The Licensor makes no
          service level commitments for Free Tier users. The Service may be modified, suspended,
          or discontinued for Free Tier users with 14 days' prior notice.
        </p>
      </S>

      <S title="7. Paid Subscriptions — Rights and Restrictions">
        <p>
          <strong className="text-cs-text">7.1 Paid Tiers.</strong>{" "}
          The Service offers the following paid tiers (monthly billing only, sold through
          Discord's Premium Apps store). The euro prices below are indicative. The binding price
          is the one Discord shows at checkout, in your local currency and with VAT. Legacy
          Stripe subscriptions keep the price they were bought at. Until our Discord store is
          open, no paid plan can be bought:
        </p>
        <ul>
          <li>
            <strong className="text-cs-text">Premium</strong> (€4.99/server/month) —
            in addition to all Free Tier features with the applicable limits removed: up to 50
            panels, forms, and questions per form; HTML ticket transcripts kept for the period you choose
            (90, 180 or 365 days, or no limit); PDF export of individual ticket transcripts; CSV export of all
            tickets and applications; Round-Robin automatic
            ticket assignment; webhook integrations and the public REST API.
          </li>
          <li>
            <strong className="text-cs-text">White-label</strong> (€9.99/server/month) —
            everything in Premium plus the White-label Bot (custom token, name, avatar — subject
            to Section 8).
          </li>
          <li>
            <strong className="text-cs-text">Legacy plans</strong> — annual card
            subscriptions purchased before payments moved to Discord remain valid until
            cancelled under the terms in force at purchase; they are no longer sold. The
            multi-server plans ended with version 3.18.0; servers that held a seat received
            White-label free for a transition period, as described in the Terms of Service
            (Section 5.3b).
          </li>
        </ul>
        <p>
          <strong className="text-cs-text">7.2 Subscription Term and Renewal.</strong>{" "}
          Premium and White-label subscriptions are billed per Discord server, monthly, and
          auto-renew at the end of each billing period unless cancelled. Subscriptions are
          purchased through Discord's Premium Apps store: Discord Inc. is the seller of record,
          collects the payment, assesses VAT, issues the receipt and handles refunds under its
          Paid Services Terms and Refund Policy. If you live in the European Economic Area, your
          contract may be with Discord Netherlands BV instead of Discord Inc. Access is granted when Discord confirms the
          entitlement and ends when the entitlement ends. Legacy card subscriptions are
          processed by Stripe, Inc. and managed from the billing portal.
        </p>
        <p>
          <strong className="text-cs-text">7.3 No Free Trial.</strong>{" "}
          The Service does not offer free trial periods. The Free Tier is available without
          time limit for evaluating the Service.
        </p>
        <p>
          <strong className="text-cs-text">7.4 Price Changes.</strong>{" "}
          The Licensor may change the subscription price with at least 30 days' notice. For
          subscriptions bought through Discord, we choose the price tier; Discord shows the final
          price with VAT and applies a new one under its own terms; you can cancel in Discord before it takes effect. Your
          continued use of the Premium subscription after the effective date of a price change
          constitutes acceptance of the new price.
        </p>
        <p>
          <strong className="text-cs-text">7.5 Downgrade.</strong>{" "}
          Upon cancellation or expiry of a Premium subscription, your Discord server reverts to
          the Free Tier. Premium-only User Content (e.g., a transcript period longer than 30 days)
          is subject to the Free Tier retention policy: a longer period becomes 30 days once the
          30-day export window after the downgrade has passed, and transcripts older than that are
          deleted during the next scheduled cleanup cycle.
        </p>
        <p>
          <strong className="text-cs-text">7.6 Refunds.</strong>{" "}
          Refunds are governed by the Refund Policy in the Terms of Service (section 6).
          Subscriptions bought through Discord are refunded by Discord, the seller of record,
          under its own Refund Policy. The 7-day money-back guarantee applies only to the first
          payment of a legacy card (Stripe) subscription.
        </p>
        <p>
          <strong className="text-cs-text">7.7 Payment Failure.</strong>{" "}
          For subscriptions bought through Discord, Discord collects the payment and handles any
          retry under its Paid Services Terms; when Discord ends the entitlement, access to the
          paid features ends with it and the server reverts to the Free Tier. For legacy Stripe
          subscriptions, Stripe retries according to its standard schedule; if payment cannot be
          collected after the retry period, the subscription is downgraded to the Free Tier
          without further notice.
        </p>
      </S>

      <S title="8. White-Label Bot — Special Terms">
        <p>
          The White-label Bot feature permits Licensees on the White-label tier to operate the Service's bot
          functionality under a custom Discord application. The following special terms apply:
        </p>
        <p>
          <strong className="text-cs-text">8.1 Your Discord Application.</strong>{" "}
          You must create and register your own Discord Application at{" "}
          <a href="https://discord.com/developers" target="_blank" rel="noopener noreferrer"
            className="text-cs-cyan hover:underline">discord.com/developers</a>{" "}
          and supply your bot token to the Service. Your Discord Application is subject to
          Discord's Developer Terms of Service, which you are solely responsible for complying with.
        </p>
        <p>
          <strong className="text-cs-text">8.2 Token Security.</strong>{" "}
          Your custom bot token is encrypted at rest using AES-256-GCM before storage in the
          Service's database. The Licensor takes reasonable measures to protect your token, but
          you remain responsible for the security of your Discord Application and for rotating
          the token if you believe it has been compromised.
        </p>
        <p>
          <strong className="text-cs-text">8.3 Underlying Software.</strong>{" "}
          The White-label Bot is powered by the Licensor's Software running on the Licensor's
          infrastructure. You are purchasing a customised interface, not a separate software licence
          or a copy of the underlying code. All restrictions in Section 3 continue to apply.
        </p>
        <p>
          <strong className="text-cs-text">8.4 Termination.</strong>{" "}
          Upon termination of your White-label subscription (or the end of a free White-label transition period), the White-label Bot will be automatically
          shut down. The Licensor will delete your bot token, together with the bot's name and
          avatar, from its live systems within 30 days after your White-label right ends, or at once
          when you delete your account; encrypted backups containing them are deleted about 30 days
          later. If you remove the token yourself, the token is deleted at once. While that right is
          active, the token is kept even if the bot is removed from your server.
        </p>
        <p>
          <strong className="text-cs-text">8.5 Discord Compliance.</strong>{" "}
          You are solely responsible for ensuring that your White-label Bot and its usage comply
          with Discord's Terms of Service, Monetization Policy, and Developer Policy. The Licensor
          accepts no responsibility for any action taken by Discord against your application.
        </p>
        <p>
          <strong className="text-cs-text">8.6 Service Provider relationship.</strong>{" "}
          Under the Discord Developer Terms of Service you remain the developer of your Discord
          Application and the Licensor acts solely as your <em>Service Provider</em> (Developer
          Terms, Section 12(a)): the Licensor accesses Discord's APIs and API Data with your bot
          token only for you, at your direction, to operate the White-label Bot on your behalf, and
          for no other purpose. By supplying your bot token you instruct the Licensor accordingly
          and agree in writing, as those Terms require, that the Licensor will comply with the
          Developer Terms as if in your place. The Licensor keeps the token encrypted, does not
          permit any other application to use it, stops using it when your subscription or free
          White-label transition period ends, or when you remove the token or delete your account,
          and deletes it as described in Section 8.4. Other API Data of your server is kept and
          deleted as described in Section 8 of the Privacy Policy.
        </p>
      </S>

      <S title="9. Data, Privacy, and Security">
        <p>
          <strong className="text-cs-text">9.1 Controller/Processor Relationship.</strong>{" "}
          In respect of data submitted by your End Users (ticket messages, application form answers,
          Discord user IDs), you act as the data controller and the Licensor acts as data processor.
          The Licensor will process such data only on your behalf and in accordance with the{" "}
          <a href="/dpa" className="text-cs-cyan hover:underline">Data Processing Agreement (DPA)</a>,
          which is part of this Agreement.
        </p>
        <p>
          <strong className="text-cs-text">9.2 Your Obligations as Controller.</strong>{" "}
          You are responsible for: (a) establishing and communicating a lawful basis for processing
          End User data under GDPR Article 6; (b) providing End Users with appropriate privacy
          notices; (c) handling data subject requests from End Users; and (d) ensuring you have
          authority to deploy the bot and collect the data it processes.
        </p>
        <p>
          <strong className="text-cs-text">9.3 Security Measures.</strong>{" "}
          The Licensor implements the following technical and organisational security measures:
        </p>
        <ul>
          <li>AES-256-GCM encryption for sensitive fields (bot tokens) at rest;</li>
          <li>TLS 1.2+ encryption of all data in transit;</li>
          <li>Rate limiting on all API endpoints (global, authentication, and bot-specific);</li>
          <li>HTTP security headers (helmet.js: X-Frame-Options, X-Content-Type-Options, CSP);</li>
          <li>Session cookies with HttpOnly, Secure, and SameSite=Lax attributes;</li>
          <li>Discord OAuth2 token auto-refresh to avoid session expiry;</li>
          <li>Audit logging of all administrative actions;</li>
          <li>Optional error monitoring via Sentry with configurable data scrubbing.</li>
        </ul>
        <p>
          <strong className="text-cs-text">9.4 Breach Notification.</strong>{" "}
          In the event of a personal data breach affecting End User data for which you are the
          controller, the Licensor will notify you without undue delay (Article 33(2) GDPR), and
          in any case within 48 hours of becoming aware.
        </p>
        <p>
          <strong className="text-cs-text">9.5 Data Retention and Deletion.</strong>{" "}
          Retention periods are described in the Privacy Policy. You can delete your account
          from the dashboard (Privacy settings). This erases your identity data, game progress, poll
          votes, giveaway entries and temporary roles, and the custom bot token, name and avatar of
          servers you own; the text of tickets and applications stays with that Discord Server. To
          also erase the text of your own ticket
          messages and application answers, use the second button of <code>/privacy delete</code>{" "}
          in Discord. You can also write to{" "}
          <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a>.
          Billing records are not deleted automatically: we keep them for at least 7 years, as
          accounting law requires. For former Agency plans, the invoices are kept in our Stripe
          account, not in Supreme&apos;s database.
        </p>
      </S>

      <S title="10. Third-Party Services and Integrations">
        <p>
          The Service integrates with the following third-party services. Your use of the Service
          constitutes acknowledgement that these third parties process data in connection with the
          Service:
        </p>
        <ul>
          <li>
            <strong className="text-cs-text">Discord, Inc.</strong> — Authentication (OAuth2),
            bot operation, message delivery. Subject to Discord's Terms of Service and Privacy Policy.
            The Licensor is an independent operator and not affiliated with Discord.
          </li>
          <li>
            <strong className="text-cs-text">Discord, Inc. (Premium Apps)</strong> — Seller of
            record for all subscriptions (for buyers in the EEA possibly Discord Netherlands BV): payment collection, VAT, receipts and refunds under
            Discord's Paid Services Terms. The Licensor receives only entitlement and
            subscription identifiers and status.
          </li>
          <li>
            <strong className="text-cs-text">Stripe, Inc.</strong> — Payment processing for
            legacy card subscriptions only. The Licensor does not store payment card data. Stripe
            is PCI DSS Level 1 certified.
          </li>
          <li>
            <strong className="text-cs-text">Functional Software, Inc. (Sentry)</strong> — Error
            monitoring (optional). Subject to Sentry's Privacy Policy.
          </li>
        </ul>
        <p>
          The current list of sub-processors is in Section 5 of the Privacy Policy.
        </p>
        <p>
          The Licensor is not responsible for the availability, accuracy, or legality of any
          third-party service. Changes to third-party services may affect the functionality of the Service.
        </p>
      </S>

      <S title="11. Service Availability and Support">
        <p>
          <strong className="text-cs-text">11.1 Uptime.</strong>{" "}
          The Licensor will use commercially reasonable efforts to maintain the Service's availability.
          No specific uptime guarantee (SLA) is offered under the Free Tier. Premium subscribers
          may negotiate an SLA by contacting support.
        </p>
        <p>
          <strong className="text-cs-text">11.2 Maintenance.</strong>{" "}
          The Licensor may take the Service offline for scheduled maintenance. Where possible,
          maintenance windows will be announced via the Support Server in advance.
        </p>
        <p>
          <strong className="text-cs-text">11.3 Support.</strong>{" "}
          Community support is available via the{" "}
          <a href={SUPPORT} target="_blank" rel="noopener noreferrer"
            className="text-cs-cyan hover:underline">Support Server</a>.
          Email support is available at{" "}
          <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a>.
          Response times are provided on a best-effort basis and are not guaranteed.
        </p>
        <p>
          <strong className="text-cs-text">11.4 Updates.</strong>{" "}
          The Licensor may update, modify, or add to the Service at any time. Updates may include
          changes to features, APIs, or infrastructure. The Licensor will provide reasonable notice
          of material changes that adversely affect existing functionality.
        </p>
      </S>

      <S title="12. Disclaimer of Warranties">
        <p>
          TO THE FULLEST EXTENT PERMITTED BY APPLICABLE LAW, THE SERVICE IS PROVIDED "AS IS"
          AND "AS AVAILABLE" WITHOUT WARRANTIES OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
          NOT LIMITED TO:
        </p>
        <ul>
          <li>WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, OR NON-INFRINGEMENT;</li>
          <li>ANY WARRANTY THAT THE SERVICE WILL BE UNINTERRUPTED, ERROR-FREE, OR SECURE;</li>
          <li>ANY WARRANTY THAT DEFECTS WILL BE CORRECTED;</li>
          <li>ANY WARRANTY REGARDING THE ACCURACY OR RELIABILITY OF ANY CONTENT;</li>
          <li>ANY WARRANTY REGARDING THIRD-PARTY SERVICES INTEGRATED WITH THE SERVICE.</li>
        </ul>
        <p>
          NOTHING IN THIS AGREEMENT EXCLUDES OR LIMITS ANY NON-EXCLUDABLE STATUTORY GUARANTEES
          THAT APPLY UNDER THE LAWS OF YOUR JURISDICTION.
        </p>
      </S>

      <S title="13. Limitation of Liability">
        <p>
          <strong className="text-cs-text">13.1 Exclusion of Indirect Damages.</strong>{" "}
          TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, THE LICENSOR SHALL NOT BE LIABLE FOR
          ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR PUNITIVE DAMAGES, OR FOR ANY LOSS
          OF PROFITS, REVENUE, DATA, GOODWILL, BUSINESS OPPORTUNITIES, OR ANTICIPATED SAVINGS,
          EVEN IF THE LICENSOR HAS BEEN ADVISED OF THE POSSIBILITY OF SUCH DAMAGES.
        </p>
        <p>
          <strong className="text-cs-text">13.2 Cap on Liability.</strong>{" "}
          THE LICENSOR'S TOTAL CUMULATIVE LIABILITY TO YOU FOR ALL CLAIMS ARISING OUT OF OR
          RELATING TO THIS AGREEMENT SHALL NOT EXCEED THE GREATER OF: (a) THE TOTAL FEES YOU
          PAID TO THE LICENSOR IN THE 12 MONTHS IMMEDIATELY PRECEDING THE EVENT GIVING RISE TO
          THE CLAIM, OR (b) EUR 50.
        </p>
        <p>
          <strong className="text-cs-text">13.3 Exceptions.</strong>{" "}
          Nothing in this EULA excludes or limits the Licensor's liability for:
        </p>
        <ul>
          <li>Death or personal injury caused by the Licensor's negligence;</li>
          <li>Fraud or fraudulent misrepresentation;</li>
          <li>Any liability that cannot be excluded under applicable law.</li>
        </ul>
        <p>
          <strong className="text-cs-text">13.4 Essential Basis.</strong>{" "}
          You acknowledge that the limitations in this Section 13 reflect a reasonable allocation
          of risk and form an essential basis of the bargain between you and the Licensor. Without
          these limitations, the Licensor would not be able to offer the Service at the current price.
        </p>
      </S>

      <S title="14. Indemnification">
        <p>
          You agree to indemnify, defend, and hold harmless the Licensor and its officers,
          directors, employees, contractors, and agents from and against any and all claims,
          liabilities, damages, losses, costs, and expenses (including reasonable legal and
          professional fees) arising out of or in connection with:
        </p>
        <ul>
          <li>Your use or misuse of the Service;</li>
          <li>Your breach of any representation, warranty, or obligation under this Agreement;</li>
          <li>Your violation of any applicable law or regulation;</li>
          <li>Your violation of any third party's rights, including Discord's Terms of Service;</li>
          <li>Any User Content submitted through your account;</li>
          <li>Any claim by an End User arising from your operation of the Service within your Discord Server;</li>
          <li>Your operation of the White-label Bot.</li>
        </ul>
        <p>
          The Licensor reserves the right to assume exclusive control of the defence of any matter
          subject to indemnification by you, at your expense. You agree to cooperate fully in the
          defence of any such matter.
        </p>
      </S>

      <S title="15. Term and Termination">
        <p>
          <strong className="text-cs-text">15.1 Term.</strong>{" "}
          This Agreement is effective from the Effective Date and continues until terminated in
          accordance with this Section.
        </p>
        <p>
          <strong className="text-cs-text">15.2 Termination by You.</strong>{" "}
          You may terminate this Agreement at any time by ceasing to use the Service. To delete
          your account, use the dashboard (Privacy settings) or <code>/privacy delete</code> in
          Discord, as described in Section 9.5; you can also write to{" "}
          <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a>.
          Deleting your account does not cancel a paid subscription: cancel it in Discord (User
          Settings → Subscriptions); cancellation takes effect at the end of the current billing period.
        </p>
        <p>
          <strong className="text-cs-text">15.3 Termination by Licensor.</strong>{" "}
          The Licensor may suspend or terminate your access to the Service immediately and without
          prior notice if:
        </p>
        <ul>
          <li>You breach any provision of this Agreement;</li>
          <li>The Licensor is required to do so by law or a court order;</li>
          <li>You engage in conduct that poses a security risk to the Service or other users;</li>
          <li>Your Discord account is suspended or terminated by Discord;</li>
          <li>The Licensor discontinues the Service.</li>
        </ul>
        <p>
          <strong className="text-cs-text">15.4 Effects of Termination.</strong>{" "}
          Upon termination: (a) all licences granted hereunder cease immediately; (b) you must
          cease all use of the Service; (c) any outstanding payment obligations remain due;
          (d) the User Content of a Discord Server is deleted 30 days after the bot is removed
          from it, unless the server still has an active paid plan or free grant or is within its
          export window; other periods are in Section 8 of the Privacy Policy; (e) billing records are kept as
          described in Section 9.5.
        </p>
        <p>
          <strong className="text-cs-text">15.5 Survival.</strong>{" "}
          Sections 3, 4, 5, 8.4, 8.6, 9, 12, 13, 14, 15.4, 16, 17, and 18 survive termination
          of this Agreement.
        </p>
      </S>

      <S title="16. Export Controls">
        <p>
          The Software may be subject to export control laws and regulations. You agree to
          comply with all applicable export and re-export control laws and regulations, including
          EU dual-use regulations and applicable US Export Administration Regulations.
          You represent and warrant that you are not located in a country subject to a government
          embargo and are not listed on any government list of prohibited or restricted parties.
        </p>
      </S>

      <S title="17. Governing Law and Dispute Resolution">
        <p>
          <strong className="text-cs-text">17.1 Governing Law.</strong>{" "}
          This Agreement is governed by and construed in accordance with the laws of {COUNTRY},
          without regard to its conflict-of-laws provisions. The UN Convention on Contracts for
          the International Sale of Goods does not apply.
        </p>
        <p>
          <strong className="text-cs-text">17.2 Informal Resolution.</strong>{" "}
          Before initiating formal legal proceedings, you agree to contact the Licensor at{" "}
          <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a>{" "}
          and attempt to resolve any dispute informally for at least 30 days.
        </p>
        <p>
          <strong className="text-cs-text">17.3 Jurisdiction.</strong>{" "}
          If informal resolution fails — and subject, for EU/EEA consumers, to your right to
          sue and be sued in the courts of your country of habitual residence (Regulation (EU)
          1215/2012) and to the mandatory consumer protections of that country — disputes shall
          be subject to the jurisdiction
          of the courts of {COUNTRY}. Nothing in this section prevents either party from seeking
          emergency injunctive relief from any competent court.
        </p>
        <p>
          <strong className="text-cs-text">17.4 EU Consumer Rights.</strong>{" "}
          If you are a consumer in the EU, you may refer disputes to an alternative dispute
          resolution (ADR) body. The European Commission's Online Dispute Resolution platform
          was discontinued on 20 July 2025, so it is no longer available. Consumers in Bulgaria
          may contact the conciliation commissions of the Commission for Consumer Protection
          (КЗП), and consumers elsewhere in the EU may use the European Consumer Centres Network
          (ECC-Net) at{" "}
          <a href="https://www.eccnet.eu/" target="_blank" rel="noopener noreferrer"
            className="text-cs-cyan hover:underline">eccnet.eu</a>.
          EU consumer law rights are not affected by this Agreement.
        </p>
      </S>

      <S title="18. General Provisions">
        <p>
          <strong className="text-cs-text">18.1 Entire Agreement.</strong>{" "}
          This EULA, together with the Terms of Service, Data Processing Agreement, Privacy
          Policy, and Cookie Policy,
          constitutes the entire agreement between you and the Licensor regarding the Service
          and supersedes all prior and contemporaneous agreements, representations, and
          understandings.
        </p>
        <p>
          <strong className="text-cs-text">18.2 Amendments.</strong>{" "}
          The Licensor may amend this EULA at any time. Material changes will be notified
          via the dashboard or Support Server at least 14 days before taking effect. Continued
          use of the Service after the effective date constitutes acceptance.
        </p>
        <p>
          <strong className="text-cs-text">18.3 Severability.</strong>{" "}
          If any provision of this Agreement is found invalid, illegal, or unenforceable,
          the remaining provisions shall continue in full force and effect. The invalid provision
          shall be replaced with a valid provision that most closely achieves the original intent.
        </p>
        <p>
          <strong className="text-cs-text">18.4 Waiver.</strong>{" "}
          No waiver by the Licensor of any breach of this Agreement shall be deemed a waiver
          of any subsequent breach. Failure to enforce any right under this Agreement does not
          constitute a waiver of that right.
        </p>
        <p>
          <strong className="text-cs-text">18.5 Assignment.</strong>{" "}
          You may not assign, transfer, or sublicense your rights under this Agreement without
          the Licensor's prior written consent. The Licensor may assign this Agreement in
          connection with a merger, acquisition, or sale of all or substantially all of its assets.
        </p>
        <p>
          <strong className="text-cs-text">18.6 Force Majeure.</strong>{" "}
          The Licensor shall not be liable for any delay or failure to perform resulting from causes
          beyond its reasonable control, including acts of God, war, terrorism, labour disputes,
          government actions, Discord platform outages, or internet infrastructure failures.
        </p>
        <p>
          <strong className="text-cs-text">18.7 No Agency.</strong>{" "}
          Nothing in this Agreement creates a partnership, joint venture, agency, franchise, or
          employment relationship between you and the Licensor.
        </p>
        <p>
          <strong className="text-cs-text">18.8 Notices.</strong>{" "}
          All notices under this Agreement shall be in writing. Notices to the Licensor shall be
          sent to{" "}
          <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a>.
          The Licensor may send notices to you via the dashboard notification system, email
          registered with the Licensor, or the Support Server.
        </p>
        <p>
          <strong className="text-cs-text">18.9 Language.</strong>{" "}
          This Agreement is drafted in English. In the event of any conflict between the English
          version and any translated version, the English version shall prevail.
        </p>
      </S>

      <S title="19. Contact">
        <p>
          For any questions about this EULA, or to report a violation, contact the Licensor:
        </p>
        <ul>
          <li>Email: <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a></li>
          <li>Support Server: <a href={SUPPORT} target="_blank" rel="noopener noreferrer" className="text-cs-cyan hover:underline">{SUPPORT_LABEL}</a></li>
        </ul>
        <p className="mt-4 text-xs text-cs-muted">
          This EULA was last updated on 29 December 2026.
          It covers the {COMPANY} platform as deployed with Node.js, React, Discord.js v14,
          PostgreSQL, Redis, Discord Premium Apps and Stripe (legacy) integrations.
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
function Th({ children }) {
  return <th className="text-left py-2 px-3 text-cs-muted font-semibold border-b border-white/5">{children}</th>;
}
function Td({ children }) {
  return <td className="py-2 px-3 border-b border-white/5 align-top">{children}</td>;
}
function Tr({ children }) {
  return <tr className="hover:bg-white/[0.02] transition-colors">{children}</tr>;
}
