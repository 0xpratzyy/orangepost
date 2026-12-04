import { useEffect, useState } from "react";
import { ArrowRight, Clock, CursorClick, DotsThreeVertical, Eye, PaperPlaneTilt, CheckCircle, WarningOctagon } from "@phosphor-icons/react";
import { useApi, type EmailList, type Stats } from "../api";
import { Legend, VolumeChart, lastDays } from "../Chart";
import { EmailsTable } from "../EmailsTable";
import { num, pct } from "../format";
import { href, navigate } from "../router";
import { ErrorLine, Skeleton, stagger } from "../ui";
import { Spark } from "../Spark";

type Icon = typeof Eye;
interface Card { id: string; name: string; label: string; Icon: Icon; color: string; glow: string; width: number; goodUp: boolean; values: number[]; total: number; to: string }

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** last 7d vs previous 7d; null when the previous period is empty */
function delta(v: number[]) {
  const prev = sum(v.slice(0, 7)), cur = sum(v.slice(7));
  if (!prev) return null;
  return ((cur - prev) / prev) * 100;
}

function Ago({ at }: { at?: number }) {
  const [, force] = useState(0);
  useEffect(() => { const t = window.setInterval(() => force((n) => n + 1), 10000); return () => window.clearInterval(t); }, []);
  if (!at) return <span>Last update: —</span>;
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  return <span>Last update: {s < 10 ? "just now" : s < 60 ? `${s}s ago` : `${Math.round(s / 60)} min ago`}</span>;
}

/** value with its trailing digits faded, like "$109,687.6" */
function BigValue({ n }: { n: number }) {
  const s = num(n);
  const cut = s.length >= 4 ? s.length - 2 : s.length;
  return <span className="mono text-[28px] leading-none font-medium tracking-tighter">{s.slice(0, cut)}<span className="fade-tail">{s.slice(cut)}</span></span>;
}

const FILTERS: [string, string][] = [["All", ""], ["Delivered", "delivered"], ["Bounced", "bounced"], ["Scheduled", "scheduled"]];

