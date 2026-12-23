import type { Env } from "../env";
import { domainOf } from "./address";

/**
 * Open and click tracking for a sender. First match wins, separately for opens and clicks:
 *   1. the domain's own switch (domains.open_tracking / click_tracking, set on its page), when not NULL
 *   2. Settings > General > Tracking (settings.track_opens / track_clicks: "1" or "0")
 *   3. the TRACK_OPENS / TRACK_CLICKS vars
 */
export interface TrackingFlags { opens: boolean; clicks: boolean }
export interface TrackingRow { set_opens: string | null; set_clicks: string | null; dom_opens: number | null; dom_clicks: number | null }

type TrackingVars = Pick<Env, "TRACK_OPENS" | "TRACK_CLICKS">;

const pick = (domain: number | null | undefined, setting: string | null | undefined, envVar: string | undefined): boolean =>
  domain != null ? domain === 1 : setting ? setting === "1" : envVar === "true";

export function resolveTracking(env: TrackingVars, r?: Partial<TrackingRow> | null): TrackingFlags {
  return { opens: pick(r?.dom_opens, r?.set_opens, env.TRACK_OPENS), clicks: pick(r?.dom_clicks, r?.set_clicks, env.TRACK_CLICKS) };
}

/** One query, because it runs for every email. A failed read falls back to the vars. */
export async function effectiveTracking(env: Env, from: string | null | undefined): Promise<TrackingFlags> {
  try {
    const row = await env.DB.prepare(
      `SELECT (SELECT value FROM settings WHERE key = 'track_opens') AS set_opens,
              (SELECT value FROM settings WHERE key = 'track_clicks') AS set_clicks,
              (SELECT open_tracking FROM domains WHERE name = ?1) AS dom_opens,
              (SELECT click_tracking FROM domains WHERE name = ?1) AS dom_clicks`,
    )
      .bind(from ? domainOf(from) : "")
      .first<TrackingRow>();
    return resolveTracking(env, row);
  } catch {
    return resolveTracking(env);
  }
}
