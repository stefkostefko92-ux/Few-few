# 01 — L'auto, l'alimentazione e i kit già pronti

Verifica: 28.12.2026. **[V]** = fonte letta · **[E]** = estratto di ricerca, forum o rivenditore · **[S]** = stima o scelta nostra.

## 1. Cosa sappiamo della A6 C8

La fonte principale è il [programma di autoapprendimento Audi «The 2019 Audi A6»](https://static.nhtsa.gov/odi/tsbs/2018/MC-10149155-9999.pdf), edizione per il mercato USA [V]. Motori e optional europei vanno confermati con il VIN.

| Punto | Dato | Effetto sul kit |
|---|---|---|
| Rete di bordo 4 cilindri | MHEV 12 V: batteria AGM nel fianco posteriore destro + Li-ion ausiliaria A1 nel vano plenum | Non collegarsi alla A1 |
| Rete di bordo V6 | MHEV 48 V con convertitore verso i 12 V | **Mai toccare i 48 V** |
| Telecamere 360 di serie | 4 camere, segnale LVDS schermato verso la centralina J1121 | Non derivarle |
| Portafusibili | Più di uno (plancia, poggiapiede, montante destro, plenum, bagagliaio) | Scegliere il circuito con il multimetro |

**Perché non riusare le telecamere di serie.** Il segnale va a J1121, che gestisce anche l'assistenza alla guida. Non ho trovato nessun metodo documentato per derivarlo, né ho verificato se le camere restino alimentate in sosta [S]. Il kit usa telecamere proprie.

**Segnalazioni dei proprietari** [E]:
- Il portafusibili nel vano piedi è il punto usato più spesso, ma le informazioni su quali file siano permanenti o sotto chiave si contraddicono ([AudiWorld](https://www.audiworld.com/forums/a6-c8-platform-discussion-229/a6-c8-dash-cam-hardwire-install-tutorial-3005204/)).
- Un prelievo sul fusibile sbagliato può generare errori di bordo. Un intervento allo specchietto ha dato errori ai sistemi di assistenza ([AudiWorld](https://www.audiworld.com/forums/a6-c9-platform-discussion-250/new-a6-dashcam-install-voltage-issues-3093765/), sezione C9, modello successivo).
- La presa 12 V si spegne a quadro spento: da sola non permette la modalità parcheggio.

## 2. Alimentazione consigliata

1. Batteria **dedicata** LiFePO4 nel bagagliaio, con BMS e taglio per temperatura.
2. Ricarica solo in marcia, tramite caricatore DC-DC protetto da fusibile vicino alla sorgente, abilitato da un segnale sotto chiave.
3. In sosta il kit non preleva nulla dalla batteria dell'auto.
4. Nessun collegamento a CAN o OBD (vedi [04](04-legale.md)).

Esempi commerciali da 96 Wh:

| Batteria | Capacità | Prezzo visto [E] |
|---|---|---|
| [BlackVue B-130X](https://www.thedashcamstore.com/blackvue-b-130x-ultra-battery-pack/) | 7.500 mAh, 12,8 V | 359,99 USD (USA), 389,95 GBP (UK) |
| [Cellink NEO 8+S](https://dashcamtalk.com/forum/threads/viofo-to-cellink-neo-8.48667/) | 7.500 mAh, 12,8 V | non verificato |

Il punto di prelievo, la sezione dei cavi e il fusibile li decide un elettrauto che conosce il mild hybrid. Qui non indico numeri di fusibile perché non li ho verificati.

## 3. Kit pronti

| Soluzione | Cosa fa | Prezzo [E] | Limite |
|---|---|---|---|
| [Audi Dashcam 2.0](https://audi-shop.com/de/en/p/dash-cam-universal-traffic-recorder-20/4K0063511A/) (4K0063511A) | Anteriore e posteriore; in sosta radar e sensore di vibrazione | 390 € IVA inclusa (shop Audi DE) | Nessuna ripresa laterale; alcuni listini indicano la sola anteriore |
| [Vantrue N5S](https://www.vantrue.com/products/n5s) | 4 canali, 4 modalità parcheggio, LTE a parte, microSD fino a 1 TB | tra circa 294 e 460 USD secondo pagina e data | 2 dei 4 canali guardano **l'abitacolo**: non è un 360° esterno |
| [BlackVue DR970X-2CH LTE](https://manual.blackvue.com/docs/dr590x-plus-series/product-specifications/product-specification-drr970x-2ch-lte/) | 2 canali, 4,1–4,8 W in sosta [V] | non verificato | Solo 2 camere |

Nella ricerca non ho trovato un kit universale con 4 telecamere **esterne** equivalente a Sentry Mode. La ricerca non è esaustiva.

Audio e telecamere interne vanno disattivati. Anche il trigger radar di un prodotto pronto va controllato contro le regole di [04](04-legale.md).
