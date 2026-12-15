import { timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import { env } from "../env.js";

/** Constant-time check of the service-to-service secret (avoids timing side-channels). */
export function internalSecretOk(provided: unknown): boolean {
  if (typeof provided !== "string") return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(env.INTERNAL_API_SECRET);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * A request that came through the public reverse proxy (nginx sets
 * X-Forwarded-For). Service-to-service calls from realtime go straight to the
 * API on the internal network and never carry it — so an internal route seen
 * with it was reached from the internet and is refused, even with the secret.
 */
export function viaPublicProxy(req: Request): boolean {
  return req.headers["x-forwarded-for"] !== undefined;
}

/** Internal calls with a valid secret are not counted by the per-IP limiter:
 *  they all come from the one realtime container. */
export function isTrustedInternalCall(req: Request): boolean {
  return (
    req.path.startsWith("/api/progression/internal/") &&
    !viaPublicProxy(req) &&
    internalSecretOk(req.headers["x-internal-secret"])
  );
}
