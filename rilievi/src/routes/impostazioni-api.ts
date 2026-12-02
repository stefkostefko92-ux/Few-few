import { Router } from 'express';
import { principalOf, requireCapability, requireCsrf, requireUser } from '../auth/guards.js';
import { aziendeDaAdmin, inSolaLettura } from '../auth/scope.js';
import { ambitiDa, chiaviDi, creaChiave, revocaChiave } from '../api/chiavi.js';
import { urlGestionaleDa } from '../aziende/gestionale.js';
import { chiaveGestionaleValida, prefissoChiaveGestionale } from '../aziende/gestionale-ricerca.js';
import { cifraChiaveGestionale } from '../auth/chiavi.js';
import { aziendeImpostabili } from '../aziende/sezioni.js';
import { writeAudit } from '../audit.js';
import { prisma } from '../db.js';
import { setFlash } from '../http/flash.js';
import { notFound, pathSezione, renderImpostazioni } from './impostazioni-vista.js';

/**
 * „Chiavi API“ в настройките (точка D2): администраторът на фирмата (и MASTER) създава ключ с име — показан
 * веднъж, на страницата на отговора (`no-store`), после го няма никъде — и отменя ключ. Одит без ключа.
 */
export const impostazioniApiRouter: Router = Router();
const settings = requireCapability('aziende:settings');

const nomeDa = (raw: unknown): string | null => {
  const v =
    typeof raw === 'string'
      ? raw
          .replace(/\p{Cc}/gu, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      : '';
  return v && v.length <= 80 ? v : null;
};

impostazioniApiRouter.post('/impostazioni/api', settings, requireCsrf, async (req, res) => {
  const body = req.body as Record<string, unknown>;
  const user = principalOf(req).user;
  const aziende = await aziendeImpostabili(user);
  const azienda = aziende.find((a) => a.id === body.azienda);
  if (!azienda) return notFound(req, res);
  const nome = nomeDa(body.nome);
  const vista = async (status: number, extra: { chiaveNuova?: string; erroreChiave?: string }) => {
    res.set('Cache-Control', 'no-store');
    renderImpostazioni(res, status, {
      sezione: 'api',
      aziende,
      azienda,
      chiaviApi: await chiaviDi(azienda.id),
      ...extra,
    });
  };
  if (!nome) return vista(422, { erroreChiave: 'nome' });
  // Правата (ERP Ascensori, етап 2): картите и/или офертите; страница без избора — картите.
  const ambiti = ambitiDa(body.ambiti, body.ambitiScelti === '1');
  if (!ambiti) return vista(422, { erroreChiave: 'ambiti' });
  const esito = await creaChiave(user.id, azienda.id, nome, ambiti);
  if (esito.esito !== 'ok')
    return esito.esito === 'missing' ? notFound(req, res) : vista(422, { erroreChiave: 'piene' });
  return vista(200, { chiaveNuova: esito.chiave });
});

/**
 * Адресът на гестионала на фирмата (ERP Ascensori, етап 0 — src/aziende/gestionale.ts): картата сочи импианта там
 * по матрикулата. Грешен адрес — формата с грешката, нищо не се записва; празно — маха го. Одит само с хоста.
 */
impostazioniApiRouter.post(
  '/impostazioni/api/gestionale',
  settings,
  requireCsrf,
  async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const user = principalOf(req).user;
    const aziende = await aziendeImpostabili(user);
    const azienda = aziende.find((a) => a.id === body.azienda);
    if (!azienda) return notFound(req, res);
    const esito = urlGestionaleDa(body.url);
    if (!esito.ok) {
      res.set('Cache-Control', 'no-store');
      return renderImpostazioni(res, 422, {
        sezione: 'api',
        aziende,
        azienda,
        chiaviApi: await chiaviDi(azienda.id),
        gestionale: {
          valore: typeof body.url === 'string' ? body.url.slice(0, 300) : '',
          errore: true,
        },
      });
    }
    let chiaveTolta = false;
    await prisma.$transaction(async (tx) => {
      // Друг адрес (или никакъв) маха ключа: той е даден за ТОЗИ гестионал и не тръгва към хост, който го е
      // въвел някой друг (ревюто на Кодаджията, 2 декември 2026). Редът се заключва — ключ, записан
      // междувременно, не оцелява до чужд адрес.
      const prima = await tx.$queryRaw<Array<{ url: string | null; chiave: string | null }>>`
        SELECT "urlGestionale" AS url, "chiaveGestionalePrefisso" AS chiave
        FROM "Azienda" WHERE id = ${azienda.id} FOR UPDATE`;
      chiaveTolta = Boolean(prima[0]?.chiave) && prima[0]?.url !== esito.url;
      await tx.azienda.update({
        where: { id: azienda.id },
        data: {
          urlGestionale: esito.url,
          ...(chiaveTolta ? { chiaveGestionaleEnc: null, chiaveGestionalePrefisso: null } : {}),
        },
      });
      await writeAudit(
        {
          actorId: user.id,
          action: 'AZIENDA_GESTIONALE',
          aziendaId: azienda.id,
          targetType: 'azienda',
          targetId: azienda.id,
          meta: {
            host: esito.url ? new URL(esito.url).host : null,
            ...(chiaveTolta ? { chiaveTolta: true } : {}),
          },
        },
        tx,
      );
    });
    setFlash(
      res,
      'ok',
      esito.url
        ? chiaveTolta
          ? 'api.gestionale.salvatoSenzaChiave'
          : 'api.gestionale.salvato'
        : chiaveTolta
          ? 'api.gestionale.rimossoConChiave'
          : 'api.gestionale.rimosso',
    );
    res.redirect(303, pathSezione('api', azienda.id));
  },
);

