// Claude само през Vertex AI в ЕС (правилото на репото). Прегледът на #556 (AI-джията):
// (1) проверката пускаше europe-west2 (Лондон) и europe-west6 (Цюрих) — не са в ЕС;
// (2) Vertex клиентът нямаше изричен baseURL, а ANTHROPIC_VERTEX_BASE_URL от средата надделява над
//     региона — проверката за ЕС можеше да се заобиколи.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EU_REGION } from '../src/config.js';
import { VertexDiagnosisModel } from '../src/ai/model.js';

test('ЕС регионите минават, Лондон и Цюрих — не', () => {
  for (const r of [
    'eu',
    'europe-west1',
    'europe-west3',
    'europe-west4',
    'europe-west8',
    'europe-west9',
    'europe-north1',
    'europe-central2',
    'europe-southwest1',
  ]) {
    assert.ok(EU_REGION.test(r), r);
  }
  for (const r of [
    'europe-west2',
    'europe-west6',
    'us-east5',
    'global',
    'us',
    'europe-west',
    'eu-west1',
  ]) {
    assert.ok(!EU_REGION.test(r), r);
  }
});

// Google auth зарежда идентификацията на заден план: фалшив service account (без мрежа — тестът
// гледа само адреса, не вика модела).
const creds = join(mkdtempSync(join(tmpdir(), 'chatchat-eu-')), 'sa.json');
writeFileSync(
  creds,
  JSON.stringify({
    type: 'service_account',
    project_id: 'p',
    client_email: 'x@p.iam.gserviceaccount.com',
    private_key: 'x',
  }),
);
process.env.GOOGLE_APPLICATION_CREDENTIALS = creds;

test('Vertex клиентът ползва ЕС адреса дори при ANTHROPIC_VERTEX_BASE_URL в средата', () => {
  const prev = process.env.ANTHROPIC_VERTEX_BASE_URL;
  process.env.ANTHROPIC_VERTEX_BASE_URL = 'https://us-east5-aiplatform.googleapis.com/v1';
  try {
    const m = new VertexDiagnosisModel({
      VERTEX_PROJECT_ID: 'p',
      VERTEX_REGION: 'eu',
      AI_TIMEOUT_MS: 1000,
    });
    const base = (m as unknown as { client: { baseURL: string } }).client.baseURL;
    assert.equal(base, 'https://aiplatform.eu.rep.googleapis.com/v1');
  } finally {
    if (prev === undefined) delete process.env.ANTHROPIC_VERTEX_BASE_URL;
    else process.env.ANTHROPIC_VERTEX_BASE_URL = prev;
  }
});
