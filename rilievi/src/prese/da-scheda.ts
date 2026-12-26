import type { FormValues } from '../schede/field-parsers.js';

/**
 * Новото поемане от картата на уредбата: само фактите, които картата казва (адресът, матрикулата, номерът,
 * табелата на кабината, товарът, въжетата, видът MRL), и днешният ден — нищо предположено. Каквото картата не
 * знае, остава празно за огледа.
 */
export interface SchedaPerPresa {
  indirizzo: string | null;
  matricola: string | null;
  numeroImpianto: string | null;
  numeroFabbricazione: string | null;
  annoInstallazione: number | null;
  installatore: string | null;
  marca: string | null;
  soggettoVerifiche: string | null;
  portataKg: number | null;
  capienzaPersone: number | null;
  fermate: number | null;
  funiNumero: number | null;
  /** Prisma.Decimal или низ — четем само текста му. */
  funiDiametroMm: { toString(): string } | string | null;
  tipoImpianto: readonly string[];
}

/** „10.00“ → „10“, „6.50“ → „6,5“ (запетая — италианският запис на формата). */
function millimetri(value: { toString(): string } | string): string | null {
  const n = Number(String(value));
  if (!Number.isFinite(n) || n <= 0) return null;
  return `${String(n).replace('.', ',')} mm`;
}

export function valoriDaScheda(scheda: SchedaPerPresa, oggi: string): FormValues {
  const out: FormValues = { data: oggi };
  const metti = (k: string, value: string | number | null | undefined): void => {
    if (value !== null && value !== undefined && String(value) !== '') out[k] = String(value);
  };
  metti('indirizzo', scheda.indirizzo);
  metti('matricola', scheda.matricola);
  metti('numeroImpianto', scheda.numeroImpianto);
  metti('numeroFabbrica', scheda.numeroFabbricazione);
  metti('annoInstallazione', scheda.annoInstallazione);
  metti('costruttore', scheda.installatore ?? scheda.marca);
  metti('verificatoreTarga', scheda.soggettoVerifiche);
  metti('portata', scheda.portataKg);
  metti('persone', scheda.capienzaPersone);
  metti('fermate', scheda.fermate);
  metti('funi', scheda.funiNumero);
  if (scheda.funiDiametroMm !== null) metti('funiDiametro', millimetri(scheda.funiDiametroMm));
  // MRL е видът на уредбата (`GEARLESS`); машинно помещение при електрическа не се предполага.
  if (scheda.tipoImpianto.includes('GEARLESS')) out.localeMacchine = 'mrl';
  return out;
}
