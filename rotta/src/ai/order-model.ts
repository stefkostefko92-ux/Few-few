import { createHash } from 'node:crypto';
import { settingsOf, type AppDeps } from '../http/deps.js';
import type { Settings } from '../settings/service.js';
import { vertexOrderModel, type OrderModel } from './vertex.js';

/**
 * Моделът за поръчки от документи (SPEC инв. 108): подаденият (тестовете), иначе Vertex AI от мастър панела.
 * Клиентът е същият, докато настройката не се смени — токенът на Google се пази в него.
 */

const cache = new WeakMap<Settings, { id: string; model: OrderModel }>();

export async function orderModelOf(deps: AppDeps): Promise<OrderModel | null> {
  if (deps.orderModel) return deps.orderModel;
  const settings = settingsOf(deps);
  const vertex = (await settings.current()).vertex;
  if (!vertex) return null;
  const id = createHash('sha256')
    .update(`${vertex.projectId}\n${vertex.account.client_email}\n${vertex.account.private_key}`)
    .digest('hex');
  const hit = cache.get(settings);
  if (hit?.id === id) return hit.model;
  const model = vertexOrderModel(vertex);
  cache.set(settings, { id, model });
  return model;
}
