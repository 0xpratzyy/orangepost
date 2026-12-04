import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError } from "../errors";
import { EVENT_TYPES, type EventType } from "../lib/events";
import { newWebhookSecret } from "../lib/webhook-sign";
import { json, now } from "../lib/util";

export const webhooks = new Hono<AppEnv>();

const schema = z.object({
  endpoint: z.string().url().refine((u) => u.startsWith("https://") || u.startsWith("http://localhost"), "endpoint must use https"),
  events: z.array(z.union([z.literal("*"), z.enum(EVENT_TYPES as [EventType, ...EventType[]])])).min(1).default(["*"]),
  enabled: z.boolean().optional(),
});

type WebhookRow = { id: string; endpoint: string; events: string; secret: string; enabled: number; created_at: string };
const serialize = (w: WebhookRow, withSecret = false) => ({
  object: "webhook",
  id: w.id,
  endpoint: w.endpoint,
  events: json<string[]>(w.events, []),
  enabled: !!w.enabled,
  created_at: w.created_at,
  ...(withSecret ? { signing_secret: w.secret } : {}),
});

webhooks.post("/", async (c) => {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new ApiError(422, "validation_error", parsed.error.issues[0]!.message);
  const row: WebhookRow = {
    id: crypto.randomUUID(),
    endpoint: parsed.data.endpoint,
    events: JSON.stringify(parsed.data.events),
    secret: newWebhookSecret(),
    enabled: parsed.data.enabled === false ? 0 : 1,
    created_at: now(),
  };
  await c.env.DB.prepare("INSERT INTO webhooks (id, endpoint, events, secret, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(row.id, row.endpoint, row.events, row.secret, row.enabled, row.created_at)
    .run();
  return c.json(serialize(row, true), 201);
});

webhooks.get("/", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT w.*,
       (SELECT COUNT(*) FROM webhook_deliveries d WHERE d.webhook_id = w.id AND d.status = 'succeeded' AND d.created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')) AS ok_24h,
       (SELECT COUNT(*) FROM webhook_deliveries d WHERE d.webhook_id = w.id AND d.status = 'failed' AND d.created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')) AS failed_24h
     FROM webhooks w ORDER BY created_at DESC`,
  ).all<WebhookRow & { ok_24h: number; failed_24h: number }>();
  return c.json({ object: "list", data: results.map((w) => ({ ...serialize(w), ok_24h: w.ok_24h, failed_24h: w.failed_24h })) });
});

webhooks.get("/:id", async (c) => {
  const w = await c.env.DB.prepare("SELECT * FROM webhooks WHERE id = ?").bind(c.req.param("id")).first<WebhookRow>();
  if (!w) throw new ApiError(404, "not_found", "Webhook not found");
  return c.json(serialize(w, true));
});

webhooks.patch("/:id", async (c) => {
  const parsed = schema.partial().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new ApiError(422, "validation_error", parsed.error.issues[0]!.message);
  const w = await c.env.DB.prepare("SELECT * FROM webhooks WHERE id = ?").bind(c.req.param("id")).first<WebhookRow>();
  if (!w) throw new ApiError(404, "not_found", "Webhook not found");
  const next = {
    ...w,
    endpoint: parsed.data.endpoint ?? w.endpoint,
    events: parsed.data.events ? JSON.stringify(parsed.data.events) : w.events,
    enabled: parsed.data.enabled === undefined ? w.enabled : parsed.data.enabled ? 1 : 0,
  };
  await c.env.DB.prepare("UPDATE webhooks SET endpoint = ?, events = ?, enabled = ? WHERE id = ?")
    .bind(next.endpoint, next.events, next.enabled, w.id)
    .run();
  return c.json(serialize(next));
});

webhooks.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const res = await c.env.DB.prepare("DELETE FROM webhooks WHERE id = ?").bind(id).run();
  if (!res.meta.changes) throw new ApiError(404, "not_found", "Webhook not found");
  await c.env.DB.prepare("DELETE FROM webhook_deliveries WHERE webhook_id = ?").bind(id).run();
  return c.json({ object: "webhook", id, deleted: true });
});

webhooks.get("/:id/deliveries", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, event_type, status, attempts, response_status, last_error, created_at, updated_at
       FROM webhook_deliveries WHERE webhook_id = ? ORDER BY created_at DESC LIMIT 50`,
  )
    .bind(c.req.param("id"))
    .all();
  return c.json({ object: "list", data: results });
});
