# 08 — Inverter, bus di campo e diagnostica dell'azionamento

_Carbon Stealth VCC · 2026-12-11 · ricerca di mercato desk (agente di ricerca generico). Ogni dato ha la sua fonte [xN] in fondo; «non verificato» = nessuna fonte primaria._


## 0. Sintesi per la decisione
- **Il protocollo da implementare per primo è CANopen-Lift (CiA 417).** Lo supportano quasi tutti i drive europei: KEB, Ziehl-Abegg, WEG/Gefran, Fuji, Yaskawa (L1000A; sul LA700 con riserva). Lo usano anche gli encoder di vano SIL3 (Kübler PSU02, ELGO) e le porte (Wittur, Meiller, Siemens). Esistono stack open source con licenza Apache-2.0.
- **DCP3/DCP4 (RS485) va implementato per secondo.** È diffusissimo su KEB, Fuji, Yaskawa, Nidec CT, WEG ADL550 e Ziehl-Abegg ZAdyn4C. È half-duplex punto-punto e include il polling di valori attuali e parametri.
- **Modbus RTU/TCP serve come canale diagnostico.** Lo usano Fuji (RTU), KEB, Yaskawa LA500/LA700 (RS485 Memobus/Modbus), Nidec E300 (RTU integrato) e WEG ADL500 (Modbus-TCP su RJ45). È la via più pratica per leggere e scrivere parametri. Le mappe dei registri vanno prese dai manuali del singolo drive: tutte **non verificate** in questa ricerca.
- **Funzionamento senza contattori (STO SIL3).** È dichiarato da tutti i drive di fascia alta. Il nome dell'ente certificatore è pubblico solo per due casi:
  - Nidec E300: **TÜV Nord**, cert. 44 799 17002402;
  - Yaskawa LA700: **TÜV Süd**.

  Per gli altri il certificato va richiesto al produttore.
- **Drive dismessi o in uscita:**
  - Yaskawa L1000V (dismesso il 01.03.2022);
  - Yaskawa L1000A (sostituito dal LA700);
  - Schneider Altivar 71 Lift (Altivar 71 a fine commercializzazione);
  - Ziehl-Abegg ZAdyn4C (flyer del 2015; lo stato attuale non è verificato e il successore di fatto è ZAdynpro).

### 0b. Rosa consigliata per il pilota (giudizio di Carbon Stealth sui dati sotto)

| Priorità | Inverter | Perché | Da chiedere al fornitore |
|---|---|---|---|
| 1 | **KEB COMBIVERT F6 Lift** | CiA 417 **e** DCP3/4 **e** Modbus; STO SIL 3 contactorless; registro eventi con data/ora, contatori corse; presenza IT (keb.it) | certificato STO/EN 81-20 (ente), mappa diagnostica via bus, prezzo IT |
| 2 | **Fuji FRENIC-Lift LM2A** (o LM3 quando disponibile) | unico con prezzo pubblico UE (FRN0015LM2A-4E € 1.019); CiA 417 o DCP (non insieme) + Modbus RTU | ente certificatore STO, mappa Modbus «Lift», disponibilità LM3 |
| 3 | **WEG ADL500/ADL550** (ex Gefran, sito storico di Gerenzano) | DS417 + Modbus-TCP; supporto in Italia; STO contactorless solo ADL550 | certificato ADL550, mappa Modbus-TCP |
| 4 | **Yaskawa LA700** | STO TÜV Süd, diagnostica ricca (log su microSD, salute di ventole/IGBT/condensatori) | cosa significa l'asterisco su «CAN Lift*» e «DCP*» |
| — | Nidec E300 | certificati TÜV Nord pubblici, ma **niente CiA 417**: solo DCP/Modbus | — |

**Regola di progetto.** Il software del quadro parla con l'azionamento attraverso un'interfaccia unica (`Azionamento`) con tre
implementazioni — CiA 417, DCP, Modbus per modello — e una **tabella di mappatura diagnostica per modello** (codice guasto →
testo IT/EN/BG, grandezze, unità). Così l'installatore sceglie l'inverter e il portale mostra la stessa diagnostica.
**Posizionamento:** per un quadro «ultra moderno» il candidato è un sistema assoluto SIL 3 con unità di valutazione
certificata e uscita CiA 417 (Kübler LES02 + PSU02, ELGO LIMAX33 RED + SAFE BOX): toglie magneti e lamelle, e le funzioni
di sicurezza (zona porte, UCM-rilevamento e — solo con ammortizzatori a corsa ridotta, 81-20 5.12.1.3 — rallentamento agli estremi) restano nel componente certificato, non nel PLC.

