# 10 — Permessi, certificazioni e obblighi di legge del prodotto

_Carbon Stealth VCC · 2026-12-11 · §A: agente Асансьорчика (norme ascensori, base privata `norme-ascensori`: qui solo
sigla, edizione, punto e valore, mai testo di norma). §B: agente Правният Разбирач (diritto UE dei prodotti connessi). Non è
consulenza legale né dichiarazione di conformità: decidono progettista, installatore, organismo notificato e un legale._

**Ipotesi.** Carbon Stealth immette a proprio marchio quadro, app e portale, quindi ne è il **fabbricante**. Dimensione
dell'impresa **da confermare** (micro: < 10 addetti e ≤ 2 M€): decide l'esenzione Data Act (art. 7(1)) e NIS2 (art. 2(1)).

## A. Ascensori: norme e percorso di conformità

Edizioni: UNI EN 81-20/50:2020 per il nuovo (fino alla fine della transizione a EN ISO 8100), UNI 10411-1/-11:2024 per la
modernizzazione; 81-28:2004, 81-70:2005 ed EN 13015:2002 sono le edizioni presenti nella base (per il nuovo superate, vedi A.5).
Puntatori `file.md:riga` = base privata `norme-ascensori`. Etichette: **S** letto nel testo · **P** nostra lettura, da confermare
con l'organismo · **I** incerto. Integra 02-normativa (non ripete).

### A.1 Programmazione e comandi da remoto

| Azione da remoto | Esito | Base | Et. |
|---|---|---|---|
| Leggere stato, guasti, contatori, registro | **ammesso** | 81-50 prosp. B.1 r. 7 `uni-en-81-50-2020.md:1369`; EN 13015 5.1 (monitoraggio remoto come aiuto alla manutenzione) `uni-en-13015-2002.md:141` | S |
| Tempi porte, parcheggio, blocco piani | **ammesso**: nessun punto lo vieta; limiti fissi nel PLC (DM 236/1989 8.1.12) e PLC fuori dai circuiti di sicurezza | — | P |
| Chiamate da remoto | **ammesse dalla norma**, ma escludibili in loco (5.12.1.7 `uni-en-81-20-2020.md:1125`) e neutralizzate in ispezione (5.12.1.5.2.1 a) `:1112`) e con bypass (5.12.1.8.3 a) `:1128`); registrazione remota della chiamata ammessa (81-70 G.2 `uni-en-81-70-2005.md:578`). **Scelta di prodotto: nessuna chiamata dal canale remoto** (09 §6, abuso n. 2) | S |
| Messa fuori servizio | nessun punto; nostre condizioni: allarme sempre attivo (81-28:2004 4.2.1 `uni-en-81-28-2004.md:84`), cabina al piano, nessuno a bordo | P |
| Reset di guasti non di sicurezza | nessun divieto | P |
| Reset di arresti di sicurezza | **no**: i testi li vogliono manuali o fatti dal manutentore — dispersione a terra 5.11.1.4 `:1066`, ACOP 5.6.6.7 `:740`, UCM 5.6.7.9 `:758`, limitatore di tempo 5.9.2.7.3 `:875`, limitatore di velocità 5.6.2.2.1.6 b) `:688`, ritorno dall'ispezione in fossa 5.12.1.5.2.2 c) `:1113`, contattore non ricaduto `:854`, `:868` | P/S |
| Soglie o codice di sicurezza | **no** | 81-50 B.1 r. 8 `uni-en-81-50-2020.md:1369`; 81-20 5.11.2.6 `:1091` | S |
| Aggiornamento del software di manovra (non di sicurezza) | **non trattato dai testi**. Rischio: può contare come cambio del «sistema di manovra» da annotare nel registro (81-20 App. C.2 b) `:1328`, 7.3.1 `:1264`); se un cambio funzionale sia modifica costruttiva lo decide l'organismo. **Scelta di prodotto: scaricato da remoto, installato solo in loco** (09 §5) | I |
| Manovra elettrica di emergenza | **no**: pressione mantenuta, operatore che vede la macchina, comandi sul posto (5.12.1.6.1 a), e) `:1123`; 5.9.2.3.4 `:864`) | S |
| Avvio remoto del recupero automatico al piano (ARD) | nessun punto (5.10.5.5 `:1034`) | I |

