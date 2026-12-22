import type { Translator } from '../i18n.js';
import type { DatiArgano } from './dati.js';
import { numero } from './formato.js';
import { nomeFune } from './righe.js';

/**
 * Входните данни на изчислението за PDF-а — по разделите на формата: листът „Dati per RT“ („Dati da libretto“,
 * „Dati da rilevare sull'impianto“), новото аргано с котите на ъгъла, въжетата и компенсацията в един раздел
 * (каквото резултатите вече показват — производител, формация, cordatura, мерките на компенсацията — не се
 * повтаря: листът се събира на две страници). Само попълненото; мерните единици са в надписите. Котите
 * излизат като числа, формулата — никога. Без база.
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
    num('annoCollaudo', d.annoCollaudo),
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

  const rilevato = sezione('rilevato', [
    opz('sospensione', 'sospensione', d.sospensione),
    num('diametroPuleggiaRilevato', d.diametroPuleggiaRilevato),
    opz('mano', 'mano', d.mano),
    d.rapportoRilevatoA !== undefined && d.rapportoRilevatoB !== undefined
      ? [campo('rapportoRilevato'), `${d.rapportoRilevatoA} : ${n(d.rapportoRilevatoB)}`]
      : null,
    num('gole', d.gole),
    num('funiNumero', d.funiNumero),
    num('funiDiametro', d.funiDiametro),
    num('avvolgimentoRilevato', d.avvolgimentoRilevato),
    opz('motoreRilevato', 'motoreRilevato', d.motoreRilevato),
    num('potenzaInverter', d.potenzaInverter),
    num('potenzaKw', d.potenzaKw),
    num('potenzaCv', d.potenzaCv),
    num('giriRilevati', d.giriRilevati),
    num('poli', d.poli),
    num('tensioneFreno', d.tensioneFreno),
    num('diametroRinvio', d.diametroRinvio),
  ]);

  const vvvf = d.azionamento === 'VVVF';
  const argano = sezione('argano', [
    opz('azionamento', 'azionamento', d.azionamento),
    vvvf ? num('velocitaVvvf', d.velocitaVvvf) : num('giriMotore', d.giriMotore),
    vvvf ? opz('motoreVvvf', 'motoreVvvf', d.motoreVvvf) : null,
    [campo('rapporto'), `${d.rapportoA} : ${n(d.rapportoB)}`],
    num('diametroPuleggia', d.diametroPuleggia),
    opz('gola', 'gola', d.gola),
    num('angoloGola', d.angoloGola),
    num('avvolgimentoA', d.avvolgimento?.a),
    num('avvolgimentoCalata', d.avvolgimento?.calata),
    num('avvolgimentoD2', d.avvolgimento?.d2),
    num('angoloAvvolgimento', d.angoloAvvolgimento),
    d.decelerazioneRidotta ? [campo('decelerazioneRidotta'), t('argano.si')] : null,
  ]);

  // Въжетата и компенсацията: другото (производител, формация, cordatura, мерките на компенсацията) е в
  // резултатите.
  const conCompensazione = d.compensazione !== 'nessuna';
  const funi = sezione('funiCompensazione', [
    [
      campo('fune'),
      `${d.funiNumero} × ${d.fune === 'altro' && d.funeAltro ? `${n(d.funeAltro.d)} mm (${t('argano.opzione.fune.altro')})` : nomeFune(d.fune)}`,
    ],
    [campo('funiSostituzione'), t(d.funiSostituzione ? 'argano.funiNuove' : 'argano.funiVerifica')],
    opz('compensazione', 'compensazione', d.compensazione),
    conCompensazione ? num('massaTenditore', d.massaTenditore) : null,
    conCompensazione ? num('diametroTenditore', d.diametroTenditore) : null,
    conCompensazione && d.compMetaCorsa ? [campo('compMetaCorsa'), t('argano.si')] : null,
  ]);

  return [libretto, rilevato, argano, funi].filter((s) => s.righe.length > 0);
}