## 1. Inverter per ascensori — panoramica

### 1a. Matrice tecnica
| Serie | Stato 2026 | Potenza | Motori | Encoder | STO / contactorless | Freno / UCM | Soccorso |
|---|---|---|---|---|---|---|---|
| **Fuji FRENIC-Lift LM2A** | in vendita | 400 V trifase; listini fino a 22 kW (FRN0045LM2A-4E) [a1][a9] | „any motor“ (asincrono + PMSM) [a1] | PG integrato; SinCos su OPC-PR, EnDat 2.1 su OPC-PS/PSH [a2] | Contactorless; funzioni certificate EN 81-20 [a1]. STO SIL3/PL e secondo una starting guide su Scribd (non verificato) [a3]. Ente: non trovato | Monitoraggio freno per UCM [a1] | UPS/batterie, 48 VDC + 24 VDC [a1] |
| Fuji FRENIC-Lift LM3U / LM3S | nuova gen. (scheda prodotto) | non trovato | non trovato | PG integrato [a4] | Contactorless EN 81-20 [a4] | non trovato | ARD integrato, „shockless stop“ [a4] |
| **KEB COMBIVERT F6 Lift / S6 Lift** | in vendita | F6: 0,75–250 kW a 400/480 V; S6: 0,75–1,5 kW monofase 200 V [b1] | Asincroni e sincroni, gearless e con riduttore [b1] | Multi-encoder integrato (i tipi non sono elencati sulla pagina) [b1] | STO bicanale „certified up to PL e / SIL 3“; marcia senza contattori [b1]. Ente: Liftinstituut secondo una fonte secondaria (non verificato) [b2] | SBC con monitoraggio freno, conforme UCM [b1] | Modi evacuazione/UPS, evacuazione senza encoder su PMSM [b1] |
| **Ziehl-Abegg ZAdynpro** | in vendita | 4,6–37 kW (11–74 A), 3~180–440 V [c1] | Asincrono + sincrono [c1] | TTL, Sinus, EnDat, SSI, SinCos, BiSS-C [c1] | STO IEC 61800-5-2 SIL3 per marcia senza contattori [c1]. Ente: non trovato | Autodiagnosi freno (UCM e sovravelocità in salita) [c1] | UPS 230 VAC o batteria 96–216 VDC [c1] |
| Ziehl-Abegg ZAdyn4C (4CA/4CS) | flyer 2015; stato attuale non verificato | 4,6–37 kW [c2] | 4CA asincrono, 4CS sincrono [c2] | HTL/TTL/Sinus, EnDat/SSI/ERN1387/Hiperface [c2] | STO SIL3 / PL e Cat. 3, requisiti EN 81-20 [c2] | Monitoraggio apertura freno [c2] | EVAC 3C o UPS [c2] |
| **WEG (ex Gefran) ADL500** (ADL510/530/550) | in vendita; il business drive Gefran è passato a WEG nel 2022 [d4] | 400 V: 4–45 kW; 200 V: 1,1–22 kW [d1] | Gearless + geared [d1] | Universale on-board: EnDat, SinCos, BiSS, SSI, incrementale [d1] | Solo ADL550: STO SIL3 contactorless (PL e) [d1]. Certificazione serie EN 81-20/50 [d1]. Ente: non trovato | SBT (test freni); con EBC500 anche SBC SIL3 contactorless sul freno; monitoraggio freni per UCM [d1] | UPS AC, batterie DC, versione EMS a 48–96 VDC, manovra „Battery safe“ [d1] |
| WEG/Gefran ADL300 | probabile predecessore dell'ADL500 (non verificato) | non trovato | non trovato | non trovato | Contactorless EN 81-1, STO SIL3 [d2] | non trovato | non trovato |
| **Yaskawa LA700** | in vendita (UE dal 12/2023); sostituisce L1000A [e1] | 400 V: 4–160 kW; 200 V: 4–110 kW [e2] | IM + PM [e2] | BiSS [e2]; SinCos, TTL, HTL, EnDat secondo un riepilogo di ricerca (non verificato) | STO bicanale SIL3/PL e, TÜV Süd; zero contattori EN 81-20 [e2] | Brake Monitor certificato per UCM, EN 81-20 5.6.7.3 [e2] | Ricerca della direzione a carico leggero, UPS o batteria DC [e2] |
| Yaskawa LA500 | in vendita | 400 V: 4–18,5 kW; brochure „fino a 22 kW“ [e3] | non trovato | Opzione JOHB-PGX3-AE [e3] | Variante „B“: STO SIL3 / PL e [e3] | non trovato | Light Load Search & Rescue [e3] |
| Yaskawa L1000A | **sostituito dal LA700** [e1] | — | IM + PM | PG-F3: EnDat 2.1/2.2, Hiperface [e4] | — | Monitoraggio freno EN 81-1+A3 [e4] | — |
| Yaskawa L1000V | **dismesso il 01.03.2022** [e5] | — | — | — | — | — | — |
| **Nidec CT Elevator E300** | in vendita | 2,2–250 kW (200–690 V) [f1] | „any motor“ [f1] | SI-Encoder (quadratura); SI-Universal Encoder: SinCos, EnDat, SSI [f1] | STO SIL3/PL e; „no motor contactors“; **TÜV Nord cert. 44 799 17002402** [f1] | Monitoraggio contatti freno, TÜV Nord 44 799 17002401 [f1]. UCM: non menzionato | Soccorso a bassa tensione, UPS da 200 V, segnale di direzione del carico [f1] |
| Nidec CT E200 | non presente sulla pagina attuale [f1]; stato non verificato | — | — | — | — | — | — |
| Inovance/Monarch NICE-L-C | in vendita (variante -EU) [g1] | non trovato (immagine „7.5~15kW“) | non trovato | SinCos ERN1387 (manuale) [g2] | Non trovato; la pagina cita la norma cinese GB/T 7588 [g1] | non trovato | non trovato |
| Danfoss VLT Lift Drive LD 302 | sulla pagina Danfoss, nessun avviso di dismissione [h1]; singoli codici dismessi presso un rivenditore [h2] | 11–75 kW? (frammento, non verificato) [h1] | Traction + idraulico, loop aperto o chiuso [h1] | non trovato | Marcia senza contattori motore (flyer) [h1]. STO: non verificato | non trovato | non trovato |
| Bonfiglioli Active Cube | drive generico con funzioni lift | — | — | — | STO EN 13849/61508; EN 81-20: non trovato [i1] | 3 funzioni di gestione freno [i1] | — |
| Schneider Altivar Lift (ATV71 Lift) | **Altivar 71 a fine commercializzazione** [j2] | 4–22 kW [j1] | — | — | — | — | — |
| Siemens / ABB | nessun drive specifico per ascensori trovato (non verificato) | — | — | — | — | — | — |

