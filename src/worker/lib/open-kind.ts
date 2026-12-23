/* Whether a tracking pixel was fetched by a person or by software. Pure, so the rules can be tested. */

/** Image proxies and security scanners that fetch the pixel without a human (FEATURE_PLAN §4.6). */
const MACHINE_UA =
  /YahooMailProxy|Yahoo!? ?Slurp|Outlook-iOS-Android|Microsoft Office Protocol Discovery|BingPreview|Barracuda|Mimecast|Proofpoint|Symantec|MessageLabs|Forcepoint|Cisco ?IronPort|ZScaler|Trend ?Micro|bot\b|crawler|spider|HeadlessChrome|python-requests|curl\//i;
/** Apple Mail Privacy Protection prefetches with a bare "Mozilla/5.0" user agent. */
const APPLE_MPP = /^Mozilla\/5\.0$/;
/** Gmail loads every image through this proxy, when a person opens the email and sometimes on arrival too. */
const GOOGLE_PROXY = /GoogleImageProxy|ggpht\.com/i;

const MACHINE_WINDOW_MS = 10_000;
/** A Google fetch this soon after the email arrived is taken for the arrival scan, later ones for a person. */
export const GOOGLE_PREFETCH_MS = 60_000;

export const isGoogleProxy = (ua: string | null | undefined): boolean => GOOGLE_PROXY.test(ua ?? "");

export interface OpenTiming {
  sentAt: string;
  /** When the delivery event says it arrived; null if none has come in yet. */
  deliveredAt?: string | null;
  /** The provider reported a delay, so the send time says nothing about when it arrived. */
  delayed?: boolean;
}

export function isMachineOpen(ua: string | null | undefined, t: OpenTiming, at = Date.now()): boolean {
  const agent = (ua ?? "").trim();
  if (!agent || MACHINE_UA.test(agent) || APPLE_MPP.test(agent)) return true;
  if (isGoogleProxy(agent)) {
    // Delayed with no delivery event yet: it has only just arrived, so this is the scan.
    if (!t.deliveredAt && t.delayed) return true;
    const arrived = Date.parse(t.deliveredAt ?? t.sentAt);
    return !Number.isFinite(arrived) || at - arrived < GOOGLE_PREFETCH_MS;
  }
  const sent = Date.parse(t.sentAt);
  return Number.isFinite(sent) && at - sent < MACHINE_WINDOW_MS;
}
