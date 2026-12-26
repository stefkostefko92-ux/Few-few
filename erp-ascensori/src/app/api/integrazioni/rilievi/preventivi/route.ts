// Офертите в Rilievi (docs/spec/rilievi.md, етап 2): търсене или офертите на
// една карта, с кои се внасят и кои вече живеят тук. Без черновите.

import { ok, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { elencoPreventiviRilievi } from "@/lib/rilievi-preventivi-db";

export const GET = gestito(async (req) => {
  const s = await richiedeRuolo("OPERATORE");
  const u = new URL(req.url);
  const scheda = u.searchParams.get("scheda");
  return ok(
    await elencoPreventiviRilievi(s, {
      q: u.searchParams.get("q")?.trim().slice(0, 100) || null,
      p: Math.min(10_000, Math.max(1, Number(u.searchParams.get("p")) || 1)),
      scheda: scheda && /^[a-z0-9]{8,40}$/.test(scheda) ? scheda : null,
    }),
  );
});