### 1b. Bus e diagnostica
| Serie | CiA 417 | DCP3/4 | Modbus / altri | Diagnostica dichiarata (lettura via bus) | Scrittura parametri via bus |
|---|---|---|---|---|---|
| Fuji LM2A | sì, CANopen 402 + 417, velocità + posizione di profilo [a1][a5] | sì, 3 e 4 [a1] | Modbus RTU; 3 porte integrate [a1] | Monitor DCP e „Virtual Console“ CANopen 417. **CiA 417 e DCP sono mutuamente esclusivi** [a5]. Mappa dei registri: non verificata | Probabile via Modbus RTU (manuale RS-485 Fuji) [a6], non verificato per Lift |
| KEB F6/S6 Lift | sì [b1] | sì, 3 + 4 [b1] | Modbus, DIN 66019, Ethernet TCP/IP [b1] | Log di eventi ed errori con timestamp, data logging, contatori corse e inversioni [b1]. Accesso al log via bus: non verificato | Diagnostica DIN 66019 via COMBIVIS (non verificato) |
| ZAdynpro | sì (CiA 417) [c1] | non indicato nel flyer ZAdynpro; sì su ZAdyn4C [c2] | — | Contatore inversioni, ZAmon (USB / Bluetooth) [c1] | non verificato |
| WEG ADL500 | sì, CANopen 301 + DS417 [d1] | ADL550: sì, con scheda [d1] | Modbus-TCP su RJ45, Wi-Fi (app Liftouch) [d1] | Datalogger, controllo allarmi via app [d1] | Probabile via Modbus-TCP (non verificato) |
| Yaskawa LA700 | „CAN Lift*“; opzione SI-S3 CANopen [e2] | „DCP3*, DCP4*“ [e2] (asterisco non spiegato: disponibilità da verificare) | Memobus/Modbus RS485, 115,2 kbit/s [e2] | Log guasti con RTC, data logging su microSD fino a 32 GB, monitoraggio componenti (ventole, IGBT, condensatori), contatore corse [e2] | Probabile via Memobus (non verificato) |
| Yaskawa LA500 | non trovato | non trovato | Modbus/Memobus RS485 integrato [e3] | non trovato | non verificato |
| Yaskawa L1000A | sì [e4] | sì [e4][e6] | — | — | — |
| Nidec E300 | SI-CANopen „con profili drive“; CiA 417 **non menzionato** [f1] | sì, con SI-DCP [f1] | Modbus RTU integrato (RS485) [f1] | Diagnostica con timestamp, data logger, contatore corse per funi rivestite [f1] | Convenzione CT „menu×100+param“ (fonte non ufficiale, non verificato) [f2] |
| NICE-L-C / NICE3000new | non confermato („CANbus“) [g1] | — | Modbus, IoT [g1] | 60 codici guasto (NICE3000new) [g3] | non verificato |
| Danfoss LD 302 | non trovato | sì, sezione DCP nel manuale [h1] | EtherNet/IP MCA 121 (non verificato) | — | — |

