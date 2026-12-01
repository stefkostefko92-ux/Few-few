// Шифроване на тайни на фирмата в базата (ключът за API на Rilievi —
// docs/spec/rilievi.md). AES-256-GCM: поверителност И цялост — подменен ред
// дава грешка, не боклук. Ключът е от средата (`CHIAVE_CIFRATURA`, само на
// сървъра), а за всяка цел се извежда отделен през HKDF: един ключ за
// шифроване не свързва две функции.
//
// Без ключ в средата функцията, която го иска, е ИЗКЛЮЧЕНА — не пише тайна
// в чист вид.

import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";

export const LUNGHEZZA_MINIMA_SEGRETO = 32;

export function cifraturaDisponibile(
  segreto: string | undefined = process.env.CHIAVE_CIFRATURA,
): boolean {
  return (
    typeof segreto === "string" && segreto.length >= LUNGHEZZA_MINIMA_SEGRETO
  );
}

function chiave(scopo: string, segreto: string | undefined): Buffer {
  if (!cifraturaDisponibile(segreto))
    throw new Error("CHIAVE_CIFRATURA mancante o troppo corta");
  return Buffer.from(
    hkdfSync("sha256", segreto as string, "erp-ascensori", scopo, 32),
  );
}

/** `v1:<iv>:<tag>:<testo cifrato>` (base64). */
export function cifra(
  testo: string,
  scopo: string,
  segreto: string | undefined = process.env.CHIAVE_CIFRATURA,
): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chiave(scopo, segreto), iv);
  const ct = Buffer.concat([c.update(testo, "utf8"), c.final()]);
  return [
    "v1",
    iv.toString("base64"),
    c.getAuthTag().toString("base64"),
    ct.toString("base64"),
  ].join(":");
}

export function decifra(
  blob: string,
  scopo: string,
  segreto: string | undefined = process.env.CHIAVE_CIFRATURA,
): string {
  const [v, iv, tag, ct] = blob.split(":");
  if (v !== "v1" || !iv || !tag || ct === undefined)
    throw new Error("Formato cifrato non riconosciuto");
  const d = createDecipheriv(
    "aes-256-gcm",
    chiave(scopo, segreto),
    Buffer.from(iv, "base64"),
  );
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    d.update(Buffer.from(ct, "base64")),
    d.final(),
  ]).toString("utf8");
}
