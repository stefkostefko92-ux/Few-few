import type { Block } from './document.js';
import { SAMPLING_SECONDS } from '../domain/tracking.js';

/** Чл. 12 на Приложение A — мерките по чл. 32 GDPR, както ги прилага кодът (SPEC, SECURITY.md). */
export function dpaMeasures(): Block[] {
  const b: Block[] = [];
  const h = (text: string) => b.push({ k: 'h2', text });
  const li = (lead: string, text: string) => b.push({ k: 'li', lead, text });

  h('12. Misure tecniche e organizzative (art. 32 GDPR)');
  li(
    'Separazione dei clienti:',
    'ogni richiesta è limitata all’azienda della sessione o del dispositivo; le risorse di altre aziende risultano inesistenti.',
  );
  li(
    'Accesso:',
    'password argon2id, minimo 12 caratteri; blocco dopo 5 tentativi errati (15 minuti, poi raddoppiato fino a 24 ore); limite di tentativi per indirizzo IP.',
  );
  li(
    'Verifica in due passaggi (TOTP):',
    'obbligatoria per titolare, amministratori, consulenti del lavoro e amministratori della piattaforma; codici non riutilizzabili; segreto cifrato AES-256-GCM.',
  );
  li(
    'Sessioni ufficio:',
    'cookie httpOnly, Secure, SameSite=Strict, 12 ore; chiuse al logout e al cambio password; il ruolo è riletto dal database a ogni richiesta.',
  );
  li(
    'Dispositivi:',
    'attivazione con QR monouso (15 minuti, conservato come hash); token di accesso di 15 minuti; token di rinnovo ruotato a ogni uso (il riuso disattiva il dispositivo); dispositivo revocabile.',
  );
  li(
    'File:',
    'solo immagini fino a 15 MB, ricodificate senza metadati (compresa la posizione EXIF) e cifrate AES-256-GCM con chiave per azienda.',
  );
  li(
    'Geolocalizzazione:',
    `posizioni accettate solo con profilo di conformità attivo (accordo sindacale o autorizzazione dell’Ispettorato registrati); sessione aperta e chiusa solo dall’app; pause; frequenza ${SAMPLING_SECONDS.min}–${SAMPLING_SECONDS.max} secondi, sotto 300 secondi solo con motivazione scritta registrata; conservazione 1–90 giorni con cancellazione automatica; velocità non accettata.`,
  );
  li(
    'Posizioni dal vivo e percorso del viaggio:',
    'nessun ruolo vede le posizioni finché il Titolare non lo sceglie; ogni lettura richiede un motivo scelto dall’elenco ammesso dal Titolare; percorso spento per impostazione predefinita, attivabile solo dal titolare dell’account con password e codice TOTP e con indicazione della clausola dell’accordo o dell’autorizzazione; linea interrotta nelle pause, tra due sessioni e dove mancano posizioni; ricostruzione su strada facoltativa, calcolata al momento della consultazione da un motore di percorsi sui server del Responsabile (indirizzo interno obbligatorio), non conservata, non esportata, non registrata nei log, indicata come stima; uso disciplinare indicato solo per le posizioni raccolte dopo che il Titolare lo ha dichiarato; non disponibile con il CCNL Logistica, Trasporto merci e Spedizione, che esclude l’uso disciplinare degli strumenti satellitari (impostazione predefinita).',
  );
  li(
    'Presenze:',
    'modulo spento per impostazione predefinita, attivabile solo dal titolare dell’account con password e codice TOTP, accettando la versione dell’accordo in vigore al momento dell’attivazione, e solo se l’informativa per gli autisti ha un contatto del Titolare per i diritti (altrimenti il modulo non accetta timbrature); timbrature senza posizione, separate dalla geolocalizzazione; timbrature e rettifiche non si modificano e non si cancellano prima della scadenza, salvo la cancellazione alla cessazione del Contratto (art. 10): una correzione è una nuova registrazione con motivo e l’annullamento resta registrato (il database rifiuta ogni altra modifica); le rettifiche, con il motivo, sono mostrate all’autista nell’app e nel foglio del mese, mentre il registro di audit non copia il motivo né i valori; timbrature solo per i dipendenti e solo dopo la presa visione dell’informativa del Titolare, che ha una versione: se il Titolare la modifica, l’autista la rivede prima del turno successivo; l’uso disciplinare delle presenze, se il Titolare lo sceglie, richiede l’informativa completa e vale solo per i dati raccolti dopo la sua attivazione, la cui data è registrata e mostrata all’autista; il mese chiuso è un’istantanea con impronta SHA-256 che il database non consente di modificare e una riapertura produce una nuova versione; il ruolo «Consulente del lavoro» richiede il codice TOTP e vede solo nomi, matricole e presenze, comprese le rettifiche con il motivo, la conferma o contestazione del mese e le ore presso altri datori (nessuna posizione, viaggio, cliente, messaggio o fattura); ogni lettura ed esportazione delle presenze è registrata; le segnalazioni sui limiti dell’orario sono indicative e non producono effetti automatici; il tipo di assenza e il protocollo del certificato sono cifrati AES-256-GCM con una chiave distinta da quella dei file e li vedono solo il titolare dell’account, gli amministratori, il consulente del lavoro e l’autista interessato; gli altri ruoli dell’ufficio vedono solo i giorni di assenza approvati, senza tipo, stato né origine; i file per le paghe con il tipo li scaricano solo gli stessi ruoli e ogni lettura del tipo nel servizio e nei file per le paghe è registrata per autista; le trasferte sono una proposta ricavata solo da città, CAP, paese e ora di chiusura delle fermate chiuse e dagli orari del turno, mai dalle posizioni, solo dal giorno dell’attivazione, senza calcolo fiscale né effetti automatici, e non sono usate a fini disciplinari; le vedono solo i ruoli dell’ufficio che leggono le presenze, il consulente del lavoro e l’autista interessato, mai con le singole fermate o i loro orari, e ogni lettura è registrata per autista; le rettifiche delle trasferte, con il motivo, seguono le regole delle rettifiche delle presenze e l’autista le vede nel foglio del mese; l’esportazione completa dei dati, riservata al titolare dell’account, è registrata come tale.',
  );
  li(
    'Carte carburante e pedaggi:',
    'funzione spenta per impostazione predefinita, attivabile solo dal titolare dell’account con password e codice TOTP; importazione, consultazione e annullamento solo per i ruoli dal responsabile in su; nessuna vista per autista; della carta si salvano solo le ultime 4 cifre e il numero completo non è scritto nei log; le colonne sull’autista non si importano; il registro di audit annota importazioni e annullamenti senza importi né numeri di carta; cancellazione automatica alla scadenza.',
  );
  li(
    'Arrivi stimati:',
    'funzione spenta per impostazione predefinita, attivabile solo dal titolare dell’account con password e codice TOTP, accettando la versione dell’accordo in vigore al momento dell’attivazione; i due usi si attivano poi nelle regole della geolocalizzazione, sempre dal titolare dell’account con password e codice TOTP e con l’indicazione della clausola dell’accordo o dell’autorizzazione; l’arrivo nei pressi della fermata richiede almeno un ruolo che vede le posizioni; la consultazione dell’arrivo nei pressi della fermata non richiede la scelta di un motivo e non è registrata nel registro di audit; solo posizioni già accettate dalle regole della geolocalizzazione, nessuna posizione in più né più frequente; la stima usa solo una posizione recente (al più tre volte l’intervallo di rilevazione) e il cliente la vede solo se calcolata negli ultimi 30 minuti; i dati ricavati sono in una tabella separata, che la sincronizzazione dell’app e i webhook non leggono; il motore di percorsi è raggiungibile solo dalla rete interna; cancellazione automatica.',
  );
  li(
    'Telematica del veicolo:',
    'funzione spenta per impostazione predefinita, attivabile solo dal titolare dell’account con password e codice TOTP, accettando la versione dell’accordo in vigore al momento dell’attivazione; la lettura si attiva poi nelle regole della geolocalizzazione, sempre dal titolare dell’account con password e codice TOTP e con l’indicazione della clausola dell’accordo o dell’autorizzazione; le credenziali del fornitore le inserisce solo il titolare dell’account con password e codice TOTP e le rimuove solo lui, senza password né codice; sono verificate con una lettura dell’elenco dei dispositivi prima del salvataggio, cifrate AES-256-GCM e legate all’azienda, e non sono mai mostrate, esportate né scritte nei log; il servizio contatta solo gli indirizzi HTTPS del fornitore fissati nel codice (per Geotab anche il server del dominio geotab.com indicato da Geotab), senza seguire reindirizzamenti, con un tempo massimo di 10 secondi e risposte fino a 5 MB, e fa solo operazioni di lettura (per Webfleet il rapporto sulle posizioni con le sole colonne di numero del dispositivo, coordinate, ora e stato; per Geotab l’accesso, l’elenco dei dispositivi e il loro stato); legge al più ogni due minuti, o secondo la frequenza delle regole della geolocalizzazione se più lunga, e solo se c’è almeno una sessione aperta senza pausa con un mezzo collegato; ogni posizione passa per le stesse regole delle posizioni del telefono; credenziali rifiutate sospendono la lettura finché il titolare non le salva di nuovo, per non bloccare l’account presso il fornitore; l’elenco dei dispositivi si legge su richiesta, al più ogni 15 secondi, e non è conservato; il registro di audit annota inserimento e rimozione delle credenziali (fornitore, account o database, utente) e i collegamenti dei mezzi, mai le credenziali.',
  );
  li(
    'API e webhook:',
    'funzione spenta per impostazione predefinita, attivabile solo dal titolare dell’account con password e codice TOTP, accettando la versione dell’accordo in vigore al momento dell’attivazione; creare una chiave o un indirizzo, cambiare un indirizzo e generare un nuovo segreto di firma richiedono il titolare dell’account o un amministratore con password e codice TOTP, la revoca richiede lo stesso ruolo, senza password né codice; fino a 20 chiavi attive, una per ogni sistema (consigliato), con permessi limitati (lettura dei viaggi, invio delle commesse, prove di consegna), scadenza facoltativa entro 2 anni e revoca immediata; fino a 5 indirizzi di webhook; chiavi e indirizzi si possono limitare a un solo cliente, che riceve solo ciò che vede nel suo portale; la chiave è mostrata una sola volta e del segreto della chiave si conserva solo l’hash SHA-256; al massimo 120 richieste al minuto per chiave e, dopo 20 tentativi con una chiave non valida in 15 minuti, l’indirizzo IP è respinto fino alla fine della finestra; i log annotano percorso, esito e l’inizio dell’identificativo della chiave, mai la chiave né il contenuto; i webhook partono solo verso indirizzi HTTPS raggiungibili da internet, verificati a ogni invio, senza seguire reindirizzamenti; ogni invio è firmato (HMAC-SHA256) con un segreto cifrato AES-256-GCM; un indirizzo che fallisce 5 invii di seguito viene sospeso; il registro di audit annota creazione, modifica, revoca ed eliminazione senza segreti, ogni prova di consegna scaricata e ogni commessa ricevuta con l’identificativo della chiave e la sospensione automatica di un indirizzo; disattivando la funzione le chiavi smettono subito di funzionare e gli invii in coda sono annullati.',
  );
  li(
    'Fatture elettroniche SdI:',
    'funzione spenta per impostazione predefinita, attivabile solo dal titolare dell’account con password e codice TOTP, accettando la versione dell’accordo in vigore al momento dell’attivazione; la chiave del Provider SdI si inserisce solo dal titolare dell’account o da un amministratore con password e codice TOTP, la rimozione richiede lo stesso ruolo, senza password né codice; la chiave è verificata presso il Provider SdI prima del salvataggio, cifrata AES-256-GCM e legata all’azienda, e non è mai mostrata, esportata né scritta nei log; il servizio contatta solo l’indirizzo HTTPS del Provider SdI fissato nel codice, senza seguire reindirizzamenti, e usa la chiave solo per le operazioni dell’art. 4; invio e consultazione solo per i ruoli dal responsabile in su; il primo invio è il file della fattura emessa così com’è stato emesso, un nuovo invio, dopo uno scarto o un invio non riuscito, cambia solo il progressivo di invio e il nome del file (dopo lo scarto per file duplicato, codice 00404, il servizio non consente un nuovo invio), e ogni file inviato è conservato con l’impronta SHA-256; i file delle fatture ricevute non sono conservati e non sono accessibili con l’autorizzazione dell’art. 5.1; i log annotano solo identificativi e tipo di errore, mai il file né la chiave; il registro di audit annota inserimento e rimozione della chiave (tipo e ultimi 4 caratteri), ogni invio e ogni file ricevuto scaricato; disattivando la funzione o rimuovendo la chiave gli invii in attesa sono annullati.',
  );
  li(
    'Commesse da documenti:',
    'funzione spenta per impostazione predefinita, attivabile solo dal titolare dell’account con password e codice TOTP, accettando la versione dell’accordo in vigore al momento dell’attivazione; uso solo per i ruoli dal dispatcher in su; un PDF fino a 10 MB o un testo fino a 20 000 caratteri per richiesta; al massimo 10 richieste ogni 10 minuti per utente e un limite giornaliero per azienda; il documento è inviato al modello come dato e non come istruzione, il modello non ha strumenti né accesso ad altri dati del servizio, e la sua risposta deve rispettare uno schema ed è verificata prima di essere mostrata; la bozza è indicata nel servizio come proposta dell’IA, le osservazioni del modello sono mostrate solo come testo e nulla è salvato finché un utente non controlla e salva la commessa, che resta indicata come «Da bozza IA»; documento e bozza non sono conservati dal servizio né scritti nei suoi log, e il registro di audit annota ogni richiesta senza contenuto; la cache dei dati del progetto Google è disattivata e la registrazione di richieste e risposte non è attivata, con verifica a ogni modifica della configurazione e almeno ogni tre mesi; l’account di servizio ha solo il ruolo «Vertex AI User»; documento e bozza viaggiano solo verso l’indirizzo HTTPS della multi-regione UE di Vertex AI fissato nel codice; la chiave dell’account di servizio di Google è inserita solo dall’amministratore della piattaforma con password e codice TOTP, è cifrata AES-256-GCM e non è mai mostrata, esportata né scritta nei log.',
  );
  li(
    'Incassi e subvettori:',
    'solo per i ruoli dal responsabile in su; il registro di audit annota le operazioni senza importi né note; le segnalazioni sono indicative e non producono effetti automatici.',
  );
  li(
    'Audit:',
    'il registro accetta solo aggiunte (modifiche e cancellazioni rifiutate dal database); ogni lettura delle posizioni dal vivo e dello storico è registrata con il motivo, ogni esportazione con data e autore.',
  );
  li('Log dell’applicazione:', 'mai coordinate, email, token o valori di input non validi.');
  li(
    'Rete:',
    'HTTPS con HSTS, Content-Security-Policy, nosniff; le pagine del servizio (area riservata, portale e collegamenti per i clienti) non sono indicizzate.',
  );
  li(
    'Hosting e backup:',
    'UE (Germania); backup notturno di database e file cifrato (GPG AES-256) con chiave separata, conservato 14 giorni.',
  );
  li('Notifiche push:', 'disattivate per impostazione predefinita; se attive, senza contenuto.');
  li(
    'Sviluppo:',
    'elenco dei componenti (SBOM CycloneDX), controllo delle dipendenze vulnerabili e ricerca di segreti a ogni modifica; procedura di risposta agli incidenti con l’avviso dell’art. 8.',
  );
  return b;
}
