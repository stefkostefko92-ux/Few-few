import type { Translator } from '../i18n.js';
import { angoloDaQuote, avvisiPulegge, calcolaAvvolgimento } from './avvolgimento.js';
import { limiteDi } from './dati.js';
import { numero } from './formato.js';
import { leggiNumero } from './lettura.js';
import { righeAvvolgimento, type Riga } from './righe.js';
import { funeDi } from './tabelle.js';

/**
 * Прегледът на ъгъла на обхват във формата, докато се пише: каквото сървърът ще запише от същите полета
 * (`leggiAvvolgimento` в dati-rt.ts) и предупрежденията за шайба под 40 × d. Едно и също за първото
 * рисуване на страницата (и без JavaScript) и за `GET /calcolo-argano/avvolgimento.json`. Числата идват
 * готови, на италиански: браузърът не смята и формулата не стига до него. Без база.
 */

export interface AnteprimaAvvolgimento {
  /** Котите се четат: машина горе и написани A или калата. */
  attivo: boolean;
  /** Ъгълът за полето „Angolo di avvolgimento“ („169,7“); null — няма ъгъл от котите. */
  angolo: string | null;
  righe: Riga[];
  errore: string | null;
  avvisi: string[];
}

const vuoto = (raw: unknown) => typeof raw !== 'string' || raw.trim() === '';

/** Числото на полето в границите му; иначе null. */
function misura(v: Record<string, unknown>, campo: string): number | null {
  const n = leggiNumero(v[campo]);
  if (typeof n !== 'number') return null;
  const [min, max] = limiteDi(campo);
  return n >= min && n <= max ? n : null;
}

const mm = (x: number) => numero(x, Number.isInteger(x) ? 0 : 1);

/** Диаметърът на въжето: избраното от таблиците, написаното на ръка, иначе огледаното. */
function diametroFune(v: Record<string, unknown>): number | null {
  if (v.fune === 'altro') return misura(v, 'altroD');
  const fune = typeof v.fune === 'string' ? funeDi(v.fune) : undefined;
  return fune ? fune.d : misura(v, 'funiDiametro');
}

export function anteprimaAvvolgimento(
  v: Record<string, unknown>,
  t: Translator,
): AnteprimaAvvolgimento {
  const attivo = v.macchina === 'alto' && (!vuoto(v.avvolgimentoA) || !vuoto(v.avvolgimentoCalata));
  const d1 = misura(v, 'diametroPuleggia');
  const d2 = misura(v, 'avvolgimentoD2');
  let angolo: string | null = null;
  let righe: Riga[] = [];
  let errore: string | null = null;
  if (attivo) {
    const a = misura(v, 'avvolgimentoA');
    const calata = misura(v, 'avvolgimentoCalata');
    const scritti = ['avvolgimentoA', 'avvolgimentoCalata', 'avvolgimentoD2', 'diametroPuleggia'];
    if (scritti.some((c) => vuoto(v[c]))) errore = t('argano.avvolgimento.mancano');
    else if (a === null || calata === null || d1 === null || d2 === null)
      errore = t('argano.avvolgimento.fuoriLimite');
    else {
      const quote = { a, calata, d1, d2 };
      const gradi = angoloDaQuote(quote);
      const r = calcolaAvvolgimento(quote);
      if (r === null || gradi === null || gradi < 90 || gradi > 360)
        errore = t('argano.errore.geometria');
      else {
        angolo = String(gradi).replace('.', ',');
        righe = righeAvvolgimento(r, t);
      }
    }
  }
  const d = diametroFune(v);
  const avvisi = avvisiPulegge({
    d1,
    d2: (attivo ? d2 : null) ?? misura(v, 'diametroRinvio'),
    d,
  }).map((x) =>
    t(`argano.avviso.${x.puleggia}`, {
      diametro: mm(x.diametro),
      minimo: mm(x.minimo),
      d: mm(d!),
    }),
  );
  return { attivo, angolo, righe, errore, avvisi };
}
