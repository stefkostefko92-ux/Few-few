import { billingIt } from './billing.it';
import { contractIt } from './contract.it';
import { noticeIt } from './notice.it';
import { deadlinesIt } from './deadlines.it';
import { tachoIt } from './tacho.it';
import { documentsIt } from './documents.it';
import { invoicesIt } from './invoices.it';
import { marginIt } from './margin.it';
import { portalIt } from './portal.it';
import { mapIt } from './map.it';
import { assignIt } from './assign.it';
import { deliveriesIt } from './deliveries.it';
import { reportsIt } from './reports.it';
import { registryImportIt } from './registry-import.it';
import { routeIt } from './route.it';
import { commesseIt } from './commesse.it';
import { planningIt } from './planning.it';
import { stopDetailIt } from './stop-detail.it';
import { readReceiptsIt } from './read-receipts.it';
import { depotIt } from './depot.it';
import { fuelIt } from './fuel.it';
import { payrollIt } from './payroll.it';
import { absencesIt } from './absences.it';
import { trasferteIt } from './trasferte.it';
import { maintenanceIt } from './maintenance.it';
import { paymentsIt } from './payments.it';
import { etaIt } from './eta.it';
import { teleIt } from './telematics.it';
import { masterIt } from './master.it';
import { tripsIt } from './trips.it';
import { teamIt } from './team.it';
import { setupIt } from './setup.it';
import { tariffsIt } from './tariffs.it';
import { optimizeIt } from './optimize.it';
import { palletsIt } from './pallets.it';
import { fuelTollIt } from './fueltoll.it';
import { integrationsIt } from './integrations.it';
import { sdiIt } from './sdi.it';
import { aiIt } from './ai.it';

