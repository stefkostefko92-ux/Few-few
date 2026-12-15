# 09 — Interfaccia dal telefono, connettività GSM/LTE, portale, app e cybersicurezza

_Carbon Stealth VCC · 2026-12-11 · Fonti: agenti Мобилджията (app e connessione locale), Стражата (sicurezza),
ricerca propria (reti mobili, teleallarme). Certezza: **Certo** = testo letto · **Probabile** = fonte secondaria o testo a
pagamento non letto · **NV** = non verificato. Questo file aggiorna e in due punti corregge `05-remoto-cybersicurezza.md`._

## 1. Risposta in breve

1. **Un'app, due canali, una sola API.** La stessa app (Android/iOS) parla col quadro **in loco** via Wi-Fi (HTTPS +
   WebSocket) e **da remoto** via portale (HTTPS/WebSocket verso il cloud UE, che parla col quadro via MQTT). Il quadro serve
   solo API, non pagine; per chi non ha l'app resta una pagina di sola lettura.
2. **Il quadro è solo Ethernet.** Wi-Fi locale e LTE li dà un **router CE di terzi, non rimarchiato** (con AP Wi-Fi e modem
   4G): il quadro resta fuori dalla RED/EN 18031 (10-permessi §B). Il Wi-Fi è **spento di default**, si accende con la chiave
   nel quadro.
3. **Un solo canale remoto permanente: MQTT 5 su TLS 1.3 con mTLS**, in uscita, verso un broker in UE. Il WireGuard
   permanente per impianto proposto in 05 §4 è **ritirato** (Стражата); un tunnel solo su richiesta, firmato, ≤ 60 min, mai
   verso il CAN.
