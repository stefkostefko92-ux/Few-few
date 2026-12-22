// backend/src/lib/transcriptInclude.js
// Какво се зарежда за HTML транскрипта — ЕДНО определение за всеки път, който го прави (3.19.0, Д6).
//
// Шест пътя имаха собствен `include` и се разминаваха: никой не зареждаше кандидатурата (разделът с
// отговорите в utils/archive.js никога не се показваше), а двата пътя на бота не зареждаха и сървъра
// (архивът на White-label клиент излизаше с нашия бранд). Гейт: `__tests__/audit319Gates.test.js`.
import { USER_NAME } from "./publicRows.js";

export const TRANSCRIPT_INCLUDE = Object.freeze({
  messages: { orderBy: { createdAt: "asc" } },
  creator: USER_NAME,
  assignee: USER_NAME,
  closedBy: USER_NAME,
  server: { select: { name: true, customBotName: true } },
  application: {
    select: {
      answers: true,
      questionSnapshot: true,
      form: { select: { questions: { select: { id: true, label: true }, orderBy: { order: "asc" } } } },
    },
  },
});
