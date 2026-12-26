import type { Translator } from '../i18n.js';

/**
 * Схемата на ъгъла на обхват (собственикът, 20 декември 2026 — „I want it the same way you see it in the Excel
 * file, so people can understand which measure what is actually“). Същите части като чертежа в листа му
 * „Calcolo avvolgimento frizione MA“ — фрикционната шайба горе (D1, r1), отклоняващата долу встрани (D2, r2),
 * въжето, което ги обхваща, A по вертикала между центровете, B по хоризонтала, ъгълът α между r1 и радиуса,
 * където въжето напуска шайбата — плюс калатата между падащите въжета, която формата иска. Начертана наново от
 * нас, не в мащаб, без формулата. Едни и същи примитиви за платното във формата (`public/js/avvolgimento-schema.js`
 * ги чете от `data-schema`) и за PDF-а (`pdf-schema.ts`). Координатите — в кутия 100 × 64, y надолу; ъглите — в
 * радиани, по часовника на екрана, дъгата върви от `da` към `a` (a > da). Без база.
 */

export type Punto = readonly [number, number];

export type ChiaveSchema =
  'trazione' | 'rinvio' | 'nota' | 'd1' | 'd2' | 'r1' | 'r2' | 'a' | 'b' | 'calata' | 'alfa';

export type RuoloSchema = 'fune' | 'puleggia' | 'raggio' | 'asse' | 'quota' | 'angolo' | 'centro';

export type ElementoSchema =
  | {
      tipo: 'linea';
      ruolo: RuoloSchema;
      da: Punto;
      a: Punto;
      /** Котата — стрелка на двата края. */
      frecce?: boolean;
      chiave?: ChiaveSchema;
    }
  | { tipo: 'cerchio'; ruolo: 'puleggia'; c: Punto; r: number; chiave: ChiaveSchema }
  | {
      tipo: 'arco';
      ruolo: RuoloSchema;
      c: Punto;
      r: number;
      da: number;
      a: number;
      chiave?: ChiaveSchema;
    }
  | { tipo: 'punto'; ruolo: 'centro'; p: Punto }
  | {
      tipo: 'testo';
      chiave: ChiaveSchema;
      p: Punto;
      righe: string[];
      allinea: 'sinistra' | 'centro' | 'destra';
      base: 'alto' | 'centro' | 'basso';
    };

export interface SchemaAvvolgimento {
  larghezza: number;
  altezza: number;
  elementi: ElementoSchema[];
  /** Полето във фокус → котите, които светват на платното. */
  campi: Record<string, ChiaveSchema[]>;
}

export const CAMPI_SCHEMA: Record<string, ChiaveSchema[]> = {
  avvolgimentoA: ['a'],
  avvolgimentoCalata: ['calata'],
  avvolgimentoD2: ['d2', 'r2', 'rinvio'],
  diametroPuleggia: ['d1', 'r1', 'trazione'],
  angoloAvvolgimento: ['alfa'],
};

const LARGHEZZA = 100;
const ALTEZZA = 64;
const C1: Punto = [30, 14];
const R1 = 12;
const C2: Punto = [56, 42];
const R2 = 9;
const Y_CALATA = 58;
/** Радиусът на дъгата, която бележи α в шайбата. */
const RHO = 5;

const tondo = (x: number) => Math.round(x * 100) / 100;
const punto = (x: number, y: number): Punto => [tondo(x), tondo(y)];

/** Думите в редове до `max` знака (надписът на отклоняващата шайба стои в тясното място до въжето). */
function aCapo(testo: string, max: number): string[] {
  const righe: string[] = [];
  for (const parola of testo.split(/\s+/).filter(Boolean)) {
    const ultima = righe.at(-1);
    if (ultima !== undefined && ultima.length + 1 + parola.length <= max)
      righe[righe.length - 1] = `${ultima} ${parola}`;
    else righe.push(parola);
  }
  return righe;
}

