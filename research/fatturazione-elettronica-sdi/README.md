# Fatturazione elettronica in Italia e Sistema di Interscambio (SdI): come funziona e cosa serve per un prodotto tipo BlueNext

_Data: 2026-12-01 · Metodo: lettura diretta dei documenti ufficiali (fatturapa.gov.it, Agenzia delle Entrate,
Normattiva, AgID, Consiglio UE), più ricerche mirate per le parti non coperte dai documenti tecnici.
Ogni affermazione porta un marcatore: ✅ = verificata sul documento ufficiale aperto in questa ricerca;
⚠️ = fonte secondaria o testo ufficiale non aperto, da confermare. I riferimenti `[Sn]` rimandano
all'elenco delle fonti in fondo._

> Questo documento è uno studio tecnico e di mercato. **Non è consulenza legale o fiscale**: prima di
> vendere il servizio, gli aspetti fiscali e contrattuali vanno validati da un commercialista o da un
> avvocato tributarista italiano.

---

## 0. In sintesi

**Sì, un prodotto del genere si può fare.** Il canale tecnico verso lo SdI (web service SdICoop o SFTP)
è documentato pubblicamente, l'accreditamento è gratuito ed è aperto anche a operatori esteri, e i
controlli che lo SdI applica sono pubblicati codice per codice. Il "difficile" non è generare l'XML
(nel monorepo lo facciamo già in `erp-ascensori/src/lib/sdi/`), ma tutto ciò che sta intorno:

1. **Il canale accreditato**: un servizio SOAP esposto 24/7 su Internet con certificati rilasciati dallo
   SdI, test di interoperabilità e un Accordo di servizio con l'Agenzia delle Entrate.
2. **La firma qualificata** per le fatture verso la PA (obbligatoria) e, se si vuole, per le B2B (facoltativa).
3. **La conservazione a norma**: diventare conservatore (molto oneroso: ISO 27001, ISO 9001, OAIS,
   assicurazione da 1 milione di euro) oppure appoggiarsi a un conservatore esistente.
4. **Il quadro fiscale**: codici documento, nature IVA, regimi, bollo, reverse charge, esterometro,
   PA, sanzioni. Il prodotto deve impedire all'utente di sbagliare, perché una fattura scartata
   **si considera non emessa**.
5. **Il mercato**: l'invio allo SdI è ormai una commodity. Aruba lo vende a 29,90 € + IVA l'anno e
   l'Agenzia delle Entrate offre gratis portale e conservazione. BlueNext non vende "l'invio allo SdI":
   vende una **suite per studi di commercialisti** (contabilità, dichiarativi, telematici, fatturazione,
   conservazione) in cui lo SdI è un modulo.

**Raccomandazione** (dettagli al §9): partire integrando il ciclo SdI nei prodotti che abbiamo già
(`erp-ascensori` per il verticale ascensori, `fakturist` per il formato EN 16931), usando all'inizio un
hub accreditato come partner. In parallelo accreditiamo un **nostro canale SdICoop in ambiente di test**,
che è gratuito, e passiamo in produzione solo quando i volumi lo giustificano. Una suite completa
"stile BlueNext" per i commercialisti è un progetto di altra scala: richiede anche contabilità,
dichiarazioni e invii Entratel.

**Con una società estera** (sede legale e operativa all'estero, nell'UE) si può fare: esiste una
procedura ufficiale di accreditamento per gli operatori esteri senza stabile organizzazione. Servono una
persona con codice fiscale italiano, una firma qualificata e una PEC. Restano escluse le funzioni
riservate agli intermediari italiani, e ritenute e stabile organizzazione vanno chiarite (§11).

---

## 1. Il quadro normativo

### 1.1 Chi è obbligato e da quando

- ✅ Tra soggetti residenti o stabiliti in Italia le fatture si emettono **esclusivamente in formato
  elettronico tramite lo SdI** (art. 1, c. 3, D.Lgs. 127/2015). Una fattura emessa in altro modo **si
  intende non emessa** e si applicano le sanzioni dell'art. 6 D.Lgs. 471/1997 (art. 1, c. 6) [S14].
- ✅ Dal 1° luglio 2022 l'obbligo vale anche per i forfettari con ricavi oltre 25.000 €, dal 1° gennaio 2024
  per tutti gli altri (DL 36/2022) [S14, nota Normattiva].
- ✅ Verso la Pubblica Amministrazione l'obbligo esiste dal 2014–2015 (L. 244/2007, c. 209–214; DM 55/2013;
  DL 66/2014, art. 25). Le PA non possono accettare né pagare fatture cartacee [S13].
- ✅ Gestore dello SdI è l'Agenzia delle Entrate, con Sogei come partner tecnologico (DM 7 marzo 2008) [S13].
- ✅ **Esclusione sanitaria**: chi invia i dati al Sistema Tessera Sanitaria non può emettere fatture
  elettroniche via SdI per le prestazioni sanitarie a persone fisiche (art. 10-bis DL 119/2018, testo
  vigente senza termine finale; esteso dal DL 135/2018 anche a chi non invia i dati al STS) [S16].
  ⚠️ Secondo fonti secondarie, il divieto è diventato permanente con il D.Lgs. 81/2025 [S30].
  **Conseguenza per il prodotto**: deve bloccare l'invio allo SdI delle fatture sanitarie verso privati.
- ✅ Restano esonerati i soggetti già dispensati dalla fattura, come i piccoli produttori agricoli
  (art. 34, c. 6, DPR 633/72) [S17].

### 1.2 La cornice UE e cosa cambia nel 2027–2035

- ✅ L'obbligo italiano generalizzato nasce come **deroga UE** agli artt. 218 e 232 della Direttiva IVA
  (Decisione 2018/593), prorogata dalla **Decisione di esecuzione (UE) 2024/3150 fino al 31 dicembre 2027**.
  Un'eventuale ulteriore richiesta va presentata alla Commissione entro il 31 marzo 2027 [S20].
- ✅ Con la Direttiva (UE) 2025/516 (**ViDA**), dal 14 aprile 2025 gli Stati membri possono imporre
  l'e-fattura nazionale senza autorizzazione (nuovi artt. 218 e 232). I sistemi nazionali esistenti
  prima del 2024 vanno allineati agli standard UE **entro il 1° gennaio 2035** (art. 6, par. 5) [S22].
- ⚠️ Dal **1° luglio 2030** l'e-fattura e la comunicazione dei dati quasi in tempo reale diventano
  obbligatorie per le operazioni **intra-UE**, sullo standard EN 16931 [S22b].
- ✅ **Testo Unico IVA** (D.Lgs. 19 gennaio 2026, n. 10): si applica **dal 1° gennaio 2027** e riordina
  il DPR 633/72. L'obbligo SdI passa all'art. 77, il contenuto della fattura all'art. 72 [S23]. Le
  specifiche SdI valide dall'11 gennaio 2027 citano già i nuovi articoli [S2, S4].
- ⚠️ Dal 1° gennaio 2027 le sanzioni confluiscono nel testo unico sanzioni (D.Lgs. 173/2024) [S29].
- ⚠️ Una fonte secondaria riporta un decreto italiano di recepimento di ViDA approvato in via definitiva
  il 28 ottobre 2026; la pubblicazione in Gazzetta non è stata verificata [S23].
- ✅ Lo **split payment** verso la PA è stato prorogato **fino al 30 giugno 2029** con una decisione
  del Consiglio adottata nel luglio 2026, che modifica la Decisione 2017/784 [S21].

### 1.3 Tempi di emissione

- ✅ Fattura immediata: **entro 12 giorni** dall'effettuazione dell'operazione. Fattura differita: entro
  il **giorno 15 del mese successivo** (art. 21, c. 4, DPR 633/72; dal 2027 art. 72, c. 4, TU IVA)
  [S17, S23].