### 1c. Presenza in Italia e prezzi UE
| Serie | Italia | Prezzo trovato (sito, data di consultazione 2026-12-11) |
|---|---|---|
| Fuji LM2A | Rete UE: non verificata per l'IT | **€ 1.019,00**, FRN0015LM2A-4E, nuovo; IVA non indicata; Advanced Systems Baltic OÜ, Tallinn [a7]. **£ 861,16 IVA esclusa**, FRN0025LM2A-4E 11 kW; acdcdrives.co.uk, UK, fuori UE [a8] |
| KEB F6 Lift | keb.it nel selettore regioni [b1] | Prezzo non trovato. Lo shop ha solo F6 *Application* 20F6A34-3513 a € 2.613, non la versione Lift [b3] |
| Ziehl-Abegg | non verificato | prezzo non trovato |
| WEG ADL500 | WEG Automation Europe S.r.l. (sito Gefran storico di Gerenzano), espositore a Fiera Milano [d3][d4] | prezzo non trovato |
| Yaskawa LA700/LA500 | non verificato | prezzo non trovato |
| Nidec E300 | brochure in italiano disponibile [f3] | **£ 2.776,50**, E300 22 kW 200–240 V, esaurito; axxacnc.com, UK, IVA non chiara [f4] |
| Altri | — | prezzo non trovato |

## 2. CiA 417 — CANopen-Lift
- **Versioni attuali** (tutte datate **2026-04-30**) [k1]:
  - 417-1: v2.4.0 (definizioni generali);
  - 417-2: v2.4.0 (dispositivi virtuali);
  - 417-3-1: v2.3.0 (PDO predefiniti);
  - 417-4: v2.4.0 (oggetti applicativi);
  - la prima versione 2.0.0 è del 2011-02-02.

  Si basa su CANopen classico (CiA 301). Il download richiede login; l'accesso per soli soci non è verificato [k1].
- **Dispositivi virtuali** [k1]:
  - controllori: call controller, car drive controller, car door controller;
  - pannelli: input panel, output panel;
  - azionamento e misura: car drive, car position, load measuring;
  - porte: car door, light barrier;
  - altri: remote data transmission, power-measuring unit.

  Fino a 8 istanze, cioè 8 impianti, per dispositivo. La comunicazione controllore-controllore nei gruppi è „manufacturer-specific“ [k1].
- **Oggetti porta** in 417-4: 6300h controlword, 6301h statusword, 6302h posizione (fonte secondaria) [k3].
- **Chi lo usa** (Interlift 2025, circa 44 soci CiA) [k2]:
  - quadri: Boehnke & Partner/Schmersal (bp408), Schneider Steuerungstechnik (Lisa), Intec (HSE 2.0), Kollmorgen, Safeline, Semitron, Weber, Vigor, MLC (LC200, verso drive terzi);
  - drive: WEG ADL500;
  - idraulica: Bucher Hydraulics, Algi (Eco Spin Light).
