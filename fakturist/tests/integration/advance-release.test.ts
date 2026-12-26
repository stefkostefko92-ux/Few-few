import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  advance,
  deduction,
  issue,
  line,
  note,
  OVER,
  prisma,
  refused,
  type Line,
} from './advance-kit.js';

/**
 * Освободен аванс се приспада веднъж и във времето (повторното ревю, 23.12.2026): известие или замяна на
 * известие, които пак „закачат“ първата окончателна, се отказват, ако авансът вече е в друга фактура.
 */
const goods = line('Стока', '3000.00');
const plain = (price: string) => [line('Корекция', price)];

/** Аванс 1000 → окончателна 3000 − 1000 → кредитно известие `credit` → втора окончателна с ред `again`. */
async function freedAndUsed(credit: (number: string) => Line[], again: string) {
  const paid = await advance('1000.00');
  const first = await issue('380', [goods, deduction(paid.number, '1000.00')]);
  const lines = credit(paid.number);
  const freeing = await note('381', [first.number], lines);
  await issue('380', [goods, deduction(paid.number, again)]);
  return { first, freeing, lines };
}

test('дебитно към освободената фактура не я връща, щом авансът е в друга', async () => {
  const { first } = await freedAndUsed(() => plain('2000.00'), '1000.00');
  await refused(note('383', [first.number], plain('2000.00')), OVER);
});

test('замяна на известието, което е освободило аванса — цяло, с реда или частично', async () => {
  const cases: Array<[(number: string) => Line[], string]> = [
    [() => plain('2000.00'), '1000.00'],
    [(n) => [line('Стока', '1500.00'), deduction(n, '1000.00')], '1000.00'],
    [(n) => [line('Стока', '900.00'), deduction(n, '400.00')], '400.00'],
  ];
  for (const [credit, again] of cases) {
    const { first, freeing, lines } = await freedAndUsed(credit, again);
    await refused(note('381', [first.number], plain('100.00'), freeing.id), OVER);
    const old = await prisma.document.findUniqueOrThrow({ where: { id: freeing.id } });
    assert.equal(old.status, 'ISSUED', 'отказът връща и анулирането');
    await note('381', [first.number], lines, freeing.id); // същата сума — минава
  }
});

test('върнат аванс: замяната на известието към окончателната не го приспада наново', async () => {
  const paid = await advance('1000.00');
  const first = await issue('380', [goods, deduction(paid.number, '1000.00')]);
  const freeing = await note('381', [first.number], plain('2000.00'));
  await note('381', [paid.number], plain('1000.00'));
  await refused(note('381', [first.number], plain('1.00'), freeing.id), OVER);
});

test('аванс като обикновена фактура: след приспадането се кредитира само свободното', async () => {
  const paid = await issue('380', [line('Авансово плащане', '1000.00')]);
  await issue('380', [goods, deduction(paid.number, '600.00')]);
  await refused(note('381', [paid.number], plain('400.01')), OVER);
  await note('381', [paid.number], plain('400.00'));
});

test('заварено двойно приспадане се поправя: известие, което не влошава сметката, минава', async () => {
  const paid = await advance('1000.00');
  await issue('380', [goods, deduction(paid.number, '1000.00')]);
  const twice = await issue('380', [goods, line('Аванс', '1000.00', '20', '-1')]);
  const row = await prisma.document.findUniqueOrThrow({ where: { id: twice.id } });
  const input = row.input as { lines: Array<{ name: string }> };
  input.lines[1]!.name = deduction(paid.number, '1000.00').name;
  await prisma.document.update({ where: { id: twice.id }, data: { input } });

  await note('381', [twice.number], plain('10.00'));
  await note('381', [twice.number], [line('Стока', '900.00'), deduction(paid.number, '500.00')]);
  await refused(note('383', [twice.number], [goods, deduction(paid.number, '1.00')]), OVER);
});

test('номер от предишна програма с наставка не е нашият; с дата след наклонена черта — е', async () => {
  const paid = await advance('100.00');
  const byHand = (suffix: string) => [
    goods,
    line(`Приспадане на аванс по фактура № ${Number(paid.number)}${suffix}`, '500.00', '20', '-1'),
  ];
  await issue('380', byHand('-345'));
  await issue('380', byHand('/2025'));
  await refused(issue('380', byHand('/2.12.2026')), OVER);
  await refused(issue('380', byHand(' от 02.12.2026')), OVER);
});
