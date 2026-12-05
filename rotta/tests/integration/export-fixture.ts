import assert from 'node:assert/strict';
import { readTarGz } from '../../src/export/tar.js';
import { runPendingJobs } from '../../src/jobs/runner.js';
import { call, type Harness } from './harness.js';

/** Пълният износ по Data Act (SPEC инв. 27): поръчка, работникът, еднократното сваляне, разчетеният data.json. */
export async function exportData(h: Harness, cookie: string): Promise<Record<string, unknown[]>> {
  const ex = await call(h, 'POST', '/api/v1/exports', { cookie, body: {} });
  assert.equal(ex.status, 202, JSON.stringify(ex.json));
  await runPendingJobs({ db: h.db, config: h.config });
  const id = String(ex.json.id);
  const st = await call(h, 'GET', `/api/v1/exports/${id}`, { cookie });
  assert.equal(st.json.status, 'READY');
  const dl = await call(h, 'POST', `/api/v1/exports/${id}/download`, {
    cookie,
    body: { token: String(st.json.downloadToken) },
  });
  assert.equal(dl.status, 200);
  const file = readTarGz(dl.body).find((f) => f.name === 'data.json');
  assert.ok(file, 'data.json е в архива');
  return JSON.parse(file.data.toString('utf8')) as Record<string, unknown[]>;
}
