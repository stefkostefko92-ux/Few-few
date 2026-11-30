import type { Metadata } from "next";
import { LegalArticle } from "../../components/LegalArticle";
import { alternatesFor, ogFor } from "../../lib/seo";
import "../legal.css";

// Metadata stays in the canonical BG source of truth (SEO).
export const metadata: Metadata = {
  title: "Политика за бисквитки",
  description: "Как АСО използва бисквитки и подобни технологии.",
  alternates: alternatesFor("bg", "/cookies/"),
  openGraph: ogFor("bg", "/cookies/", "Политика за бисквитки", "Как АСО използва бисквитки и подобни технологии."),
};

export default function Cookies() {
  return <LegalArticle pageKey="cookies" />;
}
