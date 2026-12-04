import type { Env, WebhookJob } from "../env";
import { signWebhook } from "../lib/webhook-sign";
import { now } from "../lib/util";

const BACKOFF = [10, 30, 120, 600, 1800, 3600, 7200, 14400]; // seconds

/** Delivers one queued webhook. Retries with backoff on non-2xx/network errors. */
export async function handleWebhookBatch(batch: MessageBatch<WebhookJob>, env: Env) {
  for (const msg of batch.messages) {
    const d = await env.DB.prepare(
      `SELECT d.id, d.payload, d.status, w.endpoint, w.secret, w.enabled
         FROM webhook_deliveries d JOIN webhooks w ON w.id = d.webhook_id WHERE d.id = ?`,
    )
      .bind(msg.body.deliveryId)
      .first<{ id: string; payload: string; status: string; endpoint: string; secret: string; enabled: number }>();
    if (!d || d.status === "succeeded" || !d.enabled) {
      msg.ack();
      continue;
    }

    const ts = Math.floor(Date.now() / 1000);
    let status: number | null = null;
    let error: string | null = null;
    try {
      const res = await fetch(d.endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": "Outbox-Webhooks/1.0",
          "svix-id": d.id,
          "svix-timestamp": String(ts),
          "svix-signature": await signWebhook(d.secret, d.id, ts, d.payload),
          "webhook-id": d.id,
          "webhook-timestamp": String(ts),
        },
        body: d.payload,
        signal: AbortSignal.timeout(15_000),
      });
      status = res.status;
      if (!res.ok) error = `HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }

    const finalAttempt = msg.attempts >= BACKOFF.length;
    const newStatus = error ? (finalAttempt ? "failed" : "pending") : "succeeded";
    await env.DB.prepare(
      "UPDATE webhook_deliveries SET status = ?, attempts = attempts + 1, response_status = ?, last_error = ?, updated_at = ? WHERE id = ?",
    )
      .bind(newStatus, status, error, now(), d.id)
      .run();

    if (error && !finalAttempt) msg.retry({ delaySeconds: BACKOFF[msg.attempts - 1] ?? 3600 });
    else msg.ack();
  }
}
