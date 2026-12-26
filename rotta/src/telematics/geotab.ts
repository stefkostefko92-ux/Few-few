import {
  classifyGeotabError,
  geotabServer,
  isGeotabError,
  parseGeotabStatus,
  parseGeotabUnits,
  type TelePosition,
  type TeleUnit,
} from '../domain/telematics.js';
import { fail, jsonOf, send, type FetchDeps, type Result } from './http.js';

/**
 * Клиентът на Geotab MyGeotab (SPEC инв. 109): JSON-RPC, само `Authenticate`, `Get Device` и
 * `Get DeviceStatusInfo`. Паролата отива само в `Authenticate` към фиксирания адрес; после — само сесията, към
 * сървъра от `path`, ако е `<име>.geotab.com`. Изтекла сесия → един нов `Authenticate`, без трети опит.
 */

export const GEOTAB_URL = 'https://my.geotab.com/apiv1';

export interface GeotabLogin {
  database: string;
  username: string;
  password: string;
}

export interface GeotabSession {
  server: string;
  sessionId: string;
}

type TypeName = 'Device' | 'DeviceStatusInfo';

async function rpc(url: string, body: unknown, deps: FetchDeps): Promise<Result<unknown>> {
  const r = await send(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    },
    deps,
  );
  if (!r.ok) return r;
  const json = jsonOf(r.value.text);
  if (json === undefined) return fail('BAD_RESPONSE');
  if (isGeotabError(json)) return fail(classifyGeotabError(json));
  return { ok: true, value: json };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

async function authenticate(
  base: string,
  login: GeotabLogin,
  deps: FetchDeps,
): Promise<Result<GeotabSession>> {
  const r = await rpc(
    base,
    {
      method: 'Authenticate',
      params: { database: login.database, userName: login.username, password: login.password },
    },
    deps,
  );
  if (!r.ok) return r;
  const result = isObject(r.value) ? r.value.result : undefined;
  if (!isObject(result) || !isObject(result.credentials)) return fail('BAD_RESPONSE');
  const sessionId = result.credentials.sessionId;
  const path = result.path;
  if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 200)
    return fail('BAD_RESPONSE');
  if (typeof path !== 'string') return fail('BAD_RESPONSE');
  const server = geotabServer(path, base);
  if (!server) return fail('BAD_RESPONSE');
  return { ok: true, value: { server, sessionId } };
}

async function get(
  session: GeotabSession,
  login: GeotabLogin,
  typeName: TypeName,
  deps: FetchDeps,
): Promise<Result<unknown>> {
  const r = await rpc(
    session.server,
    {
      method: 'Get',
      params: {
        typeName,
        credentials: {
          database: login.database,
          userName: login.username,
          sessionId: session.sessionId,
        },
      },
    },
    deps,
  );
  if (!r.ok) return r;
  return { ok: true, value: isObject(r.value) ? r.value.result : undefined };
}

/** `Get` със запазената сесия; изтекла (`InvalidUserException`) → един нов вход и още един опит. */
async function getWithSession(
  base: string,
  login: GeotabLogin,
  cached: GeotabSession | null,
  typeName: TypeName,
  deps: FetchDeps,
): Promise<Result<{ result: unknown; session: GeotabSession }>> {
  if (cached) {
    const r = await get(cached, login, typeName, deps);
    if (r.ok) return { ok: true, value: { result: r.value, session: cached } };
    if (r.error !== 'AUTH_FAILED') return r;
  }
  const s = await authenticate(base, login, deps);
  if (!s.ok) return s;
  const r = await get(s.value, login, typeName, deps);
  if (!r.ok) return r;
  return { ok: true, value: { result: r.value, session: s.value } };
}

export async function geotabPositions(
  base: string,
  login: GeotabLogin,
  session: GeotabSession | null,
  deps: FetchDeps = {},
): Promise<Result<{ positions: TelePosition[]; session: GeotabSession }>> {
  const r = await getWithSession(base, login, session, 'DeviceStatusInfo', deps);
  if (!r.ok) return r;
  const positions = parseGeotabStatus(r.value.result);
  if (!positions) return fail('BAD_RESPONSE');
  return { ok: true, value: { positions, session: r.value.session } };
}

export async function geotabUnits(
  base: string,
  login: GeotabLogin,
  session: GeotabSession | null,
  deps: FetchDeps = {},
): Promise<Result<{ units: TeleUnit[]; session: GeotabSession }>> {
  const r = await getWithSession(base, login, session, 'Device', deps);
  if (!r.ok) return r;
  const units = parseGeotabUnits(r.value.result);
  if (!units) return fail('BAD_RESPONSE');
  return { ok: true, value: { units, session: r.value.session } };
}
