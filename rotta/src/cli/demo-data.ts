/** Данните на демо фирмата (demo-seed): спирките на курса за днес и базата за „Rientro in sede“. */

export type StopSeed = {
  kind: 'PICKUP' | 'DELIVERY';
  name: string;
  address: string;
  postalCode: string;
  city: string;
  province: string;
  lat: number;
  lng: number;
  by?: string;
  from?: string;
  to?: string;
  expectedCents?: number;
  parcels: number;
  goods?: string;
  notes?: string;
  phone?: string;
};

export const STOPS: StopSeed[] = [
  {
    kind: 'PICKUP',
    name: 'Ceramiche Valsamoggia',
    address: 'Via Lunga 14',
    postalCode: '40053',
    city: 'Valsamoggia',
    province: 'BO',
    lat: 44.5072,
    lng: 11.1301,
    from: '06:30',
    to: '07:00',
    parcels: 12,
    goods: 'Piastrelle in gres, 4 bancali',
    phone: '+39 051 555 0101',
  },
  {
    kind: 'DELIVERY',
    name: 'Magazzini Reno',
    address: 'Via I. Barozzi 8',
    postalCode: '40050',
    city: 'Monteveglio',
    province: 'BO',
    lat: 44.4694,
    lng: 11.0962,
    by: '08:00',
    expectedCents: 125_000,
    parcels: 12,
    goods: 'Piastrelle in gres, 4 bancali',
    notes: 'Scarico alla rampa 3. In accettazione chiedono il DDT firmato in due copie.',
    phone: '+39 051 555 0102',
  },
  {
    kind: 'DELIVERY',
    name: 'Ferramenta Corticella',
    address: 'Via di Corticella 181',
    postalCode: '40128',
    city: 'Bologna',
    province: 'BO',
    lat: 44.5302,
    lng: 11.3504,
    from: '10:00',
    to: '12:00',
    parcels: 3,
    goods: 'Minuteria e utensili',
    phone: '+39 051 555 0103',
  },
  {
    kind: 'DELIVERY',
    name: 'Edil Santerno',
    address: 'Via Emilia 302',
    postalCode: '40026',
    city: 'Imola',
    province: 'BO',
    lat: 44.3531,
    lng: 11.714,
    parcels: 5,
    goods: 'Sacchi di malta, 1 bancale',
  },
  {
    kind: 'PICKUP',
    name: 'Vetreria del Rubicone',
    address: 'Via del Lavoro 9',
    postalCode: '47039',
    city: 'Savignano sul Rubicone',
    province: 'FC',
    lat: 44.0921,
    lng: 12.399,
    from: '14:00',
    to: '16:00',
    parcels: 0,
    notes: 'Vetri fragili: cinghie e angolari a bordo.',
  },
  {
    kind: 'DELIVERY',
    name: 'Casa & Cantiere',
    address: 'Via Tolemaide 4',
    postalCode: '47822',
    city: 'Santarcangelo di Romagna',
    province: 'RN',
    lat: 44.0631,
    lng: 12.4469,
    to: '17:00',
    expectedCents: 38_450,
    parcels: 2,
    phone: '+39 0541 555 0106',
  },
  {
    kind: 'DELIVERY',
    name: 'Arredi Marecchia',
    address: 'Via Marecchiese 77',
    postalCode: '47923',
    city: 'Rimini',
    province: 'RN',
    lat: 44.0418,
    lng: 12.5189,
    parcels: 1,
    goods: 'Vetrata, 1 cassa',
  },
];

/** Базата на демо фирмата (SPEC инв. 89): курсът завършва с „Rientro in sede“ там. */
export const DEMO_DEPOT = {
  depotAddress: 'Via del Lavoro 8',
  depotPostalCode: '40056',
  depotCity: 'Valsamoggia',
  depotProvince: 'BO',
  depotCountry: 'IT',
  autoReturn: true,
} as const;
export const DEPOT_PIN = { lat: 44.5021, lng: 11.1312 } as const;
