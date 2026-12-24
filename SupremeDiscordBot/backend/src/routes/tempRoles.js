// backend/src/routes/tempRoles.js
// v72 (3.20.0) — страницата „Временни роли“. Достъпът до сървъра е тук; Manage Roles и йерархията ги
// проверява ботът за влезлия човек — същият път като /tr, затова таблото не може повече от командата.
// Причините са кодове: таблото ги превежда (temp.err.<КОД>).
import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth, loadUser, requireServerAdmin } from "../middleware/auth.js";
import { writeAudit } from "../lib/auditLog.js";
import { notifyBotVerbose } from "../services/botNotifier.js";
import { TEMP_ROLE_LIMIT, TEMP_ROLE_MAX_HOURS, tempRoleSchema, botRefusal, settleRemoval } from "../lib/tempRoles.js";

const router = Router();
router.use(requireAuth, loadUser);

/** Ботът отказа → 409; не може да отговори сега → 503. */
const TEMPORARY = new Set(["BOT_OFFLINE", "BOT_CONNECTING", "UNAVAILABLE"]);
const refuse = (res, code) => res.status(TEMPORARY.has(code) ? 503 : 409).json({ error: code, code });

router.get("/:serverId", requireServerAdmin, async (req, res, next) => {
  try {
    const rows = await prisma.tempRole.findMany({ where: { serverId: req.params.serverId }, orderBy: { expiresAt: "asc" }, take: TEMP_ROLE_LIMIT });
    res.json({
      items: rows.map((r) => ({
        id: r.id, userId: r.userId, roleId: r.roleId, grantedById: r.grantedById,
        expiresAt: r.expiresAt, applied: !!r.appliedAt, lastError: r.lastError,
      })),
      limit: TEMP_ROLE_LIMIT, maxHours: TEMP_ROLE_MAX_HOURS,
    });
  } catch (err) { next(err); }
});

// Даване и смяна на срока: записът и ролята ги прави ботът (един път с /tr).
router.post("/:serverId", requireServerAdmin, async (req, res, next) => {
  const parsed = tempRoleSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  try {
    const { userId, roleId, hours } = parsed.data;
    const r = await notifyBotVerbose("TEMP_ROLE_GRANT", { serverId: req.params.serverId, actorId: req.user.id, userId, roleId, hours, via: "dashboard" });
    const code = botRefusal(r);
    if (code) return refuse(res, code);
    res.json(r);
  } catch (err) { next(err); }
});

router.delete("/:serverId/:id", requireServerAdmin, async (req, res, next) => {
  const { serverId, id } = req.params;
  try {
    const row = await prisma.tempRole.findFirst({ where: { id, serverId } });
    if (!row) return res.status(404).json({ error: "NOT_FOUND", code: "NOT_FOUND" });
    const { userId, roleId } = row;
    const code = botRefusal(await notifyBotVerbose("TEMP_ROLE_REMOVE", { serverId, actorId: req.user.id, userId, roleId }));
    if (code) return refuse(res, code);
    // Някой я е дал пак, докато я махахме → новият срок важи, а отговорът не бива да твърди, че е махната.
    if ((await settleRemoval(row)) === "restored") return refuse(res, "CONFLICT");
    await writeAudit({ actorId: req.user.id, serverId, action: "TEMP_ROLE_REMOVED", targetId: userId, metadata: { roleId, via: "dashboard" } });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

export default router;
