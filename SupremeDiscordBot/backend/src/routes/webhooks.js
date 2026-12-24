// backend/src/routes/webhooks.js
// Admin CRUD for webhooks + panel duplicate endpoint.
import { Router } from "express";
import { createWithinLimit } from "../lib/withinLimit.js";
import { PREMIUM_PANEL_LIMIT } from "./panels.js";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, loadUser, requireServerAdmin } from "../middleware/auth.js";
import { VALID_EVENTS, validateWebhookUrl } from "../services/webhooks.js";
import { requirePremium, getServerTier } from "../lib/premium.js";
import { encrypt, decryptSafe } from "../lib/crypto.js";

const router = Router();
router.use(requireAuth, loadUser);

// Тайната за подпис НИКОГА не се връща на клиента (одит по сигурност,
// 08.09.2026). Досега всеки списък/запис я връщаше в открит текст на всеки с
// ManageGuild — сесия, разширение в браузъра или снимка на екрана я отнасяха.
// Стандартът (GitHub, Stripe) е един: показва се при въвеждане, после само
// „има/няма". Клиентът получава `hasSecret`, за да знае дали подписването е
// включено, без да види ключа.
//
// К9.2 (docs/AGENCY_REMOVAL_SPEC.md): същото важи и за АДРЕСА. Адресът на
// Discord уебкук (…/webhooks/<id>/<token>) е самото право за писане в канала.
// Клиентът получава само `urlPreview` — произход + път, последният сегмент
// маскиран; заявката (?…) и фрагментът отпадат. Неотворим адрес → null.
function publicHook(h) {
  if (!h) return h;
  const { secret, url, ...rest } = h;
  return { ...rest, hasSecret: Boolean(secret), urlPreview: urlPreview(url) };
}

const MASK = "••••";

