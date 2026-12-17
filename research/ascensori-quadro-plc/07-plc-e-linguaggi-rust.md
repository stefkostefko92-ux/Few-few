# 07 — Piattaforma di controllo (PLC) e linguaggio: Rust o IEC 61131-3

_Carbon Stealth VCC · 2026-12-11 · ricerca di mercato desk (agente di ricerca generico: per PLC e azionamenti la flotta non ha ancora un agente dedicato). Ogni dato ha la sua fonte; **NV** = non verificato. La sezione 0 è la raccomandazione; dalla sezione 1 il materiale di ricerca._

## 0. Raccomandazione (giudizio di Carbon Stealth, non dato di mercato)

**Piattaforma della fase 1 (pilota e prime serie): KUNBUS RevPi Connect 5, variante 100418** (8 GB, 1× CAN FD + RS485,
**senza** WLAN) — oppure 100414 (4 GB). Motivi, tutti con fonte nelle sezioni sotto:

| Criterio | Perché RevPi Connect 5 (100418) |
|---|---|
| Bus | 1× CAN FD isolato per il bus CiA 417 (cabina, piani, azionamento, posizione, porte) + RS485 per DCP o Modbus RTU verso l'inverter: è l'unica combinazione che copre i due protocolli lift ([varianti](https://revolutionpi.com/documentation/revpi-connect-5)). Le varianti 100420/100449 hanno 2× CAN ma **niente RS485** |
| Niente radio a bordo | la variante senza WLAN tiene il quadro **fuori dalla RED/EN 18031**: Wi-Fi e LTE stanno in un router CE di terzi (vedi 10-permessi, §B) |
| Temperatura | −25…+60 °C (supera il requisito ≥ 55 °C) |
| Linguaggio | Linux aperto (Debian RevPi): Rust su `aarch64-unknown-linux-gnu` (Tier 1) **e** CODESYS sullo stesso hardware come ripiego |
| I/O | nessun I/O a bordo: DIO/DI/DO/RO via PiBridge (fino a 10 moduli) — prezzi dei moduli **da preventivo** |
| Prezzo | «da 581 €» shop KUNBUS (IVA NV); la variante esatta va quotata |
| Rischi | PREEMPT_RT non dichiarato (NV) → il ciclo deterministico va misurato al banco; è un Raspberry Pi CM5 industriale: verificare la longevità (dichiarazione di disponibilità del fornitore) |

Alternative tenute in riserva: **WAGO PFC200 G2 XTR / PFC300** (PLC «classico» con CODESYS, −40…+70 °C nella XTR, CAN via
modulo), **Beckhoff CX8200 + EL6753** (TwinCAT, CANopen FD master; nessun Rust), **Moxa UC-8220** (−40…+85 °C, LTE, ma 1 CAN
classico e I/O scarsi). Scartati: S7-1200 G2 e Modicon M2xx (runtime chiuso, Rust impossibile, CAN solo con moduli terzi),
IOT2050 e Arduino Opta (+50 °C, Opta senza CAN).

**Linguaggio: Rust come linguaggio principale, con un'architettura che ne contiene il rischio.**

1. **Nucleo di manovra in Rust `no_std`** (crate puro, senza I/O né sistema operativo): macchina a stati, chiamate, porte,
   posizione, parametri con limiti. Gira identico sul RevPi (Linux) e domani su una scheda propria STM32/Cortex-M, i cui target
   `thumbv7em-none-eabihf` / `thumbv8m.main-none-eabihf` sono **qualificati Ferrocene** (IEC 61508 SIL 3, §3). È l'unico
   percorso che lascia aperta una futura funzione di sicurezza in software (PESSRAL) senza riscrivere tutto.
2. **Ciclo fisso** (5–10 ms) in un processo con priorità real-time; I/O, CAN (`socketcan`), RS485 (`tokio-modbus`, DCP proprio)
   in moduli separati; il nucleo riceve un'immagine degli ingressi e restituisce le uscite — testabile al 100 % con un
   **simulatore di vano** (12 e 24 fermate, guasti iniettati) nella CI.
3. **Gateway (API locale HTTPS, MQTT verso il portale)** nello stesso binario o in un processo separato a bassa priorità:
   il nucleo non dipende mai dalla rete (09-app-portale).
4. **CiA 417 e DCP vanno scritti da noi** sopra uno stack CiA 301 (`canopen-rs` è giovane: valutare anche CANopenNode o
   Lely, Apache-2.0, via FFI). È la voce di costo e rischio più grande del percorso Rust (stima in 06-sintesi).
5. **Ripiego IEC 61131-3**: se al banco il ciclo Rust o lo stack CiA 417 non reggono, la logica passa in CODESYS (ST) sullo
   stesso RevPi e Rust resta per gateway e diagnostica. La decisione si prende alla fine del prototipo (fase P1).

Perché non «tutto IEC 61131-3»: runtime e licenze per pezzo di terzi, accoppiamento a un fornitore, e il CRA chiede sviluppo
sicuro e gestione delle vulnerabilità per tutto il software del prodotto — un linguaggio memory-safe con SBOM nativa
(`cargo`) aiuta. Perché non «tutto custom subito»: certificazioni EMC/CE di una scheda propria, longevità dei componenti e
volumi non giustificati prima del pilota (fase 2 in 06-sintesi).


## 1. In sintesi

- **Nessun grande costruttore di PLC (Siemens, Beckhoff, Phoenix, WAGO, Bosch Rexroth, Schneider, B&R) supporta Rust in modo ufficiale.** Dove il sistema operativo è Linux aperto (PLCnext, WAGO, ctrlX, RevPi, IOT2050, Moxa) un binario Rust cross-compilato funziona tecnicamente, ma il supporto è **solo della community** e resta a nostro rischio.
- L'unico supporto Rust *vendor-backed* trovato è di un produttore di chip, non di un PLC: **Espressif esp-hal 1.0** (30/10/2025). È rilevante per gli Industrial Shields basati su ESP32. [Espressif](https://developer.espressif.com/blog/2025/10/esp-hal-1/)
- I candidati più coerenti con "Rust come linguaggio principale" sono quelli con Linux aperto e CAN FD nativo via SocketCAN: **RevPi Connect 5** (fino a 2× CAN FD, ma senza RS485 nella variante con 2 CAN), **WAGO PFC300** (dati CAN NV) e **Moxa UC-8200** (1 solo CAN 2.0). L'alternativa è una **scheda custom STM32 con FDCAN + Embassy**.
- Come fallback IEC 61131-3 i più naturali sono **CODESYS** (WAGO, RevPi, Opto 22) o **TwinCAT 3** (Beckhoff, con il terminale EL6753 CANopen FD master).
- **CiA 417 (CANopen-Lift):** non ho trovato nessuno stack CiA 417 in Rust, né un elenco di PLC con firmware CiA 417. Va implementato sopra uno stack CiA 301 (vedi §4).
- **Ferrocene:** toolchain qualificata ISO 26262 ASIL D, IEC 61508 SIL 3 e IEC 62304 Classe C. Tra i target Linux però è qualificato solo `x86_64-unknown-linux-gnu`: **non lo sono aarch64/armv7 Linux**, cioè i target dei PLC candidati (§3).

## 2. Candidati hardware

### 2.1 Tabella comparativa (dati sintetici)

| Candidato / codice | CPU · OS | I/O e espansione | CAN / RS485 / Eth / radio | Temp. esercizio | Linguaggi ufficiali | Rust | Prezzo UE |
|---|---|---|---|---|---|---|---|
| **Siemens S7-1200 G2 CPU 1214C DC/DC/DC** `6ES7214-1AH50-0XB0` | proprietaria · firmware Siemens; tempo di ciclo G2 **NV** | 14 DI / 10 DQ on-board; moduli SM/CB | CANopen solo con modulo HMS Ixxat **CM CANopen** (021620-B, CAN classico ≤1 Mbit/s, compatibilità con G2 **NV**); RS485 con CB 1241 `6ES7241-1CH30-1XB0` | **NV** (G2 conforme a IEC 61131-2:2017) | TIA Portal V20+ (LAD/FBD/SCL…) | **Non possibile** (nessuna esecuzione di codice nativo) | 509,04 € IVA escl. / 621,03 € IVA incl., RS Italia (snippet); 469,56 € escl., industry-electronics.com |
| **Siemens S7-1500 CPU 1518-4 PN/DP MFP** `6ES7518-4AX00-1AC0` | runtime S7 + **Linux** per app C/C++ (glibc 2.24) via ODK 1500S | ET 200 / S7-1500 | CAN solo tramite moduli terzi **NV** | **NV** | TIA + C/C++ (ODK 1500S) | Non ufficiale. Le app Linux C/C++ fanno pensare che un binario Rust con ABI C sia fattibile: **NV**, nessuna fonte | price not found |
| **Siemens SIMATIC IOT2050 Advanced** `6ES7647-0BA00-1YA2` | TI AM6548 quad-core, 2 GB, eMMC 16 GB · Linux (Yocto/Debian di esempio) | Arduino shield / mPCIe | 2× GbE, RS232/422/485; CAN **NV**; slot SIM/mPCIe | **0…+50 °C** (distributore): **sotto il requisito di 55 °C** | C/C++, Python, Node-RED… (immagine di esempio) | Community (Linux aarch64) | 479,75 € IVA escl. / 585,30 € incl., RS Italia (snippet) |
| **Beckhoff CX7000** (CX70xx M7 480 MHz / CX72xx A9 720 MHz) | OS non indicato sulla pagina · TwinCAT 3 | 8 DI + 4 DO on-board; EtherCAT/Bus Terminals | CANopen con EL6751 (CAN) / **EL6753 (CAN FD, master)** | −25…+60 °C | TwinCAT 3 (IEC 61131-3) | Nessun Rust ufficiale trovato | price not found |
| **Beckhoff CX8200** | Cortex-A53 2× 1,2 GHz, 1 GB · **Beckhoff RT Linux** | E-bus/K-bus | 1× GbE; CAN via EL6751/EL6753 | −25…+60 °C | TwinCAT 3 (runtime XAR preinstallato) | Nessun Rust ufficiale trovato | price not found |
| **Beckhoff CX9240** | Cortex-A53 4× 1,2 GHz, 2 GB · Beckhoff RT Linux | E-bus/K-bus | 2× GbE; CAN via terminali | **NV** | TwinCAT 3 | Nessun Rust ufficiale trovato | price not found |
| **Phoenix Contact AXC F 2152** `2404267` | Cortex-A9 2× 800 MHz · Yocto Linux real-time | Axioline F | Eth; CAN/RS485 con moduli Axioline **NV** | **NV** (pagina 403) | PLCnext Engineer (IEC 61131-3), C++, C#, MATLAB/Simulink | **Community** (crate `plcnext` 2019, "early stage") | 830,11 € IVA escl. / 1012,73 € incl., RS Italia cod. 177-1391 (snippet) |
| **Phoenix Contact AXC F 3152** `1069208` | Intel x86 (modello **NV**) · Linux RT | Axioline F | Eth | −25…+60 °C (datasheet 11/2025, con derating; versioni vecchie −25…+55 °C) | come sopra | Community | price not found |
| **Phoenix Contact AXC F 1152** `1151412` | **NV** | Axioline F | Eth | **NV** | come sopra | Community | price not found |
| **WAGO PFC200 G2** `750-8212` (/040-000 = XTR) | Cortex-A8 1 GHz · Linux RT-Preempt | Bus 750/753 | 2× Eth, RS232/485; CAN via modulo 750-658 (**NV**) | /040-000: −40…+70 °C | CODESYS V3.5; Docker | Community (armv7 Linux) | price not found |
| **WAGO PFC300** `750-8302` | 64-bit dual-core, 2 GB · Linux aperto, Docker | Bus 750/753 | CAN FD **NV**; tempo di risposta "<6 ms" **NV** | **NV** | CODESYS V3.5, Docker | Community (aarch64 Linux) | price not found |
| **WAGO CC100** `751-9402` (Multi-I/O) | Linux RT | 8 DI + 8 canali configurabili | Variante CAN: `751-9401` o `751-9400` (fonti in conflitto) | **NV** | CODESYS, Docker | Community | price not found |
| **Bosch Rexroth ctrlX CORE** | ARM/x86 a seconda del modello (**NV**) · ctrlX OS (Ubuntu Core, snap) | ctrlX I/O, EtherCAT | **NV** | **NV** | SDK con esempi in C/C++, Go, Python, .NET, Node.js, IEC 61131-3 (CODESYS). **Rust non elencato** | Community (snap Linux generico) | price not found |
| **KUNBUS RevPi Connect 5** (art. 100412–100420, 100441–100449) | BCM2712 Cortex-A76 4× 2,4 GHz, 4/8 GB · Debian RevPi (Bookworm/Trixie), Yocto. PREEMPT_RT **NV** | Nessun I/O on-board; PiBridge fino a 10 moduli (DIO, DI, DO, RO, MIO, AIO…) | 2× GbE; **CAN FD** MCP251863 (5 Mbit/s FD, isolato); **100420/100449 = 2× CAN senza RS485**; altre varianti 1 CAN *oppure* RS485; WLAN opzionale | −25…+60 °C | CODESYS (con esempio CANopen), Python, C | Community (crate `picontrol` 2019, armv7) | "a partire da" 581,00 € (IVA **NV**), shop KUNBUS |
| **KUNBUS RevPi Con CAN** | modulo ConBridge | — | CAN | **NV** | — | — | **Compatibile solo con Connect SE/+/S, non con Connect 5** |
| **Arduino Opta RS485** `AFX00001` | STM32H747XI (M7 480 MHz + M4) · Mbed/Arduino; Zephyr supportato | 8 IN (DI/0-10 V) + 4 relè 10 A | 10/100 Eth, RS485; Wi-Fi solo nella variante WiFi; **niente CAN** | −20…+50 °C: **sotto i 55 °C** | Arduino PLC IDE (IEC 61131-3), Arduino/C++ | Community (Embassy/HAL STM32H747; nessun test noto su Opta) | 171,00 € IVA incl., Arduino Store |
| **Schneider Modicon M251** `TM251MESC` | proprietaria | TM3 | **CANopen master** on-board, Eth | −10…+55 °C (orizzontale) | Machine Expert (IEC 61131-3) | Non possibile | price not found |
| **Schneider Modicon M262** `TM262M25MESS8T` | proprietaria | TM3 | Eth/Sercos; CANopen (fonti in conflitto: on-board o modulo) | −20…+60 °C (orizzontale) | Machine Expert | Non possibile | price not found |
| **B&R X20CP0484** | Cortex-A9 667 MHz · Automation Runtime (base VxWorks secondo fonte terza) | X20 | CAN con X20IF1072 / X20CS1070 (5…55 °C) | **NV** | Automation Studio: IEC 61131-3, ANSI C, C++ | Non ufficiale; un interfacciamento ABI C è **NV** | price not found |
| **Opto 22 groov EPIC** `GRV-EPIC-PR2` | Linux embedded RT | groov I/O | CAN **NV** | **NV** | PAC Control, CODESYS V3; shell SSH con licenza `GROOV-LIC-SHELL` | Community (con licenza shell) | 2.325 USD (USA/CA, opto22.com); prezzo UE not found |
| **Industrial Shields ESP32 PLC 58** | ESP32 · FreeRTOS/Arduino | 61 I/O (16 AI, 21 DI, 24 DO) | Eth, Wi-Fi, BLE, RS485; **CAN solo nella variante "+CAN"** | **NV** | Arduino IDE | Possibile con **esp-hal (supportato da Espressif per il chip, non per il PLC)** | "da 379 €" (IVA **NV**), industrialshields.com |
| **CONTROLLINO MICRO** | RP2040 | 18 I/O | CAN (MCP2515) *oppure* RS485 | **NV** | Arduino | Community (target RP2040) | price not found |
| **Moxa UC-8220-T-LX** (serie UC-8200) | Cortex-A7 2× 1 GHz · Moxa Industrial Linux (MIL1 Debian 9, EOL 2027; MIL3 Debian 11, EOL 2031) | DI/DO limitati (**NV**) | 2× Eth, **1× CAN 2.0A/B** (no FD), seriali, **LTE** opzionale | −40…+85 °C (−40…+70 °C con LTE) | C/C++, Python, Docker (**NV**) | Community (armv7 Linux) | price not found |

### 2.2 Fonti per riga
- S7-1200 G2: [migration overview](https://assets.new.siemens.com/siemens/assets/api/uuid:fc51c945-bda9-4356-b707-76960b699de6/SIMATIC-S7-1200-G2-Migration-overview.pdf), [specifiche generali G2](https://docs.tia.siemens.cloud/r/simatic_s7_1200_g2_manual_collection_enus_20/technical-specifications/general-technical-specifications), [RS IT](https://it.rs-online.com/web/p/plc/0432059), [Lieske](https://industry-electronics.com/siemens/6es72141ah500xb0-6es7214-1ah50-0xb0-simatic-s7-1200-g2-cpu-1214c-dc-14di-lieske_817581.htm), [HMS CM CANopen](https://www.hms-networks.com/p/021620-b-ixxat-cm-canopen), [CB 1241](https://mall.industry.siemens.com/mall/en/WW/Catalog/Product/6ES7241-1CH30-1XB0)
- Ciclo di vita G1/G2: phase-out della G1 dal 01/11/2026, ordinabile fino al 31/10/2027 → [Siemens](https://www.siemens.com/en-gb/content/automation-systems-migration/). Ricambi fino al 2036 (riportato, **NV**).
- S7-1500 MFP / ODK: [Siemens MFP](https://www.siemens.com/mfp), [manuale ODK 1500S](https://cache.industry.siemens.com/dl/files/714/109783714/att_1038116/v2/s71500_odk1500s_manual_en-US_en-US.pdf)
- IOT2050: [RS IT](https://it.rs-online.com/web/p/gateway-iot/2017732), [istruzioni operative](https://cache.industry.siemens.com/dl/files/073/109974073/att_1295970/v1/iot2050_operating_instructions_en_en-US.pdf)
- Beckhoff: [CX8200](https://www.beckhoff.com/en-en/products/ipc/embedded-pcs/cx8200-arm-r-cortex-r-a53/cx8200.html), [CX9240](https://www.beckhoff.com/en-en/products/ipc/embedded-pcs/cx9240-arm-r-cortex-r-a53/), [CX7000](https://www.beckhoff.com/en-en/products/ipc/embedded-pcs/cx7000-arm-r-cortex-r/), [EL6751](https://www.beckhoff.com/en-en/products/i-o/ethercat-terminals/el-ed6xxx-communication/el6751.html), [EL6753](https://www.beckhoff.com/el6753)
- Phoenix: [RS IT 2152](https://it.rs-online.com/web/p/plc/1771391), [datasheet 3152](https://www.phoenixcontact.com/en-us/products/controller-axc-f-3152-1069208?type=pdf), [manuale AXC F x152](https://security.plcnext.help/assets/docs/um_en_axc_f_x152_107708_en_12.pdf), [pagina 2152](https://www.phoenixcontact.com/gb/products/2404267)
- WAGO: [PFC200 datasheet](https://www.farnell.com/datasheets/3816247.pdf), [PFC200 Docker](https://www.wago.com/us/products/automation-technology/wireless-ethernet-gateway/pfc200-docker), [PFC300](https://www.wago.com/global/products/automation-technology/discover-plcs/pfc300), [CC100](https://control.com/news/wago-expands-compact-controller-100-for-modern-automation/), [CC100 US](https://www.wago.com/us/cc100)
- ctrlX: [SDK samples](https://boschrexroth.github.io/ctrlx-automation-sdk/samples.html), [repo SDK](https://www.github.com/boschrexroth/ctrlx-automation-sdk)
- RevPi: [doc Connect 5](https://revolutionpi.com/documentation/revpi-connect-5), [shop](https://revolutionpi.com/shop/en/revpi-connect-5), [Con CAN](https://revolutionpi.com/documentation/revpi-con-can)
- Opta: [Arduino Store](https://store.arduino.cc/products/opta-rs485), [Zephyr Opta](https://docs.zephyrproject.org/latest/boards/arduino/opta/doc/index.html)
- Schneider: [M251 datasheet](https://www.mouser.com/datasheet/2/357/Modicon_M251_TM251MESC-1782396.pdf), [M262 environmental](https://product-help.schneider-electric.com/Machine%20Expert/V2.2/en/m262hw/m262hw/D-SE-0025088.html)
- B&R: [X20CP0484](https://www.br-automation.com/zh/products/x20cp0484), [programmazione](https://www.br-automation.com/tr/ueruenler/yazilim/additional-information/programming/), [X20CS1070](https://www.br-automation.com/en/products/io-systems/x20-system/x20-electronics-module-communication/x20cs1070/), [control.com](https://control.com/technical-articles/programming-br-plcs-with-automation-studio/)
- Opto 22: [datasheet](https://documents.opto22.com/2245_groov_EPIC_Processor_Data_Sheet.pdf), [GRV-EPIC-PR2](https://www.opto22.com/products/grv-epic-pr2)
- Industrial Shields: [ESP32 PLC 58](https://www.industrialshields.com/shop/plc-75/esp32-plc-58-2909), [tassonomia/prezzi](https://www.industrialshields.com/llm-product-taxonomy); Controllino: [MICRO datasheet](https://www.mouser.com/datasheet/2/999/Controllino_MICRO_Datasheet-3532649.pdf)
- Moxa: [UC-8200](https://www.moxa.com/en/products/industrial-computing/arm-based-computers/uc-8200-series), [UC-8220-T-LX](https://www.moxa.com/en/products/industrial-computing/arm-based-computers/uc-8200-series/uc-8220-t-lx)

### 2.3 Rust per costruttore (ufficiale / community / non possibile)

| Costruttore | Stato Rust | Evidenza |
|---|---|---|
| Beckhoff TwinCAT 3 / TwinCAT/BSD | **Nessuna pagina Beckhoff sul supporto Rust trovata.** Esistono solo crate community per il protocollo ADS (`ads`, `twincat`, `twincatads-rs`, con autore "not related to Beckhoff") | [twincatads-rs](https://lib.rs/crates/twincatads-rs), [ads](https://crates.io/crates/ads), [repo GitHub Beckhoff (nessun Rust)](https://github.com/Beckhoff/TCBSD_Hypervisor_Samples) |
| Phoenix PLCnext | Ufficiali: C++/C# (oltre a IEC e MATLAB). Rust compare solo nel marketing di distributori/DesignSpark e in un crate community del 2019 ("non per produzione") | [toolchain PLCnext](https://www.phoenixcontact.com/plcnext-technology), [DesignSpark](https://www.rs-online.com/designspark/plcnext-the-control-platform-for-the-future), [crate plcnext](https://lib.rs/crates/plcnext), [forum](https://forum.plcnext-community.net/discussion/comment/1576) |
| Bosch Rexroth ctrlX | Rust assente dagli esempi ufficiali; snap Linux generico → community | [samples](https://boschrexroth.github.io/ctrlx-automation-sdk/samples.html) |
| WAGO, KUNBUS, Moxa, Opto 22, IOT2050 | Linux aperto → binario Rust possibile, **nessun supporto vendor** | vedi §2.2; [picontrol (2019)](https://lib.rs/crates/picontrol) |
| Siemens S7-1200 G2, Schneider M2xx | **Non possibile** (runtime chiuso) | — |
| Siemens S7-1500 MFP, B&R | Solo C/C++ ufficiali; Rust via ABI C **NV** | vedi §2.2 |
| Arduino Opta / Controllino | Community (HAL STM32/RP2040) | [Portenta H7 + Embassy](https://github.com/gdobato/portenta-h7-async) |
| ESP32 (Industrial Shields) | **Chip: supporto Rust ufficiale di Espressif (esp-hal 1.0, 30/10/2025, API stabile solo parziale)**; PLC: nessun supporto | [Espressif](https://developer.espressif.com/blog/2025/10/esp-hal-1/) |

### 2.4 Percorso scheda custom (solo fatti verificati)
- **STM32 con FDCAN**: `embassy-stm32` include un driver FDCAN (`Can`, `BufferedCanFd`…). [docs.rs](https://docs.rs/embassy-stm32/latest/embassy_stm32/can/index.html)
- I target `thumbv7em-none-eabihf` (Cortex-M7/M4F) e `thumbv8m.main-none-eabihf` (Cortex-M33) sono **qualificati Ferrocene** (§3). È il percorso più "certificabile" in Rust.
- i.MX RT / i.MX 8: supporto Rust NXP **NV**. Nessuna fonte ufficiale trovata.
- Con Embedded Linux (i.MX 8 / CM5) si usano SocketCAN e PREEMPT_RT. Il target `aarch64-unknown-linux-gnu` è Tier 1 in Rust ma **non è qualificato Ferrocene**.
- In entrambi i casi restano a nostro carico la certificazione del prodotto (CE, EMC, EN 81-20/50 per il quadro) e la longevità dei componenti.

## 3. Ferrocene (Ferrous Systems)

| Voce | Dato | Fonte |
|---|---|---|
| Qualifica della toolchain | ISO 26262 **ASIL D**, IEC 61508 **SIL 3** (supporto verso SIL 4 per il cliente), IEC 62304 **Classe C**. Ente: TÜV SÜD | [ferrocene.dev](https://ferrocene.dev/en/), [The Register](https://www.theregister.com/2025/12/04/rust_core_library_partly_polished/) |
| IEC 62304 | annunciata a gennaio 2025 (Ferrocene 24.11; x86-64 Linux, Armv8-A bare metal, QNX Neutrino 7.1) | [BusinessWire](https://www.businesswire.com/news/home/20250114192138/en) |
| `core` certificato | sottoinsieme di `core` IEC 61508 **SIL 2** (e ISO 26262 ASIL B), 3/12/2025, Ferrocene 25.11.0, target Armv7E-M e Armv8-A | [Ferrous blog](https://ferrous-systems.com/blog/ferrocene-libcore-news-release/) |
| Target **qualificati** | `aarch64-unknown-none`, `armv7r-none-eabihf`, `thumbv7em-none-eabi(hf)`, `thumbv8m.main-none-eabi(hf)`, `x86_64-unknown-linux-gnu` | [manuale Ferrocene](https://public-docs.ferrocene.dev/main/user-manual/targets/index.html) |
| Solo "supported" | `aarch64-unknown-linux-musl`, `x86_64-unknown-linux-musl`, `thumbv6m`… **Nessun armv7 Linux** | idem |
| Prezzo | **price not found** (la pagina prezzi non era raggiungibile) | — |
| Nota | Un'altra fonte riporta "SIL 4" per IEC 61508 (eejournal). Le fonti del vendor dicono SIL 3 → usare SIL 3 | [eejournal](https://eejournal.com/industry_news/ferrocene-becomes-first-rust-toolchain-to-achieve-iec-62304-qualification) |

Per noi la catena di sicurezza è cablata, quindi Ferrocene **non è obbligatorio**. Diventa utile solo se un giorno parte della logica entra in una funzione SIL (EN 81-20/EN 81-50 tramite IEC 61508).

## 4. Crate Rust rilevanti (crates.io API, interrogata il 2026-12-11)

| Crate | Versione | Ultimo aggiornamento | Download | Maturità (giudizio) |
|---|---|---|---|---|
| `socketcan` | 4.0.0 | 2026-09-05 | ~10,9 M | Matura; Linux SocketCAN, CAN FD |
| `embedded-can` | 0.4.1 | 2022-09-28 | ~14,1 M | Tratti stabili, poco movimento |
| `canopen-rs` | 0.6.1 | 2026-08-02 | ~1 k | **Giovane**: CiA 301, no_std, host via `canopen-host`. Nessun CiA 417 |
| `oze-canopen` | 0.1.0 | 2025-03-16 | ~2 k | Sperimentale: niente Object Dictionary, è uno sniffer/master |
| `tokio-modbus` | 0.17.0 | 2025-10-22 | ~2,2 M | Matura per Modbus RTU/TCP (API ancora 0.x) |
| `ethercrab` | 0.7.1 | 2026-03-23 | ~120 k | Master EtherCAT puro Rust; 0.x |
| `embedded-hal` | 1.0.0 | 2024-01-09 | ~43 M | Stabile (1.0) |
| `embassy-executor` / `embassy-stm32` | 0.10.0 / 0.6.0 | 2026-03-20 | 4,4 M / 0,9 M | Diffuse ma 0.x (breaking change frequenti) |
| `rtic` | 2.4.0 | 2026-10-21 | ~0,5 M | Stabile |

Fonte: `https://crates.io/api/v1/crates/<nome>`. Descrizione di canopen-rs: [docs.rs](https://docs.rs/crate/canopen-rs/0.6.1). Il **DCP** (protocollo verso l'inverter su RS485) in Rust non è stato trovato: va scritto in proprio sopra `tokio-serial` (**NV**).

**CiA 417**: il profilo esiste (versione 2.4.0 di CiA 417-4; le revisioni future passano a CANopen FD) [CiA](https://www.can-cia.org/can-knowledge/cia-417-series-profile-for-lift-control-systems), [CNLM 12/2025](https://www.can-cia.org/fileadmin/cia/documents/publications/cnlm/december_2025/cnlm_25-4_p34_canopen_lift_at_interlift_2025_holger_zeltwanger_cia.pdf). Il testo della specifica è riservato ai soci CiA (**NV**).

## 5. Compilatori/runtime IEC 61131-3 in Rust
- **RuSTy (PLC-lang)**: compilatore ST scritto in Rust su LLVM (richiede LLVM 21). Supporta ST e CFC, produce oggetti statici/condivisi. Licenza GPL3/LGPL3 (Guix). Obiettivo: "industry-grade", copertura IEC 61131 2ª edizione. Non ho trovato release o dichiarazioni di maturità per la produzione → **trattarlo come pre-produzione**. [GitHub](https://github.com/PLC-lang/rusty), [docs](https://plc-lang.github.io/rusty), [architettura](https://plc-lang.github.io/rusty/arch/architecture.html)
- **RoboPLC**: framework "PLC in Rust" con connettore ADS. [roboplc-io-ads](https://awesome.ecosyste.ms/projects/github.com%2Froboplc%2Froboplc-io-ads). Maturità **NV**.
- `rplc` (docs.rs) esiste, ma i dettagli **NV**.

## 6. Target di cross-compilazione (Rust platform support)

| Target | Tier Rust | Piattaforme | Qualificato Ferrocene |
|---|---|---|---|
| `aarch64-unknown-linux-gnu` | 1 (host tools) | RevPi Connect 5, IOT2050, CX8200/CX9240 (ma RT Linux Beckhoff chiuso **NV**), PFC300 (**NV**) | No |
| `armv7-unknown-linux-gnueabihf` | 2 (host tools) | PFC200 (A8), AXC F 2152 (A9), Moxa UC-8200 (A7), CX72xx | No |
| `armv7-unknown-linux-musleabihf` | 2 | idem, binario statico | No |
| `x86_64-unknown-linux-gnu` | 1 | AXC F 3152 (x86) | **Sì** |
| `x86_64-unknown-freebsd` / `aarch64-unknown-freebsd` | 2 (host tools) | TwinCAT/BSD (base FreeBSD): utilizzo user-space **NV** | No |
| `thumbv7em-none-eabihf` | 2 | Opta (M7), STM32H7/G4/F4 custom | **Sì** |
| `thumbv8m.main-none-eabihf` | 2 | STM32H5/U5 custom | **Sì** |
| `xtensa-esp32-none-elf` | 3 (toolchain Espressif) | Industrial Shields ESP32 | No |

Fonte: [rustc platform support](https://doc.rust-lang.org/nightly/rustc/platform-support.html). Il Tier 2 garantisce la build, non sempre i test.

## 7. Costruttori di quadri di manovra / ecosistema (poco approfondito)
- **Schmersal bp408 / bp308**: controllori ascensore proprietari con CANopen Lift, RS485 (DCP), Ethernet. [Schmersal](https://products.schmersal.com/it_CH/bp408-1000337417)
- **Weber LiftTechnik WE1**, **Safeline**, **Semitron Nous X**: compatibili CANopen Lift, piattaforme proprietarie. [CiA Interlift](https://old.can-cia.org/fileadmin/resources/documents/brochures/interlift.pdf)
- **WEG ADL300**: inverter con applicazione CiA 417 (DS417). [manuale IT](https://static.weg.net/medias/downloadcenter/he5/h60/WEG-ADL300-DS417-user-manuals-1S9DSIT-it.pdf)
- **De Lorenzo** (IT): modelli *didattici* di ascensore su PLC Siemens, non un prodotto commerciale. [PDF](https://delorenzoglobal.com/wp-content/uploads/2025/07/DL-LIFT2.0-MODELLO-ASCENSORE-SINGOLO-1.pdf)
- Non ho trovato costruttori italiani di quadri basati su PLC generico (**NV**): il mercato sembra dominato da schede proprietarie.

## 8. Implicazioni per la scelta (giudizio, non dati)
1. **Se Rust è un vincolo forte**, le soluzioni sono un controllore Linux aperto + SocketCAN oppure una scheda custom. Nessun PLC "di marca" dà supporto Rust, quindi gli eventuali difetti di integrazione restano a nostro carico.
2. **RevPi Connect 5**: CAN FD nativo e −25…+60 °C. Con 2 CAN non c'è RS485 on-board: servirebbe un'interfaccia RS485 esterna (soluzione **NV**). Il DIO si aggiunge via PiBridge.
3. **Moxa UC-8200**: −40…+85 °C e LTE, ma 1 solo CAN classico (no FD) e I/O scarsi. Va affiancato a un I/O remoto.
4. **Fallback IEC**: CODESYS su WAGO/RevPi permette di tenere lo stesso hardware e cambiare solo il linguaggio. Questo riduce il rischio della scelta Rust.
5. **Esclusi dal requisito ≥55 °C**: IOT2050 (50 °C) e Arduino Opta (50 °C). Lo stesso vale per M251/M262 se montati in verticale.
6. **CiA 417 in Rust va scritto da zero** sopra `canopen-rs` o uno stack proprio. È la voce di rischio/costo maggiore del percorso Rust.
