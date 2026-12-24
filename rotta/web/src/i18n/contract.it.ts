/** Contratto dal pannello master e fine del contratto (SPEC inv. 31, 67). */
export const contractIt = {
  'contract.button': 'Contratto',
  'contract.blank': 'Contratto per un’azienda non ancora creata',
  'contract.title': 'Contratto di abbonamento',
  'contract.titleFor': 'Contratto — {name}',
  'contract.lead':
    'I dati di Carbon Stealth VCC sono già nel contratto: completa solo quelli dell’azienda cliente. Il PDF contiene le condizioni, l’accordo art. 28 GDPR e gli spazi per le firme.',
  'contract.ragioneSociale': 'Ragione sociale',
  'contract.partitaIva': 'Partita IVA o EIK',
  'contract.partitaIvaHint': 'Es. IT01234567890; per imprese bulgare senza IVA l’EIK di 9 cifre.',
  'contract.sedeLegale': 'Sede legale (indirizzo completo)',
  'contract.codiceFiscale': 'Codice fiscale (se diverso)',
  'contract.email': 'Email',
  'contract.pec': 'PEC (facoltativa)',
  'contract.rappresentante': 'Legale rappresentante',
  'contract.qualifica': 'In qualità di',
  'contract.download': 'Scarica il contratto (PDF)',
  'contract.err':
    'Controlla i dati: la partita IVA deve essere UE con il prefisso del paese, oppure un EIK bulgaro.',
  'contract.useBuiltIn': 'Usa i testi di Rotta (versione {version})',

  'closure.title': 'Fine del contratto',
  'closure.lead':
    'Chiedi la cessazione: per 60 giorni puoi ancora esportare i dati e passare a un altro fornitore; poi tutti i dati dell’azienda sono cancellati. Fino ad allora puoi annullare.',
  'closure.name': 'Scrivi il nome dell’azienda: {name}',
  'closure.request': 'Chiedi la cessazione',
  'closure.scheduled':
    'Cessazione chiesta: i dati saranno cancellati il {at}. Esporta prima ciò che ti serve.',
  'closure.cancel': 'Annulla la cessazione',
  'closure.err.name': 'Il nome non corrisponde.',
  'closure.err.reauth': 'Password o codice non validi.',
  'closure.err.already': 'La cessazione è già stata chiesta.',
} as const;