Teleallarme: il reset a distanza è previsto (81-28:2004 4.1.2 `uni-en-81-28-2004.md:73`); allarme attivo anche in manutenzione e
interfaccia con i circuiti di sicurezza secondo le loro regole (4.1.1, 4.2.2 `:65`, `:87`). Manovra manuale mai al passeggero
(CNR 661004/81 in UNI 10411-1:2024 App. B `uni-10411-1-2024.md:554`).

### A.2 Inverter, freno, UCM: punti che toccano il collegamento PLC ↔ inverter

| Punto (81-20:2020 salvo diversa indicazione) | Valore / esito | Nota | Et. |
|---|---|---|---|
| 0.4.14 | con inverter il limite del 115 % non è implicito → serve la sorveglianza di sovravelocità | `:46` | S |
| 5.6.2.2.1.6 a) + prosp. A.1 | arresto prima della velocità di intervento del limitatore; **SIL 2** se elettronico; vale anche per il quadro nuovo su impianto esistente (10411-1 11.1.2.1) | `:688`, `:1295`; `uni-10411-1-2024.md:171` | S |
| 5.9.2.2.2.3 b)–e) | freno non alimentato dal motore in generazione; nessun ritardo aggiunto; protezione del freno → energia tolta anche alla macchina; freno alimentato **dopo** il motore | `:854` | S |
| 5.9.2.5.4 a)–b) | contattore non ricaduto → moto impedito al più tardi alla prossima inversione, anche con guasto della sorveglianza | `:871` | S |
| 5.9.2.5.4 d) | STO EN 61800-5-2, SIL 3, HFT ≥ 1; **non** serve l'esame di tipo EN 81-50 (a differenza di c)) | `:871` | P |
| 5.10.1.1.3 | lo STO e i circuiti di 5.9.2.5.4 c) e 5.9.2.2.2.3 a) 2) devono avere l'**immunità EN 12016 dei circuiti di sicurezza** | `:999` | S |
| 5.6.7.3 | l'UCM non deve dipendere da componenti che regolano la velocità, salvo ridondanza con autocontrollo (il freno conta come ridondante) | `:751` | S |
| 5.6.7.7 / 5.6.7.8 + A.1 | rilevamento UCM **SIL 2**, attivazione **SIL 1**; esame di tipo per sistema o sottosistemi (81-50 5.8.1 `uni-en-81-50-2020.md:577`); 10 prove su rilevatore e 10 sull'autocontrollo (5.8.3.2.4/.5 `:634`, `:636`) | `:756–757` | S |
| **Encoder dell'inverter per l'UCM** | solo se rilevatore + logica formano un sottosistema con esame di tipo 81-50 5.8 (SIL 2) e rispettano 5.6.7.3; con PLC o inverter non certificati: **no** | `:762` | P |
| 5.9.2.3.1 b) / 5.9.2.2.2.7 | emergenza elettrica: al piano entro **1 h**, **≤ 0,30 m/s**; apertura del freno da riserva a ricarica automatica | `:861`, `:858` | S |
| 5.9.2.4 | **+5 %** anche su livellamento, rilivellamento, ispezione, emergenza | `:866` | S |
| 5.12.1.4 b), c) | contatti porta neutralizzati solo dopo il comando di arresto; con porte di piano manuali e macchina non legata alla rete: verifica di ≤ 0,80 m/s all'ingresso della zona | `:1105` | S |
| **5.12.1.3** + A.1 (SIL 3) | **solo con ammortizzatori a corsa ridotta** (5.8.2.2.2: v > 2,5 m/s): altrimenti **non serve** — corregge 02 e 03, che la davano per sempre necessaria | `:1104`, `:834`, `:1308` | S |
| ARD su impianto esistente | regole anteriori al 1987 + pareri CNR; mai a generali aperti; commutazione secondo 5.11.2 | `uni-10411-1-2024.md:225`, `:554`, `:574` | S |
| Velocità dell'ARD automatico | **non fissata** nei punti appresi (solo ≤ 0,30 m/s per l'emergenza elettrica) | — | S |

