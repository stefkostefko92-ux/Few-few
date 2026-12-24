import type { Translator } from '../i18n.js';
import type { DatiArgano } from './dati.js';
import { numero } from './formato.js';
import { caratteristicheFune } from './fune.js';

/**
 * Входните данни на изчислението за PDF-а: „Dati da libretto“, новото аргано, въжетата и компенсацията в един
 * раздел (мерките на компенсацията са в резултатите). Клиентът поправи на ръка разпечатан лист (23 декември
 * 2026): „Dati da rilevare sull'impianto“ го няма целият („Махни всичко“ — и Sospensione), годината на
 * колаудо е горе до матрикулата (`pdf.ts`), D1 е без „nuova“, A и калатата ги няма, ъгълът от котите е в цели
 * градуси, а въжето — само с характеристиките си, без производител. Във формата всичко остава. Само
 * попълненото; мерните единици са в надписите. Без база.
 */

export interface SezioneDati {
  titolo: string;
  righe: Array<[string, string]>;
}

type Riga = [string, string] | null;

export function datiPerSezione(d: DatiArgano, t: Translator): SezioneDati[] {
  // Колкото десетични има числото, най-много две: „7,5“, не „7,50“.
  const n = (v: number) => numero(v, Number.isInteger(v) ? 0 : Number.isInteger(v * 10) ? 1 : 2);
  const campo = (k: string) => t(`argano.campo.${k}`);
  const num = (k: string, v: number | undefined | null): Riga =>
    typeof v === 'number' ? [campo(k), n(v)] : null;
  const opz = (k: string, gruppo: string, v: string | number | undefined): Riga =>
    v === undefined ? null : [campo(k), t(`argano.opzione.${gruppo}.${v}`)];
  const sezione = (chiave: string, righe: Riga[]): SezioneDati => ({
    titolo: t(`argano.sezione.${chiave}`),
    righe: righe.filter((r): r is [string, string] => r !== null),
  });

  const libretto = sezione('libretto', [
    d.marca ? [campo('marca'), d.marca] : null,
    num('corsa', d.corsa),
    num('piani', d.piani),
    num('velocita', d.velocita),
    num('portata', d.portata),
    num('capienza', d.capienza),
    opz('macchina', 'macchina', d.macchina),
    num('funiNumeroLibretto', d.funiNumeroLibretto),
    num('funiDiametroLibretto', d.funiDiametroLibretto),
    num('funiTrefoliLibretto', d.funiTrefoliLibretto),
    num('angoloGolaDichiarato', d.angoloGolaDichiarato),
    num('massaCabina', d.massaCabina),
    num('massaContrappeso', d.massaContrappeso),
  ]);

  const vvvf = d.azionamento === 'VVVF';
  const argano = sezione('argano', [
    opz('azionamento', 'azionamento', d.azionamento),
    vvvf ? num('velocitaVvvf', d.velocitaVvvf) : num('giriMotore', d.giriMotore),
    vvvf ? opz('motoreVvvf', 'motoreVvvf', d.motoreVvvf) : null,
    [campo('rapporto'), `${d.rapportoA} : ${n(d.rapportoB)}`],
    [t('argano.foglio.d1'), n(d.diametroPuleggia)],
    opz('gola', 'gola', d.gola),
    num('angoloGola', d.angoloGola),
    // Rinvio-то, с което се проверява D/d: от котите, иначе огледаното (`calcolo.ts`).
    num('avvolgimentoD2', d.avvolgimento?.d2 ?? d.diametroRinvio),
    // Написаният на ръка ъгъл излиза, както е написан.
    d.avvolgimento
      ? [campo('angoloAvvolgimento'), numero(d.angoloAvvolgimento, 0)]
      : num('angoloAvvolgimento', d.angoloAvvolgimento),
    d.decelerazioneRidotta ? [campo('decelerazioneRidotta'), t('argano.si')] : null,
  ]);

  const fune = caratteristicheFune(d);
  const conCompensazione = d.compensazione !== 'nessuna';
  const funi = sezione('funiCompensazione', [
    [
      campo('fune'),
      `${d.funiNumero} × Ø ${n(fune.d)} mm${fune.formazione ? `, ${fune.formazione}` : ''}`,
    ],
    [campo('funiSostituzione'), t(d.funiSostituzione ? 'argano.funiNuove' : 'argano.funiVerifica')],
    opz('compensazione', 'compensazione', d.compensazione),
    conCompensazione ? num('massaTenditore', d.massaTenditore) : null,
    conCompensazione ? num('diametroTenditore', d.diametroTenditore) : null,
    conCompensazione && d.compMetaCorsa ? [campo('compMetaCorsa'), t('argano.si')] : null,
  ]);

  return [libretto, argano, funi].filter((s) => s.righe.length > 0);
}
