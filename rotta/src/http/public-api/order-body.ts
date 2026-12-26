import { z } from 'zod';
import { CommessaBody } from '../routes/commessa-body.js';

/** Поръчката през API-то (SPEC инв. 104): тялото на commessa от офиса и номерът ѝ в системата на клиента. */
export const OrderBody = CommessaBody.extend({
  externalId: z.string().trim().min(1).max(64).optional(),
});
