# 06 — Quadro di manovra connesso: studio di fattibilità di prodotto (sintesi e decisione)

_Carbon Stealth VCC · 2026-12-11 · Italiano · Aggiorna lo studio del 2026-10-07 (file 01–05) con: scelta di PLC e
inverter, linguaggio (Rust), interfaccia dal telefono, GSM/LTE, portale + app, permessi e diritto UE del prodotto connesso.
Dettagli nei file 07–10. Documento di studio: **non** è un progetto esecutivo né una dichiarazione di conformità._

**Chi ha lavorato:** Асансьорчика (norme ascensori e permessi), Правният Разбирач (CRA, RED, Data Act, responsabilità
prodotti, GDPR, NIS2, AI Act), Стражата (cybersicurezza), Мобилджията (app e connessione locale), due ricerche di mercato
(PLC/Rust, inverter/bus) e la sintesi. Ogni dato ha la sua fonte nei file di dettaglio; i prezzi senza fonte non compaiono.

## 1. Verdetto

**Fattibile**, con quattro condizioni che rendono il prodotto certificabile senza un proprio esame di tipo sulla manovra:

1. **La sicurezza resta fuori dal nostro software nella v1**: catena cablata, STO certificato dell'inverter, sistema di
   posizione SIL 3 con unità di valutazione certificata, moduli certificati per bypass porte e UCM (02, 08).
2. **Il quadro è solo Ethernet**: Wi-Fi locale e LTE in un router CE di terzi non rimarchiato → il quadro resta fuori da
   RED/EN 18031 (10 §B).