export function schemaAvvolgimento(t: Translator): SchemaAvvolgimento {
  // Общата допирателна от външната страна: нормалата n сочи от двата центъра към въжето.
  const dx = C2[0] - C1[0];
  const dy = C2[1] - C1[1];
  const l = Math.hypot(dx, dy);
  const ux = dx / l;
  const uy = dy / l;
  const cos = (R1 - R2) / l;
  const sin = Math.sqrt(1 - cos * cos);
  const nx = cos * ux + sin * uy;
  const ny = cos * uy - sin * ux;
  const uscita = Math.atan2(ny, nx);
  const t1 = punto(C1[0] + R1 * nx, C1[1] + R1 * ny);
  const t2 = punto(C2[0] + R2 * nx, C2[1] + R2 * ny);
  const sinistra = tondo(C1[0] - R1);
  const destra = tondo(C2[0] + R2);
  const angoloR2 = (3 * Math.PI) / 4;
  const metaAlfa = (-Math.PI + uscita) / 2;
  const testo = (
    chiave: ChiaveSchema,
    p: Punto,
    allinea: 'sinistra' | 'centro' | 'destra',
    base: 'alto' | 'centro' | 'basso',
    max = 40,
  ): ElementoSchema => ({
    tipo: 'testo',
    chiave,
    p,
    righe: aCapo(t(`argano.schema.${chiave}`), max),
    allinea,
    base,
  });

  const elementi: ElementoSchema[] = [
    // Помощните линии — под всичко: оста между центровете, r1, радиусът на α, r2.
    { tipo: 'linea', ruolo: 'asse', da: C1, a: C2 },
    { tipo: 'linea', ruolo: 'raggio', da: C1, a: [sinistra, C1[1]], chiave: 'r1' },
    { tipo: 'linea', ruolo: 'raggio', da: C1, a: t1, chiave: 'alfa' },
    {
      tipo: 'linea',
      ruolo: 'raggio',
      da: C2,
      a: punto(C2[0] + R2 * Math.cos(angoloR2), C2[1] + R2 * Math.sin(angoloR2)),
      chiave: 'r2',
    },
    { tipo: 'arco', ruolo: 'angolo', c: C1, r: RHO, da: -Math.PI, a: uscita, chiave: 'alfa' },
    // Шайбите и центровете им.
    { tipo: 'cerchio', ruolo: 'puleggia', c: C1, r: R1, chiave: 'd1' },
    { tipo: 'cerchio', ruolo: 'puleggia', c: C2, r: R2, chiave: 'd2' },
    { tipo: 'punto', ruolo: 'centro', p: C1 },
    { tipo: 'punto', ruolo: 'centro', p: C2 },
    // Въжето: нагоре отляво на шайбата, над нея, надолу към отклоняващата, около нея и пак надолу.
    { tipo: 'linea', ruolo: 'fune', da: [sinistra, ALTEZZA], a: [sinistra, C1[1]] },
    { tipo: 'arco', ruolo: 'fune', c: C1, r: R1, da: -Math.PI, a: uscita },
    { tipo: 'linea', ruolo: 'fune', da: t1, a: t2 },
    { tipo: 'arco', ruolo: 'fune', c: C2, r: R2, da: uscita, a: 0 },
    { tipo: 'linea', ruolo: 'fune', da: [destra, C2[1]], a: [destra, ALTEZZA] },
    // Котите: A по вертикала, B по хоризонтала, калатата между падащите въжета.
    { tipo: 'linea', ruolo: 'quota', da: C1, a: [C1[0], C2[1]], frecce: true, chiave: 'a' },
    { tipo: 'linea', ruolo: 'quota', da: [C1[0], C2[1]], a: C2, frecce: true, chiave: 'b' },
    {
      tipo: 'linea',
      ruolo: 'quota',
      da: [sinistra, Y_CALATA],
      a: [destra, Y_CALATA],
      frecce: true,
      chiave: 'calata',
    },
    // Надписите.
    testo('trazione', [45, 3.5], 'sinistra', 'centro'),
    testo('nota', [LARGHEZZA, 10], 'destra', 'alto'),
    testo('rinvio', [destra + 3, C2[1]], 'sinistra', 'centro', 9),
    // D1 — между радиуса на α и оста към отклоняващата шайба: там не минава нищо.
    testo('d1', [C1[0] + 7.5, C1[1] + 0.5], 'centro', 'centro'),
    testo('r1', [(sinistra + C1[0]) / 2, C1[1] + 1.5], 'centro', 'alto'),
    testo(
      'alfa',
      punto(C1[0] + (RHO + 3.2) * Math.cos(metaAlfa), C1[1] + (RHO + 3.2) * Math.sin(metaAlfa)),
      'centro',
      'centro',
    ),
    testo('d2', [C2[0] + 3.5, C2[1] + 3.5], 'centro', 'centro'),
    testo('r2', [C2[0] - 7, C2[1] + 7], 'destra', 'alto'),
    testo('a', [C1[0] - 1.5, (C1[1] + R1 + C2[1]) / 2], 'destra', 'centro'),
    testo('b', [(C1[0] + C2[0]) / 2, C2[1] + 1.5], 'centro', 'alto'),
    testo('calata', [(sinistra + destra) / 2, Y_CALATA + 1.5], 'centro', 'alto'),
  ];
  return { larghezza: LARGHEZZA, altezza: ALTEZZA, elementi, campi: CAMPI_SCHEMA };
}