- **Componenti** [k2]:
  - porte: Meiller, Siemens, Wittur (car door controller Wittur Austria testato al 20° plugfest 2022) [k2][k4];
  - posizionamento: Cedes, ELGO (Batscale), Kübler, Fenac;
  - Sematic e Fermator: supporto CiA 417 non trovato (non verificato).
- **Tendenze** [k2]:
  - si discute di classi di funzionalità per migliorare l'interoperabilità;
  - si discute di cybersecurity sui nodi;
  - Invertek implementa solo CiA 402, non 417.
- **Stack commerciali:**
  - port GmbH: database di profilo CiA 417 per CANopen Design Tool, su licenza [k5];
  - MicroControl: CiA 417 come voce d'ordine separata dello Slave Stack; manutenzione opzionale [k6];
  - emotas: sorgente ANSI-C con licenza di progetto o di sede, senza royalty runtime; il manuale cita CiA 417, ma il modulo 417 non è verificato [k7][k8];
  - esd: libreria CiA 301, senza CiA 417 [k9].

  **Prezzi pubblici: nessuno trovato.**
- **Open source:**
  - **CANopenNode**: Apache-2.0 (file LICENSE) [k10];
  - **Lely lely-core**: Apache-2.0, ultima attività 2026-12-01 [k11];
  - Rust **canopen-rs**: 0.6.1, MIT/Apache-2.0, aggiornato 2026-08 [k12];
  - **Thor Engineering**: stack CiA 417 open source (piattaforma E2, oltre 1000 installazioni) [k2]. Licenza non trovata.

  Nessuno degli stack generici implementa il profilo 417 „pronto“ (non verificato). Il profilo va scritto sopra CiA 301.

## 3. DCP (Drive Control & Position)
- **Cos'è.** Collegamento seriale **RS485 half-duplex punto-punto** tra quadro e drive. Prevede la trasmissione di setpoint e valori attuali di posizione e la **lettura di tutti i valori attuali e dei parametri** del drive [l1].
- **DCP3 rispetto a DCP4.** DCP3 è per quadri senza sistema di posizione assoluto. DCP4 è per quadri con encoder assoluto (risoluzione ≥1 mm) e marcia diretta al piano [l1][e6]. Il quadro Kollmorgen MPK411 dichiara „DCP 3 | direct-to-floor via DCP 4“ [l2].
- **Origine e proprietà.** Viene attribuito all'ambiente Kollmorgen Steuerungstechnik/Henning (DE): **non verificato**.
- **Disponibilità della specifica.** Non esiste una specifica pubblica di un ente. Le descrizioni complete dei telegrammi sono nei manuali dei drive (Yaskawa: addendum DCP, messaggi master/slave, errori di trasmissione [e6]; Dynavert L [l1]). Licenza: **non verificato**.
- **Drive che lo supportano:**
  - Fuji LM2A [a1];
  - KEB F6/S6 [b1];
  - ZAdyn4C [c2];
  - WEG ADL550 [d1];
  - Yaskawa L1000A [e4] e LA700 (con asterisco) [e2];
  - Nidec E300 (SI-DCP) [f1];
  - Danfoss LD 302 [h1].

