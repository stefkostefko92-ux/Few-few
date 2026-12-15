// backend/src/__tests__/integration/panelUpdate.integration.test.js
// Редакция на панел от таблото срещу ЖИВ Postgres (15.12.2026).
// Тестер: падащо меню с две опции (🎫 „Open ticket“ синя + 🎫 „бутон2“ сива),
// „Create ticket directly“ → SAVE CHANGES → „Internal Server Error“.
// Payload-ът е точно този, който PanelsPage строи (panelToForm + handleSubmit):
// бутоните са БЕЗ id, празните полета са "" и формата носи всички свои ключове.
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import express from "express";
import request from "supertest";
import { prisma, resetDb, makeServer } from "./db.js";

vi.mock("../../middleware/auth.js", () => ({
  requireAuth: (req, _res, next) => { req.user = { id: "u_admin", username: "admin" }; next(); },
  loadUser: (_req, _res, next) => next(),
  requireServerAdmin: (_req, _res, next) => next(),
}));
// Панелът не е публикуван — ботът не се вика; мокът пази теста от мрежа.
vi.mock("../../services/botNotifier.js", () => ({
  notifyBot: vi.fn(async () => null),
  notifyBotVerbose: vi.fn(async () => ({ ok: true })),
}));

const panels = (await import("../../routes/panels.js")).default;
const app = () => {
  const a = express();
  a.use(express.json());
  a.use("/api/panels", panels);
  a.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));
  return a;
};
const SID = "444444444444444444";

// Точно като panelToForm(panel) в frontend/src/pages/PanelsPage.jsx.
function formOf(p) {
  return {
    name: p.name, title: p.title, description: p.description || "",
    color: p.color || "#5865F2", imageUrl: p.imageUrl || "",
    namingTemplate: p.namingTemplate || "ticket-{username}",
    maxOpenPerUser: p.maxOpenPerUser || 1, defaultPriority: p.defaultPriority || "NORMAL",
    channelNamePrefix: p.channelNamePrefix || "ticket", counterPadding: p.counterPadding ?? 4,
    categoryOpenId: p.categoryOpenId || p.categoryId || "", categoryClosedId: p.categoryClosedId || "",
    logChannelId: p.logChannelId || "", transcriptChannelId: p.transcriptChannelId || "",
    welcomeMessage: p.welcomeMessage || "", welcomeEmbedColor: p.welcomeEmbedColor || "#8fe600",
    closeAskEnabled: p.closeAskEnabled ?? true, closeAskMessage: p.closeAskMessage || "",
    dmOnOpen: !!p.dmOnOpen, dmOnOpenMessage: p.dmOnOpenMessage || "",
    dmOnClose: !!p.dmOnClose, dmOnCloseMessage: p.dmOnCloseMessage || "",
    observerRoleIds: (p.observerRoleIds || []).join(","), supportRoleIds: (p.supportRoleIds || []).join(","),
    maxOpenPerUserPanel: p.maxOpenPerUserPanel ?? "", buttonStyle: p.buttonStyle || "BUTTON",
    inactivityCloseHours: p.inactivityCloseHours ?? "", slaFirstResponseMinutes: p.slaFirstResponseMinutes ?? "",
    slaResolutionMinutes: p.slaResolutionMinutes ?? "", autoCloseOnLeave: !!p.autoCloseOnLeave,
    feedbackEnabled: !!p.feedbackEnabled,
    requireVerifiedRoleIds: (p.requireVerifiedRoleIds || []).join(","),
    verificationDeniedMessage: p.verificationDeniedMessage || "",
    buttons: (p.buttons || []).map((b) => ({ label: b.label, emoji: b.emoji || "", style: b.style || "PRIMARY", formId: b.formId || "" })),
  };
}
// Точно като handleSubmit.
function payloadOf(form) {
  const csv = (s) => (s || "").split(",").map((x) => x.trim()).filter(Boolean);
  return {
    ...form,
    observerRoleIds: csv(form.observerRoleIds), supportRoleIds: csv(form.supportRoleIds),
    requireVerifiedRoleIds: csv(form.requireVerifiedRoleIds),
    verificationDeniedMessage: form.verificationDeniedMessage || null,
    maxOpenPerUserPanel: form.maxOpenPerUserPanel === "" ? null : Number(form.maxOpenPerUserPanel),
    inactivityCloseHours: form.inactivityCloseHours === "" ? null : Number(form.inactivityCloseHours),
    slaFirstResponseMinutes: form.slaFirstResponseMinutes === "" ? null : Number(form.slaFirstResponseMinutes),
    slaResolutionMinutes: form.slaResolutionMinutes === "" ? null : Number(form.slaResolutionMinutes),
    counterPadding: Number(form.counterPadding) || 4,
    maxOpenPerUser: Number(form.maxOpenPerUser) || 1,
    defaultPriority: form.defaultPriority,
  };
}

let panelId;
beforeEach(async () => {
  await resetDb();
  await makeServer({ id: SID });
  const p = await prisma.panel.create({
    data: {
      serverId: SID, name: "Support", title: "Support",
      buttons: { create: [{ label: "Open ticket", emoji: "🎫", style: "PRIMARY" }] },
    },
  });
  panelId = p.id;
});
afterAll(async () => { await prisma.$disconnect(); });

const load = () => prisma.panel.findUnique({ where: { id: panelId }, include: { buttons: { orderBy: { id: "asc" } } } });
const put = (body) => request(app()).put(`/api/panels/${SID}/${panelId}`).send(body);

describe("редакция на панел — жива база", () => {
  it("падащо меню с втора опция (точният payload на таблото) се записва", async () => {
    const form = formOf(await load());
    form.buttonStyle = "DROPDOWN";
    form.buttons.push({ label: "бутон2", emoji: "🎫", style: "SECONDARY", formId: "" });
    const r = await put(payloadOf(form));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const p = await load();
    expect(p.buttonStyle).toBe("DROPDOWN");
    expect(p.buttons.map((b) => [b.label, b.emoji, b.style])).toEqual([
      ["Open ticket", "🎫", "PRIMARY"],
      ["бутон2", "🎫", "SECONDARY"],
    ]);
  });

  it("повторен запис без промяна пази ID-тата на бутоните", async () => {
    const form = formOf(await load());
    form.buttons.push({ label: "бутон2", emoji: "🎫", style: "SECONDARY", formId: "" });
    expect((await put(payloadOf(form))).status).toBe(200);
    const before = (await load()).buttons.map((b) => b.id);
    const r = await put(payloadOf(formOf(await load())));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await load()).buttons.map((b) => b.id)).toEqual(before);
  });

  it("смяна на реда и махане на опция не гърми", async () => {
    const form = formOf(await load());
    form.buttons.push({ label: "бутон2", emoji: "", style: "SECONDARY", formId: "" });
    form.buttons.push({ label: "бутон3", emoji: "", style: "SUCCESS", formId: "" });
    expect((await put(payloadOf(form))).status).toBe(200);
    const f2 = formOf(await load());
    f2.buttons = [f2.buttons[2], f2.buttons[0]];
    const r = await put(payloadOf(f2));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await load()).buttons.map((b) => b.label).sort()).toEqual(["Open ticket", "бутон3"]);
  });
});
