# Accordo sul trattamento dei dati personali (art. 28 GDPR) — Rotta

**Tra** [ragione sociale del cliente], sede [indirizzo], P.IVA [___] (il «Titolare»)
**e** Carbon Stealth VCC, sede [indirizzo, Bulgaria], n. di registro [___] (il «Responsabile»).
Allegato al contratto di servizio Rotta del [data] (il «Contratto»).

## 1. Oggetto e durata
1.1 Il Responsabile tratta dati personali per conto del Titolare solo per fornire Rotta (TMS in cloud e app Android per autisti), come descritto nel Contratto.
1.2 L'accordo dura quanto il Contratto, più il tempo necessario per la restituzione e la cancellazione (art. 10).

## 2. Natura e finalità
Conservazione, organizzazione, consultazione, trasmissione, esportazione e cancellazione di dati per: pianificazione ed esecuzione dei viaggi; prove di consegna (POD); geolocalizzazione degli autisti durante il viaggio, se attivata dal Titolare; gestione degli accessi; assistenza tecnica.

## 3. Interessati e categorie di dati
| Interessati | Dati |
| --- | --- |
| Autisti | nome, cognome, telefono, lingua dell'app; dispositivo (etichetta, token push, ultimo collegamento); viaggi e fermate assegnati, esiti e note; importi in contrassegno incassati; sessioni di tracciamento, pause, posizioni (lat/long, precisione arrotondata a 10 m). La velocità non viene raccolta. |
| Personale del Titolare (utenti ufficio) | nome, email, hash della password, segreto TOTP cifrato, ruolo, tentativi di accesso, indirizzo IP per la limitazione dei tentativi [da verificare], registro di audit |
| Clienti finali, mittenti, destinatari | nome/ragione sociale, P.IVA, email, telefono, indirizzo; nomi di mittente e destinatario; firma di ricezione (immagine); foto e scansioni di documenti |

Il servizio non richiede categorie particolari di dati (art. 9) né dati giudiziari (art. 10). Il Titolare si impegna a non caricarli [salvo: ___].

