import { describe, expect, it } from "vitest";
import { Writable } from "node:stream";
import { pino } from "pino";
import { LOG_REDACT_PATHS } from "./logger.js";

/** A pino logger with the production redaction, writing JSON lines to memory. */
function capture() {
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk, _enc, cb) {
      lines.push(String(chunk));
      cb();
    },
  });
  return { log: pino({ redact: { paths: LOG_REDACT_PATHS, remove: true } }, sink), lines };
}

describe("логовете не носят сесии и тайни", () => {
  it("маха set-cookie от отговора (aso_at / aso_rt)", () => {
    const { log, lines } = capture();
    log.info({ res: { statusCode: 200, headers: { "set-cookie": ["aso_rt=SECRET-REFRESH; HttpOnly"], "x-request-id": "r1" } } });
    expect(lines.join("")).not.toContain("SECRET-REFRESH");
    expect(lines.join("")).toContain("r1");
  });

  it("маха вътрешната тайна, подписа на Stripe, бисквитките и Authorization от заявката", () => {
    const { log, lines } = capture();
    log.info({
      req: {
        method: "POST",
        url: "/api/progression/internal/match",
        headers: {
          "x-internal-secret": "INTERNAL-SECRET",
          "stripe-signature": "t=1,v1=SIG",
          cookie: "aso_at=ACCESS",
          authorization: "Bearer TOKEN",
          "user-agent": "realtime",
        },
      },
    });
    const out = lines.join("");
    for (const s of ["INTERNAL-SECRET", "v1=SIG", "ACCESS", "TOKEN"]) expect(out).not.toContain(s);
    expect(out).toContain("realtime");
  });
});
