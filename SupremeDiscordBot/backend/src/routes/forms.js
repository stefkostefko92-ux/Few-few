// backend/src/routes/forms.js
import { Router } from "express";
import { deleteFormCascade } from "../lib/formDelete.js";
import { replyIfBusy } from "../lib/applicationDetach.js";
import { prisma } from "../lib/prisma.js";
import { z } from "zod/v3";
import { requireAuth, loadUser, requireServerAdmin } from "../middleware/auth.js";
import { validatePremiumFields, getServerTier } from "../lib/premium.js";
import { notifyBot, notifyBotVerbose } from "../services/botNotifier.js";
import { createWithinLimit } from "../lib/withinLimit.js";
import { ticketSettingsSchema, TICKET_SETTINGS_PREMIUM_FIELDS, changedTicketSettings, normalizeTicketSettings } from "../lib/ticketSettings.js";
import { changedPremiumFields, lengthProblem, resolveBranches } from "../lib/formQuestions.js";
import { regexProblem } from "../lib/regexSafety.js";

// ─── Premium field map ──────────────────────────────────────────────────────
const FORM_PREMIUM_FIELDS = {
  acceptRoleIds:   "form.autoRoleOnReview",
  denyRoleIds:     "form.autoRoleOnReview",
  removeRoleIds:   "form.autoRoleOnReview",
  acceptMessage:   "form.customDmMessages",
  denyMessage:     "form.customDmMessages",
  cooldownSeconds: "form.cooldowns",
  maxSubmissions:  "form.cooldowns",
};

const QUESTION_PREMIUM_FIELDS = {
  validationRegex:   "form.validationRegex",
  validationMessage: "form.validationRegex",
  branches:          "form.conditionalBranching",
};

const router = Router();

router.use(requireAuth, loadUser);

// ─── GET /api/forms/:serverId ─────────────────────────────────────────────────