### A.3 Percorso autorizzativo

Testi di legge vigenti (Normattiva, letti il 2026-12-11):

| Atto | Punto | Contenuto | Et. |
|---|---|---|---|
| DPR 162/1999 e s.m.i. | art. 2 c. 1 **lett. cc) n. 5** (dal 16/3/2017) | sostituzione del **quadro elettrico** = **modifica costruttiva** | S |
| idem | art. 12 c. 1–3 | comunicazione al Comune **entro 60 giorni** dalla dichiarazione di conformità; oltre, verifica straordinaria di attivazione; matricola entro 30 giorni | S |
| idem | art. 12 c. 4–6 | dopo una modifica costruttiva: nuova comunicazione a Comune e verificatore, altrimenti l'impianto non può essere esercito | S |
| idem | art. 13 c. 1 | verifica periodica ogni 2 anni (ASL/ARPA, organismi notificati, organismi di ispezione di tipo A) | S |
| idem | art. 14 c. 3 | **verifica straordinaria** dopo le modifiche di lett. cc) | S |
| idem | art. 17 | solo divieti d'uso: non riguarda il quadro | S |
| DM 37/2008 | art. 1 c. 2 lett. f) | impianti di sollevamento → impresa abilitata e dichiarazione di conformità | S |
| Dir. 2014/33/UE | All. III n. 6 | componenti di sicurezza: dispositivi elettrici con circuiti di sicurezza a componenti elettronici | S |
| idem | art. 15 | componenti di sicurezza: B + C2, B + E, oppure H | S |
| idem | art. 16 | ascensori: B + V/X/XII, XI + V/X/XII, **G** (verifica dell'unità) oppure **H1** | S |

Fonti: [DPR 162/1999 art. 2](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1999-04-30;162~art2)
(stesso indirizzo con `~art12`, `~art13`, `~art14`, `~art17`) · [DM 37/2008](https://www.normattiva.it/uri-res/N2Ls?urn:nir:ministero.sviluppo.economico:decreto:2008-01-22;37~art1) ·
[Dir. 2014/33/UE](https://publications.europa.eu/resource/celex/32014L0033).

**(a) Ascensore nuovo con il nostro quadro**

| Chi | Che cosa |
|---|---|
| **Noi** (fabbricante del quadro) | il quadro **non** è componente dell'All. III se non contiene circuiti di sicurezza elettronici: è valutato dentro l'ascensore. Diamo all'installatore la documentazione (sotto). Per un modulo elettronico di sicurezza progettato da noi: esame UE del tipo (All. IV A) + C2/E, oppure H |
| **Installatore** | sceglie il modulo dell'art. 16, firma la dichiarazione UE, appone la marcatura CE, consegna manuale e registro (81-20 7.1–7.3 `uni-en-81-20-2020.md:1259–1265`) |
| **Organismo notificato** | esegue il modulo scelto |
| **Proprietario** | comunica al Comune entro 60 giorni; matricola entro 30 giorni |

**(b) Sostituzione del solo quadro (modernizzazione):** 1) modifica costruttiva (lett. cc) n. 5) → 2) lavori secondo UNI 10411
(02 §10) → 3) dichiarazione di conformità DM 37/2008 con App. C/A (10411-1 25.3 `uni-10411-1-2024.md:482`) → 4) nuova
comunicazione a Comune e verificatore (art. 12 c. 4) → 5) **verifica straordinaria** (art. 14 c. 3) → 6) Tabella C del
DM 23/07/2009 se la modernizzazione è significativa. Nessuna nuova marcatura CE 2014/33 (P).

