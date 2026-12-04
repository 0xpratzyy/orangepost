import type { Env } from "../env";
import { recordEvent, type EmailRow, type EventType } from "../lib/events";

/** Cloudflare Email Sending event (delivered via a Queues event subscription). */
export interface CfEmailEvent {
  type: string; // cf.email.sending.message.delivered, ...
  source?: { domain?: string };
  payload: {
    eventId: string;
    messageId: string;
    recipient?: string;
    delivery?: { status?: string; smtpResponse?: string; smtpStatusCode?: string; provider?: string; deliveryTimeMs?: number };
    bounce?: { type?: "hard" | "soft"; classification?: string; reason?: string };
    failure?: { reason?: string };
    rejection?: { reason?: string; party?: string; detail?: string };
    complaint?: { type?: string };
  };
  metadata?: { eventTimestamp?: string };
}

function mapEvent(ev: CfEmailEvent): { type: EventType; data: Record<string, unknown> } | null {
  const p = ev.payload;
  const delivery = p.delivery ? { delivery: p.delivery } : {};
  switch (ev.type.replace("cf.email.sending.message.", "")) {
    case "delivered":
      return { type: "email.delivered", data: delivery };
    case "deferred":
      return { type: "email.delivery_delayed", data: { ...delivery, bounce: p.bounce } };
    case "bounced":
      return {
        type: "email.bounced",
        data: { ...delivery, bounce: { type: p.bounce?.type === "hard" ? "Permanent" : "Transient", subType: p.bounce?.classification, message: p.bounce?.reason } },
      };
    case "complained":
      return { type: "email.complained", data: { complaint: p.complaint } };
    case "failed":
      return { type: "email.failed", data: { failed: { reason: p.failure?.reason } } };
    case "rejected":
      return p.rejection?.reason === "suppressed"
        ? { type: "email.suppressed", data: { suppressed: p.rejection } }
        : { type: "email.failed", data: { failed: { reason: p.rejection?.detail ?? p.rejection?.reason }, rejection: p.rejection } };
    default:
      return null;
  }
}

export async function handleEmailEventBatch(batch: MessageBatch<CfEmailEvent>, env: Env) {
  for (const msg of batch.messages) {
    try {
      const ev = msg.body;
      const mapped = ev?.payload?.messageId ? mapEvent(ev) : null;
      if (!mapped) {
        msg.ack();
        continue;
      }
      const email = await env.DB.prepare("SELECT * FROM emails WHERE message_id = ?").bind(ev.payload.messageId).first<EmailRow>();
      if (!email) {
        // Sent outside Outbox, or the send row isn't committed yet: retry a few times, then drop.
        if (msg.attempts < 3) msg.retry({ delaySeconds: 30 });
        else msg.ack();
        continue;
      }
      await recordEvent(env, email, mapped.type, {
        eventId: ev.payload.eventId,
        recipient: ev.payload.recipient,
        data: mapped.data,
        at: ev.metadata?.eventTimestamp,
      });
      msg.ack();
    } catch (e) {
      console.error("event processing failed", e);
      msg.retry();
    }
  }
}
