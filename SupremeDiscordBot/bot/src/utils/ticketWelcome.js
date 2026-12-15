// bot/src/utils/ticketWelcome.js
// Приветствието на тикета и отговорите от формата — в ЕДИН embed.
//
// Собственикът, 15.12.2026 (снимка: „Ticket #0003“ и отделно „📋 Form Submission“):
// „I want these two to be in 1 embed in every ticket.“ Затова отговорите вървят в описанието
// на приветствието, под заглавие с името на формата. Закаченото съобщение с бутоните „Затвори“,
// „Поеми“ и „Транскрипт“ носи вече и отговорите.
//
// Лимитите на Discord (embed): описание ≤ 4096 знака; всички embed-ове в едно съобщение заедно
// ≤ 6000 знака (заглавие + описание + полета + долен ред); ≤ 10 embed-а в съобщение. Модалът
// събира до 5 отговора по 4000 знака, а формата в лични съобщения — и повече, тоест отговорите
// не винаги се побират в един embed. Старият код рязаше на 4096 и губеше края. Тук нищо не се
// губи: каквото не се побере, продължава в следващ embed в същото съобщение, а когато и то се
// напълни — в следващо съобщение.

export const EMBED_DESC_MAX = 4096;
export const MESSAGE_EMBEDS_TOTAL_MAX = 6000;
export const MESSAGE_EMBEDS_MAX = 10;
// По-малко място от това не си струва отделен embed — продължението отива в ново съобщение.
const MIN_CONTINUATION = 200;

/** `**Въпрос**\nОтговор`, разделени с празен ред; празните отговори се пропускат. */
export function formAnswersText(answers) {
  return Object.entries(answers || {})
    .filter(([, a]) => a !== undefined && a !== null && String(a).trim() !== "")
    .map(([q, a]) => `**${q}**\n${String(a).trim()}`)
    .join("\n\n");
}

/**
 * Реже текста на парчета ≤ max. Предпочита празен ред (граница между въпроси), после нов ред,
 * после интервал — и само ако границата е във втората половина на парчето, иначе реже на max.
 * Губи се единствено празното място на самото място на рязане.
 */
function takeChunk(text, max) {
  if (text.length <= max) return [text, ""];
  const window = text.slice(0, max + 1);
  let cut = -1;
  for (const sep of ["\n\n", "\n", " "]) {
    const i = window.lastIndexOf(sep);
    if (i >= max / 2) { cut = i; break; }
  }
  if (cut < 0) cut = max;
  return [text.slice(0, cut).trimEnd(), text.slice(cut).replace(/^\s+/, "")];
}

const embedChars = (e) =>
  (e.title?.length || 0) + (e.description?.length || 0) + (e.footer?.text?.length || 0) +
  (e.fields || []).reduce((n, f) => n + (f.name?.length || 0) + (f.value?.length || 0), 0);

/**
 * Съобщенията за приветствието на нов тикет. Първото е приветствието (към него бутоните, тагът
 * и закачането); останалите са само продължение, когато отговорите са по-дълги от лимитите.
 *
 * @returns {{ embeds: object[] }[]} обикновени обекти за `channel.send({ embeds })`
 */
export function buildTicketWelcomeMessages({ title, welcome, color, fields, footer, timestamp, answers, answersTitle }) {
  const answersText = formAnswersText(answers);
  const full = answersText ? `${welcome}\n\n**${answersTitle}**\n${answersText}` : welcome;

  const head = { title, color, fields: fields?.length ? fields : undefined, footer, timestamp };
  const headChars = embedChars(head);
  const [firstText, rest0] = takeChunk(full, Math.min(EMBED_DESC_MAX, MESSAGE_EMBEDS_TOTAL_MAX - headChars));
  const messages = [{ embeds: [{ ...head, description: firstText }] }];

  let rest = rest0;
  let used = headChars + firstText.length;
  while (rest) {
    let msg = messages[messages.length - 1];
    let room = Math.min(EMBED_DESC_MAX, MESSAGE_EMBEDS_TOTAL_MAX - used);
    if (msg.embeds.length >= MESSAGE_EMBEDS_MAX || room < Math.min(MIN_CONTINUATION, rest.length)) {
      msg = { embeds: [] };
      messages.push(msg);
      used = 0;
      room = EMBED_DESC_MAX;
    }
    const [part, next] = takeChunk(rest, room);
    msg.embeds.push({ description: part, color });
    used += part.length;
    rest = next;
  }
  return messages;
}
