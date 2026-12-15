// Галерията на PDF-ите — инструмент за ПРЕГЛЕД, не тест (npm run pdf:galleria). Прави по един реалистичен
// документ от всеки вид от менюто „Documenti“ (рапорт, бон, протокол, оферта, табела) и ги пише в
// `<repo>/.tmp/galleria-pdf/rilievi/` заедно с PNG на всяка страница (pdftoppm). От тях гестионалът ERP
// Ascensori взима облика на своите документи (решение на собственика, 2.12.2026) — затова живее до
// тестовете: типовете се проверяват заедно с тях. Данните са измислени; печат и подписи — примерни.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { intestazioneDi } from '../src/aziende/dati.js';
import { parseBuono } from '../src/buoni/form.js';
import { renderBuonoPdf, type FirmaPdf } from '../src/buoni/pdf.js';
import { modelloDi } from '../src/cartelli/modelli.js';
import { renderCartello } from '../src/cartelli/pdf.js';
import { viewHelpers } from '../src/http/view.js';
import { translatorFor } from '../src/i18n.js';
import type { InterventoFull } from '../src/interventi/service.js';
import { renderInterventoPdf } from '../src/interventi/pdf.js';
import { modelloInformativaPreventivi } from '../src/legale/informativa.js';
import { parsePreventivo } from '../src/preventivi/form.js';
import { renderPreventivoPdf } from '../src/preventivi/pdf.js';
import type { VerbaleFull } from '../src/verbali/service.js';
import { renderVerbalePdf } from '../src/verbali/pdf.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = process.argv[2] ?? join(ROOT, '.tmp', 'galleria-pdf', 'rilievi');
const fontDir = process.env.PDF_FONT_DIR ?? '/usr/share/fonts/truetype/dejavu';
const t = translatorFor('it');
const fmt = viewHelpers('it');
const AZIENDA = 'Ascensori Rossi S.r.l.';
const intestazione = {
  nome: AZIENDA,
  righe: [
    'Via Roma 1, 20121 Milano (MI)',
    'Tel. 02 1234567 – info@ascensorirossi.it',
    'P. IVA 01234567890',
  ],
};
const firmaTecnico = { s: [[10, 150, 120, 40, 260, 160, 380, 90]] };
const firmaCliente = { s: [[30, 120, 200, 60, 420, 150, 560, 70]] };
const aziendaRow = {
  id: 'a',
  name: AZIENDA,
  logoType: null,
  logoWidth: null,
  logoHeight: null,
  logoUpdatedAt: null,
};
const oggi = new Date('2026-12-02T00:00:00Z');

function intervento(): InterventoFull {
  return {
    id: 'galleria',
    aziendaId: 'a',
    numero: 42,
    data: oggi,
    oraArrivo: '09:10',
    oraFine: '11:45',
    tecnici: 'Luca Bianchi, Marco Verdi',
    indirizzo: 'Via Monte Santo 8',
    citta: 'Milano',
    matricola: 'MI 2019/0042',
    numeroImpianto: '55',
    motivo: 'guasto',
    segnalazione: 'Cabina ferma al piano 3, porte che non si chiudono.',
    trovato: 'fermo',
    lavori: [
      {
        parte: 'porteCabina',
        azione: 'regolazione',
        descrizione: 'Regolazione del contatto porta cabina',
        quantita: '',
      },
      {
        parte: 'portePiano',
        azione: 'sostituzione',
        descrizione: 'Sostituzione della serratura al piano 3',
        quantita: '1',
      },
      {
        parte: 'quadro',
        azione: 'controllo',
        descrizione: 'Verifica dei circuiti di sicurezza',
        quantita: '',
      },
    ],
    esito: 'servizio',
    prove: true,
    oreTecnico: '2.5',
    oreTotali: '5',
    note: 'Consigliata la sostituzione delle altre serrature.',
    firmaTecnico,
    firmaTecnicoNome: 'Luca Bianchi',
    firmaCliente,
    firmaClienteNome: 'Anna Neri (amministratore)',
    confermatoAt: new Date('2026-12-02T10:50:00Z'),
    impronta: 'a1'.repeat(32),
    sigillo: 'b2'.repeat(32),
    confermatoById: null,
    createdById: null,
    updatedById: null,
    createdAt: oggi,
    updatedAt: oggi,
    azienda: aziendaRow,
    createdBy: null,
    updatedBy: null,
    confermatoBy: { name: 'Luca Bianchi' },
  } as unknown as InterventoFull;
}

function verbale(): VerbaleFull {
  return {
    id: 'galleria',
    aziendaId: 'a',
    data: oggi,
    indirizzo: 'Via Monte Santo 8, Milano',
    buono: 'BL 118',
    parti: {
      macchinario: { s: 'completo', n: 'Argano nuovo gearless' },
      quadro: { s: 'completo', n: 'Quadro VVVF' },
      porte: { s: 'riserva', n: 'Serratura piano 2 da sostituire' },
      cabina: { s: 'completo' },
      finiture: { s: 'nonPrevisto' },
    },
    documenti: {
      schemi: 'si',
      manuale: 'si',
      dichiarazione: 'si',
      certificati: 'no',
      chiavi: 'na',
    },
    esito: 'conRiserve',
    riserve: 'Sostituire una serratura al piano 2 entro 15 giorni.',
    schedaId: null,
    firmaTecnico,
    firmaTecnicoNome: 'Luca Bianchi',
    firmaSupervisore: firmaCliente,
    firmaSupervisoreNome: 'Ing. Paolo Gialli',
    confermatoAt: new Date('2026-12-02T15:00:00Z'),
    impronta: 'c3'.repeat(32),
    sigillo: 'd4'.repeat(32),
    firmaTecnicoHash: 'e5'.repeat(32),
    firmaSupervisoreHash: 'f6'.repeat(32),
    confermatoById: null,
    createdById: null,
    updatedById: null,
    createdAt: oggi,
    updatedAt: oggi,
    azienda: aziendaRow,
    scheda: null,
    createdBy: null,
    updatedBy: null,
    confermatoBy: { name: 'Luca Bianchi' },
  } as unknown as VerbaleFull;
}