- ✅ Lo SdI impiega da pochi minuti a un massimo di **5 giorni** per controlli e consegna. Tra ricezione
  (T0) e consegna (T1) il tempo medio è di **circa 48 ore** [S4 §5.1.2, S17].
- ✅ Se lo SdI scarta il file, la fattura **si considera non emessa**. Va corretta e ritrasmessa:
  l'Agenzia consiglia la stessa data e lo stesso numero, ma un **nome file diverso** (circ. 13/E del 2018)
  [S17].
- ✅ Se la consegna B2B non riesce (casella PEC piena, canale giù, codice "0000000"), la fattura
  **è comunque emessa** per il fornitore e viene messa a disposizione del cliente nella sua area riservata.
  Il fornitore deve avvisare il cliente per altre vie. Per il cliente l'IVA è detraibile dalla
  "presa visione" [S17].

### 1.4 Sanzioni (art. 6 D.Lgs. 471/1997, testo vigente)

- ✅ Operazioni imponibili non documentate: **70% dell'imposta**, **minimo 300 €**. Se la violazione non
  incide sulla liquidazione: **da 250 a 2.000 €** (c. 1 e c. 4) [S15].
- ✅ Operazioni non imponibili, esenti, non soggette o in reverse charge: **5% dei corrispettivi**, oppure
  da 250 a 2.000 € se non rilevano neppure ai fini del reddito (c. 2) [S15].
- ✅ Il cliente che riceve una fattura irregolare o non la riceve si regolarizza **tramite SdI**
  (art. 1, c. 6, D.Lgs. 127/2015). Il documento usato è il **TD29**, introdotto dalle specifiche 1.4
  (in vigore dal 1° aprile 2025) [S14, S2].

### 1.5 Imposta di bollo

- ✅ Nel portale "Fatture e Corrispettivi" l'Agenzia mette a disposizione gli **elenchi A e B** delle
  fatture soggette a bollo; il contribuente può modificare l'elenco B [S17]. I provider accreditati
  possono scaricare entrambi gli elenchi e trasmettere l'elenco B tramite i Servizi Massivi [S11].
- ⚠️ L'importo è di 2 € sulle fatture con importi non soggetti a IVA superiori a 77,47 €, versato per
  trimestre (codici tributo 2521–2524). Dal 2023, se il primo trimestre non supera 5.000 €, si può
  versare insieme al secondo, e così via (DL 73/2022) [S28].
- ✅ Nel tracciato XML il bollo si dichiara con `DatiBollo/BolloVirtuale = SI` [S17].

### 1.6 Conservazione

- ✅ Chi emette e chi riceve una fattura elettronica deve **conservarla a norma** (art. 39 DPR 633/72).
  Non basta salvarla sul PC: serve un processo conforme al CAD [S19].
- ✅ Gli obblighi dell'art. 3 del DM 17 giugno 2014 si intendono soddisfatti per le fatture transitate
  dallo SdI e **memorizzate dall'Agenzia**. Tempi e modalità sono fissati da provvedimento, e Sogei non
  può affidare il servizio gratuito a terzi (art. 1, c. 6-bis, D.Lgs. 127/2015) [S14].
- ✅ L'Agenzia memorizza i file **fino al 31 dicembre dell'ottavo anno** successivo a quello della
  dichiarazione, per i controlli di Guardia di Finanza, Agenzia delle Entrate e Agenzia delle Dogane
  (art. 1, c. 5-bis) [S14].
- ✅ **Servizio gratuito di conservazione** dell'Agenzia: si attiva con adesione all'accordo nel portale
  e può recuperare le fatture fino al 1° gennaio del secondo anno precedente l'adesione [S17].
