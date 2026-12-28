# Supporti e alloggiamenti 3D (Creality K2 Plus): Audi A6 C8 2019, 4 camere + unità di calcolo

Studio preliminare, nessun CAD. Etichette: **[F]** = fonte; **[P]** = scelta di progetto da provare; **[V]** = da verificare.

## 1. Temperature reali al sole
- Studio a Tempe (Arizona), auto al sole: cruscotto in media 68,9 °C, lettura massima in tabella **85,0 °C**; aria in abitacolo 47,6 °C a regime, massimo 52,2 °C [F: [Vanos et al., PMC6204985](https://pmc.ncbi.nlm.nih.gov/articles/PMC6204985)].
- Non ho trovato misure affidabili per la zona specchio/parabrezza, il padiglione o il lunotto. Vanno rilevate con termocoppie o registratori sulla propria auto, in estate [V].
- Obiettivo di progetto: **90 °C** vicino ai vetri, oltre al calore prodotto dall'elettronica [P].

## 2. Materiali

| Materiale | HDT 0,45 / 1,80 MPa | Uso |
|---|---|---|
| PLA | 55 / 55 °C ([TDS](https://prusament.com/wp-content/uploads/2022/10/PLA_Prusament_TDS_2021_10_EN.pdf)) | solo dime di prova |
| PETG | 68 / 68 °C ([TDS](https://www.prusa3d.com/file/2765253/prusament-petg-technical-data-sheet.pdf)) | no in abitacolo al sole |
| ASA | 93 / 86 °C ([TDS](https://storage.googleapis.com/prusa3d-content-prod-14e8-wordpress-prusament-prod/2024/05/86987011-tds_prusament-asa_2024_de.pdf)) | esterni (UV), baule, parti poco caricate |
| PC Blend | 113 / 93 °C ([TDS](https://www.prusa3d.com/file/690443/technical-data-sheet-prusament_pcblend.pdf)) | staffe a parabrezza e lunotto |
| PA11-CF | 192 / 152 °C ([TDS](https://prusament.com/wp-content/uploads/2022/08/TDS_PA11CFB.pdf)) | bracci esterni, parti soggette a vibrazione |

PLA e PETG hanno HDT inferiore agli 85 °C misurati: sotto carico si deformano. L'ASA ha poco margine, quindi vicino ai vetri preferisco il PC. I valori valgono per quelle marche, provini e condizioni di prova: ricontrollare la TDS della bobina scelta.

**Stampa (partenza, profili OrcaSlicer "@K2 Plus"; ugello/piatto/camera)**: ASA 260/90/50 °C; PC 260/110/50; PA-CF 280/60/35. Il produttore della bobina può chiedere valori diversi: prevale la sua TDS, poi torre di temperatura. PA-CF essiccato, ugello temprato (0,6 mm consigliato), anche da bobina esterna se il CFS non è adatto [V]. Brim per ASA e PC.

**Regole di progetto [P]**: pareti 4 (≥1,6 mm), gyroid 30-40 %, carichi nel piano XY (lo Z è l'asse debole), raggi ≥2 mm, inserti a caldo M3, gioco 0,3 mm per lato, smusso 0,6 mm al piatto. Nessun supporto sulle sedi ottiche. Colore nero opaco all'interno contro i riflessi (scalda di più: includerlo nelle prove). Consegna in 3MF watertight, in mm.

## 3. Posizioni e fissaggio reversibile (senza forare)
- **Anteriore, dietro lo specchio:** guscio su biadesivo ai lati del carter di serie, lente nell'area spazzolata dal tergi, sporgenza minima lato guida. Non coprire telecamera ADAS né sensore pioggia/luce. Niente fascette o morsetti sullo stelo senza verifica.
- **Posteriore, lunotto:** piccolo pod inclinabile su biadesivo, lontano da terza luce e antenne nel vetro; evitare i filamenti dello sbrinatore dove possibile. Berlina e Avant richiedono geometrie diverse (tergi, portellone) [V].
- **Fianchi, soluzione A (preferita per la prima versione):** dentro l'abitacolo, rivolta attraverso il vetro posteriore laterale fisso, se presente [V]. Nessuna esposizione all'acqua, ma angolo cieco e riflessi da provare.
- **Fianchi, soluzione B:** guscio ASA/PA-CF sotto lo specchietto, biadesivo più cavetto di sicurezza. Non coprire indicatori, telecamere 360, sensori angolo cieco; verificare chiusura dello specchio, passaggio cavo in porta, tenuta IP e omologabilità delle sporgenze [V]. Rischio più alto di tutto il kit.
- **Biadesivo:** tipo 3M VHB 5952, con primer compatibile. Breve termine circa 149 °C, lungo termine indicato circa 93 °C in fonti secondarie [V sulla [TDS 3M](https://multimedia.3m.com/mws/media/2369604O/3m-vhb-tape-5952-technical-data-sheet.pdf), non scaricabile da qui]. Niente ventose al sole. La rimozione va provata (calore e filo), in particolare su pellicole e serigrafie.
- **Unità di calcolo:** nel baule, vano laterale, con cinghie o velcro industriale su punti esistenti. Mai libera, né sotto i sedili senza verificare airbag, condotti e cablaggi.

## 4. Zone vietate
- **Airbag:** nulla sui coperchi [F: [manuale Audi A7 2023, affine](https://www.manualslib.com/manual/3308123/Audi-A7-2023.html?page=311)]. Sul C8: montanti A/B/C e bordo del padiglione (tendine); cavi mai davanti alla tendina.
- **ADAS:** la camera frontale richiede calibrazione ed è sensibile al parabrezza [F: [bollettino Audi](https://static.nhtsa.gov/odi/tsbs/2020/MC-10177308-0001.pdf)]. Lasciare libero il suo campo, i radar e i sensori.
- **Visibilità:** nessun oggetto nel campo di guida; limiti di legge italiani da verificare [V].
- Il manuale della propria auto (VIN e allestimento) prevale.

## 5. Vibrazioni e raffreddamento
- Bracci corti, camera vicina al vincolo, nervature, viti con frenafiletti compatibile con il polimero, pad in silicone o TPU sotto la scheda (non come unico vincolo). Cavetto di sicurezza per ogni parte esterna.
- Camere: feritoie in alto e in basso, distanza dal vetro, nessuna scatola sigillata intorno alla scheda all'interno.
- Unità: flusso dedicato, ventola termocontrollata, filtro, dissipatore; prese d'aria non coperte da bagagli. Il PC non sostituisce il limite termico dell'elettronica: controllare la temperatura operativa di camere, scheda, SSD e batteria.

## 6. Misure da rilevare prima del CAD
1. Berlina o Avant, VIN, optional (ADAS, 360, tendine lunotto).
2. Carter specchio: larghezza, altezza, profilo (pettine sagomatore o scansione), spazio fino al vetro.
3. Inclinazione e curvatura di parabrezza, lunotto e vetri laterali nei punti di incollaggio.
4. Area tergi, serigrafia, sbrinatore, antenne.
5. Specchietto: scocca, inviluppo in chiusura, sensori.
6. Moduli camera: quote, FOV, lente, connettore, raggio del cavo, peso, consumo.
7. Unità e vano baule; percorsi cavo.
8. Temperature estive nei quattro punti e nel baule.

## 7. Prototipi e prove [P]
1. Dime 2D e calchi in PLA, usati e rimossi subito.
2. Forma e FOV in PLA/PETG a motore spento, all'ombra; verifica foto di visibilità e ADAS.
3. Coupon di tolleranze e inserti nel materiale finale.
4. Forno termostatico non alimentare: 90 °C per 4 h con la massa montata, poi 10 cicli -20/+85 °C. Criterio: deriva angolare <1°, nessuna fessura o scollamento.
5. Vibrazione: pavé e autostrada, prima in area privata; controllo video e coppie dopo 100 km.
6. Acqua sulle parti esterne (spruzzo, non idropulitrice), poi autolavaggio solo se superate le altre prove.
7. Due settimane d'estate con logger; ispezione settimanale dell'adesivo.

printability.mjs, slicer e stampa reale restano da fare: nessun modello esiste ancora.
