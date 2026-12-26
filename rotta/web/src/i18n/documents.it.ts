/** Документите на превоза (SPEC инв. 70) — италиански (ключовете). */
export const documentsIt = {
  'settings.company': 'Dati aziendali',
  'company.lead':
    'Compaiono come vettore nella lettera di vettura e nella CMR. La partita IVA si cambia dall’abbonamento.',
  'company.name': 'Nome in Rotta',
  'company.vatNumber': 'Partita IVA',
  'company.legalName': 'Ragione sociale',
  'company.taxCode': 'Codice fiscale',
  'company.address': 'Indirizzo',
  'company.postalCode': 'CAP',
  'company.city': 'Comune',
  'company.province': 'Provincia',
  'company.country': 'Paese (ISO, 2 lettere)',
  'company.phone': 'Telefono',
  'company.email': 'Email',
  'company.pec': 'PEC',
  'company.alboNumber': 'Iscrizione Albo autotrasportatori',
  'company.save': 'Salva i dati aziendali',
  'company.saved': 'Dati aziendali salvati.',
  'company.err.INFO_CONTACT_MISSING':
    'Il modulo Presenze usa questa e-mail o PEC come contatto per i diritti degli autisti: inserisci prima un contatto privacy in Impostazioni → Paghe.',
  'company.invalid': 'Controlla i campi evidenziati: {fields}.',
  'company.err.taxCode':
    'Codice fiscale non valido: 11 cifre per una società, 16 caratteri per una persona. Controlla anche l’ultimo carattere.',
  'company.err.iban':
    'IBAN non valido: controlla le cifre (in Italia sono 27 caratteri, es. IT60 X054 …).',
  'company.err.province': 'Scrivi la sigla della provincia, es. MI.',
  'company.err.postalCode': 'Il CAP italiano ha 5 cifre.',
  'company.err.country': 'Due lettere, es. IT.',
  'company.err.email': 'Indirizzo email non valido.',
  'company.err.reaOffice': 'Sigla della provincia della Camera di commercio, es. MI.',
  'company.err.other': 'Valore non valido.',
  'editor.cmr': 'Dati per la lettera di vettura / CMR',
  'editor.cmrHint':
    'Se mancano, il mittente è il carico precedente del viaggio e il destinatario è questa tappa. I campi vuoti si compilano a mano sul foglio.',
  'editor.consignorName': 'Mittente',
  'editor.consignorAddress': 'Indirizzo del mittente',
  'editor.consigneeName': 'Destinatario (se diverso)',
  'editor.packaging': 'Imballaggio',
  'editor.marks': 'Marche e numeri',
  'editor.weightKg': 'Peso lordo (kg)',
  'editor.dangerousGoods': 'Merci pericolose (n. ONU e designazione)',
  'detail.consignment': 'Lettera di vettura (PDF)',
  'detail.documents': 'Documenti di trasporto',
  'detail.documentsLead':
    'La lettera di vettura si stampa in tre originali; diventa CMR quando carico e consegna sono in Paesi diversi.',
  'detail.eftiJson': 'Dati per piattaforma eFTI (JSON)',
  'detail.eftiNote':
    'Rotta non è una piattaforma eFTI certificata: il file serve per lo scambio con una piattaforma certificata.',
};
