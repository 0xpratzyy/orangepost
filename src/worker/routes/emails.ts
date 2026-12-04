import { Hono } from "hono";
import type { AppEnv } from "../env";
import { ApiError } from "../errors";
import { recordEvent, type EmailRow } from "../lib/events";
import { parseSchedule } from "../lib/schema";
import { createEmail } from "../lib/send";
import { serializeEmail } from "../lib/serialize";
import { json } from "../lib/util";

export const emails = new Hono<AppEnv>();

const baseUrl = (env: AppEnv["Bindings"], reqUrl: string) => env.PUBLIC_URL || new URL(reqUrl).origin;

const readJson = async (req: Request) => {
  try {
    return await req.json();
  } catch {
    throw new ApiError(422, "validation_error", "Request body must be valid JSON");
  }
};

emails.post("/", async (c) => {
  const body = await readJson(c.req.raw);
  const result = await createEmail(c.env, body, {
    apiKeyId: c.get("auth").apiKeyId,
    baseUrl: baseUrl(c.env, c.req.url),
    idempotencyKey: c.req.header("Idempotency-Key"),
  });
  return c.json(result);
});

emails.post("/batch", async (c) => {
  const body = await readJson(c.req.raw);
  if (!Array.isArray(body) || body.length === 0 || body.length > 100)
    throw new ApiError(422, "validation_error", "Body must be an array of 1 to 100 emails");
  const key = c.req.header("Idempotency-Key");
  const data: { id: string }[] = [];
  for (const [i, item] of body.entries()) {
    if (item && typeof item === "object" && ("attachments" in item || "scheduled_at" in item || "scheduledAt" in item))
      throw new ApiError(422, "validation_error", `[${i}]: attachments and scheduled_at are not supported in batch sends`);
    data.push(
      await createEmail(c.env, item, {
        apiKeyId: c.get("auth").apiKeyId,
        baseUrl: baseUrl(c.env, c.req.url),
        idempotencyKey: key ? `${key}:${i}` : null,
      }),
    );
  }
  return c.json({ data });
});

// GET /emails?limit=20&after=<id>&before=<id>&status=delivered&q=search
emails.get("/", async (c) => {
  const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 20) || 20, 1), 100);
  const after = c.req.query("after");
  const before = c.req.query("before");
  const status = c.req.query("status");
  const q = c.req.query("q");

  const where: string[] = [];
  const args: unknown[] = [];
  if (after) {
    where.push("(created_at, id) < (SELECT created_at, id FROM emails WHERE id = ?)");
    args.push(after);
  }
  if (before) {
    where.push("(created_at, id) > (SELECT created_at, id FROM emails WHERE id = ?)");
    args.push(before);
  }
  if (status) {
    where.push("status = ?");
    args.push(status);
  }
  if (q) {
    where.push("(subject LIKE ? OR to_addrs LIKE ? OR from_addr LIKE ? OR id = ?)");
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, q);
  }
  const sql = `SELECT * FROM emails ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY created_at ${before ? "ASC" : "DESC"}, id ${before ? "ASC" : "DESC"} LIMIT ?`;
  const { results } = await c.env.DB.prepare(sql).bind(...args, limit + 1).all<EmailRow>();
  const has_more = results.length > limit;
  const page = results.slice(0, limit);
  if (before) page.reverse();
  return c.json({ object: "list", has_more, data: page.map(serializeEmail) });
});

emails.get("/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM emails WHERE id = ?").bind(c.req.param("id")).first<EmailRow>();
  if (!row) throw new ApiError(404, "not_found", "Email not found");
  return c.json(serializeEmail(row));
});

emails.get("/:id/events", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT id, type, recipient, data, created_at FROM email_events WHERE email_id = ? ORDER BY created_at ASC",
  )
    .bind(c.req.param("id"))
    .all<{ id: string; type: string; recipient: string | null; data: string; created_at: string }>();
  return c.json({ object: "list", data: results.map((r) => ({ ...r, data: json(r.data, {}) })) });
});

// Reschedule a scheduled email.
emails.patch("/:id", async (c) => {
  const body = (await readJson(c.req.raw)) as { scheduled_at?: string };
  const at = body.scheduled_at ? parseSchedule(body.scheduled_at) : null;
  if (!at || Date.parse(at) <= Date.now()) throw new ApiError(422, "validation_error", "scheduled_at must be a future date");
  const res = await c.env.DB.prepare("UPDATE emails SET scheduled_at = ? WHERE id = ? AND status = 'scheduled'").bind(at, c.req.param("id")).run();
  if (!res.meta.changes) throw new ApiError(422, "validation_error", "Only scheduled emails can be updated");
  return c.json({ object: "email", id: c.req.param("id") });
});

emails.post("/:id/cancel", async (c) => {
  const id = c.req.param("id");
  const res = await c.env.DB.prepare("UPDATE emails SET payload = NULL WHERE id = ? AND status = 'scheduled'").bind(id).run();
  if (!res.meta.changes) throw new ApiError(422, "validation_error", "Only scheduled emails can be canceled");
  const row = (await c.env.DB.prepare("SELECT * FROM emails WHERE id = ?").bind(id).first<EmailRow>())!;
  await recordEvent(c.env, row, "email.canceled");
  return c.json({ object: "email", id });
});
