# Personal Data Breach Notification Procedure

**GDPR Articles 33 & 34 compliance document**  
**Controller:** Carbon Stealth VCC (EIK 208725180, VAT BG208725180)  
**Last updated:** 2026-12-17  
**Version:** 1.2 — 3.18.0: the notice to Discord applies at every tier when API Data is affected  
**Owner:** Managing Director (Stefan Lyubomirov Kostadinov, acting as interim DPO)

---

## Purpose

This document defines the operational procedure for detecting, assessing, documenting, and notifying personal data breaches affecting the Supreme Bot platform, in compliance with:

- **GDPR Article 33** — Notification to supervisory authority (within 72 hours)
- **GDPR Article 34** — Communication to data subjects (without undue delay, where high risk)
- **Bulgarian PDPA** — Local data protection act
- **DSA Article 18** — If breach involves illegal content

## Definition of "Personal Data Breach"

Per Article 4(12) GDPR, a personal data breach is "a breach of security leading to the accidental or unlawful destruction, loss, alteration, unauthorized disclosure of, or access to, personal data transmitted, stored or otherwise processed."

Three categories:
1. **Confidentiality breach** — unauthorized disclosure/access (e.g., data leak, unauthorized DB query)
2. **Integrity breach** — unauthorized alteration (e.g., DB corruption, malicious modification)
3. **Availability breach** — accidental loss or destruction (e.g., backup failure + deletion)

## Severity Tiers

### Tier 1 — Critical (notify authority + affected users)
- Mass exfiltration of DB contents
- Compromise of encryption keys
- Unauthorized administrative access persisting >1 hour
- Public exposure of ticket transcripts or application forms
- Compromise of payment-related metadata
- Incident involving >1000 data subjects

### Tier 2 — High (notify authority, assess user notification case-by-case)
- Targeted unauthorized access to specific user accounts
- Session token compromise
- API key leakage
- Breach affecting 100-1000 subjects
- Third-party sub-processor incident (Stripe, Discord, netcup, Sentry)

### Tier 3 — Medium (document, assess case-by-case)
- Temporary DB unavailability (<4 hours)
- Failed login attempts (brute force blocked by rate limiter)
- Single-user credential phishing (user responsibility but logged)

### Tier 4 — Low (document only)
- Access control misconfiguration caught before exploitation
- Minor logging gap detected during audit

## Detection Sources

1. **Automated monitoring** (runs without human action):
   - Sentry error tracking (production errors) — active only when `SENTRY_DSN` is
     configured; unset means this source does not exist
   - VPS monitoring (netcup Server Control Panel)
   - Docker container health checks (`postgres`, `redis`, `backend`, `bot`,
     `frontend` — see `docker-compose.yml`)
   - Automated dependency scanning (Dependabot, `.github/dependabot.yml`)
   - Brute-force lockouts, recorded automatically as audit entries with action
     `SECURITY_BRUTE_FORCE_BLOCK` (`backend/src/lib/bruteForce.js`). One entry per
     lockout episode, not per request — deliberately, so an attacker cannot make us
     write to our own database instead of themselves. Source identifiers are
     truncated (GDPR Recital 30: the scale is visible, the person is not).

2. **Periodic human review** (does NOT happen on its own — someone must run it):
   - Audit log review for anomalies — monthly
   - Brute-force lockout review — weekly. Query: audit entries with action
     `SECURITY_BRUTE_FORCE_BLOCK`; the `metadata` field carries `scope`, `kind`
     (`ip` / `subnet` / `widenet`), truncated `key`, `failures` and `blockMs`.
     Repeated episodes from one source appear as separate entries — a rising count
     is an ongoing campaign, a single entry is a fat-finger.

   > These two were previously listed as "automated monitoring". They are not
   > automated: nothing alerts, nothing runs on a schedule. Listing a manual task as
   > automatic is how a controller ends up believing it has detection it does not
   > have — which is precisely the failure GDPR Article 33's 72-hour clock punishes.
   > (Audit stage 13, 2026-08-12)

