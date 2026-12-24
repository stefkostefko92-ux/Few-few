# DPIA (art. 35 GDPR) — Geolocalizzazione degli autisti con Rotta — BOZZA

Titolare: [ragione sociale] · Versione [__] del [data] · DPO consultato: [sì/no] · Rappresentanti dei lavoratori sentiti: [sì/no — art. 35, par. 9]
Carbon Stealth VCC (Responsabile) fornisce la descrizione tecnica; valutazione e decisione spettano al Titolare.

## 1. Perché la DPIA
Monitoraggio sistematico di lavoratori (interessati in posizione di squilibrio) tramite dati di posizione. Nel provv. 28.6.2018 (docweb 9023246) il Garante ha prescritto alla società interessata una valutazione d'impatto per un eventuale nuovo sistema di localizzazione; nel provv. 28.5.2026 (docweb 10259916) ha ritenuto violato l'art. 35 finché la valutazione non era stata predisposta. [Verificare anche l'elenco del Garante dei trattamenti soggetti a DPIA]

## 2. Descrizione del trattamento
- **Finalità:** [es. organizzazione dei viaggi, sicurezza dell'autista, tutela del carico — da indicare]
- **Fonte:** app Android dell'autista su dispositivo [aziendale/personale].
- **Quando:** solo tra «Inizia viaggio» e «Fine», premuti dall'autista. L'ufficio non può avviare il tracciamento. La sessione si chiude da sola dopo [14] ore. Durante le pause («Pausa») nessuna posizione viene accettata.
- **Dati:** latitudine/longitudine (4 decimali, circa 11 m), precisione arrotondata a 10 m, ora di rilevazione e di ricezione, viaggio, autista, pause. Nessuna velocità.
- **Frequenza:** un campione ogni [___] s (consentiti 120–900; predefinito 300; sotto 300 solo con motivazione scritta registrata nel sistema).
- **Conservazione:** [___] giorni (1–90; predefinito 30), poi cancellazione automatica; un'estensione del periodo non vale per i dati già raccolti.
- **Chi vede:** posizione dal vivo — ruoli [___] tra OWNER, ADMIN, MANAGER, DISPATCHER (nei nuovi profili nessuno, finché l'OWNER non li sceglie); storico — [ruoli]; il ruolo VIEWER non vede posizioni; con la funzione «Arrivi stimati» tutti i ruoli che vedono i viaggi del giorno, VIEWER compreso, vedono l'orario stimato arrotondato (mai la posizione); il Responsabile vede le posizioni solo con autorizzazione dell'OWNER che le includa espressamente.
- **Percorso del viaggio (dal 2026-12):** spento per impostazione predefinita. Lo attiva solo l'OWNER, con password e codice TOTP, indicando la clausola dell'accordo o dell'autorizzazione che lo prevede: [___]. La linea unisce i campioni e si interrompe nelle pause, tra due sessioni e quando manca più di 2 × frequenza + 120 s.
- **Ricostruzione su strada:** facoltativa, solo con il percorso attivo: [sì/no]. Calcolata al momento della consultazione con un motore di percorsi (OSRM) installato sui server del Responsabile nella rete interna; il sistema rifiuta un indirizzo pubblico. Non viene conservata né esportata e non compare nei log. Un tratto non plausibile (oltre 140 km/h di media o più lungo di 2 × la linea retta + 1,5 km) resta una linea retta. Etichetta: «stima, non misurato»; i km stimati non sono per stipendi o fatture.
- **Motivi di consultazione:** l'OWNER sceglie quelli ammessi dall'accordo tra organizzazione del servizio, sicurezza dell'autista, tutela del mezzo e del carico, reclamo di un cliente: [___]. Ogni lettura delle posizioni dal vivo o del percorso richiede uno di questi motivi e lo registra nell'audit; senza motivi ammessi nessuno legge le posizioni. Nei nuovi profili nessun ruolo vede le posizioni finché l'OWNER non lo sceglie.
- **Clienti finali:** il link di tracciamento mostra solo lo stato e l'orario d'arrivo arrotondato a 15 min, solo prima della consegna; mai coordinate, nome dell'autista o targa; scade 24 ore dopo l'ultima consegna; revocabile.
- **Arrivo stimato e arrivo vicino alla fermata (funzione «Arrivi stimati», dal 2026-12):** spenti per impostazione predefinita. La funzione si attiva accettando la versione dell'accordo che la descrive; i due usi li attiva poi l'OWNER, con password e codice TOTP, indicando la clausola dell'accordo o dell'autorizzazione che li prevede: arrivo stimato [sì/no], arrivo vicino alla fermata [sì/no, raggio ___ m, 100–1000]. Solo dalle posizioni già accettate (stessa frequenza); la stima usa l'ultima posizione recente (al più 3 volte l'intervallo) e il motore di percorsi interno. Al cliente solo l'orario arrotondato per eccesso a 15 min e solo se la stima ha meno di 30 min; nel link anche l'indicazione «in ritardo» se l'orario supera la fine della finestra; lo stesso orario arrotondato va al portale clienti e ai sistemi collegati con una chiave API. L'arrivo vicino alla fermata solo ai ruoli che vedono le posizioni, senza motivo né registrazione nell'audit. Non entrano nelle presenze, nelle trasferte, nelle segnalazioni né nei webhook; non cambiano lo stato delle fermate. Si cancellano entro un'ora dalla chiusura della fermata o del viaggio e, al più tardi, con la posizione; alla disattivazione, subito.
- **Posizioni dal dispositivo del camion (funzione «Telematica del veicolo», dal 2026-12):** spenta per impostazione predefinita. La funzione si attiva accettando la versione dell'accordo che la descrive; l'OWNER salva con password e codice TOTP le credenziali di un utente del fornitore di telematica ([Webfleet / Geotab]), preferibilmente di sola lettura, e attiva la lettura nel profilo, indicando la clausola dell'accordo o dell'autorizzazione che la prevede: [___]. Rotta legge solo mentre l'autista ha aperto la sessione del viaggio nell'app e non è in pausa, solo per il mezzo del viaggio collegato al dispositivo, al più ogni 2 minuti o alla frequenza del profilo se più lunga. Interroga il fornitore solo se almeno una sessione è aperta; la risposta può comprendere tutti i dispositivi dell'account e, con Geotab, altri dati sullo stato del mezzo (per esempio velocità e conducente): Rotta ne usa solo numero del dispositivo, coordinate, ora e, per Webfleet, l'indicatore di qualità della posizione (solo per scartare i dati non validi), e scarta il resto, comprese le posizioni dei dispositivi senza sessione, senza salvarlo né scriverlo nei log. Le posizioni accettate seguono le stesse regole di quelle del telefono e portano la fonte. Rotta non scrive nulla nel sistema del fornitore. Il fornitore tratta i dati del dispositivo secondo il contratto con il Titolare, anche fuori dalle sessioni: [riferimento alla DPIA o alla valutazione del sistema telematico ___].
- **Hosting:** UE (Germania). Nessun trasferimento extra SEE da parte di Rotta, salvo il token push dell'app e un segnale senza contenuto se le notifiche push sono attive (Google Firebase Cloud Messaging, EU-US Data Privacy Framework) e i sistemi collegati con la funzione «API e webhook», che sceglie il Titolare: [quali e dove — ___].

## 3. Liceità
- **Art. 4, c. 1, L. 300/1970:** secondo la circolare INL n. 2/2016 il GPS sul veicolo, di regola, non è uno strumento di lavoro, quindi serve un accordo sindacale o un'autorizzazione INL. Rotta non accetta posizioni senza un profilo di conformità attivo (tipo, numero, data, documento).
  Estremi: [accordo RSA/RSU o autorizzazione INL n. ___ del ___].
- **Base giuridica GDPR:** [art. 6(1)(c) con art. 88 GDPR e art. 114 D.Lgs. 196/2003, oppure art. 6(1)(f) con bilanciamento — da verificare con il legale]. Il consenso del lavoratore, di regola, non è una base idonea.
- **Art. 4, c. 3:** uso dei dati per fini connessi al rapporto di lavoro: [sì/no, a quali condizioni]. In Rotta l'OWNER lo dichiara con un'impostazione apposita, che deve corrispondere all'informativa: senza di essa il percorso porta la scritta «Non utilizzabile a fini disciplinari»; con essa, «come prova valgono solo i punti rilevati, non la ricostruzione». Rotta registra la data della dichiarazione e la applica solo alle posizioni raccolte dopo: un viaggio con posizioni precedenti porta la scritta «Non utilizzabile a fini disciplinari». Nel provv. 28.5.2026 (docweb 10259916) il Garante ha ritenuto illecito l'uso a fini disciplinari di dati di geolocalizzazione la cui raccolta non era conforme (art. 5(1)(b) GDPR): l'uso disciplinare non è illecito in sé, ma presuppone una raccolta lecita e un'informativa adeguata data prima.
- **Percorso e ricostruzione:** nel docweb 9023246 il Garante ha valutato il trattamento nel suo insieme (rilevazione ogni 60 s e trasmissione ogni 120 s, 365 giorni, ricostruzione su mappa dei percorsi); nel docweb 10259916 ha ritenuto sproporzionata una rilevazione ogni 60 s che permetteva di ricostruire gli spostamenti in modo sostanzialmente continuativo, osservando che l'accordo sindacale è necessario ma non sempre sufficiente. Rotta non aumenta la frequenza per il percorso; la valutazione della proporzionalità del percorso con la frequenza scelta spetta al Titolare: [___].
- **Coerenza:** la configurazione di Rotta deve rispettare le condizioni dell'accordo o dell'autorizzazione. Nel provv. 16.1.2025 (docweb 10112287) il Garante ha sanzionato un autotrasportatore il cui sistema se ne discostava (tracciamento continuo anche durante le pause, 180 giorni di conservazione, informativa inadeguata).

## 4. Necessità e proporzionalità
| Principio | Come è attuato | Valutazione del Titolare |
| --- | --- | --- |
| Minimizzazione | solo durante il viaggio; pause; nessuna velocità | [___] |
| Frequenza | [___] s. Nel docweb 9023246 il Garante ha ritenuto sproporzionata la rilevazione ogni 60 s (trasmessa ogni 120 s) con 365 giorni di conservazione. Se si scelgono meno di 300 s, motivare per iscritto. | [___] |
| Precisione | coordinate a circa 11 m (4 decimali) | [___] |
| Esattezza (art. 5(1)(d)) | la ricostruzione su strada è etichettata come stima; i tratti non plausibili restano rette; la linea si interrompe nelle pause e nei vuoti | [___] |
| Limitazione della finalità | motivo obbligatorio a ogni lettura, scelto tra quelli ammessi, registrato nell'audit | [___] |
| Privacy by default (art. 25) | percorso e ricostruzione spenti; nessun ruolo vede le posizioni nei nuovi profili | [___] |
| Tempo reale | posizione dal vivo solo per i ruoli e i motivi scelti. Nel docweb 3474069 il Garante l'ha ammessa per specifiche esigenze; nel docweb 10259916 ha raccomandato l'accesso solo quando strettamente necessario. Valutare se escludere «organizzazione del servizio» dai motivi per il tempo reale. | [motivazione del Titolare: ___] |
| Pseudonimizzazione (art. 25(1)) | oggi la mappa mostra il nome dell'autista e la targa | [valutare: per alcuni motivi, es. tutela del mezzo, basta il mezzo senza il nome — ___] |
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
| Percorso usato come misura esatta o come prova | etichetta «stima»; km non per stipendi o fatture; scritta sull'uso disciplinare secondo l'impostazione | istruzioni al personale [___] | [ ] |
| Controllo sostanzialmente continuo tramite il percorso | percorso spento per default; clausola obbligatoria; stessa frequenza; interruzioni nelle pause e nei vuoti; nessun avviso di deviazione né punteggio | valutazione della frequenza [___] | [ ] |
| Consultazione senza necessità | motivo obbligatorio dall'elenco ammesso, registrato nell'audit | verifica periodica dei motivi nell'audit [___] | [ ] |
| Coordinate a terzi tramite il calcolo dei percorsi | solo motore interno; indirizzo pubblico rifiutato all'avvio e nel pannello | — | [ ] |
| Divulgazione ai clienti | link senza posizione, nome né targa | — | [ ] |
| Arrivo stimato o arrivo in zona usati per valutare l'autista (es. tempi tra le fermate) | non entrano in presenze, trasferte, segnalazioni né webhook; nessun avviso automatico; scritta «indicativo»; cancellazione entro un'ora dalla chiusura della fermata | istruzioni al personale [___]; clausola dell'accordo [___] | [ ] |
| Arrivo in zona consultato senza motivo | solo i ruoli che vedono le posizioni; scritta «indicativo»; a differenza delle posizioni, nessun motivo e nessuna registrazione nell'audit | [valutare con il legale se chiedere un motivo e l'audit anche qui — ___] | [ ] |
| Inferenza della posizione dall'orario stimato al cliente | solo orario arrotondato per eccesso a 15 min e solo con stima recente; nessuna fonte né arrivo in zona | — | [ ] |
| Lettura dal camion fuori dalla sessione | lettura solo con sessione aperta senza pausa e mezzo collegato; campioni fuori sessione scartati senza salvarli; stesse regole di frequenza e durata delle posizioni del telefono; fonte visibile all'autista e nella cronologia | collegamento corretto tra mezzi e dispositivi; clausola dell'accordo [___] | [ ] |
| Credenziali del fornitore di telematica esposte | inserite solo dall'OWNER con password e TOTP; cifrate (AES-256-GCM) e legate all'azienda; mai mostrate, esportate o scritte nei log; cancellate alla disattivazione; credenziali rifiutate sospendono la lettura | utente dedicato di sola lettura presso il fornitore [___] | [ ] |
| Furto del telefono | revoca del dispositivo; token di 15 min; rotazione del token di rinnovo | procedura di revoca | [ ] |
| Attacco esterno | separazione dei clienti, TOTP, argon2id, log senza coordinate, hosting UE | — | [ ] |
| Informativa inadeguata | modello di informativa; regole visibili nell'app | consegna documentata | [ ] |
| Trasferimento extra UE | nessuno; FCM (fase 2) senza posizione — questione aperta | verificare prima della fase 2 | [ ] |

## 6. Conclusione
Rischio residuo: [___] · Consultazione preventiva (art. 36): [sì/no] · Prossimo riesame: [data] · Firma del Titolare: [___]

Bozza — non costituisce consulenza legale; da rivedere con un avvocato.
