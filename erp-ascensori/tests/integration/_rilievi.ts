// Фалшив Rilievi Impianti за тестовете на връзката (docs/spec/rilievi.md):
// същите два маршрута като истинското API v1 (`/api/v1/schede`,
// `/api/v1/schede/:id`), с ключ `Authorization: Bearer rk_…`. Скриптирано:
// тестът казва дали да откаже ключа, да падне, да върне чужда форма.

import { createServer, type Server } from "node:http";

export const CHIAVE_OK = `rk_test12345678_${"T".repeat(43)}`;

export interface SchedaFinta {
  id: string;
  matricola: string | null;
  aggiornataIl: string;
  campi: Record<string, unknown>;
}

export type Modalita = "ok" | "401" | "429" | "500" | "malformata";

export class RilieviFinto {
  schede: SchedaFinta[] = [];
  modalita: Modalita = "ok";
  /** Редове на страница в търсенето (истинското API — 100). */
  perPagina = 100;
  richieste = 0;
  private server: Server | null = null;

  avvia(porta: number): Promise<void> {
    this.server = createServer((req, res) => {
      this.richieste++;
      const json = (status: number, corpo: unknown) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(corpo));
      };
      if (
        req.headers.authorization !== `Bearer ${CHIAVE_OK}` ||
        this.modalita === "401"
      )
        return json(401, { errore: "non_autorizzato" });
      if (this.modalita === "429")
        return json(429, { errore: "troppe_richieste" });
      if (this.modalita === "500") return json(500, { errore: "interno" });
      if (this.modalita === "malformata")
        return json(200, { qualcosa: "altro" });
      const u = new URL(req.url ?? "/", "http://x");
      if (u.pathname === "/api/v1/schede") {
        const q = (u.searchParams.get("q") ?? "").toLowerCase();
        const righe = this.schede.filter((s) =>
          (s.matricola ?? "")
            .toLowerCase()
            .replace(/\s/g, "")
            .includes(q.replace(/\s/g, "")),
        );
        const pagine = Math.max(1, Math.ceil(righe.length / this.perPagina));
        const p = Math.min(
          pagine,
          Math.max(1, Number(u.searchParams.get("p")) || 1),
        );
        const pagina = righe.slice(
          (p - 1) * this.perPagina,
          p * this.perPagina,
        );
        return json(200, {
          totale: righe.length,
          pagina: p,
          pagine,
          schede: pagina.map((s) => ({
            id: s.id,
            matricola: s.matricola,
            indirizzo: (s.campi.indirizzo as string) ?? null,
            marca: (s.campi.marca as string) ?? null,
            data: "2026-11-30",
            aggiornataIl: s.aggiornataIl,
          })),
        });
      }
      const m = /^\/api\/v1\/schede\/([a-z0-9]+)$/.exec(u.pathname);
      const s = m ? this.schede.find((x) => x.id === m[1]) : undefined;
      if (!s) return json(404, { errore: "non_trovata" });
      return json(200, {
        id: s.id,
        data: "2026-11-30",
        aggiornataIl: s.aggiornataIl,
        campi: { ...s.campi, matricola: s.matricola },
      });
    });
    return new Promise((ok) => this.server!.listen(porta, "127.0.0.1", ok));
  }

  ferma(): Promise<void> {
    return new Promise((ok) =>
      this.server ? this.server.close(() => ok()) : ok(),
    );
  }
}
