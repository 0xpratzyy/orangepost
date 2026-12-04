import { base64Url, hmac } from "./util";

const trackingKey = (adminToken: string) => hmac(adminToken, "outbox-tracking-v1");

export async function signLink(adminToken: string, emailId: string, url: string): Promise<string> {
  const key = await trackingKey(adminToken);
  return base64Url(await hmac(key, `${emailId}\n${url}`)).slice(0, 22);
}

/** Rewrite http(s) links for click tracking and append an open-tracking pixel. */
export async function injectTracking(
  html: string,
  opts: { emailId: string; baseUrl: string; adminToken: string; opens: boolean; clicks: boolean },
): Promise<string> {
  let out = html;
  const base = opts.baseUrl.replace(/\/$/, "");

  if (opts.clicks) {
    const matches = [...out.matchAll(/href\s*=\s*(["'])(https?:\/\/[^"']+)\1/gi)];
    const replacements = new Map<string, string>();
    for (const m of matches) {
      const raw = m[2]!;
      if (replacements.has(raw)) continue;
      const url = raw.replace(/&amp;/g, "&");
      const sig = await signLink(opts.adminToken, opts.emailId, url);
      replacements.set(raw, `${base}/t/c/${opts.emailId}?u=${encodeURIComponent(url)}&amp;s=${sig}`);
    }
    out = out.replace(/href\s*=\s*(["'])(https?:\/\/[^"']+)\1/gi, (full, q: string, raw: string) =>
      replacements.has(raw) ? `href=${q}${replacements.get(raw)}${q}` : full,
    );
  }

  if (opts.opens) {
    const pixel = `<img src="${base}/t/o/${opts.emailId}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0" />`;
    out = /<\/body>/i.test(out) ? out.replace(/<\/body>/i, `${pixel}</body>`) : out + pixel;
  }
  return out;
}
