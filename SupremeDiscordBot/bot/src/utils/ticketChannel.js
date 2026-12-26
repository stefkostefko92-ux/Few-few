// bot/src/utils/ticketChannel.js
// „Тикет ли е този канал?“ — ЕДНО определение за messageCreate, messageUpdate,
// messageDelete и messageDeleteBulk (3.17.0, Р6).
//
// Защо е отделно (3.15.2, преглед на привилегированите intents): декларираме пред Discord,
// че текст от съобщение напуска бота САМО ако каналът е тикет. messageCreate го спазваше,
// а messageUpdate пращаше всяка редакция от всеки канал към бекенда (той отговаряше 204 и
// не пазеше нищо, но текстът все пак пътуваше). Сега и двата минават оттук ПРЕДИ текста.
//
// Справката носи само id на канала, никакво съдържание. Отговорите (и „не е тикет“) се
// кешират 10 мин в ticketChannelCache; грешка, различна от 404, се кешира 30 s и значи
// „не знам“ → текстът не се праща (fail closed).
import api from "./api.js";
import { ticketChannelCache, CACHE_TTL } from "./ticketCaches.js";

const ERROR_TTL = 30 * 1000;

/**
 * Р6 (3.17.0): състоянията, защото дневникът на сървъра („messages“) пише
 * текст САМО при „none“ — в тикет канал текстът е в транскрипта, а при „не знам“
 * (бекендът не отговаря) не рискуваме да изнесем текст от тикет в лог канал.
 * „closed“ (ревю на Дискорджията, 16.12.2026): затворен тикет, чийто канал още е в
 * Discord — логът го прескача, а транскриптът вече е затворен, затова текст не тръгва
 * никъде (`resolveTicketId` дава null, а пътищата към транскрипта искат „ticket“).
 * @returns {Promise<"ticket"|"closed"|"none"|"unknown">}
 */
export async function ticketChannelState(channelId) {
  if (!channelId) return "unknown";
  const entry = await lookup(channelId);
  return entry.state;
}

/** @returns {Promise<string|null>} id на тикета или null (не е тикет / не знам) */
export async function resolveTicketId(channelId) {
  if (!channelId) return null;
  return (await lookup(channelId)).ticketId;
}

async function lookup(channelId) {
  const now = Date.now();
  const cached = ticketChannelCache.get(channelId);
  if (cached && cached.expiresAt > now && cached.state) return cached;
  if (cached) ticketChannelCache.delete(channelId);

  let ticket = null;
  let apiError = null;
  try {
    const res = await api.get(`/bot/ticket/by-channel/${channelId}?includeClosed=1`);
    ticket = res.data;
  } catch (err) {
    apiError = err?.response?.status || err?.message;
    // 404 = каналът не е тикет (очаквано); 401/500/мрежа = истински проблем.
    if (apiError !== 404) {
      console.error(`[msg-log] API error looking up channel ${channelId}:`, apiError, err?.response?.data);
    }
  }
  const closed = Boolean(ticket?.closed);
  const ticketId = closed ? null : ticket?.id ?? null;
  const failed = Boolean(apiError && apiError !== 404);
  const state = closed ? "closed" : ticketId ? "ticket" : failed ? "unknown" : "none";
  const entry = { ticketId, state, expiresAt: now + (failed ? ERROR_TTL : CACHE_TTL) };
  ticketChannelCache.set(channelId, entry);
  return entry;
}
