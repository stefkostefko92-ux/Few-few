import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { HttpError } from "../http.js";
import { logger } from "../logger.js";
import { captureError } from "../integrations/sentry.js";

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: "not_found", message: "Resource not found" } });
};

/** Central error handler. Never leaks internals on 5xx. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: { code: "validation_error", message: "Invalid input", issues: err.flatten() },
    });
    return;
  }

  // Prisma P2025: записът за update/delete не съществува (напр. изтрит доклад) → 404, не 500.
  if ((err as { name?: string; code?: string })?.name === "PrismaClientKnownRequestError" && (err as { code?: string }).code === "P2025") {
    res.status(404).json({ error: { code: "not_found", message: "Resource not found" } });
    return;
  }

  // body-parser: malformed JSON (`entity.parse.failed`), body too large
  // (`entity.too.large`), bad charset… — the client's fault, not a 500.
  const bp = err as { status?: unknown; type?: unknown };
  if (typeof bp.type === "string" && typeof bp.status === "number" && bp.status >= 400 && bp.status < 500) {
    res.status(bp.status).json({
      error: { code: bp.status === 413 ? "payload_too_large" : "bad_request", message: "Malformed request body" },
    });
    return;
  }

  if (err instanceof HttpError) {
    res
      .status(err.status)
      .json({ error: { ...(err.details ?? {}), code: err.code, message: err.message } });
    return;
  }

  logger.error({ err }, "unhandled error");
  captureError(err);
  res.status(500).json({ error: { code: "internal_error", message: "Internal server error" } });
};
