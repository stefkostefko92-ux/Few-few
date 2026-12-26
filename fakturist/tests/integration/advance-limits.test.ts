import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  advance,
  bgToday,
  buyer,
  deduction,
  issue,
  line,
  note,
  OVER,
  prisma,
  refused,
  type Line,
} from './advance-kit.js';

const { AnnulError } = await import('../../src/documents/annul.js');

/**
 * Колко от един аванс може да се приспадне (второто ревю на 4.0, 23.12.2026): по ставка, с известията към
 * аванса и към окончателната фактура, и когато редът е написан на ръка.
 */
test('ставката на реда е ставката на аванса — 9 % ДДС не се приспада като 20 %', async () => {
  const paid = await advance('1000.00', '9');
  const goods = line('Стока', '2000.00');
  await refused(issue('380', [goods, deduction(paid.number, '1000.00', '20')]), OVER);
  const final = await issue('380', [goods, deduction(paid.number, '1000.00', '9')]);
  assert.equal(final.vatCents, 400_00n - 90_00n);
});

test('известие към окончателната с пренесения ред: дебитното не вдига основата, кредитното връща реда', async () => {
  const paid = await advance('1000.00');
  const lines = [line('Стока', '3000.00'), deduction(paid.number, '1000.00')];
  const final = await issue('380', lines);
  await refused(note('383', [final.number], lines), OVER);
  await note('383', [final.number], [line('Доплащане', '500.00')]);
  await refused(issue('380', lines), OVER);

  const other = await advance('1000.00');
  const half = [line('Стока', '1000.00'), deduction(other.number, '500.00')];
  const first = await issue('380', half);
  await note('381', [first.number], [line('Стока', '200.00'), deduction(other.number, '100.00')]);
  await refused(issue('380', [half[0]!, deduction(other.number, '600.01')]), OVER);
  await issue('380', [half[0]!, deduction(other.number, '600.00')]);
});

test('изцяло кредитирана окончателна освобождава аванса — с полето, на ръка и за известие', async () => {
  const goods = line('Стока', '3000.00');
  for (const credit of [
    () => [line('Сторно', '2000.00')],
    (number: string) => [goods, deduction(number, '1000.00')],
  ]) {
    const paid = await advance('1000.00');
    const final = await issue('380', [goods], {}, { advanceNumber: paid.number });
    await note('381', [final.number], credit(paid.number));
    const again = await issue('380', [goods], {}, { advanceNumber: paid.number });
    assert.equal(again.vatCents, 400_00n);
    await refused(issue('380', [goods, deduction(paid.number, '1000.00')]), OVER);
  }

  const partly = await advance('1000.00');
  const final = await issue('380', [goods, deduction(partly.number, '1000.00')]);
  await note('381', [final.number], [line('Отстъпка', '1999.99')]);
  await refused(issue('380', [goods, deduction(partly.number, '1000.00')]), OVER);
  await note('381', [final.number], [line('Отстъпка', '0.01')]);
  await note('381', [partly.number], [line('Върнат аванс', '1000.00')]);
  await refused(issue('380', [goods, deduction(partly.number, '1000.00')]), OVER);
});

test('изцяло платена с аванса (0.00): върната половина освобождава половината, не целия аванс', async () => {
  const paid = await advance('1000.00');
  const goods = line('Стока', '1000.00');
  const half = [line('Стока', '500.00'), deduction(paid.number, '500.00')];
  const final = await issue('380', [goods, deduction(paid.number, '1000.00')]);
  assert.equal(final.vatCents, 0n);
  await note('381', [final.number], half);
  await refused(issue('380', [goods], {}, { advanceNumber: paid.number }), /вече е приспаднат/);
  await refused(issue('380', [goods, deduction(paid.number, '500.01')]), OVER);
  await note('381', [final.number], half);
  await issue('380', [goods], {}, { advanceNumber: paid.number });
});

