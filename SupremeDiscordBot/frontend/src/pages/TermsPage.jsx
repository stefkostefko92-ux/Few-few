// frontend/src/pages/TermsPage.jsx
import Seo from "../components/Seo";
import { SUPPORT_URL } from "../lib/support";

export default function TermsPage() {
  const COMPANY    = import.meta.env.VITE_COMPANY_NAME || "Carbon Stealth VCC";
  const EMAIL      = import.meta.env.VITE_CONTACT_EMAIL || "info@carbonstealth.eu";
  const COUNTRY    = import.meta.env.VITE_COMPANY_COUNTRY || "Bulgaria";

  return (
    <LegalPage title="Terms of Service" updated="29 December 2026">
      <Seo
        title="Terms of Service — Supreme Bot"
        description="Terms of Service for Supreme Bot, the multi-tenant Discord bot SaaS platform by Carbon Stealth VCC."
        path="/terms"
      />
      <S title="1. Parties and Scope">
        <p>
          These Terms of Service ("Terms") constitute a legally binding agreement between{" "}
          <strong>{COMPANY}</strong> ("we", "us", "our"), a company registered in{" "}
          {COUNTRY} — UIC (ЕИК) 208725180, VAT BG208725180, registered address ul. Samuil 3,
          2670 Bobov dol, Bulgaria, e-mail info@carbonstealth.eu — and you ("User", "you"),
          the individual or legal entity accessing or using the Supreme Bot platform ("Service").
        </p>
        <p>
          By authenticating via Discord OAuth2 or by accessing any part of the Service, you
          confirm that you have read, understood, and agree to be bound by these Terms. If you
          are acting on behalf of an organisation, you represent that you have authority to bind
          that organisation.
        </p>
        <p>
          If you do not agree to these Terms, you must immediately cease using the Service.
        </p>
      </S>

      <S title="2. Eligibility">
        <p>You may use the Service only if:</p>
        <ul>
          <li>You are at least 14 years of age &mdash; the threshold set by Bulgarian law (Personal Data Protection Act), where we are established &mdash; or such higher minimum age as required by Discord&rsquo;s Terms of Service or the law of your jurisdiction;</li>
          <li>You are not prohibited from using the Service under applicable law;</li>
          <li>You have not previously been suspended or removed from the Service; and</li>
          <li>Your use complies with all applicable laws and regulations, including Discord's Terms of Service and Community Guidelines.</li>
        </ul>
        <p>
          Users in the European Economic Area (EEA) below their member state&rsquo;s Article 8 GDPR
          threshold must have parental or guardian consent to use the Service. That threshold is
          16 by default, lowered by some member states to as little as 13; in Bulgaria it is 14.
        </p>
      </S>

      <S title="3. Description of Service">
        <p>
          Supreme Bot is a Software-as-a-Service (SaaS) platform that provides Discord server
          administrators with tools to manage support tickets, application forms, moderation
          workflows, and related bot automations. The Service is provided "as is" and consists of:
        </p>
        <ul>
          <li>A web dashboard for configuration and management;</li>
          <li>A Discord bot that operates within your Discord server(s);</li>
          <li>An API backend processing requests and storing data.</li>
        </ul>
        <p>
          The Free Tier and Premium Tier features are described in the{" "}
          <a href="/#pricing" className="text-cs-cyan hover:underline">pricing section of the home page</a>.
          Feature availability may change with reasonable prior notice.
        </p>
      </S>

      <S title="4. Account and Authentication">
        <p>
          Access to the Service is granted exclusively via Discord OAuth2 authentication. You are
          responsible for:
        </p>
        <ul>
          <li>Maintaining the security and confidentiality of your Discord account;</li>
          <li>All activities that occur under your account or Discord identity;</li>
          <li>Notifying us immediately if you become aware of any unauthorised use.</li>
        </ul>
        <p>
          We are not liable for any loss or damage resulting from your failure to protect your
          Discord credentials. Each Discord account may only be associated with one Supreme Bot account.
        </p>
      </S>

      <S title="5. Subscriptions and Billing">
        <p><strong>5.1 Free Tier.</strong> The Service is available without charge subject to the
        feature limitations described on the Pricing page. No credit card is required for the Free Tier.</p>

        <p><strong>5.2 Paid Subscriptions.</strong> Paid features are available as monthly,
        per-server subscriptions in two tiers: Premium (€4.99/server/month) and White-label
        (€9.99/server/month). The euro prices are indicative. The binding price is the one
        Discord shows at checkout, in your local currency and with VAT; legacy Stripe
        subscriptions keep the price they were bought at. Subscriptions are sold
        exclusively through Discord's Premium Apps store (&quot;Discord checkout&quot;). Discord
        Inc. is the seller of record for these purchases: Discord displays the final price
        including applicable VAT, collects the payment, issues the receipt and handles
        refunds under its own Paid Services Terms and Refund Policy. We do not receive your
        payment details. If you live in the European Economic Area, your contract may be with
        Discord Netherlands BV instead of Discord Inc. Until our Discord store is open, no paid
        plan can be bought. By subscribing, you:</p>
        <ul>
          <li>Enter into the purchase with Discord under Discord's Paid Services Terms, and
          authorise Discord to charge your Discord payment method each month until you cancel;</li>
          <li>Acknowledge that billing continues until you cancel in Discord;</li>
          <li>Accept that prices may change with at least 30 days' prior notice. If you are a
          consumer and do not agree with a price increase, you may cancel free of charge with
          effect from the date the new price would apply — simply cancel in Discord before
          that date.</li>
        </ul>

        <p><strong>5.3 No free trial; no annual plans.</strong> We do not offer free trials,
        annual billing or multi-server bundles. Every server subscribes separately, month by
        month. Card subscriptions purchased before payments moved to Discord (processed by
        Stripe, Inc.) remain valid under the terms in force at the time of purchase until
        cancelled; they are managed from the billing portal on the Premium page and no new
        subscriptions of that kind are sold.</p>

        <p><strong>5.3b Agency plans have ended.</strong> The multi-server &quot;Agency&quot; plans
        ended with version 3.18.0. Each server that held a seat in an active Agency plan when
        the plans ended received the White-label tier free of charge for a transition period
        lasting until the later of the end of the period already paid and at least 30 days
        after the change took effect on our service. The exact end date is shown on the server's
        Premium page and by the bot&apos;s /premium command. After that,
        White-label is bought separately for each server in Discord. Agency subscriptions
        processed by Stripe are set to stop at the end of the current period and are not
        charged again.</p>

        <p><strong>5.3a Confirming an order.</strong> The paid order is placed in Discord's
        checkout, which labels the confirming button with the obligation to pay and the exact
        amount (Article 8(2) of Directive 2011/83/EU). Our dashboard and the bot only open
        Discord's store; nothing on our pages creates a payment obligation.</p>

        <p><strong>5.4 Cancellation.</strong> You may cancel your subscription at any time in
        Discord (User Settings → Subscriptions). Cancellation takes effect at the end of the
        current billing period. You retain Premium access until that date. Legacy card
        subscriptions are cancelled from the billing portal on the Premium page. We do not
        offer pro-rated refunds for partial billing periods unless required by applicable law.</p>

        <p><strong>5.5 Payment Failures.</strong> If Discord cannot collect a renewal payment,
        Discord ends the subscription and the related entitlement; your server is then
        downgraded to the Free Tier and Premium features become unavailable. Data is retained
        for 30 days following downgrade to allow resubscription. For legacy card subscriptions
        we attempt collection according to Stripe's retry schedule before downgrading.</p>

        <p><strong>5.6 Taxes.</strong> Prices include VAT where applicable. For Discord
        purchases, Discord assesses and remits the applicable VAT and shows it on your receipt.
        For legacy card subscriptions, VAT is shown on the Stripe invoice.</p>
      </S>

      <S title="6. Refund Policy">
        <p>
          <strong>Purchases made through Discord (all new subscriptions).</strong> Discord Inc.
          (or, for buyers in the EEA, possibly Discord Netherlands BV) is the seller of record: refund requests are submitted to Discord and decided under
          Discord's Refund Policy and Paid Services Terms. We do not receive or process those
          payments and cannot refund them ourselves. If you are unhappy with the Service,
          contact us first via the Support Server — we will help resolve the issue and, where a
          refund is warranted, support your request to Discord.
        </p>
        <p>
          <strong>Legacy card subscriptions (Stripe).</strong> We offer a <strong>7-day
          money-back guarantee</strong> for the first subscription payment. To request a refund,
          contact us via the Support Server within 7 calendar days of the first successful
          charge. Refunds are processed to the original payment method within 5–10 business
          days. Refunds are not available for subsequent billing periods or for accounts
          terminated for violations of these Terms.
        </p>
        <p>
          <strong>Effect of a refund or chargeback on access.</strong> A full refund or a card
          chargeback ends the subscription immediately: the subscription is cancelled, Premium
          features are switched off at once and no further charges are made. This is different
          from a plain cancellation, which leaves access on until the end of the period you have
          already paid for (see 5.4).
        </p>
        <p>
          <strong>Right of withdrawal (EU/EEA consumers).</strong> If you are a consumer in the
          EU/EEA you have a 14-day right of withdrawal under Directive 2011/83/EU. For purchases
          made through Discord, the contract of sale is with Discord: the information about the
          right of withdrawal, the request for your express consent to immediate performance and
          the handling of any withdrawal are provided by Discord in its checkout and under its
          Paid Services Terms and Refund Policy. Discord&apos;s Paid Services Terms state that
          buyers who live in the European Union lose the statutory right to withdraw when they
          complete the purchase, except as stated in Discord&apos;s Refund Policy. For legacy card subscriptions (Stripe), each paid
          tier is a digital <em>service</em> (not one-off digital content), so Article 16(a)
          applies: the right is lost only once the service has been{" "}
          <strong>fully performed</strong>, and only if, before it began, you gave your{" "}
          <strong>express prior consent</strong> to start immediately and acknowledged that you
          thereby lose the right — which we collected through a separate, unticked checkbox at
          checkout. If you withdraw after the service has begun but before full performance, you
          owe only an amount <strong>proportionate</strong> to what was provided (Article 14(3));
          we refund the rest.
        </p>
        <p>
          To withdraw from a legacy card subscription, email{" "}
          <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a>{" "}
          with an unequivocal statement, or use the model withdrawal form:{" "}
          <em>“I hereby give notice that I withdraw from my contract for the Supreme Bot Premium
          subscription, ordered on [date], account/server [id]. Name, address, date.”</em>
        </p>
      </S>

      <S title="7. Acceptable Use">
        <p>You agree not to use the Service to:</p>
        <ul>
          <li>Violate any applicable local, national, or international law or regulation;</li>
          <li>Violate Discord's Terms of Service or Community Guidelines;</li>
          <li>Harass, abuse, threaten, or discriminate against any person;</li>
          <li>Distribute spam, phishing content, malware, or other harmful code;</li>
          <li>Collect or harvest personal data of other users without their consent;</li>
          <li>Attempt to gain unauthorised access to any part of the Service, other accounts, or infrastructure;</li>
          <li>Use the Service to process or store data for which you do not have legal authority;</li>
          <li>Ask for or collect, through forms, applications or tickets, health data or other special categories of personal data (Article 9 GDPR), payment card or other financial account details, government identity numbers or documents, or passwords and access tokens;</li>
          <li>Circumvent technical measures, including rate limits or access controls;</li>
          <li>Resell, sublicense, or commercially exploit the Service without our written consent;</li>
          <li>Use the Service in any manner that could overload, damage, or impair its operation.</li>
        </ul>
        <p>
          We reserve the right to investigate suspected violations and to suspend or restrict
          access where justified. Any such restriction is applied diligently and proportionately,
          with regard to your legitimate interests, and is subject to the notice-and-appeal process
          described below.
        </p>

        <h3 className="text-sm font-semibold text-cs-text mt-5 mb-2">7.1 Notices and content moderation (Digital Services Act)</h3>
        <p>
          As a hosting service under Regulation (EU) 2022/2065 (the Digital Services Act), we
          operate a notice-and-action mechanism:
        </p>
        <ul>
          <li>
            <strong>Report illegal or infringing content</strong> — anyone may notify us of content
            they consider illegal by emailing{" "}
            <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a>{" "}
            with the location (e.g. a link or transcript reference) and an explanation. We
            acknowledge notices and act in a timely, diligent and non-arbitrary manner.
          </li>
          <li>
            <strong>Statement of reasons</strong> — where we remove or restrict specific content or
            an account because of illegality or a breach of these Terms, we will inform the affected
            user of the decision and the main reasons for it, unless doing so is legally prohibited.
          </li>
          <li>
            <strong>Appeal</strong> — if you believe a moderation decision was wrong, you may
            challenge it within 6 months by replying to our statement of reasons or emailing{" "}
            <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a>.
            Appeals are reviewed by a person (not solely automated means), and we will reverse a
            decision that proves unfounded.
          </li>
          <li>
            <strong>Point of contact</strong> — for users and authorities, our single point of
            contact under Articles 11–12 DSA is{" "}
            <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a>,
            in English or Bulgarian.
          </li>
        </ul>
        <p className="text-xs text-cs-muted">
          As a micro/small enterprise we are exempt from certain DSA obligations (e.g. Articles 15
          and 19 transparency reporting), but the notice-and-action, statement-of-reasons and
          point-of-contact duties above still apply.
        </p>
      </S>

      <S title="8. Data Controller and Data Processing">
        <p>
          As the operator of the Service, we act as a <strong>data controller</strong> for the
          personal data of dashboard users (server administrators). For data entered into your
          Discord server via the bot (e.g., ticket messages, application answers submitted by
          your server members), you act as the data controller and we act as a{" "}
          <strong>data processor</strong> on your behalf.
        </p>
        <p>
          By using the Service, you agree to our{" "}
          <a href="/privacy" className="text-cs-cyan hover:underline">Privacy Policy</a>{" "}
          and{" "}
          <a href="/cookies" className="text-cs-cyan hover:underline">Cookie Policy</a>.
          If you are a data controller processing data of EU/EEA data subjects via our Service,
          you are responsible for ensuring you have a lawful basis for that processing and for
          complying with the GDPR.
        </p>
        <p>
          Our <a href="/dpa" className="text-cs-cyan hover:underline">Data Processing Agreement (DPA)</a>{" "}
          is part of these Terms. It applies whenever we process personal data on your behalf
          (Article 28 GDPR), and you accept it together with these Terms.
        </p>
      </S>

      <S title="9. Intellectual Property">
        <p>
          The Service, including its software, design, text, graphics, and all other content
          (excluding User Content), is owned by or licensed to us and is protected by copyright,
          trade mark, and other intellectual property laws.
        </p>
        <p>
          We grant you a limited, non-exclusive, non-transferable, revocable licence to access
          and use the Service solely for its intended purpose and subject to these Terms.
        </p>
        <p>
          <strong>User Content.</strong> You retain all rights to data you upload, create, or
          configure within the Service ("User Content"). By using the Service, you grant us a
          limited licence to store, process, and display User Content solely as necessary to
          provide the Service.
        </p>
      </S>

      <S title="10. Availability and Modifications">
        <p>
          We strive for high availability but do not guarantee uninterrupted, error-free access.
          The Service is provided on an <em>"as is"</em> and <em>"as available"</em> basis.
        </p>
        <p>
          We may modify, suspend, or discontinue any part of the Service at any time. For
          material changes that adversely affect Free Tier users, we will provide at least
          14 days' notice. For Premium subscribers, we will provide at least 30 days' notice
          of material service changes.
        </p>
        <p>
          Planned maintenance windows will be communicated via the Support Server where practicable.
        </p>
      </S>

      <S title="11. Disclaimer of Warranties">
        <p>
          To the fullest extent permitted by applicable law, the Service is provided without
          warranties of any kind, express or implied, including but not limited to warranties
          of merchantability, fitness for a particular purpose, and non-infringement.
        </p>
        <p>
          We do not warrant that the Service will be uninterrupted, secure, or free of errors,
          that defects will be corrected, or that the Service or the servers are free of viruses
          or harmful components.
        </p>
        <p>
          <strong>Statutory conformity guarantee (digital services).</strong> If you are a
          consumer in the EU/EEA, you benefit from the mandatory conformity regime for digital
          services under Directive (EU) 2019/770 (in Bulgaria: the Act on the Provision of
          Digital Content, Digital Services and Sale of Goods — ЗПЦСЦУПС). For a subscription
          (continuous supply) we are liable for any lack of conformity that occurs or becomes
          apparent throughout the entire supply period. Your remedies, in order: bringing the
          service into conformity; a proportionate price reduction; termination of the contract.
          These rights exist independently of, and are not limited by, our 7-day goodwill
          refund policy above.
        </p>
        <p>
          Nothing in these Terms limits any non-excludable statutory guarantees that apply
          in your jurisdiction.
        </p>
      </S>

      <S title="12. Limitation of Liability">
        <p>
          To the maximum extent permitted by applicable law, we shall not be liable to you for:
        </p>
        <ul>
          <li>Any indirect, incidental, special, consequential, or punitive damages;</li>
          <li>Loss of profits, revenue, data, goodwill, or business opportunities;</li>
          <li>Damages arising from unauthorised access to or alteration of your data;</li>
          <li>Conduct of third parties, including Discord.</li>
        </ul>
        <p>
          Our total cumulative liability to you for all claims arising out of or relating to the
          Service shall not exceed the greater of: (a) the total amount you paid us in the
          12 months immediately preceding the event giving rise to the claim, or (b) EUR 50.
        </p>
        <p>
          Nothing in these Terms excludes or limits our liability for: death or personal injury
          caused by negligence; fraud or fraudulent misrepresentation; or any other liability
          that cannot be excluded or limited under applicable law.
        </p>
      </S>

      <S title="13. Indemnification">
        <p>
          You agree to indemnify, defend, and hold harmless us and our officers, directors,
          employees, and agents from and against any claims, liabilities, damages, losses, and
          expenses (including reasonable legal fees) arising out of or in any way connected with:
          (a) your use of the Service; (b) your violation of these Terms; (c) your violation of
          any third-party rights; or (d) any content you submit or transmit through the Service.
        </p>
      </S>

      <S title="14. Termination">
        <p>
          <strong>By you:</strong> You may stop using the Service at any time. To delete your
          account data, use Privacy settings in the dashboard or <code>/privacy delete</code> in
          Discord, or write to{" "}
          <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a>.
          Stopping use or deleting your account does not cancel a paid subscription: cancel it in
          Discord (User Settings → Subscriptions).
        </p>
        <p>
          <strong>By us:</strong> We may suspend or terminate your access immediately and without
          prior notice if: (a) you breach these Terms; (b) we are required to do so by law; or
          (c) we reasonably believe continued access poses a risk to the Service, other users,
          or third parties.
        </p>
        <p>
          Upon termination, your licence to use the Service ceases immediately. Sections 9, 11,
          12, 13, and 15 survive termination.
        </p>
      </S>

      <S title="15. Governing Law and Dispute Resolution">
        <p>
          These Terms are governed by and construed in accordance with the laws of {COUNTRY},
          without regard to its conflict of law provisions.
        </p>
        <p>
          Any dispute arising out of or in connection with these Terms shall first be attempted
          to be resolved amicably by contacting us. If resolution cannot be reached within
          30 days, disputes shall be subject to the jurisdiction of the courts of{" "}
          {COUNTRY}. <strong>If you are a consumer in the EU/EEA</strong>, this does not limit
          your right to bring proceedings — or to be sued only — in the courts of your country
          of habitual residence (Regulation (EU) 1215/2012), and you always retain the
          protection of the mandatory consumer law provisions of that country (Regulation (EC)
          593/2008, Art. 6).
        </p>
        <p>
          If you are a consumer in the EU, you may also use alternative dispute resolution (ADR).
          The European Commission's Online Dispute Resolution (ODR) platform was discontinued on
          20 July 2025 and is no longer available. Consumers in Bulgaria may contact the
          general and sectoral conciliation commissions of the Commission for Consumer
          Protection (КЗП) — free of charge, details at{" "}
          <a href="https://kzp.bg/" target="_blank" rel="noopener noreferrer"
            className="text-cs-cyan hover:underline">kzp.bg</a>; consumers
          elsewhere in the EU may use the European Consumer Centres Network (ECC-Net) at{" "}
          <a href="https://www.eccnet.eu/" target="_blank" rel="noopener noreferrer"
            className="text-cs-cyan hover:underline">
            eccnet.eu
          </a>.
        </p>
      </S>

      <S title="16. Changes to These Terms">
        <p>
          We may update these Terms at any time. We will notify you of material changes by
          posting a notice on the dashboard or via the Support Server at least 14 days before
          the changes take effect. Continued use after that date constitutes acceptance of the
          revised Terms.
        </p>
        <p>
          If you do not agree to the revised Terms, you must cease using the Service before
          the effective date.
        </p>
      </S>

      <S title="17. Miscellaneous">
        <p>
          <strong>Entire Agreement.</strong> These Terms, together with the EULA, the Data
          Processing Agreement, the Privacy Policy and the Cookie Policy, constitute the entire
          agreement between you and us regarding the Service. On data protection, the Data
          Processing Agreement prevails; on everything else, these Terms prevail.
        </p>
        <p>
          <strong>Discord is not a party.</strong> These Terms are solely between you and us.
          Discord is not a party to them and has no responsibility or liability under them. If
          they conflict with the terms Discord applies to your use of Discord, Discord&apos;s terms
          prevail. Supreme Bot is not affiliated with, endorsed or sponsored by Discord.
        </p>
        <p>
          <strong>Severability.</strong> If any provision is found invalid or unenforceable,
          the remaining provisions continue in full force and effect.
        </p>
        <p>
          <strong>No Waiver.</strong> Our failure to enforce any right or provision does not
          constitute a waiver of that right.
        </p>
        <p>
          <strong>Assignment.</strong> You may not assign or transfer these Terms without our
          prior written consent. We may assign our rights and obligations without restriction.
        </p>
      </S>

      <S title="18. Contact">
        <p>
          For questions, complaints, or requests regarding these Terms, contact us at{" "}
          <a href={`mailto:${EMAIL}`} className="text-cs-cyan hover:underline">{EMAIL}</a>{" "}
          or via our{" "}
          <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer"
            className="text-cs-cyan hover:underline">Support Server</a>.
        </p>
      </S>
    </LegalPage>
  );
}

function LegalPage({ title, updated, children }) {
  return (
    <div className="min-h-screen bg-cs-bg text-cs-text" role="main" id="main-content">
      <div className="max-w-3xl mx-auto px-6 py-16">
        <div className="mb-2">
          <a href="/" className="text-sm text-cs-muted hover:text-cs-text transition-colors">← Back to home</a>
        </div>
        <h1 className="text-3xl font-bold text-cs-text mb-2 mt-4">{title}</h1>
        <p className="text-cs-muted text-sm mb-12">Last updated: {updated}</p>
        <div className="space-y-0">{children}</div>
      </div>
    </div>
  );
}

function S({ title, children }) {
  return (
    <section className="mb-8">
      <h2 className="text-base font-semibold text-cs-text mb-3 mt-6">{title}</h2>
      <div className="text-sm text-cs-muted leading-relaxed space-y-3 [&_ul]:list-disc [&_ul]:list-inside [&_ul]:space-y-1 [&_ul]:my-2 [&_ul]:text-cs-muted">
        {children}
      </div>
    </section>
  );
}
