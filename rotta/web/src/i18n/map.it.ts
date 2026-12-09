/** Картата (SPEC инв. 75, 80) — италиански (ключовете). */
export const mapIt = {
  'nav.map': 'Mappa',
  'map.title': 'Mappa del giorno',
  'map.date': 'Giorno',
  'map.zoomIn': 'Ingrandisci',
  'map.zoomOut': 'Riduci',
  'map.missing': 'Tappe fuori dalla mappa, senza coordinate: {n}',
  'map.noTiles': 'La mappa non è ancora installata sul server (deploy/tiles/setup.sh).',
  'map.missing.lead':
    'Di solito l’indirizzo è incompleto o non è stato trovato. Correggilo nel viaggio, oppure cerca di nuovo gli indirizzi.',
  'map.missing.trip': 'Viaggio {ref}',
  'map.missing.open': 'Apri il viaggio',
  'map.missing.retry': 'Cerca di nuovo gli indirizzi',
  'map.missing.queued':
    '{n} indirizzi in ricerca: la mappa si aggiorna tra poco. Se una tappa resta senza punto, correggi l’indirizzo nel viaggio.',
  'map.missing.queued.one':
    '{n} indirizzo in ricerca: la mappa si aggiorna tra poco. Se la tappa resta senza punto, correggi l’indirizzo nel viaggio.',
  'map.missing.range': 'Si possono cercare di nuovo solo i viaggi entro 31 giorni da oggi.',
  'map.missing.already':
    'Questi indirizzi sono stati cercati nelle ultime 24 ore. Se non vengono trovati, correggili nel viaggio.',
  'map.missing.off':
    'La ricerca degli indirizzi non è attiva sul server: serve la chiave OpenCage nel pannello master.',
  'map.live.title': 'Autisti in viaggio',
  'map.live.none': 'In questo momento nessun autista ha il GPS acceso.',
  'map.live.at': 'Posizione alle {time}',
  'map.live.stale': 'Nessun segnale dalle {time}',
  'map.live.waiting': 'GPS acceso, ancora nessuna posizione',
  'map.live.break': 'In pausa: la posizione non viene registrata',
  'map.live.show': 'Mostra {name} sulla mappa',
  'map.live.audit': 'Ogni consultazione delle posizioni resta nel registro delle attività.',
  'map.live.otherDay':
    'La posizione dal vivo si vede solo sulla mappa di oggi. Il percorso di un viaggio è nel suo dettaglio.',
  'map.live.off':
    'Il GPS non è attivo: lo attiva il titolare in Impostazioni, Posizione degli autisti.',
  'map.live.noRole':
    'La posizione dal vivo la vedono solo i ruoli scelti dal titolare nelle regole GPS.',
  'track.title': 'Percorso GPS',
  'track.lead':
    'Le posizioni registrate dal telefono durante il viaggio. Ogni consultazione resta nel registro delle attività.',
  'track.show': 'Mostra il percorso GPS',
  'track.empty':
    'Nessuna posizione: il GPS non era attivo durante il viaggio, oppure le posizioni sono già state cancellate dopo i giorni previsti dalle regole.',
  'track.refresh': 'Aggiorna',
  'track.denied': 'Il percorso lo vedono solo i ruoli scelti dal titolare nelle regole GPS.',
};