3. **User reports:**
   - `info@carbonstealth.eu` (public contact)
   - Bug bounty submissions (not yet formalized)
   - Support tickets with security concern

4. **Third-party notifications:**
   - Sub-processor breach notifications (contractual obligation per DPA)
   - Vulnerability disclosures (GitHub security advisories for dependencies)
   - CVE alerts (automated dependency scanning)

## Response Procedure

### Phase 1 — Detection and Initial Assessment (0-4 hours)

1. **Acknowledge and triage**
   - Assign unique Breach ID (format: `BREACH-YYYYMMDD-NNN`)
   - Document detection time, source, initial symptoms
   - Classify severity tier (preliminary)

2. **Contain**
   - If active exploitation: revoke compromised credentials, disable affected endpoints, block attacker IP
   - If data exposure: take affected resource offline if possible without worsening impact
   - Preserve evidence: snapshot DB state, export relevant logs to secure storage

3. **Assemble response team**
   - Tier 1/2: Managing Director + technical lead (self if solo) + external legal counsel on standby
   - Tier 3/4: Managing Director documents; no external involvement, except the notice to Discord (Phase 3, step 4) whenever API Data is affected

### Phase 2 — Investigation (4-48 hours)

1. **Scope assessment**
   - How many data subjects affected?
   - What categories of personal data?
   - Timeline of exposure (when did it start, when was it stopped)
   - Attack vector and root cause
   - Evidence of actual data exfiltration vs. potential access only

2. **Risk assessment for data subjects (Article 34 threshold)**
   - Likelihood of identity theft, fraud, financial loss
   - Likelihood of reputational damage, discrimination
   - Likelihood of physical harm (unusual for SaaS but possible for doxxing)

### Phase 3 — Notification (within 72 hours of awareness)

1. **Supervisory authority notification (Article 33) — MANDATORY for Tier 1 and Tier 2**
   - **Authority:** Commission for Personal Data Protection (CPDP) Bulgaria
   - **Portal:** https://www.cpdp.bg/
   - **Email:** kzld@cpdp.bg
   - **Deadline:** 72 hours from awareness
   - **If deadline missed:** Include justification for delay in the notification

2. **Affected data subjects notification (Article 34) — Required if HIGH RISK to rights and freedoms**
   - Email — manually from info@carbonstealth.eu to known addresses; once the email key is set (Brevo in use), also POST /api/admin/notices (owners only)
   - Via in-app banner in dashboard
   - Via status page post at https://supremebot.carbonstealth.eu/status
   - Discord DM — not available since 3.18.0 (K11); use the dashboard banner, status page and Support Server

3. **Customer DPA notification — Required for all breaches affecting Customer data**
   - Email to the registered admin e-mail of the Customer (DPA 7.3) within 48 hours; service notices only, no marketing
   - Per DPA Section 7 obligations

