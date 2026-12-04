import { useState } from "react";
import { ArrowLeft, Paperclip } from "@phosphor-icons/react";
import { api, useApi, type Email, type EmailEvent } from "../api";
import { abs, bytes, parseTime, toLocalInput } from "../format";
import { href } from "../router";
import { CopyButton, ConfirmButton, ErrorLine, Skeleton, StatusBadge, Time, stagger } from "../ui";

const asList = (v?: string[] | string | null): string[] => (Array.isArray(v) ? v : v ? [v] : []);

function details(ev: EmailEvent): string[] {
  const d = ev.data ?? {};
  const out: string[] = [];
  const smtp = d.delivery?.smtpResponse ?? d.smtpResponse;
  if (smtp) out.push(`SMTP  ${smtp}`);
  const b = d.bounce;
  if (b) out.push(`Bounce  ${[b.type, b.subType].filter(Boolean).join("/")}${b.message ? " · " + b.message : ""}`.trim());
  else if (d.message && ev.type.includes("bounce")) out.push(`Bounce  ${d.message}`);
  const link = d.click?.link ?? d.link;
  if (link) out.push(`Link  ${link}`);
  const reason = d.failed?.reason ?? d.error ?? d.reason;
  if (reason && typeof reason === "string") out.push(`Reason  ${reason}`);
  return out;
}

