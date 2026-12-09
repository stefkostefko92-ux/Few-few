/** Commesse da documenti: la bozza dall’IA, da controllare e salvare (SPEC inv. 108) — italiano. */
export const aiIt = {
  'aid.action': 'Da documento',
  'aid.title': 'Commessa da un documento',
  'aid.lead':
    'Carica l’ordine del cliente in PDF o incolla il testo dell’email: Rotta prepara una bozza di commessa da controllare. Non si salva nulla finché non premi «Salva commessa».',
  'aid.tab.pdf': 'PDF',
  'aid.tab.text': 'Testo dell’email',
  'aid.pdf': 'Ordine in PDF (fino a 10 MB)',
  'aid.text': 'Testo dell’email',
  'aid.textHint':
    'Copia il testo dal programma di posta, fino a 20 000 caratteri. Un allegato si carica come PDF.',
  'aid.privacy':
    'Il documento è letto dal modello Claude su Google Cloud Vertex AI, nella regione UE, solo per preparare la bozza. Rotta non conserva né il documento né la bozza.',
  'aid.run': 'Prepara la bozza',
  'aid.running': 'Lettura del documento: può richiedere fino a un minuto.',
  'aid.banner': 'Bozza proposta dall’IA: controlla ogni campo prima di salvare.',
  'aid.notes': 'Dal documento del cliente, non verificato dall’ufficio',
  'aid.stopWarnings': 'Fermata {n}: da controllare',
  'aid.inField': '{field} — {text}',
  'aid.f.windowFrom': 'Orario da',
  'aid.f.windowTo': 'Orario a',
  'aid.f.packageCount': 'Colli',
  'aid.f.grossWeightGrams': 'Peso',
  'aid.f.palletType': 'Pallet',
  'aid.w.CUSTOMER_NOT_FOUND': 'Cliente non trovato in anagrafica: sceglilo dall’elenco.',
  'aid.w.BAD_DATE': 'Data o ora non valida: il campo è vuoto.',
  'aid.w.BAD_PRICE': 'Prezzo non leggibile: il campo è vuoto.',
  'aid.w.BAD_NUMBER': 'Numero fuori dai limiti: il campo è vuoto.',
  'aid.w.PALLETS_INCOMPLETE': 'Pallet senza tipo o senza numero: i campi sono vuoti.',
  'aid.w.STOP_INCOMPLETE':
    'Una fermata senza nome o senza indirizzo non è stata inserita: controlla il documento.',
  'aid.w.TOO_MANY_STOPS': 'Il documento ha più di 50 fermate: ci sono solo le prime 50.',
  'aid.w.DELIVERY_MISSING': 'Nel documento non c’è uno scarico: aggiungilo prima di salvare.',
  'aid.w.STOP_OTHER_DAY':
    'Il documento indica per questa fermata un giorno diverso dalla commessa: l’orario non è stato inserito.',
  'aid.w.other': 'Controlla questo dato nel documento.',
  'aid.err.EMPTY': 'Scegli un PDF o incolla il testo dell’email.',
  'aid.err.NOT_PDF': 'Il file non è un PDF.',
  'aid.err.TOO_LARGE': 'Il PDF supera 10 MB.',
  'aid.err.MODULE_OFF':
    'Le commesse da documenti non sono attive. Le attiva il titolare in Integrazioni.',
  'aid.err.AI_NOT_CONFIGURED':
    'Il servizio non è ancora disponibile. Inserisci la commessa a mano e riprova più tardi.',
  'aid.err.AI_REFUSED':
    'Il modello non ha elaborato questo documento. Inserisci la commessa a mano.',
  'aid.err.AI_TRUNCATED':
    'Il documento è troppo lungo per una sola commessa. Caricane una parte o inseriscila a mano.',
  'aid.err.AI_UNREADABLE': 'La risposta del modello non era leggibile. Riprova.',
  'aid.err.AI_INPUT_REJECTED':
    'Il documento non si può leggere: forse è danneggiato o protetto da password.',
  'aid.err.AI_BUSY': 'Il servizio è occupato. Riprova tra qualche minuto.',
  'aid.err.AI_UNAVAILABLE': 'Il servizio non risponde. Riprova più tardi.',
  'aid.err.AI_DAILY_LIMIT':
    'L’azienda ha raggiunto il numero massimo di documenti per oggi. Riprova domani.',
  'aid.err.AI_PLATFORM_LIMIT':
    'Il servizio ha raggiunto il numero massimo di documenti per oggi. Inserisci la commessa a mano o riprova domani.',
  'aid.mark': 'Da bozza IA',
  'aid.markHint': 'Salvata da una bozza proposta dall’IA e controllata in ufficio.',
  'aid.mod.title': 'Commesse da documenti',
  'aid.mod.intro':
    'Carichi l’ordine del cliente (PDF o testo dell’email) e Rotta propone una bozza di commessa da controllare e salvare. Il documento è letto dal modello Claude su Google Cloud Vertex AI, nella regione UE, solo per preparare la bozza: Google Cloud EMEA Limited è un sub-responsabile. Rotta non conserva né il documento né la bozza; nel registro resta solo che una lettura c’è stata, senza contenuto. La bozza è una proposta dell’IA: decide chi la controlla. Si attiva accettando la versione dell’accordo sul trattamento dei dati che la descrive.',
  'aid.mod.enabled': 'Commesse da documenti attive (accordo versione {v}).',
  'aid.mod.disableHint':
    'Se le disattivi, il pulsante «Da documento» sparisce; le commesse già salvate restano.',
  'aid.mod.enable': 'Attiva le commesse da documenti',
  'aid.mod.disable': 'Disattiva le commesse da documenti',
  'aid.off': 'Le commesse da documenti non sono attive. Le attiva il titolare.',
} as const;
