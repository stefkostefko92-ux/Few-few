/**
 * Сроковете на превозите, ремаркетата и шофьорите (SPEC инв. 68) — чиста логика. Денят е италианският
 * (Europe/Rome); напомня се при 30 и 7 дни и в деня на срока, всеки праг веднъж.
 */
export const DEADLINE_KINDS = {
  VEHICLE: [
    'REVISIONE',
    'ASSICURAZIONE',
    'BOLLO',
    'TACHIGRAFO_REVISIONE',
    'TACHIGRAFO_SCARICO_VEICOLO',
    'ATP',
    'ADR_VEICOLO',
    'TAGLIANDO',
    'ALTRO',
  ],
  TRAILER: ['REVISIONE', 'ASSICURAZIONE', 'ATP', 'ADR_VEICOLO', 'TAGLIANDO', 'ALTRO'],
  DRIVER: [
    'PATENTE',
    'CQC',
    'CARTA_TACHIGRAFICA',
    'TACHIGRAFO_SCARICO_CARTA',
    'ADR_AUTISTA',
    'VISITA_MEDICA',
    'ALTRO',
  ],
} as const;
export type DeadlineSubject = keyof typeof DEADLINE_KINDS;
export type DeadlineKind = (typeof DEADLINE_KINDS)[DeadlineSubject][number];

/**
 * Повтарящите се: свалянето на данните от тахографа — картата на шофьора най-много на 28 дни, бордовото
 * устройство на 90 дни (Рег. (ЕС) 581/2010). „Fatto“ мести срока с толкова дни напред.
 */
export const REPEAT_DEFAULT: Partial<Record<DeadlineKind, number>> = {
  TACHIGRAFO_SCARICO_CARTA: 28,
  TACHIGRAFO_SCARICO_VEICOLO: 90,
};

export const STAGES = [30, 7, 0] as const;
export type Stage = (typeof STAGES)[number];

const ROME = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Rome',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Денят в Италия като YYYY-MM-DD. */
export const romeDate = (d: Date): string => ROME.format(d);

/** Дни между две дати YYYY-MM-DD (по календар, без часове). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export const addDays = (iso: string, days: number): string =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Кой праг трябва да се прати сега: най-малкият праг, който остатъкът е стигнал (`stages` в низходящ ред, последният
 * е 0), ако е по-спешен от вече пратения `reminded`. Общо за дните и за километрите (инв. 68, 94).
 */
export function nextStage<S extends number>(
  left: number,
  stages: readonly S[],
  reminded: number | null,
): S | null {
  const stage = stages.filter((s) => left <= s).at(-1) ?? null;
  if (stage === null) return null;
  return reminded === null || stage < reminded ? stage : null;
}

/** Кой праг по дни трябва да се прати сега; `reminded` е най-спешният вече пратен (по-малкото число). */
export const needsReminder = (daysLeft: number, reminded: number | null): Stage | null =>
  nextStage(daysLeft, STAGES, reminded);
