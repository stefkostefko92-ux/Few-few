// backend/src/lib/appTranscript.js
// Markdown транскрипт на application отговори — ползва се и от dashboard
// маршрутите (applications.js), и от bot маршрутите (bot.js), за да е
// каналът Discord ↔ dashboard в пълен паритет.
//
// К2.4: генераторът е „чист“ — получава вече отворени отговори (обект), не шифротекст, и сам не отваря.
// Неотворими отговори (null при грешен ключ) → „*No answer*“, не срив.
export function buildTranscript(questions, answers) {
  const a = answers && typeof answers === "object" ? answers : {};
  return (questions || [])
    .map((q) => `**${q.label}**\n${a[q.id] || "*No answer*"}`)
    .join("\n\n");
}