## 4. Posizionamento assoluto nel vano (in alternativa a encoder + magneti)
| Sistema | Tecnologia | Sicurezza / certificazione | Bus | Prezzo |
|---|---|---|---|---|
| **Kübler Ants LES02 + PSU02** | Sensore magnetico assoluto „100% slip-free“ | SIL3 (TÜV citato per PSU02); funzioni EN 81-20/-21/-50: UCM, bypass porte [m1] | Esterno: **CANopen-Lift DS417 V2.2.8**; interno LES02↔PSU02: CAN proprietario [m1] | non trovato |
| Kübler LES03/SGT02 | Variante | SIL3 (pagina prodotto) [m2] | CANopen-Lift [m2] | non trovato |
| **ELGO LIMAX33 CP** | Nastro magnetico | Esame UE del tipo SIL3 (datasheet) [m3] | DS406 di default, DS417 su richiesta (sul LIMAX3CP) [m4] | non trovato |
| ELGO LIMAX33 RED + SAFE BOX | Sensore ridondante + unità di valutazione | SAFE BOX: SIL3, EN 81-20, esame del tipo, TÜV [m5][m6] | DS417 per sensori SIL3 (rivista del 2019) [m7] | non trovato |
| **Cedes APS** | Nastro codificato | SIL3 IEC 61508 [m8]; EN 81-20 non trovato | CAN 2.0A o RS485 [m8]; presente nel mercato CiA 417 [k2] | non trovato |
| Schmersal USP-30/100-CANopen | Assoluto (vano fino a 30/130 m) | **SIL non indicato** [m9] | CANopen; CiA 417 non verificato [m9] | non trovato |
| Schmersal/Böhnke bp408 PSU | PSU SIL3 integrata nel quadro, con sensori Kübler LES01 e Cedes | **in certificazione** presso un ente notificato tedesco (2025) [k2] | CAN di sicurezza proprietario, dati di processo CiA 417 [k2] | — |
| Posital UCD-CL01B | Encoder rotativo | — | CANopen Lift [m10] | non trovato |
| Henning | nessun sistema di posizionamento trovato (solo pesatura e sovraccarico) | — | — | — |

Nota: un **SIL3 solo sul sensore non basta**. La funzione di sicurezza (UCM, rallentamento ai piani estremi, bypass porte) richiede un'unità di valutazione certificata (PSU, SAFE BOX). Il PLC del quadro **non** deve fare da valutatore di sicurezza se non è certificato.

## 5. Concorrenti integrati (quadro + drive)
| Prodotto | Offerta | Remoto / cloud | Prezzo |
|---|---|---|---|
| Inovance Monarch NICE3000new / NICE3000+ | Quadro + drive; gruppi fino a 8 cabine (fuzzy) [g3]; evacuazione a 220 VAC con ricerca della direzione leggera [g3]; brochure „NICE3000new (EN81-20)“ [g3] | CANbus, Modbus, GSM [g3]; NICE-L-C: IoT, app [g1] | Alibaba „Monarch NICE3000“ USD 300–1000 per set, ordine minimo 2, potenza non indicata, fuori UE [n1] |
| STEP AS380 / AS380S | „All-in-one controller and drive“; 1,1–75 kW; asincrono e sincrono [n2][n3]; listino „AS380S EN81-20“ [n2]. STO/CE: non verificato | non trovato | non trovato |
| Arkel ARCODE | Quadro + drive integrato contactorless con STO, EN 81-20 [n4]; DoC UE EN 81-20/50 (2016–2018) [n5] | **ARKEL Cloud** + dispositivo Arlift, monitoraggio in tempo reale (solo ARCODE/Arcube/ARL-700) [n6] | non trovato. Prodotto „ADrive“ non trovato |

## 6. Idraulico (breve)
- Le centraline con elettronica propria (Bucher Hydraulics, Algi „Eco Spin Light“ a velocità controllata in salita) parlano già **CANopen-Lift** [k2].
- Danfoss LD 302 è adatto anche all'idraulico [h1].
- Un soft-starter con blocco valvole classico ha di regola solo I/O e nessuna diagnostica via bus (non verificato).

## 7. Implicazioni per il progetto PLC
1. **Pila minima:**
   - CANopen master + profilo CiA 417 (drive, posizione, porte, pannelli);
   - DCP3/4 su RS485 per i drive DCP-only o per il retrofit;
   - Modbus RTU/TCP per la diagnostica estesa.
2. **Fuji LM2A:** non si possono usare CiA 417 e DCP insieme [a5]. In generale la diagnostica profonda (storico guasti, temperatura dissipatore, bus DC) passa spesso dal **protocollo proprietario o Modbus**, non dal profilo 417. Servono le mappe dei registri di ogni drive (da richiedere ai produttori).
3. **Sicurezza.** STO, monitoraggio freno, UCM e soccorso restano nel drive certificato e nel circuito di sicurezza. Il PLC li comanda e li **legge**, ma non li sostituisce senza una propria certificazione EN 81-20/50.
4. **Prezzi.** Gli inverter per ascensori quasi non hanno listini pubblici nell'UE: servono preventivi dai distributori italiani.

