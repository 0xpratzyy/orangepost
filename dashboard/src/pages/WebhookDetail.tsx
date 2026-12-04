import { useEffect, useState } from "react";
import { ArrowLeft, Eye, EyeSlash } from "@phosphor-icons/react";
import { api, useApi, type Delivery, type Webhook } from "../api";
import { abs } from "../format";
import { href, navigate } from "../router";
import { ConfirmButton, CopyButton, ErrorLine, Field, RowsSkeleton, Skeleton, Time, Toggle, stagger } from "../ui";
import { EventPicker } from "./Webhooks";

const tone = (s: Delivery["status"]) => (s === "succeeded" ? "var(--accent)" : s === "failed" ? "var(--danger)" : "var(--faint)");

export function WebhookDetail({ id }: { id: string }) {
  const base = `/webhooks/${encodeURIComponent(id)}`;
  const hook = useApi<Webhook>(base);
  const deliveries = useApi<{ data: Delivery[] }>(`${base}/deliveries`);
  const w = hook.data;

  const [endpoint, setEndpoint] = useState("");
  const [events, setEvents] = useState<string[]>([]);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const [saved, setSaved] = useState(false);

  useEffect(() => { if (w) { setEndpoint(w.endpoint); setEvents(w.events); } }, [w?.endpoint, w?.events?.join(",")]);

  const dirty = !!w && (endpoint !== w.endpoint || events.join(",") !== w.events.join(","));

  async function patch(body: Partial<Webhook>) {
    setBusy(true); setErr(undefined); setSaved(false);
    try { await api(base, { method: "PATCH", body }); hook.reload(); setSaved(true); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true);
    try { await api(base, { method: "DELETE" }); navigate("/webhooks"); } catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  return (
    <div>
      <a href={href("/webhooks")} className="inline-flex items-center gap-1 text-[13px] text-muted hover:text-fg transition-colors mb-5 reveal"><ArrowLeft size={13} /> Webhooks</a>
      <ErrorLine message={hook.error} onRetry={hook.reload} />
      {hook.loading && !w ? (
        <div className="flex flex-col gap-4"><Skeleton className="h-7 w-1/2" /><Skeleton className="h-4 w-1/3" /><Skeleton className="h-[120px] mt-6" /></div>
      ) : w && (
        <>
          <header className="flex flex-wrap items-start justify-between gap-4 reveal" style={stagger(1)}>
            <div className="min-w-0">
              <h1 className="mono text-[22px] font-medium tracking-tight break-all">{w.endpoint}</h1>
              <div className="mono text-[12px] text-faint mt-1">{w.id} · created {abs(w.created_at)}</div>
            </div>
            <label className="flex items-center gap-3 text-[13px] text-muted">
              {w.enabled ? "Enabled" : "Paused"}
              <Toggle checked={w.enabled} disabled={busy} onChange={(v) => patch({ enabled: v })} label="Enable webhook" />
            </label>
          </header>

          <div className="grid gap-x-12 gap-y-10 mt-9 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
            <section className="panel panel-pad !p-7 reveal flex flex-col gap-6 self-start" style={stagger(2)}>
              <Field label="Signing secret" hint="Verify the svix-id, svix-timestamp and svix-signature headers with this.">
                <div className="flex items-center gap-1">
                  <code className="mono text-[12.5px] flex-1 min-w-0 truncate h-[40px] flex items-center px-4 rounded-xl bg-sunk select-all">
                    {w.signing_secret ? (show ? w.signing_secret : "whsec_" + "•".repeat(24)) : "not returned"}
                  </code>
                  {w.signing_secret && (
                    <>
                      <button className="btn btn-ghost btn-icon" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide secret" : "Reveal secret"}>{show ? <EyeSlash size={14} /> : <Eye size={14} />}</button>
                      <CopyButton text={w.signing_secret} />
                    </>
                  )}
                </div>
              </Field>
              <Field label="Endpoint URL"><input className="input mono" value={endpoint} onChange={(e) => setEndpoint(e.target.value)} /></Field>
              <Field label="Events"><EventPicker value={events} onChange={setEvents} /></Field>
              <div className="flex items-center gap-3">
                <button className="btn btn-primary" disabled={!dirty || busy || events.length === 0} onClick={() => patch({ endpoint: endpoint.trim(), events })}>Save changes</button>
                {saved && !dirty && <span className="text-[12px] text-accent pop-in">Saved</span>}
              </div>
              <ErrorLine message={err} />
              <div className="pt-6 border-t border-line flex items-center justify-between gap-3">
                <span className="text-[13px] text-muted">Stops all deliveries to this endpoint.</span>
                <ConfirmButton label="Delete" busy={busy} onConfirm={remove} />
              </div>
            </section>

            <section className="panel reveal min-w-0 self-start" style={stagger(3)}>
              <div className="th !flex justify-between">
                <h2 className="eyebrow">Recent deliveries</h2>
                <button className="btn btn-ghost btn-sm" onClick={deliveries.reload}>Refresh</button>
              </div>
              <div className="px-6"><ErrorLine message={deliveries.error} onRetry={deliveries.reload} /></div>
              {deliveries.loading && !deliveries.data ? <div className="px-6"><RowsSkeleton rows={5} cols={[2, 1, 1]} /></div> : (deliveries.data?.data.length ?? 0) === 0 && !deliveries.error ? (
                <p className="p-8 text-muted">No deliveries yet. They appear when a subscribed event fires, for example after you send an email.</p>
              ) : (
                <ul>
                  {deliveries.data?.data.map((d, i) => (
                    <li key={d.id} className="px-6 py-4 border-b border-line last:border-0 reveal" style={stagger(Math.min(i, 10))}>
                      <div className="flex items-center gap-3">
                        <span className="h-[7px] w-[7px] rounded-full flex-none" style={{ background: tone(d.status) }} />
                        <span className="mono text-[13px] truncate flex-1">{d.event_type}</span>
                        <span className="mono text-[12px]" style={{ color: tone(d.status) }}>{d.status}</span>
                        <span className="mono text-[12px] text-muted w-[34px] text-right">{d.response_status ?? "—"}</span>
                        <Time value={d.created_at} className="text-[12px] text-faint w-[64px] text-right" />
                      </div>
                      <div className="mono text-[11.5px] text-faint mt-1 pl-[19px]">
                        {d.attempts} {d.attempts === 1 ? "attempt" : "attempts"}
                        {d.last_error && <span className="text-danger"> · {d.last_error}</span>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
