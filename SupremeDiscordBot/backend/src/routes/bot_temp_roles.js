// backend/src/routes/bot_temp_roles.js
// v72 (3.20.0) — временни роли, маршрутите за бота (x-bot-secret). Кой може да дава и маха решава ботът на
// живо; тук са записът и чистенето. Логиката — lib/tempRoles.js.
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requireBotSecret } from "../middleware/auth.js";
import {
  SNOWFLAKE, TEMP_ROLE_MAX_HOURS, botTempRoleSchema, saveTempRole, confirmTempRole, rollbackTempRole, memberTempRoles, syncMember, awaitGiveBack,
} from "../lib/tempRoles.js";

const router = Router();
router.use("/temp-roles", requireBotSecret);

/** Всяко Discord ID в пътя се проверява преди обработчика; грешка → next(err). */
const handle = (ids, fn) => async (req, res, next) => {
  const bad = ids.find((k) => !SNOWFLAKE.test(String(req.params[k])));
  if (bad) return res.status(400).json({ error: `invalid ${bad}` });
  try { await fn(req, res); } catch (err) { next(err); }
};
const parse = (schema, req, res) => {
  const p = schema.safeParse(req.body);
  if (!p.success) res.status(400).json({ error: p.error.flatten() });
  return p.success ? p.data : null;
};

const appliedSchema = z.object({
  hours: z.number().int().min(1).max(TEMP_ROLE_MAX_HOURS), via: z.enum(["discord", "dashboard"]), extended: z.boolean().optional(),
}).strict();
const rollbackSchema = z.object({
  expiresAt: z.string().datetime(),
  previous: z.object({
    expiresAt: z.string().datetime(), grantedById: z.string().regex(SNOWFLAKE).nullish(), appliedAt: z.string().datetime().nullish(),
  }).nullable(),
}).strict();
const syncSchema = z.object({ roleIds: z.array(z.string().regex(SNOWFLAKE)).max(300), checkedAt: z.string().datetime() }).strict();

const missingSchema = z.object({ roleIds: z.array(z.string().regex(SNOWFLAKE)).min(1).max(300) }).strict();

router.put("/temp-roles/:serverId", handle(["serverId"], async (req, res) => {
  const body = parse(botTempRoleSchema, req, res);
  if (!body) return;
  const out = await saveTempRole(req.params.serverId, body);
  if (!out.ok) return res.status(409).json({ error: out.code, code: out.code });
  res.json(out);
}));

router.post("/temp-roles/:serverId/:id/applied", handle(["serverId"], async (req, res) => {
  const body = parse(appliedSchema, req, res);
  if (!body) return;
  const out = await confirmTempRole(req.params.serverId, req.params.id, body);
  res.status(out.ok ? 200 : 404).json(out);
}));

router.post("/temp-roles/:serverId/:id/rollback", handle(["serverId"], async (req, res) => {
  const body = parse(rollbackSchema, req, res);
  if (!body) return;
  await rollbackTempRole(req.params.serverId, req.params.id, body);
  res.json({ ok: true });
}));

// Кои хора ботът следи за ръчно махната роля и за връщане.
router.get("/temp-roles/:serverId/members", handle(["serverId"], async (req, res) => {
  const rows = await prisma.tempRole.findMany({ where: { serverId: req.params.serverId }, distinct: ["userId"], select: { userId: true } });
  res.json({ userIds: rows.map((r) => r.userId) });
}));

router.get("/temp-roles/:serverId/member/:userId", handle(["serverId", "userId"], async (req, res) => {
  res.json({ roles: await memberTempRoles(req.params.serverId, req.params.userId) });
}));

router.post("/temp-roles/:serverId/member/:userId/sync", handle(["serverId", "userId"], async (req, res) => {
  const body = parse(syncSchema, req, res);
  if (!body) return;
  const { count } = await syncMember(req.params.serverId, req.params.userId, body);
  res.json({ ok: true, deleted: count });
}));

router.post("/temp-roles/:serverId/member/:userId/missing", handle(["serverId", "userId"], async (req, res) => {
  const body = parse(missingSchema, req, res);
  if (!body) return;
  const { count } = await awaitGiveBack(req.params.serverId, req.params.userId, body.roleIds);
  res.json({ ok: true, waiting: count });
}));

// Изгонен или баннат: наказанието не бива да се отменя с повторно влизане.
router.delete("/temp-roles/:serverId/member/:userId", handle(["serverId", "userId"], async (req, res) => {
  await prisma.tempRole.deleteMany({ where: { serverId: req.params.serverId, userId: req.params.userId } });
  res.json({ ok: true });
}));

router.delete("/temp-roles/:serverId/role/:roleId", handle(["serverId", "roleId"], async (req, res) => {
  await prisma.tempRole.deleteMany({ where: { serverId: req.params.serverId, roleId: req.params.roleId } });
  res.json({ ok: true });
}));

export default router;
