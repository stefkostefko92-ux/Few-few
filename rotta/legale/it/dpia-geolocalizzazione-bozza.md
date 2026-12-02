# DPIA (art. 35 GDPR) — Geolocalizzazione degli autisti con Rotta — BOZZA

Titolare: [ragione sociale] · Versione [__] del [data] · DPO consultato: [sì/no] · Rappresentanti dei lavoratori sentiti: [sì/no — art. 35, par. 9]
Carbon Stealth VCC (Responsabile) fornisce la descrizione tecnica; valutazione e decisione spettano al Titolare.

## 1. Perché la DPIA
Monitoraggio sistematico di lavoratori (interessati in posizione di squilibrio) tramite dati di posizione. Nel provv. 28.6.2018 (docweb 9023246) il Garante ha indicato la DPIA come necessaria per i futuri sistemi di localizzazione dei veicoli. [Verificare anche l'elenco del Garante dei trattamenti soggetti a DPIA]

## 2. Descrizione del trattamento
- **Finalità:** [es. organizzazione dei viaggi, sicurezza dell'autista, tutela del carico — da indicare]
- **Fonte:** app Android dell'autista su dispositivo [aziendale/personale].
- **Quando:** solo tra «Inizia viaggio» e «Fine», premuti dall'autista. L'ufficio non può avviare il tracciamento. La sessione si chiude da sola dopo [14] ore. Durante le pause («Pausa») nessuna posizione viene accettata.
- **Dati:** latitudine/longitudine (4 decimali, circa 11 m), precisione arrotondata a 10 m, ora di rilevazione e di ricezione, viaggio, autista, pause. Nessuna velocità.
- **Frequenza:** un campione ogni [___] s (consentiti 120–900; predefinito 300; sotto 300 solo con motivazione scritta registrata nel sistema).
- **Conservazione:** [___] giorni (1–90; predefinito 30), poi cancellazione automatica; un'estensione del periodo non vale per i dati già raccolti.
- **Chi vede:** posizione dal vivo — ruoli [___] tra OWNER, ADMIN, MANAGER, DISPATCHER (predefiniti MANAGER e DISPATCHER); storico — [ruoli]; il ruolo VIEWER non vede posizioni; il Responsabile vede le posizioni solo con autorizzazione dell'OWNER che le includa espressamente.
- **Clienti finali:** il link di tracciamento mostra solo lo stato e l'orario d'arrivo arrotondato a 15 min, solo prima della consegna; mai coordinate, nome dell'autista o targa; scade 24 ore dopo l'ultima consegna; revocabile.
- **Hosting:** UE (Germania). Nessun trasferimento extra SEE.

## 3. Liceità
- **Art. 4, c. 1, L. 300/1970:** secondo la circolare INL n. 2/2016 il GPS sul veicolo, di regola, non è uno strumento di lavoro, quindi serve un accordo sindacale o un'autorizzazione INL. Rotta non accetta posizioni senza un profilo di conformità attivo (tipo, numero, data, documento).
  Estremi: [accordo RSA/RSU o autorizzazione INL n. ___ del ___].
- **Base giuridica GDPR:** [art. 6(1)(c) con art. 88 GDPR e art. 114 D.Lgs. 196/2003, oppure art. 6(1)(f) con bilanciamento — da verificare con il legale]. Il consenso del lavoratore, di regola, non è una base idonea.
- **Art. 4, c. 3:** uso dei dati per fini connessi al rapporto di lavoro: [sì/no, a quali condizioni].
- **Coerenza:** la configurazione di Rotta deve rispettare le condizioni dell'accordo o dell'autorizzazione. Nel provv. 16.1.2025 (docweb 10112287) il Garante ha sanzionato un autotrasportatore il cui sistema se ne discostava (tracciamento continuo anche durante le pause, 180 giorni di conservazione, informativa inadeguata).

## 4. Necessità e proporzionalità
| Principio | Come è attuato | Valutazione del Titolare |
| --- | --- | --- |
| Minimizzazione | solo durante il viaggio; pause; nessuna velocità | [___] |
| Frequenza | [___] s. Nel docweb 9023246 il Garante ha ritenuto sproporzionati 120 s con 365 giorni di conservazione. Se si scelgono meno di 300 s, motivare per iscritto. | [___] |
| Precisione | coordinate a circa 11 m (4 decimali) | [___] |
| Conservazione | [___] giorni, cancellazione automatica | [___] |
| Alternative valutate | [es. solo stato delle fermate, senza GPS] | [___] |
| Trasparenza | informativa art. 13 prima dell'attivazione; nell'app l'autista vede se il tracciamento è attivo e le regole applicate | [___] |

## 5. Rischi e misure
| Rischio | Misura in Rotta | Misura del Titolare | Residuo |
| --- | --- | --- | --- |
| Controllo continuo o fuori servizio | sessione solo dall'app; pause; chiusura automatica; rifiuto dei campioni fuori sessione | regole sulle pause e sull'orario | [B/M/A] |
| Uso per finalità ulteriori | nessuna velocità; audit | policy interna [___] | [ ] |
| Accesso interno non autorizzato | ruoli per la vista dal vivo; audit di ogni lettura e di ogni esportazione | verifica periodica dell'audit ogni [___] | [ ] |
| Accesso del fornitore | autorizzazione OWNER ≤72 h, sola lettura, posizioni escluse di default | concedere solo per ticket | [ ] |
| Conservazione eccessiva | 1–90 giorni per campione, cancellazione automatica | scelta motivata | [ ] |
| Divulgazione ai clienti | link senza posizione, nome né targa | — | [ ] |
| Furto del telefono | revoca del dispositivo; token di 15 min; rotazione del token di rinnovo | procedura di revoca | [ ] |
| Attacco esterno | separazione dei clienti, TOTP, argon2id, log senza coordinate, hosting UE | — | [ ] |
| Informativa inadeguata | modello di informativa; regole visibili nell'app | consegna documentata | [ ] |
| Trasferimento extra UE | nessuno; FCM (fase 2) senza posizione — questione aperta | verificare prima della fase 2 | [ ] |

## 6. Conclusione
Rischio residuo: [___] · Consultazione preventiva (art. 36): [sì/no] · Prossimo riesame: [data] · Firma del Titolare: [___]

Bozza — non costituisce consulenza legale; da rivedere con un avvocato.
