-- Собственикът, 19 декември 2026: „Inserire la scelta nella parte iniziale e compilare un modulo unico
-- per 2sg e non 2 moduli separati, se si cambia operatore e sospensioni.“ Схемата не се сменя — само данни.

-- Досега „Sì“ на окачванията (при автоматични врати — само там се питат) отваряше листа на 2SG направо, и
-- то с предимство пред избора на оператора. Сега листът се отваря само от „Vuoi compilare il modulo
-- d'ordine?“ → „2SG“: тези карти получават „Sì“ и „2SG“ — листът им остава отворен, както е бил.
-- Ако операторът е бил „Altro“, написаното остава в колоната си (`operatoreModuloAltro`), но не се вижда —
-- листът на окачванията и досега беше този, който картата показва. `updatedAt` не се мести (отворените
-- форми не получават конфликт).
UPDATE "Scheda" SET "operatoreOrdine" = true, "operatoreModulo" = 'MODULO_2SG' WHERE "sospensioni" = true AND 'AUTOMATICHE' = ANY("tipoPorte") AND ("operatoreOrdine" IS DISTINCT FROM true OR "operatoreModulo" IS DISTINCT FROM 'MODULO_2SG');
