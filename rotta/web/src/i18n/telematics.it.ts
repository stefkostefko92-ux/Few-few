/** Telematica del veicolo (SPEC inv. 109, modulo TELEMATICS) — italiano (le chiavi). */
export const teleIt = {
  'tele.title': 'Telematica del veicolo',
  'tele.off': 'Il modulo «Telematica del veicolo» non è attivo. Può attivarlo solo il titolare.',
  'tele.mod.intro':
    "Con il modulo attivo Rotta legge dal vostro account Webfleet o Geotab la posizione del camion, solo mentre l'autista ha aperto la sessione del viaggio nell'app e non è in pausa. Le posizioni seguono le stesse regole di quelle del telefono (frequenza, conservazione, chi le vede) e sono segnate come «dal camion». Rotta legge soltanto: numero del dispositivo, coordinate e ora; niente autista, velocità, carburante o chilometri. Il contratto con il fornitore della telematica è vostro: il fornitore non è un nostro subfornitore. Servono una clausola dell'accordo sindacale o dell'autorizzazione che preveda questa lettura e l'informativa agli autisti (art. 13 GDPR, art. 4 L. 300/1970, art. 1-bis D.Lgs. 152/1997). Si attiva accettando la versione dell'accordo sul trattamento dei dati che la descrive.",
  'tele.mod.enabled': 'Telematica del veicolo attiva (accordo versione {v}).',
  'tele.mod.disableHint':
    'Se lo disattivi, le credenziali del fornitore si cancellano subito e la lettura dal camion si spegne nelle regole GPS. Le posizioni già accettate restano fino alla loro scadenza.',
  'tele.mod.enable': 'Attiva la telematica',
  'tele.mod.disable': 'Disattiva la telematica',
  'tele.account.title': 'Account del fornitore',
  'tele.account.none': 'Nessun account collegato.',
  'tele.account.current': '{provider}, account {label}, utente {username}: salvato il {date}.',
  'tele.account.lastOk': 'Ultima lettura riuscita: {date}.',
  'tele.account.paused':
    'Lettura sospesa: il fornitore ha rifiutato le credenziali. Salvale di nuovo per riprendere.',
  'tele.account.err.RATE_LIMITED':
    "L'ultima lettura ha superato il limite del fornitore: Rotta riprova tra 5 minuti.",
  'tele.account.err.UNAVAILABLE': "L'ultima lettura non è riuscita: il fornitore non ha risposto.",
  'tele.account.err.BAD_RESPONSE':
    "L'ultima lettura non è riuscita: risposta del fornitore non valida.",
  'tele.account.err.AUTH_FAILED': "L'ultima lettura non è riuscita: credenziali rifiutate.",
  'tele.provider': 'Fornitore',
  'tele.f.account': 'Account',
  'tele.f.database': 'Database',
  'tele.f.username': 'Utente API',
  'tele.f.password': "Password dell'utente API",
  'tele.f.apiKey': 'Chiave API',
  'tele.f.hint':
    'Usa un utente dedicato a Rotta con permessi di sola lettura. Rotta controlla le credenziali con una lettura dei dispositivi, le conserva cifrate e non le mostra più.',
  'tele.account.save': 'Verifica e salva',
  'tele.account.replace': 'Sostituisci le credenziali',
  'tele.account.saved': 'Credenziali verificate e salvate.',
  'tele.account.ownerOnly': 'Le credenziali le salva solo il titolare.',
  'tele.account.remove': 'Rimuovi le credenziali',
  'tele.account.removeTitle': 'Rimuovere le credenziali del fornitore?',
  'tele.account.removeText':
    'Rotta smette subito di leggere dal camion. Le posizioni già accettate restano fino alla loro scadenza.',
  'tele.units.title': 'Camion e dispositivi',
  'tele.units.hint':
    'Collega ogni camion al suo dispositivo. Dal fornitore Rotta legge solo numero, nome e targa dei dispositivi, senza posizioni, e non li conserva.',
  'tele.units.read': 'Leggi i dispositivi',
  'tele.units.empty': 'Il fornitore non ha restituito dispositivi.',
  'tele.units.none': 'Non collegato',
  'tele.units.for': 'Dispositivo di {plate}',
  'tele.units.linked': 'Collegato a {unit}',
  'tele.units.saved': 'Collegamento salvato.',
  'tele.units.noTrucks': 'Nessun camion in Mezzi.',
  'tele.gps.legend': 'Posizioni dal dispositivo del camion',
  'tele.gps.moduleOff':
    'Attiva prima il modulo «Telematica del veicolo» in Integrazioni, poi salva le credenziali del fornitore.',
  'tele.gps.hint':
    "Solo durante la sessione aperta dall'autista e mai in pausa, con le stesse regole delle posizioni dal telefono. Nessuna valutazione dell'autista.",
  'tele.gps.flag': "Leggi le posizioni dal dispositivo del camion durante la sessione dell'autista",
  'tele.gps.clause':
    "Clausola dell'accordo o dell'autorizzazione che prevede la lettura dal dispositivo del camion",
  'tele.gps.summaryOn': 'Posizioni dal dispositivo del camion attive ({clause}).',
  'tele.gps.summaryOff': 'Posizioni dal dispositivo del camion non attive.',
  'tele.err.TELEMATICS_AUTH_FAILED':
    'Il fornitore ha rifiutato le credenziali: controlla account, utente, password e chiave.',
  'tele.err.TELEMATICS_UNREACHABLE': 'Il fornitore non risponde: riprova tra qualche minuto.',
  'tele.err.TELEMATICS_BUSY': 'Il fornitore limita le letture: riprova tra qualche secondo.',
  'tele.err.TELEMATICS_UNIT_TAKEN': 'Questo dispositivo è già collegato a un altro camion.',
  'tele.err.TELEMATICS_CLAUSE_REQUIRED':
    "Per la lettura dal dispositivo del camion serve la clausola dell'accordo o dell'autorizzazione.",
  'tele.err.MODULE_OFF': 'Il modulo «Telematica del veicolo» non è attivo: attivalo e riprova.',
} as const;
