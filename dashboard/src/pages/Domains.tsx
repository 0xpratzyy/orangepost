import { Globe } from "@phosphor-icons/react";
import { useApi, type Domain } from "../api";
import { num } from "../format";
import { Empty, ErrorLine, PageHeader, RowsSkeleton, Time, stagger } from "../ui";

export function Domains() {
  const { data, error, loading, reload } = useApi<{ data: Domain[] }>("/domains");
  const rows = data?.data ?? [];
  const max = Math.max(1, ...rows.map((r) => r.emails));
  return (
    <div>
      <PageHeader title="Domains" sub="Sending domains seen in your traffic, by volume. Domains are onboarded in Cloudflare, not here." />
      <ErrorLine message={error} onRetry={reload} />
      {loading && !data ? <RowsSkeleton rows={4} cols={[3, 2, 1]} /> : rows.length === 0 && !error ? (
        <Empty title="No domains yet">
          Outbox lists a domain once you send from it. To add one, open Cloudflare, go to <span className="text-fg">Email Service</span>, onboard the domain and add the DNS records it asks for. Then send a message from any address on that domain.
          <ol className="mt-5 text-[13px] space-y-2 list-decimal pl-5">
            <li>Onboard the domain in Cloudflare Email Service.</li>
            <li>Wait for the DNS records to verify.</li>
            <li>Send from <span className="mono">hello@your-domain.com</span> through the API.</li>
          </ol>
        </Empty>
      ) : (
        <div className="panel"><div className="scroll-x thin-scroll"><div className="min-w-[520px]">
          <div className="th grid-cols-[minmax(0,1fr)_90px_110px] md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_90px_120px] gap-x-6">
            <span>Domain</span><span className="hidden md:block">Share of volume</span><span className="text-right">Emails</span><span className="text-right">Last sent</span>
          </div>
          <ul>
            {rows.map((d, i) => (
              <li key={d.name} className="tr trow h-16 grid-cols-[minmax(0,1fr)_90px_110px] md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_90px_120px] gap-x-6 reveal" style={stagger(Math.min(i, 12))}>
                <span className="flex items-center gap-3 min-w-0"><span className="tile h-9 w-9"><Globe size={16} weight="light" /></span><span className="mono truncate">{d.name}</span></span>
                <span className="hidden md:block h-[3px] rounded-full bg-sunk overflow-hidden">
                  <span className="block h-full origin-left bg-accent" style={{ transform: `scaleX(${d.emails / max})`, transition: "transform .9s var(--ease)" }} />
                </span>
                <span className="mono text-right">{num(d.emails)}</span>
                <Time value={d.last_sent_at} className="text-[12px] text-muted text-right" />
              </li>
            ))}
          </ul>
        </div></div></div>
      )}
    </div>
  );
}
