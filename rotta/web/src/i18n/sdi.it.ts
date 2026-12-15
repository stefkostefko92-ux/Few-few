/** Fatture elettroniche SdI tramite Invoicetronic con la chiave dell’azienda (SPEC inv. 106) — italiano. */
export const sdiIt = {
  'sdi.title': 'Fatture elettroniche SdI',
  'sdi.mod.intro':
    'Rotta invia allo SdI le fatture emesse tramite Invoicetronic, con la chiave API del tuo contratto con loro, ne segue l’esito e legge le fatture ricevute dai fornitori (nome e partita IVA del fornitore, numero e data dei documenti, nome del file e data di ricezione; i dati dell’elenco restano 24 mesi, il file si scarica quando serve e non resta in Rotta). Invoicetronic lo scegli tu ed è un tuo fornitore: Rotta non è un canale accreditato allo SdI, non è un intermediario e non è un sistema di conservazione. Si attiva accettando la versione dell’accordo sul trattamento dei dati che lo descrive.',
  'sdi.mod.enabled': 'Fatture elettroniche SdI attive (accordo versione {v}).',
  'sdi.mod.disableHint':
    'Se le disattivi, gli invii in coda vengono annullati; quelli già inviati restano e il loro esito si aggiorna di nuovo solo quando le riattivi.',
  'sdi.mod.enable': 'Attiva le fatture elettroniche SdI',
  'sdi.mod.disable': 'Disattiva le fatture elettroniche SdI',
  'sdi.off': 'Le fatture elettroniche SdI non sono attive. Le attiva il titolare in Integrazioni.',

  'sdi.key.title': 'Chiave Invoicetronic',
  'sdi.key.none': 'Nessuna chiave. Inserisci la chiave API del tuo account Invoicetronic.',
  'sdi.key.current': 'Chiave {mode} che finisce con …{last4}, inserita il {date}.',
  'sdi.mode.LIVE': 'di produzione',
  'sdi.mode.TEST': 'di prova',
  'sdi.key.sandbox':
    'Ambiente di prova: le fatture non arrivano allo SdI vero. Non usare dati reali di clienti.',
  'sdi.key.label': 'Chiave API (ik_live_… o ik_test_…)',
  'sdi.key.hint':
    'Si salva cifrata e non si mostra più. Rotta la usa solo per inviare le fatture, leggerne l’esito e leggere le fatture ricevute.',
  'sdi.key.save': 'Verifica e salva la chiave',
  'sdi.key.replace': 'Sostituisci la chiave',
  'sdi.key.saved': 'Chiave verificata e salvata.',
  'sdi.key.remove': 'Rimuovi la chiave',
  'sdi.key.removeTitle': 'Rimuovere la chiave?',
  'sdi.key.removeText':
    'Le fatture in coda non partono più. Quelle già inviate restano, ma il loro esito non si aggiorna finché non inserisci una chiave dello stesso ambiente.',
  'sdi.address':
    'Per ricevere le fatture dei fornitori dai loro il codice destinatario di Invoicetronic oppure registralo nel servizio dell’Agenzia delle Entrate. L’indirizzo registrato vale per tutte le fatture in arrivo, anche per quelle che oggi ricevi tramite il commercialista. Rotta non registra e non cambia questo indirizzo.',

  'sdi.seq.title': 'Numerazione dei file',
  'sdi.seq.lead':
    'Il nome del file è unico in tutto lo SdI, da qualsiasi canale. Se prima inviavi con un altro programma per la stessa partita IVA, indica l’ultimo progressivo usato lì: Rotta riparte dal successivo.',
  'sdi.seq.next': 'Il prossimo file avrà il progressivo {p}.',
  'sdi.seq.label': 'Ultimo progressivo usato altrove (fino a 5 caratteri, 0–9 e A–Z)',
  'sdi.seq.save': 'Aggiorna la numerazione',
  'sdi.seq.saved': 'Numerazione aggiornata: il prossimo progressivo è {p}.',

  'sdi.err.SDI_KEY_FORMAT': 'La chiave inizia con ik_live_ o ik_test_ ed è senza spazi.',
  'sdi.err.SDI_KEY_INVALID': 'Invoicetronic non riconosce la chiave.',
  'sdi.err.SDI_UNREACHABLE': 'Invoicetronic non risponde. Riprova tra poco.',
  'sdi.err.SEQ_BACKWARDS':
    'La numerazione va solo avanti: questo valore è prima dell’ultimo progressivo usato da Rotta.',
  'sdi.err.MODULE_OFF': 'Le fatture elettroniche SdI non sono attive.',
  'sdi.err.NOT_ISSUED': 'La fattura non è emessa.',
  'sdi.err.SDI_NO_KEY':
    'Manca la chiave Invoicetronic: la inserisce un amministratore in Integrazioni.',
  'sdi.err.SDI_ALREADY_SENT': 'C’è già un invio in corso o con un esito.',
  'sdi.err.SDI_FILE_NAME_TAKEN':
    'Il nome del file è già usato. Aggiorna la numerazione in Integrazioni e riprova.',
  'sdi.err.SDI_KEY_CHANGED': 'La chiave attuale è di un altro ambiente (prova o produzione).',
  'sdi.err.MARKED_SENT':
    'La fattura è segnata come inviata: conferma che non è stata trasmessa allo SdI da un altro canale.',
  'sdi.err.SDI_MANAGED': 'Lo stato «inviata» lo dà lo SdI: c’è un invio in corso o con esito.',

  'sdi.send.title': 'Invio allo SdI',
  'sdi.send.button': 'Invia allo SdI',
  'sdi.send.again': 'Invia di nuovo',
  'sdi.send.confirmTitle': 'Inviare la fattura allo SdI?',
  'sdi.send.confirmText':
    'Rotta invia il file tramite Invoicetronic con la tua chiave {mode}. Numero, data e importi restano quelli emessi.',
  'sdi.send.markedText':
    'Questa fattura è segnata come inviata. Se è già stata trasmessa allo SdI da un altro canale, non inviarla: lo SdI la scarterebbe come doppia.',
  'sdi.send.markedConfirm': 'Questa fattura NON è stata trasmessa allo SdI da un altro canale',
  'sdi.send.queued': 'Fattura in coda per lo SdI.',
  'sdi.send.late':
    'Sono passati più di 12 giorni dalla data della fattura (art. 21, c. 4 DPR 633/1972). Puoi inviarla lo stesso: la valutazione resta a te e al tuo consulente.',
  'sdi.attempt': 'Tentativo {n}',
  'sdi.identifier': 'Identificativo SdI {id}',
  'sdi.status.QUEUED': 'In coda',
  'sdi.status.SENT': 'Inviata, in attesa di esito',
  'sdi.status.DELIVERED': 'Consegnata',
  'sdi.status.NOT_DELIVERABLE': 'Non recapitata, ma emessa',
  'sdi.status.REJECTED': 'Scartata',
  'sdi.status.DUPLICATE': 'Già presente allo SdI',
  'sdi.status.INVALID': 'File non valido',
  'sdi.status.FAILED': 'Invio non riuscito',
  'sdi.hint.REJECTED':
    'Lo SdI ha scartato il file: la fattura si considera non emessa. Risolvi il problema e inviala di nuovo entro il {date} (5 giorni dalla ricevuta di scarto), con lo stesso numero e la stessa data. Se lo scarto riguarda i dati della fattura, un nuovo invio verrà scartato di nuovo: parlane con il tuo consulente.',
  'sdi.hint.NOT_DELIVERABLE':
    'Lo SdI non è riuscito a recapitarla, ma la fattura è emessa ed è a disposizione del cliente nella sua area riservata (Fatture e Corrispettivi). Devi comunicarlo al cliente e mandargli una copia.',
  'sdi.notify': 'Comunica al cliente: scarica la copia PDF',
  'sdi.hint.DUPLICATE':
    'Lo SdI ha già questa fattura da un altro canale (codice 00404): è emessa e non serve un altro invio. Puoi segnarla come inviata.',
  'sdi.hint.INVALID':
    'Il file non ha passato il controllo di Invoicetronic. Gli errori sono qui sotto; se riguardano i dati della fattura, parlane con il tuo consulente.',
  'sdi.hint.FAILED': 'L’invio non è riuscito: {reason}.',
  'sdi.fail.COMPANY_ELSEWHERE': 'la tua partita IVA è registrata su un altro account Invoicetronic',
  'sdi.fail.REQUEST': 'Invoicetronic ha rifiutato la richiesta',
  'sdi.fail.KEY': 'la chiave non è valida o non ha i permessi',
  'sdi.fail.USAGE_LIMIT': 'hai raggiunto il limite del tuo piano Invoicetronic',
  'sdi.fail.KEY_CHANGED': 'la chiave attuale è di un altro ambiente',
  'sdi.fail.UNREACHABLE': 'Invoicetronic non ha risposto dopo più tentativi',
  'sdi.fail.NAME_TAKEN': 'il nome del file è già usato: aggiorna la numerazione in Integrazioni',
  'sdi.fail.NO_KEY': 'la chiave è stata rimossa',
  'sdi.fail.MODULE_OFF': 'il modulo è stato disattivato',
  'sdi.fail.NOT_FOUND': 'Invoicetronic non trova più l’invio',
  'sdi.fail.OTHER': 'errore sconosciuto',
  'sdi.pollStopped': 'L’esito non si legge più ({reason}): controllalo in Invoicetronic.',
  'sdi.pollEnded': 'Nessun esito dopo 15 giorni: controllalo in Invoicetronic.',
  'sdi.errors': 'Codici dello SdI',
  'sdi.managed': 'Lo stato «inviata» lo dà lo SdI.',

  'sdi.inbox.link': 'Fatture ricevute',
  'sdi.inbox.title': 'Fatture ricevute',
  'sdi.inbox.lead':
    'Le fatture dei fornitori arrivate allo SdI per la tua partita IVA, lette da Invoicetronic ogni ora. Rotta tiene solo i dati dell’elenco, per 24 mesi; il file si scarica da Invoicetronic quando serve e non resta in Rotta.',
  'sdi.inbox.empty': 'Nessuna fattura ricevuta.',
  'sdi.inbox.received': 'Ricevuta il {date}',
  'sdi.inbox.doc': 'n. {number} del {date}',
  'sdi.inbox.carrier': 'Subvettore',
  'sdi.inbox.test': 'Prova',
  'sdi.inbox.download': 'Scarica il file',
  'sdi.inbox.downloaded': 'Scaricata il {date}',
  'sdi.inbox.confirmTitle': 'Scaricare il file?',
  'sdi.inbox.confirmText':
    'Il file arriva da Invoicetronic: il primo scaricamento può contare come operazione del tuo piano. Rotta non lo conserva.',
  'sdi.inbox.supportNo': 'Il supporto della piattaforma non scarica i file delle fatture ricevute.',
};
