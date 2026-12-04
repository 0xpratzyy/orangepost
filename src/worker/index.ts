import { Hono } from "hono";
import { cors } from "hono/cors";
import { auth, requireFullAccess } from "./auth";
import { handleEmailEventBatch, type CfEmailEvent } from "./consumers/events";
import { handleWebhookBatch } from "./consumers/webhooks";
import type { AppEnv, Env, WebhookJob } from "./env";
import { ApiError, errorResponse } from "./errors";
import { sendDueEmails } from "./lib/send";
import { apiKeys } from "./routes/api-keys";
import { emails } from "./routes/emails";
import { domains, stats } from "./routes/stats";
import { tracking } from "./routes/tracking";
import { webhooks } from "./routes/webhooks";

const app = new Hono<AppEnv>();

app.use("*", cors({ origin: "*", allowHeaders: ["Authorization", "Content-Type", "Idempotency-Key"], allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"] }));

app.get("/health", (c) => c.json({ ok: true, name: "outbox" }));
app.route("/t", tracking);

app.use("/emails/*", auth);
app.use("/emails", auth);
// Sending-only keys may POST emails; everything else needs full access.
app.use("/emails/*", async (c, next) => (c.req.method === "POST" && /^\/emails(\/batch)?$/.test(c.req.path) ? next() : requireFullAccess(c, next)));
app.use("/emails", async (c, next) => (c.req.method === "POST" ? next() : requireFullAccess(c, next)));
for (const p of ["/api-keys", "/webhooks", "/stats", "/domains"]) {
  app.use(p, auth, requireFullAccess);
  app.use(`${p}/*`, auth, requireFullAccess);
}

app.route("/emails", emails);
app.route("/api-keys", apiKeys);
app.route("/webhooks", webhooks);
app.route("/stats", stats);
app.route("/domains", domains);

app.notFound((c) => errorResponse(c, new ApiError(404, "not_found", "Route not found")));
app.onError((err, c) => {
  if (err instanceof ApiError) return errorResponse(c, err);
  console.error(err);
  return errorResponse(c, new ApiError(500, "application_error", "Internal server error"));
});

export default {
  fetch: app.fetch,

  async queue(batch: MessageBatch<unknown>, env: Env) {
    if (batch.queue.startsWith("outbox-webhooks")) return handleWebhookBatch(batch as MessageBatch<WebhookJob>, env);
    return handleEmailEventBatch(batch as MessageBatch<CfEmailEvent>, env);
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(sendDueEmails(env).then((n) => n && console.log(`sent ${n} scheduled emails`)));
  },
} satisfies ExportedHandler<Env>;
