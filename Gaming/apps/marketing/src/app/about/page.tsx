import type { Metadata } from "next";
import { SITE } from "../../lib/site";
import { JsonLd } from "../../components/JsonLd";
import { breadcrumbLd } from "../../lib/jsonld";
import { AboutBody } from "./AboutBody";
import { alternatesFor, ogFor } from "../../lib/seo";

// Metadata + JSON-LD stay in the canonical BG source of truth (SEO).
export const metadata: Metadata = {
  title: "За нас",
  description: "АСО е премиум браузърен портал за игри на карти и маса, създаден от Carbon Stealth VCC.",
  alternates: alternatesFor("bg", "/about/"),
  openGraph: ogFor("bg", "/about/", "За нас", "АСО е премиум браузърен портал за игри на карти и маса, създаден от Carbon Stealth VCC."),
};

export default function About() {
  return (
    <>
      <JsonLd
        data={breadcrumbLd([
          { name: "Начало", url: `${SITE.url}/` },
          { name: "За нас", url: `${SITE.url}/about/` },
        ])}
      />
      <AboutBody />
    </>
  );
}
