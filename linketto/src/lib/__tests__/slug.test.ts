import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidSlug, normalizeSlug, transliterate } from '../slug';

// Закон за транслитерацията (ДВ 19/2009): чл. 4 — таблицата; чл. 5(2) — „ия“ в края на думата е „ia“; чл. 6 —
// „България“ е „Bulgaria“; чл. 7(3) и чл. 8 — примерите „София-юг“ и „Горна Оряховица“. Сверено с текста на МРРБ
// (mrrb.bg, Transliteration Act), 01.12.2026.
test('транслитерира кирилица по закона (чл. 4, 5(2), 6)', () => {
  assert.equal(transliterate('мария'), 'maria');
  assert.equal(transliterate('Юлия Щерева'), 'yulia shtereva');
  assert.equal(transliterate('България'), 'bulgaria');
  assert.equal(transliterate('Илияна'), 'iliyana', '„ия“ в средата на думата остава „iya“');
  assert.equal(transliterate('София-юг'), 'sofia-yug', 'тирето е край на дума (чл. 7(3))');
  assert.equal(transliterate('Горна Оряховица'), 'gorna oryahovitsa');
  assert.equal(transliterate('Златни пясъци'), 'zlatni pyasatsi');
  assert.equal(transliterate('Джордж Дзенков'), 'dzhordzh dzenkov', 'дж/дз буква по буква (чл. 5(1))');
});

test('разложеното „й“ (и + U+0306) се нормализира преди транслитерацията', () => {
  assert.equal(transliterate('Николаи\u0306'), 'nikolay');
  assert.equal(normalizeSlug('Николаи\u0306 Иванов'), 'nikolay-ivanov');
});

test('нормализира до валиден slug', () => {
  assert.equal(normalizeSlug('Мария Петрова'), 'maria-petrova');
  assert.equal(normalizeSlug('  hello__world  '), 'hello-world');
  assert.equal(normalizeSlug('café!'), 'cafe');
});

test('валидира slug', () => {
  assert.ok(isValidSlug('mariya-petrova'));
  assert.ok(isValidSlug('ab'));
  assert.ok(!isValidSlug('-lead'));
  assert.ok(!isValidSlug('trail-'));
  assert.ok(!isValidSlug('admin'));
  assert.ok(!isValidSlug('u'));
  // кратък хост: slug в корена не бива да съвпада с маршрут или език
  assert.ok(!isValidSlug('tools'));
  assert.ok(!isValidSlug('bg'));
  assert.ok(!isValidSlug('nap'));
  assert.ok(!isValidSlug(''));
});
