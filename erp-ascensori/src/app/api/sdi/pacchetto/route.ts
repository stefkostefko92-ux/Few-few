// Пакет XML за посредника (docs/spec/sdi-ricevute.md): избраните годни
// фактури в един ZIP — всеки файл е същият като единичното сваляне.
// Неготовите остават извън пакета, с причината в `ESCLUSE.txt`.

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { NextResponse } from "next/server";
import { corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { creaZip, nomeVoceSicuro, type VoceZip } from "@/lib/zip";
import { generaFileSdi, verificaFileSdi } from "@/lib/sdi/esporta";
import { FATTURE_PER_PACCHETTO } from "@/lib/sdi/ricevute";

export const runtime = "nodejs";
export const maxDuration = 60;

const schema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(FATTURE_PER_PACCHETTO),
});

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("DIREZIONE");
  const { ids } = await corpoValidato(req, schema);
  const lotto = randomUUID();
  const voci: VoceZip[] = [];
  const escluse: string[] = [];
  const enc = new TextEncoder();
  for (const id of [...new Set(ids)]) {
    const v = await verificaFileSdi(s, id);
    if (!v) continue;
    if (v.stornata || v.problemi.length) {
      escluse.push(
        `${v.numero}: ${v.stornata ? "stornata, mai trasmessa" : v.problemi.join("; ")}`,
      );
      continue;
    }
    const { nomeFile, xml } = await generaFileSdi(s, id, v.f, lotto);
    voci.push({ nome: nomeVoceSicuro(nomeFile), dati: enc.encode(xml) });
  }
  if (!voci.length)
    throw new ErroreHttp(
      422,
      "Nessuna fattura pronta per lo SdI" +
        (escluse.length ? `: ${escluse.join(" · ")}` : ""),
    );
  if (escluse.length)
    voci.push({
      nome: "ESCLUSE.txt",
      dati: enc.encode(
        `Fatture escluse dal pacchetto (da completare):\r\n${escluse.join("\r\n")}\r\n`,
      ),
    });
  const quando = new Date();
  const stampo = quando.toISOString().slice(0, 16).replace(/[-:T]/g, "");
  return new NextResponse(Buffer.from(creaZip(voci, quando)), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="fatture_sdi_${stampo}.zip"`,
      "Cache-Control": "private, no-store",
      "X-Fatture-Incluse": String(voci.length - (escluse.length ? 1 : 0)),
      "X-Fatture-Escluse": String(escluse.length),
    },
  });
});