4. **Da remoto si programma, ma non tutto.** Comandi firmati con scadenza; le operazioni «pericolose» (fuori servizio,
   scrittura di parametri dell'inverter, abilitazione di un aggiornamento) restano **in attesa della conferma in loco** con
   la chiave. Niente chiamate da remoto, niente sicurezza da remoto (02-normativa §9; 10-permessi §A).
5. **Teleallarme EN 81-28 separato**: comunicatore 4G VoLTE certificato con SIM e batteria proprie, fuori dal nostro cloud.

## 2. Connettività mobile in Italia (perché 4G/LTE e non 2G/3G)

| Fatto | Fonte |
|---|---|
| Vodafone IT ha spento il 3G nel febbraio 2021; TIM il 15/10/2022 | [TIM](https://www.tim.it/assistenza/info-consumatori/news/2021/dismissione-rete-3g), [tuttoandroid](https://www.tuttoandroid.net/news/2022/01/14/spegnimento-rete-3g-italia-perche-cosa-cambia-928925/) |
| WindTre/Very: spegnimento 3G in sperimentazione software (AGCOM 217/26/CONS); definitivo non ancora autorizzato | [Selectra](https://selectra.net/internet/attualita/windtre-very-spegnimento-3g) |
| 2G ancora attivo per la voce su tutti gli operatori; spegnimento atteso intorno al 2030 | [Segugio](https://tariffe.segugio.it/news-tariffe/addio-al-2g-quali-sono-i-piani-per-il-futuro-della-rete-mobile-00046341.aspx), [Smartworld](https://www.smartworld.it/news/spegnimento-reti-2g-3g-europa-italia.html) |
| Comunicatori/gateway EN 81-28 in 4G VoLTE esistono (2N EasyGate IP, AVIRE/Memco MK-922, Robustel EV8100) — conformità dichiarata dai produttori, da verificare sui certificati | [AVIRE](https://www.avire-global.com/it/products/telefoni-di-emergenza-per-ascensori), [2N 4G](https://www.2n.com/cs_CZ/documents/22902/2168876/transition_to_4g_emergency_lift_communication_leaflet_en.pdf/e3281c30-4011-4a67-bb7a-43838e5c349e) |

**Scelta:** router con modem **LTE Cat 4 o Cat 1** (5G non serve per la telemetria; il RUTX50 di 03-costi è sovradimensionato),
**APN privato** (nessun IP pubblico, nessuna porta in ingresso), SIM M2M multi-operatore. Nel vano spesso non c'è campo:
antenna esterna sul tetto del locale macchine o sul quadro, e l'app funziona comunque in loco via Wi-Fi.

## 3. Interfaccia dal telefono (in loco, Wi-Fi)

| Variante | Giudizio (Мобилджията) |
|---|---|
| (a) PWA servita dal quadro | **No**: su `http://192.168.x.x` non c'è *secure context* → niente Service Worker, niente installazione, niente offline ([MDN](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts)); con HTTPS autofirmato il browser avvisa ogni volta |
| (b) App solo locale + portale separato | funziona, ma due interfacce |
| **(c) App ibrida, due trasporti, una API (OpenAPI)** | **Raccomandata**: UI dentro l'app (funziona offline), quadro con sola API, stessa UI nel portale |

Punti tecnici chiave:
- **Collegamento all'AP senza Internet.** Android: `WifiNetworkSpecifier` + `NetworkCallback` (approvazione dell'utente,
  ricordata per l'SSID; la rete non dà Internet all'app) — [Android](https://developer.android.com/develop/connectivity/wifi/wifi-bootstrap)
  (Certo). iOS: `NEHotspotConfiguration` con `joinOnce` (Probabile, pagina Apple non caricata).
- **Permessi di rete locale.** iOS: `NSLocalNetworkUsageDescription` (Probabile). Android 16: nuovo permesso Local Network
  (`NEARBY_WIFI_DEVICES`), oggi opt-in, obbligatorio in una release futura — dichiararlo da subito
  ([Android 16](https://developer.android.com/about/versions/16/behavior-changes-16), Certo).
- **HTTPS verso il quadro.** Un nome locale non può avere un certificato di CA pubblica. Soluzione: **CA privata nostra**,
  certificato per dispositivo, **pinning nell'app** (canale nativo, non `fetch()` della WebView) con chiave di riserva e
  rotazione via cloud; recupero fisico con il tasto nel quadro. Il browser resta solo per la pagina di stato.
- **Accoppiamento.** QR **dentro** lo sportello del quadro: SSID, chiave WPA3, ID e impronta del certificato, token monouso.
  Il tecnico scarica prima, quando ha rete, un **ticket di accesso firmato** (ruolo, impianto, ≤ 8 h) che il quadro verifica
  **offline**: nel locale macchine senza campo l'accesso funziona.
- **BLE** solo per accoppiamento o comandi leggeri; log e aggiornamenti passano dal Wi-Fi.
- **Offline e sincronizzazione.** SQLite sul telefono con «outbox»: i log scaricati dal quadro salgono al portale appena c'è
  rete (chiave idempotente = ID quadro + sequenza), cifrati a riposo (Keystore/Keychain).

## 4. Portale e canale remoto

| Elemento | Scelta | Fonte / certezza |
|---|---|---|
| Canale | MQTT 5 + TLS 1.3 + mTLS, in uscita su 8883, broker in UE (EMQX o Mosquitto su server UE) | [MQTT 5](https://docs.oasis-open.org/mqtt/mqtt/v5.0/mqtt-v5.0.html), [RFC 8446](https://www.rfc-editor.org/rfc/rfc8446) |
| Comandi | `{device_id, tipo, parametri, nonce, seq, scade ≤ 5 min, ruolo, approvatori}` firmato in HSM; il quadro verifica firma, `seq` monotono, scadenza, lista bianca e limiti **nel PLC**; ack firmato dal dispositivo con hash dei parametri | Стражата |
| Classe «pericoloso» | 4 occhi (proponente ≠ approvatore) + conferma in loco con chiave entro N minuti, altrimenti decade; limite ≤ 20 impianti/ora/organizzazione | Стражата |
| Ora | NTS, non l'ora della rete mobile (NITZ non autenticato) | [RFC 8915](https://www.rfc-editor.org/rfc/rfc8915) |
| Push | FCM/APNs: solo ID opaco + codice + severità; mai indirizzo o nomi. Il push **non** è un canale di sicurezza | Мобилджията |
| Ruoli | per organizzazione/edificio/quadro: amministratore dello stabile (lettura, notifiche), manutentore, installatore; 2FA obbligatoria per tecnici (TOTP o passkey) | 04-software, T14 |
| Stack | Node 22 + TS + Express 5 + Prisma + PostgreSQL (UE) — lo standard del monorepo | — |
| Integrazioni | **ERP Ascensori** (libretto, interventi, scadenze), **ChatChat** (assistente di diagnosi sui codici guasto del *nostro* quadro) | prodotti esistenti del monorepo |
| Data Act | esportazione completa per impianto (JSON/CSV documentato, gratuita) e funzione «trasferisci al nuovo manutentore» | 10-permessi §B |

## 5. Identità del dispositivo e aggiornamenti

- **Chiave nel secure element**, generata dentro il chip e mai esportata: sul RevPi un TPM/SE esterno (presenza da
  verificare, NV), su scheda propria ATECC608B o SE050 ([Microchip](https://onlinedocs.microchip.com/oxy/GUID-5C346303-A9CB-4341-B67F-4354AB92FE04-en-US-3/GUID-33F57F35-8A6B-4940-860C-4A44B74E98C3.html), [NXP SE050](https://nxp.com/se050)).
  Identità di fabbrica (IDevID) + operativa breve (LDevID, 30–90 giorni, rinnovo via EST — [RFC 7030](https://www.rfc-editor.org/rfc/rfc7030)); revoca
  immediata nel broker.
- **Secure boot + OTA firmato con metadati TUF** (root offline, firma M-di-N fuori dal portale: un portale compromesso non può
  firmare firmware) — [TUF](https://theupdateframework.io/); **A/B con rollback** (RAUC/SWUpdate) — [RAUC](https://rauc.io/).

| Componente | Aggiornamento da remoto? |
|---|---|
| Gateway, OS, bundle delle CA | **Sì**, OTA automatico con rinvio; patch di sicurezza separate dalle funzionalità (CRA All. I) |
| Logica di manovra | **Scaricata e verificata da remoto, installata solo in loco** con chiave + account, a cabina ferma |
| Firmware dell'inverter, nodi CAN, moduli certificati (UCM, bypass), comunicatore EN 81-28 | **Mai da remoto**: strumento del fornitore, in loco |
| Bootloader e chiavi radice | **Mai via OTA** |

## 6. Modello delle minacce (sintesi di Стражата)

| # | Abuso | Prio | Misura principale |
|---|---|---|---|
| 1 | Account rubato → «fuori servizio» su centinaia di impianti | Critica | 4 occhi, limite di raggio, quota locale nel quadro |
| 2 | Chiamate fantasma da remoto | Alta | il canale remoto **non ha** il tipo «chiamata» |
| 3 | Manomissione parametri (porte sotto i minimi DM 236/1989, rampe) | Critica | limiti nel PLC; parametri inverter da remoto in sola lettura salvo elenco chiuso |
| 4 | Ransomware su portale/flotta | Critica | il quadro funziona senza cloud; il portale non firma firmware; backup immutabili |
| 5 | OTA compromesso / catena di fornitura | Critica | TUF, M-di-N, SBOM, anti-rollback nel SE |
| 6 | Furto del telefono del tecnico | Alta | chiave non esportabile, ticket ≤ 8 h, revoca |
| 7 | Abuso del Wi-Fi locale | Media | AP spento, chiave fisica, WPA3, la rete AP non vede mai il CAN |
| 8 | Servizi esposti su LTE | Alta | APN privato, nessuna porta in ingresso |
| 9 | Quadro rubato e clonato | Media | chiave nel SE, ACL per dispositivo, telemetria trattata come input non fidato |
| 10 | Caduta del portale | Media | store-and-forward; teleallarme separato |

Rilevamento sul portale: comandi massivi, parametri al limite fuori orario, accesso da nuovo paese + comando entro 15 min,
stesso certificato da due IP, firmware con hash estraneo, AP acceso senza evento della chiave. Tecniche MITRE ATT&CK for ICS e
soglie nel rapporto di Стражата (da provare in staging con il Прониквача).

## 7. Standard di riferimento per la sicurezza

| Standard | Ruolo per noi | Certezza |
|---|---|---|
| **ISO 8102-20:2022** — cybersicurezza di ascensori, scale e tappeti mobili (ed. 2 in approvazione, ISO 90297) | il riferimento di settore, manca in 05 | Certo (esistenza); contenuto non letto — [ISO](https://www.iso.org/standard/78576.html), [ed. 2](https://www.iso.org/standard/90297.html) |
| IEC 62443-4-1 (sviluppo sicuro) / 62443-4-2 | obiettivo **SL-C 2** per il quadro, **SL 3 su identità e integrità** per gateway e canale remoto | Probabile (testi a pagamento) |
| EN 18031-1/-2 | solo se il quadro integra la radio; con router esterno valgono per il router (del suo fabbricante) | Certo (Dec. 2025/138) |
| CRA All. I | requisiti essenziali: vedi 10-permessi §B | Certo |
| ETSI EN 303 645 | consumer IoT: non applicabile, utile come lista di base | Certo |

## 8. Stima dello sviluppo app/portale (Мобилджията, ordine di grandezza ±40 %)

| Modulo | Giorni-uomo |
|---|---|
| Contratto API, modello dati, PKI e ticket firmati | 15–20 |
| API locale TLS + provisioning certificati + AP (lato quadro) | 25–35 |
| UI di programmazione «estesa» (IT/EN/BG, WCAG 2.1 AA) | 40–60 |
| Plugin nativi (join Wi-Fi iOS/Android, BLE, HTTP con pinning, Keystore) | 20–30 |
| Offline, outbox, sincronizzazione log | 15–20 |
| Cloud (MQTT, registro dispositivi, comandi, audit, ruoli, 2FA) | 30–40 |
| Push | 6–8 |
| Portale web | 20–30 |
| Store (demo mode per la revisione Apple 2.1, Data Safety, Privacy Manifest), test su dispositivi | 15–25 |
| **Totale** | **185–270** |

Note di piattaforma: Google Play chiede target API 36 per app nuove e aggiornamenti dal 31/08/2026
([Android](https://developer.android.com/google/play/requirements/target-sdk), Certo); Apple chiede un modo di provare
l'app senza il quadro (account o modalità demo) — [linee guida](https://developer.apple.com/app-store/review/guidelines/) (Certo).
Capacitor: usare la versione corrente per un prodotto nuovo, non la ^6 di `medqr/mobile`.

## 9. Decisioni aperte (da confermare dal committente)

1. Il portale è **multi-organizzazione** (più ditte di manutenzione)? Cambia isolamento dei dati e regole di raggio.
2. Distribuzione dell'app: pubblica negli store o **B2B** (Custom Apps / Play privata)?
3. Quali parametri dell'inverter sono rilevanti per la sicurezza: lo dicono il fornitore dell'inverter e l'organismo
   notificato, non noi.
4. Router scelto: verificare la dichiarazione UE con **EN 18031-1** e la possibilità di accendere/spegnere l'AP da un
   ingresso o da API (comando dalla chiave nel quadro) — NV per ogni modello.
