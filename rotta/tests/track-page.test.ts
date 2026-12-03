import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRACK_TEXT, renderTrackHtml } from '../src/http/track-html.js';

/** Страницата на линка за клиента (SPEC инв. 28): еднакви ключове в трите езика, всеки текст екраниран. */

test('28: текстовете на страницата — еднакви ключове в it, en, bg', () => {
  const keys = (o: object) => Object.keys(o).sort();
  assert.deepEqual(keys(TRACK_TEXT.en), keys(TRACK_TEXT.it));
  assert.deepEqual(keys(TRACK_TEXT.bg), keys(TRACK_TEXT.it));
});

test('28: градът и фирмата се екранират; закъснението и ETA се виждат', () => {
  const page = renderTrackHtml(
    {
      status: 'IN_PROGRESS',
      stops: [
        {
          seq: 1,
          kind: 'DELIVERY',
          city: '<script>x</script>',
          status: 'PENDING',
          eta: '2026-12-03T19:45:00.000Z',
          delayed: true,
          completedAt: null,
        },
      ],
    },
    {
      lang: 'it',
      nonce: 'n',
      token: 'tok',
      company: 'A & B',
      color: 'javascript:1',
      now: new Date('2026-12-03T19:00:00Z'),
    },
  );
  assert.ok(!page.includes('<script>'));
  assert.match(page, /&lt;script&gt;/);
  assert.match(page, /A &amp; B/);
  assert.match(page, /Arrivo previsto .*20:45 · in ritardo/);
  assert.match(page, /--a:#1A5FB4/, 'невалиден цвят → цветът по подразбиране');
});
