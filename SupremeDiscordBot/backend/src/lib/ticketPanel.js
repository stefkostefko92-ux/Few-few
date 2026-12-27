// backend/src/lib/ticketPanel.js
// Т5 — ЕДИН изчистен по план панел за тикет маршрутите на бота.
//
// ДЕФЕКТЪТ: `GET /bot/ticket/by-channel` връщаше панел само със `supportRoleIds`
// (затова `/ticket close` и `/escalate` работеха с непълен панел), а
// `GET /bot/ticket/:id` — суров, неизчистен панел (свален на Free сървър
// продължаваше да праща платени ЛС/оценка/категория). Тук е един път.
import { prisma } from "./prisma.js";
import { getServerTier, sanitizePanelForTier } from "./premium.js";
import { mergeFormTicketSettings } from "./ticketSettings.js";

/**
 * Т19: „Лог канал“ на сървъра (`Server.logChannelId`) е РЕЗЕРВЕН за панела — точно като
 * `archiveChannelId` за транскриптите. Панел без свой лог канал ползва този на сървъра;
 * собственият печели. Преди това настройката не се четеше от никого.
 * Едно място: викат го всички пътища, които дават панел на бота.
 */
export function withServerLogFallback(panel, serverLogChannelId) {
  if (panel && !panel.logChannelId) panel.logChannelId = serverLogChannelId || null;
  return panel;
}

/**
 * Зарежда панел (без бутони) и го чисти по ефективния план на сървъра.
 * v60: с `formId` резултатът носи настройките на ФОРМАТА (lib/ticketSettings.js) —
 * тикет, отворен от форма, живее по нейните роли, канали и съобщения. Изтрита
 * форма (formId = NULL след SET NULL) → панелът, както досега.
 * Изолация: ако е подаден `serverId`, панелът и формата трябва да са от него.
 * @returns {Promise<object|null>}
 */
export async function loadSanitizedPanel(panelId, serverId, formId = null) {
  if (!panelId && !formId) return null;
  const scope = serverId ? { serverId } : {};
  const panel = panelId ? await prisma.panel.findFirst({ where: { id: panelId, ...scope } }) : null;
  const form = formId
    ? await prisma.form.findFirst({ where: { id: formId, ...scope }, select: { id: true, serverId: true, name: true, ticketSettings: true } })
    : null;
  if (!panel && !form) return null;
  const eff = form ? mergeFormTicketSettings(panel, form) : panel;
  const sid = eff.serverId || serverId;
  const tier = sid ? await getServerTier(sid) : null;
  // Чистим само при ЗНАЕН план (виж коментара в GET /bot/panel/:id).
  if (tier?.plan) sanitizePanelForTier(eff, tier.plan);
  if (!eff.logChannelId && sid) {
    const srv = await prisma.server.findUnique({ where: { id: sid }, select: { logChannelId: true } }).catch(() => null);
    withServerLogFallback(eff, srv?.logChannelId);
  }
  return eff;
}

/**
 * Тикет на кандидатура (каналът за обсъждане, 3.12.1) няма нито панел, нито форма. Неговият
 * „панел“ е екипът на формата на кандидатурата: `supportRoleIds = Form.managerRoleIds` — те виждат
 * канала и ревюират, те и го затварят (бутонът „Затвори“, `/ticket close`, скриването при
 * затваряне). Кандидатурата се търси в сървъра на тикета — никога чужда; няма я → без панел.
 */
async function applicationDiscussionPanel(applicationId, serverId) {
  if (!applicationId || !serverId) return null;
  const app = await prisma.application.findFirst({
    where: { id: applicationId, serverId },
    select: { form: { select: { name: true, managerRoleIds: true } } },
  });
  if (!app?.form) return null;
  const srv = await prisma.server.findUnique({ where: { id: serverId }, select: { logChannelId: true } }).catch(() => null);
  return withServerLogFallback({
    serverId,
    name: app.form.name,
    supportRoleIds: [...(app.form.managerRoleIds || [])],
    observerRoleIds: [],
  }, srv?.logChannelId);
}

/** Панелът, по който ботът работи с тикета: панел/форма, екипът на кандидатурата или null. */
export async function loadTicketPanel(ticket) {
  const panel = await originalPanel(ticket);
  // v73: преместен тикет (/ticket move) — екипът е от новата категория, останалото си е на формата.
  // Празен екип е празен: старият не се връща, той вече не вижда канала. `homeTeam` е екипът на формата —
  // за връщане в собствения панел и за наблюдателите при следващо местене; права не дава.
  if (!ticket?.movedCategoryId) return panel;
  return {
    ...(panel || { serverId: ticket.serverId, name: null }),
    supportRoleIds: [...(ticket.teamRoleIds || [])], observerRoleIds: [], categorySynced: true,
    homeTeam: { supportRoleIds: [...(panel?.supportRoleIds || [])], observerRoleIds: [...(panel?.observerRoleIds || [])] },
  };
}

async function originalPanel(ticket) {
  if (!ticket) return null;
  if (ticket.panelId || ticket.formId) return loadSanitizedPanel(ticket.panelId, ticket.serverId, ticket.formId);
  if (ticket.applicationId) return applicationDiscussionPanel(ticket.applicationId, ticket.serverId);
  return null;
}

/** Тикет + изчистения му панел (`ticket.panel`) — с настройките на формата, ако има. */
export async function withSanitizedPanel(ticket) {
  if (!ticket) return ticket;
  return { ...ticket, panel: await loadTicketPanel(ticket) };
}
