/** Общите данни за тестовете на commesse (SPEC инв. 84). */

export function commessaBody(customerId: string, over: Record<string, unknown> = {}) {
  return {
    customerId,
    reference: 'ORD-1',
    loadDate: '2026-12-04',
    deliveryDate: '2026-12-05',
    priceCents: 30_000,
    stops: [
      { kind: 'PICKUP', name: 'Ceramiche', address: 'Via Radici 5', city: 'Sassuolo' },
      {
        kind: 'DELIVERY',
        name: 'Rossi',
        address: 'Via Roma 1',
        city: 'Modena',
        goodsDescription: 'Piastrelle',
        packageCount: 12,
      },
    ],
    ...over,
  };
}

export interface CommessaJson {
  id: string;
  number: number;
  year: number;
  code: string;
  state: string;
  status: string;
  tripId: string | null;
  stops: { kind: string; seq: number }[];
}
