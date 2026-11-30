import { numero as cifre } from '../argano/formato.js';
import type { Translator } from '../i18n.js';
import type { DatiLimitatore, RisultatoLimitatore } from './calcolo.js';
import type { VerificaFune } from './fune.js';
import { arrotondaGiu, type LimitiIntervento, type Norma } from './norme.js';

/**
 * Резултатът с думи — един и същ на страницата и в PDF-а (листът „Limitatore“ на RT-E 1.36: данните, скоростта на
 * сработване с нормата и точката ѝ, ограничителят и въжето с OK/NO, изискванията към новия ограничител). Числата
 * за настройка — с 2 знака; коефициентът и D/d — отрязани надолу (7,96 не става „8,0 — NO“).
 */

export interface RigaSintesi {
  chiave: string;
  etichetta: string;
  valore: string;
  esito?: 'ok' | 'no';
}

export interface SintesiLimitatore {
  dati: RigaSintesi[];
  /** Голямото число: между кои стойности се настройва V1 — или защо парашутът не е допустим. */
  esito: { taratura: string } | { no: string };
  velocita: RigaSintesi[];
  avvisi: string[];
  fune: { righe: RigaSintesi[]; nota: string } | null;
  requisiti: { titolo: string; voci: string[] };
}

/** Числото по италиански, без излишни нули: 2,15625 · 1,5 · 0,85. */
function cifra(v: number, decimaliMax = 5): string {
  const s = cifre(v, decimaliMax);
  return s.includes(',') ? s.replace(/0+$/, '').replace(/,$/, '') : s;
}

const nomeNorma = (t: Translator, n: Norma) => t(`limitatore.nomeNorma.${n}`);

function rigaMassimo(t: Translator, l: LimitiIntervento): string {
  const v = cifra(l.max.valore);
  if (l.aumento !== null) return t('limitatore.r.maxAumento', { v, perc: l.aumento });
  if (l.formula) return t('limitatore.r.maxFormula', { v });
  return t('limitatore.r.maxSotto', { v });
}

/** Защо парашутът не е допустим — с нормата и точката. */
function motivo(d: DatiLimitatore, r: RisultatoLimitatore, t: Translator): string {
  if (!r.norma) return t('limitatore.errore.dopo1999');
  if (r.norma === 'dpr-1497-1963') return t('limitatore.no.dpr');
  if (d.tipo === 'ammortizzato') return t('limitatore.no.dmAmmortizzato');
  return t(
    r.ammissione === 'serveAmmortizzato'
      ? 'limitatore.no.dmIstantaneo'
      : 'limitatore.no.dmIstantaneoOltre',
  );
}

const ok = (t: Translator, buono: boolean) => (buono ? t('limitatore.f.ok') : t('limitatore.f.no'));

function righeFune(t: Translator, v: VerificaFune): RigaSintesi[] {
  const { limitatore: l, fune: f } = v;
  const nome = l.nome ?? t('limitatore.f.altro');
  const descrizioneFune = [
    [f.marca, `Ø ${cifra(f.diametro)} mm`].filter(Boolean).join(' '),
    f.trefoli !== null ? t('limitatore.f.trefoli', { n: f.trefoli }) : null,
    f.formazione,
    f.preformata ? t('limitatore.f.preformata') : null,
    t('limitatore.f.carico', { carico: cifre(f.carico, 0) }),
  ].filter((x): x is string => Boolean(x));
  const riga = (chiave: string, valore: string, buono: boolean): RigaSintesi => ({
    chiave,
    etichetta: t(`limitatore.f.${chiave}`),
    valore: `${valore} — ${ok(t, buono)}`,
    esito: buono ? 'ok' : 'no',
  });
  return [
    {
      chiave: 'limitatore',
      etichetta: t('limitatore.f.limitatore'),
      valore: t('limitatore.f.limitatoreValore', {
        nome,
        forza: cifre(l.forza, 0),
        puleggia: cifra(l.puleggia),
      }),
    },
    { chiave: 'fune', etichetta: t('limitatore.f.fune'), valore: descrizioneFune.join(' · ') },
    riga('diametro', `${cifra(f.diametro)} mm`, v.diametroOk),
    riga('forza', `${cifre(l.forza, 0)} N`, v.forzaOk),
    riga('coefficiente', cifre(arrotondaGiu(v.coefficiente, 1), 1), v.coefficienteOk),
    riga(
      'rapporto',
      t('limitatore.f.rapportoValore', {
        r: cifre(arrotondaGiu(v.rapporto, 2), 2),
        dmin: cifra(v.dMin),
      }),
      v.rapportoOk,
    ),
  ];
}

export function sintesiLimitatore(
  d: DatiLimitatore,
  r: RisultatoLimitatore,
  t: Translator,
): SintesiLimitatore {
  const dati: RigaSintesi[] = [
    { chiave: 'anno', etichetta: t('limitatore.r.anno'), valore: String(d.anno) },
    {
      chiave: 'norma',
      etichetta: t('limitatore.r.norma'),
      valore: r.norma ? nomeNorma(t, r.norma) : '—',
    },
    { chiave: 'vn', etichetta: t('limitatore.r.vn'), valore: `${cifra(d.vn)} m/s` },
    {
      chiave: 'tipo',
      etichetta: t('limitatore.r.tipo'),
      valore: t(`limitatore.opzione.tipo.${d.tipo}`),
    },
  ];
  const l = r.limiti;
  // Без стойност между двете граници (B27) няма какво да се настрои: голямото число е предупреждението, а
  // границите остават в редовете отдолу.
  const esito: SintesiLimitatore['esito'] = !l
    ? { no: motivo(d, r, t) }
    : !l.verificata
      ? { no: t('limitatore.avviso.nonVerificata') }
      : {
          taratura:
            l.min2 !== null
              ? t('limitatore.r.v1Valore', { da: cifre(l.min2, 2), a: cifre(l.max2, 2) })
              : t('limitatore.r.v1Fino', { a: cifre(l.max2, 2) }),
        };
  const velocita: RigaSintesi[] = [];
  if (l?.min)
    velocita.push({
      chiave: 'min',
      etichetta: t('limitatore.r.min'),
      valore: t('limitatore.r.minValore', { v: cifra(l.min.valore) }),
    });
  if (l)
    velocita.push({ chiave: 'max', etichetta: t('limitatore.r.max'), valore: rigaMassimo(t, l) });
  velocita.push({
    chiave: 'contatto',
    etichetta: t('limitatore.r.contatto'),
    valore: t(`limitatore.r.${r.contatto}`),
  });
  if (r.norma)
    velocita.push({
      chiave: 'limiti',
      etichetta: t('limitatore.r.limiti'),
      valore: t('limitatore.r.limitiValore', {
        norma: t(`limitatore.siglaNorma.${r.norma}`),
        punto: t(`limitatore.puntoLimiti.${r.norma}`),
      }),
    });
  const avvisi: string[] = [];
  if (r.montalettighe && l) avvisi.push(t('limitatore.avviso.montalettighe'));
  if (r.confine && r.norma)
    avvisi.push(t('limitatore.avviso.confine', { anno: d.anno, norma: nomeNorma(t, r.norma) }));
  return {
    dati,
    esito,
    velocita,
    avvisi,
    fune: r.fune ? { righe: righeFune(t, r.fune), nota: t('limitatore.f.notaForza') } : null,
    requisiti: {
      titolo: t('limitatore.requisiti.titolo'),
      voci: ['conformita', 'componente', 'dichiarazione'].map((k) =>
        t(`limitatore.requisiti.${k}`),
      ),
    },
  };
}
