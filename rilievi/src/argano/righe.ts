import type { Translator } from '../i18n.js';
import type { RisultatoAvvolgimento } from './avvolgimento.js';
import { caviDi, type RisultatoArgano } from './calcolo.js';
import type { DatiArgano } from './dati.js';
import { numero, percentuale } from './formato.js';
import { caratteristicheFune } from './fune.js';

/**
 * Резултатите като редове за показване — едни и същи на страницата и в PDF-а: раздел (скорост, въжета,
 * компенсация, ъгълът на обхват — само от котите, без формулата, сцепление, натиск), редове „надпис — стойност — мярка“, отметка ОК/НЕ на проверките и
 * заключението на раздела. Текстовете са от речника (`argano.r.*`). Каквото клиентът зачеркна на разпечатан
 * лист (23 декември 2026 — производителят и усукването на въжето, B, r1 и r2) остава на страницата и не
 * влиза в PDF-а: `pdf`.
 */

export interface Riga {
  etichetta: string;
  valore: string;
  unita?: string;
  /** Проверка: true — минава, false — не; без — само стойност. */
  ok?: boolean;
  /** В PDF-а: false — редът го няма; низ — тази стойност вместо `valore`; без — както на страницата. */
  pdf?: false | string;
}

export interface SezioneRisultati {
  key: string;
  titolo: string;
  righe: Riga[];
  esito: { ok: boolean; testo: string };
}

