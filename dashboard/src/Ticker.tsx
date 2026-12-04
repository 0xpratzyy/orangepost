import { useApi, type Domain, type Stats, type Webhook } from "./api";
import { num, pct } from "./format";

export function Ticker({ hooks }: { hooks?: Webhook[] }) {
  const stats = useApi<Stats>("/stats?days=1", 30000).data;
  const domains = useApi<{ data: Domain[] }>("/domains", 60000).data;
  const t = stats?.totals ?? {};
  const sent = t.sent ?? 0;
  const delivered = t.delivered ?? 0;
  const ok = (hooks ?? []).reduce((a, h) => a + (h.ok_24h ?? 0), 0);
  const bad = (hooks ?? []).reduce((a, h) => a + (h.failed_24h ?? 0), 0);

  const items: { label: string; value: string; color: string }[] = [
    { label: "Sent 24h", value: num(sent), color: "#d4d4d8" },
    { label: "Delivered", value: pct(delivered, sent), color: "var(--accent)" },
    { label: "Bounced", value: pct(t.bounced ?? 0, sent), color: "var(--danger)" },
    { label: "Opens", value: pct(t.opened ?? 0, delivered || sent), color: "var(--warn)" },
    { label: "Clicks", value: pct(t.clicked ?? 0, delivered || sent), color: "#9aa3bd" },
    { label: "Domains", value: domains ? num(domains.data.length) : "—", color: "#d4d4d8" },
    { label: "Webhooks", value: `${num(ok)} ok${bad ? ` / ${num(bad)} failed` : ""}`, color: bad ? "var(--danger)" : "var(--accent)" },
  ];
  const strip = (hidden?: boolean) => (
    <div className="flex" aria-hidden={hidden}>
      {items.map((it) => (
        <span key={it.label} className="ticker-item">
          <i className="h-[6px] w-[6px] rounded-full" style={{ background: it.color }} />
          {it.label}
          <b className="mono text-[12px] font-medium text-fg normal-case tracking-normal">{it.value}</b>
        </span>
      ))}
    </div>
  );
  return (
    <div className="ticker" role="region" aria-label="Live stats">
      <div className="marquee-track">{strip()}{strip(true)}{/* duplicate for a seamless loop */}</div>
    </div>
  );
}