export function Overview() {
  const stats = useApi<Stats>("/stats?days=14", 30000);
  const [filter, setFilter] = useState("");
  const recent = useApi<EmailList>(`/emails?limit=8${filter ? `&status=${filter}` : ""}`, 30000);
  const loading = stats.loading && !stats.data;

  const days = lastDays(14);
  const byDay = new Map((stats.data?.series ?? []).map((r) => [r.day, r]));
  const pick = (f: (r: NonNullable<ReturnType<typeof byDay.get>>) => number) => days.map((d) => { const r = byDay.get(d); return r ? f(r) : 0; });
  const t = stats.data?.totals ?? {};

  const cards: Card[] = [
    { id: "sent", name: "Emails sent", label: "SENT / 14D", Icon: PaperPlaneTilt, color: "#e4e4e7", glow: "#c9d0e8", width: 264, goodUp: true, values: pick((r) => r.sent ?? 0), total: t.sent ?? 0, to: "/emails" },
    { id: "delivered", name: "Delivered", label: "DELIVERED / 14D", Icon: CheckCircle, color: "var(--accent)", glow: "#4ade80", width: 240, goodUp: true, values: pick((r) => r.delivered ?? 0), total: t.delivered ?? 0, to: "/emails?status=delivered" },
    { id: "bad", name: "Bounced + failed", label: "BOUNCED / 14D", Icon: WarningOctagon, color: "var(--danger)", glow: "#f87171", width: 224, goodUp: false, values: pick((r) => (r.bounced ?? 0) + (r.failed ?? 0)), total: (t.bounced ?? 0) + (t.failed ?? 0), to: "/emails?status=bounced" },
    { id: "opened", name: "Opened", label: "OPENS / 14D", Icon: Eye, color: "var(--warn)", glow: "#fbbf24", width: 240, goodUp: true, values: pick((r) => r.opened ?? 0), total: t.opened ?? 0, to: "/emails" },
    { id: "clicked", name: "Clicked", label: "CLICKS / 14D", Icon: CursorClick, color: "#9aa3bd", glow: "#93a3c9", width: 224, goodUp: true, values: pick((r) => r.clicked ?? 0), total: t.clicked ?? 0, to: "/emails" },
  ];
  const delivered = t.delivered ?? 0, sent = t.sent ?? 0;

  return (
    <div>
      <div className="flex items-center gap-2 text-[12px] text-muted reveal">
        <span className="h-[7px] w-[7px] rounded-full bg-accent pulse-dot" />
        <Ago at={stats.updated} />
      </div>
      <h1 className="display text-[56px] mt-4 mb-10 reveal" style={stagger(1)}>Delivery,<br /><span className="fade-tail">live</span></h1>
      <ErrorLine message={stats.error} onRetry={stats.reload} />

      <div className="cards-row thin-scroll -mx-4 px-4 md:mx-0 md:px-0">
        {cards.map((c, i) => {
          const dl = delta(c.values);
          const good = dl == null ? null : c.goodUp ? dl >= 0 : dl <= 0;
          return (
            <section key={c.id} className="stat-card reveal flex flex-col" style={{ ...stagger(i + 2), width: c.width, maxWidth: "86vw", ["--glow" as string]: c.glow }}>
              <div className="stat-glow" />
              <div className="relative p-4 pb-1">
                <div className="flex items-start gap-3">
                  <span className="tile h-8 w-8 !rounded-[10px]" style={{ color: c.color }}><c.Icon size={16} weight="light" /></span>
                  <div className="flex-1 min-w-0">
                    <div className="mono text-[10px] tracking-[0.08em] text-faint">{c.label}</div>
                    <div className="text-[13px] font-medium leading-tight">{c.name}</div>
                  </div>
                  <button className="btn btn-ghost btn-icon !h-7 !w-7 !rounded-[8px]" aria-label={`View ${c.name} emails`} title="View emails" onClick={() => navigate(c.to)}><DotsThreeVertical size={15} weight="bold" /></button>
                </div>
                <div className="mt-4 flex items-end justify-between gap-2 flex-wrap">
                  {loading ? <Skeleton className="h-7 w-24" /> : <BigValue n={c.total} />}
                  <span className="mono text-[11px] h-[22px] px-2 inline-flex items-center rounded-full"
                    style={{ background: good == null ? "var(--sunk)" : good ? "var(--accent-soft)" : "var(--danger-soft)", color: good == null ? "var(--muted)" : good ? "var(--accent)" : "var(--danger)" }}
                    title="Last 7 days vs the previous 7">
                    {dl == null ? "—" : `${dl >= 0 ? "+" : "−"}${Math.abs(dl).toFixed(1)}%`}
                  </span>
                </div>
                <div className="text-[11px] text-faint mt-1">vs prev 7 days</div>
              </div>
              <div className="relative mt-auto">{loading ? <Skeleton className="h-[52px] rounded-none" /> : <Spark values={c.values} labels={days} color={c.color} />}</div>
            </section>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 mt-8 mono text-[12px] text-muted reveal [&>span+span]:border-l [&>span+span]:border-line [&>span+span]:pl-6" style={stagger(8)}>
        <span>Delivery rate <b className="text-fg font-medium">{pct(delivered, sent)}</b></span>
        <span>Bounce <b className="text-fg font-medium">{pct(t.bounced ?? 0, sent)}</b></span>
        <span>Complaint <b className="text-fg font-medium">{pct(t.complained ?? 0, sent)}</b></span>
        <span>Open <b className="text-fg font-medium">{pct(t.opened ?? 0, delivered || sent)}</b></span>
        <span>Click <b className="text-fg font-medium">{pct(t.clicked ?? 0, delivered || sent)}</b></span>
      </div>

      <hr className="border-0 h-px bg-line my-12" />

      <section className="reveal" style={stagger(9)}>
        <div className="flex items-center gap-2 text-[12px] text-muted"><Clock size={14} weight="light" /> Live updates</div>
        <div className="flex flex-wrap items-center justify-between gap-4 mt-3 mb-6">
          <h2 className="display text-[28px]">Recent activity</h2>
          <div className="seg" role="group" aria-label="Filter activity">
            {FILTERS.map(([l, v]) => <button key={l} aria-pressed={filter === v} onClick={() => setFilter(v)}>{l}</button>)}
          </div>
        </div>
        <ErrorLine message={recent.error} onRetry={recent.reload} />
        <EmailsTable
          rows={recent.data?.data} loading={recent.loading} dim={recent.loading && !!recent.data}
          empty={<p className="py-12 text-muted">{filter ? `No ${filter} emails in the latest activity.` : <>Nothing sent yet. <a className="text-fg underline underline-offset-2" href={href("/setup")}>Setup</a> has a copy-ready curl command.</>}</p>}
        />
        <div className="mt-4"><a href={href("/emails")} className="text-[13px] text-muted hover:text-fg inline-flex items-center gap-1 transition-colors">All emails <ArrowRight size={13} /></a></div>
      </section>

      <section className="mt-14 reveal" style={stagger(10)}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <h2 className="eyebrow">14-day volume</h2>
          <Legend />
        </div>
        <div className="panel panel-pad">{loading ? <Skeleton className="h-[264px] w-full" /> : <VolumeChart stats={stats.data} days={14} />}</div>
      </section>
    </div>
  );
}
