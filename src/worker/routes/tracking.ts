import { Hono } from "hono";
import type { AppEnv } from "../env";
import { recordEvent, type EmailRow } from "../lib/events";
import { signLink } from "../lib/tracking";
import { safeEqual } from "../lib/util";

export const tracking = new Hono<AppEnv>();

const GIF = Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), (ch) => ch.charCodeAt(0));

const getEmail = (c: { env: AppEnv["Bindings"] }, id: string) =>
  c.env.DB.prepare("SELECT * FROM emails WHERE id = ?").bind(id).first<EmailRow>();

tracking.get("/o/:id", async (c) => {
  const id = c.req.param("id");
  c.executionCtx.waitUntil(
    (async () => {
      const email = await getEmail(c, id);
      if (email) await recordEvent(c.env, email, "email.opened", { data: { open: { userAgent: c.req.header("user-agent") ?? null } } });
    })(),
  );
  return new Response(GIF, { headers: { "content-type": "image/gif", "cache-control": "no-store, max-age=0" } });
});

tracking.get("/c/:id", async (c) => {
  const id = c.req.param("id");
  const url = c.req.query("u") ?? "";
  const sig = c.req.query("s") ?? "";
  if (!/^https?:\/\//.test(url) || !safeEqual(sig, await signLink(c.env.ADMIN_TOKEN, id, url))) return c.text("Invalid link", 400);
  c.executionCtx.waitUntil(
    (async () => {
      const email = await getEmail(c, id);
      if (email)
        await recordEvent(c.env, email, "email.clicked", {
          data: { click: { link: url, userAgent: c.req.header("user-agent") ?? null, timestamp: new Date().toISOString() } },
        });
    })(),
  );
  return c.redirect(url, 302);
});
