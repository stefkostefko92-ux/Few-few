import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { Inter, Bitter } from "next/font/google";
import "./globals.css";
import { PRIMARY_NAV, QUICK_NAV, SITE } from "@/lib/site";
import { JsonLd } from "@/components/JsonLd";
import { OG_IMAGE, OG_IMAGE_ALT, organizationLd, websiteLd } from "@/lib/seo";
import { getFacebookUrl, getSeoVerification } from "@/lib/settings";
import { getSeason } from "@/lib/season";
import { SiteHeader } from "@/components/SiteHeader";
import { navIcon } from "@/components/nav-icons";
import { AccessibilityBar } from "@/components/AccessibilityBar";
import { SiteFooter } from "@/components/SiteFooter";
import { HideOnAdmin } from "@/components/HideOnAdmin";
import { ChatWidgetLazy } from "@/components/ChatWidgetLazy";
import { IntroSplash } from "@/components/IntroSplash";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { InstallBanner } from "@/components/InstallBanner";

const sans = Inter({
  subsets: ["latin", "cyrillic"],
  variable: "--font-sans",
  display: "swap",
});
const serif = Bitter({
  subsets: ["latin", "cyrillic"],
  weight: ["600", "700", "800"],
  variable: "--font-serif",
  display: "swap",
});

// Иконите на разделите за хедъра — рендирани тук, на сървъра (виж
// SiteHeader): клиентският код не внася иконния модул.
const NAV_ICON_NODES = Object.fromEntries(
  [...PRIMARY_NAV, ...QUICK_NAV].map((i) => {
    const Icon = navIcon(i.href);
    return [i.href, <Icon key={i.href} aria-hidden />];
  }),
);

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: {
    default: `${SITE.name} — ${SITE.slogan}`,
    template: `%s · ${SITE.name}`,
  },
  description: SITE.description,
  applicationName: SITE.name,
  manifest: "/manifest.webmanifest",
  // БЕЗ `alternates.canonical` тук: коренният layout се наследява от ВСЯКА
  // страница, която не задава свой canonical (напр. клиентските форми), и тя
  // погрешно сочеше към началната страница. Всяка страница си задава свой
  // (buildMetadata / собствен layout), началната — в app/page.tsx.
  // RSS се вижда на страниците без собствени alternates (напр. началната); /novini го задава сам.
  alternates: {
    types: {
      "application/rss+xml": [{ url: "/novini/rss.xml", title: `Новини — ${SITE.name}` }],
    },
  },
  keywords: [
    "Бобов дол",
    "услуги Бобов дол",
    "телефони Бобов дол",
    "Carbon Stealth",
    "обяви Бобов дол",
    "За бобов дол",
    "местен бизнес Бобов дол",
  ],
  authors: [{ name: SITE.name }],
  openGraph: {
    type: "website",
    locale: SITE.locale,
    url: SITE.url,
    siteName: SITE.name,
    title: `${SITE.name} — ${SITE.slogan}`,
    description: SITE.description,
    images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: OG_IMAGE_ALT }],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE.name} — ${SITE.slogan}`,
    description: SITE.description,
    images: [OG_IMAGE],
  },
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icon-192.png" }],
    shortcut: [{ url: "/icon-192.png" }],
  },
  robots: { index: true, follow: true, "max-image-preview": "large" },
  formatDetection: { telephone: true, address: true, email: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#212f8a",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Всяка страница се рисува при заявка: празничната украса (season.ts) следва
  // днешната дата и сама изчезва след 7 януари — без нов билд и деплой.
  await connection();
  const [facebookUrl, seoVer, season] = await Promise.all([
    getFacebookUrl(),
    getSeoVerification(),
    getSeason(),
  ]);
  return (
    <html
      lang="bg"
      className={`${sans.variable} ${serif.variable}`}
      data-season={season ?? undefined}
      suppressHydrationWarning
    >
      <head>
        {seoVer.google && (
          <meta name="google-site-verification" content={seoVer.google} />
        )}
        {seoVer.bing && <meta name="msvalidate.01" content={seoVer.bing} />}
        {/* GEO мета сигнали за локално търсене */}
        <meta name="geo.region" content={SITE.geo.regionCode} />
        <meta name="geo.placename" content={SITE.geo.city} />
        <meta
          name="geo.position"
          content={`${SITE.geo.latitude};${SITE.geo.longitude}`}
        />
        <meta
          name="ICBM"
          content={`${SITE.geo.latitude}, ${SITE.geo.longitude}`}
        />
        <JsonLd
          data={[
            // sameAs = „същият обект“: само профилите на самия проект. Фирмата
            // е parentOrganization (seo.ts), не sameAs.
            organizationLd({
              sameAs: facebookUrl ? [facebookUrl] : [],
            }),
            websiteLd(),
          ]}
        />
        {/* Анонимна статистика (Plausible) — по избор, без бисквитки. Зарежда се
            само ако е зададен NEXT_PUBLIC_PLAUSIBLE_DOMAIN. По подразбиране е
            изключена и не се товари нищо външно. */}
        {process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN && (
          <script
            defer
            data-domain={process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN}
            src={
              process.env.NEXT_PUBLIC_PLAUSIBLE_SRC ||
              "https://plausible.io/js/script.js"
            }
          />
        )}
        {/* Прилага запазените настройки за достъпност преди първия рендер,
            за да няма „премигване“ на размера/контраста — и решава дали
            лентата за достъпност е свита (на телефон по подразбиране е). */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var s={'2':'112.5%','3':'125%'};var f=localStorage.getItem('a11y-font');if(f&&s[f])document.documentElement.style.fontSize=s[f];if(localStorage.getItem('a11y-contrast')==='1')document.documentElement.classList.add('hc');if(localStorage.getItem('a11y-bigtouch')==='1')document.documentElement.classList.add('bt');if(localStorage.getItem('a11y-dark')==='1')document.documentElement.classList.add('dark');if(localStorage.getItem('a11y-still')==='1')document.documentElement.classList.add('still');}catch(e){}})();(function(){var k=null;try{k=localStorage.getItem('a11y-collapsed')}catch(e){}try{if(k==='1'||(k===null&&matchMedia('(max-width: 767px)').matches))document.documentElement.classList.add('a11y-min')}catch(e){}})();",
          }}
        />
      </head>
      <body>
        <a href="#main" className="skip-link">
          Към основното съдържание
        </a>
        <AccessibilityBar />
        <SiteHeader icons={NAV_ICON_NODES} festive={season === "christmas"} />
        {/* „Сложи на телефона“ — в потока под хедъра, не покрива съдържание;
            сама се скрива на компютър, в приложението, в /admin и /pechat. */}
        <InstallBanner />
        <main id="main" className="min-h-[60vh]">
          {children}
        </main>
        <HideOnAdmin>
          <SiteFooter />
        </HideOnAdmin>
        <ChatWidgetLazy />
        <IntroSplash />
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