router.get("/:serverId", requireServerAdmin, async (req, res, next) => {
  try {
    const forms = await prisma.form.findMany({
      where: { serverId: req.params.serverId },
      include: { questions: { orderBy: { order: "asc" } } },
    });
    res.json(forms);
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/forms/:serverId/:formId ─────────────────────────────────────────

router.get("/:serverId/:formId", requireServerAdmin, async (req, res, next) => {
  try {
    const form = await prisma.form.findFirst({
      where: { id: req.params.formId, serverId: req.params.serverId },
      include: { questions: { orderBy: { order: "asc" } } },
    });
    if (!form) return res.status(404).json({ error: "Form not found" });
    res.json(form);
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/forms/:serverId ────────────────────────────────────────────────

const questionSchema = z.object({
  // 3.18.5 — ID на съществуващ въпрос (таблото го праща при „Запази“). Отговорите се пазят по ID,
  // затова записът ОБНОВЯВА въпроса на място, вместо да го пресъздава. Чуждо/непознато ID → нов въпрос.
  id: z.string().min(1).max(64).optional(),
  // 3.19.0 — временно име на НОВ въпрос в тази заявка, за да може разклонение да сочи към него още при
  // първото „Запази“. Не се пази: при записа се заменя с истинското ID.
  tempId: z.string().min(1).max(64).optional(),
  label: z.string().min(1).max(300),
  placeholder: z.string().max(300).optional(),
  type: z.enum(["SHORT_TEXT", "PARAGRAPH", "SELECT", "MULTI_SELECT", "NUMBER"]).default("SHORT_TEXT"),
  required: z.boolean().default(true),
  minLength: z.number().int().optional(),
  maxLength: z.number().int().optional(),
  choices: z.array(z.string()).optional(),
  // { "опция": "id или tempId на следващия въпрос" } — правилата са в lib/formQuestions.js.
  branches: z.record(z.string().max(64)).optional(),
  // Appy.bot-style regex validation
  validationRegex:   z.string().max(500).optional().nullable(),
  validationMessage: z.string().max(500).optional().nullable(),
});

/** Полетата на въпрос за запис (общи за обновяване и създаване) — пълна замяна, не частична.
 *  Разклоненията се слагат отделно (`writeBranches`): целта може да е въпрос, който още няма ID. */
function questionData(q, i) {
  return {
    order: i,
    label: q.label,
    placeholder: q.placeholder ?? null,
    type: q.type || "SHORT_TEXT",
    required: q.required ?? true,
    minLength: q.minLength ?? null,
    maxLength: q.maxLength ?? null,
    choices: q.choices || [],
    branches: {},
    validationRegex:   q.validationRegex   || null,
    validationMessage: q.validationMessage || null,
  };
}

/** Слага разклоненията, след като всички въпроси вече имат ID. `ids[i]` е ID-то на i-тия въпрос. */
async function writeBranches(tx, formId, targets, ids) {
  for (const [i, mine] of targets.entries()) {
    const entries = Object.entries(mine);
    if (!entries.length) continue;
    const branches = Object.fromEntries(entries.map(([value, to]) => [value, ids[to]]));
    await tx.formQuestion.updateMany({ where: { id: ids[i], formId }, data: { branches } });
  }
}

const ANSWER_ERRORS = {
  INVALID_LENGTH: "The answer length must be between 0 and 4000 characters, and the minimum cannot be above the maximum",
  INVALID_REGEX: "The answer pattern is not a valid regular expression",
  UNSAFE_REGEX: "The answer pattern repeats a group that already contains a repeat, which can take too long to check",
};

/**
 * Въпросите, проверени спрямо записаните: премиум само за промененото, шаблоните, посоката на разклоненията.
 * @returns {Promise<{ error: { status: number, body: object } } | { targets: Record<string, number>[] }>}
 */
async function checkQuestions(serverId, questions, existing, isPremium) {
  const saved = new Map(existing.map((q) => [q.id, q]));
  for (const [i, q] of questions.entries()) {
    const current = saved.get(q.id) || null;
    if (!isPremium) {
      const err = await validatePremiumFields(serverId, changedPremiumFields(current, q, QUESTION_PREMIUM_FIELDS), QUESTION_PREMIUM_FIELDS);
      if (err) return { error: err };
    }
    // Заварен шаблон, който не е пипан, не спира записа — ботът го изпълнява изолирано.
    // Същото за границите на дължината: ботът сам ги прави изпълними (bot/src/utils/answerLimits.js).
    const code = lengthProblem(q, current) || (q.validationRegex !== current?.validationRegex ? regexProblem(q.validationRegex) : null);
    if (code) return { error: { status: 400, body: { error: `Question ${i + 1}: ${ANSWER_ERRORS[code]}.`, code, question: i } } };
  }
  const resolved = resolveBranches(questions);
  if (!resolved.ok) {
    return { error: { status: 400, body: { error: `Question ${resolved.index + 1}: an answer can only lead to a question further down.`, code: "INVALID_BRANCH", question: resolved.index } } };
  }
  return { targets: resolved.targets };
}

const createFormSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  isApplication: z.boolean().default(false),
  reviewChannelId: z.string().optional(),
  transcriptChannelId: z.string().optional(),
  // v34 — Discord категория за discuss каналите (празно = авто-избор по име)
  discussCategoryId: z.string().optional(),
  // Appy.bot-style fields — all optional, backward-compatible
  acceptRoleIds:   z.array(z.string()).optional(),
  denyRoleIds:     z.array(z.string()).optional(),
  removeRoleIds:   z.array(z.string()).optional(),
  managerRoleIds:  z.array(z.string()).optional(),
  pingRoleIds:     z.array(z.string()).optional(),
  // v61 — напомняне за нерешена кандидатура (docs/APPLICATION_REVIEW_SPEC.md, А8). Ролите са
  // snowflake-и (никакво „@everyone“ през текст); часовете 1–720, null = изключено.
  reminderRoleIds:    z.array(z.string().regex(/^\d{17,20}$/)).max(10).optional(),
  reminderAfterHours: z.number().int().min(1).max(720).nullable().optional(),
  acceptMessage:   z.string().max(2000).optional().nullable(),
  denyMessage:     z.string().max(2000).optional().nullable(),
  cooldownSeconds: z.number().int().min(0).max(86400 * 30).optional(),
  maxSubmissions:  z.number().int().min(0).optional().nullable(),
  closed:          z.boolean().optional(),
  // `requireVerification` е МАХНАТО: колоната съществува в схемата, но нищо
  // никога не я четеше — нито ботът, нито таблото. API-то я приемаше и мълчаливо
  // я игнорираше, тоест обещаваше поведение, което го няма. Приета настройка,
  // която не прави нищо, е по-лоша от липсваща: тя лъже интегратора.
  // (Одит 07.08.2026 — същият клас като белия етикет и лимитите на формите.)
  questions: z.array(questionSchema).min(1).max(50), // raised from 25 → 50 for Premium
  // v60 — настройките на тикета, отворен от тази форма (lib/ticketSettings.js).
  // По желание: стар payload без полето не ги пипа.
  ticketSettings: ticketSettingsSchema.optional(),
});

router.post("/:serverId", requireServerAdmin, async (req, res, next) => {
  try {
    const parsed = createFormSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    const { isPremium, limits } = await getServerTier(req.params.serverId);

    // Count limits
    // Броенето и създаването са АТОМАРНИ (lib/withinLimit.js) — виж бележката там.
    if (parsed.data.questions.length > limits.questionsPerForm) {
      return res.status(403).json({
        error: `Question limit (${limits.questionsPerForm}) exceeded.${!isPremium ? " Upgrade to Premium." : ""}`,
        code: "LIMIT_REACHED",
      });
    }

    // Premium field validation
    if (!isPremium) {
      const formErr = await validatePremiumFields(req.params.serverId, changedPremiumFields(null, parsed.data, FORM_PREMIUM_FIELDS), FORM_PREMIUM_FIELDS);
      if (formErr) return res.status(formErr.status).json(formErr.body);
      // v60 — премиум ключовете на тикета (същата карта като при панела).
      const tsErr = await validatePremiumFields(req.params.serverId, parsed.data.ticketSettings || {}, TICKET_SETTINGS_PREMIUM_FIELDS);
      if (tsErr) return res.status(tsErr.status).json(tsErr.body);
    }
    const checked = await checkQuestions(req.params.serverId, parsed.data.questions, [], isPremium);
    if (checked.error) return res.status(checked.error.status).json(checked.error.body);

    const { questions, closed, ...rest } = parsed.data;
    // Normalise empty strings to null for optional fields
    if (rest.reviewChannelId === "") rest.reviewChannelId = null;
    if (rest.transcriptChannelId === "") rest.transcriptChannelId = null;
    if (rest.discussCategoryId === "") rest.discussCategoryId = null;
    if (rest.acceptMessage === "") rest.acceptMessage = null;
    if (rest.denyMessage === "") rest.denyMessage = null;

    const created = await createWithinLimit({
      model: "form",
      where: { serverId: req.params.serverId },
      limit: limits.forms,
      create: async (tx) => {
        const include = { questions: { orderBy: { order: "asc" } } };
        const form = await tx.form.create({
          data: {
            serverId: req.params.serverId,
            ...rest,
            closedAt: closed ? new Date() : null,
            questions: { create: questions.map(questionData) },
          },
          include,
        });
        if (!checked.targets.some((t) => Object.keys(t).length)) return form;
        await writeBranches(tx, form.id, checked.targets, form.questions.map((q) => q.id));
        return tx.form.findUnique({ where: { id: form.id }, include });
      },
    });
    if (!created.ok) {
      return res.status(403).json({
        error: `Form limit (${limits.forms}) reached.${!isPremium ? " Upgrade to Premium for 50." : ""}`,
        code: "LIMIT_REACHED",
      });
    }

    res.status(201).json(created.row);
  } catch (err) {
    next(err);
  }
});

// ─── PUT /api/forms/:serverId/:formId ─────────────────────────────────────────

router.put("/:serverId/:formId", requireServerAdmin, async (req, res, next) => {
  try {
    // Cross-tenant IDOR guard: requireServerAdmin authorizes the caller only for
    // the URL serverId — confirm the form actually belongs to it before mutating
    // (same pattern as the GET handler and panels.js/panelBelongsToServer).
    const owned = await prisma.form.findFirst({
      where: { id: req.params.formId, serverId: req.params.serverId },
      include: { questions: true },
    });
    if (!owned) return res.status(404).json({ error: "Form not found", code: "NOT_FOUND" });

    const parsed = createFormSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    const { isPremium, limits } = await getServerTier(req.params.serverId);

    // Форма от платения период може да е над лимита на безплатния план: записва се както е, само не расте
    // (3.19.0, Д18.6). Иначе и смяна на името ѝ се отказваше.
    const maxQuestions = Math.max(limits.questionsPerForm, owned.questions.length);
    if (parsed.data.questions && parsed.data.questions.length > maxQuestions) {
      return res.status(403).json({
        error: `Question limit (${limits.questionsPerForm}) exceeded.${!isPremium ? " Upgrade to Premium." : ""}`,
        code: "LIMIT_REACHED",
      });
    }

    // Само ПРОМЕНЕНИТЕ премиум стойности: стара от платения период, която клиентът не пипа, не блокира
    // записа на свален сървър (ботът я чисти при четене). Формата и въпросите — от 3.19.0 (Д2).
    if (!isPremium) {
      const formErr = await validatePremiumFields(req.params.serverId, changedPremiumFields(owned, parsed.data, FORM_PREMIUM_FIELDS), FORM_PREMIUM_FIELDS);
      if (formErr) return res.status(formErr.status).json(formErr.body);
      if (parsed.data.ticketSettings) {
        const changed = changedTicketSettings(owned.ticketSettings, parsed.data.ticketSettings);
        const tsErr = await validatePremiumFields(req.params.serverId, changed, TICKET_SETTINGS_PREMIUM_FIELDS);
        if (tsErr) return res.status(tsErr.status).json(tsErr.body);
      }
    }
    const checked = parsed.data.questions
      ? await checkQuestions(req.params.serverId, parsed.data.questions, owned.questions, isPremium)
      : { targets: [] };
    if (checked.error) return res.status(checked.error.status).json(checked.error.body);

    const { questions, closed, ...rest } = parsed.data;
    if (rest.reviewChannelId === "") rest.reviewChannelId = null;
    if (rest.transcriptChannelId === "") rest.transcriptChannelId = null;
    if (rest.discussCategoryId === "") rest.discussCategoryId = null;
    if (rest.acceptMessage === "")   rest.acceptMessage   = null;
    if (rest.denyMessage === "")     rest.denyMessage     = null;
    // v60 — непълен обект сменя само подадените ключове; останалите остават записани
    // (иначе `{pingMode:"NONE"}` нулираше другите 28 — ревю на Кодаджията, 15.12.2026).
    if (rest.ticketSettings) {
      rest.ticketSettings = { ...normalizeTicketSettings(owned.ticketSettings), ...rest.ticketSettings };
    }

    // 3.18.5 — въпросите се обновяват НА МЯСТО по ID, не се пресъздават. Отговорите на кандидатурите
    // се пазят по ID на въпроса (`answers[question.id]`); старото `deleteMany: {}` + `create` даваше нови
    // ID-та при всяко „Запази“ (дори при смяна само на канал) и всички по-рано подадени кандидатури
    // губеха отговорите си в транскрипта, таблото и PDF-а. Разклоненията (ID на следващия въпрос) — също.
    // Чуждо/непознато/повторено ID → нов въпрос (ID от друга форма никога не се пипа — Ф4).
    const form = await prisma.$transaction(async (tx) => {
      await tx.form.update({
        where: { id: req.params.formId },
        data: {
          ...rest,
          ...(closed !== undefined && { closedAt: closed ? new Date() : null }),
        },
      });
      if (questions) {
        const existing = await tx.formQuestion.findMany({ where: { formId: req.params.formId }, select: { id: true } });
        const own = new Set(existing.map((q) => q.id));
        const used = new Set();
        const plan = questions.map((q, i) => {
          const keep = q.id && own.has(q.id) && !used.has(q.id);
          if (keep) used.add(q.id);
          return { id: keep ? q.id : null, data: questionData(q, i) };
        });
        const removed = [...own].filter((id) => !used.has(id));
        if (removed.length) {
          await tx.formQuestion.deleteMany({ where: { formId: req.params.formId, id: { in: removed } } });
        }
        const ids = [];
        for (const { id, data } of plan) {
          if (id) {
            await tx.formQuestion.updateMany({ where: { id, formId: req.params.formId }, data });
            ids.push(id);
          } else {
            const created = await tx.formQuestion.create({ data: { ...data, formId: req.params.formId }, select: { id: true } });
            ids.push(created.id);
          }
        }
        await writeBranches(tx, req.params.formId, checked.targets, ids);
      }
      return tx.form.findUnique({
        where: { id: req.params.formId },
        include: { questions: { orderBy: { order: "asc" } } },
      });
    });

    res.json(form);
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/forms/:serverId/:formId/spawn ──────────────────────────────────
// Публикува формата като embed + бутон в Discord канал направо от dashboard-а —
// същият пост като /form spawn (customId form_direct:<formId>), само че ботът
// го изпраща по заявка на backend-а (notifyBot → /internal/form-spawn).

const spawnFormSchema = z.object({
  // Discord snowflake — числов низ 17–20 знака
  channelId: z.string().regex(/^\d{17,20}$/, "Invalid Discord channel ID"),
  buttonLabel: z.string().min(1).max(80).optional(), // Discord button label limit
});

router.post("/:serverId/:formId/spawn", requireServerAdmin, async (req, res, next) => {
  try {
    const parsed = spawnFormSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "A valid Discord channel ID is required (17–20 digits)." });
    }

    // Cross-tenant IDOR guard: формата трябва да принадлежи на URL serverId.
    const form = await prisma.form.findFirst({
      where: { id: req.params.formId, serverId: req.params.serverId },
      select: { id: true, name: true, description: true, closedAt: true },
    });
    if (!form) return res.status(404).json({ error: "Form not found", code: "NOT_FOUND" });
    if (form.closedAt) {
      return res.status(409).json({
        error: "This form is closed for submissions. Reopen it before posting.",
        code: "FORM_CLOSED",
      });
    }

    const result = await notifyBotVerbose("FORM_SPAWN", {
      serverId: req.params.serverId,
      formId: form.id,
      channelId: parsed.data.channelId,
      formName: form.name,
      formDescription: form.description,
      buttonLabel: parsed.data.buttonLabel,
    });

    if (!result?.messageId) {
      // Истинската причина от бота, не измислена диагноза (клас „лъжеща грешка").
      return res.status(502).json({
        error: result?.botError
          ? `The bot could not post the form: ${String(result.botError).slice(0, 300)}`
          : "Bot is offline or failed to post the form. Check the channel ID and that the bot can write there.",
      });
    }

    res.json({ ok: true, channelId: result.channelId, messageId: result.messageId });
  } catch (err) {
    next(err);
  }
});

// ─── DELETE /api/forms/:serverId/:formId ──────────────────────────────────────

router.delete("/:serverId/:formId", requireServerAdmin, async (req, res, next) => {
  try {
    // Cross-tenant IDOR guard: confirm the form belongs to this server before
    // any count/cascade-delete (requireServerAdmin only checks the URL serverId).
    const owned = await prisma.form.findFirst({
      where: { id: req.params.formId, serverId: req.params.serverId },
      select: { id: true },
    });
    if (!owned) return res.status(404).json({ error: "Form not found", code: "NOT_FOUND" });

    // Forms with submissions shouldn't silently drop user data: without ?force=true
    // the count inside the transaction refuses the delete.
    const { deleted, applications: appCount } = await deleteFormCascade(owned.id, { onlyEmpty: req.query.force !== "true" });
    if (!deleted) {
      return res.status(409).json({
        error: `Form has ${appCount} application submission${appCount === 1 ? "" : "s"}. Delete applications first, or pass ?force=true to remove them too.`,
        code: "FORM_HAS_APPLICATIONS",
        applicationCount: appCount,
      });
    }

    res.json({ ok: true, applicationsDeleted: appCount });
  } catch (err) {
    if (!replyIfBusy(err, res)) next(err);
  }
});

export default router;