export function EmailDetail({ id }: { id: string }) {
  const email = useApi<Email>(`/emails/${encodeURIComponent(id)}`);
  const events = useApi<{ data: EmailEvent[] }>(`/emails/${encodeURIComponent(id)}/events`);
  const e = email.data;

  return (
    <div>
      <a href={href("/emails")} className="inline-flex items-center gap-1 text-[13px] text-muted hover:text-fg transition-colors mb-5 reveal"><ArrowLeft size={13} /> Emails</a>
      <ErrorLine message={email.error} onRetry={email.reload} />
      {email.loading && !e ? <DetailSkeleton /> : e && (
        <>
          <header className="reveal" style={stagger(1)}>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="display text-[36px] break-words min-w-0">{e.subject || "(no subject)"}</h1>
              <StatusBadge status={e.status} />
            </div>
            <div className="flex items-center gap-1 mt-1 -ml-2">
              <span className="mono text-[12px] text-faint pl-2 break-all">{e.id}</span>
              <CopyButton text={e.id} />
            </div>
          </header>

          {e.error && <div className="mt-4"><ErrorLine message={e.error} /></div>}

          {e.status === "scheduled" && <ScheduleActions email={e} onDone={() => { email.reload(); events.reload(); }} />}

          <div className="grid gap-x-12 gap-y-10 mt-8 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
            <div className="min-w-0 flex flex-col gap-10">
              <Meta e={e} />
              <Content e={e} />
              {(e.attachments?.length ?? 0) > 0 && (
                <section className="reveal" style={stagger(4)}>
                  <h2 className="eyebrow mb-2">Attachments</h2>
                  <ul className="panel divide-y divide-line">
                    {e.attachments!.map((a, i) => (
                      <li key={i} className="flex items-center gap-3 py-3 px-6">
                        <Paperclip size={14} className="text-faint flex-none" />
                        <span className="truncate flex-1">{a.filename}</span>
                        {a.inline && <span className="chip">inline</span>}
                        <span className="mono text-[12px] text-faint">{a.content_type}</span>
                        <span className="mono text-[12px] text-muted w-[64px] text-right">{bytes(a.size)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>

            <aside className="panel panel-pad !p-7 reveal min-w-0 self-start" style={stagger(3)}>
              <h2 className="eyebrow mb-4">Events</h2>
              <ErrorLine message={events.error} onRetry={events.reload} />
              {events.loading && !events.data ? (
                <div className="flex flex-col gap-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10" />)}</div>
              ) : (events.data?.data.length ?? 0) === 0 ? (
                <p className="text-muted text-[13px]">No events yet. Delivery events appear here once Cloudflare reports them through the <span className="mono">outbox-events</span> queue.</p>
              ) : (
                <Timeline events={events.data!.data} />
              )}
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

function Meta({ e }: { e: Email }) {
  const rows: [string, React.ReactNode][] = [
    ["From", <span className="mono break-all">{e.from}</span>],
    ["To", <Addrs list={e.to} />],
  ];
  if (asList(e.cc).length) rows.push(["Cc", <Addrs list={asList(e.cc)} />]);
  if (asList(e.bcc).length) rows.push(["Bcc", <Addrs list={asList(e.bcc)} />]);
  if (asList(e.reply_to).length) rows.push(["Reply-to", <Addrs list={asList(e.reply_to)} />]);
  if (e.tags?.length) rows.push(["Tags", <span className="flex flex-wrap gap-1">{e.tags.map((t, i) => <span key={i} className="chip">{t.name}={t.value}</span>)}</span>]);
  rows.push(["Created", <Stamp v={e.created_at} />]);
  if (e.scheduled_at) rows.push(["Scheduled", <Stamp v={e.scheduled_at} />]);
  if (e.sent_at) rows.push(["Sent", <Stamp v={e.sent_at} />]);
  if (e.opened_at) rows.push(["Opened", <Stamp v={e.opened_at} />]);
  if (e.clicked_at) rows.push(["Clicked", <Stamp v={e.clicked_at} />]);
  if (e.message_id) rows.push(["Message-ID", <span className="inline-flex items-center gap-1 min-w-0"><span className="mono text-[12.5px] break-all">{e.message_id}</span><CopyButton text={e.message_id} /></span>]);
  return (
    <dl className="panel reveal grid grid-cols-[96px_minmax(0,1fr)] gap-x-4 px-6" style={stagger(2)}>
      {rows.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="eyebrow py-3 border-b border-line [div:last-child>&]:border-0 self-stretch flex items-center">{k}</dt>
          <dd className="py-3 border-b border-line [div:last-child>&]:border-0 text-[13px] min-w-0 flex items-center">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
const Addrs = ({ list }: { list: string[] }) => <span className="mono break-all">{list.join(", ")}</span>;
const Stamp = ({ v }: { v: string }) => (
  <span className="flex flex-wrap items-baseline gap-x-3"><span className="mono">{abs(v)}</span><Time value={v} className="text-[12px] text-faint" /></span>
);

function Content({ e }: { e: Email }) {
  const tabs = [["html", "Rendered"], ["text", "Plain text"], ["json", "Raw JSON"]] as const;
  const [tab, setTab] = useState<(typeof tabs)[number][0]>(e.html ? "html" : e.text ? "text" : "json");
  return (
    <section className="panel reveal" style={stagger(3)}>
      <div role="tablist" className="flex border-b border-line px-6">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className="tab" onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <div>
        {tab === "html" && (e.html
          ? <iframe title="Email HTML" sandbox="" srcDoc={e.html} className="w-full h-[480px] block" style={{ background: "#fff" }} />
          : <p className="text-muted text-[13px]">This email has no HTML body.</p>)}
        {tab === "text" && (e.text
          ? <pre className="code whitespace-pre-wrap break-words !p-6">{e.text}</pre>
          : <p className="text-muted text-[13px]">This email has no plain-text body.</p>)}
        {tab === "json" && <pre className="code max-h-[480px] overflow-auto !p-6">{JSON.stringify(e, null, 2)}</pre>}
      </div>
    </section>
  );
}

function Timeline({ events }: { events: EmailEvent[] }) {
  return (
    <ol className="flex flex-col gap-6">
      {events.map((ev, i) => {
        const type = ev.type.replace(/^email\./, "");
        const bad = /bounce|fail|complain/.test(type);
        const warn = /delay/.test(type);
        const good = /deliver(?!y_)/.test(type) && !warn;
        const color = bad ? "var(--danger)" : warn ? "var(--warn)" : good ? "var(--accent)" : "var(--faint)";
        const lines = details(ev);
        return (
          <li key={ev.id} className="relative pl-6 reveal" style={stagger(i + 4)}>
            {i < events.length - 1 && <span className="timeline-line" />}
            <span className="absolute left-0 top-[6px] h-[9px] w-[9px] rounded-full" style={{ background: good || bad || warn ? color : "var(--bg)", boxShadow: `inset 0 0 0 1.5px ${color}` }} />
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium" style={{ color: bad || warn ? color : undefined }}>{type.replace("_", " ")}</span>
              <Time value={ev.created_at} className="text-[11.5px] text-faint" />
            </div>
            <div className="mono text-[11.5px] text-faint">{abs(ev.created_at)}</div>
            {ev.recipient && <div className="mono text-[12px] text-muted mt-1 break-all">{ev.recipient}</div>}
            {lines.map((l, k) => <div key={k} className="mono text-[12px] mt-1 break-all" style={{ color: bad ? "var(--danger)" : "var(--muted)" }}>{l}</div>)}
            {ev.data && Object.keys(ev.data).length > 0 && (
              <details className="mt-1">
                <summary className="text-[11.5px] text-faint cursor-pointer hover:text-muted select-none">payload</summary>
                <pre className="code mt-2 !text-[11.5px] max-h-[220px] overflow-auto">{JSON.stringify(ev.data, null, 2)}</pre>
              </details>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function ScheduleActions({ email, onDone }: { email: Email; onDone: () => void }) {
  const cur = parseTime(email.scheduled_at);
  const [when, setWhen] = useState(cur ? toLocalInput(cur) : toLocalInput(new Date(Date.now() + 3600e3)));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();

  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setErr(undefined);
    try { await fn(); setOpen(false); onDone(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  const base = `/emails/${encodeURIComponent(email.id)}`;
  return (
    <section className="mt-6 panel panel-pad reveal" style={stagger(2)}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <span className="text-muted text-[13px]">Scheduled for <span className="mono text-fg">{abs(email.scheduled_at)}</span></span>
        <span className="flex-1" />
        <button className="btn btn-sm" onClick={() => setOpen((o) => !o)}>Reschedule</button>
        <ConfirmButton label="Cancel" busy={busy} onConfirm={() => run(() => api(`${base}/cancel`, { method: "POST" }))} />
      </div>
      {open && (
        <div className="flex flex-wrap items-end gap-3 mt-4 pop-in">
          <div>
            <label className="label" htmlFor="when">New send time</label>
            <input id="when" type="datetime-local" className="input mono !w-[220px]" value={when} onChange={(x) => setWhen(x.target.value)} />
          </div>
          <button className="btn btn-primary" disabled={busy || !when} onClick={() => run(() => api(base, { method: "PATCH", body: { scheduled_at: new Date(when).toISOString() } }))}>Save</button>
        </div>
      )}
      <ErrorLine message={err} />
    </section>
  );
}

function DetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <Skeleton className="h-7 w-2/3" />
      <Skeleton className="h-3 w-48 mt-3" />
      <div className="grid lg:grid-cols-[1.7fr_1fr] gap-12 mt-10">
        <div className="flex flex-col gap-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-4" />)}<Skeleton className="h-[260px] mt-4" /></div>
        <div className="flex flex-col gap-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
      </div>
    </div>
  );
}
