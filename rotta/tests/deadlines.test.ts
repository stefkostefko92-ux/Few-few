import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEADLINE_KINDS,
  REPEAT_DEFAULT,
  daysBetween,
  needsReminder,
  romeDate,
} from '../src/domain/deadlines.js';

/** Сроковете (SPEC инв. 68): кога се напомня — 30, 7 и 0 дни, всеки праг веднъж. */

test('68: денят е италианският (Europe/Rome), не UTC', () => {
  assert.equal(romeDate(new Date('2026-12-31T23:30:00Z')), '2027-01-01');
  assert.equal(romeDate(new Date('2026-07-01T21:59:00Z')), '2026-07-01');
  assert.equal(daysBetween('2026-12-02', '2026-12-09'), 7);
  assert.equal(daysBetween('2026-12-02', '2026-11-30'), -2);
  assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2, 'смяната на часа не мести деня');
});

test('68: праговете — 30, 7, в деня и след него; всеки веднъж, по-спешният след по-малко спешния', () => {
  assert.equal(needsReminder(45, null), null);
  assert.equal(needsReminder(30, null), 30);
  assert.equal(needsReminder(12, 30), null, '30 вече е пратен');
  assert.equal(needsReminder(7, 30), 7);
  assert.equal(needsReminder(3, null), 7, 'нов срок след 3 дни — веднага прагът 7');
  assert.equal(needsReminder(0, 7), 0);
  assert.equal(needsReminder(-5, 0), null, 'изтеклият — веднъж');
  assert.equal(needsReminder(-5, null), 0);
});

test('68: видовете по субект; свалянето от тахографа се повтаря (карта 28, превоз 90 дни)', () => {
  assert.ok(DEADLINE_KINDS.VEHICLE.includes('REVISIONE'));
  assert.ok(DEADLINE_KINDS.DRIVER.includes('CQC'));
  assert.ok(!(DEADLINE_KINDS.DRIVER as readonly string[]).includes('REVISIONE'));
  assert.ok(!(DEADLINE_KINDS.TRAILER as readonly string[]).includes('TACHIGRAFO_SCARICO_VEICOLO'));
  assert.equal(REPEAT_DEFAULT.TACHIGRAFO_SCARICO_CARTA, 28);
  assert.equal(REPEAT_DEFAULT.TACHIGRAFO_SCARICO_VEICOLO, 90);
});
