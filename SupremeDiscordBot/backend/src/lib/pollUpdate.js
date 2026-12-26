// backend/src/lib/pollUpdate.js
// Loads a poll, tallies votes per option, and pushes POLL_UPDATE to the bot so it
// re-renders the Discord message in its closed state (final counts, buttons off).
// Shared by the dashboard close route and the scheduler auto-close job so both
// produce the same payload the bot's /internal/poll-update route expects.
import { prisma } from "./prisma.js";
import { notifyBotVerbose } from "../services/botNotifier.js";

/**
 * Връща true, ако ботът потвърди (или няма съобщение за прерисуване). При затворена
 * анкета потвърждението пише announcedAt; непотвърдена се прерисува от минутната
 * задача (lib/announce.js → retryUnannounced) — одит за готовност 14.12.2026.
 */
export async function pushPollUpdate(pollId, { detailed = false } = {}) {
  const poll = await prisma.poll.findUnique({
    where: { id: pollId },
    include: { votes: true },
  });
  if (!poll || !poll.messageId) return true;

  const options = poll.options.map((label, i) => ({
    label,
    votes: poll.votes.filter((v) => v.option === i).length,
  }));

  const r = await notifyBotVerbose("POLL_UPDATE", {
    // serverId придружава channelId — ботът резолвира канала В РАМКИТЕ на
    // сървъра, вместо през всички свои guild-ове (виж guildChannel).
    serverId: poll.serverId,
    pollId: poll.id,
    channelId: poll.channelId,
    messageId: poll.messageId,
    question: poll.question,
    options,
    totalVotes: poll.votes.length,
    multiChoice: poll.multiChoice,
    closed: !!poll.closedAt,
  });
  if (!r || r.botError || r.ok === false) {
    // detailed: повторът (lib/announce.js) различава 4xx (съобщението/каналът ги няма —
    // окончателно) от временен провал. Останалите повикващи получават просто false.
    if (detailed && r?.botStatus >= 400 && r.botStatus < 500) return { final: true, botStatus: r.botStatus };
    return false;
  }
  if (poll.closedAt) await prisma.poll.updateMany({ where: { id: poll.id }, data: { announcedAt: new Date() } });
  return true;
}
