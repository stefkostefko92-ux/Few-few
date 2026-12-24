/** Tachigrafo (SPEC inv. 69). */
export const tachoIt = {
  'nav.tacho': 'Tachigrafo',
  'tacho.title': 'Tachigrafo e tempi di guida',
  'tacho.driver': 'Autista',
  'tacho.from': 'Dal',
  'tacho.to': 'Al',
  'tacho.upload': 'Carica il file della carta',
  'tacho.uploadHint':
    'File scaricato dalla carta tachigrafica (.ddd, .c1b, .tgd, .esm). La scadenza dello scarico si sposta da sola di 28 giorni.',
  'tacho.uploading': 'Caricamento…',
  'tacho.imported': 'Caricato: {n} attività dal {from} al {to}.',
  'tacho.nameMismatch':
    'Attenzione: la carta è intestata a {holder}, non a questo autista. Controlla di aver scelto l’autista giusto.',
  'tacho.err.NOT_DRIVER_CARD':
    'Questo non è un file di carta del conducente (forse è del veicolo o di un altro tipo).',
  'tacho.err.CARD_FILE': 'Il file della carta è incompleto o danneggiato. Scaricalo di nuovo.',
  'tacho.err.TOO_LARGE': 'Il file supera 2 MB: non è un file della carta del conducente.',
  'tacho.err.span': 'Periodo massimo: {n} giorni.',
  'tacho.pickDriver': 'Scegli prima l’autista: il file si collega alla sua carta.',
  'tacho.err.ALREADY_IMPORTED': 'Questo file è già stato caricato.',
  'tacho.none': 'Nessun dato per questo periodo. Carica il file della carta dell’autista.',
  'tacho.lastImport': 'Ultimo caricamento: {at}',
  'tacho.total': 'Guida nel periodo: {h}',
  'tacho.disclaimer':
    'Calcolo indicativo secondo il Reg. (CE) 561/2006, per pianificare: fa fede l’analisi ufficiale del tachigrafo.',
  'tacho.days': '{n} giorni',
  'tacho.days.one': '{n} giorno',
  'tacho.ok': 'Nessuna possibile infrazione nel periodo.',
  'tacho.infringements': 'Possibili infrazioni',
  'tacho.kind.DRIVING': 'Guida',
  'tacho.kind.WORK': 'Altro lavoro',
  'tacho.kind.AVAILABLE': 'Disponibilità',
  'tacho.kind.REST': 'Riposo',
  'tacho.kind.UNKNOWN': 'Carta non inserita',
  'tacho.inf.CONTINUOUS_DRIVING':
    'Guida continua di {value} senza la pausa di 45 minuti (massimo 4 h 30)',
  'tacho.inf.DAILY_DRIVING': 'Guida giornaliera di {value} (massimo 10 h)',
  'tacho.inf.DAILY_DRIVING_EXTENSIONS':
    '{n} giorni oltre le 9 h nella stessa settimana (massimo 2)',
  'tacho.inf.WEEKLY_DRIVING': 'Guida settimanale di {value} (massimo 56 h)',
  'tacho.inf.FORTNIGHT_DRIVING': 'Guida in due settimane di {value} (massimo 90 h)',
  'tacho.inf.DAILY_REST': 'Riposo giornaliero di soli {value} nelle 24 ore (minimo 9 h)',
  'tacho.inf.WEEKLY_REST': 'Riposo settimanale dopo {value} dal precedente (massimo 6 giorni)',
} as const;
