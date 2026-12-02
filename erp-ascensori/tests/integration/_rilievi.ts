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

/** Офертата, както API-то на Rilievi я дава (етап 2); `BOZZA` не излиза никога. */
export interface PreventivoFinto {
  id: string;
  numero: number;
  data: string;
  validitaGiorni: number;
  stato: "BOZZA" | "INVIATO" | "ACCETTATO" | "RIFIUTATO";
  statoIl: string | null;
  aggiornatoIl: string;
  cliente: {
    nome: string;
    indirizzo: string | null;
    piva: string | null;
    email: string | null;
  };
  oggetto: string;
  impianto: string | null;
  scheda: { id: string; matricola: string | null } | null;
  righe: {
    codice: string | null;
    descrizione: string;
    unita: string | null;
    quantita: number;
    prezzo: number;
    sconto: number;
    iva: number;
  }[];
  note: string | null;
  condizioni: string | null;
  imponibile: number;
  imposta: number;
  totale: number;
}

export class RilieviFinto {
  schede: SchedaFinta[] = [];
  modalita: Modalita = "ok";
  /** Редове на страница в търсенето (истинското API — 100). */
  perPagina = 100;
  preventivi: PreventivoFinto[] = [];
  /** Ключът има ли правото „Preventivi“ / „Schede“ (етап 2). */
  ambitoPreventivi = true;
  ambitoSchede = true;
  /** Подменен отговор: поискана оферта → друга (недоверен Rilievi). */
  sostituisci: Record<string, string> = {};
  /** Заявките към офертите — за да се мери, колко пъти гестионалът пита. */
  richiestePreventivi = 0;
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
      if (u.pathname.startsWith("/api/v1/preventivi")) {
        this.richiestePreventivi++;
        if (!this.ambitoPreventivi)
          return json(403, { errore: "ambito_mancante" });
        const visibili = this.preventivi.filter((p) => p.stato !== "BOZZA");
        if (u.pathname === "/api/v1/preventivi") {
          const q = (u.searchParams.get("q") ?? "").toLowerCase();
          const sch = u.searchParams.get("scheda");
          const righe = visibili.filter(
            (p) =>
              (!sch || p.scheda?.id === sch) &&
              `${p.numero} ${p.cliente.nome} ${p.oggetto}`
                .toLowerCase()
                .includes(q),
          );
          return json(200, {
            totale: righe.length,
            pagina: 1,
            pagine: 1,
            preventivi: righe.map((p) => ({
              id: p.id,
              numero: p.numero,
              data: p.data,
              cliente: p.cliente.nome,
              oggetto: p.oggetto,
              totale: p.totale,
              stato: p.stato,
              statoIl: p.statoIl,
              scheda: p.scheda?.id ?? null,
              aggiornatoIl: p.aggiornatoIl,
            })),
          });
        }
        const mp = /^\/api\/v1\/preventivi\/([a-z0-9]+)$/.exec(u.pathname);
        const chiesto = mp ? (this.sostituisci[mp[1]] ?? mp[1]) : null;
        const p = chiesto ? visibili.find((x) => x.id === chiesto) : undefined;
        if (!p) return json(404, { errore: "non_trovata" });
        return json(200, p);
      }
      if (u.pathname.startsWith("/api/v1/schede") && !this.ambitoSchede)
        return json(403, { errore: "ambito_mancante" });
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
