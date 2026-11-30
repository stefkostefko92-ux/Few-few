import type { Metadata } from "next";
import { LegalArticle } from "../../../components/LegalArticle";
import { alternatesFor, ogFor } from "../../../lib/seo";
import { LEGAL } from "../../../i18n/legal";
import type { Locale } from "../../../i18n/locales";
import "../../legal.css";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const p = LEGAL[locale as Locale].cookies;
  return {
    title: p.metaTitle,
    description: p.metaDescription,
    alternates: alternatesFor(locale as Locale, "/cookies/"),
    openGraph: ogFor(locale as Locale, "/cookies/", p.metaTitle, p.metaDescription),
  };
}

export default function LocaleCookies() {
  return <LegalArticle pageKey="cookies" />;
}
