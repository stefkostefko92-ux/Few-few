import type { Block, Ctx } from './document.js';
import { dpaMeasures } from './dpa-measures.js';
import { ERROR_LOG_DAYS, SDI_INBOX_MONTHS } from './retention.js';
import { SUPPLIER } from './supplier.js';

/**
 * Приложение A — договорът по чл. 28 GDPR (SPEC инв. 67): Клиентът е администратор, Carbon Stealth — обработващ.
 * Данните, срокове и мерките са тези на кода (SPEC, SECURITY.md); подизпълнителите — тези, които наистина ползваме.
 */
export function dpa(c: Ctx): Block[] {
  const b: Block[] = [];
  const h = (text: string) => b.push({ k: 'h2', text });
  const p = (lead: string, text: string) => b.push({ k: 'p', lead, text });
  const li = (lead: string, text: string) => b.push({ k: 'li', lead, text });
  const notice = c.party
    ? `all’email ${c.party.email}${c.party.pec ? ` e alla PEC ${c.party.pec}` : ''}`
    : 'all’email del titolare dell’account';

  h('1. Oggetto e durata');
  p(
    '1.1',
    'Il Fornitore (il «Responsabile») tratta dati personali per conto del Cliente (il «Titolare») solo per fornire Rotta, come descritto nel Contratto.',
  );
  p(
    '1.2',
    'L’accordo dura quanto il Contratto, più il tempo necessario per la restituzione e la cancellazione (art. 10).',
  );

  h('2. Natura e finalità');
  p(
    '',
    'Conservazione, organizzazione, consultazione, estrazione, trasmissione, esportazione e cancellazione di dati per: pianificazione ed esecuzione dei viaggi; prove di consegna e loro invio ai clienti del Titolare; comunicazione tra ufficio e autisti; controlli del mezzo prima della partenza; registro degli interventi di manutenzione su motrici e rimorchi (data, tipo, descrizione, officina, costo, chilometri, foto), anche a partire dal controllo del mezzo segnalato dall’autista, e loro imputazione al margine per mezzo; geolocalizzazione degli autisti durante il viaggio, compresa la visualizzazione del percorso del viaggio e la sua ricostruzione stimata su strada, se attivate dal Titolare; orario di arrivo stimato alle fermate e arrivo nei pressi di una fermata, ricavati dalle posizioni già accettate, se il Titolare attiva la funzione «Arrivi stimati»; lettura delle posizioni del camion dal dispositivo telematico del mezzo, tramite l’account del Titolare presso il suo fornitore di telematica, durante la sessione del viaggio aperta dall’autista, se il Titolare attiva la funzione «Telematica del veicolo»; scadenze di mezzi e autisti con promemoria; importazione dei file della carta del conducente e analisi indicativa dei tempi di guida; rilevazione dell’orario di lavoro degli autisti dipendenti per l’elaborazione delle paghe e la registrazione dell’orario dei lavoratori mobili, con segnalazioni indicative sui limiti dell’orario, se il Titolare attiva il modulo «Presenze», e, quando disponibili e attivate separatamente, delle loro assenze e trasferte; documenti di trasporto (lettera di vettura, CMR); fatture elettroniche e costi dei viaggi; interscambio dei pallet (pallet per fermata e resi; se il Titolare attiva la funzione «Buoni pallet», buoni pallet emessi e ricevuti, richieste di restituzione, pagamenti e valori di mercato inseriti dal Titolare, con promemoria indicativi delle scadenze); verifiche indicative del vettore per i trasporti di merci pericolose (ADR); costi dei mezzi da carte carburante e pedaggi, se il Titolare attiva la funzione «Carte carburante e pedaggi» (rifornimenti e transiti importati dai file degli emittenti, imputati al margine per mezzo con il consumo per 100 km, riscontrati con gli estratti dell’emittente, e una stima indicativa del rimborso dell’accisa sul gasolio, che non è una dichiarazione); incassi delle fatture e scadenzario dei crediti verso i clienti e dei debiti verso i subvettori, con la registrazione delle verifiche svolte dal Titolare sui subvettori (iscrizione all’Albo, regolarità retributiva, contributiva e assicurativa) e del consenso del committente alla subvezione, e relative segnalazioni indicative; trasmissione di viaggi, fermate, commesse e prove di consegna ai sistemi indicati dal Titolare (ad esempio il suo gestionale, il magazzino o il portale di un committente, con una chiave limitata a quel cliente), con l’elenco dei clienti, e ricezione delle commesse inviate da quei sistemi, con chiavi API e webhook, se il Titolare attiva la funzione «API e webhook»; invio allo SdI delle fatture elettroniche emesse dal Titolare, tramite il fornitore di servizi di fatturazione elettronica da lui scelto (il «Provider SdI», art. 4) e con la sua chiave, con la verifica dell’esito, e consultazione dell’elenco delle fatture ricevute dal Titolare e, su richiesta, del loro file, se il Titolare attiva la funzione «Fatture elettroniche SdI»; bozza di commessa ricavata con un’estrazione automatizzata da un modello di intelligenza artificiale a partire da un ordine (PDF o testo di un’email) caricato da un utente dell’ufficio, che la controlla e la salva, se il Titolare attiva la funzione «Commesse da documenti»; portale con cui i clienti del Titolare consultano le proprie spedizioni; gestione degli accessi; assistenza tecnica.',
  );

  h('3. Interessati e categorie di dati');
  li(
    'Autisti:',
    'nome, cognome, telefono, email dell’accesso, lingua dell’app; dispositivo (etichetta, token push, ultimo collegamento); viaggi e fermate assegnati, esiti, note, letture del contachilometri, controlli del mezzo e il loro collegamento all’intervento di manutenzione creato dall’ufficio, con le risposte negative riportate nella descrizione; importi in contrassegno incassati; messaggi con l’ufficio (cancellati dopo 90 giorni); sessioni di tracciamento, pause, posizioni (latitudine e longitudine). La velocità non viene raccolta. Se il Titolare li carica: numero della carta del conducente, attività registrate dalla carta (guida, lavoro, disponibilità, riposo) e file originale della carta, conservati 395 giorni; date di scadenza di patente, CQC, carta del conducente, ADR e visita medica (solo la data, mai l’esito). Se il Titolare attiva il modulo «Presenze»: matricola e tipo di rapporto; per i soli dipendenti, timbrature di inizio turno, pausa e fine turno (ora del telefono e ora di ricezione, senza posizione); rettifiche dell’ufficio con il motivo; ore di ogni giorno per voce (guida, altro lavoro, disponibilità, pausa, ordinarie, straordinarie, notturne, festive); segnalazioni indicative sui limiti dell’orario; presa visione dell’informativa del Titolare sulle presenze (versione e data); conferma o contestazione del mese (con il testo dell’autista), con le ore lavorate per altri datori, dichiarate dall’autista per settimana (art. 4, c. 4, D.Lgs. 234/2007); assenze (periodo, tipo con il codice della voce paga e, per malattia o infortunio, il solo numero di protocollo del certificato, mai la diagnosi); trasferte dei soli dipendenti, ricavate da città, CAP, paese e ora di chiusura delle fermate chiuse e dagli orari del turno, mai dalle posizioni, solo dal giorno dell’attivazione (per giorno: ore fuori sede e all’estero, paesi — solo per distinguere la diaria per l’Italia da quella per l’estero —, pernottamento, fascia, importo lordo proposto con la fonte, segnalazioni per il consulente; la qualifica di trasfertista e il parametro G1 indicati dal Titolare; rettifiche dell’ufficio con il motivo; la data della presa visione dell’informativa con le trasferte). Le assenze e le trasferte sono trattate solo da quando le relative funzioni sono disponibili nel servizio e il Titolare le attiva separatamente, accettando la versione dell’accordo in vigore al momento dell’attivazione; prima di allora il servizio non raccoglie questi dati. I dati delle presenze sono conservati fino a 5 anni dalla fine del mese a cui si riferiscono (per le assenze, dalla fine del mese del loro ultimo giorno), poi cancellati automaticamente; il registro di audit conserva gli estremi delle operazioni (chi, quando, su quale registrazione), senza motivi né valori, fino alla cancellazione dell’art. 10. Della presa visione dell’informativa resta l’ultima versione con la data finché dura il Contratto.',
  );
  li(
    'Personale del Titolare e soggetti da lui incaricati, compreso il consulente del lavoro (utenti ufficio):',
    'nome, email, hash della password, segreto TOTP cifrato, ruolo, tentativi di accesso, registro di audit; nome di chi emette o registra un buono pallet, conservato con il buono anche dopo la rimozione dell’utente e stampato sui buoni emessi; autore e ora delle verifiche ADR del viaggio.',
  );
  li(
    'Clienti finali, mittenti, destinatari:',
    'ragione sociale o nome, partita IVA, codice fiscale, codice destinatario o PEC, email, telefono, indirizzo; firma di ricezione (immagine); foto e scansioni di documenti; dati delle fatture emesse dal Titolare, con gli incassi registrati (data, importo, nota) e condizioni di pagamento; data dell’ultimo accesso al portale (l’indirizzo IP non è salvato con l’accesso).',
  );
  li(
    'Officine del Titolare:',
    'nome dell’officina indicato negli interventi di manutenzione, che può identificare una ditta individuale.',
  );
  li(
    'Subvettori del Titolare:',
    'ragione sociale o nome, partita IVA, numero di iscrizione all’Albo degli autotrasportatori, data dell’attestazione di regolarità indicata dal Titolare, attivo o no; costi dei viaggi affidati; fatture ricevute (numero, data, importo, scadenza, data di pagamento, nota); il subvettore può essere una ditta individuale.',
  );
  li(
    'Soggetti indicati nei buoni pallet (obbligato alla restituzione, beneficiario), anche diversi dai clienti, se il Titolare attiva la funzione «Buoni pallet»:',
    'denominazione o nome, partita IVA o codice fiscale, PEC o email; numero, data, tipo, quantità e qualità dei pallet, scadenza, resi, data della richiesta di restituzione, importo e data del pagamento, motivo dell’annullamento; possono essere ditte individuali. I buoni non si cancellano singolarmente (la numerazione dei buoni emessi è progressiva e senza salti): il Titolare può però rendere anonimi nel servizio i dati identificativi di un buono chiuso (denominazione o nome, partita IVA o codice fiscale, PEC o email, nome di chi l’ha registrato, motivo dell’annullamento), che conserva numero, stato e quantità. I buoni sono conservati fino alla cancellazione dell’art. 10, salvi gli obblighi di conservazione del Titolare. Se il Titolare disattiva la funzione, il servizio non registra nuovi buoni; quelli già registrati restano conservati come sopra e sono inclusi nell’esportazione completa. L’informativa a questi soggetti, se persone fisiche (artt. 13–14 GDPR), spetta al Titolare.',
  );
  li(
    'Autisti, indirettamente, tramite i rifornimenti e i transiti dei mezzi, se il Titolare attiva la funzione «Carte carburante e pedaggi»:',
    'per i rifornimenti: data e ora, targa, prodotto, litri, importo e IVA, paese, impianto, numero del documento e le sole ultime 4 cifre della carta; per i pedaggi: data e ora, targa, entrata, uscita, classe, importo e IVA; dati ricavati: costi e litri di gasolio per mezzo e periodo e consumo per 100 km, calcolato con i chilometri dei viaggi del periodo. Non hanno un campo per l’autista, ma l’ora e il luogo con l’assegnazione dei mezzi e, se la carta è assegnata a un autista, le ultime 4 cifre permettono al Titolare di risalire all’autista: sono dati personali degli autisti. Il servizio non importa le colonne sull’autista (nome, PIN o codice dell’autista, chilometri digitati al rifornimento), non mostra questi dati per autista e non li usa per valutare gli autisti. Il Titolare informa gli autisti di questo trattamento (artt. 13–14 GDPR); l’eventuale uso nei loro confronti è scelta del Titolare e, per i dipendenti, richiede anche l’adeguata informazione dell’art. 4, comma 3, L. 300/1970. Le transazioni sono conservate fino alla fine del quinto anno successivo a quello della transazione, poi cancellate automaticamente; l’annullamento di un’importazione le cancella prima. Non sostituiscono i documenti fiscali e contabili del Titolare (le fatture elettroniche dei fornitori), che il Titolare conserva per i termini di legge. Se il Titolare disattiva la funzione, il servizio non importa nuove transazioni e non le usa nel margine né nella stima; quelle già importate restano conservate come sopra, il Titolare può annullarne le importazioni e sono incluse nell’esportazione completa.',
  );
  li(
    'Autisti, tramite le posizioni accettate, se il Titolare attiva la funzione «Arrivi stimati»:',
    'per ogni fermata ancora da servire, l’orario di arrivo stimato con l’ora della posizione da cui è calcolato e l’ora della prima posizione entro il raggio scelto dal Titolare (da 100 a 1000 m) dalla fermata; la clausola dell’accordo o dell’autorizzazione indicata dal Titolare. Sono dati ricavati dalle posizioni e dati personali degli autisti. La stima è calcolata da un motore di percorsi sui server del Responsabile, a partire dall’ultima posizione recente. I clienti del Titolare (collegamento e portale) e i sistemi collegati con le chiavi API ricevono solo l’orario arrotondato per eccesso al quarto d’ora e, nel collegamento, l’indicazione che la fermata è in ritardo se l’orario stimato supera la fine della finestra prevista, mai la posizione, la fonte della stima né l’arrivo nei pressi della fermata; l’orario arrotondato lo vedono anche gli altri ruoli dell’ufficio che consultano i viaggi del giorno; l’arrivo nei pressi della fermata lo vedono solo i ruoli dell’ufficio che vedono le posizioni; i webhook non li trasmettono. Il servizio non li mostra all’autista nell’app, non li usa per valutare gli autisti, per le presenze, le trasferte o le segnalazioni, e non cambia con essi lo stato di fermate e viaggi. Si cancellano, entro un’ora, quando la fermata non è più da servire o il viaggio è concluso o annullato e comunque al più tardi alla scadenza della posizione da cui sono ricavati; se il Titolare disattiva la funzione o uno dei due usi, i dati relativi si cancellano subito. Finché sono conservati, sono inclusi nell’esportazione completa. Per gli autisti dipendenti questi usi delle posizioni richiedono la clausola dell’accordo o l’autorizzazione dell’art. 4, comma 1, L. 300/1970 che li preveda; l’informativa agli autisti (art. 13 GDPR), l’adeguata informazione dell’art. 4, comma 3, L. 300/1970 e, se ne ricorrono i presupposti, quella dell’art. 1-bis D.Lgs. 152/1997 spettano al Titolare.',
  );
  li(
    'Autisti, tramite il dispositivo telematico del mezzo, se il Titolare attiva la funzione «Telematica del veicolo»:',
    'posizioni del camion (latitudine e longitudine) con l’ora del dato, lette dall’account del Titolare presso il fornitore di telematica da lui scelto (Webfleet o Geotab), solo mentre l’autista ha aperto la sessione del viaggio nell’app e non è in pausa, e solo per il mezzo del viaggio che il Titolare ha collegato al suo dispositivo. Il servizio interroga il fornitore solo se almeno una sessione è aperta; la risposta del fornitore può comprendere tutti i dispositivi dell’account e, con Geotab, anche altri dati sullo stato del mezzo (ad esempio velocità e conducente): il servizio ne usa solo il numero del dispositivo, le coordinate, l’ora e, per Webfleet, l’indicatore di qualità della posizione, usato solo per scartare i dati non validi, e scarta tutto il resto, comprese le posizioni dei dispositivi senza una sessione aperta, senza salvarlo né scriverlo nei log. Le posizioni accettate sono trattate come le posizioni del telefono (stesse regole di frequenza e conservazione, stessi ruoli che le vedono, stessi usi per il percorso e gli arrivi stimati), sono indicate come provenienti dal camion, e l’autista vede nell’app che le posizioni possono provenire dal camion e da quale fornitore. Per collegare i mezzi l’ufficio può leggere su richiesta l’elenco dei dispositivi (numero, nome e targa), che non è conservato. Il servizio conserva il collegamento tra mezzo e dispositivo e, dell’account, il fornitore, l’account o il database, l’utente, le credenziali e la sessione del fornitore cifrate, lo stato dell’ultima lettura e chi ha salvato le credenziali. Se il Titolare disattiva la funzione, le credenziali del fornitore si cancellano subito e la lettura si spegne nelle regole della geolocalizzazione; le posizioni già accettate restano fino alla loro scadenza. Per gli autisti dipendenti la lettura richiede la clausola dell’accordo o l’autorizzazione dell’art. 4, comma 1, L. 300/1970 che la preveda, indicata dal Titolare; l’informativa agli autisti (art. 13 GDPR), l’adeguata informazione dell’art. 4, comma 3, L. 300/1970 e, se ne ricorrono i presupposti, quella dell’art. 1-bis D.Lgs. 152/1997 spettano al Titolare. Il servizio non usa queste posizioni per valutare gli autisti.',
  );
  li(
    'Dati trasmessi ai sistemi indicati dal Titolare, se il Titolare attiva la funzione «API e webhook»:',
    'con una chiave, nei limiti dei permessi scelti dal Titolare: viaggi e fermate (riferimento, data, stato, cliente, targa del mezzo, nome, indirizzo, CAP, città e paese della fermata, orari previsti e di chiusura, esito, orario di arrivo stimato); l’elenco dei clienti (nome e partita IVA); le commesse e il loro stato (cliente, date, prezzo, note, fermate); per le consegne concluse, il PDF della prova di consegna (nome e indirizzo del destinatario, esito, importi in contrassegno, note, colli, firma, foto e scansioni). Il PDF riporta anche la data del viaggio, il numero della fermata e l’ora della consegna; le note sono quelle scritte dall’autista alla chiusura della fermata. Con i webhook, solo identificativi, riferimento, data, tipo e ordine della fermata, stati, esiti e orari di viaggi e fermate. Una chiave o un indirizzo limitati a un cliente ricevono solo ciò che quel cliente vede nel suo portale: i viaggi che ha commissionato, con tutte le fermate, e degli altri viaggi solo le sue fermate, senza la targa e senza il cliente che li ha commissionati; nell’elenco dei clienti solo il proprio nome e la propria partita IVA; solo le sue commesse e le prove di consegna delle fermate che vede: le sue e tutte le consegne dei viaggi che ha commissionato, anche se il destinatario è un altro cliente. Non si trasmettono il nome dell’autista, le posizioni, le coordinate, né i prezzi e le note dei viaggi; la targa e gli orari, con l’assegnazione dei mezzi, permettono però al Titolare di risalire all’autista, e possono permetterlo anche a chi riceve i dati e conosce l’assegnazione dei mezzi: sono dati personali degli autisti, in particolare gli orari di chiusura delle fermate e gli eventi dei webhook, che segnalano quasi in tempo reale l’avanzamento del viaggio. Il servizio non li trasmette per autista e non ne ricava valutazioni sugli autisti. L’informativa agli autisti sui destinatari (artt. 13–14 GDPR) spetta al Titolare; l’eventuale uso nei confronti degli autisti dipendenti, anche nei sistemi collegati, è scelta del Titolare e richiede l’adeguata informazione dell’art. 4, comma 3, L. 300/1970 e, se i sistemi collegati sono sistemi decisionali o di monitoraggio integralmente automatizzati, quella dell’art. 1-bis D.Lgs. 152/1997. Il servizio conserva nome, permessi, cliente, scadenza, ultimo uso e revoca delle chiavi, con chi le ha create o revocate; gli indirizzi dei webhook con gli eventi scelti, il cliente, chi li ha creati e il segreto di firma cifrato; gli invii dei webhook (evento, contenuto inviato, esito e tipo di errore, mai la risposta del sistema che riceve), che si cancellano dopo 30 giorni. Le chiavi, anche revocate o scadute, restano nell’elenco fino alla cancellazione dell’art. 10; gli indirizzi dei webhook, con i loro invii, finché il Titolare non li elimina, al più tardi fino alla cancellazione dell’art. 10. Se il Titolare disattiva la funzione, le chiavi smettono subito di funzionare, i webhook non partono e gli invii in attesa sono annullati.',
  );
  li(
    'Clienti e fornitori del Titolare, tramite il Provider SdI, se il Titolare attiva la funzione «Fatture elettroniche SdI»:',
    `il file XML delle fatture emesse che il Titolare chiede di inviare (dati del Titolare e del cliente: denominazione o nome e cognome, partita IVA o codice fiscale, indirizzo, codice destinatario o PEC; righe e importi); per ogni invio, il file inviato con l’impronta SHA-256, il nome del file, gli identificativi del Provider SdI e dello SdI, lo stato e gli errori comunicati dallo SdI o dalla verifica (codice e descrizione). Delle fatture ricevute il servizio conserva solo i dati dell’elenco (denominazione e partita IVA del fornitore, numero e data dei documenti, nome del file, data di ricezione dallo SdI, identificativi del Provider SdI e dello SdI, ambiente di prova o di produzione) e la data e l’autore dell’ultimo scarico del file; il file della fattura ricevuta si scarica dal Provider SdI solo su richiesta e non è conservato. A ogni nuova chiave l’elenco comprende le fatture ricevute o aggiornate presso il Provider SdI nei 90 giorni precedenti. Se la chiave appartiene a un soggetto che gestisce più imprese, le voci intestate ad altre imprese sono scartate senza essere conservate. Clienti e fornitori possono essere ditte individuali o professionisti: sono dati personali. Della chiave, conservata cifrata e mai mostrata, si conservano il tipo (prova o produzione), gli ultimi 4 caratteri, chi l’ha inserita e quando. Gli invii seguono la fattura e sono conservati fino alla cancellazione dell’art. 10; i dati dell’elenco delle fatture ricevute si cancellano automaticamente ${SDI_INBOX_MONTHS} mesi dopo la data di ricezione dallo SdI o, se il Provider SdI non la indica, dopo la data in cui il servizio li ha letti. Il servizio non conserva le fatture ai fini fiscali (art. 7.4 del Contratto). L’informativa a clienti e fornitori persone fisiche (artt. 13–14 GDPR) spetta al Titolare. Se il Titolare disattiva la funzione o rimuove la chiave, il servizio non avvia nuovi invii né nuove letture e gli invii in attesa sono annullati; i dati già registrati restano conservati come sopra e sono inclusi nell’esportazione completa; della chiave rimossa restano solo il tipo e gli ultimi 4 caratteri, nel registro di audit.`,
  );
  li(
    'Clienti del Titolare, mittenti, destinatari, loro referenti e altre persone indicate negli ordini, tramite i documenti degli ordini, se il Titolare attiva la funzione «Commesse da documenti»:',
    'il documento caricato da un utente dell’ufficio (un PDF fino a 10 MB o il testo di un’email fino a 20 000 caratteri) con tutto ciò che contiene: di solito denominazione o nome e partita IVA del cliente, nomi e indirizzi dei luoghi di carico e consegna, date, orari, merce, colli, pesi, pallet, prezzo e note; se presenti nel documento, anche nomi, telefoni, email e firme di referenti. La bozza ricavata dal modello riporta solo i campi della commessa e le osservazioni del modello per l’ufficio. Il documento è inviato al sub-responsabile dell’art. 6, che restituisce la bozza; nel servizio documento e bozza restano solo nella memoria della richiesta: il servizio non li conserva, non li scrive nei log e non li include nell’esportazione. La commessa esiste solo se un utente la controlla e la salva, e da quel momento segue le regole delle commesse. La commessa salvata da una bozza conserva l’indicazione «Da bozza IA», visibile nell’elenco e nella scheda della commessa, inclusa nell’esportazione e annotata nel registro di audit della creazione con l’utente che l’ha salvata; le modifiche successive non la rimuovono e non è trasmessa con la funzione «API e webhook». Per ogni richiesta il registro di audit annota solo chi e quando, il tipo di documento (PDF o testo), la dimensione, il numero di fermate, i codici degli avvisi, l’esito e il numero di token, mai il contenuto. Il modello non riceve l’anagrafica, i viaggi né gli autisti del Titolare; il cliente della bozza è cercato solo nell’anagrafica del Titolare. Il servizio non usa documenti e bozze per valutare persone. Il registro di audit indica l’utente che ha usato la funzione; il servizio non usa questi dati per valutare gli utenti, e l’eventuale uso nei confronti dei dipendenti è una scelta del Titolare che richiede l’informazione dell’art. 4, comma 3, L. 300/1970. Il Titolare non carica nella funzione categorie particolari di dati né dati relativi a condanne penali e reati (artt. 9–10 GDPR). Se il Titolare disattiva la funzione, il servizio non accetta nuovi documenti. L’informativa agli interessati (artt. 13–14 GDPR) spetta al Titolare.',
  );
  li(
    'Terzi (solo se il Titolare li carica):',
    'persone, targhe di altri veicoli o documenti ripresi nelle foto e nelle descrizioni della manutenzione, ad esempio in caso di sinistro; il servizio indica di non caricarli.',
  );
  li(
    'Tutti gli utenti del servizio (ufficio, autisti, portale):',
    `indirizzo IP, anche dei sistemi collegati con le chiavi API, usato solo in memoria per limitare le richieste ripetute (l’applicazione lo dimentica 15 minuti dopo l’ultimo tentativo; la tabella del server web è sovrascritta dalle nuove richieste e svuotata al riavvio); il registro degli errori del server annota solo gli errori critici e, se uno riguarda una richiesta, può contenerne l’indirizzo IP e l’indirizzo della pagina richiesta (per i collegamenti dei clienti comprende il token), che si cancellano automaticamente entro ${ERROR_LOG_DAYS} giorni.`,
  );
  p(
    '',
    'Gli interventi di manutenzione riguardano il mezzo e non hanno un campo per l’autista; il collegamento al controllo segnalato, la data e l’assegnazione dei mezzi permettono comunque al Titolare di risalire all’autista. Interventi e foto sono conservati finché il Titolare non li cancella e al più tardi fino alla cancellazione dell’art. 10. Il servizio non ne ricava valutazioni sugli autisti; l’eventuale uso nei confronti degli autisti, anche disciplinare, è scelta del Titolare e richiede l’informazione dell’art. 4, comma 3, L. 300/1970 e dell’art. 13 GDPR.',
  );
  p(
    '',
    'I dati dei subvettori sono inseriti dal Titolare. Il subvettore senza costi né fatture collegati si cancella; altrimenti si disattiva e i suoi dati si possono rettificare. Le sue fatture e gli incassi delle fatture si cancellano singolarmente. Tutti sono conservati al più tardi fino alla cancellazione dell’art. 10, salvi gli obblighi di conservazione del Titolare. L’informativa ai subvettori persone fisiche (artt. 13–14 GDPR) spetta al Titolare.',
  );
  p(
    '',
    'Quando il Titolare attiva le assenze del modulo «Presenze», il servizio tratta categorie particolari di dati (art. 9 GDPR): già il tipo di assenza può rivelare dati relativi alla salute dell’autista o di un suo familiare, ad esempio malattia, infortunio o un permesso legato a una disabilità, mentre un permesso sindacale può rivelare l’appartenenza sindacale. Il servizio registra solo il tipo, con il codice della voce paga scelto dal Titolare, e per malattia o infortunio il numero di protocollo del certificato; li tratta per gli obblighi del Titolare in materia di diritto del lavoro (art. 9, par. 2, lett. b GDPR); mai diagnosi, motivi, familiari né documenti sanitari. Tipo e protocollo sono cifrati e li vedono solo i ruoli indicati all’art. 12. Il servizio non richiede altre categorie particolari di dati né dati giudiziari (art. 10 GDPR); il Titolare si impegna a non caricarli, nemmeno nelle note, nei motivi, nelle descrizioni e nelle foto della manutenzione e nei documenti caricati per le commesse.',
  );

  h('4. Obblighi del Responsabile (art. 28, par. 3)');
  li(
    'a)',
    'trattare i dati solo su istruzione documentata del Titolare (il Contratto, il presente accordo e le configurazioni impostate nel servizio), anche per i trasferimenti, e informare il Titolare se un’istruzione appare in violazione della normativa;',
  );
  li('b)', 'garantire che le persone autorizzate siano vincolate alla riservatezza;');
  li('c)', 'adottare le misure dell’art. 32 indicate nell’art. 12;');
  li('d)', 'ricorrere a sub-responsabili solo alle condizioni dell’art. 6;');
  li(
    'e)',
    'assistere il Titolare nelle richieste degli interessati: il servizio offre consultazione, esportazione e, per i buoni pallet chiusi, l’anonimizzazione; le richieste ricevute direttamente sono inoltrate al Titolare entro 5 giorni lavorativi, senza rispondere nel merito;',
  );
  li(
    'f)',
    'assistere il Titolare negli obblighi degli artt. 32–36 (sicurezza, violazioni, valutazione d’impatto, consultazione preventiva) fornendo la descrizione tecnica del trattamento e una bozza di valutazione d’impatto sulla geolocalizzazione, sulle presenze, sulle assenze, sulle trasferte e sulle carte carburante e pedaggi e, per la funzione «Commesse da documenti», la descrizione tecnica utile alla valutazione preliminare della necessità di una valutazione d’impatto;',
  );
  li('g)', 'al termine, restituire e cancellare i dati come da art. 10;');
  li(
    'h)',
    'mettere a disposizione le informazioni necessarie e consentire audit con preavviso di 30 giorni, al massimo una volta l’anno salvo violazione; i costi dell’audit sono a carico del Titolare, salvo che riveli una violazione grave del Responsabile.',
  );
  p(
    '',
    'Il Titolare può dare ai soggetti da lui incaricati, ad esempio il consulente del lavoro, un accesso in sola lettura alle presenze dei dipendenti con il ruolo «Consulente del lavoro». Il rapporto con loro, compreso l’accordo dell’art. 28 GDPR se sono suoi responsabili, e le relative istruzioni spettano al Titolare; non sono sub-responsabili del Responsabile (art. 6).',
  );
  p(
    '',
    'Con la funzione «API e webhook» il Titolare collega al servizio sistemi propri o di terzi da lui scelti. Il servizio trasmette i dati dell’art. 3 solo su sua istruzione — ai sistemi che usano le chiavi da lui create, nei limiti dei permessi e dell’eventuale cliente da lui scelti, e agli indirizzi dei webhook da lui indicati — e riceve le commesse solo dai sistemi che usano quelle chiavi. Al sistema di un suo cliente il Titolare dà una chiave limitata a quel cliente. Il rapporto con chi gestisce quei sistemi, compreso l’accordo dell’art. 28 GDPR se sono suoi responsabili o la base giuridica della comunicazione se sono titolari autonomi, e l’informativa agli interessati spettano al Titolare; non sono sub-responsabili del Responsabile (art. 6).',
  );
  p(
    '',
    'Con la funzione «Fatture elettroniche SdI» il Titolare collega al servizio il Provider SdI da lui scelto (Invoicetronic, marchio di C.I.R. 2000 snc, Ravenna), con la chiave API di un account intestato al Titolare o a un soggetto da lui incaricato, ad esempio il suo commercialista, in base a un contratto che il Titolare o quel soggetto stipula direttamente con il Provider SdI. Il servizio usa la chiave solo per verificarla, inviare le fatture che il Titolare chiede di inviare, verificarne l’esito e leggere l’elenco e, su richiesta, il file delle fatture ricevute dal Titolare; non la usa per altre operazioni, per altri soggetti né per finalità proprie. Il Responsabile non ha un contratto con il Provider SdI per i dati del Titolare, non gli dà istruzioni e non usa chiavi proprie: il Provider SdI è responsabile del Titolare o, se l’account è del soggetto incaricato, sub-responsabile di quest’ultimo, e non è sub-responsabile del Responsabile (art. 6), anche se le sue condizioni qualificano come sub-responsabile chi lo integra nel proprio software. La scelta del Provider SdI, l’accordo dell’art. 28 GDPR con esso e l’informativa agli interessati spettano al Titolare. Se il Responsabile offrirà l’invio con un proprio contratto o una propria chiave, il Provider SdI sarà indicato all’art. 6 con il preavviso ivi previsto.',
  );
  p(
    '',
    'Con la funzione «Telematica del veicolo» il Titolare collega al servizio il proprio account presso il fornitore di telematica da lui scelto (Webfleet o Geotab), con le credenziali di un utente che crea per il servizio, preferibilmente con permessi di sola lettura, in base a un contratto che stipula direttamente con quel fornitore. Il servizio usa le credenziali solo per verificarle e per leggere l’elenco dei dispositivi e le posizioni dei mezzi collegati durante le sessioni dell’art. 3; non scrive nulla nel sistema del fornitore, non gli invia dati del servizio oltre alle credenziali e alle richieste di lettura, e non usa le credenziali per altre operazioni, per altri soggetti né per finalità proprie. Il Responsabile non ha un contratto con il fornitore per i dati del Titolare e non gli dà istruzioni: il fornitore di telematica non è sub-responsabile del Responsabile (art. 6). La scelta del fornitore, l’accordo dell’art. 28 GDPR con esso e l’informativa agli autisti spettano al Titolare.',
  );
  p('', 'Il Responsabile tiene il registro dell’art. 30, par. 2 GDPR.');

  h('5. Accesso del personale del Responsabile');
  p(
    '5.1',
    'Il personale del Responsabile accede ai dati del Titolare solo con un’autorizzazione concessa dal titolare dell’account all’interno del servizio: durata massima 72 ore, sola lettura, revocabile; posizioni e file esclusi salvo inclusione espressa; i file delle fatture ricevute tramite il Provider SdI sono sempre esclusi. Senza autorizzazione il sistema nega l’accesso.',
  );
  p(
    '5.2',
    'In caso di emergenza dell’infrastruttura (ripristino del servizio, incidente di sicurezza) il personale tecnico può accedere al database senza autorizzazione, solo per il tempo e nella misura necessari; l’intervento è registrato e il Titolare ne è informato entro 72 ore.',
  );

  h('6. Sub-responsabili');
  p(
    '6.1',
    'Il Titolare autorizza in via generale i sub-responsabili elencati. Le modifiche sono comunicate con 30 giorni di preavviso; il Titolare può opporsi per motivi ragionevoli e, se l’opposizione non è risolta, recedere con rimborso della quota non goduta dell’importo pagato, in proporzione ai giorni dalla data in cui il recesso ha effetto (art. 7.1 delle condizioni). A ogni sub-responsabile si impongono gli stessi obblighi (art. 28, par. 4 GDPR).',
  );
  li('netcup GmbH (Germania, UE):', 'hosting di server, database e backup.');
  li(
    'Sendinblue SAS — Brevo (Francia, UE):',
    'invio delle email del servizio (prove di consegna ai clienti del Titolare, inviti, avvisi): indirizzo del destinatario e contenuto dell’email.',
  );
  li(
    'OpenCage GmbH (Germania, UE):',
    'conversione degli indirizzi delle fermate in coordinate: solo l’indirizzo (via, città, CAP, provincia, paese).',
  );
  li(
    'Register S.p.A. — Register.it (Italia, UE):',
    'casella email del Responsabile: richieste degli interessati e comunicazioni con il Titolare.',
  );
  li(
    'Google — Firebase Cloud Messaging:',
    'solo se le notifiche push sono attive: token push dell’app e un segnale di sincronizzazione senza contenuto (nessun nome, indirizzo o posizione). Possibile trasferimento verso gli USA (art. 7).',
  );
  li(
    'Google Cloud EMEA Limited (Irlanda, UE) — Vertex AI:',
    'solo se il Titolare attiva la funzione «Commesse da documenti»: il documento caricato, da cui il modello Claude di Anthropic, eseguito e gestito da Google su Vertex AI nella multi-regione UE («eu»), ricava la bozza. Per questa multi-regione Google si impegna a conservare ed elaborare i dati negli Stati membri dell’UE; l’accesso dei sub-responsabili di Google e i trasferimenti sono regolati dall’art. 7. Google non usa i dati per addestrare o perfezionare modelli senza istruzione del Responsabile, che non la dà. Il Responsabile non usa la memorizzazione dei prompt nella cache del modello, mantiene disattivata la cache dei dati del progetto e non attiva la registrazione di richieste e risposte né programmi che comportano la loro conservazione presso Google o la loro condivisione con Anthropic; usa solo modelli Claude per i quali Google non applica la conservazione per il controllo degli abusi; Google conserva metadati operativi e di fatturazione. Per il resto valgono i termini di Google Cloud, compreso il Cloud Data Processing Addendum. I sub-responsabili di Google sono elencati nella pagina pubblicata da Google; il Responsabile informa il Titolare di un nuovo sub-responsabile di Google entro 5 giorni lavorativi dall’avviso di Google (in luogo del preavviso dell’art. 6.1), e il Titolare può opporsi disattivando la funzione o, se ciò non basta, recedere con il rimborso dell’art. 6.1. Il rispetto degli obblighi da parte di Google si verifica tramite le certificazioni e i rapporti di audit indipendenti che Google mette a disposizione (ad esempio ISO/IEC 27001 e SOC 2): su richiesta il Responsabile fornisce quelli che può condividere e per gli altri chiede a Google l’accesso per il Titolare secondo i termini di Google Cloud.',
  );

  h('7. Trasferimenti extra SEE');
  p(
    '',
    'I dati del servizio sono ospitati nel SEE. Il Responsabile non li trasferisce fuori dal SEE di propria iniziativa, salvo: a) il token push dell’art. 6, se le notifiche sono attive: il trasferimento si basa sull’adesione di Google LLC all’EU-US Data Privacy Framework (art. 45 GDPR) e riguarda solo il token e un segnale senza contenuto; b) con la funzione «Commesse da documenti», gli eventuali trasferimenti verso i sub-responsabili di Google, comprese società del gruppo Google fuori dal SEE (ad esempio per l’assistenza e la sicurezza), elencati e vincolati nei termini di Google Cloud: verso gli Stati Uniti si basano sull’adesione di Google LLC all’EU-US Data Privacy Framework (art. 45 GDPR) e, verso altri paesi terzi o se tale adesione venisse meno, sulle clausole contrattuali tipo della Commissione incluse in quei termini (art. 46 GDPR). Se il Titolare collega con la funzione «API e webhook» sistemi che si trovano fuori dal SEE, o sceglie con la funzione «Fatture elettroniche SdI» un Provider SdI che tratta i dati fuori dal SEE, il trasferimento avviene su sua istruzione documentata (art. 4, lett. a). Prima di indicarli, il Titolare garantisce che il trasferimento è coperto da uno strumento del capo V GDPR (decisione di adeguatezza dell’art. 45 o garanzie adeguate dell’art. 46, ad esempio clausole contrattuali tipo stipulate con chi gestisce il sistema o con il Provider SdI) e, se necessario, da misure supplementari, e resta responsabile della scelta del sistema. Il Responsabile informa il Titolare se l’istruzione gli appare in violazione del GDPR (art. 28, par. 3, secondo comma).',
  );

  h('8. Violazioni dei dati personali');
  p(
    '',
    `Il Responsabile informa il Titolare senza ingiustificato ritardo e comunque entro 48 ore da quando ne viene a conoscenza, ${notice}. Fornisce le informazioni dell’art. 33, par. 3 GDPR, anche in più fasi, e collabora alle notifiche all’autorità di controllo (art. 33) e agli interessati (art. 34), che restano a carico del Titolare. Contatto del Responsabile: ${SUPPLIER.privacyEmail}.`,
  );

  h('9. Valutazione d’impatto e diritti degli interessati');
  p(
    '',
    'Il Responsabile fornisce la descrizione tecnica del trattamento, le misure dell’art. 12 e la bozza di valutazione d’impatto sulla geolocalizzazione, sulle presenze, sulle assenze, sulle trasferte e sulle carte carburante e pedaggi e, per la funzione «Commesse da documenti», la descrizione tecnica utile alla valutazione preliminare della necessità di una valutazione d’impatto. Valutazione e decisione spettano al Titolare.',
  );

  h('10. Restituzione e cancellazione');
  p(
    '10.1',
    'Prima della cessazione il titolare dell’account può generare l’esportazione completa (archivio tar.gz con dati JSON e file decifrati, scaricabile una volta con un collegamento valido 24 ore).',
  );
  p(
    '10.2',
    'Dalla richiesta di cessazione, dalla data in cui ha effetto il recesso dell’art. 8.2 delle condizioni o dell’art. 6.1, dalla data in cui ha effetto la cessazione del servizio da parte del Fornitore (art. 7.1, lett. c delle condizioni), o dalla cessazione dell’art. 6.2 delle condizioni, decorrono 60 giorni (fino a 30 di transizione verso un altro fornitore e almeno 30 per il recupero dei dati, art. 25, par. 2, Reg. (UE) 2023/2854); poi il sistema cancella tutti i dati del Titolare, compresi il registro di audit, i file e gli account degli utenti ufficio non collegati ad altre aziende, e conserva solo un verbale di cancellazione senza dati personali. Restano salvi i dati di cui il Responsabile è titolare (art. 9.2 delle condizioni: accettazioni del Contratto e avvisi di modifica), conservati come ivi previsto. I backup cifrati scadono entro 14 giorni dalla cancellazione. Restano salvi gli obblighi di conservazione previsti dal diritto dell’Unione o nazionale.',
  );
  p('10.3', 'Su richiesta, il Responsabile conferma per iscritto l’avvenuta cancellazione.');

  h('11. Disposizioni finali');
  p(
    '',
    'Responsabilità: art. 82 GDPR e Contratto. In materia di protezione dei dati prevale il presente accordo. Legge applicabile e foro come nel Contratto (art. 10: legge bulgara, competenza esclusiva dei giudici territorialmente competenti per la città di Sofia).',
  );

  b.push(...dpaMeasures());
  return b;
}
