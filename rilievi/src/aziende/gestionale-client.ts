import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { isIP, type LookupFunction } from 'node:net';
import {
  indirizzoConsentito,
  rispostaImpianti,
  type ImpiantoGestionale,
} from './gestionale-ricerca.js';

/**
 * Заявката към публичното API на гестионала (етап 3, път B). Само HTTPS, само публичен адрес (проверен при
 * ВСЯКО свързване — `lookup` по-долу), без пренасочване, с таймаут и таван на тялото; ключът — в заглавката, никога
 * в адреса или в лога. Отговорът минава през схемата в `gestionale-ricerca.ts`.
 */

export const TIMEOUT_MS = 6000;
export const MAX_BYTE = 512 * 1024;

export type EsitoRicerca =
  | { ok: true; righe: ImpiantoGestionale[] }
  | { ok: false; motivo: 'indirizzo' | 'rete' | 'chiave' | 'risposta' };

/** `lookup`, който отказва непубличен адрес — проверката е при връзката, не преди нея (DNS rebinding). */
const lookupPubblico: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    const list = (addresses as LookupAddress[]).filter((a) => indirizzoConsentito(a.address));
    if (list.length === 0 || list.length !== (addresses as LookupAddress[]).length)
      return callback(
        Object.assign(new Error('indirizzo non pubblico'), { code: 'ENOTPUBLIC' }),
        '',
        0,
      );
    if (options.all) return callback(null, list);
    return callback(null, list[0]!.address, list[0]!.family);
  });
};

/**
 * Търси импиантите с матрикулата. `soloPerTest` позволява обикновен HTTP към 127.0.0.1 — подава го САМО тестът;
 * маршрутът никога, значи в продукция няма как да се стигне до вътрешен адрес.
 */
export function cercaNelGestionale(
  base: string,
  chiave: string,
  matricola: string,
  opzioni: { soloPerTest?: boolean; scadenzaMs?: number } = {},
): Promise<EsitoRicerca> {
  let url: URL;
  try {
    url = new URL(`${base.replace(/\/+$/, '')}/api/pubblica/v1/impianti`);
  } catch {
    return Promise.resolve({ ok: false, motivo: 'indirizzo' });
  }
  url.search = new URLSearchParams({ q: matricola, size: '50' }).toString();
  const test = opzioni.soloPerTest === true;
  const https = url.protocol === 'https:';
  if (!https && !(test && url.protocol === 'http:' && url.hostname === '127.0.0.1'))
    return Promise.resolve({ ok: false, motivo: 'indirizzo' });
  if (!test && (url.username || url.password))
    return Promise.resolve({ ok: false, motivo: 'indirizzo' });
  // За адрес, написан като IP, Node НЕ вика `lookup` — затова той се проверява тук (иначе https://127.0.0.1 минава).
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!test && isIP(host) && !indirizzoConsentito(host))
    return Promise.resolve({ ok: false, motivo: 'indirizzo' });

  // Срокът е за ЦЯЛАТА заявка: `timeout` на http.request мери само бездействие на сокета и сървър, който капе
  // по байт, го заобикаля (ревюто на Кодаджията, 2 декември 2026). По-кратък срок подава само тестът.
  const scadenza = test && opzioni.scadenzaMs ? opzioni.scadenzaMs : TIMEOUT_MS;
  return new Promise((resolve) => {
    let finito = false;
    let req: ReturnType<typeof httpRequest> | undefined;
    const fine = (e: EsitoRicerca) => {
      if (!finito) {
        finito = true;
        clearTimeout(limite);
        req?.destroy();
        resolve(e);
      }
    };
    const limite = setTimeout(() => fine({ ok: false, motivo: 'rete' }), scadenza);
    req = (https ? httpsRequest : httpRequest)(
      url,
      {
        method: 'GET',
        headers: { authorization: `Bearer ${chiave}`, accept: 'application/json' },
        ...(test ? {} : { lookup: lookupPubblico }),
        timeout: TIMEOUT_MS,
      },
      (res: IncomingMessage) => {
        const stato = res.statusCode ?? 0;
        if (stato === 401 || stato === 403) {
          res.resume();
          return fine({ ok: false, motivo: 'chiave' });
        }
        // Пренасочването не се следва: то е пътят адресът да се смени с вътрешен.
        if (stato !== 200) {
          res.resume();
          return fine({ ok: false, motivo: 'risposta' });
        }
        const parti: Buffer[] = [];
        let byte = 0;
        res.on('data', (c: Buffer) => {
          byte += c.length;
          if (byte > MAX_BYTE) {
            res.destroy();
            return fine({ ok: false, motivo: 'risposta' });
          }
          parti.push(c);
        });
        res.on('end', () => {
          try {
            const righe = rispostaImpianti(JSON.parse(Buffer.concat(parti).toString('utf8')));
            fine(righe ? { ok: true, righe } : { ok: false, motivo: 'risposta' });
          } catch {
            fine({ ok: false, motivo: 'risposta' });
          }
        });
        res.on('error', () => fine({ ok: false, motivo: 'rete' }));
      },
    );
    req.on('timeout', () => fine({ ok: false, motivo: 'rete' }));
    req.on('error', (e: NodeJS.ErrnoException) =>
      fine({ ok: false, motivo: e.code === 'ENOTPUBLIC' ? 'indirizzo' : 'rete' }),
    );
    req.end();
  });
}
