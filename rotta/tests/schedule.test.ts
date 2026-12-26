import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scheduler } from '../src/jobs/schedule.js';

/** Тактът на worker-а: всяка задача със собствен срок и собствена грешка (една падаща не спира другите). */

const MIN = 60_000;

test('падаща задача не спира следващите и не се повтаря на всеки такт', async () => {
  const calls: string[] = [];
  const errors: string[] = [];
  const tick = scheduler(
    [
      { name: 'tacho', everyMs: 60 * MIN, run: async () => void calls.push('tacho') },
      {
        name: 'boom',
        everyMs: 60 * MIN,
        run: async () => {
          calls.push('boom');
          throw new Error('EACCES');
        },
      },
      { name: 'deadlines', everyMs: 60 * MIN, run: async () => void calls.push('deadlines') },
    ],
    { retryMs: 5 * MIN, onError: (name) => errors.push(name) },
  );
  await tick(0);
  assert.deepEqual(calls, ['tacho', 'boom', 'deadlines']);
  assert.deepEqual(errors, ['boom']);
  calls.length = 0;
  await tick(15_000);
  assert.deepEqual(calls, [], 'нищо преди срока, и падналата не се пуска на всеки 15 s');
  await tick(5 * MIN);
  assert.deepEqual(calls, ['boom'], 'падналата — след retryMs, успешните — след своя срок');
  calls.length = 0;
  await tick(7 * MIN);
  assert.deepEqual(calls, [], 'падналата пак — следващият опит е 5 мин след нея');
  await tick(60 * MIN);
  assert.deepEqual(calls, ['tacho', 'boom', 'deadlines']);
});

test('задача без срок се пуска на всеки такт; retryMs не удължава по-кратък срок', async () => {
  let jobs = 0;
  let sessions = 0;
  const tick = scheduler(
    [
      { name: 'jobs', everyMs: 0, run: async () => void jobs++ },
      {
        name: 'sessions',
        everyMs: MIN,
        run: async () => {
          sessions++;
          throw new Error('x');
        },
      },
    ],
    { retryMs: 5 * MIN, onError: () => {} },
  );
  await tick(0);
  await tick(15_000);
  await tick(MIN);
  assert.equal(jobs, 3);
  assert.equal(sessions, 2, 'повторът е след min(срок, retryMs)');
});
