// Идемпотентен seed: демо данни на италиански (upsert по уникален ключ).
//   npx prisma db push && npm run db:seed
// Демо вход: master@erp-ascensori.local / Ascensori!2026

import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";

/**
 * Идемпотентно създаване по НЕуникален критерий.
 *
 * `upsert` вече не става за тези модели: уникалността им е съставна
 * `[tenantId, numero]` (или `[tenantId, matricola]` и т.н.), а Prisma не приема
 * съставен уникален ключ в `where`, когато част от него е `null` — а точно
 * `null` е стойността при еднофирмената демо инсталация.
 */
async function creaSeMancante<T extends { id: string }>(
  delegato: {
    findFirst(a: { where: object }): Promise<T | null>;
    create(a: { data: object }): Promise<T>;
  },
  where: object,
  data: object,
): Promise<T> {
  return (
    (await delegato.findFirst({ where })) ?? (await delegato.create({ data }))
  );
}

const prisma = new PrismaClient();

const OGGI = new Date();
function fraGiorni(n: number): Date {
  return new Date(OGGI.getTime() + n * 86_400_000);
}

async function main() {
  // ── Потребители (по един на всяко от 7-те нива) ──────────────────────────
  const password = await bcrypt.hash("Ascensori!2026", 10);
  const utenti: [string, string, string, string][] = [
    ["master@erp-ascensori.local", "Marco", "Ferrari", "MASTER"],
    ["admin@erp-ascensori.local", "Anna", "Ricci", "ADMIN"],
    ["direzione@erp-ascensori.local", "Paolo", "Colombo", "DIREZIONE"],
    ["responsabile@erp-ascensori.local", "Laura", "Greco", "RESPONSABILE"],
    ["tecnico@erp-ascensori.local", "Giuseppe", "Esposito", "TECNICO"],
    ["operatore@erp-ascensori.local", "Sara", "Romano", "OPERATORE"],
    ["cliente@erp-ascensori.local", "Franco", "Marino", "CLIENTE"],
  ];
  for (const [email, nome, cognome, ruolo] of utenti) {
    await prisma.user.upsert({
      where: { email },
      update: {},
      create: {
        email,
        password,
        nome,
        cognome,
        ruolo: ruolo as never,
      },
    });
  }
  const master = await prisma.user.findUniqueOrThrow({
    where: { email: "master@erp-ascensori.local" },
  });

  // ── Dati azienda (cedente/prestatore) ────────────────────────────────────
  // Без тях демото прави PDF, но не и електронна фактура — а именно XML-ът е
  // това, което прави фактурата издадена.
  await creaSeMancante(
    prisma.datiAzienda,
    { tenantId: null },
    {
      ragioneSociale: "Ascensori Demo S.r.l.",
      partitaIva: "12345678903",
      codiceFiscale: "12345678903",
      regimeFiscale: "RF01",
      indirizzo: "Via dell'Industria 7",
      cap: "20090",
      citta: "Segrate",
      provincia: "MI",
      telefono: "+39 02 9876543",
      email: "amministrazione@ascensoridemo.it",
      pec: "ascensoridemo@pec.it",
      iban: "IT60X0542811101000000123456",
      // Кодът SIA за Ri.Ba. — измислен за демото, дава го банката.
      codiceSia: "DEM01",
      rea: "MI-1234567",
      capitaleSociale: "50.000,00 €",
      notePiePagina:
        "Pagamento a 30 giorni data fattura. Interessi di mora ex D.Lgs. 231/2002.",
      // Адресът е попълнен, изпращането е ИЗКЛЮЧЕНО. Демо база, която сама
      // започва да праща поща, защото някой я е заредил, е точно повредата,
      // която флагът съществува да предотврати.
      emailAvvisi: "manutenzione@ascensoridemo.it",
      avvisiAttivi: false,
    },
  );

  // ── Amministratori ───────────────────────────────────────────────────────
  const datiAmministratori = [
    {
      chiave: "studio-bianchi",
      tipo: "SOCIETA",
      nome: "Studio",
      ragioneSociale: "Studio Bianchi Amministrazioni S.r.l.",
      // Само цифри: SDI очаква `IdCodice` без представката за държава — тя е
      // отделен елемент (`IdPaese`).
      partitaIva: "01234567890",
      pec: "bianchi@pec.it",
      email: "info@studiobianchi.it",
      telefono: "+39 02 1234567",
      indirizzo: "Via Roma 12",
      citta: "Milano",
      cap: "20121",
      provincia: "MI",
      codiceSdi: "SUBM70N",
    },
    {
      chiave: "rossi-mario",
      tipo: "PERSONA_FISICA",
      nome: "Mario",
      cognome: "Rossi",
      codiceFiscale: "RSSMRA70A01F205X",
      email: "mario.rossi@example.it",
      telefono: "+39 333 1112223",
      indirizzo: "Corso Buenos Aires 45",
      citta: "Milano",
      cap: "20124",
      provincia: "MI",
      // Без свой код: документът стига през PEC-а.
      pec: "mario.rossi@pec.it",
    },
  ];
  const amministratori = [];
  for (const a of datiAmministratori) {
    const esistente = await prisma.amministratore.findFirst({
      where: { nome: a.nome, cognome: a.cognome ?? undefined },
    });
    amministratori.push(
      esistente ??
        (await prisma.amministratore.create({
          data: {
            tipo: a.tipo as never,
            nome: a.nome,
            cognome: a.cognome,
            ragioneSociale: a.ragioneSociale,
            partitaIva: a.partitaIva,
            codiceFiscale: a.codiceFiscale,
            pec: a.pec,
            email: a.email,
            telefono: a.telefono,
            indirizzo: a.indirizzo,
            citta: a.citta,
            cap: a.cap,
            provincia: a.provincia,
            codiceSdi: a.codiceSdi,
          },
        })),
    );
  }

  // Демо клиентът е студиото на първия администратор: „Area cliente" показва
  // неговите кондоминиуми, импианти и фактури. Връзката се слага само ако
  // липсва — сийдът не пренаписва ръчно сменено.
  await prisma.user.updateMany({
    where: { email: "cliente@erp-ascensori.local", amministratoreId: null },
    data: { amministratoreId: amministratori[0].id },
  });

  // ── Condomini ────────────────────────────────────────────────────────────
  const datiCondomini = [
    // Данъчният номер и адресът за е-фактурата са НА КОНДОМИНИУМА: той е
    // получателят, студиото само го представлява.
    {
      nome: "Condominio Torre Aurora",
      indirizzo: "Via Torino 8",
      citta: "Milano",
      cap: "20123",
      provincia: "MI",
      codiceFiscale: "97123456789",
      pec: "torreaurora@pec.it",
      unitaImmobiliari: 42,
      // Банката на длъжника за Ri.Ba. (само ABI/CAB — сметката не трябва).
      abiAppoggio: "03069",
      cabAppoggio: "09400",
      amministratoreId: amministratori[0].id,
    },
    {
      nome: "Residenza Parco Verde",
      indirizzo: "Viale dei Giardini 25",
      citta: "Monza",
      cap: "20900",
      provincia: "MB",
      codiceFiscale: "97987654321",
      unitaImmobiliari: 18,
      amministratoreId: amministratori[1].id,
    },
  ];
  const condomini = [];
  for (const c of datiCondomini) {
    const esistente = await prisma.condominio.findFirst({
      where: { nome: c.nome },
    });
    condomini.push(esistente ?? (await prisma.condominio.create({ data: c })));
  }

  // ── Impianti ─────────────────────────────────────────────────────────────
  const datiImpianti = [
    {
      matricola: "MI-2024-0158",
      marca: "Schindler",
      modello: "3300",
      anno: 2018,
      portata: 630,
      fermate: 8,
      stato: "ATTIVO",
      indirizzo: "Via Torino 8, Milano",
      piano: "Locale macchine in copertura",
      dataInstallazione: new Date("2018-05-14"),
      // Правната самоличност: номерът от Общината е този, който контролният
      // орган търси — вътрешният ни номер не му говори нищо.
      matricolaComune: "MI-2018-04412",
      comune: "Milano",
      dataComunicazione: new Date("2018-05-22"),
      tipo: "ASCENSORE",
      regime: "DIRETTIVA_2014_33",
      persone: 8,
      velocita: "1.000",
      organismoNotificato: "Organismo Notificato 0407",
      manutentoreDal: new Date("2018-06-01"),
      // Същите дати като проверката по-долу (24 месеца, чл. 13): иначе
      // детайлът показваше три различни „следващи проверки".
      ultimaRevisione: fraGiorni(-685),
      prossimaRevisione: fraGiorni(45),
      condominioId: condomini[0].id,
      amministratoreId: amministratori[0].id,
    },
    {
      matricola: "MI-2024-0159",
      marca: "KONE",
      modello: "MonoSpace 500",
      anno: 2020,
      portata: 1000,
      fermate: 12,
      stato: "MANUTENZIONE",
      indirizzo: "Via Torino 8, Milano — scala B",
      condominioId: condomini[0].id,
      amministratoreId: amministratori[0].id,
      prossimaRevisione: fraGiorni(20),
    },
    {
      matricola: "MB-2023-0044",
      marca: "Otis",
      modello: "Gen2",
      anno: 2015,
      portata: 480,
      fermate: 5,
      stato: "ATTIVO",
      indirizzo: "Viale dei Giardini 25, Monza",
      condominioId: condomini[1].id,
      amministratoreId: amministratori[1].id,
      // Заварена уредба: за нея важи преходният режим, не директивата.
      regime: "PREESISTENTE",
      matricolaComune: "MB-1998-00219",
      comune: "Monza",
      organismoNotificato: "ASL Monza e Brianza",
      ultimaRevisione: fraGiorni(-200),
      prossimaRevisione: fraGiorni(530),
    },
  ];
  const impianti = [];
  for (const i of datiImpianti) {
    impianti.push(
      await creaSeMancante(
        prisma.impianto,
        { matricola: i.matricola, tenantId: null },
        i,
      ),
    );
  }

  // ── Scadenze ─────────────────────────────────────────────────────────────
  for (const [idx, imp] of impianti.entries()) {
    const esistente = await prisma.scadenzaImpianto.findFirst({
      where: { impiantoId: imp.id, tipo: "revisione" },
    });
    if (!esistente) {
      await prisma.scadenzaImpianto.create({
        data: {
          impiantoId: imp.id,
          tipo: "revisione",
          // Срокът е следващата проверка на самия импиант — едно число.
          dataScadenza: imp.prossimaRevisione ?? fraGiorni(25 + idx * 40),
        },
      });
    }
  }

  // ── Dipendenti ───────────────────────────────────────────────────────────
  const datiDipendenti = [
    {
      nome: "Giuseppe",
      cognome: "Esposito",
      tipo: "TECNICO",
      patente: "B",
      specializzazioni: ["Schindler", "KONE"],
      dataAssunzione: new Date("2019-03-01"),
    },
    {
      nome: "Luca",
      cognome: "Moretti",
      tipo: "TECNICO",
      patente: "B",
      specializzazioni: ["Otis"],
      dataAssunzione: new Date("2021-09-15"),
    },
    {
      nome: "Elena",
      cognome: "Gallo",
      tipo: "MAGAZZINIERE",
      specializzazioni: [],
      dataAssunzione: new Date("2020-01-10"),
    },
  ];
  const dipendenti = [];
  for (const d of datiDipendenti) {
    const esistente = await prisma.dipendente.findFirst({
      where: { nome: d.nome, cognome: d.cognome },
    });
    dipendenti.push(
      esistente ?? (await prisma.dipendente.create({ data: d as never })),
    );
  }

  // ── Assegnazione + Automezzo ─────────────────────────────────────────────
  const assegnazione = await prisma.assegnazioneTecnico.findFirst({
    where: { impiantoId: impianti[0].id, dipendenteId: dipendenti[0].id },
  });
  if (!assegnazione) {
    await prisma.assegnazioneTecnico.create({
      data: { impiantoId: impianti[0].id, dipendenteId: dipendenti[0].id },
    });
  }
  await creaSeMancante(
    prisma.automezzo,
    { targa: "GA123BC", tenantId: null },
    {
      targa: "GA123BC",
      marca: "Fiat",
      modello: "Doblò",
      chilometraggio: 84500,
      scadenzaRevisione: fraGiorni(30),
      scadenzaAssicurazione: fraGiorni(120),
      scadenzaTagliando: fraGiorni(10),
      stato: "rosso",
      conducenteId: dipendenti[0].id,
    },
  );

  // ── Cottimista + Squadra ─────────────────────────────────────────────────
  let cottimista = await prisma.cottimista.findFirst({
    where: { ragioneSociale: "Impianti Verticali S.n.c." },
  });
  cottimista ??= await prisma.cottimista.create({
    data: {
      ragioneSociale: "Impianti Verticali S.n.c.",
      tipo: "AZIENDA",
      partitaIva: "IT09876543210",
      telefono: "+39 02 7654321",
    },
  });
  const squadra = await prisma.squadra.findFirst({
    where: { nome: "Squadra Nord" },
  });
  if (!squadra) {
    await prisma.squadra.create({
      data: {
        nome: "Squadra Nord",
        cottimistiId: cottimista.id,
        capocantiere: "Antonio Leone",
        membri: ["Antonio Leone", "Davide Serra"],
      },
    });
  }

  // ── Magazzino ────────────────────────────────────────────────────────────
  const datiArticoli = [
    {
      codice: "FUNE-D10",
      nome: "Fune d'acciaio Ø10 mm (metro)",
      tipo: "COMPONENTI",
      categoria: "Funi",
      quantita: 120,
      sogliaMinima: 50,
      prezzoAcquisto: "4.20",
      prezzoVendita: "7.90",
    },
    {
      codice: "PULS-LED",
      nome: "Pulsante di piano LED",
      tipo: "COMPONENTI",
      categoria: "Pulsantiere",
      quantita: 8,
      sogliaMinima: 20,
      prezzoAcquisto: "12.50",
      prezzoVendita: "24.00",
      // Баркодът на кутията — за търсенето от телефона в буса.
      barcode: "8001234567890",
    },
    {
      codice: "OLIO-H68",
      nome: "Olio idraulico ISO VG 68 (lt)",
      tipo: "COMPONENTI",
      categoria: "Idraulica",
      quantita: 45,
      sogliaMinima: 30,
      prezzoAcquisto: "6.80",
      prezzoVendita: "11.50",
    },
  ];
  for (const a of datiArticoli) {
    await creaSeMancante(
      prisma.articoloMagazzino,
      { codice: a.codice, tenantId: null },
      {
        ...a,
        descrizione: a.nome,
      },
    );
  }

  // ── Il furgone del tecnico (docs/spec/magazzino-furgone.md) ───────────────
  // Демо техникът Е служителят-шофьор на GA123BC (иначе „Il mio furgone“ е
  // празно), а в буса има малко стока — заредена с трансфер: двете движения с
  // общ ключ са следата, наличността не е написана на ръка.
  await prisma.user.updateMany({
    where: { email: "tecnico@erp-ascensori.local", dipendenteId: null },
    data: { dipendenteId: dipendenti[0].id },
  });
  const furgoneDemo = await prisma.automezzo.findFirst({
    where: { targa: "GA123BC", tenantId: null },
  });
  if (
    furgoneDemo &&
    (await prisma.giacenzaAutomezzo.count({
      where: { automezzoId: furgoneDemo.id },
    })) === 0
  ) {
    const carichi: [string, number, number | null][] = [
      ["PULS-LED", 3, 2],
      ["OLIO-H68", 5, null],
    ];
    for (const [codice, q, minimo] of carichi) {
      const a = await prisma.articoloMagazzino.findFirst({
        where: { codice, tenantId: null },
      });
      if (!a || a.quantita < q) continue;
      const trasferimentoId = randomUUID();
      const nota = `Carico furgone ${furgoneDemo.targa}`;
      await prisma.$transaction([
        prisma.articoloMagazzino.update({
          where: { id: a.id },
          data: { quantita: { decrement: q } },
        }),
        prisma.giacenzaAutomezzo.create({
          data: {
            automezzoId: furgoneDemo.id,
            articoloId: a.id,
            quantita: q,
            sogliaMinima: minimo,
          },
        }),
        prisma.movimentoMagazzino.createMany({
          data: [
            {
              articoloId: a.id,
              tipo: "USCITA",
              quantita: q,
              trasferimentoId,
              nota,
            },
            {
              articoloId: a.id,
              tipo: "ENTRATA",
              quantita: q,
              trasferimentoId,
              nota,
              automezzoId: furgoneDemo.id,
            },
          ],
        }),
      ]);
    }
  }

  // ── Доставчици и поръчка (docs/spec/ordini-fornitore.md) ──────────────────
  // PULS-LED остава под минимума без поръчка — предложението има какво да
  // покаже; за въжето има изпратена поръчка, която чака стоката.
  const fornitoreRicambi = await creaSeMancante(
    prisma.fornitore,
    { ragioneSociale: "Ricambi Ascensori Nord S.r.l.", tenantId: null },
    {
      ragioneSociale: "Ricambi Ascensori Nord S.r.l.",
      partitaIva: "09876543210",
      email: "ordini@ricambinord.example",
      telefono: "02 5550 1234",
      indirizzo: "Via dell'Industria 4, 20090 Segrate (MI)",
    },
  );
  const fornitoreOleodinamica = await creaSeMancante(
    prisma.fornitore,
    { ragioneSociale: "Oleodinamica Lombarda S.p.A.", tenantId: null },
    {
      ragioneSociale: "Oleodinamica Lombarda S.p.A.",
      partitaIva: "01122334455",
      email: "vendite@oleolombarda.example",
    },
  );
  await prisma.articoloMagazzino.updateMany({
    where: {
      codice: { in: ["FUNE-D10", "PULS-LED"] },
      tenantId: null,
      fornitoreId: null,
    },
    data: { fornitoreId: fornitoreRicambi.id },
  });
  await prisma.articoloMagazzino.updateMany({
    where: { codice: "OLIO-H68", tenantId: null, fornitoreId: null },
    data: { fornitoreId: fornitoreOleodinamica.id },
  });
  const fune = await prisma.articoloMagazzino.findFirst({
    where: { codice: "FUNE-D10", tenantId: null },
  });
  await creaSeMancante(
    prisma.ordineFornitore,
    { numero: "OF-2026-0001", tenantId: null },
    {
      numero: "OF-2026-0001",
      fornitoreId: fornitoreRicambi.id,
      stato: "INVIATO",
      dataOrdine: fraGiorni(-4),
      inviatoAt: fraGiorni(-3),
      dataPrevista: fraGiorni(4),
      totale: "445.00",
      utenteId: master.id,
      righe: {
        create: [
          {
            articoloId: fune?.id ?? null,
            descrizione: "FUNE-D10 — Fune d'acciaio Ø10 mm (metro)",
            quantita: 100,
            prezzoUnitario: "4.2000",
          },
          {
            descrizione: "Trasporto",
            quantita: 1,
            prezzoUnitario: "25.0000",
          },
        ],
      },
    },
  );

  // ── Preventivo с voci ────────────────────────────────────────────────────
  const preventivo = await creaSeMancante(
    prisma.preventivo,
    { numero: "PRV-2026-0001", tenantId: null },
    {
      numero: "PRV-2026-0001",
      stato: "APPROVATO",
      oggetto: "Sostituzione funi di trazione impianto MI-2024-0158",
      impiantoId: impianti[0].id,
      amministratoreId: amministratori[0].id,
      utenteId: master.id,
      validitaGiorni: 30,
      totaleNetto: "1148.00",
      totaleIva: "252.56",
      totaleLordo: "1400.56",
    },
  );
  const vociEsistenti = await prisma.vocePreventivo.count({
    where: { preventivoId: preventivo.id },
  });
  if (vociEsistenti === 0) {
    await prisma.vocePreventivo.createMany({
      data: [
        {
          preventivoId: preventivo.id,
          descrizione: "Fune d'acciaio Ø10 mm",
          quantita: "60.00",
          prezzoUnitario: "7.90",
          aliquotaIva: "22.00",
          totale: "474.00",
          ordine: 0,
        },
        {
          preventivoId: preventivo.id,
          descrizione: "Manodopera specializzata (ore)",
          quantita: "12.00",
          prezzoUnitario: "48.00",
          aliquotaIva: "22.00",
          totale: "576.00",
          ordine: 1,
        },
        {
          preventivoId: preventivo.id,
          descrizione: "Smaltimento funi esauste",
          quantita: "1.00",
          prezzoUnitario: "98.00",
          aliquotaIva: "22.00",
          totale: "98.00",
          ordine: 2,
        },
      ],
    });
  }

  // ── Contratto di manutenzione ────────────────────────────────────────────
  // Сърцето на бизнеса: без договор демото показваше празни „Contratti" и
  // „Redditività". Датите на автоматизмите са в БЪДЕЩЕТО — сийдът не бива да
  // ражда ордини и фактури при първия нощен пуск (нито в тестовете).
  const contratto = await creaSeMancante(
    prisma.contratto,
    { numero: "CTR-2026-0001", tenantId: null },
    {
      numero: "CTR-2026-0001",
      stato: "ATTIVO",
      oggetto: "Manutenzione ordinaria impianti Condominio Torre Aurora",
      canone: "450.00",
      aliquotaIva: "22.00",
      periodicitaVisite: "MENSILE",
      periodicitaFatturazione: "TRIMESTRALE",
      dataInizio: fraGiorni(-120),
      dataFine: fraGiorni(610),
      rinnovoAutomatico: true,
      preavvisoMesi: 3,
      slaInterventoMin: 120,
      slaRipristinoOre: 24,
      condominioId: condomini[0].id,
      amministratoreId: amministratori[0].id,
      prossimaVisita: fraGiorni(12),
      prossimaFattura: fraGiorni(40),
    },
  );
  for (const imp of [impianti[0], impianti[1]])
    await prisma.contrattoImpianto.upsert({
      where: {
        contrattoId_impiantoId: {
          contrattoId: contratto.id,
          impiantoId: imp.id,
        },
      },
      update: {},
      create: { contrattoId: contratto.id, impiantoId: imp.id },
    });

  // ── Ordine di lavoro + storico ───────────────────────────────────────────
  const ordine = await creaSeMancante(
    prisma.ordineLavoro,
    { numero: "ODL-2026-0001", tenantId: null },
    {
      numero: "ODL-2026-0001",
      stato: "IN_LAVORO",
      priorita: "URGENTE",
      oggetto: "Sostituzione funi di trazione",
      descrizione:
        "Sostituzione completa delle funi come da preventivo approvato.",
      impiantoId: impianti[0].id,
      contrattoId: contratto.id,
      preventivoId: preventivo.id,
      tecnicoId: dipendenti[0].id,
      dataInizio: fraGiorni(-2),
    },
  );
  const storicoEsistente = await prisma.storicoStato.count({
    where: { ordineLavoroId: ordine.id },
  });
  if (storicoEsistente === 0) {
    await prisma.storicoStato.createMany({
      data: [
        {
          ordineLavoroId: ordine.id,
          statoNuovo: "BOZZA",
          utente: "Marco Ferrari",
        },
        {
          ordineLavoroId: ordine.id,
          statoPrecedente: "BOZZA",
          statoNuovo: "EMESSO",
          utente: "Marco Ferrari",
        },
        {
          ordineLavoroId: ordine.id,
          statoPrecedente: "EMESSO",
          statoNuovo: "CONFERMATO",
          utente: "Laura Greco",
        },
        {
          ordineLavoroId: ordine.id,
          statoPrecedente: "CONFERMATO",
          statoNuovo: "IN_LAVORO",
          utente: "Giuseppe Esposito",
          nota: "Inizio lavori in cantiere",
        },
      ],
    });
  }

  // ── Fattura + DDT ────────────────────────────────────────────────────────
  const fattura = await creaSeMancante(
    prisma.fattura,
    { numero: "FT-2026-0001", tenantId: null },
    {
      numero: "FT-2026-0001",
      tipo: "EMESSA",
      stato: "INVIATA",
      data: fraGiorni(-10),
      dataScadenza: fraGiorni(20),
      oggetto: "Acconto lavori sostituzione funi",
      // ПОЛУЧАТЕЛЯТ е кондоминиумът; администраторът остава за връзка.
      condominioId: condomini[0].id,
      amministratoreId: amministratori[0].id,
      ordineLavoroId: ordine.id,
      utenteId: master.id,
      // Кондоминиумът е заместник по данъка: удържа 4 % и внася вместо нас.
      ritenuta: true,
      ritenutaAliquota: "4.00",
      ritenutaTipo: "RT02",
      ritenutaCausale: "W",
      ritenutaImporto: "20.00",
      // Съгласувано демо: доставен документ ИМА прогресивен код, идентификатор
      // от SDI и дата на подаване. Иначе картата показва „Consegnata" с три
      // тирета и учи оператора, че полетата са без значение.
      statoSdi: "CONSEGNATA",
      progressivoInvio: "00001",
      identificativoSdi: "1234567890",
      dataInvioSdi: fraGiorni(-9),
      statoPagamento: "PARZIALE",
      totalePagato: "300.00",
      totaleNetto: "500.00",
      totaleIva: "110.00",
      totaleLordo: "610.00",
    },
  );
  // Частично постъпление — за да личи, че „платена" не е двоично състояние.
  if (
    (await prisma.pagamento.count({ where: { fatturaId: fattura.id } })) === 0
  ) {
    await prisma.pagamento.create({
      data: {
        fatturaId: fattura.id,
        data: fraGiorni(-2),
        importo: "300.00",
        modalita: "MP05",
        riferimento: "CRO 2026030412345",
      },
    });
  }
  if (
    (await prisma.notificaSdi.count({ where: { fatturaId: fattura.id } })) === 0
  ) {
    await prisma.notificaSdi.create({
      data: {
        fatturaId: fattura.id,
        tipo: "RC",
        dataOra: fraGiorni(-9),
        identificativoSdi: "1234567890",
        descrizione: "Ricevuta di consegna",
      },
    });
  }
  if (
    (await prisma.voceFattura.count({ where: { fatturaId: fattura.id } })) === 0
  ) {
    await prisma.voceFattura.create({
      data: {
        fatturaId: fattura.id,
        descrizione: "Acconto 40% su preventivo PRV-2026-0001",
        quantita: "1.00",
        prezzoUnitario: "500.00",
        aliquotaIva: "22.00",
        totale: "500.00",
        ordine: 0,
      },
    });
  }
  const ddt = await creaSeMancante(
    prisma.ddt,
    { numero: "DDT-2026-0001", tenantId: null },
    {
      numero: "DDT-2026-0001",
      data: fraGiorni(-3),
      causale: "vendita",
      destinatario: "Condominio Torre Aurora",
      indirizzoConsegna: "Via Torino 8, Milano",
      // Часът по чл. 1, ал. 3 D.P.R. 472/1996 — демото показва изряден
      // документ, не такъв, който при първото отваряне вика „непълен".
      inizioTrasporto: new Date(fraGiorni(-3).setHours(9, 15, 0, 0)),
      ordineLavoroId: ordine.id,
    },
  );

  // Без редове документът е непълен (липсва описанието на стоките) — и демото
  // го отваряше в червено.
  if ((await prisma.rigaDdt.count({ where: { ddtId: ddt.id } })) === 0)
    await prisma.rigaDdt.createMany({
      data: [
        {
          ddtId: ddt.id,
          descrizione: "Fune d'acciaio Ø10 mm",
          quantita: "60.00",
          um: "m",
          peso: "24.00",
          ordine: 0,
        },
        {
          ddtId: ddt.id,
          descrizione: "Morsetti serrafune",
          quantita: "12.00",
          um: "pz",
          peso: "1.80",
          ordine: 1,
        },
      ],
    });

  // ── Законова проверка (чл. 13 D.P.R. 162/1999) ───────────────────────────
  // Демото показва и двата случая: изрядна проверка и такава с предписания.
  if (
    (await prisma.verificaImpianto.count({
      where: { impiantoId: impianti[0].id },
    })) === 0
  ) {
    await prisma.verificaImpianto.create({
      data: {
        impiantoId: impianti[0].id,
        tipo: "PERIODICA",
        data: fraGiorni(-685),
        esito: "POSITIVO",
        organismo: "Organismo Notificato 0407",
        numeroVerbale: "VP-2025-1187",
        prossimaVerifica: fraGiorni(45),
      },
    });
  }
  if (
    (await prisma.verificaImpianto.count({
      where: { impiantoId: impianti[2].id },
    })) === 0
  ) {
    await prisma.verificaImpianto.create({
      data: {
        impiantoId: impianti[2].id,
        tipo: "PERIODICA",
        data: fraGiorni(-200),
        esito: "CON_PRESCRIZIONI",
        organismo: "ASL Monza e Brianza",
        numeroVerbale: "VP-2025-0442",
        prescrizioni: "Ripristinare l'illuminazione di emergenza in cabina.",
        scadenzaPrescrizioni: fraGiorni(-140),
        prossimaVerifica: fraGiorni(530),
      },
    });
  }

  // ── Reperibilità + chiamate (docs/spec/chiamate.md) ──────────────────────
  // Дежурство без дупки: седмични смени от понеделник 08:00, двама техници на
  // смени, от миналия понеделник 12 седмици напред — „кой е дежурен сега" има
  // отговор по всяко време, в което някой отвори демото.
  const tecniciDemo = dipendenti.filter((d) => d.tipo === "TECNICO");
  if (
    tecniciDemo.length >= 2 &&
    (await prisma.turnoReperibilita.count({ where: { tenantId: null } })) === 0
  ) {
    const lunedi = new Date();
    lunedi.setHours(8, 0, 0, 0);
    lunedi.setDate(lunedi.getDate() - ((lunedi.getDay() + 6) % 7) - 7);
    for (let s = 0; s < 13; s++) {
      const inizio = new Date(lunedi.getTime() + s * 7 * 86_400_000);
      await prisma.turnoReperibilita.create({
        data: {
          dipendenteId: tecniciDemo[s % 2].id,
          inizio,
          fine: new Date(inizio.getTime() + 7 * 86_400_000),
          note: "Turno settimanale (demo)",
        },
      });
    }
  }
  if ((await prisma.chiamata.count({ where: { tenantId: null } })) === 0) {
    const anno = new Date().getFullYear();
    const minutiFa = (m: number) => new Date(Date.now() - m * 60_000);
    await prisma.chiamata.create({
      data: {
        numero: `CH-${anno}-0001`,
        canale: "TELEFONO",
        tipo: "GUASTO_FERMO",
        ricevutaAt: minutiFa(25),
        impiantoId: impianti[1].id,
        descrizione:
          "La cabina resta ferma al piano terra con le porte aperte.",
        nomeChiamante: "Portineria",
        telefonoChiamante: "+39 02 5550101",
        registrataDa: "Demo",
      },
    });
    await prisma.chiamata.create({
      data: {
        numero: `CH-${anno}-0002`,
        canale: "QR",
        tipo: "GUASTO_IN_SERVIZIO",
        ricevutaAt: minutiFa(70),
        impiantoId: impianti[0].id,
        descrizione: "Rumore forte quando la cabina riparte dal terzo piano.",
        // Код за статуса с фиксирана демо стойност — 22 знака, като истинския.
        codicePubblico: "demoStatoSegnalazione1",
      },
    });
    await prisma.chiamata.create({
      data: {
        numero: `CH-${anno}-0003`,
        canale: "TELEFONO",
        tipo: "ALTRO",
        ricevutaAt: minutiFa(60 * 26),
        impiantoId: impianti[2].id,
        descrizione: "Richiesta di informazioni sulla prossima verifica.",
        stato: "CHIUSA",
        chiusaAt: minutiFa(60 * 25),
        esito: "Informazione data al telefono",
        registrataDa: "Demo",
      },
    });
  }

  // ── Guasti ricorrenti (docs/spec/guasti-ricorrenti.md) ───────────────────
  // impianti[1] спира за трети път за 90 дни (заедно с CH-0001 отгоре):
  // страницата и таблото имат какво да предупредят в демото.
  const annoGuasti = new Date().getFullYear();
  const giorniFa = (g: number, minuti = 0) =>
    new Date(Date.now() - g * 86_400_000 + minuti * 60_000);
  for (const g of [
    { n: "0004", tipo: "GUASTO_FERMO" as const, giorni: 12 },
    { n: "0005", tipo: "GUASTO_IN_SERVIZIO" as const, giorni: 41 },
  ]) {
    const numero = `CH-${annoGuasti}-${g.n}`;
    if (await prisma.chiamata.findFirst({ where: { numero, tenantId: null } }))
      continue;
    await prisma.chiamata.create({
      data: {
        numero,
        canale: "TELEFONO",
        tipo: g.tipo,
        ricevutaAt: giorniFa(g.giorni),
        impiantoId: impianti[1].id,
        descrizione:
          g.tipo === "GUASTO_FERMO"
            ? "Cabina ferma al secondo piano, porte chiuse."
            : "Porte di piano che si riaprono più volte.",
        stato: "CHIUSA",
        chiusaAt: giorniFa(g.giorni, 180),
        esito: "Ripristinato dal tecnico",
        registrataDa: "Demo",
      },
    });
  }

  // ── Giri di manutenzione (docs/spec/giri.md) ─────────────────────────────
  // Четири посещения в ТЕКУЩИЯ месец в две общини, три — още неразпределени:
  // страницата с обиколките има какво да покаже и да разпредели в демото.
  // Номерата са в отделна поредица (`ODL-<година>-09xx`), за да не се
  // сблъскат с номерата, които приложението ще дава.
  const ora = new Date();
  const anno = ora.getFullYear();
  const visiteDemo = [
    { n: 901, imp: impianti[0], giorno: 8, tecnico: null },
    { n: 902, imp: impianti[2], giorno: 8, tecnico: null },
    { n: 903, imp: impianti[0], giorno: 22, tecnico: null },
    { n: 904, imp: impianti[1], giorno: 15, tecnico: dipendenti[0] },
  ];
  for (const v of visiteDemo)
    await creaSeMancante(
      prisma.ordineLavoro,
      { numero: `ODL-${anno}-0${v.n}`, tenantId: null },
      {
        numero: `ODL-${anno}-0${v.n}`,
        stato: "EMESSO",
        priorita: "ORDINARIA",
        oggetto: `Manutenzione programmata — impianto ${v.imp.matricola}`,
        descrizione: "Visita periodica (demo).",
        dataInizio: new Date(anno, ora.getMonth(), v.giorno, 9),
        impiantoId: v.imp.id,
        tecnicoId: v.tecnico?.id,
      },
    );

  // Броячът трябва да е след издадения код: иначе следващата фактура получава
  // 00001 наново и SDI я отхвърля като дубликат.
  if ((await prisma.contatoreSdi.count({ where: { tenantId: null } })) === 0) {
    await prisma.contatoreSdi.create({ data: { tenantId: null, ultimo: 1 } });
  }

  console.log(
    "Seed completato: демо данни на италиански заредени (idempotent).",
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
