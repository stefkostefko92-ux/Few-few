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
 * Р6 (3.17.0): трите състояния, защото дневникът на сървъра („messages“) пише
 * текст САМО при „none“ — в тикет канал текстът е в транскрипта, а при „не знам“
 * (бекендът не отговаря) не рискуваме да изнесем текст от тикет в лог канал.
 * @returns {Promise<"ticket"|"none"|"unknown">}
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
    const res = await api.get(`/bot/ticket/by-channel/${channelId}`);
    ticket = res.data;
  } catch (err) {
    apiError = err?.response?.status || err?.message;
    // 404 = каналът не е тикет (очаквано); 401/500/мрежа = истински проблем.
    if (apiError !== 404) {
      console.error(`[msg-log] API error looking up channel ${channelId}:`, apiError, err?.response?.data);
    }
  }
  const ticketId = ticket?.id ?? null;
  const failed = Boolean(apiError && apiError !== 404);
  const state = ticketId ? "ticket" : failed ? "unknown" : "none";
  const entry = { ticketId, state, expiresAt: now + (failed ? ERROR_TTL : CACHE_TTL) };
  ticketChannelCache.set(channelId, entry);
  return entry;
}
