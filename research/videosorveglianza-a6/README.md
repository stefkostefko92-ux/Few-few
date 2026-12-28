# Videosorveglianza «tipo Tesla» per Audi A6 C8 (2019) — sintesi

Verifica: 28.12.2026. Ipotesi: auto immatricolata e usata in Italia. Da confermare: berlina o Avant, motore (4 cilindri o V6), optional.

## Risposta breve

Si può fare una dashcam con sorveglianza in sosta, ma **non una copia di Sentry Mode**:

- **Privacy:** su suolo pubblico niente registrazione continua né attivazione al semplice passaggio. Solo urto o contatto.
- **Energia:** il pre-evento richiede telecamere e computer accesi, circa 14 W [stima].
- **Auto:** le telecamere 360 di serie non si riusano in modo documentato; servono camere proprie, senza collegamento a CAN o OBD.

## Il progetto consigliato

| Parte | Scelta |
|---|---|
| Camere | 4 esterne proprie: parabrezza, lunotto, due laterali (in abitacolo nella prima versione) |
| Calcolo | Raspberry Pi 5 4 GB + AI HAT+ (Hailo-8L), nel bagagliaio |
| Guardiano | Microcontrollore + accelerometro, sempre acceso |
| Software | Frigate + go2rtc + servizio `sentry` da scrivere; modello YOLOX-Tiny |
| Energia | Batteria LiFePO4 dedicata, 96 Wh per iniziare, ricarica in marcia |
| Remoto | LTE, connessione solo in uscita, server UE, clip cifrate |
| Supporti | PC vicino ai vetri, ASA nel baule; mai PLA o PETG |

### Comportamento in sosta

| Profilo | Dove | Funzionamento | Consumo [stima] |
|---|---|---|---|
| **Strada** (predefinito) | suolo pubblico | dorme; l'urto lo sveglia e registra il dopo | circa 0,4 W |
| **Garage privato** | area esclusiva, senza spazi altrui inquadrati | tutto acceso, pre-evento e rilevamento persone | circa 14 W |

Questo **cambia la proposta di [02](02-software-ai.md)**: lì la sosta usa 4 radar e il rilevamento persone ovunque. Dopo la verifica legale i radar escono dal profilo Strada e il criterio «50 passaggi di persona» vale solo per il garage. Il valore di 0,4 W è ricalcolato dalla tabella di 02 togliendo i radar.

**Limite:** nel profilo Strada il momento dell'urto può andare perso, perché il sistema impiega diversi secondi a partire. Il primo tempo da misurare è quello dal segnale al primo fotogramma. Se è troppo lungo, per la sosta resta migliore una dashcam commerciale con buffer proprio.

## Comprare o costruire

| Obiettivo | Scelta |
|---|---|
| Protezione sulla propria auto, subito | Kit pronto + batteria dedicata, con audio e camere interne spente |
| 4 viste esterne, controllo del software, possibile prodotto | Fai-da-te, a fasi |

Il mio consiglio: partire dal kit pronto e sviluppare il fai-da-te sul banco in parallelo.

## Costi noti

Pi 5 4 GB 85 o 110 USD (fonti discordi), AI HAT+ da 70 USD, batteria da 96 Wh circa 360 USD o 390 GBP, Audi Dashcam 2.0 390 €. Camere, SSD, LTE, DC-DC, cablaggi, filamento e installazione **non sono quotati**, quindi non do un totale.

## Fasi

| Fase | Contenuto | Si passa avanti se |
|---|---|---|
| 0. Rilievo e banco | VIN, misure sull'auto, temperature; Pi, 1 camera, wattmetro | consumi e tempo di avvio misurati e accettati |
| 1. Dashcam | 4 flussi, anello, modello | 24 ore continue, fotogrammi persi sotto 1% |
| 2. Robustezza | sola lettura, cifratura, riserva di energia | 100 distacchi di corrente, 100 riavvii |
| 3. Sosta | accelerometro, profili, regole privacy | urti di prova rilevati, falsi allarmi accettabili |
| 4. Remoto | LTE, notifica, visione | notifica nei tempi, nessuna porta esposta |
| 5. Auto | supporti, cablaggio da elettrauto | 72 ore di sosta, nessun errore di bordo, adesivo stabile |

## Se si vuole vendere

Prima del primo cliente: licenze (no Ultralytics AGPL, no YOLOv6 GPL, x264 da chiarire), CE/RED, Cyber Resilience Act, sicurezza prodotti, GDPR. Dettagli in [02](02-software-ai.md) e [04](04-legale.md).

## Documenti

- [01 — Auto, alimentazione, kit pronti](01-auto-e-kit.md)
- [02 — Software, calcolo, consumi](02-software-ai.md)
- [03 — Supporti 3D e temperature](03-supporti-3d.md)
- [04 — Quadro legale](04-legale.md)

## Cosa manca

Consumi e tempi di avvio reali, temperature sulla propria auto, punto di prelievo elettrico, posizione delle camere laterali, limiti italiani su campo visivo e sporgenze. Nessun CAD e nessun codice sono stati prodotti.
