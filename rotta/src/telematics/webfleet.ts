import {
  classifyWebfleetError,
  parseWebfleetPositions,
  parseWebfleetUnits,
  type TelePosition,
  type TeleUnit,
} from '../domain/telematics.js';
import { fail, jsonOf, send, type FetchDeps, type Result } from './http.js';

/**
 * Клиентът на Webfleet.connect (SPEC инв. 109; документацията 1.76.0). Само едно действие —
 * `showObjectReportExtern`, само за четене, само с нужните колони. Basic Auth с потребителя на клиента;
 * паролата никога не е в адреса (`account` и `apikey` са параметри по документацията).
 */

export const WEBFLEET_URL = 'https://csv.webfleet.com/extern';

export interface WebfleetLogin {
  account: string;
  username: string;
  password: string;
  apiKey: string;
}

/** Колоните за позициите: без шофьор, телефон, скорост, гориво и километраж. */
const POSITION_COLUMNS = 'objectuid,latitude_mdeg,longitude_mdeg,pos_time,status';
const UNIT_COLUMNS = 'objectno,objectname,objectuid';

async function objectReport(
  base: string,
  login: WebfleetLogin,
  columns: string,
  deps: FetchDeps,
): Promise<Result<unknown[]>> {
  const url = new URL(base);
  url.search = new URLSearchParams({
    lang: 'en',
    account: login.account,
    apikey: login.apiKey,
    action: 'showObjectReportExtern',
    outputformat: 'json',
    useUTF8: 'true',
    useISO8601: 'true',
    columnfilter: columns,
  }).toString();
  const basic = Buffer.from(`${login.username}:${login.password}`, 'utf8').toString('base64');
  const r = await send(
    url.toString(),
    { method: 'GET', headers: { Authorization: `Basic ${basic}`, Accept: 'application/json' } },
    deps,
  );
  if (!r.ok) return r;
  const body = jsonOf(r.value.text);
  if (Array.isArray(body)) return { ok: true, value: body };
  // Грешките идват като текст „<код>, <описание>“ (или JSON с `errorCode`) със статус 200.
  const kind = classifyWebfleetError(body === undefined ? r.value.text : body);
  return kind === 'EMPTY' ? { ok: true, value: [] } : fail(kind);
}

export async function webfleetPositions(
  base: string,
  login: WebfleetLogin,
  deps: FetchDeps = {},
): Promise<Result<TelePosition[]>> {
  const r = await objectReport(base, login, POSITION_COLUMNS, deps);
  if (!r.ok) return r;
  return { ok: true, value: parseWebfleetPositions(r.value) ?? [] };
}

export async function webfleetUnits(
  base: string,
  login: WebfleetLogin,
  deps: FetchDeps = {},
): Promise<Result<TeleUnit[]>> {
  const r = await objectReport(base, login, UNIT_COLUMNS, deps);
  if (!r.ok) return r;
  return { ok: true, value: parseWebfleetUnits(r.value) ?? [] };
}
