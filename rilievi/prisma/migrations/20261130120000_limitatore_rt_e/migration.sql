-- Изчислението за ограничителя е направено наново по листа „Limitatore“ на RT-E MOD 10411-1 vers. 1.36 и бележката
-- „Paracadute e intervento limitatore in base al collaudo“ (собственикът, 30 ноември 2026). Записите на старото
-- изчисление ({vn, tipo, norma, intervento} — без годината на колаудото) се трият по решение на собственика („Изтрий
-- ги“; само тестовите му фирми). Новото пази `anno` — то не се пипа. Регистърът на изтеглените PDF-и
-- (EmissioneCalcolo) и одитът остават.
DELETE FROM "CalcoloLimitatore" WHERE NOT ("dati" ? 'anno');