/** Italiano — la fonte delle chiavi: en e bg devono avere le stesse (verificato dal compilatore). */
export const it = {
  appName: 'Rotta',
  'common.save': 'Salva',
  'common.cancel': 'Annulla',
  'common.close': 'Chiudi',
  'common.loading': 'Caricamento…',
  'common.pageFailed':
    'Non è stato possibile caricare la pagina: probabilmente è uscita una nuova versione di Rotta. Ricarica per aggiornarla.',
  'common.reload': 'Ricarica',
  'common.retry': 'Riprova',
  'common.add': 'Aggiungi',
  'common.edit': 'Modifica',
  'common.copy': 'Copia',
  'common.copied': 'Copiato',
  'common.copyFailed': 'Copia non riuscita: seleziona il link e copialo a mano.',
  'common.done': 'Fatto',
  'common.none': 'Nessuno',
  'common.optional': 'facoltativo',
  'common.search': 'Cerca',
  'common.noMatches': 'Nessun risultato per «{q}».',
  'error.generic': 'Qualcosa non ha funzionato. Riprova tra poco.',
  'error.offline': 'Nessuna connessione con il server.',
  'error.forbidden': 'Il tuo ruolo non può fare questa operazione.',
  'error.notFound': 'Non trovato: forse è stato tolto da un collega.',
  'error.validation': 'Controlla i campi evidenziati.',
  'error.expired': 'Abbonamento scaduto: i dati si possono leggere, non modificare.',
  'error.rateLimited': 'Troppi tentativi. Aspetta un minuto e riprova.',

  'login.title': "Accedi all'ufficio",
  'login.lead': 'Pianifica i viaggi e segui le consegne del giorno.',
  'login.language': 'Lingua',
  'login.email': 'Email',
  'login.password': 'Password',
  'login.submit': 'Accedi',
  'login.working': 'Accesso…',
  'login.err.invalid': 'Email o password errati.',
  'login.err.noOffice': "Questo account non ha accesso all'ufficio. Gli autisti usano l'app Rotta.",
  'login.err.changePassword':
    "Questo account usa una password temporanea: cambiala prima dall'app.",
  'login.err.rate': 'Troppi tentativi. Riprova tra qualche minuto.',
  'totp.title': 'Codice di verifica',
  'totp.lead': "Apri l'app di autenticazione e scrivi il codice di 6 cifre.",
  'totp.setupTitle': 'Attiva la verifica in due passaggi',
  'totp.setupLead':
    "Inquadra il codice con l'app di autenticazione (per esempio Google Authenticator), poi scrivi il codice che compare.",
  'totp.code': 'Codice',
  'totp.submit': 'Verifica',
  'totp.manualKey': 'Non riesci a inquadrare il codice? Inserisci questa chiave nell’app:',
  'totp.back': 'Torna indietro',
  'totp.err': 'Codice non valido o già usato. Aspetta il prossimo e riprova.',

  'nav.today': 'Oggi',
  'nav.plan': 'Piano',
  'nav.trips': 'Viaggi',
  'nav.drivers': 'Autisti',
  'nav.fleet': 'Mezzi',
  'nav.customers': 'Clienti',
  'nav.settings': 'Impostazioni',
  'nav.logout': 'Esci',
  // Групите на страничното меню (Shell.tsx).
  'nav.group.work': 'Operativo',
  'nav.group.talk': 'Comunicazioni',
  'nav.group.records': 'Anagrafiche',
  'nav.group.checks': 'Controlli',
  'nav.group.admin': 'Amministrazione',
  'nav.group.account': 'Account',
  'live.on': 'Dal vivo',
  'live.off': 'Riconnessione…',
  'company.switch': 'Cambia azienda',

  'date.prev': 'Giorno prima',
  'date.next': 'Giorno dopo',
  'date.today': 'Oggi',
  'date.weekPrev': 'Settimana prima',
  'date.weekNext': 'Settimana dopo',
  'date.thisWeek': 'Questa settimana',

  'board.title': 'Oggi',
  'board.stopsDone': 'fermate chiuse',
  'board.late': 'in ritardo',
  'board.failed': 'con problemi',
  'board.onRoad': 'autisti in viaggio',
  'board.empty': 'Nessun viaggio per questo giorno.',
  'board.noDriver': 'Senza autista',
  'board.noVehicle': 'Senza mezzo',
  'board.liveHidden': 'Lo stato del viaggio lo vedono solo i ruoli scelti dal titolare.',

  'fleet.title': 'Mezzi',
  'fleet.vehicles': 'Motrici',
  'fleet.trailers': 'Rimorchi',
  'fleet.plate': 'Targa',
  'fleet.description': 'Descrizione',
  'fleet.new': 'Aggiungi mezzo',
  'fleet.empty': 'Ancora nessun mezzo.',
  'fleet.plateHint': 'Da 2 a 15 caratteri: lettere, numeri, spazi o trattini.',
  'fleet.err.plate': 'Targa non valida: usa da 2 a 15 lettere, numeri, spazi o trattini.',
  'fleet.err.PLATE_EXISTS': 'Questa targa è già registrata.',

  'customers.title': 'Clienti',
  'customers.new': 'Nuovo cliente',
  'customers.empty': 'Ancora nessun cliente.',
  'customers.name': 'Ragione sociale',
  'customers.vat': 'Partita IVA',
  'customers.email': 'Email',
  'customers.phone': 'Telefono',
  'customers.address': 'Indirizzo',
  'customers.podEmail': 'Invia la prova di consegna via email',
  'customers.podEmailLead':
    "Dopo ogni consegna il cliente riceve il PDF con firma e foto all'indirizzo qui sopra.",
  'nav.km': 'Km',
  'nav.master': 'Master',
  'sub.trial': 'Prova gratuita fino al {at}.',
  'sub.soon': "L'abbonamento scade il {at}.",
  'sub.expired':
    'Abbonamento scaduto il {at}: puoi vedere ed esportare i dati, ma non crearne di nuovi.',
  'customers.search': 'Cerca un cliente',

  'export.title': 'Esporta tutti i dati',
  'export.lead':
    "Un archivio con tutti i dati dell'azienda (Data Act). Si scarica una volta, entro 24 ore.",
  'export.start': "Prepara l'archivio",
  'export.QUEUED': 'In coda…',
  'export.RUNNING': 'In preparazione…',
  'export.READY': 'Pronto da scaricare',
  'export.FAILED': 'Non riuscito. Riprova.',
  'export.download': 'Scarica',
  'export.downloaded': 'Scaricato.',
  'nav.messages': 'Messaggi',
  'chat.title': 'Messaggi',
  'chat.pick': 'Scegli un autista per leggere i messaggi.',
  'chat.empty': 'Nessun messaggio. Scrivi il primo.',
  'chat.none': 'Ancora nessun autista.',
  'chat.placeholder': 'Scrivi a {name}…',
  'chat.send': 'Invia',
  'chat.readOnly': 'Il tuo ruolo può solo leggere i messaggi.',
  'chat.read': 'Letto',
  'chat.delivered': 'Inviato',
  'chat.inactive': 'Autista disattivato: non riceve più messaggi.',
  'chat.retention': 'I messaggi si cancellano da soli dopo 90 giorni.',
  'chat.unread': '{n} da leggere',
  'chat.unread.one': '{n} da leggere',
  'chat.open': "Scrivi all'autista",
  'chat.sendFailed': 'Messaggio non inviato. Riprova.',
  'chat.keys': 'Invio manda il messaggio, Maiusc+Invio va a capo.',
  ...masterIt,
  ...tripsIt,
  ...teamIt,
  ...setupIt,
  ...tariffsIt,
  ...optimizeIt,
  ...palletsIt,
  ...fuelTollIt,
  ...integrationsIt,
  ...sdiIt,
  ...aiIt,
  ...billingIt,
  ...contractIt,
  ...noticeIt,
  ...deadlinesIt,
  ...tachoIt,
  ...documentsIt,
  ...invoicesIt,
  ...marginIt,
  ...portalIt,
  ...mapIt,
  ...assignIt,
  ...deliveriesIt,
  ...reportsIt,
  ...registryImportIt,
  ...routeIt,
  ...commesseIt,
  ...planningIt,
  ...stopDetailIt,
  ...readReceiptsIt,
  ...depotIt,
  ...fuelIt,
  ...payrollIt,
  ...absencesIt,
  ...trasferteIt,
  ...maintenanceIt,
  ...paymentsIt,
  ...etaIt,
  ...teleIt,
} as const;

export type MessageKey = keyof typeof it;
export type Messages = Record<MessageKey, string>;
