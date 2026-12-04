import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError } from "../errors";
import { now, randomToken, sha256Hex } from "../lib/util";

export const apiKeys = new Hono<AppEnv>();

const createSchema = z.object({
  name: z.string().min(1).max(50),
  permission: z.enum(["full_access", "sending_access"]).default("full_access"),
});

apiKeys.post("/", async (c) => {
  const parsed = createSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new ApiError(422, "validation_error", parsed.error.issues[0]!.message);
  const id = crypto.randomUUID();
  const token = `ob_${randomToken(24)}`;
  await c.env.DB.prepare("INSERT INTO api_keys (id, name, prefix, key_hash, permission, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, parsed.data.name, token.slice(0, 10), await sha256Hex(token), parsed.data.permission, now())
    .run();
  return c.json({ id, token }, 201);
});

apiKeys.get("/", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT id, name, prefix, permission, created_at, last_used_at FROM api_keys ORDER BY created_at DESC",
  ).all();
  return c.json({ object: "list", data: results });
});

apiKeys.delete("/:id", async (c) => {
  const res = await c.env.DB.prepare("DELETE FROM api_keys WHERE id = ?").bind(c.req.param("id")).run();
  if (!res.meta.changes) throw new ApiError(404, "not_found", "API key not found");
  return c.json({ object: "api_key", id: c.req.param("id"), deleted: true });
});
