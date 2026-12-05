import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cargoStops, returnMove, routeLabel } from '../src/domain/return-stop.js';

/** „Rientro in sede“ (SPEC инв. 89): винаги последна, извън фактурата. */

test('89: cargoStops маха само Rientro и пази реда', () => {
  const stops = [
    { kind: 'PICKUP', seq: 1 },
    { kind: 'RETURN', seq: 3 },
    { kind: 'DELIVERY', seq: 2 },
  ];
  assert.deepEqual(cargoStops(stops), [stops[0], stops[2]]);
  assert.deepEqual(cargoStops([]), []);
});

test('89: returnMove — Rientro, която не е последна, отива след най-голямото seq', () => {
  const a = { id: 'a', kind: 'PICKUP', seq: 1 };
  const b = { id: 'b', kind: 'DELIVERY', seq: 3 };
  assert.deepEqual(returnMove([a, { id: 'r', kind: 'RETURN', seq: 2 }, b]), { id: 'r', seq: 4 });
  assert.deepEqual(
    returnMove([a, b, { id: 'r', kind: 'RETURN', seq: 3 }]),
    { id: 'r', seq: 4 },
    'равно seq',
  );
  assert.equal(returnMove([a, b, { id: 'r', kind: 'RETURN', seq: 4 }]), null, 'вече е последна');
  assert.equal(returnMove([a, b]), null, 'няма Rientro');
  assert.equal(returnMove([{ id: 'r', kind: 'RETURN', seq: 1 }]), null, 'сама');
});

test('89: маршрутът във фактурата — първата → последната спирка без Rientro', () => {
  const pick = { kind: 'PICKUP', city: 'Sassuolo', name: 'Ceramiche' };
  const drop = { kind: 'DELIVERY', city: null, name: 'Magazzino Rossi' };
  const home = { kind: 'RETURN', city: 'Bologna', name: 'Trasporti Alfa' };
  assert.equal(routeLabel([pick, drop, home]), ' Sassuolo → Magazzino Rossi');
  assert.equal(routeLabel([home]), '');
  assert.equal(routeLabel([]), '');
});
