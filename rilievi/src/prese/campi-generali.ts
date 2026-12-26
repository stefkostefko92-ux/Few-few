import { data, nota, scelta, spunte, testo, type Sezione } from './campi-tipi.js';

/**
 * Първите четири раздела на „Scheda presa impianto“: уредбата (колоните на списъка), клиентът, сградата и
 * договорът (с предаването от предишния поддържащ — от втория лист на собственика), идентификацията и табелата,
 * документите и периодичните проверки (с преписката по встъпването пред Общината — също от втория лист).
 */
export const SEZIONI_GENERALI: readonly Sezione[] = [
  {
    k: 'impianto',
    gruppi: [
      {
        k: 'identificativi',
        titolo: false,
        campi: [
          data('data'),
          testo('cliente', 200),
          testo('indirizzo', 200),
          testo('matricola', 40),
          testo('numeroImpianto', 20),
          testo('numeroFabbrica', 60),
          testo('tecnico'),
        ],
      },
    ],
  },
  {
    k: 'cliente',
    gruppi: [
      {
        k: 'proprieta',
        campi: [
          testo('amministratore'),
          testo('codiceFiscale', 20),
          testo('referente'),
          testo('referenteTelefono', 40),
          testo('referenteEmail', 120),
        ],
      },
      {
        k: 'edificio',
        campi: [
          testo('edificio'),
          scelta('destinazione', ['residenziale', 'uffici', 'albergo', 'sanitario', 'altro']),
          testo('orariAccesso'),
          testo('orariCustode'),
          testo('reperibile'),
          testo('pianiServiti', 20),
          testo('ascensoriSito', 20),
          scelta('traffico', ['basso', 'medio', 'alto']),
        ],
      },
      {
        k: 'contratto',
        campi: [
          testo('contratto', 80),
          data('dataFirma'),
          data('decorrenza'),
          scelta('motivo', [
            'nuovo',
            'cambioManutentore',
            'cambioProprieta',
            'riattivazione',
            'altro',
          ]),
        ],
      },
      {
        k: 'precedente',
        campi: [
          testo('precedente', 200),
          data('ultimoIntervento'),
          data('cessazione'),
          scelta('consegnaPrecedente', ['completa', 'parziale', 'nonAvvenuta', 'nonApplicabile']),
          nota('mancantiPrecedente', 1000),
        ],
      },
      {
        k: 'accessi',
        campi: [
          testo('chiaviRicevute', 200),
          testo('chiaviDa'),
          testo('chiaviMancanti', 200),
          spunte('accessi', ['localeMacchine', 'vano', 'fossa', 'tetto', 'quadro']),
          nota('rischiSito', 1000),
          testo('autorizzaAccesso'),
          testo('autorizzaTelefono', 40),
          testo('dataAccesso', 40),
        ],
      },
    ],
  },
  {
    k: 'identificazione',
    gruppi: [
      {
        k: 'dati',
        campi: [
          testo('codiceAziendale', 40),
          testo('costruttore'),
          testo('annoInstallazione', 10),
          data('messaEsercizio'),
          testo('modello'),
          testo('organismo'),
          testo('organismoNumero', 20),
        ],
      },
      {
        k: 'caratteristici',
        campi: [
          testo('velocita', 20),
          testo('portata', 20),
          testo('persone', 10),
          testo('corsa', 20),
          testo('fermate', 10),
          scelta('azionamento', ['elettrico', 'idraulico', 'altro']),
          scelta('servizio', ['persone', 'merci', 'misto']),
          scelta('localeMacchine', ['mr', 'mrl', 'altro']),
          scelta('configurazione', ['singolo', 'duplex', 'gruppo']),
        ],
      },
      {
        k: 'targa',
        campi: [
          spunte('targa', [
            'presente',
            'leggibile',
            'coerenteLibretto',
            'coerenteMatricola',
            'avvertenze',
          ]),
          testo('verificatoreTarga'),
          testo('targaMassimi', 60),
          nota('differenze', 1000),
        ],
      },
      {
        k: 'ubicazione',
        campi: [
          testo('pianoLocale'),
          testo('posizioneLibretto'),
          testo('fotoTarga'),
          testo('fotoPanoramica'),
          spunte('foto', ['targa', 'quadro', 'macchina', 'cabina', 'porte']),
        ],
      },
    ],
  },
  {
    k: 'documenti',
    gruppi: [
      {
        k: 'elencoDocumenti',
        scala: 'esito',
        aiuto: true,
        controlli: [
          'libretto',
          'dichiarazione',
          'comunicazioneEsercizio',
          'comunicazioneMatricola',
          'verbalePeriodica',
          'verbaliStraordinari',
          'registroVisite',
          'manuale',
          'schemi',
          'disegni',
          'modifiche',
          'lavoriDm37',
          'proceduraEmergenza',
          'antincendio',
        ],
      },
      {
        k: 'ultimaVerifica',
        campi: [
          testo('verificatore'),
          data('dataVerifica'),
          data('prossimaVerifica'),
          scelta('esitoVerifica', [
            'positiva',
            'prescrizioni',
            'negativa',
            'nonDisponibile',
            'daVerificare',
          ]),
          nota('prescrizioni', 1000),
        ],
      },
      {
        k: 'subentro',
        campi: [
          testo('subentroComune', 160),
          testo('subentroPratica', 160),
          testo('subentroTermine'),
          testo('subentroInvio', 160),
        ],
      },
    ],
  },
];