/**
 * Ключът за публичното API на гестионала (етап 3, път B — src/aziende/gestionale-ricerca.ts): с него „Cerca nel
 * gestionale“ попълва новата карта. Само с вече записан адрес; в базата шифрован, показва се само началото; одит —
 * само началото. „togli“ маха ключа. Грешен ключ — формата с грешката, нищо не се записва.
 */
impostazioniApiRouter.post(
  '/impostazioni/api/gestionale-chiave',
  settings,
  requireCsrf,
  async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const user = principalOf(req).user;
    const aziende = await aziendeImpostabili(user);
    const azienda = aziende.find((a) => a.id === body.azienda);
    if (!azienda) return notFound(req, res);
    const togli = body.azione === 'togli';
    const chiave = typeof body.chiave === 'string' ? body.chiave.trim() : '';
    const errore = togli
      ? null
      : !azienda.urlGestionale
        ? 'api.gestionale.chiave.senzaIndirizzo'
        : !chiaveGestionaleValida(chiave)
          ? 'api.gestionale.chiave.errore'
          : null;
    if (errore) {
      res.set('Cache-Control', 'no-store');
      return renderImpostazioni(res, 422, {
        sezione: 'api',
        aziende,
        azienda,
        chiaviApi: await chiaviDi(azienda.id),
        chiaveGestionale: { prefisso: azienda.chiaveGestionalePrefisso ?? null, errore },
      });
    }
    const prefisso = togli ? null : prefissoChiaveGestionale(chiave);
    // Ключът се записва към адреса, който човекът е ВИДЯЛ (скритото `url`): сменен междувременно от друг
    // адрес — 409, нищо не се записва (ревюто на Кодаджията, 2 декември 2026). Редът — `FOR UPDATE`, срещу
    // смяната на адреса в същия миг.
    const visto = typeof body.url === 'string' ? body.url : '';
    const salvato = await prisma.$transaction(async (tx) => {
      if (!togli) {
        const ora = await tx.$queryRaw<Array<{ url: string | null }>>`
          SELECT "urlGestionale" AS url FROM "Azienda" WHERE id = ${azienda.id} FOR UPDATE`;
        if (!ora[0]?.url || ora[0].url !== visto) return false;
      }
      await tx.azienda.update({
        where: { id: azienda.id },
        data: {
          chiaveGestionaleEnc: togli ? null : cifraChiaveGestionale(chiave),
          chiaveGestionalePrefisso: prefisso,
        },
      });
      await writeAudit(
        {
          actorId: user.id,
          action: 'AZIENDA_GESTIONALE_CHIAVE',
          aziendaId: azienda.id,
          targetType: 'azienda',
          targetId: azienda.id,
          meta: { prefisso },
        },
        tx,
      );
      return true;
    });
    if (!salvato) {
      res.set('Cache-Control', 'no-store');
      const ora = await aziendeImpostabili(user);
      const attuale = ora.find((a) => a.id === azienda.id) ?? azienda;
      return renderImpostazioni(res, 409, {
        sezione: 'api',
        aziende: ora,
        azienda: attuale,
        chiaviApi: await chiaviDi(azienda.id),
        chiaveGestionale: {
          prefisso: attuale.chiaveGestionalePrefisso ?? null,
          errore: 'api.gestionale.chiave.cambiato',
        },
      });
    }
    setFlash(res, 'ok', togli ? 'api.gestionale.chiave.tolta' : 'api.gestionale.chiave.salvataOk');
    res.redirect(303, pathSezione('api', azienda.id));
  },
);

/**
 * Отмяната е отнемане на достъп, не настройка: по роля ADMIN във фирмата (и MASTER), не по `aziende:settings` —
 * остава и при изтекъл абонамент (одитът от 12 ноември 2026: ключът четеше до година, а ADMIN не можеше да го
 * спре; условията, чл. 4.1 и 12.5). Тогава връща към „Abbonamento“, единствения раздел, който фирмата вижда.
 */
impostazioniApiRouter.post(
  '/impostazioni/api/:id/revoca',
  requireUser,
  requireCsrf,
  async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const user = principalOf(req).user;
    const wanted = typeof body.azienda === 'string' ? body.azienda : '';
    const azienda =
      wanted && (user.master || aziendeDaAdmin(user).includes(wanted))
        ? await prisma.azienda.findFirst({
            where: { id: wanted, deactivatedAt: null },
            select: { id: true },
          })
        : null;
    if (!azienda) return notFound(req, res);
    if (!(await revocaChiave(user.id, azienda.id, String(req.params.id))))
      return notFound(req, res);
    setFlash(res, 'ok', 'api.revocata');
    res.redirect(
      303,
      inSolaLettura(user, azienda.id)
        ? `/impostazioni/abbonamento?azienda=${encodeURIComponent(azienda.id)}`
        : pathSezione('api', azienda.id),
    );
  },
);
