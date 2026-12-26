// Съдържанието на страниците по намерение (tools/site_pages.mjs ги генерира в server/<slug>.html).
// Правила: само проверими твърдения; за конкурентите — източник и дата; където губим — казваме го;
// без „най-добрият“. Числата от тестовете са от /how-we-measure (27.10.2026 и 6.11.2026). Магазинът — 29.11.2026.
const STORE_DATE = "29 November 2026";
const LAB = "/how-we-measure";

export const PAGES = [
  // ---------------------------------------------------------------- permissions
  {
    slug: "permissions", medium: "permissions", crumb: "Permissions", published: "2026-11-30", modified: "2026-12-01",
    title: "Why Supreme AdBlock asks for its permissions",
    desc: "What each Chrome permission of Supreme AdBlock is for, what the extension never does with it, and how to check it yourself. Free, no account.",
    keywords: ["ad blocker permissions", "read and change all your data on all websites", "is Supreme AdBlock safe", "Chrome extension permissions explained", "privacy ad blocker", "Supreme AdBlock", "Carbon Stealth"],
    h1: "Why it asks to read and change data on all websites",
    lead: "An ad blocker has to see a page to remove its ads, so Chrome warns that it can <b>read and change all your data on all websites</b>. Here is what each permission is for, and what Supreme AdBlock never does with it.",
    where: "The list below is the extension's manifest, word for word. The code in the package is not minified or obfuscated, so anyone can check it.",
    sections: [
      { id: "list", h2: "Every permission, and what it is for", html: `
<div class="tbl"><table>
<caption>The permissions in manifest.json of Supreme AdBlock 6.2.0</caption>
<thead><tr><th scope="col">Permission</th><th scope="col">What it is for</th></tr></thead>
<tbody>
<tr><th scope="row">Access to all sites</th><td>Ads and trackers appear on every site, so the extension needs to act on every site: hide ad boxes, answer cookie banners, remove YouTube ads from the player's data. Chrome shows this as “Read and change all your data on all websites”.</td></tr>
<tr><th scope="row">declarativeNetRequest</th><td>Blocks requests to ad and tracker servers with rules the browser applies itself. The extension does not see your requests to do it.</td></tr>
<tr><th scope="row">declarativeNetRequestFeedback</th><td>Lets the extension count what its rules blocked on a page, for the number on the icon, “Blocked on this page” and “Who we stopped”. Counts only, kept on your device.</td></tr>
<tr><th scope="row">scripting</th><td>Starts the extension's own page scripts (element hiding, cookie banners, YouTube, the picker) on the sites and at the protection level you chose.</td></tr>
<tr><th scope="row">storage</th><td>Keeps your settings, your allowed sites and the counters on your device (and in your own browser account, only if you turn sync on).</td></tr>
<tr><th scope="row">alarms</th><td>Timers: the filter update about twice a day, the end of a pause or of a site you allowed for one hour.</td></tr>
<tr><th scope="row">contextMenus</th><td>The two right-click items: block an element on the page, or zap it once.</td></tr>
</tbody></table></div>` },
      { id: "never", h2: "What it never does", html: `
<ul class="dots">
<li><b>No browsing history.</b> It does not record the pages you visit. Counters are numbers, with no list of sites.</li>
<li><b>No analytics and no account.</b> There is nothing to sign in to, and no usage data is sent to us or to anyone else.</li>
<li><b>No downloaded code.</b> The only automatic request to us is a filter update about twice a day: signed data (domain names and CSS selectors), never code. Every piece of code ships inside the extension and is reviewed by the store.</li>
<li><b>No selling, no ads of its own.</b> There is no “acceptable ads” programme and no paid tier.</li>
</ul>
<p>The full list of what is kept and every network request the extension makes is in the <a href="/privacy">privacy policy</a>.</p>` },
      { id: "check", h2: "Check it yourself", html: `
<ol class="steps">
<li>Open <code>chrome://extensions</code>, choose <b>Details</b> under Supreme AdBlock and read <b>Permissions</b> and <b>Site access</b>.</li>
<li>Switch on <b>Developer mode</b>, click <b>service worker</b> under the extension and open the <b>Network</b> tab: the only request to us is <code>filters.json</code> and its signature.</li>
<li>Read the code: in the same <b>Details</b> page, or by unpacking the store package. Nothing is minified or obfuscated, so what you read is what runs.</li>
</ol>
<p>Organizations can also lock or switch off features with a browser policy: see <a href="/for-it-admins">for IT admins</a>.</p>` },
    ],
    faqTitle: "Questions about permissions",
    faq: [
      ["Can I limit the extension to a few sites?", "Yes. In Chrome's extension details, Site access can be set to “On specific sites” or “On click”. Ads will then be blocked only there; on other sites only the network rules still apply."],
      ["Why does Chrome say it can read my data?", "Chrome uses the same warning for every extension that works on all sites, because such an extension could read pages. Supreme AdBlock reads a page only to remove ads and trackers from it, on your device, and sends nothing about it anywhere."],
      ["Is Supreme AdBlock open source?", "No. Supreme AdBlock is free, but its code is not open source. The code in the package is not minified or obfuscated, so you can read what runs, and the bundled filter lists keep their own licences, listed in the extension's notices."],
    ],
    final: { h2: "Blocking ads without watching you", p: "Free, no account, no analytics, no paid tier. For Chrome, Edge and Brave." },
  },

  // ---------------------------------------------------------------- YouTube Shorts / Focus
  {
    slug: "block-youtube-shorts", medium: "shorts", crumb: "Block YouTube Shorts", published: "2026-11-30", modified: "2026-11-30",
    parent: ["/youtube-ad-blocker", "YouTube ad blocker"], navCurrent: "/youtube-ad-blocker",
    title: "Block YouTube Shorts in Chrome — Supreme AdBlock",
    desc: "Hide YouTube Shorts shelves, the Shorts tab and Shorts suggestions in Chrome with Focus mode in Supreme AdBlock. Free, one switch, no account.",
    keywords: ["block YouTube Shorts", "hide YouTube Shorts Chrome", "remove Shorts from YouTube", "YouTube distraction blocker", "focus mode extension", "Supreme AdBlock", "Carbon Stealth"],
    h1: "Block YouTube Shorts in Chrome",
    lead: "Turn on <b>YouTube Shorts</b> in Focus mode and Supreme AdBlock hides the Shorts shelves on the home page, the Shorts tab and the Shorts in search results and suggestions. One switch, free.",
    where: "Focus mode also hides other distractions: social buttons, chat bubbles, newsletter pop-ups, notification prompts and AI assistant pop-ups. Each is a separate switch, all off until you turn them on.",
    heroLink: ["#how", "How to turn it on"],
    sections: [
      { id: "how", h2: "Turn it on in two steps", html: `
<ol class="steps">
<li>Open Supreme AdBlock's <b>Settings</b> (the gear in the popup) and find <b>Focus</b>.</li>
<li>Switch on <b>YouTube Shorts</b>. Reload any YouTube tab that was already open.</li>
</ol>
<p>To bring Shorts back, switch it off again. Nothing else on YouTube changes, and <a href="/youtube-ad-blocker">YouTube ad blocking</a> keeps working either way.</p>` },
      { id: "what", h2: "What Focus mode can hide", html: `
<ul class="dots">
<li><b>YouTube Shorts</b>: the shelves, the tab and the suggestions.</li>
<li><b>Social media buttons and widgets</b> embedded in articles.</li>
<li><b>Chat and support widgets</b>: the bubbles in a page corner.</li>
<li><b>Newsletter and sign-up pop-ups.</b></li>
<li><b>Notification permission prompts</b> (“this site wants to send you notifications”).</li>
<li><b>AI assistant pop-ups and suggestions</b> that sites add to their pages.</li>
<li><b>“Sign in with Google” pop-ups</b> and other annoyances such as sticky bars and app banners.</li>
</ul>
<p>Some blockers charge for this: Adblock Plus lists distraction blocking among its Premium features (<a href="https://adblockplus.org/premium" rel="noopener">adblockplus.org/premium</a>, checked ${STORE_DATE}). In Supreme AdBlock it is free.</p>` },
      { id: "limits", h2: "What it does not do", html: `
<div class="limit">
<p>It hides Shorts on youtube.com in a desktop browser. A browser extension cannot change the YouTube apps on phones, tablets or TVs. If YouTube renames its page elements, Shorts may show again until the lists are updated.</p>
</div>` },
    ],
    faqTitle: "Questions about Shorts",
    faq: [
      ["Does hiding Shorts block YouTube ads too?", "YouTube ad blocking is a separate feature and is on from the start. Hiding Shorts is optional and only removes Shorts from what you see."],
      ["Is Focus mode on by default?", "No. Every Focus item, YouTube Shorts included, is off until you switch it on in Settings."],
    ],
    final: { h2: "YouTube without the endless scroll", p: "Focus mode is part of Supreme AdBlock, free on the Chrome Web Store for Chrome, Edge and Brave." },
  },

  // ---------------------------------------------------------------- pop-ups
  {
    slug: "pop-up-blocker", medium: "popups", crumb: "Pop-up blocker", published: "2026-11-30", modified: "2026-11-30",
    title: "Pop-up and Pop-under Blocker for Chrome — Supreme AdBlock",
    desc: "Supreme AdBlock stops ad pop-ups and pop-unders that open on your click, and can hide newsletter pop-ups and notification prompts. Free for Chrome.",
    keywords: ["pop-up blocker Chrome", "pop-under blocker", "block ad pop-ups", "stop new tab ads", "newsletter pop-up blocker", "Supreme AdBlock", "Carbon Stealth"],
    h1: "Pop-up and pop-under blocker for Chrome",
    lead: "Chrome already stops pop-ups a page opens on its own. Ad pop-ups get past it because they open <b>on your click</b>. Supreme AdBlock stops the ones that come from known pop-up ad networks, and can hide the in-page pop-ups too.",
    sections: [
      { id: "what", h2: "What it stops", html: `
<ul class="dots">
<li><b>Pop-unders and new-tab ads</b> that ad scripts open when you click anywhere on a page, from the pop-up ad networks known to the built-in filter lists.</li>
<li><b>The scripts that open them</b>, on the sites where the lists know them, before they run.</li>
<li>With Focus mode: <b>newsletter and sign-up pop-ups</b>, <b>notification permission prompts</b> and <b>chat bubbles</b>.</li>
<li><b>Cookie banners</b> are answered with “reject” for you: see the <a href="/cookie-banner-blocker">cookie banner blocker</a>.</li>
</ul>` },
      { id: "test", h2: "See it work", html: `
<p>The <a href="/test">test page</a> tries a few things an ad blocker should stop, on your own browser. Open it with the extension on, then paused, and compare.</p>` },
      { id: "limits", h2: "What it does not stop", html: `
<div class="limit">
<p>A pop-up from a network the lists do not know yet can still open until the lists learn it. Windows a site opens for its own purpose — a login window, a payment page — are not ads and are left alone. If one gets through, the extension's “Site is broken?” page lets you tell us about it.</p>
</div>` },
    ],
    faq: [
      ["Do I need it if Chrome blocks pop-ups?", "Chrome's blocker stops pop-ups a page opens by itself. Ad pop-ups open on your click, which Chrome allows, so they need an ad blocker that knows the ad networks."],
      ["Will it block a site's login window?", "No. It stops pop-ups from known ad networks, not windows a site opens for sign-in or payment."],
    ],
    final: { h2: "Click without surprises", p: "Supreme AdBlock is free on the Chrome Web Store, for Chrome, Edge and Brave." },
  },

  // ---------------------------------------------------------------- malware
  {
    slug: "malware-protection", medium: "malware", crumb: "Dangerous sites", published: "2026-11-30", modified: "2026-11-30",
    title: "Malware Site Warning in Chrome — Supreme AdBlock",
    desc: "Supreme AdBlock warns before a known malware site opens and blocks what pages load from such sites, using the URLhaus list. Checked on your device.",
    keywords: ["malware site blocker", "block malicious websites Chrome", "URLhaus extension", "dangerous site warning", "ad blocker with malware protection", "Supreme AdBlock", "Carbon Stealth"],
    h1: "A warning before a known malware site opens",
    lead: "When you open an address on <b>URLhaus</b> — abuse.ch's public list of sites that spread malware — Supreme AdBlock shows a warning page instead. Things other pages try to load from such sites are blocked too.",
    where: "The list is built into the extension and checked on your device: the addresses you visit are not sent anywhere.",
    sections: [
      { id: "how", h2: "What happens", html: `
<ul class="dots">
<li>You open a listed address: a warning page of the extension opens instead of the site.</li>
<li><b>Why is it listed?</b> opens that site's URLhaus entry, if you want to see the reason.</li>
<li>If you are sure, you can continue to that site; the choice lasts until you close the browser.</li>
<li>A page that tries to load a script or file from a listed site gets nothing.</li>
</ul>
<p>Malware protection is on from the start. You can switch it off in Settings.</p>` },
      { id: "limits", h2: "Not an antivirus", html: `
<div class="limit">
<p>It knows the addresses on the list built into your version, which is refreshed with each release. A new malware site that is not on the list yet is not stopped. Keep your browser and your system's own protection up to date; this is an extra layer, not a replacement.</p>
<p>If you think a warning is a mistake, <b>Tell us</b> on the warning page opens a message in your own email app with only the site's name.</p>
</div>` },
    ],
    faq: [
      ["Does it send the sites I visit somewhere to check them?", "No. The list is part of the extension and the check happens on your device. Nothing is sent unless you click a link on the warning page yourself."],
      ["Where does the list come from?", "From URLhaus by abuse.ch, a public list of sites used to spread malware, used under its terms."],
    ],
    final: { h2: "One more layer between you and malware", p: "Part of Supreme AdBlock, free for Chrome, Edge and Brave." },
  },

  // ---------------------------------------------------------------- trackers
  {
    slug: "block-trackers", medium: "trackers", crumb: "Tracker blocker", published: "2026-11-30", modified: "2026-11-30",
    title: "Tracker Blocker for Chrome — Supreme AdBlock",
    desc: "Block trackers in Chrome: tracking scripts, beacons and URL parameters, the GPC signal, and how many trackers each search result loads. Free, on your device.",
    keywords: ["tracker blocker Chrome", "block trackers", "anti tracking extension", "remove tracking parameters", "Global Privacy Control", "WhoTracks.me", "Supreme AdBlock", "Carbon Stealth"],
    h1: "A tracker blocker that shows you who it stopped",
    lead: "Supreme AdBlock blocks <b>tracking scripts, pixels and beacons</b>, strips tracking parameters from links, and tells sites not to sell your data. Settings shows which companies it stopped, and search results show how many trackers a site loads before you open it.",
    sections: [
      { id: "blocks", h2: "What it blocks", html: `
<ul class="dots">
<li><b>Tracking scripts and pixels</b> from EasyPrivacy and the other built-in privacy lists.</li>
<li><b>Tracking parameters</b> such as <code>utm_source</code> and <code>fbclid</code> are removed from the addresses you open.</li>
<li><b>Beacons and hyperlink-auditing pings</b> to third parties.</li>
<li><b>Ad-targeting browser APIs</b>: Google Topics and Protected Audience are switched off on every site.</li>
<li><b>Global Privacy Control</b>: the <code>Sec-GPC: 1</code> signal asks every site not to sell or share your data.</li>
</ul>` },
      { id: "who", h2: "Who we stopped", html: `
<p>Settings shows, for the last 30 days, how many requests were blocked to each company the extension knows by name — Google, Meta, Criteo and others. It is a company name and a number per day, kept on your device, with no addresses and no sites.</p>` },
      { id: "search", h2: "Trackers in search results", html: `
<p><b>New in 6.2.0.</b> On Google, Bing and DuckDuckGo, each result shows how many trackers that site loads on an average page, so you can choose a lighter one before you open it. The numbers come from <a href="https://www.ghostery.com/whotracksme" rel="noopener">WhoTracks.me</a>, Ghostery's public monthly study of the 10,000 most visited sites (CC BY 4.0), and are built into the extension: your searches and the results are not sent anywhere. You can switch it off in Settings.</p>` },
      { id: "limits", h2: "What it cannot do", html: `
<div class="limit">
<p>A tracker served from the site's own address (a first-party tracker) is hard to tell from the site itself, and Chrome's extension platform does not let extensions look up DNS names, so some disguised trackers get through. Server-side tracking, where a site sends your data from its own servers, never passes through your browser.</p>
</div>` },
    ],
    faq: [
      ["Does blocking trackers break sites?", "Rarely. For Google's ad and analytics scripts the extension loads small stand-ins instead of blocking them, so pages that wait for them keep working. If a site breaks, the popup lets you allow it."],
      ["Where do the search result numbers come from?", "From WhoTracks.me, a public study by Ghostery of the trackers on the 10,000 most visited sites, published monthly under CC BY 4.0. The numbers are part of the extension and nothing is looked up online."],
    ],
    final: { h2: "Fewer companies following you", p: "Supreme AdBlock is free on the Chrome Web Store, for Chrome, Edge and Brave. No account, no analytics." },
  },

  // ---------------------------------------------------------------- Manifest V3
  {
    slug: "manifest-v3-ad-blockers", medium: "mv3", crumb: "Manifest V3 and ad blockers", published: "2026-11-30", modified: "2026-11-30",
    title: "Manifest V3 and Ad Blockers in 2026: What Changed",
    desc: "What Manifest V3 changed for ad blockers in Chrome and Edge, what still works in 2026, and how Supreme AdBlock was built for it from the start.",
    keywords: ["Manifest V3 ad blocker", "MV3 ad blocker 2026", "uBlock Origin Manifest V3", "Edge Manifest V2 end", "does Manifest V3 break ad blockers", "Supreme AdBlock", "Carbon Stealth"],
    h1: "Manifest V3 and ad blockers in 2026",
    lead: "<b>Short answer:</b> ad blockers still work in Chrome. Manifest V3 changed how they block, not whether they can. The older extensions that never moved to it are gone from the Chrome Web Store, and Edge is following.",
    sections: [
      { id: "when", h2: "What happened, and when", html: `
<ul class="dots">
<li><b>Chrome.</b> The last Manifest V2 extensions were removed from the Chrome Web Store on 31 August 2026, according to the uBlock Origin project (<a href="https://github.com/gorhill/ublock" rel="noopener">github.com/gorhill/ublock</a>, checked ${STORE_DATE}). The original uBlock Origin was one of them; uBlock Origin Lite is its Manifest V3 version.</li>
<li><b>Edge.</b> Microsoft is phasing out Manifest V2 too: warnings started in August 2026 in Edge's test channels, and the move for regular users is expected to finish by the end of 2026, as AdGuard reported (<a href="https://adguard.com/en/blog/edge-phasing-out-mv2-ad-blockers.html" rel="noopener">adguard.com</a>, checked ${STORE_DATE}).</li>
</ul>` },
      { id: "changed", h2: "What changed for blocking", html: `
<ul class="dots">
<li><b>Rules instead of code.</b> An extension now gives the browser blocking rules in advance, and the browser applies them. The extension no longer sees and decides on each request, which is also better for privacy.</li>
<li><b>No code from the network.</b> All code must ship inside the extension and pass store review. Fixes that need new code wait for a new version.</li>
<li><b>Filter updates.</b> Many Manifest V3 blockers now update their built-in lists only with a new version of the extension.</li>
</ul>` },
      { id: "us", h2: "How Supreme AdBlock works with it", html: `
<p>Supreme AdBlock was written for Manifest V3, so nothing had to be removed when the old platform ended. It ships more than 60,000 rules from EasyList, EasyPrivacy, uBlock Origin's filters and regional lists, and downloads <b>signed filter data</b> about twice a day — domain names and CSS selectors, never code — so a new ad network or a YouTube change can be answered within hours instead of waiting for a store review. In public lab tests it blocks as much as the leading blockers: see <a href="${LAB}">how we measure</a>.</p>` },
    ],
    faq: [
      ["Does Manifest V3 break ad blockers?", "No. Ad blockers still work in Chrome under Manifest V3. It changed how they block — with rules the browser applies — and stopped extensions from downloading code."],
      ["Is uBlock Origin still available for Chrome?", "The original uBlock Origin was a Manifest V2 extension and is no longer in the Chrome Web Store. uBlock Origin Lite, its Manifest V3 version, is."],
      ["Do I need to do anything?", "If your ad blocker stopped working or disappeared, install one built for Manifest V3, such as Supreme AdBlock. Your settings from uBlock Origin, AdGuard or Adblock Plus can be imported in Settings."],
    ],
    final: { h2: "Built for Manifest V3 from day one", p: "Free on the Chrome Web Store, for Chrome, Edge and Brave. Moving from another blocker? Settings can import its rules." },
  },

  // ---------------------------------------------------------------- Twitch
  {
    slug: "twitch-ad-blocker", medium: "twitch", crumb: "Twitch ad blocker", published: "2026-11-30", modified: "2026-11-30",
    title: "Twitch Ad Blocker for Chrome — Supreme AdBlock",
    desc: "How Supreme AdBlock handles Twitch's stream ads in Chrome: it switches to an ad-free copy of the stream from Twitch itself. What works and what does not.",
    keywords: ["Twitch ad blocker", "block Twitch ads Chrome", "Twitch adblock extension", "Twitch stream ads", "ad blocker for Twitch", "Supreme AdBlock", "Carbon Stealth"],
    h1: "Twitch ad blocker for Chrome",
    lead: "Twitch puts its video ads into the stream itself, on its own servers, so they cannot simply be blocked. When the stream you watch carries an ad, Supreme AdBlock <b>plays a copy of the same stream that comes without it</b>, from Twitch.",
    where: "On twitch.tv in Chrome, Edge and Brave. Nothing to set up.",
    sections: [
      { id: "how", h2: "How it works", html: `
<ul class="dots">
<li>When an ad starts in the stream, the extension asks Twitch for the same channel as another of Twitch's own player types (embed, pop-out or autoplay) and plays that copy, at the same quality, if it comes without the ad.</li>
<li>If every copy carries the ad, the ad segments are dropped from the stream instead, which can show a short pause.</li>
<li>Those requests go to Twitch only and name only the channel you are watching. No account token and no cookie are sent, and nothing reaches us.</li>
</ul>` },
      { id: "limits", h2: "What to expect", html: `
<div class="limit">
<p>Twitch changes its player often, and no extension can promise that every ad is gone. You may still see a short break or a “commercial break in progress” screen. If ads come back, tell us from the extension's “Site is broken?” page; to watch with ads for a while, allow twitch.tv in the popup.</p>
</div>` },
    ],
    faq: [
      ["Does it need my Twitch login?", "No. It never sends your account token or cookies; the copy of the stream is requested like a logged-out player would."],
      ["Can I turn it off just for Twitch?", "Yes. Allow twitch.tv in the popup, and the extension does nothing there."],
    ],
    final: { h2: "Watch the stream, not the break", p: "Part of Supreme AdBlock, free on the Chrome Web Store for Chrome, Edge and Brave." },
  },

  // ---------------------------------------------------------------- compare hub
  {
    slug: "compare", medium: "compare", crumb: "Compare ad blockers", published: "2026-11-30", modified: "2026-12-01",
    title: "Ad Blockers Compared: Tests, Memory and Features (2026)",
    desc: "Supreme AdBlock next to uBlock Origin Lite, Ghostery, AdGuard and Adblock Plus: public lab tests, memory, features and where we lose. With dates and sources.",
    keywords: ["ad blocker comparison", "best ad blocker for Chrome 2026", "uBlock Origin Lite vs AdGuard vs Ghostery", "ad blocker test results", "ad blocker memory use", "Supreme AdBlock", "Carbon Stealth"],
    h1: "Ad blockers compared, with dates and sources",
    lead: "Numbers from two public ad-blocking tests and a memory test, all on default settings, next to what each blocker offers. <b>Where we lose, we say so.</b>",
    where: `Lab numbers: 1 December 2026 (blocking) and 6 November 2026 (memory), method on <a href="${LAB}">how we measure</a>. Store numbers: Chrome Web Store, ${STORE_DATE}.`,
    sections: [
      { id: "lab", h2: "Blocking, in two public tests", html: `
<div class="tbl"><table>
<caption>Default settings, headless Chromium, 1 December 2026. Higher is better.</caption>
<thead><tr><th scope="col">Blocker</th><th scope="col">Turtlecute (hosts blocked)</th><th scope="col">adblock-tester (score)</th></tr></thead>
<tbody>
<tr><th scope="row">Supreme AdBlock 6.2.1</th><td class="us"><b>130 / 130</b></td><td class="us"><b>96</b></td></tr>
<tr><th scope="row">AdGuard 5.6.2.9</th><td><b>130 / 130</b></td><td>75</td></tr>
<tr><th scope="row">Ghostery 10.6.15</th><td>96 / 130</td><td><b>96</b></td></tr>
<tr><th scope="row">uBlock Origin Lite 2026.1124.1811</th><td>81–82 / 130</td><td>91</td></tr>
<tr><th scope="row">Adblock Plus 4.53.0</th><td>29 / 130</td><td>75</td></tr>
<tr><th scope="row">No blocker</th><td>8–9 / 130</td><td>35–41</td></tr>
</tbody></table></div>
<p class="src">We share first place: with AdGuard on Turtlecute, with Ghostery on adblock-tester. On its Strict level Supreme AdBlock scored 130 / 130 and 100; Strict blocks Google's ad and analytics scripts outright instead of loading stand-ins, which can break a few sites. Turtlecute asks blockers to add a rule for its own two bait scripts; AdGuard and Supreme AdBlock carry it. Method in <a href="${LAB}">how we measure</a>. Lab tests are a narrow view; they do not show broken sites or YouTube.</p>` },
      { id: "memory", h2: "Memory", html: `
<div class="tbl"><table>
<caption>Default settings, five heavy pages open, 6 November 2026. Lower is better.</caption>
<thead><tr><th scope="col">Blocker</th><th scope="col">Extension's own processes</th><th scope="col">The five pages</th></tr></thead>
<tbody>
<tr><th scope="row">No blocker</th><td>—</td><td>243–245 MB</td></tr>
<tr><th scope="row">uBlock Origin Lite</th><td><b>31–32 MB</b></td><td><b>272–273 MB</b></td></tr>
<tr><th scope="row">Supreme AdBlock 6.0.0 (Standard)</th><td class="us">52–53 MB</td><td class="us">307–308 MB</td></tr>
<tr><th scope="row">Supreme AdBlock 6.0.0 (Basic)</th><td class="us">41 MB</td><td class="us">227–228 MB</td></tr>
<tr><th scope="row">Ghostery</th><td>132–149 MB</td><td>256–381 MB</td></tr>
<tr><th scope="row">AdGuard</th><td>275–286 MB</td><td>301–341 MB</td></tr>
<tr><th scope="row">Adblock Plus</th><td>283–284 MB</td><td>340–341 MB</td></tr>
</tbody></table></div>
<p class="src">Where we lose: uBlock Origin Lite uses less memory on its default level. On the Basic level Supreme AdBlock uses the least, with network blocking only.</p>` },
      { id: "features", h2: "Features", html: `
<div class="tbl"><table>
<caption>What each offers for free, from their own pages and store listings, ${STORE_DATE}</caption>
<thead><tr><th scope="col"></th><th scope="col">Supreme AdBlock</th><th scope="col">uBlock Origin Lite</th><th scope="col">Ghostery</th><th scope="col">AdGuard</th><th scope="col">Adblock Plus</th></tr></thead>
<tbody>
<tr><th scope="row">Cookie banners answered</th><td class="us">Yes, reject</td><td>Filter lists</td><td>Yes</td><td>Optional filter</td><td>Premium</td></tr>
<tr><th scope="row">Distraction hiding (Shorts, pop-ups, chats)</th><td class="us">Yes, free</td><td>Filter lists</td><td>Yes</td><td>Optional filters</td><td>Premium</td></tr>
<tr><th scope="row">Trackers per company</th><td class="us">Yes, 30 days</td><td>—</td><td>Yes</td><td>Log</td><td>—</td></tr>
<tr><th scope="row">Trackers in search results</th><td class="us">Yes (6.2.0)</td><td>—</td><td>Yes</td><td>—</td><td>—</td></tr>
<tr><th scope="row">Filter data between releases</th><td class="us">Signed, ~twice a day</td><td>With releases</td><td>Automatic</td><td>With releases</td><td>Not checked</td></tr>
<tr><th scope="row">Acceptable Ads programme (some ads allowed by default)</th><td class="us">No</td><td>No</td><td>No</td><td>No</td><td>Yes</td></tr>
<tr><th scope="row">Open source</th><td class="us">No (free; the code in the package is readable)</td><td><b>Yes</b> (GPL-3.0)</td><td><b>Yes</b> (MPL-2.0)</td><td><b>Yes</b> (GPL-3.0)</td><td><b>Yes</b> (GPL-3.0)</td></tr>
<tr><th scope="row">Chrome Web Store users / rating</th><td class="us">83 / 4.2 (5 ratings)</td><td>21 million / 4.5</td><td>2 million / 4.8</td><td>17 million / 4.5</td><td>39 million / 3.9</td></tr>
</tbody></table></div>
<p class="src">Sources: each blocker's Chrome Web Store listing and own site, ${STORE_DATE}; AdGuard on filter updates in Manifest V3: <a href="https://adguard.com/en/blog/adguard-browser-extension-mv3-release.html" rel="noopener">adguard.com</a>; uBlock Origin Lite release notes on <a href="https://github.com/uBlockOrigin/uBOL-home/releases" rel="noopener">GitHub</a>; Adblock Plus Premium: <a href="https://adblockplus.org/premium" rel="noopener">adblockplus.org/premium</a> and Acceptable Ads: <a href="https://adblockplus.org/acceptable-ads" rel="noopener">adblockplus.org/acceptable-ads</a>. Where we lose: we are new and small — far fewer users and ratings.</p>` },
      { id: "pick", h2: "One to one", html: `
<ul class="dots">
<li><a href="/ublock-origin-alternative">Supreme AdBlock and uBlock Origin Lite</a></li>
<li><a href="/vs-ghostery">Supreme AdBlock and Ghostery</a></li>
<li><a href="/vs-adguard">Supreme AdBlock and AdGuard</a></li>
<li><a href="/vs-adblock-plus">Supreme AdBlock and Adblock Plus</a></li>
</ul>` },
    ],
    faq: [
      ["Which ad blocker blocks the most?", "In the two public tests of 1 December 2026, on default settings, Supreme AdBlock shared first place on both: 130 of 130 on Turtlecute (with AdGuard) and 96 on adblock-tester (with Ghostery). On its Strict level it scored 130 and 100. Results change with test pages and versions."],
      ["Which ad blocker uses the least memory?", "On default settings, uBlock Origin Lite (6 November 2026). Supreme AdBlock on its Basic level used less, with network blocking only."],
    ],
    final: { h2: "Try it on the sites you use", p: "Numbers are a start; your own sites decide. Supreme AdBlock is free, and Settings imports your rules from another blocker." },
  },

  // ---------------------------------------------------------------- vs Ghostery
  {
    slug: "vs-ghostery", medium: "vs_ghostery", crumb: "vs Ghostery", published: "2026-11-30", modified: "2026-12-01",
    parent: ["/compare", "Compare ad blockers"], navCurrent: "/compare",
    title: "Supreme AdBlock vs Ghostery: an Honest Comparison",
    desc: "Supreme AdBlock and Ghostery side by side: lab tests, memory, tracker features, cookie banners and where each one is better. With dates and sources.",
    keywords: ["Ghostery alternative", "Supreme AdBlock vs Ghostery", "Ghostery comparison", "tracker blocker comparison", "Ghostery memory use", "Supreme AdBlock", "Carbon Stealth"],
    h1: "Supreme AdBlock and Ghostery",
    lead: "Both block ads and trackers, answer cookie banners and show who tracks you. <b>Ghostery</b> is older, much larger and rated higher. <b>Supreme AdBlock</b> blocked more hosts in the lab and uses less memory.",
    where: `Lab: 1 December 2026 (blocking) and 6 November 2026 (memory) (<a href="${LAB}">method</a>). Store: ${STORE_DATE}.`,
    sections: [
      { id: "numbers", h2: "The numbers", html: `
<div class="tbl"><table>
<thead><tr><th scope="col"></th><th scope="col">Supreme AdBlock</th><th scope="col">Ghostery</th></tr></thead>
<tbody>
<tr><th scope="row">Turtlecute, hosts blocked</th><td class="us"><b>130 / 130</b></td><td>96 / 130</td></tr>
<tr><th scope="row">adblock-tester score</th><td class="us"><b>96</b></td><td><b>96</b></td></tr>
<tr><th scope="row">Extension's own memory</th><td class="us"><b>52–53 MB</b></td><td>132–149 MB</td></tr>
<tr><th scope="row">Chrome Web Store</th><td class="us">83 users, 4.2 (5 ratings)</td><td><b>2 million users, 4.8 (19.6 thousand ratings)</b></td></tr>
</tbody></table></div>` },
      { id: "differ", h2: "Where they differ", html: `
<ul class="dots">
<li><b>Ghostery</b> has the larger tracker database (WhoTracks.me is Ghostery's), a tracker wheel per site, and a long track record.</li>
<li><b>Supreme AdBlock</b> has protection levels (Basic, Standard, Strict) per site, YouTube and Twitch handling written for how those players behave in 2026, administrator policies for organizations, and a filter-data update about twice a day.</li>
<li>Both show trackers in search results; Supreme AdBlock uses Ghostery's own public WhoTracks.me numbers for it (CC BY 4.0).</li>
</ul>` },
    ],
    final: { h2: "See which one fits your sites", p: "Supreme AdBlock is free, with no account. Settings can import your allowed sites from another blocker." },
  },

  // ---------------------------------------------------------------- vs AdGuard
  {
    slug: "vs-adguard", medium: "vs_adguard", crumb: "vs AdGuard", published: "2026-11-30", modified: "2026-12-01",
    parent: ["/compare", "Compare ad blockers"], navCurrent: "/compare",
    title: "Supreme AdBlock vs AdGuard Extension: Tests and Memory",
    desc: "Supreme AdBlock and the AdGuard browser extension compared on default settings: public lab tests, memory, filter updates and features. Dated, with sources.",
    keywords: ["AdGuard alternative", "Supreme AdBlock vs AdGuard", "AdGuard extension comparison", "AdGuard Manifest V3", "AdGuard memory use", "Supreme AdBlock", "Carbon Stealth"],
    h1: "Supreme AdBlock and the AdGuard extension",
    lead: "AdGuard is a big, long-standing name with apps for every system. This page compares only the <b>free browser extensions</b>, on their default settings. AdGuard may do better with more filters switched on.",
    where: `Lab: 1 December 2026 (blocking) and 6 November 2026 (memory) (<a href="${LAB}">method</a>). Store: ${STORE_DATE}.`,
    sections: [
      { id: "numbers", h2: "The numbers", html: `
<div class="tbl"><table>
<thead><tr><th scope="col"></th><th scope="col">Supreme AdBlock</th><th scope="col">AdGuard</th></tr></thead>
<tbody>
<tr><th scope="row">Turtlecute, hosts blocked</th><td class="us"><b>130 / 130</b></td><td><b>130 / 130</b></td></tr>
<tr><th scope="row">adblock-tester score</th><td class="us"><b>96</b></td><td>75</td></tr>
<tr><th scope="row">Extension's own memory</th><td class="us"><b>52–53 MB</b></td><td>275–286 MB</td></tr>
<tr><th scope="row">Chrome Web Store</th><td class="us">83 users, 4.2 (5 ratings)</td><td><b>17 million users, 4.5 (69.2 thousand ratings)</b></td></tr>
</tbody></table></div>` },
      { id: "differ", h2: "Where they differ", html: `
<ul class="dots">
<li><b>Filter updates.</b> AdGuard writes that in its Manifest V3 extension many filters are built in and update with the extension itself (<a href="https://adguard.com/en/blog/adguard-browser-extension-mv3-release.html" rel="noopener">adguard.com</a>). Supreme AdBlock's built-in lists also update with releases, and signed filter data arrives about twice a day in between.</li>
<li><b>Custom rules.</b> AdGuard's custom filters need Chrome's “Allow User Scripts” switch (<a href="https://adguard.com/en/blog/adguard-browser-extension-v5-2.html" rel="noopener">AdGuard 5.2</a>); Supreme AdBlock's “My filters” (blocking and element-hiding rules) work without it.</li>
<li><b>Beyond the browser.</b> AdGuard has desktop and mobile apps that filter the whole system; Supreme AdBlock is a browser extension only.</li>
</ul>` },
    ],
    final: { h2: "A lighter blocker for your browser", p: "Free, no account. Settings imports your AdGuard user rules." },
  },

  // ---------------------------------------------------------------- vs Adblock Plus
  {
    slug: "vs-adblock-plus", medium: "vs_abp", crumb: "vs Adblock Plus", published: "2026-11-30", modified: "2026-12-01",
    parent: ["/compare", "Compare ad blockers"], navCurrent: "/compare",
    title: "Supreme AdBlock vs Adblock Plus: No Acceptable Ads",
    desc: "Supreme AdBlock and Adblock Plus compared: Acceptable Ads, Premium features, public lab tests and memory on default settings. Dated, with sources.",
    keywords: ["Adblock Plus alternative", "Supreme AdBlock vs Adblock Plus", "Acceptable Ads off", "Adblock Plus Premium free alternative", "ad blocker without acceptable ads", "Supreme AdBlock", "Carbon Stealth"],
    h1: "Supreme AdBlock and Adblock Plus",
    lead: "Adblock Plus shows <b>“Acceptable Ads”</b> by default and sells some features as <b>Premium</b>. Supreme AdBlock shows no ads by default and has no paid tier.",
    where: `Lab: 1 December 2026 (blocking) and 6 November 2026 (memory) (<a href="${LAB}">method</a>). Store and prices: ${STORE_DATE}.`,
    sections: [
      { id: "numbers", h2: "The numbers", html: `
<div class="tbl"><table>
<thead><tr><th scope="col"></th><th scope="col">Supreme AdBlock</th><th scope="col">Adblock Plus</th></tr></thead>
<tbody>
<tr><th scope="row">Turtlecute, hosts blocked</th><td class="us"><b>130 / 130</b></td><td>29 / 130</td></tr>
<tr><th scope="row">adblock-tester score</th><td class="us"><b>96</b></td><td>75</td></tr>
<tr><th scope="row">Extension's own memory</th><td class="us"><b>52–53 MB</b></td><td>283–284 MB</td></tr>
<tr><th scope="row">Chrome Web Store</th><td class="us">83 users, 4.2 (5 ratings)</td><td><b>39 million users</b>, 3.9 (188.2 thousand ratings)</td></tr>
</tbody></table></div>` },
      { id: "differ", h2: "Where they differ", html: `
<ul class="dots">
<li><b>Acceptable Ads.</b> Adblock Plus allows ads that meet its Acceptable Ads standard unless you switch them off (<a href="https://adblockplus.org/acceptable-ads" rel="noopener">adblockplus.org/acceptable-ads</a>). Supreme AdBlock has no such programme.</li>
<li><b>Premium.</b> Adblock Plus lists cookie consent pop-ups, floating videos, site notifications and distraction blocking among its Premium features, from $4 a month (<a href="https://adblockplus.org/premium" rel="noopener">adblockplus.org/premium</a>). In Supreme AdBlock, cookie banners and Focus mode are free.</li>
<li><b>Track record.</b> Adblock Plus has been around since 2006 and has a far larger community; Supreme AdBlock is new.</li>
</ul>` },
    ],
    final: { h2: "No acceptable ads, no paid tier", p: "Supreme AdBlock is free on the Chrome Web Store, for Chrome, Edge and Brave." },
  },
];
