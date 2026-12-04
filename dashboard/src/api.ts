import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

/* ---------- types ---------- */
export type Status =
  | "scheduled" | "queued" | "sent" | "delivered" | "delivery_delayed"
  | "bounced" | "complained" | "failed" | "suppressed" | "canceled";

export const STATUSES: Status[] = [
  "scheduled", "queued", "sent", "delivered", "delivery_delayed",
  "bounced", "complained", "failed", "suppressed", "canceled",
];

export interface Email {
  id: string;
  from: string;
  to: string[];
  cc?: string[] | null;
  bcc?: string[] | null;
  reply_to?: string[] | string | null;
  subject: string;
  html?: string | null;
  text?: string | null;
  tags?: { name: string; value: string }[] | null;
  status: Status;
  last_event?: string | null;
  scheduled_at?: string | null;
  created_at: string;
  sent_at?: string | null;
  opened_at?: string | null;
  clicked_at?: string | null;
  error?: string | null;
  attachments?: { filename: string; content_type?: string; size?: number; inline?: boolean }[] | null;
  message_id?: string | null;
}
export interface EmailList { object: "list"; has_more: boolean; data: Email[] }
export interface EmailEvent {
  id: string; type: string; recipient?: string | null;
  data?: Record<string, any> | null; created_at: string;
}
export type Totals = Partial<Record<Status | "opened" | "clicked", number>>;
export interface Stats { days: number; totals: Totals; series: ({ day: string } & Totals)[] }
export interface Domain { name: string; emails: number; last_sent_at?: string | null }
export interface ApiKey {
  id: string; name: string; prefix: string;
  permission: "full_access" | "sending_access";
  created_at: string; last_used_at?: string | null;
}
export interface Webhook {
  id: string; endpoint: string; events: string[]; enabled: boolean; created_at: string;
  ok_24h?: number; failed_24h?: number; signing_secret?: string;
}
export interface Delivery {
  id: string; event_type: string; status: "pending" | "succeeded" | "failed";
  attempts: number; response_status?: number | null; last_error?: string | null;
  created_at: string; updated_at: string;
}
export const WEBHOOK_EVENTS = [
  "*", "email.scheduled", "email.sent", "email.delivered", "email.delivery_delayed",
  "email.bounced", "email.complained", "email.failed", "email.suppressed",
  "email.opened", "email.clicked", "email.canceled",
];

/* ---------- auth store ---------- */
const KEY = "outbox.token";
function readToken(): string {
  try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; }
}
interface AuthState { token: string; error: string | null }
let state: AuthState = { token: readToken(), error: null };
const listeners = new Set<() => void>();
function set(next: AuthState) { state = next; listeners.forEach((l) => l()); }

export function useAuth(): AuthState {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    () => state,
  );
}
export function saveToken(token: string) {
  try { localStorage.setItem(KEY, token); } catch { /* storage unavailable */ }
  set({ token, error: null });
}
export function signOut(error: string | null = null) {
  try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
  set({ token: "", error });
}

/* ---------- fetch ---------- */
export class ApiError extends Error {
  status: number; 
  constructor(message: string, status: number) { super(message); this.status = status; }
}

export async function api<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? "GET",
      signal: init.signal,
      headers: {
        Authorization: `Bearer ${state.token}`,
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError("Could not reach the Outbox API. Check your connection.", 0);
  }
  let json: any = null;
  try { json = await res.json(); } catch { /* empty body */ }
  const message: string = json?.message ?? res.statusText ?? "Request failed";
  if (res.status === 401 || res.status === 403) {
    signOut(message || "That token was rejected.");
    throw new ApiError(message, res.status);
  }
  if (!res.ok) throw new ApiError(message, res.status);
  return json as T;
}

/* ---------- data hook ---------- */
export function useApi<T>(path: string | null, pollMs = 0) {
  const [s, setS] = useState<{ data?: T; error?: string; loading: boolean; updated?: number }>({ loading: path !== null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (path === null) { setS({ loading: false }); return; }
    const ac = new AbortController();
    setS((p) => ({ ...p, error: undefined, loading: true }));
    api<T>(path, { signal: ac.signal })
      .then((data) => setS({ data, loading: false, updated: Date.now() }))
      .catch((e: Error) => { if (e.name !== "AbortError") setS((p) => ({ ...p, error: e.message, loading: false })); });
    return () => ac.abort();
  }, [path, tick]);
  useEffect(() => {
    if (!pollMs || path === null) return;
    const id = window.setInterval(() => setTick((t) => t + 1), pollMs);
    return () => window.clearInterval(id);
  }, [pollMs, path]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...s, reload };
}
