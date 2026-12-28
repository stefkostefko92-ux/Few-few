# 02 — Software e calcolo: Dashcam + Sentry fai-da-te su Audi A6 2019

Verifica: 28.12.2026. **[V]** = fonte letta · **[E]** = letto solo in estratto di ricerca (es. tesla.com risponde 403) · **[S]** = stima nostra, da misurare. Il testo legale finale va validato da un professionista.

## 1. Decisione

- **Calcolo:** Raspberry Pi 5 (4 GB) + AI HAT+ 13 TOPS (Hailo-8L), SSD su USB 3, perché l'HAT occupa il connettore PCIe.
- **Guardiano:** microcontrollore separato, sempre acceso, con accelerometro, 4 radar 24 GHz e controllo dell'alimentazione.
- **Software:** Frigate + go2rtc + un nostro servizio `sentry` (stati, energia, notifiche).
- **Modello:** YOLOX-Tiny (Apache-2.0), non il modello predefinito.
- **Energia:** batteria LiFePO4 dedicata; mai la 12 V dell'auto in sosta.
- **Limite da accettare:** da spento il Pi **non** può registrare i secondi prima del risveglio. Il vero pre-evento esiste solo in modalità «Piena» (circa 14 W).

Se conta solo il risultato, una dashcam LTE commerciale è più semplice: BlackVue DR970X-2CH LTE dichiara 340–400 mA a 12 V in sosta, cioè 4,1–4,8 W per 2 telecamere [V] ([manuale](https://manual.blackvue.com/docs/dr590x-plus-series/product-specifications/product-specification-drr970x-2ch-lte/)). È il termine di paragone da battere.

## 2. Come funziona davvero Sentry Mode

| Aspetto | Comportamento | Fonte |
|---|---|---|
| Standby | Le telecamere esterne cercano minacce | [Testo Tesla 2019 riportato da CleanTechnica](https://cleantechnica.com/2019/02/14/sentry-mode-keeps-watch-over-your-tesla-while-it-is-parked/) [V] |
| Alert | Minaccia minima (qualcuno si appoggia): avviso sullo schermo | idem |
| Alarm | Minaccia grave (vetro rotto): allarme, schermo più luminoso, musica | idem |
| Clip | Inizia 10 minuti prima della minaccia; nei manuali recenti la durata può essere regolabile | idem [V]; [manuale Model Y](https://www.tesla.com/ownersmanual/modely/en_us/GUID-56703182-8191-4DAE-AF07-2FDC0EB64663.html) [E] |
| Alimentazione | Telecamere e sensori **restano accesi**; il consumo può aumentare; non disponibile in Low Power Mode | manuale Model Y [E] |
| Senza USB | Notifica nell'app, nessuna registrazione | manuale Model Y [E] |
| Live | Circa 1 ora al giorno, 15 minuti in alcune regioni | manuale Model Y [E] |
| Dashcam | `RecentClips` fino a 60 min; USB da almeno 64 GB e 4 MB/s sostenuti | [requisiti USB](https://www.tesla.com/ownersmanual/model3/en_us/GUID-F311BBCA-2532-4D04-B88C-DBA784ADEE21.html) [E] |

**Conseguenza:** Tesla ha il pre-evento perché telecamere e sensori non dormono. Non ho trovato watt ufficiali; i 130–250 W che circolano sono misure di proprietari ([sintesi](https://sentrypro.app/blog/tesla-sentry-mode-battery-drain-2026/)) [E].

## 3. Confronto piattaforme

| Piattaforma | Prezzo | Consumo e risveglio | Video e AI | Giudizio |
|---|---|---|---|---|
| **Pi 5 + Hailo-8L** | HAT da [$70](https://www.raspberrypi.com/products/ai-hat/) [V]; Pi 5 4 GB: $85 o $110, [fonti](https://www.tomshardware.com/raspberry-pi/component-shortages-drive-raspberry-pi-prices-up-by-up-to-23-percent-escalating-lpddr4-lpddr5-costs-trigger-the-third-price-hike-of-the-year) [discordi](https://www.phoronix.com/news/Raspberry-Pi-5-2GB-Price-77.50) [E] | Minimo [4–5 W](https://pip-assets.raspberrypi.com/categories/685-app-notes-guides-whitepapers/documents/RP-010139-WP-1-Use-case-specific%20thermal%20performance%20of%20Raspberry%20Pi%20SBCs.pdf); spento con allarme RTC [~3 mA](https://github.com/raspberrypi/documentation/blob/master/documentation/asciidoc/computers/raspberry-pi/rtc.adoc) [V] | Nessun encoder H.264 hardware; software al [60–90% di un core per 1080p30](https://pip-assets.raspberrypi.com/categories/685-app-notes-guides-whitepapers/documents/RP-010033-WP-1-H.264%20encoding%20performance%20on%20Raspberry%20Pi%205_series%20computers.pdf) [V] | **Scelto**: documentazione, spegnimento reale, Frigate |
| **Jetson Orin Nano** | [$249](https://www.cnx-software.com/2026/04/28/what-a-difference-two-years-make-comparing-sbc-prices-in-2024-and-2026/) (apr. 2026) [V] | [2,6–6,1 W a riposo; ~0,3 W in sospensione; 3–4 s di latenza](https://forums.developer.nvidia.com/t/jetson-orin-nano-8gb-lowest-theoretical-operating-power-consumption/348662), misure di un utente [V] | [Nessun NVENC](https://docs.nvidia.com/jetson/archives/r36.5.2/DeveloperGuide/SD/Multimedia/SoftwareEncodeInOrinNano.html) [E] | **Piano B** se conta il risveglio. Dev kit [0–35 °C](https://forums.developer.nvidia.com/t/jetson-orin-nano-super-dev-kit-survival-and-operating-temperature/370802) [E]: critico in auto |
| **Orange Pi / RK3588** | Orange Pi 5 Ultra 16 GB [$309](https://www.cnx-software.com/2026/04/28/what-a-difference-two-years-make-comparing-sbc-prices-in-2024-and-2026/) (apr. 2026) [V]; 5 Plus attuale non verificato | [1,3–2,4 W a riposo](https://www.linuxlinks.com/radxa-rock-4d-single-board-computer-running-linux-power-consumption/) su due schede [V]; sospensione [dubbia](https://exp-gitlab.collabora.com/hardware-enablement/rockchip-3588/linux/-/issues/43) [E] | [Encoder H.264/H.265 8K](https://www.rock-chips.com/uploads/pdf/2022.8.26/192/RK3588%20Brief%20Datasheet.pdf) e NPU [V] | Il migliore per 4×1080p30; rischio kernel e fornitura |
| **comma 3X / four** | four [$999](https://comma.ai/shop/comma-four) [V]; 3X non più nel [listino](https://comma.ai/shop) consultato [V] | Watt non pubblicati | Pensato per la guida assistita, non per 4 lati esterni | **Scartato**: A6 assente dalla [lista](https://github.com/commaai/openpilot/blob/master/docs/CARS.md) [V] |
| **Smartphone riusato** | ~0 € | Non verificato | Di norma non gestisce 4 telecamere esterne | Solo prova di fattibilità; batteria al litio al caldo |

Da openpilot conviene copiare l'idea di protezione: spegnimento sotto **11,8 V** o dopo **30 ore** di sosta ([`power_monitoring.py`](https://github.com/commaai/openpilot/blob/master/openpilot/system/hardware/power_monitoring.py)) [V].

## 4. Software open source e licenze

- **Frigate:** ultima versione stabile 0.18.4 ([rilasci](https://github.com/blakeblackshear/frigate/releases)); codice [MIT](https://github.com/blakeblackshear/frigate/blob/dev/LICENSE). Hailo-8L: ~11 ms con YOLOv6n ([hardware](https://docs.frigate.video/frigate/hardware)). Pre-evento massimo 60 s, a segmenti di 10 s ([registrazione](https://docs.frigate.video/configuration/record)). Notifiche WebPush, richiede HTTPS ([notifiche](https://docs.frigate.video/configuration/notifications/)) [V].
- **TeslaUSB:** archivia le clip di una Tesla vera. Non ho trovato un progetto che unisca persona, accelerometro e LTE: il servizio `sentry` va scritto.

| Componente | Licenza [V] | Se il kit si vende |
|---|---|---|
| Ultralytics YOLO | [AGPL-3.0](https://github.com/ultralytics/ultralytics/blob/main/LICENSE) | Aprire tutto il progetto o [licenza Enterprise](https://www.ultralytics.com/license) (posizione di Ultralytics). **Evitare** |
| YOLOv6 (predefinito Frigate su Hailo), YOLOv9 originale | GPL-3.0 ([v6](https://github.com/meituan/YOLOv6/blob/main/LICENSE), [v9](https://github.com/WongKinYiu/yolov9/blob/main/LICENSE.md)) | Obblighi su sorgenti e informazioni di installazione. **Sostituire** |
| YOLO-NAS, pesi | [Uso commerciale vietato](https://github.com/Deci-AI/super-gradients/blob/master/LICENSE.YOLONAS.md) | **Escluso** |
| **YOLOX**, D-FINE | Apache-2.0 ([YOLOX](https://github.com/Megvii-BaseDetection/YOLOX/blob/main/LICENSE), [D-FINE](https://github.com/Peterande/D-FINE/blob/master/LICENSE)) | **Preferiti**, con avvisi di licenza |
| go2rtc | [MIT](https://github.com/AlexxIT/go2rtc/blob/master/LICENSE) | Utilizzabile |
| x264 (codifica sul Pi) | [GPL o commerciale](https://www.videolan.org/developers/x264.html) | Trappola nascosta: comprare la licenza o usare telecamere con H.264 interno |

YOLOX-Tiny è già compilato per Hailo-8L: [214 FPS](https://github.com/hailo-ai/hailo_model_zoo/blob/master/docs/public_models/HAILO8L/HAILO8L_object_detection.rst) su PC con PCIe x4, quindi meno sul Pi [V]. La compatibilità con Frigate/Hailo va provata in fase 1. Brevetti H.264 e diritti sui dati di addestramento: non verificati.

## 5. Architettura

```
4 telecamere ─► go2rtc ─► anello in RAM ─► SSD cifrato (loop 60+ min)
                   └─► flusso ridotto ─► YOLOX su Hailo ─► sentry ─► clip + notifica
4 radar + accelerometro ─► microcontrollore ─► accende/spegne Pi e telecamere
Pi ─► LTE ─► VPN in uscita ─► server UE ─► telefono (clip, live WebRTC)
```

- **Video:** 4×1080p15 a 4 Mb/s richiedono circa 1,4 core [S, dal white paper] e 7,2 GB/ora.
- **Evento:** persona vicina per più di N secondi, oppure urto. Clip: 30 s prima + 30 s dopo; notifica con una sola foto, poi video ridotto.
- **LTE:** nessuna porta aperta; live solo su richiesta, massimo 15 minuti (~170 MB a 1,5 Mb/s).
- **Cifratura:** disco LUKS con chiave in un chip TPM; clip evento cifrate con chiave pubblica, privata solo sul telefono.
- **Spegnimento improvviso:** sistema in sola lettura, partizione video separata, segmenti brevi, riserva di energia di almeno 15 s. ext4 può perdere dati dopo un arresto sporco; la sola lettura elimina il problema per il sistema ([white paper](https://pip-assets.raspberrypi.com/categories/685-app-notes-guides-whitepapers/documents/RP-010196-WP-1-Optimising%20boot%20time%20on%20Raspberry%20Pi%20single-board%20computers.pdf)) [V].
- **Caldo:** Pi 5 [0–70 °C](https://datasheets.raspberrypi.com/rpi5/raspberry-pi-5-product-brief.pdf), ma HAT+ solo [0–50 °C](https://datasheets.raspberrypi.com/ai-hat-plus/raspberry-pi-ai-hat-plus-product-brief.pdf) [V]. Elettronica nel bagagliaio, mai su cruscotto o parabrezza. Per un prodotto: CM5, [−20/+85 °C](https://datasheets.raspberrypi.com/cm5/cm5-datasheet.pdf) [V].

## 6. Macchina a stati

| Stato | Acceso | Passa a |
|---|---|---|
| **GUIDA** | Tutto; loop | PIENA a quadro spento e auto chiusa |
| **PIENA** | Pi, telecamere, AI; pre-evento reale | ECO dopo 2 h o batteria < 60% |
| **ECO** | Microcontrollore, accelerometro, radar, LTE in sleep | VERIFICA su radar o urto; IBERNA se batteria < 25% |
| **VERIFICA** | Avvio Pi e telecamere, max 60 s | ALLARME se persona/urto; altrimenti stato precedente |
| **ALLARME** | Registra, notifica, invia | Stato precedente dopo 30 s di quiete |
| **LIVE** | Una telecamera, su richiesta | Stato precedente, max 15 min |
| **IBERNA** | Solo accelerometro e LTE in sleep | VERIFICA su urto; SPENTO se batteria < 10% |
| **SPENTO** | Nulla | GUIDA a quadro acceso |

Sempre: HAT oltre 50 °C → ECO; batteria oltre 60 °C → SPENTO; più di 6 falsi risvegli/ora → radar meno sensibile; Pi bloccato → riavvio dal microcontrollore. Soglie nostre, da tarare.

**Il problema dei secondi mancanti.** CM5 impiega ~7 s solo per iniziare a caricare il sistema (stesso white paper) [V]. Il radar vede fino a [6 m](https://www.elemon.com.ar/images/industry_news/11-HLK-LD2410-user-manual-V1.02.pdf) [V]: a 1,4 m/s sono ~4 s di preavviso. Quindi in ECO l'avvicinamento può andare perso; un urto rapido è documentato solo dopo.

## 7. Budget di consumo

| Voce | PIENA | ECO | IBERNA | Origine |
|---|---|---|---|---|
| Pi 5 | 6 W | 0,015 W | 0,015 W | [S] carico; [V] 3 mA × 5 V |
| Hailo-8L | 1,5 W | 0 | 0 | [E] [dato di terzi](https://mustafa.net/tools/ai/hailo-8l/) |
| 4 telecamere | 4 W | 0 | 0 | [S] |
| SSD | 1 W | 0 | 0 | [S] |
| 4 radar LD2410 | 0 | 1,6 W | 0 | [V] 80 mA × 5 V ciascuno |
| LTE EG25-G | 0,1 W | 0,013 W | 0,013 W | [V] [22,2 / 3,9 mA](https://quectel.com/content/uploads/2024/02/Quectel_EG25-G_Mini_PCIe_Hardware_Design_V1.2-2.pdf) a 3,3 V, senza traffico |
| Microcontrollore + accelerometro | 0,1 W | 0,1 W | 0,1 W | [S] |
| Resa convertitore | 88% | 80% | 60% | [S] |
| 10 risvegli/giorno da 2 min | — | +0,2 W | — | [S] |
| **Totale alla batteria** | **~14,4 W** | **~2,4 W** | **~0,2 W** | |

**Ore di sosta** (80% della capacità utilizzabile, autoscarica esclusa) [S]:

| Batteria | PIENA | ECO | IBERNA |
|---|---|---|---|
| 96 Wh (es. [BlackVue B-130A](https://manual.blackvue.com/docs/dr770x-/product-specifications/product-specification-b-130a-3/)) | ~5 h | ~32 h | ~15 giorni |
| **256 Wh** (LiFePO4 12,8 V 20 Ah) | ~14 h | ~87 h | ~40 giorni |

Profilo consigliato con 256 Wh: 2 h PIENA, poi ECO → **~77 h**. In strada trafficata (100 risvegli/giorno) ECO sale a ~4,2 W e scende a ~49 h. Ricarica: ~1,6 h di guida a 10 A, da concordare con la parte elettrica. La B-130A si carica solo tra 0 e 45 °C [V].

## 8. Piano a fasi

| Fase | Lavoro | Criterio di accettazione |
|---|---|---|
| **0. Banco** (decide l'hardware) | Pi 5, 1 telecamera, wattmetro | Consumi entro ±20% del §7; dal segnale al primo fotogramma ≤ 12 s. Se serve ≤ 5 s: provare Jetson |
| **1. Dashcam** | 4 flussi, loop, YOLOX | 24 h continue; fotogrammi persi < 1%; CPU < 70% |
| **2. Robustezza** | Sola lettura, cifratura, riserva | 100 distacchi di corrente: 100 riavvii, perdita ≤ 10 s; disco illeggibile su altro PC |
| **3. Sentry** | Stati, radar, urto | 50 passaggi di persona a 1–3 m: ≥ 95% rilevati di giorno, ≥ 85% di notte; ≤ 3 falsi allarmi/24 h; pre-evento ≥ 20 s in PIENA |
| **4. Remoto** | LTE, notifica, live | Notifica ≤ 15 s in PIENA e ≤ 30 s in ECO (95° percentile); live ≤ 5 s a Pi acceso; nessuna porta esposta |
| **5. Auto** | Installazione | 72 h di sosta reale; assorbimento aggiuntivo dalla 12 V < 1 mA a quadro spento; HAT ≤ 50 °C o declassamento corretto |

## 9. Rischi

1. **Alto — aspettativa «come Tesla»:** 14 W continui svuotano 256 Wh in una notte. Serve accettare ECO.
2. **Alto — privacy:** riprendere spazi pubblici e inviare clip richiede verifica legale (GDPR, regole nazionali) prima della fase 3. Predefiniti prudenti: niente audio, cancellazione automatica, nessun riconoscimento facciale.
3. **Alto — caldo:** HAT e batteria hanno i margini minori; temperatura nel bagagliaio da misurare.
4. **Medio — licenze:** AGPL, GPL e x264 da chiudere **prima** di vendere, insieme all'omologazione elettrica (altro documento).
5. **Medio — radar:** la resa attraverso lamiera o paraurti non è verificata; la lamiera di norma scherma.
6. **Medio — prezzi:** la memoria è rincarata più volte nel 2026; ricontrollare prima dell'ordine.
7. **Medio — attacco remoto:** aggiornamenti firmati, VPN, nessun collegamento in scrittura al CAN. Frigate 0.18.4 corregge un aggiramento dell'autenticazione: non usare versioni precedenti.

**Non verificato:** consumo reale di 4 telecamere con Pi e Hailo, tempo fino al primo fotogramma, resa notturna di YOLOX-Tiny, watt ufficiali di Sentry Mode. I primi tre si misurano nelle fasi 0–3.
