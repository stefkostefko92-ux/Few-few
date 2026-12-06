import type { Block, Ctx } from './document.js';
import { SUPPLIER } from './supplier.js';

/**
 * Условията за абонамента (SPEC инв. 65–67) — италиански, готови за подпис. Решенията на собственика: българско
 * право и съдилищата с местна подсъдност за град София, ЕИК с 20 %, 60 дни до изтриването, 12 месеца само четене; основанието в чл. 9.2
 * (04.12.2026). Не е правен съвет.
 */
export function conditions(c: Ctx): Block[] {
  const b: Block[] = [];
  const h = (text: string) => b.push({ k: 'h2', text });
  const p = (lead: string, text: string) => b.push({ k: 'p', lead, text });

  h('1. Oggetto e conclusione del contratto');
  p(
    '1.1',
    'Il Fornitore mette a disposizione del Cliente Rotta, sistema in cloud per la gestione dei trasporti con app Android per gli autisti, nella versione disponibile al momento dell’uso. Rotta è un servizio per imprese (B2B): non si applicano le norme a tutela del consumatore, compreso il diritto di recesso di 14 giorni.',
  );
  p(
    '1.2',
    'Possono abbonarsi le imprese con partita IVA valida nel sistema VIES della Commissione europea al momento dell’ordine, bulgara o di un altro Stato membro dell’Unione, e le imprese bulgare non registrate ai fini IVA, identificate dal loro EIK.',
  );
  if (c.party) {
    p(
      '1.3',
      'Il Contratto si conclude con la firma delle parti. I singoli Periodi di abbonamento si acquistano dalla pagina «Abbonamento» del servizio, alle condizioni dell’art. 4, oppure come concordato per iscritto tra le parti.',
    );
  } else {
    p(
      '1.3',
      'Il Contratto si conclude quando il titolare dell’account, visto il riepilogo (piano, Periodo, importi, regime IVA, dati per la fattura) e spuntata l’accettazione di queste condizioni e dell’accordo art. 28 GDPR, paga e Revolut conferma il pagamento (art. 4.3). Fino al pagamento i dati si correggono nel modulo. Il Fornitore archivia la versione accettata con data e ora.',
    );
  }
  p(
    '1.4',
    'Le stesse condizioni e l’accordo art. 28 GDPR sono accettati dal titolare all’attivazione dell’account (invito), prima di qualsiasi trattamento di dati. Lingua del contratto: italiano.',
  );
  p(
    '1.5',
    '«Contratto» indica il rapporto regolato da queste condizioni; «Periodo» il tempo pagato in anticipo con un piano. Il «titolare dell’account» è l’utente che nel servizio ha il ruolo «Titolare» e agisce per il Cliente; non coincide con il «Titolare» del trattamento, che è il Cliente.',
  );

  h('2. Prova gratuita');
  p(
    '2.1',
    'L’account del Cliente nasce dall’invito del Fornitore. La prova dura 30 giorni dall’invito, salvo diversa durata indicata nell’invito, e non richiede dati di pagamento.',
  );
  p(
    '2.2',
    'La prova è una versione di valutazione a durata limitata: gli obblighi sul passaggio ad altro fornitore dell’art. 6.4–6.6 non si applicano durante la prova (art. 31, par. 2–3, Reg. (UE) 2023/2854). L’esportazione dei dati resta comunque disponibile.',
  );
  p(
    '2.3',
    'Alla fine della prova, senza un Periodo pagato, il servizio passa in sola lettura (art. 6).',
  );

  h('3. Piani e prezzi');
  p(
    '3.1',
    'Ogni piano indica il numero massimo di autisti attivi, la durata (da 1 a 36 mesi) e il prezzo dell’intero Periodo, IVA esclusa. Valgono i prezzi mostrati nella pagina «Abbonamento» al momento dell’ordine.',
  );
  p(
    '3.2',
    'Non si può scegliere un piano con meno autisti di quelli attivi. Il limite di autisti di un piano vale dal primo giorno del suo Periodo: un Periodo acquistato in anticipo non cambia il limite del Periodo in corso.',
  );
  p(
    '3.3',
    'L’abbonamento è prepagato e non si rinnova da solo: alla scadenza il Cliente sceglie se acquistare un nuovo Periodo.',
  );

  h('4. Pagamento');
  p(
    '4.1',
    'Il pagamento avviene sulla pagina di Revolut (Revolut Bank UAB), con i metodi che Revolut offre. I dati della carta non passano dai sistemi del Fornitore.',
  );
  p(
    '4.2',
    'L’importo è calcolato dal Fornitore: prezzo del piano più l’IVA dovuta (art. 5). L’ordine di pagamento vale 1 ora.',
  );
  p(
    '4.3',
    'Il Periodo si attiva quando Revolut conferma il pagamento dell’importo esatto. Se è in corso un Periodo o una prova, il nuovo Periodo parte dalla loro fine; altrimenti parte subito. Il titolare riceve per email la conferma con piano, Periodo, importi, regime IVA, dati per la fattura e versione delle condizioni accettate.',
  );
  p(
    '4.4',
    'Se il pagamento risulta diverso da quanto ordinato, arriva dopo la scadenza dell’ordine o l’account è in chiusura, il Periodo non si attiva in automatico: il Fornitore verifica il caso entro 5 giorni lavorativi e attiva il Periodo o rimborsa l’importo.',
  );

  h('5. IVA e fattura');
  p(
    '5.1',
    'Partita IVA di un altro Stato membro valida nel VIES: la prestazione è fatturata con inversione contabile (art. 21, c. 2 ZDDS; artt. 44 e 196 della Direttiva 2006/112/CE), senza indicare l’imposta né l’aliquota (art. 114, c. 4 ZDDS); l’IVA la assolve il Cliente nel suo Stato. Il Fornitore conserva il numero di consultazione VIES.',
  );
  p(
    '5.2',
    'Partita IVA bulgara valida nel VIES, o impresa bulgara non registrata ai fini IVA: IVA bulgara al 20 % (art. 66, c. 1 ZDDS); per l’impresa non registrata la fattura riporta l’EIK (art. 114, c. 1, n. 8 ZDDS).',
  );
  p(
    '5.3',
    'Il Fornitore emette la fattura entro 5 giorni dal ricevimento del pagamento (art. 113, c. 4 ZDDS), con i dati che il Cliente indica nell’ordine; il Cliente risponde della loro correttezza.',
  );

  h('6. Scadenza, sola lettura, passaggio ad altro fornitore');
  p(
    '6.1',
    'Scaduto il Periodo, l’ufficio può consultare ed esportare i dati, ma non creare né modificare viaggi. Gli autisti possono concludere i viaggi già iniziati. Un nuovo pagamento riattiva subito il servizio.',
  );
  p(
    '6.2',
    'Alla scadenza il Contratto resta in vigore in sola lettura per 12 mesi. 30 giorni prima della fine il Fornitore avvisa il titolare via email; senza nuovo Periodo il Contratto cessa e si applica l’art. 6.4. Fino alla cancellazione il titolare può annullare la cessazione e rinnovare.',
  );
  p(
    '6.3',
    'Il Cliente può chiedere in ogni momento la cessazione dal servizio (pagina «Impostazioni», con password e codice di verifica).',
  );
  p(
    '6.4',
    'Dalla richiesta di cessazione, dalla data in cui ha effetto il recesso dell’art. 8.2 o dell’art. 6.1 dell’Allegato A, dalla data in cui ha effetto la cessazione del servizio da parte del Fornitore (art. 7.1, lett. c), o dalla cessazione dell’art. 6.2, decorrono fino a 30 giorni di transizione, in cui il servizio resta disponibile e il Fornitore assiste il passaggio ad altro fornitore o a sistemi propri, e almeno altri 30 giorni per il recupero dei dati: in tutto 60 giorni, dopo i quali i dati sono cancellati come da art. 10 dell’Allegato A (art. 25, par. 2, Reg. (UE) 2023/2854). Il passaggio non richiede preavviso.',
  );
  p(
    '6.5',
    'Dati esportabili: anagrafiche (autisti, mezzi, rimorchi, clienti), viaggi e fermate, commesse e contratti di trasporto, prove di consegna e file, posizioni registrate con la fonte (telefono o camion), orari di arrivo stimati e arrivi nei pressi delle fermate ancora conservati, messaggi, controlli pre-partenza e segnalazioni degli autisti, scadenze, file e attività della carta del conducente (gli originali nella cartella tacho/), fatture (anche i file XML nella cartella fatture/) e relativi incassi, costi dei viaggi, subvettori e loro fatture, rifornimenti delle carte carburante e transiti dei pedaggi importati, interventi di manutenzione, tariffe e loro regole, buoni pallet emessi e ricevuti con resi, richieste di restituzione, pagamenti e annullamenti, valori di mercato dei pallet, funzioni facoltative attivate con la versione accettata, chiavi API (senza il segreto) e indirizzi dei webhook (senza il segreto di firma), invii dei webhook degli ultimi 30 giorni (evento, contenuto inviato, esito e tipo di errore), invii delle fatture allo SdI (stato, errori e file XML inviato), elenco delle fatture ricevute tramite il fornitore di servizi di fatturazione elettronica scelto dal Cliente (il «Provider SdI», art. 7.4), senza i file, che restano presso il Provider SdI, tipo e ultimi 4 caratteri della chiave del Provider SdI, collegamenti tra mezzi e dispositivi telematici e account del fornitore di telematica (senza le credenziali), rilevazione dell’orario (timbrature, rettifiche, mesi chiusi e confermati), assenze, trasferte e loro rettifiche, registro di audit. Formato: archivio tar.gz con il file data.json (JSON, UTF-8, una sezione per ogni tipo di dato) e i file in formato WebP; il marchio dell’azienda come brand/logo.webp. Esclusi: hash delle password, segreti TOTP, hash e segreti delle chiavi API, segreti di firma dei webhook, la chiave del Provider SdI (il Cliente la ottiene dall’account presso il Provider SdI), le credenziali e la sessione del fornitore di telematica, chiavi di cifratura e token di accesso (art. 25, par. 2, lett. f Reg. (UE) 2023/2854).',
  );
  p(
    '6.6',
    'Il passaggio e l’esportazione sono gratuiti. In caso di passaggio prima della scadenza, il Periodo prepagato non goduto non è rimborsato, salvo i casi dell’art. 7.1 (art. 29, par. 4, Reg. (UE) 2023/2854).',
  );
  p(
    '6.7',
    'L’infrastruttura del servizio si trova nell’Unione europea (Germania, netcup GmbH); con la funzione «Commesse da documenti» i documenti sono elaborati anche da Google Cloud EMEA Limited nella multi-regione UE di Vertex AI (art. 6 dell’Allegato A). Il Fornitore è stabilito in Bulgaria; richieste di accesso ai dati da parte di autorità di paesi terzi sono respinte salvo accordo internazionale applicabile e, se la legge lo consente, comunicate al Cliente (artt. 28 e 32 Reg. (UE) 2023/2854). Google Cloud EMEA Limited appartiene a un gruppo con sede negli Stati Uniti, la cui legge può imporre la comunicazione di dati anche se trattati nell’UE; le richieste rivolte a Google sono gestite secondo i termini di Google Cloud. Il servizio non conserva documenti né bozze presso Google (artt. 3 e 6 dell’Allegato A). Con la funzione «Telematica del veicolo» il servizio legge le posizioni dall’account del Cliente presso il suo fornitore di telematica, che le tratta secondo il contratto con il Cliente (art. 4 dell’Allegato A).',
  );

  h('7. Rimborsi, contestazioni, responsabilità');
  p(
    '7.1',
    `I Periodi pagati non sono rimborsabili, salvo: a) disponibilità del servizio inferiore al 99 % in un mese solare, escluse le manutenzioni annunciate con almeno 48 ore di anticipo. La disponibilità riguarda l’area riservata dell’ufficio, l’app per gli autisti e le relative interfacce, forniti dai sistemi del Fornitore e dei suoi sub-responsabili, ed è rilevata dal Fornitore, che su richiesta ne comunica i dati del mese; non si considerano le interruzioni dovute allo SdI e ai servizi di terzi scelti e contrattati dal Cliente (il Provider SdI e il fornitore di telematica, artt. 7.4 e 7.6), né la funzione «Commesse da documenti», che dipende dal fornitore del modello ed è soggetta ai limiti dell’art. 7.5; b) recesso del Cliente per modifica non accettata (art. 8.2) o per opposizione a un sub-responsabile (art. 6.1 dell’Allegato A); c) cessazione del servizio da parte del Fornitore. In tali casi si rimborsa, sullo stesso mezzo di pagamento: nel caso della lett. a, la quota dell’importo pagato corrispondente al mese solare interessato, in proporzione ai giorni e al prezzo di ciascun Periodo che copre il mese, se il Cliente lo chiede a ${SUPPLIER.email} entro 30 giorni dalla fine del mese; nei casi delle lett. b e c, la quota non goduta dell’importo pagato, in proporzione ai giorni che restano dalla data in cui il recesso o la cessazione ha effetto, e l’intero importo dei Periodi pagati e non ancora iniziati (art. 8.2; art. 6.1 dell’Allegato A). La richiesta dei dati del mese, presentata nello stesso termine, vale anche come richiesta di rimborso.`,
  );
  p(
    '7.2',
    'Se una contestazione del pagamento presso la banca si conclude con lo storno dell’importo al Cliente, il Fornitore può far cessare il Periodo pagato con quell’importo dalla data dello storno; il servizio passa in sola lettura (art. 6) e l’esportazione resta disponibile. Il Fornitore ne avvisa il titolare via email.',
  );
  p(
    '7.3',
    'Salvo dolo o colpa grave e salvi i diritti degli interessati (art. 82 GDPR), la responsabilità del Fornitore è limitata a quanto pagato dal Cliente nei 12 mesi precedenti l’evento.',
  );
  p(
    '7.4',
    'Con la funzione «Fatture elettroniche SdI» il servizio invia allo SdI, tramite il Provider SdI e con la chiave fornita dal Cliente, anche quella dell’account di un soggetto da lui incaricato, il file della fattura emessa nel servizio così com’è stato emesso (un nuovo invio, dopo uno scarto o un invio non riuscito, cambia solo il progressivo di invio e il nome del file; dopo lo scarto per file duplicato, codice 00404, il servizio non consente un nuovo invio) e legge l’elenco delle fatture ricevute. Il Fornitore non emette né trasmette le fatture per conto del Cliente, non è suo intermediario presso l’Agenzia delle Entrate e non le conserva ai fini fiscali: la conservazione elettronica (D.M. 17 giugno 2014), ad esempio con il servizio gratuito dell’Agenzia delle Entrate, spetta al Cliente. Il contratto con il Provider SdI e i suoi costi, compresi quelli dello scarico dei file, spettano al Cliente. Lo stato mostrato nel servizio riporta quanto comunicato dal Provider SdI e può non essere aggiornato: il Cliente verifica l’esito nel servizio del Provider SdI o nella propria area riservata dell’Agenzia delle Entrate e, in caso di scarto, salvo quello per file duplicato, provvede al nuovo invio nei termini di legge. Salvo dolo o colpa grave, il Fornitore non risponde di ritardi, scarti o malfunzionamenti del Provider SdI o dello SdI; resta fermo l’art. 7.3.',
  );

  p(
    '7.5',
    'Con la funzione «Commesse da documenti» il servizio propone una bozza di commessa ricavata da un modello di intelligenza artificiale (Claude di Anthropic, su Google Cloud Vertex AI nell’UE) dal documento caricato dal Cliente. La bozza è indicata nel servizio come proposta dell’IA, può contenere errori od omissioni e non è salvata finché un utente non la controlla e la salva: il Cliente ne verifica ogni campo, in particolare cliente, date, indirizzi, prezzo e merci pericolose, e risponde della commessa salvata, che resta indicata nel servizio come «Da bozza IA». Il servizio non prende decisioni, non valuta persone e non trasmette documento né bozza a terzi, salvo il documento al sub-responsabile dell’art. 6 dell’Allegato A. Il Cliente fa sì che chi usa la funzione sappia che la bozza è prodotta dall’IA e va controllata (art. 4 Reg. (UE) 2024/1689, come modificato dal Reg. (UE) 2026/1744). Il servizio limita le richieste per utente (10 ogni 10 minuti), il numero di documenti per azienda al giorno e il numero complessivo di documenti al giorno per tutti i clienti del servizio: raggiunto uno dei limiti giornalieri, la funzione non è disponibile fino al giorno successivo; la commessa si può sempre inserire manualmente. La funzione dipende inoltre dalla disponibilità del fornitore del modello. Il Cliente usa la funzione solo per ordini di trasporto e non vi carica categorie particolari di dati né dati relativi a condanne penali e reati (art. 3 dell’Allegato A).',
  );

  p(
    '7.6',
    'Con la funzione «Telematica del veicolo» il servizio legge le posizioni dei mezzi collegati dall’account del Cliente presso Webfleet o Geotab, solo durante le sessioni dei viaggi aperte dagli autisti. Il contratto con il fornitore di telematica e i suoi costi spettano al Cliente, che crea per il servizio un utente dedicato, preferibilmente con permessi di sola lettura, e risponde del collegamento corretto tra mezzi e dispositivi. La lettura dipende dalla disponibilità del fornitore e dai limiti delle sue interfacce; se il fornitore rifiuta le credenziali, il servizio sospende la lettura finché il Cliente non le salva di nuovo. Salvo dolo o colpa grave, il Fornitore non risponde di posizioni mancanti, in ritardo o errate fornite dal fornitore di telematica, né dell’interruzione della lettura dovuta a modifiche delle sue interfacce o del suo contratto con il Cliente; resta fermo l’art. 7.3.',
  );

  h('8. Modifiche');
  p(
    '8.1',
    'Le modifiche ai prezzi valgono per gli ordini successivi; i Periodi già pagati non cambiano.',
  );
  p(
    '8.2',
    'Le modifiche a queste condizioni o all’Allegato A sono comunicate al titolare via email almeno 30 giorni prima della data di efficacia indicata nella comunicazione; se a un Cliente la comunicazione è inviata più tardi, per lui la data di efficacia è il trentesimo giorno successivo all’invio. Le modifiche richiedono una nuova accettazione al primo pagamento successivo. Se il Cliente non le accetta, può recedere entro la propria data di efficacia, con rimborso del Periodo non goduto (art. 7.1): il recesso ha effetto da tale data o, se il Cliente lo chiede, da una data anteriore, e fino ad allora il servizio prosegue alle condizioni precedenti. Le modifiche non cambiano il prezzo, la durata né il numero massimo di autisti del Periodo in corso né dei Periodi già pagati, salvo obblighi di legge. Per i sub-responsabili vale l’art. 6.1 dell’Allegato A.',
  );
  p(
    '8.3',
    'Le funzioni facoltative che comportano nuovi dati personali o nuovi sub-responsabili sono disattivate per impostazione predefinita. Il titolare dell’account può attivarle, con password e codice di verifica, accettando la versione più recente di queste condizioni e dell’Allegato A pubblicata nel servizio al momento dell’attivazione: per il Cliente tale versione vale da quel momento per tutto il servizio, senza attendere il preavviso dell’art. 8.2. Se il Cliente ha accettato versioni diverse, vale la più recente. Il Fornitore archivia la versione accettata con data e ora e ne conserva la prova come previsto dall’art. 9.2, anche dopo la disattivazione e la cessazione. La disattivazione non cancella i dati già registrati, salvo che l’Allegato A ne preveda la cancellazione; i dati restano conservati come previsto dall’Allegato A.',
  );

  h('9. Dati personali');
  p(
    '9.1',
    'Il trattamento dei dati per conto del Cliente è regolato dall’accordo art. 28 GDPR (Allegato A).',
  );
  p(
    '9.2',
    `Per i dati dell’impresa e delle persone di contatto (titolare dell’account, legale rappresentante: nome, email, ruolo, forniti dal Cliente; accettazioni del Contratto (versione, funzione, data e ora) con il nome di chi accetta; avvisi di modifica del Contratto (versione, data di efficacia, indirizzo email e data dell’invio)) il Fornitore è titolare del trattamento. Finalità: esecuzione del Contratto, fatturazione e obblighi fiscali. Basi giuridiche: legittimo interesse del Fornitore a gestire il rapporto con il Cliente (art. 6, par. 1, lett. f GDPR); se il Cliente è un imprenditore individuale, esecuzione del Contratto di cui è parte (lett. b); per la fatturazione e la conservazione dei documenti, obbligo di legge (lett. c). Destinatari: netcup GmbH (hosting), Revolut Bank UAB (pagamenti, come titolare autonomo), Sendinblue SAS — Brevo (invio delle email), Register S.p.A. — Register.it (casella email del Fornitore), consulenti contabili e fiscali del Fornitore e, quando la legge lo impone, le autorità fiscali. Conservazione: dati delle fatture e dei documenti contabili per il periodo richiesto dalla legge fiscale e contabile bulgara (art. 121, c. 1 ZDDS); gli altri dati, comprese le accettazioni e gli avvisi di modifica, per la durata del Contratto e poi per 5 anni dalla cancellazione dei dati del Cliente (art. 6.4), per la tutela dei diritti (prescrizione generale, art. 110 ZZD). Gli interessati hanno i diritti degli artt. 15–22 GDPR, compresa l’opposizione al trattamento basato sul legittimo interesse (art. 21), e possono presentare reclamo al Garante per la protezione dei dati personali o alla Commissione bulgara per la protezione dei dati personali. Contatto: ${SUPPLIER.privacyEmail}.`,
  );

  h('10. Legge applicabile e foro');
  p(
    '10.1',
    'Il Contratto è regolato dalla legge bulgara, salve le norme imperative del diritto dell’Unione (incluso il Reg. (UE) 2023/2854).',
  );
  p(
    '10.2',
    'La competenza esclusiva per ogni controversia spetta ai giudici territorialmente competenti per la città di Sofia (Sofia-grad), Bulgaria (art. 25 Reg. (UE) n. 1215/2012).',
  );
  p(
    '10.3',
    'Documenti del Contratto: le presenti condizioni e l’Allegato A. Per la protezione dei dati prevale l’Allegato A.',
  );
  return b;
}
