import type { CfEmailMessage, Env } from "../env";
import { ApiError, fromCloudflareError } from "../errors";
import { parseAddress } from "./address";
import { resolveAttachments } from "./attachments";
import { recordEvent, type EmailRow } from "./events";
import { parseSchedule, sendEmailSchema, type SendEmailInput } from "./schema";
import { injectTracking } from "./tracking";
import { now, toArray } from "./util";

export interface SendContext {
  apiKeyId: string | null;
  baseUrl: string | null; // public URL used for tracking links
  idempotencyKey?: string | null;
}

export function validate(body: unknown): SendEmailInput {
  const parsed = sendEmailSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const path = issue.path.join(".");
    throw new ApiError(422, "validation_error", path ? `${path}: ${issue.message}` : issue.message);
  }
  const input = parsed.data;
  const count = toArray(input.to).length + toArray(input.cc).length + toArray(input.bcc).length;
  if (count > 50) throw new ApiError(422, "validation_error", "A maximum of 50 recipients (to + cc + bcc) is allowed");
  return input;
}

const getEmail = (env: Env, id: string) => env.DB.prepare("SELECT * FROM emails WHERE id = ?").bind(id).first<EmailRow>();

/** Validate, store and either send now or schedule. Returns the Outbox email id. */
export async function createEmail(env: Env, body: unknown, ctx: SendContext): Promise<{ id: string }> {
  const input = validate(body);

  if (ctx.idempotencyKey) {
    const existing = await env.DB.prepare("SELECT id FROM emails WHERE idempotency_key = ?").bind(ctx.idempotencyKey).first<{ id: string }>();
    if (existing) return { id: existing.id };
  }

  const scheduleInput = input.scheduled_at ?? input.scheduledAt;
  let scheduledAt: string | null = null;
  if (scheduleInput) {
    scheduledAt = parseSchedule(scheduleInput);
    if (!scheduledAt) throw new ApiError(422, "validation_error", "scheduled_at must be ISO 8601 or like 'in 10 minutes'");
    if (Date.parse(scheduledAt) > Date.now() + 30 * 86_400_000)
      throw new ApiError(422, "validation_error", "scheduled_at can be at most 30 days in the future");
    if (Date.parse(scheduledAt) <= Date.now() + 30_000) scheduledAt = null; // send now
  }

  const id = crypto.randomUUID();
  const ts = now();
  const replyTo = input.reply_to ?? input.replyTo;
  const isScheduled = scheduledAt !== null;
  await env.DB.prepare(
    `INSERT INTO emails (id, api_key_id, idempotency_key, from_addr, to_addrs, cc, bcc, reply_to, subject, html, text, tags,
       attachments, payload, status, last_event, scheduled_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id, ctx.apiKeyId, ctx.idempotencyKey ?? null, input.from,
      JSON.stringify(toArray(input.to)),
      input.cc ? JSON.stringify(toArray(input.cc)) : null,
      input.bcc ? JSON.stringify(toArray(input.bcc)) : null,
      replyTo ? JSON.stringify(toArray(replyTo)) : null,
      input.subject, input.html ?? null, input.text ?? null,
      input.tags ? JSON.stringify(input.tags) : null,
      input.attachments ? JSON.stringify(input.attachments.map((a) => ({ filename: a.filename ?? null }))) : null,
      isScheduled ? JSON.stringify(input) : null,
      isScheduled ? "scheduled" : "queued",
      isScheduled ? "scheduled" : "queued",
      scheduledAt, ts,
    )
    .run();

  const row = (await getEmail(env, id))!;
  if (isScheduled) {
    await recordEvent(env, row, "email.scheduled", { data: { scheduled_at: scheduledAt } });
    return { id };
  }
  await deliver(env, row, input, ctx.baseUrl);
  return { id };
}

/** Hand an email to Cloudflare Email Service and record the result. Throws ApiError on failure. */
export async function deliver(env: Env, row: EmailRow, input: SendEmailInput, baseUrl: string | null): Promise<void> {
  try {
    const { attachments, meta } = await resolveAttachments(input.attachments);
    let html = input.html;
    const opens = env.TRACK_OPENS === "true";
    const clicks = env.TRACK_CLICKS === "true";
    if (html && baseUrl && (opens || clicks)) {
      html = await injectTracking(html, { emailId: row.id, baseUrl, adminToken: env.ADMIN_TOKEN, opens, clicks });
    }

    const replyTo = toArray(input.reply_to ?? input.replyTo);
    const message: CfEmailMessage = {
      from: parseAddress(input.from),
      to: toArray(input.to).map(parseAddress),
      subject: input.subject,
      ...(input.cc ? { cc: toArray(input.cc).map(parseAddress) } : {}),
      ...(input.bcc ? { bcc: toArray(input.bcc).map(parseAddress) } : {}),
      ...(replyTo[0] ? { replyTo: parseAddress(replyTo[0]) } : {}),
      ...(html !== undefined ? { html } : {}),
      ...(input.text !== undefined ? { text: input.text } : {}),
      ...(attachments.length ? { attachments } : {}),
      ...(input.headers ? { headers: input.headers } : {}),
    };

    const result = await env.EMAIL.send(message);
    await env.DB.prepare("UPDATE emails SET message_id = ?, sent_at = ?, payload = NULL, attachments = ? WHERE id = ?")
      .bind(result.messageId, now(), meta.length ? JSON.stringify(meta) : null, row.id)
      .run();
    await recordEvent(env, { ...row, message_id: result.messageId }, "email.sent");
  } catch (e) {
    const err = e instanceof ApiError ? e : fromCloudflareError(e);
    await env.DB.prepare("UPDATE emails SET error = ?, payload = NULL WHERE id = ?").bind(`${err.name}: ${err.message}`, row.id).run();
    await recordEvent(env, row, "email.failed", { data: { failed: { reason: err.message } } });
    throw err;
  }
}

/** Cron: send scheduled emails that are due. */
export async function sendDueEmails(env: Env): Promise<number> {
  const { results } = await env.DB.prepare(
    "SELECT * FROM emails WHERE status = 'scheduled' AND scheduled_at <= ? ORDER BY scheduled_at LIMIT 100",
  )
    .bind(now())
    .all<EmailRow>();
  let sent = 0;
  for (const row of results) {
    // Claim the row so overlapping cron runs don't double-send.
    const claim = await env.DB.prepare("UPDATE emails SET status = 'queued', last_event = 'queued' WHERE id = ? AND status = 'scheduled'").bind(row.id).run();
    if (!claim.meta.changes || !row.payload) continue;
    try {
      await deliver(env, row, JSON.parse(row.payload) as SendEmailInput, env.PUBLIC_URL || null);
      sent++;
    } catch (e) {
      console.error("scheduled send failed", row.id, e);
    }
  }
  return sent;
}