**Documenti che il fabbricante del quadro deve dare:** schemi IEC 60617 (81-20 7.3.2 a) 6) `:1265`); analisi dei guasti
(5.11.1.2, 5.11.2.3; 81-50 5.6.3.3 `uni-en-81-50-2020.md:512`); istruzioni (7.2.2–7.2.4 con EN 13015 `:1261–1263`); rapporti EMC
EN 12015/12016 **compresa l'immunità di sicurezza dello STO** (`:999`); certificati di esame di tipo e dichiarazioni dei moduli
acquistati e rispetto delle loro condizioni d'interfaccia (App. B `:1323`; 81-50 5.6.4, 5.8.1). Solo per la modernizzazione:
relazione su cavi e taratura dell'inverter, istruzioni per le prove di isolamento (10411-1 App. C 11.1 `uni-10411-1-2024.md:629`),
valutazione della sicurezza (`:642`), manuali presso l'impianto (25.5 `:486`).

**Come si evita un proprio esame di tipo (P):** catena cablata a contatti; PLC solo in lettura; sorveglianza dei contattori
secondo 5.9.2.6; 2 contattori o STO 5.9.2.5.4 d); moduli già certificati per livellamento/bypass, UCM e sovravelocità elettronica.

### A.4 Percorso PESSRAL (se un giorno le funzioni di sicurezza entrano nel nostro software)

- SIL minimi (prosp. A.1 `uni-en-81-20-2020.md:1269–1316`): **SIL 3** porte e blocchi, bypass, ispezione, emergenza, STOP ·
  **SIL 2** livellamento, sovravelocità, rilevamento UCM · **SIL 1** attivazione UCM.
- Regole: 81-50 5.16 → prosp. B.1–B.3 per tutti i SIL, più B.4/B.5/B.6 secondo il SIL; SIL 3 = ≥ 2 canali con confronto
  (`uni-en-81-50-2020.md:1353`, `:1369–1436`). Riferimento EN 61508-2/-3/-7:2010.
- Esame di tipo: documentazione **con i listati sorgente** (`:480`, `:485`), campioni (`:490`), vibrazioni 10–55 Hz e
  0 °C / +65 °C per ≥ 4 h (`:494`, `:506`), ispezione di ogni istruzione e prove a inserzione di guasti (`:514`).
