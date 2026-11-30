import type { Metadata } from "next";
import { LegalArticle } from "../../components/LegalArticle";
import { alternatesFor, ogFor } from "../../lib/seo";
import "../legal.css";

// Metadata stays in the canonical BG source of truth (SEO).
export const metadata: Metadata = {
  title: "Политика за поверителност",
  description: "Как АСО събира, използва и защитава личните данни (GDPR).",
  alternates: alternatesFor("bg", "/privacy/"),
  openGraph: ogFor("bg", "/privacy/", "Политика за поверителност", "Как АСО събира, използва и защитава личните данни (GDPR)."),
};

export default function Privacy() {
  return <LegalArticle pageKey="privacy" />;
}
