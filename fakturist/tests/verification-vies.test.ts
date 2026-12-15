import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkVies, sameCompanyName } from '../src/verification/vies.js';

/**
 * SPEC 104: VIES е сигнал — валиден ли е ДДС номерът и какво наименование знае ЕС за него. Недостъпен VIES
 * не спира подаването („не отговори“). Номерът отива без „BG“ в адреса; нищо друго не се праща.
 */
const response = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

test('валиден номер — наименованието и адресът от VIES; заявката е само с номера', async () => {
  let url = '';
  const result = await checkVies('BG131063188', (input) => {
    url = String(input);
    return response(200, {
      isValid: true,
      userError: 'VALID',
      name: 'ПЕКАРНА ЗОРА ЕООД',
      address: 'ул. Раковски 2, гр. Перник 2300',
    });
  });
  assert.equal(url, 'https://ec.europa.eu/taxation_customs/vies/rest-api/ms/BG/vat/131063188');
  assert.equal(result.status, 'valid');
  assert.equal(result.name, 'ПЕКАРНА ЗОРА ЕООД');
  assert.equal(result.address, 'ул. Раковски 2, гр. Перник 2300');
});

test('невалиден номер; недостъпна държава, грешка и таймаут — „не отговори“, без хвърляне', async () => {
  assert.equal(
    (await checkVies('BG131063188', () => response(200, { isValid: false, userError: 'INVALID' })))
      .status,
    'invalid',
  );
  assert.equal(
    (
      await checkVies('BG131063188', () =>
        response(200, { isValid: false, userError: 'MS_UNAVAILABLE' }),
      )
    ).status,
    'unavailable',
  );
  assert.equal((await checkVies('BG131063188', () => response(500, {}))).status, 'unavailable');
  assert.equal(
    (await checkVies('BG131063188', () => Promise.reject(new Error('мрежа')))).status,
    'unavailable',
  );
  const slow = await checkVies(
    'BG131063188',
    (_input, init) =>
      new Promise((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new Error('прекъснато'))),
      ),
    20,
  );
  assert.equal(slow.status, 'unavailable');
});

test('номер, който не е български ДДС номер, не се праща', async () => {
  let called = false;
  const result = await checkVies('DE123456789', () => {
    called = true;
    return response(200, {});
  });
  assert.equal(called, false);
  assert.equal(result.status, 'unavailable');
});

test('наименование: без правна форма, кавички, главни/малки и интервали', () => {
  assert.equal(sameCompanyName('Пекарна Зора ЕООД', 'ПЕКАРНА ЗОРА ЕООД'), true);
  assert.equal(sameCompanyName('„Пекарна Зора“ ЕООД', 'ПЕКАРНА ЗОРА'), true);
  assert.equal(sameCompanyName('Пекарна   Зора ООД', 'пекарна зора еоод'), true);
  assert.equal(sameCompanyName('ЕТ „Иван Петров – Ива“', 'ИВАН ПЕТРОВ - ИВА'), true);
  assert.equal(sameCompanyName('Пекарна Зора ЕООД', 'Пекарна Изгрев ЕООД'), false);
  assert.equal(sameCompanyName('', 'ПЕКАРНА'), false);
});
