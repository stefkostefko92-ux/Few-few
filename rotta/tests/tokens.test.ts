import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signDevice, signOffice, verifyDevice, verifyOffice } from '../src/auth/tokens.js';

const officeSecret = 'o'.repeat(40);
const deviceSecret = 'd'.repeat(40);

test('офисната сесия носи версиите, втория фактор и aud=office', async () => {
  const token = await signOffice(
    { userId: 'u1', companyId: 'c1', sessionVersion: 3, membershipVersion: 2, secondFactor: true },
    officeSecret,
  );
  assert.deepEqual(await verifyOffice(token, officeSecret), {
    userId: 'u1',
    companyId: 'c1',
    sessionVersion: 3,
    membershipVersion: 2,
    secondFactor: true,
  });
});

test('стар токен без `tf` е без втори фактор (fail closed)', async () => {
  const { SignJWT } = await import('jose');
  const legacy = await new SignJWT({ cid: 'c1', sv: 0, mv: 0 })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer('rotta')
    .setAudience('office')
    .setSubject('u1')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(officeSecret));
  assert.equal((await verifyOffice(legacy, officeSecret))?.secondFactor, false);
});

test('токен на устройство не минава за офисна сесия, дори със същата тайна (H1)', async () => {
  const device = await signDevice(
    { deviceId: 'd1', companyId: 'c1', driverId: 'r1' },
    officeSecret,
  );
  assert.equal(await verifyOffice(device, officeSecret), null);
  const office = await signOffice(
    { userId: 'u1', companyId: 'c1', sessionVersion: 0, membershipVersion: 0, secondFactor: false },
    deviceSecret,
  );
  assert.equal(await verifyDevice(office, deviceSecret), null);
});

test('устройството: aud=device, правилната тайна', async () => {
  const t = await signDevice({ deviceId: 'd1', companyId: 'c1', driverId: 'r1' }, deviceSecret);
  assert.deepEqual(await verifyDevice(t, deviceSecret), {
    deviceId: 'd1',
    companyId: 'c1',
    driverId: 'r1',
  });
  assert.equal(await verifyDevice(t, officeSecret), null);
  assert.equal(await verifyDevice('not-a-jwt', deviceSecret), null);
});
