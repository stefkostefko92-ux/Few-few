import { z } from 'zod';
import { API_SCOPES } from '../../domain/api-key.js';
import { WEBHOOK_EVENTS } from '../../domain/webhook.js';
import { OrderBody } from './order-body.js';

/**
 * OpenAPI 3.1 на публичното API (SPEC инв. 104). Тялото на поръчката е изведено от същата zod схема, която
 * проверява заявката; тест сверява пътищата с рутера.
 */

const nullable = (type: string, extra: Record<string, unknown> = {}) => ({
  type: [type, 'null'],
  ...extra,
});
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: unknown) => ({ 'application/json': { schema } });
const err = (description: string) => ({ description, content: json(ref('Error')) });
const id = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };

const common = {
  '401': err('Chiave assente, errata, revocata o scaduta (INVALID_KEY)'),
  '403': err('Ambito mancante (SCOPE)'),
  '409': err('Modulo API disattivato (MODULE_OFF)'),
  '429': err('Troppe richieste (RATE_LIMITED)'),
};

const orderSchema = (() => {
  const { $schema: _s, ...rest } = z.toJSONSchema(OrderBody, {
    io: 'input',
    unrepresentable: 'any',
  });
  return rest;
})();

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Rotta API',
    version: '1',
    description:
      'Viaggi, ordini (commesse) e POD dell’azienda. Chiave Bearer con ambiti; ' +
      `ambiti: ${API_SCOPES.join(', ')}. Webhook: ${WEBHOOK_EVENTS.join(', ')} — ` +
      'firma Rotta-Signature: t=<secondi>,v1=HMAC-SHA256(segreto, "t.corpo"). ' +
      'Una chiave o un webhook per un solo cliente vede quello che vede il suo portale: i viaggi che ha ' +
      'commissionato, le fermate di cui è cliente, senza targa; gli ordini solo per sé e senza prezzo. ' +
      'L’externalId è unico per cliente.',
  },
  servers: [{ url: '/api/public/v1' }],
  security: [{ bearer: [] }],
  paths: {
    '/openapi.json': {
      get: {
        security: [],
        summary: 'Questo documento',
        responses: { '200': { description: 'OpenAPI 3.1' } },
      },
    },
    '/trips': {
      get: {
        summary: 'Viaggi del periodo (trips:read)',
        parameters: [
          { name: 'from', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
          {
            name: 'limit',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
          },
          { name: 'cursor', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'Al massimo 31 giorni; nextCursor per la pagina seguente',
            content: json({
              type: 'object',
              properties: {
                trips: { type: 'array', items: ref('Trip') },
                nextCursor: nullable('string'),
              },
            }),
          },
          '400': err('Periodo, limite o cursore non validi'),
          ...common,
        },
      },
    },
    '/trips/{id}': {
      get: {
        summary: 'Un viaggio (trips:read)',
        parameters: [id],
        responses: {
          '200': {
            description: 'Viaggio',
            content: json({ type: 'object', properties: { trip: ref('Trip') } }),
          },
          '404': err('Non trovato'),
          ...common,
        },
      },
    },
    '/stops/{id}/pod.pdf': {
      get: {
        summary: 'POD di una consegna conclusa (pod:read)',
        parameters: [id],
        responses: {
          '200': { description: 'PDF', content: { 'application/pdf': {} } },
          '404': err('Non trovata o non conclusa'),
          ...common,
        },
      },
    },
    '/customers': {
      get: {
        summary: 'Clienti per customerId (orders:write)',
        responses: {
          '200': {
            description: 'Clienti',
            content: json({
              type: 'object',
              properties: { customers: { type: 'array', items: ref('Customer') } },
            }),
          },
          ...common,
        },
      },
    },
    '/orders': {
      post: {
        summary: 'Nuova commessa (orders:write); externalId ripetuto → 200 con la stessa',
        requestBody: { required: true, content: json(ref('OrderInput')) },
        responses: {
          '201': {
            description: 'Creata',
            content: json({ type: 'object', properties: { order: ref('Order') } }),
          },
          '200': {
            description: 'Già ricevuta (Idempotent-Replayed: true)',
            content: json({ type: 'object', properties: { order: ref('Order') } }),
          },
          '400': err('Dati non validi'),
          '402': err('Abbonamento scaduto (SUBSCRIPTION_EXPIRED)'),
          '404': err('Cliente non trovato'),
          ...common,
          '403': err(
            'Ambito mancante (SCOPE), oppure cliente diverso da quello della chiave o prezzo indicato con una chiave per un solo cliente (CUSTOMER_SCOPE)',
          ),
          '409': err('Modulo API disattivato (MODULE_OFF)'),
        },
      },
    },
    '/orders/{id}': {
      get: {
        summary: 'Una commessa con lo stato (orders:write)',
        parameters: [id],
        responses: {
          '200': {
            description: 'Commessa',
            content: json({ type: 'object', properties: { order: ref('Order') } }),
          },
          '404': err('Non trovata'),
          ...common,
        },
      },
    },
  },
  components: {
    securitySchemes: {
      bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'rotta_<id>.<secret>' },
    },
    schemas: {
      Error: { type: 'object', required: ['error'], properties: { error: { type: 'string' } } },
      Customer: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          name: { type: 'string' },
          vatNumber: nullable('string'),
        },
      },
      Stop: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          seq: { type: 'integer' },
          kind: { enum: ['PICKUP', 'DELIVERY'] },
          name: { type: 'string' },
          address: { type: 'string' },
          postalCode: nullable('string'),
          city: nullable('string'),
          country: { type: 'string' },
          status: { enum: ['PENDING', 'DONE', 'FAILED'] },
          plannedAt: nullable('string', { format: 'date-time' }),
          windowTo: nullable('string', { format: 'date-time' }),
          completedAt: nullable('string', { format: 'date-time' }),
          outcomeCode: nullable('string'),
          etaAt: nullable('string', {
            format: 'date-time',
            description:
              'Indicative arrival for a pending stop of an open trip: the driver-reported delay or, if the carrier enabled it, the estimate from recent positions rounded up to 15 minutes. Null once the trip is completed or cancelled.',
          }),
          pod: { type: 'boolean' },
        },
      },
      Trip: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          reference: nullable('string'),
          date: { type: 'string', format: 'date' },
          status: { enum: ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] },
          customer: { anyOf: [ref('Customer'), { type: 'null' }] },
          vehiclePlate: nullable('string'),
          stops: { type: 'array', items: ref('Stop') },
        },
      },
      OrderInput: orderSchema,
      Order: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          code: { type: 'string' },
          externalId: nullable('string'),
          reference: nullable('string'),
          state: { type: 'string' },
          customerId: { type: 'string', format: 'uuid' },
          loadDate: { type: 'string', format: 'date' },
          deliveryDate: nullable('string', { format: 'date' }),
          priceCents: nullable('integer'),
          notes: nullable('string'),
          stops: { type: 'array', items: { type: 'object' } },
          trip: nullable('object'),
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
    },
  },
} as const;
