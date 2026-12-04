import type { Env } from "../env";
import { now, json } from "./util";

export type EventType =
  | "email.scheduled"
  | "email.sent"
  | "email.delivered"
  | "email.delivery_delayed"
  | "email.bounced"
  | "email.complained"
  | "email.failed"
  | "email.suppressed"
  | "email.opened"
  | "email.clicked"
  | "email.canceled";

export const EVENT_TYPES: EventType[] = [
  "email.scheduled", "email.sent", "email.delivered", "email.delivery_delayed", "email.bounced",
  "email.complained", "email.failed", "email.suppressed", "email.opened", "email.clicked", "email.canceled",
];

export interface EmailRow {
  id: string;
  message_id: string | null;
  api_key_id: string | null;
  from_addr: string;
  to_addrs: string;
  cc: string | null;
  bcc: string | null;
  reply_to: string | null;
  subject: string;
  html: string | null;
  text: string | null;
  tags: string | null;
  attachments: string | null;
  payload: string | null;
  status: string;
  last_event: string;
  opened_at: string | null;
  clicked_at: string | null;
  error: string | null;
  scheduled_at: string | null;
  sent_at: string | null;
  created_at: string;
}

/** Events that change an email's delivery status (opens/clicks don't). */
const STATUS_FOR: Partial<Record<EventType, string>> = {
  "email.scheduled": "scheduled",
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.delivery_delayed": "delivery_delayed",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.failed": "failed",
  "email.suppressed": "suppressed",
  "email.canceled": "canceled",
};

/**
 * Record an event for an email, update its status, and fan out to webhooks.
 * Idempotent on `eventId` so queue replays don't duplicate events or webhooks.
 */
export async function recordEvent(
  env: Env,
  email: EmailRow,
  type: EventType,
  opts: { eventId?: string; recipient?: string; data?: Record<string, unknown>; at?: string } = {},
): Promise<boolean> {
  const at = opts.at ?? now();
  const id = opts.eventId ?? crypto.randomUUID();
  const ins = await env.DB.prepare(
    "INSERT OR IGNORE INTO email_events (id, email_id, type, recipient, data, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(id, email.id, type, opts.recipient ?? null, JSON.stringify(opts.data ?? {}), at)
    .run();
  if (!ins.meta.changes) return false; // duplicate

  const status = STATUS_FOR[type];
  const shortType = type.replace("email.", "");
  if (status) {
    await env.DB.prepare("UPDATE emails SET status = ?, last_event = ? WHERE id = ?").bind(status, shortType, email.id).run();
  } else if (type === "email.opened") {
    await env.DB.prepare("UPDATE emails SET last_event = 'opened', opened_at = COALESCE(opened_at, ?) WHERE id = ?").bind(at, email.id).run();
  } else if (type === "email.clicked") {
    await env.DB.prepare("UPDATE emails SET last_event = 'clicked', clicked_at = COALESCE(clicked_at, ?) WHERE id = ?").bind(at, email.id).run();
  }

  await fanOut(env, type, webhookPayload(email, type, at, opts.data ?? {}));
  return true;
}

/** Resend-compatible webhook payload. */
export function webhookPayload(email: EmailRow, type: EventType, at: string, extra: Record<string, unknown>) {
  return {
    type,
    created_at: at,
    data: {
      email_id: email.id,
      created_at: email.created_at,
      from: email.from_addr,
      to: json<string[]>(email.to_addrs, []),
      subject: email.subject,
      tags: Object.fromEntries(json<{ name: string; value: string }[]>(email.tags, []).map((t) => [t.name, t.value])),
      ...extra,
    },
  };
}

async function fanOut(env: Env, type: EventType, payload: unknown) {
  const { results } = await env.DB.prepare("SELECT id, events FROM webhooks WHERE enabled = 1").all<{ id: string; events: string }>();
  const targets = results.filter((w) => {
    const events = json<string[]>(w.events, []);
    return events.includes("*") || events.includes(type);
  });
  if (!targets.length) return;

  const body = JSON.stringify(payload);
  const ts = now();
  const jobs = targets.map((w) => ({ deliveryId: crypto.randomUUID(), webhookId: w.id }));
  await env.DB.batch(
    jobs.map((j) =>
      env.DB.prepare(
        "INSERT INTO webhook_deliveries (id, webhook_id, event_type, payload, status, attempts, created_at, updated_at) VALUES (?, ?, ?, ?, 'pending', 0, ?, ?)",
      ).bind(j.deliveryId, j.webhookId, type, body, ts, ts),
    ),
  );
  await env.WEBHOOK_QUEUE.sendBatch(jobs.map((j) => ({ body: { deliveryId: j.deliveryId } })));
}
