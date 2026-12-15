/**
 * Класът тегло за минималните проценти на горивото (SPEC инв. 90; чл. 83-bis, ал. 5-bis DL 112/2008). Масата е
 * при пълно натоварване, в kg. Границите са класовете на MIT от „costi indicativi di riferimento“ (страницата на
 * MIT от 27.11.2020): „fino a 3,5 tonnellate“, „oltre 3,5 e fino a 12“, „oltre 12 e fino a 26“, „oltre 26“.
 * Таблица за ал. 5-bis MIT още не е публикувал: щом излезе, границите се сверяват с нея.
 */

export const FUEL_CLASSES = ['A', 'B', 'C', 'D'] as const;
export type FuelClass = (typeof FUEL_CLASSES)[number];

/** Границите на полето `Vehicle.massKg`. */
export const MASS_KG_MIN = 500;
export const MASS_KG_MAX = 60_000;

/** Превозно средство: A до 3,5 t, B до 12 t, C до 26 t, D над 26 t (границата е в по-ниския клас). */
export function vehicleFuelClass(massKg: number | null): FuelClass | null {
  if (massKg === null) return null;
  if (massKg <= 3_500) return 'A';
  if (massKg <= 12_000) return 'B';
  if (massKg <= 26_000) return 'C';
  return 'D';
}

/**
 * Класът на курса: само камион с маса и без ремарке. Таблиците на MIT дават отделни диапазони за ремаркето и
 * полуремаркето, затова композицията се избира от офиса на реда на фактурата. Влекач без записано полуремарке
 * получава класа по собствената си маса: офисът го сменя на реда (подсказката в „Mezzi“ го казва).
 */
export function tripFuelClass(t: {
  vehicleMassKg: number | null;
  hasTrailer: boolean;
}): FuelClass | null {
  return t.hasTrailer ? null : vehicleFuelClass(t.vehicleMassKg);
}