test('редът на ръка се познава и без нули, без интервал, с друга буква и с неразделен интервал', async () => {
  const paid = await advance('1000.00');
  await issue('380', [line('Стока', '2000.00')], {}, { advanceNumber: paid.number });
  const short = String(Number(paid.number));
  for (const name of [
    `Приспадане на аванс по фактура № ${short}`,
    `Приспадане на аванс по фактура №${paid.number}`,
    `приспадане на аванс по фактура № ${paid.number}`,
    `ПРИСПАДАНЕ  на\u00a0аванс по фактура ${short}/${bgToday}`,
    `Приспадане на аванс по фактура N ${short}`,
    `Приспадане на аванс по фактура №\u202f${short}`,
  ]) {
    await refused(
      issue('380', [line('Стока', '2000.00'), line(name, '1000.00', '20', '-1')]),
      OVER,
    );
  }

  // Записаният на ръка ред се брои и при следващата фактура; № 2 не е № 20.
  const next = await advance('100.00');
  const byHand = `приспадане на аванс по фактура №${Number(next.number)}`;
  await issue('380', [line('Стока', '200.00'), line(byHand, '100.00', '20', '-1')]);
  await refused(issue('380', [line('Стока', '200.00'), deduction(next.number, '100.00')]), OVER);
  await issue('380', [
    line('Стока', '200.00'),
    line(`${byHand}77`, '100.00', '20', '-1'), // номер от предишна програма
  ]);
});

test('известие към аванс е само към него: сумата не се дели между няколко фактури', async () => {
  const [a, b] = [await advance('1000.00'), await advance('1000.00')];
  const ordinary = await issue('380', [line('Стока', '100.00')]);
  for (const to of [
    [a.number, b.number],
    [ordinary.number, a.number],
  ]) {
    await refused(note('381', to, [line('Корекция', '100.00')]), /издайте отделно известие/i);
  }
  await note('381', [a.number], [line('Корекция', '500.00')]);
  await refused(issue('380', [line('Стока', '3000.00'), deduction(a.number, '500.01')]), OVER);
  await issue('380', [
    line('Стока', '3000.00'),
    deduction(a.number, '500.00'),
    deduction(b.number, '1000.00'),
  ]);
});

test('аванс, издаден като обикновена фактура, се приспада до основата си', async () => {
  const paid = await issue('380', [line('Авансово плащане', '1000.00')]);
  const goods = line('Стока', '3000.00');
  await issue('380', [goods, deduction(paid.number, '1000.00')]);
  await refused(issue('380', [goods, deduction(paid.number, '1000.00')]), OVER);
});

test('авансова фактура не приспада друг аванс; чужд получател — отказ и за реда на ръка', async () => {
  const paid = await advance('1000.00');
  await refused(
    issue('386', [line('Аванс 2', '2000.00'), deduction(paid.number, '1000.00')]),
    /само в окончателна фактура/,
  );
  await refused(
    issue('380', [line('Стока', '3000.00'), deduction(paid.number, '1000.00')], {
      buyer: buyer('Друга Фирма ООД', '200000002'),
    }),
    /за друг получател/,
  );
});

test('номер от предишна програма, който после стигна и нашата серия, не държи нашия документ', async () => {
  const last = await prisma.document.findFirstOrThrow({ orderBy: { number: 'desc' } });
  const next = String(Number(last.number) + 2).padStart(10, '0');
  await issue('381', [line('Корекция', '5.00')], {
    notes: ['корекция'],
    precedingInvoices: [{ number: next, issueDate: '2025-01-10' }],
  });
  const paid = await advance('100.00');
  assert.equal(paid.number, next);
  await issue('380', [line('Стока', '300.00')], {}, { advanceNumber: paid.number });

  const replaces = { documentId: paid.id, reason: 'requisite' as const };
  await assert.rejects(
    issue('386', [line('Аванс', '100.00')], {}, { replaces }),
    (error: unknown) => error instanceof AnnulError && error.code === 'hasFollowers',
    'приспаднатият аванс не се анулира',
  );
});

test('курс 0 и базово количество 0 са отказ с обяснение, не грешка на сървъра', async () => {
  const goods = line('Стока', '10.00');
  await refused(issue('380', [goods], { currency: 'USD', eurExchangeRate: '0' }), /./);
  await refused(issue('380', [{ ...goods, priceBaseQuantity: '0' } as Line]), /./);
});
