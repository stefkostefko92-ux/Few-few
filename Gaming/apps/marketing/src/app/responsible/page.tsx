import type { Metadata } from "next";
import { LegalArticle } from "../../components/LegalArticle";
import { alternatesFor, ogFor } from "../../lib/seo";
import "../legal.css";

// Metadata stays in the canonical BG source of truth (SEO).
export const metadata: Metadata = {
  title: "Отговорна игра",
  description:
    "АСО е социална игра. Съвети за балансирана игра и инструменти: напомняне за време, дневен лимит и самоизключване.",
  alternates: alternatesFor("bg", "/responsible/"),
  openGraph: ogFor("bg", "/responsible/", "Отговорна игра", "АСО е социална игра. Съвети за балансирана игра и инструменти: напомняне за време, дневен лимит и самоизключване."),
};

export default function Responsible() {
  return <LegalArticle pageKey="responsible" />;
}