- ⚠️ Termine: la conservazione di un anno va completata entro 3 mesi dalla scadenza della dichiarazione
  annuale (DM 17 giugno 2014, art. 3, c. 3, che rinvia all'art. 7, c. 4-ter, DL 357/1994) [S28b].
- ✅ **Requisiti AgID per i conservatori** che lavorano per la PA (Regolamento AgID, Allegato A, marketplace):
  - modello OAIS (ISO 14721) e conformità alla ISO 16363;
  - ETSI EN 319 401 con criteri della TS 119 511;
  - certificazioni **ISO 9001** (o ISO 20000) e **ISO 27001** specifiche per la conservazione;
  - avvio della certificazione **UNI 37001** (anticorruzione);
  - test OWASP sul software;
  - continuità operativa secondo ISO/IEC 22313;
  - due figure obbligatorie: **Responsabile del servizio di conservazione** e **Responsabile della
    funzione archivistica**;
  - **polizza da 1.000.000 € per anno** (minimale 300.000 € per sinistro);
  - iscrizione al registro imprese (o registro europeo equivalente) da almeno 90 giorni;
  - dichiarazione della localizzazione dei data center; per data center fuori dall'UE serve la
    consultazione preventiva del Garante (art. 36 GDPR);
  - manuale di conservazione con piano di sicurezza [S24].

  Per i clienti privati l'iscrizione al marketplace non è obbligatoria, ma restano le Linee guida AgID
  sulla formazione, gestione e conservazione dei documenti informatici (⚠️ in vigore dal 1° gennaio 2022) [S24b].

---

## 2. Il formato del file

### 2.1 Versioni in vigore

| Validità | Specifiche formato | Schema XSD | Specifiche SdI | Elenco controlli |
|---|---|---|---|---|
| fino al 31/03/2025 | 1.3.2 | 1.2.2 | 1.8.3 | 1.9 |
| dal 01/04/2025 | 1.4 (31/01/2025) | 1.2.3 | 1.8.3 → 1.8.4 dal 15/05/2026 | 2.0 |
| **dall'11/01/2027** | **1.5 (20/11/2026)** | **1.2.4** | **1.8.5 (20/11/2026)** | **2.1 (06/11/2026)** |

✅ Fonti: [S1, S3]. Le novità sono queste:
- **1.4**: tipo documento **TD29** (comunicazione all'Agenzia di omessa o irregolare fatturazione) e
  regime **RF20** (franchigia IVA transfrontaliera, Direttiva UE 2020/285).
- **1.5**: riferimenti al TU IVA (D.Lgs. 10/2026) e nuovo regime **RF21** (forfettario dell'art. 86
  D.Lgs. 117/2017, Codice del Terzo settore); cambiano i riferimenti normativi di RF13 e RF19 [S2].

> **Nel nostro repo**: `erp-ascensori/src/lib/sdi/fatturapa.ts` genera ancora lo schema 1.2.2 con
> `RF01`, `TD01`, `TD04`, `TD24`. Prima di qualunque uso reale va allineato almeno a 1.2.3, e dall'11
> gennaio 2027 a 1.2.4 ed Elenco controlli 2.1.

### 2.2 Tracciati e codici

- ✅ Ci sono tre formati di trasmissione: **FPA12** (verso la PA), **FPR12** (verso privati) e **FSM10**
  (fattura semplificata). Lo schema e i fogli di stile XSLT sono pubblici [S1, S6].
- ✅ **TipoDocumento**:
  - TD01 fattura, TD02/TD03 acconti, TD04 nota di credito, TD05 nota di debito, TD06 parcella;
  - TD16–TD19 integrazioni e autofatture (reverse charge interno, servizi dall'estero, beni intra-UE,
    beni da non residenti);
  - TD20 autofattura di regolarizzazione, TD21 splafonamento, TD22/TD23 estrazione da deposito IVA;
  - TD24/TD25 fatture differite, TD26 beni ammortizzabili, TD27 autoconsumo;
  - TD28 acquisti da San Marino con IVA, TD29 comunicazione di omessa o irregolare fatturazione [S2].
- ✅ **Natura** dell'operazione: N1 escluse; N2.1–N2.2 non soggette; N3.1–N3.6 non imponibili;
  N4 esenti; N5 regime del margine; N6.1–N6.9 inversione contabile; N7 IVA assolta in altro Stato UE o
  OSS/IOSS. I codici generici N2, N3 e N6 sono scartati dal 1° gennaio 2021 (errore 00445) [S2, S4].
- ✅ **RegimeFiscale**: da RF01 (ordinario) a RF21, senza RF03 [S2].
- ✅ **CodiceDestinatario** [S2 §1.1]:
  - **6 caratteri** = codice ufficio IPA per la PA;
  - **7 caratteri** = codice assegnato dallo SdI a un canale accreditato in ricezione;
  - `0000000` = destinatario via PEC (con `PECDestinatario`) o canale sconosciuto;
  - `XXXXXXX` = cliente estero non residente, non stabilito e non identificato in Italia.
- ✅ **Indirizzo telematico registrato**: se il cliente ha registrato un indirizzo nel portale, questo
  **prevale** su quello scritto in fattura [S17]. Per noi è un argomento commerciale: il cliente che
  registra il nostro codice riceve tutte le fatture passive da noi, chiunque sia il fornitore.
- ✅ **Terzo emittente**: il formato prevede il blocco `TerzoIntermediarioOSoggettoEmittente` e
  l'annotazione che la fattura è emessa per conto del cedente da un terzo [S2].

### 2.3 Firma

- ✅ **Verso la PA è obbligatoria**: firma con **certificato qualificato** (certificatore nell'elenco AgID)
  in formato **CAdES Baseline B** (`.xml.p7m`) oppure **XAdES Baseline B enveloped** (`.xml`), con
  attributo **signing time** [S4 §2.1].
- ✅ **Verso privati è facoltativa**: lo SdI accetta anche file non firmati. Se però il file è firmato,
  lo SdI controlla il certificato (errori 00100–00107) [S17, S5].
- ✅ Il "sigillo" XAdES con certificato della CA Agenzia delle Entrate, apposto dal portale "Fatture e
  Corrispettivi", è ammesso solo per le fatture verso privati [S2].

### 2.4 Nome file, dimensioni, archivi

- ✅ Il nome è `<paese ISO 3166-1><id fiscale trasmittente>_<progressivo>.xml` oppure `.xml.p7m`:
  - id fiscale di **11–16 caratteri** se il paese è IT, **2–28 caratteri** se estero;
  - progressivo alfanumerico **fino a 5 caratteri**;
  - un trasmittente bulgaro userà il proprio identificativo, ad esempio `BG…_00001.xml`;
  - **ogni nome deve essere diverso da tutti i file inviati in precedenza** [S4 §2.2].
- ✅ Gli archivi **ZIP** sono ammessi: si firmano i singoli file, non lo zip. Lo SdI recapita i file
  contenuti, non l'archivio [S4 §2.2].
- ✅ Limiti di dimensione [S4 §3.1]:
  - **5 MB** per file con SdICoop e invio web;
  - **30 MB** per messaggio con PEC;
  - **150 MB** per supporto con SFTP.

### 2.5 Controlli dello SdI (Elenco controlli 2.1)

✅ In ordine [S4 §5, S5]:
1. nome e unicità del file;
2. dimensioni;
3. integrità e firma (00100–00107);
4. formato rispetto all'XSD (00200/00201);
5. coerenza del contenuto (totali, aliquote, nature, tipo documento: 004xx);
6. validità degli identificativi in **anagrafe tributaria**:
   - P.IVA e codice fiscale di cedente, cessionario, trasmittente e rappresentante (00300–00306);
   - P.IVA cessata da oltre 5 anni (00323);
   - coerenza P.IVA/CF e gruppi IVA (00320–00324);
   - per gli identificativi esteri questo controllo non si fa;
7. recapitabilità (codice destinatario valido e attivo, controlli IPA: 00311, 00312, 00398, 00399);
8. **unicità della fattura** su cedente + anno + numero (00404 duplicata, 00409 duplicata nel lotto),
   con eccezione per TD04 e per l'art. 73;
9. dal 2026, il controllo **00477** sulle dichiarazioni d'intento invalidate.

Per un lotto i controlli valgono sul file intero; per uno zip valgono su ogni file contenuto [S4].

### 2.6 Formato europeo (UBL/CII)

✅ Lo SdI accetta anche fatture **UBL 2.1** e **CII** conformi a EN 16931 con le regole **CIUS-IT**
(Regole tecniche v2.7 dall'11 gennaio 2027), ma **nel perimetro degli appalti pubblici** (D.Lgs.
148/2018): flussi transfrontalieri e "UBL personalizzato Italia" verso stazioni appaltanti [S12, S13].
Per il B2B domestico il formato resta FatturaPA (FPR12). `fakturist` produce già UBL e CII: è una base
utile per la PA e per lo scenario ViDA 2030–2035.

---

## 3. I canali verso lo SdI

| Canale | Accreditamento | Dimensione | Per chi |
|---|---|---|---|
| **PEC** → `sdi01@pec.fatturapa.it` | no | 30 MB per messaggio | piccoli volumi; dopo il primo invio lo SdI comunica l'indirizzo PEC dedicato da usare in seguito |
| **Web** (portale "Fatture e Corrispettivi") | no (SPID/CIE/CNS/Entratel) | 5 MB | invio manuale |
| **SdICoop** (web service SOAP) | **sì** | 5 MB, un file per chiamata | software house, intermediari |
| **SdIFtp** (SFTP) | **sì**, più un server SFTP esposto | 150 MB | volumi molto alti |
| SPCoop (porte di dominio) | non più accreditabile dal 23/04/2018 | — | solo PA già accreditate |

✅ Fonte: [S4 §3]. Casella PEC e canale accreditato **non devono essere intestati a chi emette o riceve**
le fatture: il cedente e il cessionario possono usare uno o più intermediari [S9]. È questa la base legale
del modello di business di BlueNext, Aruba e simili.

### 3.1 SdICoop nel dettaglio

- ✅ **Requisiti tecnici**: HTTPS su **TLS 1.2**, SOAP with attachments, **MTOM**, WSDL pubblici,
  **autenticazione e autorizzazione con certificati** [S4 §3.1.2].
- ✅ **Trasmissione**: noi chiamiamo `SdIRiceviFile` (esposto dallo SdI), che risponde con
  l'**IdentificativoSdI**. Noi esponiamo `TrasmissioneFatture`, su cui lo SdI ci recapita le notifiche;
  gli endpoint si dichiarano in fase di accreditamento e si possono cambiare [S6].
- ✅ **Ricezione**: esponiamo `RicezioneFatture`, su cui lo SdI ci consegna la fattura e il file di
  metadati. Le notifiche di esito verso lo SdI passano da `SdIRiceviNotifica` [S3, S4 §3.2.2].
- ✅ Sono pubblicati i WSDL e gli XSD (`TrasmissioneFatture_v1.1.wsdl`, `SdIRiceviFile_v1.0.wsdl`,
  `RicezioneFatture_v1.0.wsdl`, `SdIRiceviNotifica_v1.0.wsdl`, `MessaggiTypes_v1.1.xsd`), le chiavi
  pubbliche dei certificati client SdI (test e produzione) e un esempio di generazione della CSR con
  OpenSSL [S3].
- ✅ Esistono anche servizi di **quadratura** (report dei flussi B2G e B2B) e di **reinoltro** dei
  file [S6 §3].
- ✅ **Flusso semplificato**: se lo stesso intermediario serve sia chi trasmette sia chi riceve sullo
  stesso canale, è previsto un flusso semplificato [S4 §4.4].

### 3.2 Ricevute e notifiche

✅ Le comunicazioni dello SdI sono file XML firmati **XAdES Baseline B enveloped**. Il nome è
`<nome file>_<tipo>_<progressivo di 3 caratteri>.xml` [S4 Allegato B-1].

| Codice | Significato | Flusso |
|---|---|---|
| RC | Ricevuta di consegna | PA e B2B |
| NS | Notifica di scarto (per il B2B: ricevuta di scarto) | PA e B2B |
| MC | Mancata consegna (per il B2B: impossibilità di recapito, fattura in area riservata) | PA e B2B |
| MT | File dei metadati, inviato al destinatario insieme alla fattura | PA e B2B |
| EC / NE | Esito del committente (accettazione o rifiuto) e relativo inoltro al cedente | solo PA |
| SE | Scarto dell'esito del committente | solo PA |
| DT | Decorrenza termini: **15 giorni** senza esito | solo PA |
| AT | Attestazione di impossibilità di recapito: **10 giorni** dopo MC | solo PA |

✅ Fonte: [S4 §4.5, S6 §1.1]. Verso la PA, i motivi ammessi di rifiuto sono fissati dal **DM 132/2020** [S13].

### 3.3 Accreditamento del canale: passi concreti

✅ Dalle pagine ufficiali [S9, S10, S4 §3.1.2]:

1. **Prerequisiti**:
   - la P.IVA o il codice fiscale del titolare del canale sono registrati ai Servizi Telematici;
   - chi accede è "Gestore incaricato" o "Incaricato" al servizio *Accreditamento e gestione dei
     canali trasmissivi*;
   - l'accesso avviene con **SPID/CIE/CNS o Entratel/Fisconline**.
2. **Operatori esteri**: serve sempre una **persona fisica con codice fiscale italiano**. Se non ce l'ha,
   va identificata in Italia e ottiene CF e credenziali Fisconline. I casi sono tre:
   - **con stabile organizzazione** (P.IVA italiana): stessa procedura degli italiani;
   - **identificato in Italia senza stabile organizzazione** (CF italiano): abilitazione Fisconline e
     nomina dei Gestori incaricati;
   - **né stabile organizzazione né identificazione**: modulo *Comunicazione soggetto da abilitare/revocare*,
     **firmato digitalmente** dal titolare del canale e inviato via PEC a `agenziaentratepec@pce.agenziaentrate.it`.
3. **Accordo di servizio** tra l'Agenzia delle Entrate e il **Sottoscrittore** ("società o persona fisica
   titolare di Partita IVA"), con un **Riferimento** persona fisica e uno o più **Referenti tecnici**.
   ✅ Il modulo per il terzo caso del punto 2 è "riservato ai soli operatori esteri senza stabile
   organizzazione in Italia" e chiede l'identificativo fiscale estero con il codice paese [S32]: il
   titolare del canale può quindi essere una società estera senza P.IVA italiana. Resta comunque utile
   una conferma scritta dell'assistenza SdI (vedi §11).
4. **Un solo canale WS e un solo canale SFTP per titolare**. Il canale WS può essere accreditato in
   trasmissione, in ricezione o in entrambe; l'SFTP è sempre bidirezionale.
5. **Richiesta dei certificati** sul Sistema di Accreditamento (validi anche per la produzione).
6. **Test di interoperabilità**: verificano il colloquio, non il contenuto. Basta il caso d'uso PA, con
   codici a 6 caratteri e test della notifica di esito.
7. **Presa visione dell'Accordo**: una PEC conferma l'accreditamento, poi si chiede il **passaggio in
   produzione**. L'ambiente di test resta disponibile, con file senza valore legale.
8. **Codici destinatario**: assegnati solo ai canali in ricezione (6 caratteri per la PA, 7 per i privati);
   se ne possono chiedere altri con la funzione *Richiesta codici destinatario B2B*.
9. **Requisito organizzativo** dichiarato: il canale accreditato è per operatori "capaci di gestire con
   continuità e con **costante presidio di personale**" volumi molto rilevanti [S9].

### 3.4 Servizi Massivi (SMTS): il ciclo passivo per i clienti

✅ Specifiche v1.5, in vigore dal 18 marzo 2026 [S11]:
- sono riservati ai **provider già accreditati SdICoop**;
- permettono di scaricare in blocco, per una P.IVA e un intervallo di date:
  - fatture (o un report riepilogativo);
  - corrispettivi;
  - documenti IVA precompilati: registri, liquidazioni periodiche, dichiarazione IVA precompilata;
  - elenchi bollo A e B, con possibilità di trasmettere l'elenco B;
- dalla v1.3 una richiesta può riguardare **più partite IVA**;
- ogni richiesta va **firmata con firma qualificata** dal titolare della P.IVA o dal **suo intermediario
  delegato**;
- il titolare (o l'intermediario) deve **abilitare il provider** nel portale, alla voce *Censimento canali
  per forniture massive*.

È il pezzo che permette di offrire "tutte le tue fatture, anche quelle arrivate prima di te".

---

## 4. Deleghe: cosa può fare una software house e cosa no

✅ Provvedimento "delega unica" prot. 0375356/2024 [S18]:
- **Servizi delegabili**:
  - consultazione e acquisizione delle fatture (e dei duplicati);
  - consultazione dei dati IVA;
  - **registrazione dell'indirizzo telematico**;
  - **fatturazione elettronica e conservazione**;
  - accreditamento e censimento dispositivi;
  - cassetto fiscale, dati ISA e concordato preventivo biennale, servizi di Agenzia Entrate-Riscossione.
- **Solo intermediari abilitati** (art. 3, c. 3, DPR 322/1998: commercialisti, CAF, consulenti del
  lavoro…) possono ricevere queste deleghe, **tranne due**: "fatturazione elettronica e conservazione"
  e "accreditamento e censimento dispositivi", delegabili **anche a soggetti diversi**. In quel caso la
  delega la comunica solo il contribuente.
- **Massimo due intermediari** per delegante. L'intermediario conserva le deleghe per **10 anni**, tiene
  un **registro cronologico giornaliero** ed è soggetto a controlli dell'Agenzia.

**Conseguenza per il prodotto**:
- una software house non intermediaria **può** fatturare e conservare per conto del cliente;
- **non può** consultare o scaricare dal "cassetto" del cliente né registrare per lui l'indirizzo
  telematico, se non tramite il commercialista del cliente.

Per questo i prodotti come BlueNext si vendono **agli studi**: lo studio è l'intermediario delegato, il
software è lo strumento.

---

## 5. Requisiti aggiuntivi se si serve la PA

- ✅ Codice ufficio **IPA** a 6 caratteri, **firma obbligatoria**, esito del committente entro 15 giorni,
  motivi di rifiuto limitati dal DM 132/2020 [S2, S4, S13].
- ✅ Riferimenti CIG/CUP (art. 25 DL 66/2014, dal 2027 art. 75 TU IVA) [S13, S23]. Split payment fino
  al 30/06/2029 [S21].
- ✅ **Ordini elettronici (NSO)**: il Nodo Smistamento Ordini è integrato con l'Access Point unico della PA
  sulla rete **Peppol**, e il Sistema di Accreditamento SdI gestisce anche i canali NSO [S9, S25].
  Per diventare Peppol Service Provider in Italia (**AgID è la Peppol Authority**) [S25]:
  - iscrizione obbligatoria a **OpenPeppol AISBL**;
  - firma del Service Provider Agreement più visura camerale;
  - test in due fasi: Testbed OpenPeppol e casi italiani sulla piattaforma di onboarding AgID;
  - certificati di produzione **validi 2 anni**;
  - **dal 1° luglio 2027 la certificazione ISO/IEC 27001 è obbligatoria** per tutti i Service Provider Peppol.
- ⚠️ Per vendere SaaS direttamente alla PA serve la **qualificazione ACN** dei servizi cloud, a livelli
  per dati ordinari, critici e strategici. Il testo vigente del regolamento non è stato verificato [S31].

---

## 6. Sicurezza e protezione dei dati

- Il fornitore tratta dati personali per conto del cliente: serve un **contratto ex art. 28 GDPR**,
  il registro dei trattamenti (art. 30) e la notifica dei data breach al Garante **entro 72 ore** (art. 33).
- ✅ La normativa SdI esclude i dati sanitari dal canale (art. 10-bis DL 119/2018). Il prodotto non deve
  accettarli [S16].
- ✅ **ISO 27001** diventa di fatto un requisito: è obbligatoria per i conservatori nel marketplace AgID
  e, dal 1° luglio 2027, per i Service Provider Peppol [S24, S25]. Aruba la espone come garanzia [S27].
- ✅ **Data center**: il conservatore dichiara dove si trovano; fuori dall'UE serve la consultazione
  preventiva del Garante [S24]. La nostra infrastruttura netcup (DE, UE) è compatibile.
- Coerente con le regole del monorepo:
  - nessun segreto nel repo o nell'archivio di deploy;
  - chiavi private e certificati SdI solo sul server (mode 600) o in un HSM;
  - log senza dati personali né contenuto delle fatture;
  - audit immutabile, che esiste già in `erp-ascensori`.

---

## 7. BlueNext e il mercato

### 7.1 Cosa vende BlueNext

✅ Dalla brochure ufficiale della suite **Espando** [S26]:
- è una piattaforma cloud **per studi professionali** (commercialisti, consulenti del lavoro, associazioni
  di categoria, CAF), con offerte anche per PA e aziende;
- comprende contabilità, adempimenti fiscali, bilancio, paghe, **invii telematici** (Agenzia delle
  Entrate, Camera di Commercio, Sistema Tessera Sanitaria), privacy, antiriciclaggio, **fatturazione
  elettronica**, documentale, bilanci degli enti del Terzo settore e **conservazione a norma**;
- il modulo **"Portale dei Servizi"** gestisce:
  - ciclo attivo e passivo B2B;
  - controllo del file XML;
  - **firma digitale massiva**;
  - **invio singolo o massivo a SdI**;
  - dashboard dei consumi;
  - profili utente per studio e azienda;
  - ricerca full-text e download massivi;
  - **gestione degli scarti**;
  - conservazione automatica;
  - **API e Web Services** verso altri gestionali;
- lo studio abilita i propri clienti "dall'artigiano" (per cui lo studio emette la fattura) "alla grande
  azienda" (che lavora con il proprio gestionale);
- la contabilizzazione delle fatture è automatica, con collegamento diretto al cassetto fiscale.

### 7.2 Concorrenza e prezzi

- ✅ **Agenzia delle Entrate**: portale "Fatture e Corrispettivi" e conservazione **gratuiti** [S17].
- ✅ **Aruba**: 1 € + IVA per 3 mesi, poi **29,90 € + IVA l'anno**. Moduli aggiuntivi: delega al
  commercialista, WooCommerce, ordini elettronici, multiutente. Aruba è anche gestore PEC, certificatore
  e conservatore accreditato (prezzi letti il 2026-12-01) [S27].
- ⚠️ Altri attori: TeamSystem (Fatture in Cloud, TS Digital), Zucchetti, InfoCert, Namirial, Wolters
  Kluwer, Danea. I prezzi pubblici non sono stati verificati.

**Lettura**: sul solo "invio allo SdI" non si compete sul prezzo. Le leve sono tre:
- il **verticale** (gestionale di settore, come `erp-ascensori`);
- lo **studio** (strumenti per il commercialista che gestisce centinaia di P.IVA);
- l'**integrazione** (API per gestionali terzi, con o senza conservazione).

---

## 8. Checklist completa dei requisiti

### A. Soggetto e adempimenti amministrativi
- [ ] Decidere il **titolare del canale**: società italiana (S.r.l.), stabile organizzazione, oppure
      soggetto estero identificato o non identificato. Il punto ⚠️ del §3.3 va confermato con l'assistenza SdI.
- [ ] Una **persona fisica con codice fiscale italiano** e SPID, CIE, CNS o Fisconline, autorizzata come
      Gestore o Incaricato.
- [ ] **Firma digitale qualificata** del legale rappresentante, per i moduli e per l'accordo.
- [ ] **Casella PEC** su un gestore iscritto all'elenco AgID, per le comunicazioni di accreditamento.
- [ ] Referenti tecnici nominati.
- [ ] Contratti: condizioni di servizio, SLA, limitazione di responsabilità, **DPA ex art. 28 GDPR** e
      mandato del cliente per l'emissione per suo conto (terzo emittente).
- [ ] Assistenza in italiano.

### B. Tecnici: canale SdI
- [ ] Client SOAP con MTOM verso `SdIRiceviFile`, con TLS 1.2 e certificato client SdI.
- [ ] Servizi esposti in HTTPS con autenticazione a certificato:
      `TrasmissioneFatture` (notifiche), `RicezioneFatture` (fatture passive e metadati).
- [ ] Gestione dei certificati: CSR, rinnovo, revoca. Chiavi solo sul server o in HSM.
- [ ] Verifica della firma XAdES dei messaggi SdI e parsing di `MessaggiTypes_v1.1.xsd`.
- [ ] Macchina a stati della fattura: bozza → inviata → RC/NS/MC → (PA) EC/DT/AT. Il fatto dell'invio
      va registrato **prima** della risposta, come già nel design di `trasmissione.ts`.
- [ ] Nomi file univoci per sempre (progressivo di 5 caratteri per trasmittente), zip, limite di 5 MB.
- [ ] **Idempotenza** sui reinvii (00404 duplicata) e sulle notifiche ricevute più volte.
- [ ] Mappa **codice destinatario → cliente** per instradare le fatture passive, con più codici per canale.
- [ ] Servizi di quadratura e reinoltro (riconciliazione notturna).
- [ ] **Servizi Massivi** per il download del passivo e degli elenchi bollo, con richieste firmate.
- [ ] Monitoraggio 24/7 e reperibilità (presidio richiesto), più ambiente di test permanente.
- [ ] (Opzionale) SdIFtp per volumi molto alti, con un server SFTP esposto e accordo dedicato.

### C. Tecnici: documento
- [ ] Generatore FPR12/FPA12/FSM10 sullo **schema 1.2.4** e validazione XSD.
- [ ] Pre-controllo locale delle regole dell'**Elenco controlli 2.1** (totali per aliquota, nature,
      tipo documento, date, unicità numero/anno).
- [ ] Verifica preventiva di P.IVA e CF (formato e checksum; in anagrafe lo verifica solo lo SdI).
- [ ] Tutti i casi fiscali:
  - ritenuta d'acconto e casse previdenziali;
  - bollo virtuale;
  - split payment (esigibilità S);
  - reverse charge interno (N6.x) e integrazioni TD16–TD19;
  - autofatture TD20, TD21, TD27 e comunicazioni TD29;
  - differite TD24/TD25, note di credito TD04;
  - San Marino TD28;
  - esteri con `XXXXXXX`;
  - forfettari RF19, RF20, RF21.
- [ ] Blocco delle fatture sanitarie verso persone fisiche.
- [ ] Rappresentazione leggibile (XSLT ufficiali o PDF; Cyrillic e accenti con DejaVu o FreeSerif).
- [ ] (PA) Firma CAdES o XAdES Baseline B con signing time; integrazione con un **QTSP** per la firma
      remota o automatica, oppure firma lato cliente.
- [ ] (PA e futuro) UBL e CII con CIUS-IT (base già pronta in `fakturist`).

### D. Conservazione
- [ ] Scelta del modello:
  - (a) partner conservatore, consigliato all'inizio;
  - (b) adesione del cliente al servizio gratuito dell'Agenzia;
  - (c) diventare conservatore, con tutti i requisiti del §1.6.
- [ ] Manuale di conservazione e versamento entro i termini (⚠️ 3 mesi dalla dichiarazione), con
      pacchetti verificabili. Il pacchetto con SHA-256 esiste già in `erp-ascensori/src/lib/sdi/conservazione.ts`.

### E. Sicurezza e compliance
- [ ] **ISO 27001** (necessaria per conservazione AgID e Peppol, attesa dal mercato).
- [ ] Registro dei trattamenti, DPIA se il trattamento è su larga scala, procedura data breach (72 ore).
- [ ] Data center UE, backup cifrati, test di ripristino, audit immutabile, OWASP.

### F. Mercato
- [ ] Posizionamento (verticale, studi o API) e listino sopra lo "zero" dell'Agenzia e i 29,90 € di Aruba.
- [ ] Canale verso gli studi, perché solo loro possono consultare e acquisire per conto dei clienti (§4).

---

## 9. Fattibilità per Carbon Stealth: cosa abbiamo, cosa manca, come procedere

**Cosa abbiamo già nel monorepo**
- `erp-ascensori/src/lib/sdi/`: generatore FatturaPA, validatore unico `validaPerSdi`, nomi file SdI,
  adattatore di canale (manuale, PEC, intermediario) con idempotenza e stato di invio, pacchetto di
  conservazione con SHA-256. Il limite è dichiarato nel codice: `CANALI_IMPLEMENTATI` è vuoto, quindi
  nessun canale invia davvero.
- `fakturist/`: modello EN 16931 con serializzatori UBL 2.1 e CII e lettura di UBL e CII in ingresso.

**Cosa manca**
1. Allineare lo schema a 1.2.3, poi a 1.2.4 dall'11 gennaio 2027 (RF20, RF21, TD29), con le regole
   dell'Elenco controlli 2.1.
2. Un canale reale.
3. La firma per la PA.
4. Un partner di conservazione.
5. Le scelte di titolarità (§8 A).

**Tre strade**

| Strada | Cosa significa | Pro | Contro |
|---|---|---|---|
| **1. Partner hub** | Il gestionale invia tramite l'API di un intermediario già accreditato | rapida, nessun presidio 24/7 nostro | margine al partner, dipendenza |
| **2. Canale SdICoop proprio** | Accreditamento come §3.3 | controllo, codici destinatario nostri, Servizi Massivi, base per un prodotto "tipo BlueNext" | presidio 24/7, certificati, CF italiano, ISO 27001 di fatto |
| **3. Solo PEC** | Invio a `sdi01@pec.fatturapa.it` | nessun accreditamento | non scala, indirizzo PEC SdI variabile, parsing di email |

**Raccomandazione**
1. Usare la **strada 1** per mettere subito il ciclo SdI dentro `erp-ascensori`.
2. Avviare **subito** l'accreditamento della **strada 2 in ambiente di test**, che è gratuito e serve a
   imparare il protocollo.
3. Passare in produzione quando ci sono clienti paganti.
4. Valutare una suite per gli studi (vera concorrenza a BlueNext) solo dopo, come progetto separato:
   oltre allo SdI richiede contabilità, dichiarativi e invii Entratel.

Ogni passo che tocca fatture, IVA o firma è **core** per le regole del monorepo: piano, specifica con
criteri di accettazione e test prima del codice.

---

## 10. Punti aperti da verificare

1. Conferma scritta dell'assistenza SdI che l'Accordo di servizio si sottoscrive con il solo
   identificativo fiscale estero. Il modulo ufficiale per gli operatori esteri lo indica già (§3.3, §11).
   Da chiedere con il form "Richiedi assistenza tecnica" su fatturapa.gov.it.
2. Il testo ufficiale e le date del **decreto italiano di recepimento di ViDA** (ottobre 2026, ⚠️) e del
   **testo unico sanzioni** dal 2027.
3. Le date esatte del **bollo** nel 2027, da verificare sul calendario dell'Agenzia.
4. Il termine di conservazione (3 mesi dalla dichiarazione) sul testo del DM 17 giugno 2014.
5. I requisiti **ACN** per vendere SaaS alla PA.
6. I prezzi pubblici dei concorrenti diversi da Aruba.

---

## 11. Si può fare con una società estera (sede legale e operativa all'estero)?

**Sì.** Le regole SdI e IVA lette in questa ricerca non richiedono una società italiana, né per il
canale accreditato né per emettere e conservare le fatture per conto dei clienti. Servono però alcuni
passaggi in Italia, e due aree vanno chiarite con un consulente: le **ritenute** sui canoni e la
**stabile organizzazione**. Il quadro qui sotto vale per una società con sede **nell'UE** (ad esempio
in Bulgaria). Per una società extra-UE vedi l'ultima colonna.

### 11.1 Cosa può fare una società estera senza stabile organizzazione e senza identificazione in Italia

| Attività | Possibile? | Condizioni | Extra-UE |
|---|---|---|---|
| **Titolare del canale SdICoop o SFTP** | ✅ sì | Modulo dedicato agli "operatori esteri senza stabile organizzazione", con identificativo fiscale estero e codice paese, **firmato digitalmente** dal titolare e inviato via **PEC** all'Agenzia [S9, S10, S32] | uguale |
| **Persona che opera sul Sistema di Accreditamento** | ✅ con CF italiano | Persona fisica (anche straniera) con **codice fiscale italiano** e SPID/CIE/CNS o **Fisconline** [S10]. Il CF si ottiene in **qualsiasi ufficio dell'Agenzia** con un documento d'identità; Fisconline si chiede al **Centro Operativo di Pescara** via e-mail o PEC, allegando il documento [S33] | uguale |
| **Trasmittente** | ✅ sì | `IdTrasmittente` con l'identificativo del proprio paese; nome file `BG…_xxxxx.xml` (2–28 caratteri). Lo SdI non verifica in anagrafe gli identificativi esteri [S2, S4] | uguale |
| **Emettere fatture per conto dei clienti** (terzo emittente) | ✅ sì | La responsabilità resta del cedente (art. 21, c. 1, DPR 633/72). Solo per un terzo **residente in un paese senza strumento di reciproca assistenza** servono una comunicazione preventiva all'Agenzia e un cliente attivo da almeno 5 anni senza contestazioni IVA [S34] | ⚠️ verificare se esiste lo strumento di assistenza con quel paese |
| **Conservare le fatture all'estero** | ✅ sì | Il luogo di conservazione può essere in un altro Stato con strumento di reciproca assistenza; il contribuente italiano deve garantire l'**accesso automatizzato** all'archivio e la possibilità di stampa ed export (art. 39, c. 3, DPR 633/72) [S35]. Per il marketplace AgID basta il "registro delle imprese o equivalente registro valido in ambito europeo" [S24] | data center fuori UE: consultazione preventiva del Garante (art. 36 GDPR) [S24] |
| **Servizi Massivi** (download del passivo, elenchi bollo) | ✅ sì | Riservati ai provider accreditati SdICoop; nessun requisito di residenza nelle specifiche [S11] | uguale |
| **Consultare o scaricare dall'area riservata del cliente, registrare il suo indirizzo telematico** | ❌ no | Delegabili solo agli intermediari abilitati (art. 3, c. 3, DPR 322/1998) [S18] | uguale |
| **Delega "fatturazione elettronica e conservazione" nel portale dell'Agenzia** | ⚠️ con CF italiano della società | Delegabile anche a non intermediari [S18], ma il delegato si identifica con codice fiscale. Una società estera può chiederlo con il modello **AA5/6**; secondo fonti secondarie la pratica è macchinosa [S38]. **Non serve** se usiamo il nostro canale SdICoop | uguale |
| **Firma qualificata per le fatture PA** | ⚠️ da testare | eIDAS riconosce in tutta l'UE la firma qualificata di un QTSP di qualsiasi Stato membro, ma le specifiche SdI rinviano all'elenco AgID (art. 29 CAD) [S4]. Non c'è una fonte ufficiale che confermi l'accettazione di un certificato bulgaro. Soluzione: provarlo nell'**ambiente di test SdI**, oppure usare la firma remota di un QTSP italiano [S39] | come UE |
| **Peppol / NSO con AgID** (ordini PA) | ⚠️ non chiaro | AgID chiede la **visura camerale** o una dichiarazione sostitutiva di iscrizione alla **CCIAA**, cioè un'iscrizione italiana [S25]. Il percorso per un provider estero va verificato (Peppol Authority del proprio paese o OpenPeppol). Serve solo per gli ordini elettronici della PA | uguale |

### 11.2 La fiscalità della società estera che vende il servizio

- ✅ **IVA**: un servizio B2B a un cliente italiano soggetto passivo ha luogo in Italia (art. 7-ter DPR 633;
  dal 2027 art. 17 TU IVA) e l'imposta la assolve il **cliente** (art. 17, c. 2; dal 2027 art. 64, c. 2)
  [S23]. **Non serve una partita IVA italiana** per vendere solo a imprese e professionisti. La nostra
  fattura non passa dallo SdI, perché non siamo stabiliti in Italia.
- ✅ **Attrito per il cliente**: il cliente italiano deve integrare la nostra fattura e comunicarne i dati
  via SdI (**TD17**) entro il **15 del mese successivo** (art. 1, c. 3-bis, lett. b, D.Lgs. 127/2015)
  [S14, S2]. Per un artigiano o un forfettario è un adempimento in più ogni mese. Il nostro stesso
  prodotto può generare e inviare quel TD17 in automatico, e diventa un argomento di vendita.
- ⚠️ **Ritenute**: i canoni per l'uso di software pagati a non residenti possono essere qualificati
  come **royalties**, con ritenuta del **30%** (art. 25, c. 4, DPR 600/1973) ridotta dalle convenzioni.
  La prassi distingue in base ai diritti concessi: un accesso al servizio senza licenza di sfruttamento
  del software dovrebbe essere reddito d'impresa [S37]. Il contratto va scritto come **servizio**
  (accesso alla piattaforma), e la qualificazione va confermata da un tributarista, anche alla luce
  della convenzione Italia–Bulgaria (non letta).
- ✅ **Stabile organizzazione** (art. 162 TUIR) [S36]. Nasce se c'è:
  - una **sede fissa d'affari** in Italia;
  - un **agente che abitualmente conclude contratti** in nome della società;
  - per la legge interna, anche una "**significativa e continuativa presenza economica**" senza
    consistenza fisica (c. 2, lett. f-bis).

  Restano fatte salve le convenzioni più favorevoli (art. 169 TUIR, richiamato al c. 1).

  In pratica, per non crearla:
  - nessun ufficio e nessun dipendente in Italia;
  - server fuori dall'Italia;
  - venditori italiani solo **indipendenti** (ad esempio studi partner che agiscono in nome proprio).

  ⚠️ La valutazione definitiva è del consulente.
- **GDPR**: per una società con sede principale nell'UE l'autorità capofila è quella dello Stato della
  sede principale (art. 56 GDPR); per la Bulgaria è la КЗЛД. Una società extra-UE deve invece nominare
  un **rappresentante nell'UE** (art. 27) e gestire i trasferimenti di dati (capo V).

### 11.3 Percorso pratico per una società bulgara

1. Il legale rappresentante (o un dipendente fidato) ottiene il **codice fiscale italiano** in un ufficio
   dell'Agenzia in Italia, poi **Fisconline** tramite il Centro Operativo di Pescara [S33].
2. Si procura una **firma digitale qualificata** eIDAS, per il modulo e l'Accordo, e una **casella PEC**
   italiana (⚠️ i requisiti dei gestori PEC per i soggetti esteri vanno verificati).
3. Invia via PEC il **modulo per operatori esteri** che autorizza la persona del punto 1 [S32].
4. Chiede all'assistenza SdI la conferma scritta che l'Accordo si sottoscrive con l'identificativo estero.
5. Accredita il canale SdICoop in **test**: certificati, test di interoperabilità (incluso un test di
   firma con il certificato bulgaro), Accordo, poi passaggio in **produzione** (§3.3).
6. Prima di vendere, chiede un **parere fiscale** su ritenute, stabile organizzazione e flusso IVA (TD17).

**Quando conviene comunque una società italiana (S.r.l.)**: per Peppol/NSO con AgID, per i servizi
riservati agli intermediari (che richiedono comunque un professionista italiano), se la
qualificazione dei canoni come royalties pesa sui clienti, o per la fiducia di un mercato che
preferisce un fornitore italiano. Nessuno di questi motivi blocca la partenza.

---

## Fonti

Consultate il 2026-12-01, salvo diversa indicazione.

- **[S1]** fatturapa.gov.it – Documentazione FatturaPA (versioni valide dall'11/01/2027, dal 01/04/2025 e
  precedenti): https://www.fatturapa.gov.it/it/norme-e-regole/documentazione-fattura-elettronica/formato-fatturapa/
- **[S2]** Specifiche tecniche del formato FatturaPA v1.5 (20/11/2026):
  https://www.fatturapa.gov.it/export/documenti/fatturapa/v1.5/Specifiche_tecniche_del_formato_FatturaPA_V1.5.pdf
- **[S3]** fatturapa.gov.it – Documentazione Sistema d'Interscambio (WSDL, XSD, certificati, SdIFtp):
  https://www.fatturapa.gov.it/it/norme-e-regole/DocumentazioneSDI/
- **[S4]** Specifiche tecniche SdI v1.8.5 (20/11/2026), con Allegato B-1:
  https://www.fatturapa.gov.it/export/documenti/Specifiche-tecniche-relative-al-Sistema-di-Interscambio-versione-1.8.5.pdf
- **[S5]** Elenco controlli v2.1 (06/11/2026):
  https://www.fatturapa.gov.it/export/documenti/fatturapa/v1.5/Elenco-Controlli-versione-2.1.pdf
- **[S6]** Istruzioni per il servizio SDICoop – Trasmissione v3.3:
  https://www.fatturapa.gov.it/export/documenti/ws/trasmissione/v3.x/Istruzioni-per-il-servizio-SDICoop-Trasmissione-versione3.3.pdf
- **[S7]** Istruzioni SDICoop – Ricezione v3.3:
  https://www.fatturapa.gov.it/export/documenti/ws/ricezione/v3.x/Istruzioni-per-il-servizio-SDICoop-Ricezione-versione3.3.pdf
- **[S8]** Istruzioni SDIFTP v4.3: https://www.fatturapa.gov.it/export/documenti/ftp/v4.x/Specifiche_Tecniche_FTP_v4.3.pdf
- **[S9]** Sistema di Accreditamento – Cos'è / Processo per nuovo accreditamento / Operatori esteri:
  https://www.fatturapa.gov.it/it/SistemaAccreditamento/cose-il-sistema-di-accreditamento/ ·
  https://www.fatturapa.gov.it/it/SistemaAccreditamento/processo-per-nuovo-accreditamento/ ·
  https://www.fatturapa.gov.it/it/SistemaAccreditamento/modalita-accesso-operatori-esteri/
- **[S10]** Guida al Sistema di Accreditamento v2.0: https://www.fatturapa.gov.it/export/documenti/guide/Guida-SA_v2.0.pdf
- **[S11]** Servizi Massivi – pagina e Istruzioni v1.5 (dal 18/03/2026):
  https://www.fatturapa.gov.it/it/norme-e-regole/DocumentazioneSDI/Servizi_massivi/ ·
  https://www.fatturapa.gov.it/export/documenti/Servizi_Massivi_Specifiche_Tecniche_v1.5.pdf
- **[S12]** Regole tecniche fatture europee UBL/CII v2.7 (dall'11/01/2027):
  https://www.fatturapa.gov.it/export/documenti/Specifiche-Tecniche-Fatturazione-Europea-v2.7.pdf
- **[S13]** fatturapa.gov.it – Normativa: https://www.fatturapa.gov.it/it/norme-e-regole/normativa/
- **[S14]** Normattiva – D.Lgs. 127/2015, art. 1 (vigente al 01/12/2026):
  https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2015-08-05;127~art1
- **[S15]** Normattiva – D.Lgs. 471/1997, art. 6:
  https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:1997-12-18;471~art6
- **[S16]** Normattiva – DL 119/2018, art. 10-bis:
  https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legge:2018-10-23;119~art10bis
- **[S17]** Agenzia delle Entrate – Guida "La fattura elettronica e i servizi gratuiti dell'Agenzia delle Entrate"
  (dicembre 2025): https://www.agenziaentrate.gov.it/portale/documents/d/guest/guida_fattura_elettronica_dicembre_2025
- **[S18]** Provv. Agenzia delle Entrate prot. 0375356/2024 – Delega unica (copia del testo ufficiale):
  https://dirittobancario.it/wp-content/uploads/2024/10/Provvedimento-AE-n.-0375356_2024.pdf
- **[S19]** Agenzia delle Entrate – Come si conservano le fatture elettroniche:
  https://www.agenziaentrate.gov.it/portale/aree-tematiche/fatturazione-elettronica/guida-fatturazione-elettronica/come-predisporre-inviare-ricevere-fe/come-si-conservano-fe
- **[S20]** MEF – "Fatturazione elettronica obbligatoria prorogata fino al 31 dicembre 2027"; EUR-Lex – Decisione
  di esecuzione (UE) 2024/3150 (testo UE non leggibile in automatico, contenuto dai risultati ufficiali):
  https://www.mef.gov.it/ufficio-stampa/comunicati/2024/Fatturazione-elettronica-obbligatoria-prorogata-fino-al-31-dicembre-2027/ ·
  https://eur-lex.europa.eu/eli/dec_impl/2024/3150/oj/eng
- **[S21]** Consiglio UE – doc. 10872/26 (7 luglio 2026), modifica della Decisione 2017/784 (split payment al 30/06/2029):
  https://data.consilium.europa.eu/doc/document/ST-10872-2026-INIT/it/pdf
- **[S22]** Direttiva (UE) 2025/516, artt. 218 e 232 e art. 6, par. 5 (verificati sul PDF ufficiale nella memoria
  dell'agente Danachnika): https://publications.europa.eu/resource/cellar/fcfae9d6-0919-11f0-b1a3-01aa75ed71a1.0006.01/DOC_1
  · ⚠️ **[S22b]** Commissione UE, data del 1° luglio 2030: https://ec.europa.eu/newsroom/digital/items/877702
- **[S23]** TU IVA, D.Lgs. 10/2026 (art. 171: si applica dal 01/01/2027; artt. 72, 74–77), da Normattiva
  (memoria verificata dell'agente Danachnika, 2026-11-15) e richiamato da [S2, S4]. ⚠️ Recepimento di ViDA: fonte secondaria.
- **[S24]** AgID – Regolamento sui criteri per la fornitura dei servizi di conservazione, Allegato A:
  https://www.agid.gov.it/sites/default/files/repository_files/allegato_a_.pdf · ⚠️ **[S24b]** AgID, entrata in
  vigore delle Linee guida: https://www.agid.gov.it/it/agenzia/stampa-e-comunicazione/notizie/2022/01/03/gestione-conservazione-documentale-vigore-linee-guida-regolamento-online-il.html
- **[S25]** AgID Peppol Authority – home (ISO 27001 dal 01/07/2027, AP unico PA e NSO) e qualificazione AP/SMP:
  https://peppol.agid.gov.it/it/ · https://peppol.agid.gov.it/it/qualificazione-ap-smp/
- **[S26]** BlueNext – Brochure Suite Espando (2024):
  https://www.bluenext.it/wp-content/uploads/2024/07/Brochure-espando_RGB.pdf
- **[S27]** Aruba – Fatturazione Elettronica, acquisto (prezzi al 2026-12-01):
  https://www.pec.it/acquista-fatturazione-elettronica.aspx
- ⚠️ **[S28]** Bollo, fonti secondarie: https://www.ecnews.it/fiscale/in-pratica/guida-agli-adempimenti/imposta-di-bollo-sulle-fatture-elettroniche-2025/ ·
  https://www.informazionefiscale.it/Bollo-fatture-elettroniche-novita-DL-Semplificazioni-5000-euro-importo-scadenze
- ⚠️ **[S28b]** Termine di conservazione, fonti secondarie:
  https://quifinanza.it/fisco-tasse/conservazione-digitale-fattura-elettronica-obblighi-scadenze/1012716/
- ⚠️ **[S29]** Testo unico sanzioni dal 2027, fonte secondaria: https://www.fisco7.it/2026/09/omessa-fatturazione-e-mancato-reverse-charge-regimi-sanzionatori-a-confronto/
- ⚠️ **[S30]** D.Lgs. 81/2025, divieto sanitario a regime, fonti secondarie:
  https://www.ecnews.it/fiscale/in-pratica/guida-agli-adempimenti/divieto-di-fatturazione-elettronica-per-operazioni-sanitarie-a-regime/ ·
  https://www.mysolution.it/fisco/informazioni/news/2026/01/13/prestazioni-sanitarie-a-regime-il-divieto-di-fatturazione-elettronica-ai-privati/
- ⚠️ **[S31]** Qualificazione cloud ACN per la PA, fonti secondarie:
  https://www.agendadigitale.eu/sicurezza/regolamento-acn-per-infrastrutture-digitali-e-cloud-cosa-fare-per-diventare-fornitori-della-pa/
- **[S32]** Modulo "Comunicazione soggetto da abilitare/revocare" v2a, riservato agli operatori esteri senza
  stabile organizzazione: https://www.fatturapa.gov.it/export/documenti/guide/Comunicazione-soggetto-da-abilitare_revocare_v2a.pdf
- **[S33]** Agenzia delle Entrate – Services for foreign citizens (codice fiscale, Fisconline):
  https://www.agenziaentrate.gov.it/portale/web/guest/agenzia/amministrazione-trasparente/servizi-erogati/carta-servizi/servizi-per-gli-stranieri/services-for-foreign-citizens
- **[S34]** Normattiva – DPR 633/1972, art. 21 (vigente al 01/12/2026):
  https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art21
- **[S35]** Normattiva – DPR 633/1972, art. 39:
  https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art39
- **[S36]** Normattiva – TUIR (DPR 917/1986), art. 162:
  https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1986-12-22;917~art162
- ⚠️ **[S37]** Canoni software a non residenti, fonti secondarie:
  https://www.fiscoetasse.com/approfondimenti/16145-la-tassazione-dei-canoni-pagati-per-luso-o-la-concessione-in-uso-di-un-software.html ·
  https://www.ipsoa.it/documents/quotidiano/2023/02/21/uso-software-qualificazione-compensi-fini-convenzioni-doppie-imposizioni
- ⚠️ **[S38]** Codice fiscale per società estere (modello AA5/6), fonti secondarie:
  https://arlettipartners.com/it/codice-fiscale-aziende/ ·
  https://www.fiscoetasse.com/rassegna-stampa/8547-adempimenti-stranieri-codici-fiscali-difficili.html
- ⚠️ **[S39]** Certificati di firma esteri e SdI, fonte non ufficiale: https://forum.italia.it/t/firma-digital-e-trust-list-de-francia/6037