export function righeRisultato(
  r: RisultatoArgano,
  d: DatiArgano,
  t: Translator,
): SezioneRisultati[] {
  const v = r.velocita;
  const velocita: Riga[] = [
    { etichetta: t('argano.r.vNuova'), valore: numero(v.nuova, 2), unita: 'm/s' },
    { etichetta: t('argano.r.vPre'), valore: numero(v.preesistente, 2), unita: 'm/s' },
    { etichetta: t('argano.r.variazione'), valore: percentuale(v.variazione), ok: v.ok },
  ];
  if (v.vvvf) {
    velocita.push(
      {
        etichetta: t('argano.r.giriVvvf'),
        valore: numero(v.vvvf.giriArrotondati, 0),
        unita: 'rpm',
      },
      { etichetta: t('argano.r.hzVvvf'), valore: numero(v.vvvf.hz, 1), unita: 'Hz' },
    );
  }
  const f = r.funi;
  // Какво е въжето — като „Caratteristiche delle funi“ в релацията; празното на ръка е „—“.
  const cf = caratteristicheFune(d);
  const oppure = (valore: string | null, unita?: string): Pick<Riga, 'valore' | 'unita'> =>
    valore === null ? { valore: '—' } : { valore, ...(unita ? { unita } : {}) };
  const funi: Riga[] = [
    { etichetta: t('argano.r.numeroFuni'), valore: String(d.funiNumero), ok: f.okNumero },
    {
      etichetta: t('argano.r.costruttore'),
      valore: cf.marca ?? t('argano.r.datiAMano'),
      pdf: false,
    },
    {
      etichetta: t('argano.r.diametroFune'),
      valore: numero(f.d, 1),
      unita: 'mm',
      ok: f.okDiametro,
    },
    { etichetta: t('argano.r.formazione'), ...oppure(cf.formazione) },
    {
      etichetta: t('argano.r.trefoli'),
      ...oppure(cf.trefoli === null ? null : String(cf.trefoli)),
    },
    { etichetta: t('argano.r.classe'), ...oppure(cf.classe, 'N/mm²') },
    {
      etichetta: t('argano.r.cordatura'),
      ...oppure(cf.cordatura && t(`argano.opzione.cordatura.${cf.cordatura}`)),
      pdf: false,
    },
    { etichetta: t('argano.r.sezione'), valore: numero(f.sezione, 1), unita: 'mm²' },
    { etichetta: t('argano.r.rottura'), valore: numero(f.rottura, 0), unita: 'N' },
    { etichetta: t('argano.r.massaFuni'), valore: numero(f.massa, 1), unita: 'kg' },
    { etichetta: t('argano.r.caricoTotale'), valore: numero(f.caricoTotale, 0), unita: 'N' },
    { etichetta: t('argano.r.caricoFune'), valore: numero(f.caricoFune, 0), unita: 'N' },
    {
      etichetta: t('argano.r.sollecitazione'),
      valore: numero(f.sollecitazione, 1),
      unita: 'N/mm²',
    },
    {
      etichetta: t('argano.r.sicurezza', { min: f.sicurezzaMinima }),
      valore: numero(f.sicurezza, 2),
      ok: f.okSicurezza,
    },
    { etichetta: t('argano.r.diametroMinimo'), valore: numero(f.diametroMinimo, 0), unita: 'mm' },
    {
      etichetta: t('argano.r.rapportoDiametri'),
      valore: numero(f.rapportoDiametri, 1),
      ok: f.okDiametri,
    },
    ...(f.rapportoRinvio === null
      ? []
      : [
          {
            etichetta: t('argano.r.rapportoRinvio'),
            valore: numero(f.rapportoRinvio, 1),
            ok: f.okRinvio,
          },
        ]),
  ];
  const c = r.compensazione;
  const compensazione: Riga[] =
    d.compensazione === 'nessuna'
      ? [
          {
            etichetta: t('argano.campo.compensazione'),
            valore: t('argano.opzione.compensazione.nessuna'),
          },
        ]
      : [
          {
            etichetta: t('argano.campo.compensazione'),
            valore: `${d.compNumero} × ${t(`argano.opzione.compensazione.${d.compensazione}`)} ${numero(c.d, c.d % 1 ? 1 : 0)} mm${d.compAltro ? ` (${t('argano.r.datiAMano')})` : ''}`,
          },
          {
            etichetta: t('argano.r.compMassaLineare'),
            valore: numero(c.massaLineare, 2),
            unita: 'kg/m',
          },
          { etichetta: t('argano.r.compCabina'), valore: numero(c.massaCabina, 1), unita: 'kg' },
          {
            etichetta: t('argano.r.compContrappeso'),
            valore: numero(c.massaContrappeso, 1),
            unita: 'kg',
          },
          ...(c.rapportoDiametri === null
            ? []
            : [
                {
                  etichetta: t('argano.r.compDiametri'),
                  valore: numero(c.rapportoDiametri, 1),
                  ok: c.ok,
                },
              ]),
        ];
  const a = r.aderenza;
  const aderenza: Riga[] = [
    { etichetta: t('argano.r.t1'), valore: numero(a.t1, 0), unita: 'N' },
    { etichetta: t('argano.r.t2'), valore: numero(a.t2, 0), unita: 'N' },
    { etichetta: t('argano.r.t1Alto'), valore: numero(a.t1Alto, 0), unita: 'N' },
    { etichetta: t('argano.r.t2Alto'), valore: numero(a.t2Alto, 0), unita: 'N' },
    { etichetta: t('argano.r.decelerazione'), valore: numero(a.decelerazione, 2), unita: 'm/s²' },
    { etichetta: 'C1 = (g + a) / (g − a)', valore: numero(a.c1, 3) },
    { etichetta: 'C2', valore: numero(a.c2, 2) },
    { etichetta: t('argano.r.f'), valore: numero(a.f, 3) },
    { etichetta: 'e^(f·α)', valore: numero(a.efa, 3) },
    { etichetta: t('argano.r.rapportoBasso'), valore: numero(a.rapportoBasso, 3), ok: a.okBasso },
    { etichetta: t('argano.r.rapportoAlto'), valore: numero(a.rapportoAlto, 3), ok: a.okAlto },
  ];
  const p = r.pressione;
  const pressione: Riga[] = [
    { etichetta: t('argano.r.velocitaFuni'), valore: numero(p.velocitaFuni, 2), unita: 'm/s' },
    { etichetta: t('argano.r.caricoStatico'), valore: numero(p.carico, 0), unita: 'N' },
    { etichetta: t('argano.r.p'), valore: numero(p.p, 2), unita: 'N/mm²', ok: p.ok },
    { etichetta: t('argano.r.pLim'), valore: numero(p.pLim, 2), unita: 'N/mm²' },
  ];
  const m = r.macchina;
  const kg = (chiave: string, massa: number, params?: Record<string, string | number>): Riga => ({
    etichetta: t(chiave, params),
    valore: numero(massa, 1),
    unita: 'kg',
  });
  // Теглото на метър — както е написано: „0,425“ не става „0,43“.
  const cavi = caviDi(d);
  const cifre = Math.max(2, (String(cavi.massa).split('.')[1] ?? '').length);
  const alMetro = `${cavi.numero > 1 ? `${cavi.numero} × ` : ''}${numero(cavi.massa, cifre)}`;
  const macchina: Riga[] = [
    { ...kg('argano.r.macCabina', m.cabina), valore: mm(m.cabina) },
    { ...kg('argano.r.macContrappeso', m.contrappeso), valore: mm(m.contrappeso) },
    { ...kg('argano.r.macPortata', m.portata), valore: mm(m.portata) },
    ...(m.funi ? [kg('argano.r.massaFuni', m.funi)] : []),
    kg('argano.r.macCavi', m.cavi, { massa: alMetro }),
    ...(m.compensazione ? [kg('argano.r.macCompensazione', m.compensazione)] : []),
    ...(m.tenditore ? [kg('argano.r.macTenditore', m.tenditore)] : []),
    m.taglia === 1
      ? kg('argano.r.macTotale', m.totale)
      : kg('argano.r.macTotaleTaglia', m.totale, { taglia: m.taglia }),
  ];
  const esito = (key: string, ok: boolean) => ({
    ok,
    testo: t(`argano.esito.${key}.${ok ? 'ok' : 'no'}`),
  });
  const funiOk = f.okNumero && f.okDiametro && f.okSicurezza && f.okDiametri && f.okRinvio;
  const w = r.avvolgimento;
  const avvolgimento: SezioneRisultati[] = w
    ? [
        {
          key: 'avvolgimento',
          titolo: t('argano.r.avvolgimento'),
          righe: righeAvvolgimento(w, t),
          esito: { ok: true, testo: t('argano.esito.avvolgimento') },
        },
      ]
    : [];
  return [
    {
      key: 'velocita',
      titolo: t('argano.r.velocita'),
      righe: velocita,
      esito: esito('velocita', v.ok),
    },
    { key: 'funi', titolo: t('argano.r.funi'), righe: funi, esito: esito('funi', funiOk) },
    {
      key: 'compensazione',
      titolo: t('argano.r.compensazione'),
      righe: compensazione,
      esito: esito('compensazione', c.ok),
    },
    ...avvolgimento,
    {
      key: 'aderenza',
      titolo: t('argano.r.aderenza'),
      righe: aderenza,
      esito: esito('aderenza', a.okBasso && a.okAlto),
    },
    {
      key: 'pressione',
      titolo: t('argano.r.pressione'),
      righe: pressione,
      esito: esito('pressione', p.ok),
    },
    {
      key: 'macchina',
      titolo: t('argano.r.macchina'),
      righe: macchina,
      esito: {
        ok: true,
        testo: t(d.massaCavo === undefined ? 'argano.esito.macchina' : 'argano.esito.macchinaCavi'),
      },
    },
  ];
}

const mm = (x: number) => numero(x, Number.isInteger(x) ? 0 : 1);

/**
 * Ъгълът от котите като редове — резултатите на Excel-а на клиента, без формулата („la formula non la
 * renderei visibile“): в резултатите, в PDF-а и в прегледа на живо във формата (`anteprima.ts`). На листа
 * градусите са цели („arrotondare“); проверката на сцеплението е с точния ъгъл.
 */
export function righeAvvolgimento(w: RisultatoAvvolgimento, t: Translator): Riga[] {
  return [
    { etichetta: t('argano.r.avvB'), valore: mm(w.b), unita: 'mm', pdf: false },
    { etichetta: t('argano.r.avvR1'), valore: mm(w.r1), unita: 'mm', pdf: false },
    { etichetta: t('argano.r.avvR2'), valore: mm(w.r2), unita: 'mm', pdf: false },
    { etichetta: t('argano.r.avvRadianti'), valore: numero(w.radianti, 4), unita: 'rad' },
    {
      etichetta: t('argano.r.avvGradi'),
      valore: numero(w.gradi, 2),
      unita: '°',
      pdf: numero(w.gradi, 0),
    },
  ];
}
