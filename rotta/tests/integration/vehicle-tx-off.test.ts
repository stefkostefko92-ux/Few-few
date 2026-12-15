import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { purgeExpired } from '../../src/services/maintenance.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { enableFuelToll } from './vehicle-tx.test.js';

/**
 * Картите за гориво и пътните такси при изключен модул (SPEC инв. 103): новите вносове спират, а внесените се
 * виждат в списъка на вносовете и се отменят (изтриване по чл. 17 и 28(3)(g) GDPR без ново приемане на договора).
 * Празните вносове (транзакциите им са изтекли) се трият от работника.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const NOW = new Date('2026-12-06T10:00:00Z');

describe('карти за гориво при изключен модул (инв. 103)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let mgr = '';
  let plate = '';

  before(async () => {
    h = await startHarness({}, { now: () => NOW });
    A = await seedCompany(h, 'gamma');
    mgr = await login(h, A.users.MANAGER);
    plate = (await h.db.vehicle.findUniqueOrThrow({ where: { id: A.vehicleId } })).plate;
  });
  after(async () => {
    await h?.close();
  });

  const send = (csv: string) =>
    call(h, 'POST', '/api/v1/vehicle-tx/import?kind=TOLL', {
      cookie: mgr,
      raw: Buffer.from(csv, 'utf8'),
      type: 'text/csv',
    });

  test('103: switched off → no new import and no transactions; the imports stay listed and can be undone', async () => {
    await enableFuelToll(h, A.id);
    const imp = await send(`Data;Ora;Targa;Netto\n01/12/2026;10:00;${plate};12,00\n`);
    assert.equal(imp.status, 201, JSON.stringify(imp.json));
    await h.db.moduleConsent.deleteMany({ where: { companyId: A.id, module: 'FUEL_TOLL' } });

    const again = await send(`Data;Ora;Targa;Netto\n02/12/2026;10:00;${plate};12,00\n`);
    assert.equal(again.json.error, 'MODULE_OFF');
    const tx = await call(h, 'GET', '/api/v1/vehicle-tx?from=2026-12-01&to=2026-12-31', {
      cookie: mgr,
    });
    assert.equal(tx.json.error, 'MODULE_OFF');

    const list = await call(h, 'GET', '/api/v1/vehicle-tx/imports', { cookie: mgr });
    assert.equal(list.status, 200, JSON.stringify(list.json));
    const [row] = list.json.imports as { id: string; netCents: number }[];
    assert.equal(row?.netCents, 1_200);
    const del = await call(h, 'DELETE', `/api/v1/vehicle-tx/imports/${row!.id}`, { cookie: mgr });
    assert.equal(del.status, 200, JSON.stringify(del.json));
    assert.equal(await h.db.vehicleTx.count({ where: { companyId: A.id } }), 0);
  });

  test('103: the worker deletes an import whose transactions have all expired, not a fresh one', async () => {
    const old = await h.db.vehicleTxImport.create({
      data: {
        companyId: A.id,
        kind: 'TOLL',
        rows: 1,
        duplicates: 0,
        createdAt: new Date('2020-01-01T00:00:00Z'),
      },
    });
    const fresh = await h.db.vehicleTxImport.create({
      data: { companyId: A.id, kind: 'TOLL', rows: 1, duplicates: 0, createdAt: NOW },
    });
    const out = await purgeExpired(h.db, NOW);
    assert.equal(out.vehicleTxImports, 1);
    assert.equal(await h.db.vehicleTxImport.count({ where: { id: old.id } }), 0);
    assert.equal(
      await h.db.vehicleTxImport.count({ where: { id: fresh.id } }),
      1,
      'the import in progress (its rows not written yet) stays',
    );
  });
});
