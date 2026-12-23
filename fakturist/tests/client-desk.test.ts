import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deskPage, deskStep, type DeskFacts, type DeskGroup } from '../src/accounts/client-desk.js';
import { readCursor, type Cursor } from '../src/http/pagination.js';

const base: DeskFacts = {
  status: 'ACTIVE',
  manages: true,
  hasOwner: true,
  invited: false,
  terminated: false,
  verification: null,
};

test('следващата стъпка на клиента се смята от пълномощното, проверката и собственика', () => {
  const step = (over: Partial<DeskFacts>) => deskStep({ ...base, ...over }).step;
  assert.equal(step({}), 'ready');
  assert.equal(step({ status: 'REVOKED', verification: 'REQUIRED' }), 'off');
  assert.equal(step({ status: 'PENDING', verification: 'REQUIRED' }), 'upload');
  assert.equal(step({ status: 'PENDING', hasOwner: false }), 'invite');
  assert.equal(step({ status: 'PENDING' }), 'awaitOwner');
  assert.equal(step({ status: 'PENDING', hasOwner: false, invited: true }), 'awaitInvite');
  assert.equal(step({ status: 'PENDING', hasOwner: false, manages: false }), 'awaitReview');
  assert.equal(step({ verification: 'SUBMITTED' }), 'inReview');
  assert.equal(step({ verification: 'REQUIRED', manages: false }), 'awaitDocs');
});

test('панелът: чакащите първо, търсене по име и ЕИК, странициране без дубли и загуби', () => {
  const groups: DeskGroup[] = ['ready', 'todo', 'wait'];
  const rows = Array.from({ length: 7 }, (_, i) => ({
    id: `clientrow000000000000${i}`,
    name: i < 2 ? 'Еднакво име' : `Фирма ${i}`,
    eik: `10000000${i}`,
    group: groups[i % 3]!,
  }));
  const seen: string[] = [];
  let cursor: Cursor | null = null;
  for (;;) {
    const page = deskPage(rows, { query: '', group: null, cursor, size: 2 });
    seen.push(...page.items.map((r) => r.id));
    if (!page.next) break;
    cursor = readCursor(page.next);
    assert.ok(cursor, 'курсорът на панела се чете обратно');
  }
  assert.equal(new Set(seen).size, 7);
  assert.equal(seen.length, 7);
  assert.equal(rows.find((r) => r.id === seen[0])!.group, 'todo');
  const byEik = deskPage(rows, { query: '100000003', group: null, cursor: null });
  assert.deepEqual(
    byEik.items.map((r) => r.id),
    ['clientrow0000000000003'],
  );
  const todo = deskPage(rows, { query: 'фирма', group: 'todo', cursor: null });
  assert.equal(todo.matched, todo.counts.todo);
});
