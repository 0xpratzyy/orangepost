import { createMiddleware } from "hono/factory";
import type { AppEnv, Permission } from "./env";
import { ApiError, errorResponse } from "./errors";
import { now, safeEqual, sha256Hex } from "./lib/util";

/** Bearer auth: either ADMIN_TOKEN (dashboard) or an `ob_...` API key. */
export const auth = createMiddleware<AppEnv>(async (c, next) => {
  const header = c.req.header("Authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "").trim();
  if (!token) return errorResponse(c, new ApiError(401, "missing_api_key", "Missing API key in the authorization header"));

  if (c.env.ADMIN_TOKEN && safeEqual(token, c.env.ADMIN_TOKEN)) {
    c.set("auth", { apiKeyId: null, permission: "full_access" });
    return next();
  }

  const row = await c.env.DB.prepare("SELECT id, permission FROM api_keys WHERE key_hash = ?")
    .bind(await sha256Hex(token))
    .first<{ id: string; permission: Permission }>();
  if (!row) return errorResponse(c, new ApiError(403, "invalid_api_key", "API key is invalid"));

  c.executionCtx.waitUntil(c.env.DB.prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").bind(now(), row.id).run());
  c.set("auth", { apiKeyId: row.id, permission: row.permission });
  return next();
});

export const requireFullAccess = createMiddleware<AppEnv>(async (c, next) => {
  if (c.get("auth").permission !== "full_access")
    return errorResponse(c, new ApiError(401, "restricted_api_key", "This API key is restricted to only send emails"));
  return next();
});