3. **CRA, Data Act e responsabilità per prodotti difettosi dal primo giorno**: le segnalazioni CRA valgono già (dall'11/9/2026)
   anche per i quadri venduti oggi; l'accesso ai dati by design vale per i prodotti immessi dopo il 12/9/2026 (10 §B).
4. **Parere preliminare dell'organismo notificato** su architettura, lettura della catena e programmazione remota, prima del
   progetto esecutivo (10 §A).

Il rischio maggiore **non** è normativo ma di esecuzione: CiA 417 e DCP vanno scritti da noi (in Rust non esiste nulla di
pronto), i dati diagnostici degli inverter vanno chiesti modello per modello, e il mercato italiano è dominato da schede
proprietarie e da quadri+drive integrati molto economici.

## 2. Che cosa rende il prodotto «ultra moderno» (e vendibile)

| Leva | Che cosa significa | Dove |
|---|---|---|
| **Aperto per protocollo** | bus CiA 417 (CANopen-Lift): l'installatore sceglie inverter, porte e posizionamento di marche diverse; DCP/Modbus per il retrofit | 08 |
| **Aperto per legge** | Data Act: dati dell'impianto esportabili e trasferibili al nuovo manutentore — contro il lock-in dei quadri proprietari | 10 §B |
| **Diagnostica dell'inverter nel portale** | stessa diagnostica (codici, correnti, bus DC, temperature, freno, contatori) qualunque inverter, tramite tabelle di mappatura per modello | 08 §0b |
| **Programmazione dal telefono** | app con UI completa in loco via Wi-Fi anche senza campo, con ticket firmati offline | 09 §3 |
| **Programmazione remota sicura** | comandi firmati, 4 occhi, conferma in loco per le operazioni pericolose, mai sicurezza da remoto | 09 §4 |
| **Software memory-safe** | Rust con nucleo `no_std` portabile su scheda propria e toolchain qualificabile (Ferrocene) | 07 §0 |
| **Senza magneti nel vano** | posizionamento assoluto SIL 3 su CiA 417 | 08 §0b |
| **Ecosistema** | integrazione con ERP Ascensori (libretto, interventi) e ChatChat (assistente di diagnosi sui nostri codici guasto) | 09 §4 |

## 3. Architettura raccomandata (v1)

```
                       Cloud UE (Carbon Stealth)
          Portale + API ── broker MQTT 5 (mTLS) ── ERP Ascensori / ChatChat
                                   ▲  solo in uscita, APN privato
                                   │
 ┌──────────────── QUADRO ─────────┼────────────────────────────────────────┐
 │  Router CE di terzi (LTE + AP Wi-Fi spento di default) ◄─ chiave in quadro│
 │                                 │ Ethernet                               │
 │  RevPi Connect 5 (100418) ─ Rust: nucleo di manovra no_std + gateway API  │
 │    ├─ CAN FD ── CiA 417: inverter · posizionamento SIL3 · porte · piani   │
 │    ├─ RS485 ── DCP3/4 o Modbus RTU (inverter senza CiA 417, retrofit)     │
 │    └─ PiBridge ── DI/DO: lettura isolata dei tratti di catena, comandi    │
 │                                                                          │
 │  SICUREZZA (fuori dal software): catena 48 V c.c. cablata · STO SIL 3 o   │
 │  2 contattori · unità di valutazione SIL3 del posizionamento · moduli    │
 │  certificati bypass/UCM · limitatore e paracadute                        │
 │  Teleallarme EN 81-28 4G VoLTE con SIM e batteria proprie (separato)      │
 └──────────────────────────────────────────────────────────────────────────┘
        ▲ in loco: app (HTTPS con certificato del quadro fissato, ticket offline)
```

## 4. Componenti e prezzi trovati

| Componente | Scelta | Prezzo con fonte | Fonte / file |
|---|---|---|---|
| Controllore | KUNBUS RevPi Connect 5, 100418 (CAN FD + RS485, senza WLAN) | «da 581 €» (IVA NV); variante da quotare | [KUNBUS](https://revolutionpi.com/shop/en/revpi-connect-5) · 07 |
| Alternative quotate | Siemens S7-1200 G2 1214C 469,56 € IVA escl. · Phoenix AXC F 2152 830,11 € IVA escl. (snippet) · Arduino Opta 171 € IVA incl. | — | 07 §2 |
| Moduli I/O | RevPi DIO/DI/DO via PiBridge | **preventivo** | 07 |
| Inverter | KEB F6 Lift / Fuji LM2A / WEG ADL500 / Yaskawa LA700 | Fuji FRN0015LM2A-4E **€ 1.019** (IVA n.i.); altri **preventivo** | 08 §1c |
| Posizionamento SIL 3 + valutazione | Kübler LES02+PSU02 o ELGO LIMAX33 RED + SAFE BOX | **preventivo** | 08 §4 |
| Router LTE + Wi-Fi | router industriale CE con dichiarazione EN 18031 (da verificare) | RUTX50 (5G) 494,80 € — sovradimensionato; modello LTE **preventivo** | 03 · 09 §2 |
| Teleallarme 4G | 2N / AVIRE / equivalente con certificato EN 81-28 | Guardian ETS ≈ 624 USD | 03 · 09 §2 |
| Armadio | 600×500×250 | 171,32 € IVA escl. | 03 |

I totali di materiale di 03-costi (≈ 3.700 / 5.800 / 8.300 € per 12 fermate) restano l'ordine di grandezza; la configurazione
qui sopra sta nella fascia «consigliata» e cambia soprattutto per il posizionamento SIL 3 (che sostituisce magneti, parte del
modulo UCM e il bypass) — **senza listini pubblici il totale non si può chiudere**: servono i preventivi di 08 e 03 §5.

## 5. Linguaggio di programmazione

**Rust come linguaggio principale, con ripiego IEC 61131-3 (CODESYS) sullo stesso hardware.** Nessun costruttore di PLC
supporta Rust ufficialmente, ma su un controllore Linux aperto un binario Rust è normale; il nucleo di manovra `no_std`
gira domani su una scheda STM32 con toolchain **Ferrocene** qualificata IEC 61508 SIL 3 per i target Cortex-M (non per
Linux ARM). CiA 417 e DCP vanno scritti da noi. La scelta definitiva si prende al termine del prototipo (fase P1). Dettagli e
fonti: 07 §0, §3, §4.

## 6. Permessi in sintesi

| Tema | In breve | Dettaglio |
|---|---|---|
| **Ascensore nuovo** | il quadro senza circuiti di sicurezza elettronici **non** è componente di sicurezza (All. III n. 6 della 2014/33/UE): è valutato dentro l'ascensore; l'installatore sceglie il modulo (B, G, H1…) e firma la dichiarazione UE; noi diamo schemi, analisi dei guasti, istruzioni, rapporti EMC (anche immunità di sicurezza dello STO) | 10 §A.3 (a) |
| **Modernizzazione** | sostituire il quadro è **modifica costruttiva** (DPR 162/1999 art. 2 lett. cc) n. 5): UNI 10411 → dichiarazione DM 37/2008 con App. C/A → comunicazione a Comune e verificatore → **verifica straordinaria** (art. 14 c. 3) | 10 §A.3 (b) |
| **Da remoto** | sì: lettura, tempi porte, parcheggio, blocco piani, reset non di sicurezza; no: reset di arresti di sicurezza, soglie e codice di sicurezza, manovra di emergenza. Aggiornare la manovra da remoto **non è trattato** dai testi → si scarica da remoto e si installa in loco | 10 §A.1 |
| **Inverter** | STO SIL 3 (EN 61800-5-2) senza esame di tipo EN 81-50 (P) ma con immunità EN 12016 di sicurezza; l'encoder dell'inverter per l'UCM solo dentro un sottosistema con esame di tipo; 5.12.1.3 serve solo con ammortizzatori a corsa ridotta | 10 §A.2 |
| **Se un giorno la sicurezza va nel software** | PESSRAL con esame UE del tipo (All. IV A): organismi italiani abilitati IMQ, TÜV Austria Italia (Eurofins non più dal 23/07/2025) | 10 §A.4 |
| **Edizioni** | EN ISO 8100-1/-2 non risultano ancora citate in GUUE (P); ISO/FDIS 8102-20 (cybersicurezza ascensori) in approvazione dal 7/10/2026 | 10 §A.5 |
| **Diritto UE del prodotto connesso** | CRA (segnalazioni già in vigore, resto dall'11/12/2027, classe default), Data Act (accesso e trasferimento dei dati), responsabilità prodotti (software incluso, dall'8/12/2026), GDPR (DPA, probabile DPIA), RED solo con radio integrata, NIS2 solo da media impresa | 10 §B |

## 7. Costi di sviluppo (stima, non preventivo)

| Blocco | Giorni-uomo | Base |
|---|---|---|
| Software di manovra in Rust: nucleo, simulatore di vano 12/24 fermate, I/O, CiA 301/417, DCP, Modbus, mappature di 4 inverter | 250–380 | stima di Carbon Stealth |
| App, portale, API locale, cloud MQTT, push, store | 185–270 | Мобилджията (09 §8) |
| Sicurezza: PKI e secure element, secure boot, OTA TUF A/B, SBOM, processo CRA, test con il Прониквача | 40–70 | stima su 09 §5–7 |
| Progetto elettrico: schemi, analisi dei guasti, fascicolo tecnico, istruzioni | 60–100 | stima su 02 e 10 §A |
| Banco di prova, pre-serie, pilota, prove in sito | 40–60 | stima |
| **Totale** | **≈ 575–880** (≈ 2,6–4 anni-persona) | con 3 persone: **12–16 mesi** al pilota |

**Costi esterni da preventivare** (nessun prezzo pubblico trovato): laboratorio EMC (EN 12015/12016), organismo notificato
(parere preliminare + verifica dell'impianto pilota), accesso alla specifica CiA 417 (download con login; se riservato ai soci
è NV), acquisto delle norme mancanti (EN ISO 8100-1/-2, EN 81-28:2022, EN 81-70:2021+A1, ISO 8102-20, IEC 62443-4-1/-2),
legale (DPA, contratti B2B, documentazione CRA), certificati e HSM della PKI.

## 8. Piano

| Fase | Durata (stima) | Uscita |
|---|---|---|
| **P0 — Decisioni e preventivi** | 1–2 mesi | decisioni della §11, preventivi (inverter, posizionamento, moduli, router, teleallarme), norme acquistate, parere preliminare dell'organismo |
| **P1 — Prototipo al banco** | 4–6 mesi | RevPi + 1 inverter CiA 417 + posizionamento + simulatore; misura del ciclo; **decisione Rust ↔ CODESYS** |
| **P2 — Prodotto minimo** | 4–6 mesi | app e portale MVP, PKI e OTA, quadro di pre-serie, prove EMC, fascicolo tecnico, processo CRA attivo |
| **P3 — Pilota** | 2–3 mesi | 1 modernizzazione + 1 impianto nuovo, verifica straordinaria / prove di 81-20 6.3 |
| **Fase 2 (dopo il pilota)** | — | scheda propria (Rust `no_std` + Ferrocene), eventuale radio integrata (RED/EN 18031 → CRA dall'11/12/2027), eventuale PESSRAL proprio con esame di tipo |

## 9. Mercato e concorrenza

- **Italia:** circa **1 milione** di ascensori (studio CRESME per ANIE AssoAscensori), circa il **40 % con più di 30 anni**
  ([Il Sole 24 Ore](https://en.ilsole24ore.com/art/in-italia-ci-sono-milione-ascensori-presenti-pero-solo-49percento-edifici-AFWxkaXD)):
  il mercato della modernizzazione (sostituzione del quadro = modifica costruttiva) è il primo bersaglio.

| Concorrente | Che cosa offre | Fonte |
|---|---|---|
| Inovance/Monarch NICE3000new | quadro + drive integrato, CAN/Modbus/GSM; Alibaba USD 300–1000 per set (fuori UE) | 08 §5 |
| Arkel ARCODE | quadro + drive contactorless con STO, DoC EN 81-20/50; ARKEL Cloud + Arlift | 08 §5 |
| New Lift FST-3 | quadro; **Elevision 4.0** per il monitoraggio, app ECO per l'utente | [newlift.de](https://www.newlift.de/home-en.html) |
| Schmersal / Böhnke+Partner bp408 | quadro CiA 417 + DCP; **EYELEVATE** (app e cloud), WinMOS300 | [Schmersal](https://products.schmersal.com/it_CH/eyelevate-1002099573) |
| Kollmorgen MPK411 | quadro con 2× CiA 417 e DCP | [MPK411](https://www.scribd.com/document/499255930/MPK-411-GB) |
| Grandi gruppi | Otis ONE (legato all'equipaggiamento Otis), Schindler Ahead (dichiarato compatibile anche con altre marche), TK Elevator MAX | [Otis](https://otis.com/products-services/otis-signature-service/otis-one), [Schindler](https://www.schindler.com/uk/internet/en/service-maintenance/digital/remotemonitoring.html), [TKE](https://www.tkelevator.com/us-en/service/max-digital-services/) |

**Posizionamento proposto:** il quadro per il **manutentore indipendente** — aperto (CiA 417, Data Act), con portale e app
inclusi, integrato con il gestionale; non competere sul prezzo con i quadri integrati asiatici, ma sul costo totale
(diagnostica remota = meno uscite a vuoto) e sull'assenza di lock-in.

## 10. Rischi principali

| # | Rischio | Probabilità | Mitigazione |
|---|---|---|---|
| 1 | CiA 417 / DCP in Rust più lunghi del previsto | alta | stack C collaudato (CANopenNode/Lely, Apache-2.0) via FFI; un solo inverter nel prototipo |
| 2 | Mappe diagnostiche degli inverter non pubbliche | alta | accordi con 2 fornitori prima di P1 (NDA) |
| 3 | Organismo notificato non accetta lettura della catena / programmazione remota | media | parere preliminare in P0; remoto limitato come in 09 §4 |
| 4 | Ciclo deterministico su Linux non sufficiente | media | misura in P1; ripiego CODESYS sullo stesso hardware |
| 5 | Longevità del RevPi (CM5) | media | dichiarazione di disponibilità; nucleo `no_std` portabile su scheda propria |
| 6 | Obblighi CRA (supporto ≥ 10 anni, segnalazioni) sottovalutati | media | processo attivo da P2; costi di manutenzione nel prezzo |
| 7 | EN ISO 8100-1/-2 cambia requisiti per il nuovo | media | vedi §6; progettare sull'edizione in vigore al momento del pilota |
| 8 | Accettazione degli installatori | media | pilota con un manutentore partner; formazione; ChatChat |

## 11. Decisioni che spettano al committente

1. **Dimensione dell'impresa** e legami societari (esenzioni Data Act e NIS2).
2. **Radio**: router esterno (raccomandato per la v1) o radio integrata nel quadro.
3. **Rust** come linguaggio principale con ripiego CODESYS: confermare.
4. **Portale multi-organizzazione** (più ditte di manutenzione): sì/no.
5. **App** negli store pubblici o distribuzione B2B.
6. **Impianti pilota** (una modernizzazione e un nuovo) e **manutentore partner**.
7. **Organismo notificato** con cui chiedere il parere preliminare.
8. **Periodo di supporto** da dichiarare (raccomandato ≥ 10 anni).