- Organismi italiani abilitati all'**All. IV A** (decreti MIMIT): **IMQ S.p.A.** (anche All. III n. 6, fino al 9/3/2029 —
  [IMQ](https://www.imq.it/storage/documents/it/Ascensori%20e%20componenti%20(LIFT).pdf)), **TÜV Austria Italia S.p.A.**
  (fino al 19/6/2028 — [decreto](https://it.tuvaustria.com/wp-content/uploads/sites/7/2022/10/mimit.AOO_MT.Provvedimenti-interniR.0000255.11-06-2024.pdf)).
  **Eurofins Product Testing Italy: All. IV A tolto** con decreto del 23/07/2025
  ([decreto](https://cdnmedia.eurofins.com/european-west/media/fatfme5e/lift-decreto-rinnovo-2024-06-05-e-riduzione-autorizzazione-2025-07-24.pdf)).
  Numeri NANDO, ICIM, Liftinstituut, TÜV SÜD: **non verificati** ([NANDO](https://webgate.ec.europa.eu/single-market-compliance-space/#/notified-bodies/by-legislation)).

### A.5 Edizioni a dicembre 2026

- **EN ISO 8100-1/-2:2026: non risultano citate in GUUE (P).** L'ultima modifica trovata della Decisione (UE) 2021/76 è la
  Decisione (UE) 2025/2383 del 25/11/2025, che aggiunge EN 81-76:2025
  ([Commissione](https://single-market-economy.ec.europa.eu/single-market/goods/european-standards/harmonised-standards/lifts_en),
  [ELI](https://eur-lex.europa.eu/eli/dec_impl/2025/2383/oj)). Data di ritiro di EN 81-20/50 e transizione: **nessuna fonte
  ufficiale** (i «36 mesi» sono una previsione di settore). Correzione a 05 §3 (che dava la citazione attesa nel 3° trimestre 2026).
- **ISO 8102-20 (cybersicurezza):** ed. 1 del 2022 pubblicata; **ISO/FDIS 8102-20** (ed. 2) allo stadio **50.00 dal 2026-10-07**
  (ISO/TC 178): copre funzioni essenziali, di sicurezza e di allarme e le interfacce verso cloud e strumenti di servizio; non
  si applica agli impianti installati prima della pubblicazione ([ISO](https://committee.iso.org/standard/90297.html)).
  Adozione come EN: non trovata.
- **EN 81-28:2022 ed EN 81-70:2021+A1:2022: non nella base**; differenze rispetto al 2004/2005 non note. UNI 10411-11 11.1.2 g)
  accetta la 81-28:2022 se l'allarme è conforme anche alla 2004 (`uni-10411-11-2024.md:170`).

**Non nei testi appresi:** EN ISO 8100-1/-2, contenuto di ISO 8102-20, EN 81-28:2022, EN 81-70:2021+A1, EN 81-76:2025, EN 627,
EN 61800-5-2, EN 61508, EN 12015/12016, EN 60204-1; una regola sull'aggiornamento remoto di software non di sicurezza; una
velocità per l'ARD automatico; i numeri NANDO. **Ogni voce P o I va validata con l'organismo notificato.**

## B. Diritto UE del prodotto connesso (esclusa la Direttiva Ascensori)

| # | Atto | Si applica? | Obbligo chiave | Data | Articoli | Fonte |
|---|---|---|---|---|---|---|
| 1 | **CRA** Reg. (UE) 2024/2847 — quadro | **Sì** (le esclusioni art. 2(2)–(4) non toccano gli ascensori) | requisiti essenziali All. I, analisi del rischio, SBOM, gestione vulnerabilità, periodo di supporto, DoC UE e CE | segnalazioni **già dall'11/9/2026**; organismi notificati dall'11/6/2026; tutto il resto dall'**11/12/2027** | 2, 3(1), 13, 14, 32, 69, 71(2) | [ELI](https://eur-lex.europa.eu/eli/reg/2024/2847/oj) |
| 1b | CRA — classe | **default** (Probabile): All. III/IV non citano PLC né ascensori; un modem integrato non rende «importante» il prodotto (Reg. es. 2025/2392, cons. 4) | modulo A (autovalutazione) | — | 7(1), 32(1) | [Reg. 2025/2392](https://eur-lex.europa.eu/eli/reg_impl/2025/2392/oj) |
| 1c | CRA — app mobile | **Sì** (Probabile) | stessi obblighi, stesso fascicolo tecnico | 11/12/2027 | 3(1) | come 1 |
| 1d | CRA — portale | **Sì come RDPS** se senza portale il quadro perde una funzione (comandi, configurazione, aggiornamenti, accessi); la sola telemetria statistica non lo è | entra nell'analisi del rischio; *due diligence* sul fornitore IaaS | 11/12/2027 | 3(2); Guida C/2026/6013 p.ti 184–192 | [Guida](https://eur-lex.europa.eu/eli/C/2026/6013/oj) |
| 1e | CRA — router **rimarchiato** col nostro nome | **Sì, classe I** (router e modem cellulari) | norma armonizzata o organismo notificato | 11/12/2027 | 7(1), 32(2); All. III p.to 12 | come 1b |
| 2 | **RED** 2014/53/UE con radio **integrata** nel quadro | **Sì**: diventiamo fabbricanti di apparecchiatura radio | sicurezza elettrica senza limite di tensione (3(1)(a)), EMC, 3(3)(d)(e)(f) con il Reg. del. 2022/30 ed EN 18031-1/-2 | 3(3)(d)(e)(f) dall'1/8/2025 | 2, 3, 17 | [ELI](https://eur-lex.europa.eu/eli/dir/2014/53/oj) |
| 2b | EN 18031-1/-2/-3 | citate **con restrizioni**: nessuna presunzione se l'utente può non impostare una password (cl. 6.2.5.1/6.2.5.2) | mai credenziali assenti o di default | GU 30/1/2025 | Dec. es. 2025/138 | [ELI](https://eur-lex.europa.eu/eli/dec_impl/2025/138/oj) |
| 2c | Reg. del. 2022/30 | **abrogato con effetto dall'11/12/2027** dal Reg. del. 2026/339: poi vale il CRA | fino al 10/12/2027 RED + DA | 11/12/2027 | 2026/339 art. 1 | [ELI](https://eur-lex.europa.eu/eli/reg_del/2026/339/oj) |
| 3 | **Data Act** Reg. (UE) 2023/2854 | **Sì**, salvo esenzione micro/piccole (7(1)) | quadro = prodotto connesso, portale/app = servizio correlato; **accesso ai dati by design**, gratuito e leggibile da macchina (3(1)); informativa precontrattuale (3(2)–(3)); **condivisione con un terzo scelto dall'utente, es. il nuovo manutentore** (5(1)); niente clausole B2B abusive (13) | dal 12/9/2025; art. 3(1) per prodotti immessi **dopo il 12/9/2026** | 2, 3, 4, 5, 7, 13 | [ELI](https://eur-lex.europa.eu/eli/reg/2023/2854/oj) |
| 3b | Data Act Capo VI (*switching*) | **Incerto**: dipende se il portale è un «servizio di trattamento dati» (2(8)) | portabilità e uscita senza oneri dal 12/1/2027 | 12/1/2027 | 23–31 | come 3 |
| 4 | **Responsabilità per prodotti difettosi** Dir. (UE) 2024/2853 | **Sì**: il software è un prodotto | responsabilità oggettiva; il **mancato aggiornamento di sicurezza** non è un'esimente (11(2)); conta la cybersicurezza (7(2)(f)); chi modifica in modo sostanziale diventa fabbricante (8(2)) | prodotti immessi dopo l'8/12/2026; recepimento entro il 9/12/2026 (IT: D.Lgs. 211/2026 — estremi trovati, testo non aperto) | 4, 6, 7, 8, 11 | [ELI](https://eur-lex.europa.eu/eli/dir/2024/2853/oj) |
| 5 | **GDPR** | **Sì** | account e log dei tecnici, impianto ↔ indirizzo; per i dati dell'impianto siamo **responsabili** (DPA art. 28) del manutentore/condominio, **titolari** per account e sicurezza del servizio; DPIA probabile (monitoraggio di lavoratori + IoT) | in vigore | 5, 6, 9, 28, 32, 35 | [ELI](https://eur-lex.europa.eu/eli/reg/2016/679/oj) |
| 6 | **NIS2** Dir. 2022/2555 | **no se micro/piccola**; da media impresa: «soggetto importante» (All. II, fabbricazione di macchinari, NACE C28) | misure di rischio (21), notifiche (23); i clienti NIS2 imporranno requisiti di fornitura | IT: D.Lgs. 138/2024 | 2(1), 21, 23 | [ELI](https://eur-lex.europa.eu/eli/dir/2022/2555/oj) |
| 7 | **AI Act** Reg. (UE) 2024/1689 | manutenzione predittiva **consultiva**: non alto rischio (Probabile); alto rischio solo se agisce su una funzione di sicurezza di un prodotto con valutazione di terza parte (ascensori: All. I sez. A p.to 4) | — | art. 6(1)/All. I dal **2/8/2028** (Reg. 2026/1744) | 3(14), 6(1) | [ELI](https://eur-lex.europa.eu/eli/reg/2024/1689/oj) |
| 8 | Macchine Reg. (UE) 2023/1230 | solo piattaforme ≤ 0,15 m/s (gli ascensori restano nella 2014/33/UE) | — | 20/1/2027 (rettifica) | 54 | [rettifica](https://eur-lex.europa.eu/eli/reg/2023/1230/corrigendum/2023-07-04/oj) |
| 9 | EMC 2014/30 | **Sì** (Probabile) se il quadro è venduto come apparecchio; con radio integrata vale la RED 3(1)(b) | marcatura CE EMC (norme di prodotto EN 12015/12016) | in vigore | 2(2), 3(1) | [ELI](https://eur-lex.europa.eu/eli/dir/2014/30/oj) |
| 10 | LVD 2014/35 | **No**: All. II esclude le parti elettriche degli ascensori; interazione con RED 3(1)(a) **incerta** | — | — | All. II | [ELI](https://eur-lex.europa.eu/eli/dir/2014/35/oj) |

**Segnalazioni CRA (già in vigore):** vulnerabilità attivamente sfruttata → preallarme 24 h, notifica 72 h, rapporto finale
entro 14 giorni dalla correzione; incidente grave → 24 h, 72 h, 1 mese (art. 14). Piattaforma unica ENISA operativa dall'11/9/2026
([ENISA](https://www.enisa.europa.eu/news/the-cra-single-reporting-platform-is-launched)). Vale **anche per i prodotti già
venduti** (69(3)). Supporto ≥ 5 anni e adeguato alla vita del prodotto (13(8)) — per un ascensore conviene dichiarare
**almeno 10 anni**; aggiornamenti disponibili ≥ 10 anni (13(9)); sanzioni fino a 15 M€ o 2,5 % del fatturato (64).

**Radio integrata o router esterno (decisione da prendere prima dello schema elettrico).** Integrata = RED + EN 18031-1/-2 su
di noi, e organismo notificato se le norme armonizzate non sono applicate per intero. **Raccomandazione v1: quadro solo
Ethernet + router CE di terzi non rimarchiato** che porta sia LTE sia l'AP Wi-Fi; se rimarchiamo il router, è un nostro
prodotto di classe I CRA.

**Data Act come argomento commerciale.** Il condominio può pretendere i dati e farli passare al **nuovo manutentore**: in un
mercato dove i quadri proprietari legano l'impianto al manutentore, un quadro «aperto per legge e per progetto» è un
vantaggio, non un costo.

## C. Che cosa decidere ora nel progetto

| Priorità | Decisione | Base |
|---|---|---|
| Alta | **Secure by default**: password uniche per esemplare o imposte al primo avvio, firmware firmato, SBOM nella build | CRA All. I; EN 18031 cl. 6.2.5.x |
| Alta | **Processo di segnalazione attivo ora**: registrazione sulla piattaforma ENISA, reperibilità 24 h, `security.txt`, politica di divulgazione coordinata | CRA art. 14, già in vigore |
| Alta | **Radio esterna** per la v1 (sopra) | RED, CRA |
| Alta | **Periodo di supporto dichiarato** (≥ 10 anni) e contratti di disponibilità con i fornitori di PLC e OS | CRA 13(8) |
| Alta | **Data Act by design**: esportazione completa per impianto, funzione «trasferisci al nuovo manutentore», informativa nel contratto | Data Act 3, 5 |
| Media | **Nessuna funzione di sicurezza modificabile da remoto**: tiene fuori anche AI Act e riduce la responsabilità prodotti | §A; AI Act 6; Dir. 2024/2853 |
| Media | GDPR: modello di DPA per i manutentori, log minimizzati, cloud UE con DPA, **teleallarme fuori dal nostro cloud**, niente camera in cabina nella v1 | GDPR 28, 35 |
| Media | Confermare la **dimensione dell'impresa** e i legami societari | Data Act 7(1), NIS2 2(1) |
| Bassa | Contratti B2B senza vincoli al cambio di manutentore | Data Act 13 |