4. **Discord notification — Required for any incident involving API Data, at every tier (Discord Developer Terms §5(c), verified 2026-09-13)**
   - Applies at every tier, including Tier 3/4: severity does not decide it; the only question is whether API Data (user IDs, message content, guild data) was affected
   - Discord requires developers to "promptly notify us and provide us with requested information about any incidents of unauthorized access or use of any API Data or any incidents that are reasonably likely to compromise the security, confidentiality, or integrity of your systems"
   - Channel: Discord Developer Support (https://dis.gd/contact → Developer Support), from the Team owner account; reference the Application ID
   - Content: what API Data was affected (user IDs, message content, guild data), when, remediation started, contact person
   - Keep Discord updated during remediation ("keeping us regularly updated") and preserve the correspondence in the breach register
   - Runs in parallel with the CPDP clock — do not wait for the authority filing

### Phase 4 — Remediation and Follow-up (48+ hours)

1. **Root cause remediation**
   - Patch vulnerability
   - Revoke and rotate affected credentials
   - Deploy additional security controls (rate limits, WAF rules)
   - Update monitoring to detect similar patterns

2. **Documentation**
   - Complete Breach Register entry (see template below)
   - Internal retrospective within 7 days
   - If applicable, update security practices documentation

3. **Supervisory authority follow-up**
   - Provide additional information as requested
   - File closing report once remediation complete

## Template — Notification to Supervisory Authority

**Subject:** Personal Data Breach Notification — Carbon Stealth VCC — [BREACH-ID]

**Controller identification:**
- Legal name: Carbon Stealth VCC
- Registration: EIK 208725180, VAT BG208725180
- Address: ul. Samuil 3, Bobov Dol, Kyustendil Province, Bulgaria
- Contact: [Stefan Lyubomirov Kostadinov, info@carbonstealth.eu, +359 XX XXX XXXX]

**Breach details:**
- Date/time of breach: [ISO 8601 timestamp]
- Date/time discovered: [ISO 8601 timestamp]
- Nature: [Confidentiality / Integrity / Availability]
- Description: [Factual summary — what happened, how]

**Scope:**
- Categories of data subjects: [users / customers / ticket participants / applicants]
- Approximate number of subjects affected: [number]
- Categories of personal data: [list]
- Approximate number of records affected: [number]

**Likely consequences:**
[Assessment of possible impact on rights and freedoms of data subjects]

**Measures taken or proposed:**
- Containment: [actions taken]
- Mitigation: [actions planned]
- Communication to subjects: [yes/no, with justification]

**DPO contact:** info@carbonstealth.eu (interim — DPO not formally appointed per Article 37 thresholds)

## Template — Notification to Data Subjects

**Subject:** Important Security Notice — Supreme Bot

Dear [User],

On [date], we detected a security incident that may have affected your account data on Supreme Bot.

**What happened:** [Plain-language description — avoid jargon]

**What information was involved:** [Specific data categories]

**What we have done:** [Containment and remediation actions]

**What you should do:**
- [Specific recommendations: change Discord password, enable MFA, review recent logins, etc.]

**For more information:**
- Detailed technical post: https://supremebot.carbonstealth.eu/status
- Contact: info@carbonstealth.eu
- To request deletion of your data: https://supremebot.carbonstealth.eu/dashboard/privacy-settings

We sincerely apologize for this incident and are taking steps to prevent recurrence.

— Stefan Kostadinov, Managing Director, Carbon Stealth VCC

## Breach Register (Active Log)

Kept at `legal/breach-register.md`. Required fields per entry:

- Breach ID
- Detection date/time
- Severity tier
- Categories of data affected
- Number of subjects affected
- Root cause
- Containment actions
- Authority notification date and reference
- Subject notification date (if applicable)
- Remediation status
- Lessons learned

**Current entries:** None (as of 2026-04-22)

## Authority Contacts

### Bulgaria (Lead Authority — Controller's main establishment)
- **Commission for Personal Data Protection (CPDP)**
- Website: https://www.cpdp.bg/
- Email: kzld@cpdp.bg
- Phone: +359 2 91 53 518
- Address: 2 Prof. Tsvetan Lazarov Blvd, Sofia 1592, Bulgaria

### Italy (Representative — for Italian data subjects if Customer-specific)
- **Garante per la protezione dei dati personali**
- Website: https://www.gpdp.it/
- Email: protocollo@gpdp.it

### Other EU Member States
- EDPB portal for cross-border cases: https://edpb.europa.eu/about-edpb/about-edpb/members_en

## Insurance

**Recommended:** Cyber liability insurance should be acquired before commercial launch.
Coverage should include:
- Breach response costs (forensics, notification, credit monitoring)
- Regulatory fines (where insurable by local law)
- Third-party liability (customer lawsuits)
- Business interruption

**Indicative market:** AXA, Hiscox, Munich Re, Chubb — EU SaaS policies start ~€1500/year for small platforms.

**Status:** Not yet acquired. Required before commercial launch.

## Review

This procedure is reviewed:
- Annually (mandatory)
- After any Tier 1 or Tier 2 breach
- After material changes to platform architecture
- Upon advice from legal counsel

**Next review:** 2027-04-22
