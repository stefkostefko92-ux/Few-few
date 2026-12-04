/**
 * Колко дни дневникът на грешките на nginx пази ред, след което го трие сам (Приложение A, поверителността;
 * SPEC инв. 88). Изпълнителят е `deploy/logrotate.conf` — `tests/retention-config.test.ts` пази двете в съгласие.
 */
export const ERROR_LOG_DAYS = 15;