function buono() {
  let n = 0;
  const parsed = parseBuono(
    {
      numero: '118',
      committente: 'Condominio Via Monte Santo 8',
      indirizzo: 'Via Monte Santo 8, Milano',
      matricola: 'MI 2019/0042',
      riferimento: 'Ordine 4512',
      responsabile: 'Mario Rossi',
      inizioPrevisto: '2026-11-16',
      finePrevista: '2026-11-27',
      pos: 'si',
      note: 'Chiavi dal portiere.',
      'lav-0-parte': 'quadro',
      'lav-0-descrizione': 'Smontaggio del quadro esistente',
      'lav-0-stato': 'fatto',
      'lav-0-data': '2026-11-16',
      'lav-1-parte': 'quadro',
      'lav-1-descrizione': 'Montaggio del quadro nuovo',
      'lav-1-stato': 'fatto',
      'lav-1-data': '2026-11-18',
      'lav-2-parte': 'argano',
      'lav-2-descrizione': 'Sostituzione dell’argano',
      'lav-2-stato': 'inCorso',
      'mat-0-descrizione': 'Quadro di manovra VVVF',
      'mat-0-quantita': '1',
      'mat-0-fornitore': 'Fornitore Quadri',
      'mat-1-descrizione': 'Argano gearless 630 kg',
      'mat-1-quantita': '1',
      'ver-paracadute-esito': 'positivo',
      tecnici: 'Bianchi, Verdi',
    },
    () => (n++).toString(16).padStart(8, '0'),
  );
  if (!parsed.ok) throw new Error(`buono: ${JSON.stringify(parsed.errors)}`);
  return parsed.data;
}

function preventivo() {
  const body: Record<string, string> = {
    cliente: 'Condominio Via Monte Santo 8',
    clienteIndirizzo: 'Via Monte Santo 8, 20121 Milano',
    clientePiva: '80012345678',
    oggetto: 'Sostituzione del quadro di manovra',
    impianto: 'Matricola MI 2019/0042 · N° 55',
    data: '2026-12-02',
    note: 'Escluse opere murarie.',
    condizioni: 'Pagamento: 30% all’ordine, saldo a fine lavori.\nGaranzia: 24 mesi.',
  };
  const righe = [
    ['Quadro di manovra VVVF', '1', '4.850,00', '', '22'],
    ['Cablaggio vano e cabina', '1', '1.200,00', '10', '22'],
    ['Manodopera di montaggio (ore)', '16', '45,00', '', '22'],
  ];
  righe.forEach(([d, q, p, s, i], k) => {
    body[`r-${k}-descrizione`] = d!;
    body[`r-${k}-quantita`] = q!;
    body[`r-${k}-prezzo`] = p!;
    body[`r-${k}-sconto`] = s!;
    body[`r-${k}-iva`] = i!;
  });
  const parsed = parsePreventivo(body);
  if (!parsed.ok) throw new Error(`preventivo: ${JSON.stringify(parsed.errors)}`);
  return parsed.data;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const base = { t, fmt, fontDir, logo: null };
  const documenti: Array<[string, Promise<Buffer>]> = [
    ['rapporto-intervento', renderInterventoPdf(intervento(), base)],
    [
      'buono-di-lavoro',
      renderBuonoPdf(buono(), {
        ...base,
        azienda: {
          name: AZIENDA,
          buonoCodice: 'Mod. 05 rev. 2',
          buonoClausola: 'La ditta conferma di aver ricevuto il piano di sicurezza del cantiere.',
        },
        firme: new Map<string, FirmaPdf>(),
        impronta: null,
        generatoIl: oggi,
      }),
    ],
    ['verbale-chiusura-azienda', renderVerbalePdf(verbale(), { ...base, copia: 'azienda' })],
    [
      'preventivo',
      renderPreventivoPdf(preventivo(), {
        ...base,
        intestazione,
        numero: 12,
        generatoIl: oggi,
        informativa: modelloInformativaPreventivi({ name: AZIENDA, datiSocietari: null }),
      }),
    ],
    [
      'cartello-fermo-impianto',
      renderCartello(
        modelloDi('blu'),
        {
          data: '02/12/2026',
          indirizzo: 'Via Monte Santo 8',
          citta: 'Milano',
          ubicazione: 'Scala B',
          testo: 'L’impianto è fermo per lavori di ammodernamento. Ci scusiamo per il disagio.',
        },
        { intestazione: intestazioneDi(AZIENDA, null), logo: null },
        fontDir,
      ),
    ],
  ];
  for (const [nome, pdf] of documenti) {
    const file = join(OUT, `${nome}.pdf`);
    writeFileSync(file, await pdf);
    const r = spawnSync('pdftoppm', ['-png', '-r', '70', file, join(OUT, nome)]);
    console.log(`${r.status === 0 ? '✓' : '✗ (pdftoppm)'} ${file}`);
  }
}

await main();
