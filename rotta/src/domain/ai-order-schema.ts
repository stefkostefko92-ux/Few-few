import { z } from 'zod';
import { PALLET_TYPES } from './pallets.js';

/**
 * Какво връща моделът за поръчка от документ (SPEC инв. 108): JSON схемата за структурирания изход и zod за
 * проверката след него. Схемата е без числови и дължинни граници (доставчикът не ги приема) — границите са в
 * `draftFromModel`. Всяко поле е задължително в схемата, но може да е null.
 */

type Json = Record<string, unknown>;
const nullable = (type: string, description: string): Json => ({
  anyOf: [{ type }, { type: 'null' }],
  description,
});
const object = (properties: Record<string, Json>): Json => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const STOP_SCHEMA = object({
  kind: {
    type: 'string',
    enum: ['PICKUP', 'DELIVERY'],
    description: 'PICKUP = carico/ritiro, DELIVERY = scarico/consegna',
  },
  name: nullable('string', 'Ragione sociale o nome del luogo'),
  address: nullable('string', 'Via e numero civico'),
  city: nullable('string', 'Comune'),
  postalCode: nullable('string', 'CAP'),
  province: nullable('string', 'Sigla della provincia, es. MI'),
  country: nullable('string', 'Codice paese ISO 3166-1 alpha-2, es. IT'),
  date: nullable('string', 'Data della fermata, formato YYYY-MM-DD'),
  timeFrom: nullable('string', 'Inizio della finestra oraria, HH:MM, ora italiana'),
  timeTo: nullable('string', 'Fine della finestra oraria, HH:MM, ora italiana'),
  goods: nullable('string', 'Descrizione della merce'),
  packages: nullable('integer', 'Numero di colli'),
  weightKg: nullable('number', 'Peso lordo in kg'),
  palletType: {
    anyOf: [{ type: 'string', enum: [...PALLET_TYPES] }, { type: 'null' }],
    description: 'EPAL, EUR_UIC oppure OTHER',
  },
  palletTypeName: nullable('string', 'Nome del tipo di pallet se OTHER'),
  pallets: nullable('integer', 'Numero di pallet'),
  dangerousGoods: nullable('string', 'Merce pericolosa ADR come scritta nel documento'),
  notes: nullable('string', 'Note per questa fermata'),
});

export const AI_ORDER_JSON_SCHEMA: Json = object({
  customerName: nullable('string', 'Il committente che ordina il trasporto'),
  customerVat: nullable('string', 'Partita IVA del committente'),
  reference: nullable('string', 'Numero o riferimento dell’ordine del committente'),
  loadDate: nullable('string', 'Data di carico, formato YYYY-MM-DD'),
  deliveryDate: nullable('string', 'Data di consegna, formato YYYY-MM-DD'),
  price: nullable(
    'string',
    'Prezzo del trasporto IVA esclusa in euro, solo numero con il punto, es. 1250.50',
  ),
  notes: nullable('string', 'Note generali dell’ordine'),
  stops: {
    type: 'array',
    items: STOP_SCHEMA,
    description: 'Carichi e scarichi nell’ordine del viaggio',
  },
  remarks: {
    type: 'array',
    items: { type: 'string' },
    description: 'Dubbi o dati mancanti da far verificare all’ufficio',
  },
});

const str = z.string().nullable();
const num = z.number().nullable();

export const ModelStop = z.object({
  kind: z.enum(['PICKUP', 'DELIVERY']),
  name: str,
  address: str,
  city: str,
  postalCode: str,
  province: str,
  country: str,
  date: str,
  timeFrom: str,
  timeTo: str,
  goods: str,
  packages: num,
  weightKg: num,
  palletType: z.enum(PALLET_TYPES).nullable(),
  palletTypeName: str,
  pallets: num,
  dangerousGoods: str,
  notes: str,
});
export type ModelStop = z.infer<typeof ModelStop>;

export const ModelOrder = z.object({
  customerName: str,
  customerVat: str,
  reference: str,
  loadDate: str,
  deliveryDate: str,
  price: str,
  notes: str,
  stops: z.array(ModelStop),
  remarks: z.array(z.string()),
});
export type ModelOrder = z.infer<typeof ModelOrder>;