function urlPreview(stored) {
  // Прегледът се смята от ДЕШИФРИРАНИЯ адрес; грешен ключ → null (шифротекстът не излиза).
  const plain = decryptSafe(stored);
  if (!plain) return null;
  let u;
  try { u = new URL(plain); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const segs = u.pathname.split("/").filter(Boolean);
  // Дълъг числов id (снежинка) — само първите 3 цифри + „…“, както в спеца.
  const shown = segs.slice(0, -1).map((s) => (/^\d{7,}$/.test(s) ? `${s.slice(0, 3)}…` : s));
  return `${u.origin}/${[...shown, MASK].join("/")}`;
}

// undefined = не пипай · низ = шифрован при покой (К9.1). Празен адрес схемата не пуска.
function urlWrite(v) {
  if (v === undefined) return {};
  return { url: encrypt(v) };
}

// undefined = не пипай · null/"" = махни · низ = смени (шифрован при покой).
function secretWrite(v) {
  if (v === undefined) return {};
  if (v === null || v === "") return { secret: null };
  return { secret: encrypt(v) };
}

const schema = z.object({
  name:    z.string().min(1).max(100),
  url:     z.string().url(),
  secret:  z.string().max(200).optional().nullable(),
  enabled: z.boolean().optional(),
  events:  z.array(z.enum(VALID_EVENTS)).min(1),
});

router.get("/:serverId/webhooks", requireServerAdmin, async (req, res, next) => {
  try {
    const hooks = await prisma.webhook.findMany({
      where: { serverId: req.params.serverId },
      orderBy: { createdAt: "desc" },
    });
    res.json(hooks.map(publicHook));
  } catch (err) { next(err); }
});

router.post("/:serverId/webhooks", requireServerAdmin, requirePremium("integrations.webhooks"), async (req, res, next) => {
  try {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const urlError = await validateWebhookUrl(parsed.data.url);
    if (urlError) return res.status(400).json({ error: urlError });
    const { limits } = await getServerTier(req.params.serverId);
    const existing = await prisma.webhook.count({ where: { serverId: req.params.serverId } });
    if (existing >= limits.webhooks) {
      return res.status(403).json({
        error: `Webhook limit reached (${limits.webhooks}).`,
        code: "LIMIT_REACHED",
      });
    }
    const hook = await prisma.webhook.create({
      data: {
        ...parsed.data,
        ...urlWrite(parsed.data.url),         // след spread-а: шифротекст вместо открития адрес
        ...secretWrite(parsed.data.secret),   // след spread-а: замества открития текст
        serverId: req.params.serverId,
        createdBy: req.user.id,
      },
    });
    res.status(201).json(publicHook(hook));
  } catch (err) { next(err); }
});

router.put("/:serverId/webhooks/:id", requireServerAdmin, requirePremium("integrations.webhooks"), async (req, res, next) => {
  try {
    const parsed = schema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    if (parsed.data.url) {
      const urlError = await validateWebhookUrl(parsed.data.url);
      if (urlError) return res.status(400).json({ error: urlError });
    }
    const existing = await prisma.webhook.findFirst({
      where: { id: req.params.id, serverId: req.params.serverId },
      select: { id: true },
    });
    if (!existing) return res.status(404).json({ error: "Webhook not found" });
    const hook = await prisma.webhook.update({
      where: { id: req.params.id },
      // `secret` липсва в тялото → остава; null/"" → маха се; низ → нов, шифрован.
      // Клиентът вече не вижда старата тайна, значи не може да я „върне" —
      // затова „не пипай" трябва да е изричен договор, не случайност.
      // А2: включване наново нулира броячa — иначе webhook, изключен след 10
      // провала, се изключва пак при първия следващ провал.
      // К9.1: `url` липсва → остава; подаден → шифрован (проверката за SSRF е горе, върху открития).
      data: { ...parsed.data, ...urlWrite(parsed.data.url), ...secretWrite(parsed.data.secret), ...(parsed.data.enabled === true ? { failCount: 0 } : {}) },
    });
    res.json(publicHook(hook));
  } catch (err) { next(err); }
});

router.delete("/:serverId/webhooks/:id", requireServerAdmin, async (req, res, next) => {
  try {
    const { count } = await prisma.webhook.deleteMany({
      where: { id: req.params.id, serverId: req.params.serverId },
    });
    if (!count) return res.status(404).json({ error: "Webhook not found" });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.get("/events", (req, res) => {
  res.json({ events: VALID_EVENTS });
});

// ─── Panel duplicate (v1.8) ─────────────────────────────────────────────────
router.post("/:serverId/panels/:panelId/duplicate", requireServerAdmin, requirePremium("data.panelDuplicate"), async (req, res, next) => {
  try {
    const original = await prisma.panel.findFirst({
      where: { id: req.params.panelId, serverId: req.params.serverId },
      include: { buttons: true },
    });
    if (!original) return res.status(404).json({ error: "Panel not found" });

    // Strip fields we don't want to copy
    const {
      id: _id, createdAt: _c, updatedAt: _u,
      channelId: _ch, messageId: _msg, ticketCounter: _tc,
      buttons, ...rest
    } = original;

    // Същият атомарен лимит като при създаване (routes/panels.js) — дублирането
    // минаваше покрай него и Premium сървър стигаше над 50 панела (одит 26.09.2026).
    const created = await createWithinLimit({
      model: "panel",
      where: { serverId: req.params.serverId },
      limit: PREMIUM_PANEL_LIMIT,
      create: (tx) => tx.panel.create({
        data: {
          ...rest,
          name: `${original.name} (copy)`,
          ticketCounter: 0,
          buttons: {
            create: buttons.map((b) => ({
              label: b.label,
              emoji: b.emoji,
              style: b.style,
              formId: b.formId,
            })),
          },
        },
        include: { buttons: true },
      }),
    });
    if (!created.ok) {
      return res.status(403).json({ error: `Panel limit reached (${PREMIUM_PANEL_LIMIT}).`, code: "LIMIT_REACHED" });
    }
    const duplicate = created.row;

    await prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        serverId: req.params.serverId,
        action: "PANEL_DUPLICATED",
        targetId: duplicate.id,
        metadata: { sourceId: original.id },
      },
    });

    res.status(201).json(duplicate);
  } catch (err) { next(err); }
});

export default router;
