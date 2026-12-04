import { useState } from "react";
import { Plus } from "@phosphor-icons/react";
import { WEBHOOK_EVENTS, api, useApi, type Webhook } from "../api";
import { navigate } from "../router";
import { Empty, ErrorLine, Field, PageHeader, RowsSkeleton, SecretOnce, Toggle, stagger } from "../ui";

export function EventPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const all = value.includes("*");
  const toggle = (ev: string) => {
    if (ev === "*") return onChange(all ? [] : ["*"]);
    const base = value.filter((x) => x !== "*");
    onChange(base.includes(ev) ? base.filter((x) => x !== ev) : [...base, ev]);
  };
  return (
    <div className="flex flex-wrap gap-[6px]" role="group" aria-label="Events">
      {WEBHOOK_EVENTS.map((ev) => {
        const on = ev === "*" ? all : !all && value.includes(ev);
        return (
          <button
            key={ev} type="button" aria-pressed={on} onClick={() => toggle(ev)}
            className="mono h-[28px] px-[11px] rounded-full text-[12px] border transition-colors duration-200"
            style={{ borderColor: on ? "rgba(255,255,255,0.35)" : "var(--line-strong)", color: on ? "#fff" : "var(--muted)", background: on ? "rgba(255,255,255,0.1)" : "transparent", opacity: all && ev !== "*" ? 0.45 : 1 }}
          >
            {ev === "*" ? "* all events" : ev.replace("email.", "")}
          </button>
        );
      })}
    </div>
  );
}

export function Webhooks() {
  const { data, error, loading, reload } = useApi<{ data: Webhook[] }>("/webhooks");
  const [creating, setCreating] = useState(false);
  const [endpoint, setEndpoint] = useState("");
  const [events, setEvents] = useState<string[]>(["*"]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const [secret, setSecret] = useState<{ id: string; value: string }>();
  const rows = data?.data ?? [];

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!/^https?:\/\//.test(endpoint.trim())) { setErr("Endpoint must be a full URL starting with https://"); return; }
    if (events.length === 0) { setErr("Pick at least one event."); return; }
    setBusy(true); setErr(undefined);
    try {
      const r = await api<Webhook>("/webhooks", { method: "POST", body: { endpoint: endpoint.trim(), events } });
      setSecret({ id: r.id, value: r.signing_secret ?? "" });
      setCreating(false); setEndpoint(""); setEvents(["*"]); reload();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  async function toggle(w: Webhook, enabled: boolean) {
    setErr(undefined);
    try { await api(`/webhooks/${encodeURIComponent(w.id)}`, { method: "PATCH", body: { enabled } }); reload(); } catch (x) { setErr((x as Error).message); }
  }

  return (
    <div>
      <PageHeader
        title="Webhooks" sub="Get signed POST requests when delivery events happen. Signatures use the Svix header format."
        actions={!creating && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={14} weight="bold" /> Add endpoint</button>}
      />
      {secret?.value && <SecretOnce title="Signing secret" secret={secret.value} onDismiss={() => setSecret(undefined)} />}
      {creating && (
        <form onSubmit={create} className="panel panel-pad mb-8 pop-in flex flex-col gap-5">
          <Field label="Endpoint URL"><input className="input mono" autoFocus placeholder="https://example.com/hooks/outbox" value={endpoint} onChange={(e) => setEndpoint(e.target.value)} /></Field>
          <Field label="Events" hint="Choose all events, or only the ones your endpoint handles."><EventPicker value={events} onChange={setEvents} /></Field>
          <div className="flex gap-2">
            <button className="btn btn-primary" disabled={busy}>Create webhook</button>
            <button type="button" className="btn btn-ghost" onClick={() => { setCreating(false); setErr(undefined); }}>Cancel</button>
          </div>
        </form>
      )}
      <ErrorLine message={err ?? error} onRetry={error ? reload : undefined} />

      {loading && !data ? <RowsSkeleton rows={3} cols={[3, 2, 1]} /> : rows.length === 0 && !error ? (
        <Empty title="No webhooks" action={!creating && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={14} weight="bold" /> Add your first endpoint</button>}>
          Webhooks are optional. Add an HTTPS endpoint and Outbox forwards delivery, bounce, open and click events to it, with retries and a signing secret you can verify.
        </Empty>
      ) : (
        <ul className="panel">
          {rows.map((w, i) => (
            <li
              key={w.id} tabIndex={0} role="link" onClick={() => navigate(`/webhooks/${w.id}`)} onKeyDown={(e) => e.key === "Enter" && navigate(`/webhooks/${w.id}`)}
              className="tr trow trow-link grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_110px_auto] gap-x-6 gap-y-2 py-5 reveal" style={stagger(Math.min(i, 12))}
            >
              <div className="min-w-0">
                <div className="mono text-[13px] truncate" style={{ opacity: w.enabled ? 1 : 0.5 }}>{w.endpoint}</div>
                <div className="flex flex-wrap gap-1 mt-[6px]">
                  {w.events.slice(0, 4).map((ev) => <span key={ev} className="chip">{ev === "*" ? "all events" : ev.replace("email.", "")}</span>)}
                  {w.events.length > 4 && <span className="chip">+{w.events.length - 4}</span>}
                </div>
              </div>
              <div className="mono text-[12px] md:order-none order-3 col-span-2 md:col-span-1 flex gap-4">
                <span className="text-accent">{w.ok_24h ?? 0} ok</span>
                <span style={{ color: (w.failed_24h ?? 0) > 0 ? "var(--danger)" : "var(--faint)" }}>{w.failed_24h ?? 0} failed</span>
                <span className="text-faint">24h</span>
              </div>
              <span className="hidden md:block text-[12px] text-muted">{w.enabled ? "Enabled" : "Paused"}</span>
              <Toggle checked={w.enabled} onChange={(v) => toggle(w, v)} label={`Enable ${w.endpoint}`} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
