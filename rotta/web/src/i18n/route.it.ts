/** Il percorso dell'autista e il motivo di ogni consultazione (SPEC inv. 83) — italiano (le chiavi). */
export const routeIt = {
  'purpose.label': 'Motivo della consultazione',
  'purpose.choose': 'Scegli il motivo',
  'purpose.OPERATIONS': 'Organizzazione del servizio',
  'purpose.SAFETY': "Sicurezza dell'autista o emergenza",
  'purpose.ASSET': 'Tutela del mezzo e del carico',
  'purpose.CUSTOMER_CLAIM': 'Reclamo di un cliente su una consegna',
  'purpose.lead': 'Il motivo resta nel registro delle attività insieme alla consultazione.',
  'purpose.none':
    'Il titolare non ha ancora scelto i motivi di consultazione nelle regole GPS: senza un motivo le posizioni non si leggono.',
  'purpose.denied':
    'Questo motivo non è più tra quelli ammessi dal titolare. Ricarica la pagina e scegline un altro.',
  'track.off': 'Il titolare non ha attivato la visualizzazione del percorso nelle regole GPS.',
  'track.points': '{n} posizioni dalle {from} alle {to}.',
  'track.kmRoad': 'Circa {km} km su strada (stima): non usarli per stipendi o fatture.',
  'track.kmStraight':
    'Circa {km} km in linea retta tra le posizioni (stima): non usarli per stipendi o fatture.',
  'track.reconstructed': 'Percorso ricostruito su strada — stima, non misurato.',
  'track.unavailable':
    'La ricostruzione su strada non è disponibile ora: tra le posizioni ci sono linee rette.',
  'track.gaps': 'La linea si interrompe nelle pause, tra due sessioni e dove mancano posizioni.',
  'track.noDisciplinary': 'Non utilizzabile a fini disciplinari (art. 4, c. 3 L. 300/1970).',
  'track.evidence':
    "Uso disciplinare previsto dall'informativa per le posizioni di questo viaggio: contano solo i punti rilevati, non la ricostruzione.",
  'track.legend.road': 'Strada ricostruita (stima)',
  'track.legend.straight': 'Linea retta tra due posizioni',
  'track.legend.point': 'Posizione registrata',
  'gps.purposes': "Motivi di consultazione ammessi (dall'accordo o dall'autorizzazione)",
  'gps.purposesHint': 'Chi vede le posizioni sceglie uno di questi motivi a ogni consultazione.',
  'gps.route': 'Percorso dei viaggi',
  'gps.routeView': "Mostra all'ufficio il percorso dei viaggi",
  'gps.routeClause': "Clausola dell'accordo o dell'autorizzazione che lo prevede",
  'gps.routeReconstruction': 'Ricostruisci il percorso su strada (stima, non misurato)',
  'gps.disciplinaryUse':
    "L'informativa agli autisti prevede l'uso disciplinare (art. 4, c. 3 L. 300/1970)",
  'gps.disciplinaryHint':
    'Senza questa scelta il percorso porta la scritta «Non utilizzabile a fini disciplinari». Con la scelta vale solo per le posizioni raccolte da quando la attivi, e contano solo i punti rilevati, non la ricostruzione.',
  'gps.err.ROUTE_CLAUSE_REQUIRED':
    "Per mostrare il percorso serve la clausola dell'accordo o dell'autorizzazione.",
  'gps.err.RECONSTRUCTION_NEEDS_ROUTE':
    'La ricostruzione su strada si attiva solo insieme al percorso.',
  'gps.err.PURPOSES_REQUIRED':
    'Scegli almeno un motivo di consultazione: senza motivo nessuno vede le posizioni.',
  'settings.gpsPurposes': 'Motivi ammessi: {list}.',
  'settings.gpsNoPurposes': 'Nessun motivo di consultazione scelto: nessuno vede le posizioni.',
  'settings.routeOn': 'Percorso dei viaggi visibile ({clause}).',
  'settings.routeRebuilt': 'Il percorso è ricostruito su strada come stima.',
  'settings.routeOff': "Percorso dei viaggi non visibile all'ufficio.",
  'settings.disciplinaryOn':
    "Uso disciplinare previsto dall'informativa, per le posizioni raccolte da quando è attivo: contano solo i punti rilevati.",
  'settings.disciplinaryOff': 'Non utilizzabile a fini disciplinari.',
};
