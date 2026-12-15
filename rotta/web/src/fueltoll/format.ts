/** Литрите от милилитри за показване: до 2 знака след запетаята, по езика. */
export const litersOf = (ml: number, tag: string): string =>
  (ml / 1000).toLocaleString(tag, { maximumFractionDigits: 2 });
