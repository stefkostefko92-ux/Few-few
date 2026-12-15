import type { CustomerCandidate } from '../src/domain/ai-order.js';
import type { ModelOrder, ModelStop } from '../src/domain/ai-order-schema.js';

/** Общите данни за тестовете на черновата от документ (SPEC инв. 108). */

export const stop = (over: Partial<ModelStop> = {}): ModelStop => ({
  kind: 'DELIVERY',
  name: 'Magazzino Verdi',
  address: 'Via Roma 1',
  city: 'Milano',
  postalCode: '20100',
  province: 'MI',
  country: 'IT',
  date: null,
  timeFrom: null,
  timeTo: null,
  goods: null,
  packages: null,
  weightKg: null,
  palletType: null,
  palletTypeName: null,
  pallets: null,
  dangerousGoods: null,
  notes: null,
  ...over,
});

export const order = (over: Partial<ModelOrder> = {}): ModelOrder => ({
  customerName: 'Rossi Trasporti S.r.l.',
  customerVat: 'IT 01234567890',
  reference: 'ORD-77',
  loadDate: '2026-12-10',
  deliveryDate: '2026-12-11',
  price: '1250.50',
  notes: null,
  stops: [stop({ kind: 'PICKUP', name: 'Rossi', address: 'Via Po 5' }), stop()],
  remarks: [],
  ...over,
});

export const ROSSI: CustomerCandidate = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Rossi Trasporti S.r.l.',
  vatNumber: '01234567890',
  taxCode: null,
};
export const BIANCHI: CustomerCandidate = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Bianchi SpA',
  vatNumber: null,
  taxCode: '09876543210',
};
export const codes = (w: { code: string }[]) => w.map((x) => x.code);
