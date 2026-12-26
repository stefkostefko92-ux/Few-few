/** Arrivo stimato dalle posizioni e arrivo in zona (SPEC inv. 107, modulo GPS_ETA) — italiano (le chiavi). */
export const etaIt = {
  'eta.legend': 'Arrivo stimato e arrivo in zona',
  'eta.hint':
    "Usano solo le posizioni già accettate: nessuna posizione in più, nessuna valutazione dell'autista. La stima e l'arrivo in zona sono indicativi.",
  'eta.moduleOff':
    'Attiva prima il modulo «Arrivi stimati» in Impostazioni → Posizione degli autisti: si attiva accettando la versione dell’accordo che descrive questi usi.',
  'eta.fromPositions': "Calcola l'arrivo stimato dalle ultime posizioni accettate",
  'eta.arrival': 'Segna quando il camion arriva vicino a una fermata',
  'eta.radius': 'Raggio della zona (m, 100–1000)',
  'eta.clause': "Clausola dell'accordo o dell'autorizzazione che prevede questi usi",
  'eta.summaryOn': 'Arrivo stimato dalle posizioni attivo ({clause}).',
  'eta.summaryOff': 'Arrivo stimato dalle posizioni non attivo.',
  'eta.arrivalOn':
    'Arrivo in zona entro {radius} m: lo vedono solo i ruoli che vedono le posizioni.',
  'eta.arrivalOff': 'Arrivo in zona non attivo.',
  'eta.board': 'Arrivo stimato {time}',
  'eta.near': 'In zona (indicativo)',
  'eta.err.POSITION_USE_CLAUSE_REQUIRED':
    "Per l'arrivo stimato o l'arrivo in zona serve la clausola dell'accordo o dell'autorizzazione.",
  'eta.err.ARRIVAL_NEEDS_VIEWERS':
    "L'arrivo in zona lo vedono solo i ruoli che vedono le posizioni: scegline almeno uno.",
  'eta.err.MODULE_OFF': 'Il modulo «Arrivi stimati» non è attivo: attivalo e riprova.',
  'eta.mod.title': 'Arrivi stimati',
  'eta.mod.intro':
    "Con il modulo attivo il titolare può usare le posizioni già raccolte anche per stimare l'orario di arrivo alle fermate e per segnare quando il camion è vicino a una fermata. Sono usi ulteriori delle posizioni: servono una clausola dell'accordo sindacale o dell'autorizzazione che li preveda e l'informativa agli autisti (art. 13 GDPR, art. 4, c. 3 L. 300/1970 e art. 1-bis D.Lgs. 152/1997). Al cliente arriva solo l'orario arrotondato al quarto d'ora successivo, mai la posizione. Le stime si cancellano con le posizioni e quando la fermata è chiusa. Si attiva accettando la versione dell'accordo sul trattamento dei dati che lo descrive.",
  'eta.mod.enabled': 'Arrivi stimati attivi (accordo versione {v}).',
  'eta.mod.disableHint':
    "Se lo disattivi, l'arrivo stimato e l'arrivo in zona si spengono nelle regole GPS e le stime già calcolate si cancellano subito.",
  'eta.mod.enable': 'Attiva arrivi stimati',
  'eta.mod.disable': 'Disattiva arrivi stimati',
} as const;