## 4. Obblighi del Responsabile (art. 28, par. 3)
a) trattare i dati solo su istruzione documentata del Titolare (il Contratto, il presente accordo e le configurazioni impostate nel servizio), anche per i trasferimenti, e informare il Titolare se un'istruzione appare in violazione della normativa;
b) garantire che le persone autorizzate siano vincolate alla riservatezza;
c) adottare le misure dell'art. 32 indicate nell'Allegato A;
d) ricorrere a sub-responsabili solo alle condizioni dell'art. 6;
e) assistere il Titolare nelle richieste degli interessati: il servizio offre consultazione ed esportazione; le richieste ricevute direttamente sono inoltrate al Titolare entro [5] giorni lavorativi, senza rispondere nel merito;
f) assistere il Titolare negli obblighi degli artt. 32–36 (sicurezza, violazioni, DPIA, consultazione preventiva) fornendo la descrizione tecnica e la bozza di DPIA sulla geolocalizzazione;
g) al termine, restituire e cancellare i dati come da art. 10;
h) mettere a disposizione le informazioni necessarie e consentire audit con preavviso di [30] giorni, al massimo [una volta l'anno] salvo violazione; costi: [___].

Il Responsabile tiene il registro dell'art. 30, par. 2.

## 5. Accesso del personale del Responsabile
Il personale del Responsabile accede ai dati del Titolare solo con un'autorizzazione concessa dall'OWNER all'interno del servizio: durata massima 72 ore, sola lettura, revocabile; posizioni e file esclusi salvo inclusione espressa. Senza autorizzazione il sistema nega l'accesso. [Interventi d'emergenza sull'infrastruttura: da definire]

## 6. Sub-responsabili
Il Titolare dà un'autorizzazione generale per i sub-responsabili elencati. Le modifiche sono comunicate con [30] giorni di preavviso; il Titolare può opporsi per motivi ragionevoli. A ogni sub-responsabile si impongono gli stessi obblighi (art. 28, par. 4).

| Sub-responsabile | Attività | Luogo | Stato |
| --- | --- | --- | --- |
| netcup GmbH [sede da verificare] | hosting di server e database | UE (Germania) | in uso |
| Google — Firebase Cloud Messaging [entità contrattuale da verificare] | notifiche push: token push e testo della notifica, nessuna posizione | [da verificare] | fase 2, non attivo — art. 7 |

## 7. Trasferimenti extra SEE
I dati del servizio non sono trasferiti fuori dal SEE (hosting in Germania).
**Questione aperta (FCM):** prima dell'attivazione il Responsabile verifica l'entità contrattuale, il luogo del trattamento e la certificazione EU-US Data Privacy Framework del destinatario oppure SCC con valutazione d'impatto del trasferimento. Riduce il contenuto delle notifiche al minimo (niente nomi, indirizzi o posizioni) e informa il Titolare ai sensi dell'art. 6. Fino ad allora FCM non viene attivato.

## 8. Violazioni dei dati personali
Il Responsabile informa il Titolare senza ingiustificato ritardo e comunque entro 48 ore da quando ne viene a conoscenza, all'indirizzo [email/PEC]. Fornisce le informazioni dell'art. 33, par. 3, anche in più fasi, e collabora alle notifiche al Garante (art. 33) e agli interessati (art. 34), che restano a carico del Titolare.

## 9. DPIA e diritti degli interessati
Il Responsabile fornisce la descrizione tecnica del trattamento, le misure dell'Allegato A e la bozza di DPIA sulla geolocalizzazione. Valutazione e decisione spettano al Titolare.

## 10. Restituzione e cancellazione
10.1 Prima della cessazione l'OWNER può generare l'esportazione completa (archivio `.tar.gz` con JSON e file decifrati; scaricabile con token monouso valido 24 ore).
10.2 L'OWNER richiede la cessazione nel servizio; dopo 60 giorni (fino a 30 di transizione verso un altro fornitore e almeno 30 per il recupero dei dati, art. 25, par. 2, Reg. (UE) 2023/2854) il sistema cancella tutti i dati del Titolare, compresi il registro di audit, i file e gli account degli utenti ufficio non collegati ad altre aziende, e conserva solo un verbale di cancellazione senza dati personali. I backup cifrati scadono entro 14 giorni dalla cancellazione. Restano salvi gli obblighi di conservazione previsti dal diritto dell'UE o nazionale.
10.3 Su richiesta, il Responsabile conferma per iscritto l'avvenuta cancellazione.

## 11. Disposizioni finali
Responsabilità: art. 82 GDPR e Contratto. In materia di protezione dei dati prevale il presente accordo. Legge applicabile e foro: come nelle Condizioni di abbonamento, art. 10 (legge bulgara; foro esclusivo di Sofia, Bulgaria).

---
### Allegato A — Misure tecniche e organizzative (art. 32)
- **Separazione dei clienti:** ogni richiesta è limitata all'azienda della sessione o del dispositivo; le risorse di altre aziende risultano inesistenti (404).
- **Accesso:** password argon2id (64 MiB, t=3), minimo 12 caratteri; blocco dopo 5 tentativi errati (15 min, poi raddoppiato fino a 24 h); limite per IP.
- **TOTP** obbligatorio per OWNER, ADMIN e amministratori della piattaforma; codici non riutilizzabili; segreto TOTP cifrato AES-256-GCM.
- **Sessioni ufficio:** cookie httpOnly, Secure, SameSite=Strict, 12 ore; chiuse al logout e al cambio password; il ruolo viene riletto dal database a ogni richiesta.
- **Dispositivi:** attivazione con QR (128 bit, 15 min, monouso, conservato come hash); token di accesso 15 min; token di rinnovo a 30 giorni ruotato a ogni uso (il riuso disattiva il dispositivo); il dispositivo è revocabile.
- **File:** solo JPEG/PNG/WebP fino a 15 MB e 50 MP; ricodifica con rimozione di tutti i metadati, compresa la posizione EXIF; cifratura AES-256-GCM con chiave per azienda (HKDF-SHA256).
- **Geolocalizzazione:** posizioni accettate solo con profilo di conformità attivo (accordo sindacale o autorizzazione INL registrati); sessione aperta e chiusa solo dall'app; pause; frequenza 60–900 s; conservazione 1–90 giorni con cancellazione automatica per campione; vista dal vivo solo per i ruoli scelti; velocità non accettata.
- **Audit:** il registro accetta solo aggiunte (modifiche e cancellazioni rifiutate dal database); ogni lettura dello storico posizioni e ogni esportazione vengono registrate per autista.
- **Log:** mai coordinate, email, token o valori di input non validi.
- **Web:** HSTS, CSP, nosniff; noindex.
- **Hosting:** UE (Germania).
- **Backup:** ogni notte, database e file cifrati (GPG AES-256), chiave separata sul server, conservati 14 giorni.
- **Notifiche push:** disattivate per impostazione predefinita; se attivate, prive di contenuto (solo segnale di sincronizzazione).
- [Da completare: cifratura dei dischi del server; gestione delle vulnerabilità (CRA); formazione e riservatezza del personale; piano di risposta agli incidenti.]

Bozza — non costituisce consulenza legale; da rivedere con un avvocato.
