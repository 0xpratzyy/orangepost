import { Hono } from "hono";
import type { AppEnv } from "../env";

export const stats = new Hono<AppEnv>();

// GET /stats?days=14 — daily counts by event type, plus totals. Outbox extension (not in Resend).
stats.get("/", async (c) => {
  const days = Math.min(Math.max(Number(c.req.query("days") ?? 14) || 14, 1), 90);
  const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const { results } = await c.env.DB.prepare(
    `SELECT substr(created_at, 1, 10) AS day, type, COUNT(*) AS n
       FROM email_events WHERE created_at >= ? GROUP BY day, type ORDER BY day`,
  )
    .bind(since)
    .all<{ day: string; type: string; n: number }>();

  const series: Record<string, Record<string, number>> = {};
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.parse(since) + i * 86_400_000).toISOString().slice(0, 10);
    series[d] = {};
  }
  const totals: Record<string, number> = {};
  for (const r of results) {
    const key = r.type.replace("email.", "");
    (series[r.day] ??= {})[key] = r.n;
    totals[key] = (totals[key] ?? 0) + r.n;
  }
  return c.json({
    days,
    totals,
    series: Object.entries(series).map(([day, counts]) => ({ day, ...counts })),
  });
});

// GET /domains — sending domains seen in sent mail, with volume. Outbox extension.
export const domains = new Hono<AppEnv>();
domains.get("/", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT lower(substr(from_addr, instr(from_addr, '@') + 1)) AS raw, COUNT(*) AS emails, MAX(created_at) AS last_sent_at
       FROM emails GROUP BY raw ORDER BY emails DESC`,
  ).all<{ raw: string; emails: number; last_sent_at: string }>();
  const merged = new Map<string, { name: string; emails: number; last_sent_at: string }>();
  for (const r of results) {
    const name = r.raw.replace(/[>\s].*$/, "");
    const cur = merged.get(name);
    if (cur) {
      cur.emails += r.emails;
      if (r.last_sent_at > cur.last_sent_at) cur.last_sent_at = r.last_sent_at;
    } else merged.set(name, { name, emails: r.emails, last_sent_at: r.last_sent_at });
  }
  return c.json({ object: "list", data: [...merged.values()] });
});
