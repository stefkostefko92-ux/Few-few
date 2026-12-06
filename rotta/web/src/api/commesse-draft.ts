import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { PALLET_TYPES } from './cargo-schemas';
import { api, upload } from './client';

/**
 * Черновата на commessa от документ (SPEC инв. 108): PDF или текстът на имейл → предложение от модела. Нищо не
 * се записва; commessa се появява само след „Salva“ в редактора.
 */

export const AI_PDF_MAX_BYTES = 10 * 1024 * 1024;
export const AI_TEXT_MAX = 20_000;

const text = z.string().nullable();
const int = z.number().int().nullable();

const AiDraftStop = z.object({
  kind: z.enum(['PICKUP', 'DELIVERY']),
  name: z.string(),
  address: z.string(),
  city: text,
  postalCode: text,
  province: text,
  country: z.string().optional(),
  windowFrom: text,
  windowTo: text,
  goodsDescription: text,
  packageCount: int,
  grossWeightGrams: int,
  palletType: z.enum(PALLET_TYPES).nullable(),
  palletTypeName: text,
  palletCount: int,
  dangerousGoods: text,
  notes: text,
});

export const AiDraftAnswer = z.object({
  draft: z.object({
    customerId: text,
    reference: text,
    loadDate: text,
    deliveryDate: text,
    priceCents: int,
    notes: text,
    stops: z.array(AiDraftStop).max(50),
  }),
  // Непознат код (по-нов сървър) не чупи отговора: показва се с общите думи.
  warnings: z
    .array(
      z.object({
        code: z.string().max(40),
        stop: z.number().int().min(1).optional(),
        field: z.string().max(40).optional(),
      }),
    )
    .max(500),
  notes: z.array(z.string().max(300)).max(10),
  model: z.string().max(100),
});
export type AiDraftAnswer = z.infer<typeof AiDraftAnswer>;

export type AiDraftInput = { kind: 'pdf'; file: Blob } | { kind: 'text'; text: string };

// gcTime 0: черновата и документът не остават в кеша след диалога (чете се веднъж).
export const useCommessaDraft = () =>
  useMutation({
    gcTime: 0,
    mutationFn: (v: AiDraftInput) =>
      v.kind === 'pdf'
        ? // Видът е винаги application/pdf: някои системи дават файла без вид.
          upload('/commesse/draft', new Blob([v.file], { type: 'application/pdf' }), AiDraftAnswer)
        : api('POST', '/commesse/draft', AiDraftAnswer, { text: v.text }),
  });
