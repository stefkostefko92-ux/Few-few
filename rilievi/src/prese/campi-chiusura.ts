import { data, ESITI, nota, scelta, spunte, testo, type Sezione } from './campi-tipi.js';

/**
 * Последните три раздела на „Scheda presa impianto“: регистърът на аномалиите с решението за уредбата и
 * съобщенията при опасност, поддръжката (договорените посещения, първите дейности, спасяването) и затварянето —
 * приложенията, изходът на поемането (с „NON preso in carico“ от втория лист) и обобщението. Декларацията и
 * подписите не са полета: декларацията е постоянен текст, подписите идват само с потвърждението.
 */
export const SEZIONI_CHIUSURA: readonly Sezione[] = [
  {
    k: 'anomalie',
    gruppi: [
      { k: 'registro', anomalie: true },
      {
        k: 'statoImpianto',
        campi: [
          scelta('statoImpianto', [
            'inServizio',
            'osservazioni',
            'fermato',
            'giaFermo',
            'nonDeterminato',
          ]),
          testo('arresto', 40),
          testo('cartello', 160),
          testo('disposto'),
        ],
      },
      {
        k: 'comunicazioni',
        campi: [
          spunte('avvisati', ['proprietario', 'verificatore', 'comune', 'altro']),
          testo('dataComunicazione', 40),
          testo('mezzo', 160),
          testo('destinatario'),
          nota('motivazione'),
        ],
      },
    ],
  },
  {
    k: 'manutenzione',
    gruppi: [
      {
        k: 'datiServizio',
        campi: [
          testo('frequenza', 80),
          testo('fascia', 80),
          testo('guasti'),
          testo('tempoIntervento', 80),
          testo('numeroVerde', 60),
          testo('ordine', 80),
          data('primaVisita'),
          data('primaSemestrale'),
          data('prossimaBiennale'),
        ],
      },
      {
        k: 'attivita',
        campi: [
          spunte('attivita', [
            'documenti',
            'baseline',
            'sicurezza',
            'isolamento',
            'bidirezionale',
            'chiavi',
            'preventivi',
            'storico',
          ]),
        ],
      },
      {
        k: 'emergenze',
        campi: [
          testo('reperibilita', 60),
          testo('referenteInterno'),
          testo('modalitaChiamata'),
          testo('custode'),
          testo('custodeTelefono', 40),
          data('istruzioneSoccorso'),
          spunte('dotazioni', [
            'triangolare',
            'chiaveLocale',
            'istruzioni',
            'personale',
            'recapiti',
          ]),
          nota('ricambi'),
        ],
      },
    ],
  },
  {
    k: 'chiusura',
    gruppi: [
      {
        k: 'allegati',
        scala: 'presenza',
        controlli: [
          'allegatoTarga',
          'allegatoLocale',
          'allegatoQuadro',
          'allegatoCabina',
          'allegatoVano',
          'allegatoLibretto',
          'allegatoDichiarazioni',
          'allegatoAnomalie',
          'allegatoAltro',
        ],
      },
      {
        k: 'esitoFinale',
        campi: [
          scelta('esito', ESITI),
          testo('documentiDaRicevere', 200),
          testo('followUp'),
          data('dataPrevista'),
          nota('sintesi'),
        ],
      },
    ],
  },
];