## Fonti
- [a1] https://www.fujielectric.com/products/drives_inverters/ac_drives_lv/product_series/frenic-lift-lm2a_info.html
- [a2] https://assets.acdcdrives.co.uk/uploads/pdfs/Fuji/lift/SI472354_010_-_FRENIC-Lift_LM2A__230V_Supplement.pdf ; https://www.fujielectric.fr/wp-content/uploads/2024/11/brochure-product-motion-drives-general-selection-guide-for-inverter-and-IHM-en.pdf
- [a3] https://www.scribd.com/document/472363302/sg-frenic-lm2a-en-1-3-0 (copia non ufficiale)
- [a4] https://www.fujielectric.com/products/drives_inverters/ac_drives_lv/product_series/frenic-liftllm3u_info.html
- [a5] https://forum.opencyphal.org/uploads/short-url/6tADgCgx4yO3CTkZ8Iho2BZtinN.pdf (Fuji CANopen 417 starting guide, 2018)
- [a6] https://americas.fujielectric.com/files/RS-485_Users_Manual_24A7-E-0082.pdf
- [a7] https://asb-drives.eu/equipment/freq/fuji/frenic-lift-lm2a/7332/
- [a8] https://acdcdrives.co.uk/products/11kw-24-5a-3-phase-400v-ac-inverter-fuji-frenic-lift-frn0025lm2a-4e
- [a9] https://acdcdrives.co.uk/collections/vendors/products/22kw-45a-3-phase-400v-ac-inverter-fuji-frenic-lift-frn0045lm2a-4e
- [b1] https://www.keb-automation.com/products/drive-technology/application-solutions/lift-drives-combivert-f6-s6
- [b2] https://elevatorworld.com/?p=22068
- [b3] https://asb-drives.eu/equipment/freq/keb/f6-application/15698/
- [c1] https://www.ziehl-abegg.com/fileadmin/Downloadcenter_NEW/00_englisch%28EN%29_MASTER/X01_Brochures_Flyers/ZIEHL-ABEGG-Flyer-ZAdynpro-english.pdf
- [c2] https://www.ziehl-abegg.com/fileadmin/Downloadcenter_NEW/00_englisch%28EN%29_MASTER/X01_Brochures_Flyers/Flyer-ZAdyn4C-en.pdf
- [d1] https://static.weg.net/medias/downloadcenter/hff/h64/WEG-adl500-brochure-50126885-en.pdf
- [d2] https://pdf.directindustry.com/pdf/gefran/lift-control-solution-inverter-regenerative-technology/7132-621192.html ; https://static.weg.net/medias/downloadcenter/h32/haf/WEG-ADL300-DS417-user-manuals-1S9DSEN-en.pdf
- [d3] https://expoplaza-gee.fieramilano.it/en/exhibitor/weg-automation-europe-srl/products/22396-adl550
- [d4] https://www.gefran.com/gefran-spa-signs-an-agreement-for-the-sale-of-the-motion-business-division-at-the-brazilian-group-weg/ ; https://ca.hoganlovells.com/en/news/hogan-lovells-beraet-weg-bei-uebernahme-des-motion-control-geschaefts-von-gefran
- [e1] https://www.yaskawa-global.com/?p=173763
- [e2] https://www.yaskawa.eu.com/_downloads/download_d20451 (brochure LA700)
- [e3] https://www.yaskawa.eu.com/_downloads/download_d20019 (datasheet LA500) ; https://yaskawa.eu.com/lp/Lift%20series
- [e4] https://yaskawa.co.il/wp-content/uploads/2020/08/BL.L1000A.01.cleaned.pdf
- [e5] https://www.yaskawa.eu.com/ac-drives/product-announcements/l1000v
- [e6] https://www.yaskawa.eu.com/_downloads/download_d18929 (addendum DCP L1000A)
- [f1] https://moen.nidec.com/en-us/drives/products/ac-drives/elevator-drives
- [f2] https://industrialmonitordirect.com/blogs/knowledgebase/unidrive-m700-modbus-register-addressing-for-32-bit-parameters (non ufficiale)
- [f3] https://moen.nidec.com/drives/-/media/Project/Nidec/ControlTechniques/Documents/it-it/Elevator-brochure-it.pdf
- [f4] https://axxacnc.com/elevator-drive-e300-07200830a10-nidec-control-techniques-22kw-83a-200-240vac
- [g1] https://www.inovance.com/global/content/details_816_556655.html
- [g2] https://www.scribd.com/document/499371605/Manual-Nice3000-New-Inova
- [g3] https://www.inovance.eu/india/products/elevator-and-escalator-solutions/nice3000-integrated-solution-elevator-controller-and-ac-drive
- [h1] https://danfoss.com/en/products/ac-drives/dds/vlt-lift-drive-ld-302 ; https://files.danfoss.com/test/Drives/MG34X102.pdf
- [h2] https://www.motion.com/products/sku/07260497
- [i1] https://www.bonfiglioli.com/international/en/product/active-series_inverters-servo-drives_premium-inverters
- [j1] https://www.se.com/my/en/product-range/2499-atv71lift-drive/
- [j2] https://www.se.com/id/en/product-range/1155
- [k1] https://www.can-cia.org/can-knowledge/cia-417-series-profile-for-lift-control-systems
- [k2] https://www.can-cia.org/fileadmin/cia/documents/publications/cnlm/december_2025/cnlm_25-4_p34_canopen_lift_at_interlift_2025_holger_zeltwanger_cia.pdf
- [k3] https://forum.opencyphal.org/uploads/short-url/dFuRpt79aiChjjbMayx6Fk0rrtt.pdf
- [k4] https://can-cia.org/news/cia-in-action/view/cia-417-plugfest-testing-canopen-lift-interoperability/
- [k5] https://www.port.de/en/products/canopen/software/canopen-modules-and-profiles.html ; https://www.port.de/en/products/canopen/tools/canopen-design-tool.html
- [k6] https://microcontrol.net/en/products/protocol-stacks/canopen/canopen-slave-stack
- [k7] https://www.emotas.de/wp-content/uploads/2020/12/emotas_canopen_stack_user_manual_english.pdf
- [k8] https://twincomm.nl/ahu
- [k9] https://esd.eu/en/products/canopen-protocol-stack-library
- [k10] https://github.com/CANopenNode/CANopenNode (LICENSE: Apache 2.0)
- [k11] https://gitlab.com/lely_industries/lely-core
- [k12] https://crates.io/crates/canopen-rs
- [l1] https://www.scribd.com/document/511387966/4bs449-005-dcp-en
- [l2] https://www.scribd.com/document/499255930/MPK-411-GB
- [m1] https://www.kuebler.com/en/products/measurement/linear-measuring-systems/product-finder/product-details/Safe_System_LES02_PSU02 ; https://ep-solutions.mk/uploads/documents/psu02-en.pdf
- [m2] https://www.kuebler.com/en/products/measurement/linear-measuring-systems/product-finder/product-details/Safe_System_LES03_SGT02
- [m3] https://enapart.bg/storage/product_docs/elgo/9965/LIMAX33-CP-00-FL-E.pdf
- [m4] https://enapart.bg/storage/product_docs/elgo/9964/LIMAX3CP-00-FL-E.pdf
- [m5] https://enapart.bg/storage/product_docs/elgo/9961/LIMAX33RED-02-MA-E.pdf
- [m6] https://enapart.bg/storage/product_docs/elgo/9963/SBOX-00-FL-E.pdf
- [m7] https://flippingbook.verlagsanstalt-handwerk.de/lift-journal/2019/lift_0219fb/files/assets/basic-html/page-7.html
- [m8] https://www.manualslib.com/manual/1523430/Cedes-Aps.html?page=4
- [m9] https://products.schmersal.com/nl_NL/usp-30-canopen-101178037
- [m10] https://www.posital.com/en/products/absolute-encoders/UCD-CL01B-1216-L100-CAV/1723850
- [n1] https://www.alibaba.com/product-introduction/Monarch-NICE3000-Elevator-Controller-Elevator-Parts_60718926962.html
- [n2] https://www.directindustry.com/prod/shanghai-step-electric-corporation/product-198110-2525704.html
- [n3] https://manuals.online/step/controllers/as380-series/user-manual/1i8lw
- [n4] https://www.arkel.com.tr/sosyal-medya/ARKEL_Catalogue_En.pdf
- [n5] https://arkel.com.tr/UserFiles/media/arcode-eu-declaration-of-conformityen.pdf
- [n6] https://cloud.birlaelevators.com/en/Account/Faq
