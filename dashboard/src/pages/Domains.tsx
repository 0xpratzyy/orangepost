import { ApiButton } from "../components/ApiDrawer";
import { useMemo, useState } from "react";
import { ArrowSquareOut, Plus } from "@phosphor-icons/react";
import { domainsApi, useApi, type Domain, type List } from "../api";
import { parseTime } from "../format";
import { navigate } from "../router";
import {
  Button, DataTable, Dot, Drawer, Empty, Field, Input, MiniBars, Num, PageHeader, SearchInput, StatusBadge, Time, Toolbar,
  fmtRatio, healthColor, useAction, useQueryParam, type CodeTab, type Col,
} from "../ui";

/* =====================================================================================
 * Shared bits for the infrastructure pages (Domains, API keys, Webhooks, Setup, Settings).
 * ===================================================================================== */

const origin = () => (typeof location === "undefined" ? "https://outbox.example.com" : location.origin);

/** `</> API` header action: the shared drawer (components/ApiDrawer) with the same call in cURL / Node / Python. */
export { ApiButton };

/** cURL / Node / Python tabs for a plain REST call. */
export function restTabs(method: string, path: string, body?: Record<string, unknown>, sdk?: { node?: string; python?: string }): CodeTab[] {
  const url = `${origin()}${path}`;
  const json = body ? JSON.stringify(body, null, 2) : "";
  const curl = [`curl -X ${method} ${url} \\`, `  -H "Authorization: Bearer $OUTBOX_API_KEY"${body ? " \\" : ""}`, ...(body ? [`  -H "Content-Type: application/json" \\`, `  -d '${JSON.stringify(body)}'`] : [])].join("\n");
  const node = sdk?.node ?? [
    `const res = await fetch("${url}", {`,
    `  method: "${method}",`,
    `  headers: { Authorization: \`Bearer \${process.env.OUTBOX_API_KEY}\`${body ? `, "Content-Type": "application/json"` : ""} },`,
    ...(body ? [`  body: JSON.stringify(${json.replace(/\n/g, "\n  ")}),`] : []),
    `});`,
    `console.log(await res.json());`,
  ].join("\n");
  const python = sdk?.python ?? [
    `import os, requests`,
    ``,
    `res = requests.${method.toLowerCase()}(`,
    `    "${url}",`,
    `    headers={"Authorization": f"Bearer {os.environ['OUTBOX_API_KEY']}"},${body ? `\n    json=${JSON.stringify(body)},` : ""}`,
    `)`,
    `print(res.json())`,
  ].join("\n");
  return [
    { id: "curl", label: "cURL", code: curl, lang: "bash" },
    { id: "node", label: "Node", code: node, lang: "js" },
    { id: "python", label: "Python", code: python, lang: "python" },
  ];
}

/* =====================================================================================
 * Domains list
 * ===================================================================================== */

export function domainStatus(d: Pick<Domain, "status" | "emails" | "last_sent_at"> & { outbox?: Domain["outbox"] }): string {
  if (d.status === "verified") return "verified";
  if (d.status === "failed") return "dns_issue";
  if (d.status === "pending") return "pending";
  if ((d.emails ?? 0) > 0 || d.last_sent_at || d.outbox?.last_sent_at) return "seen";
  return "not_started";
}

const BOUNCE_LIMIT = 0.02;
const COMPLAINT_LIMIT = 0.0005;

/** `142/300` with a 64px meter. Warn past 95% of the cap. */
export function CapMeter({ sent, cap }: { sent: number; cap: number }) {
  const p = cap > 0 ? Math.min(1, sent / cap) : 0;
  const tone = p >= 0.95 ? "var(--warn)" : "var(--accent)";
  return (
    <span className="inline-flex items-center gap-2 min-w-0" title={`${sent.toLocaleString("en-US")} of ${cap.toLocaleString("en-US")} sent today`}>
      <span className="relative block h-[4px] w-[64px] flex-none rounded-full" style={{ background: "var(--line)" }}>
        <i className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${p * 100}%`, background: tone }} />
      </span>
      <Num className="text-[12px] text-muted">{sent.toLocaleString("en-US")}/{cap.toLocaleString("en-US")}</Num>
    </span>
  );
}

function WarmupCell({ d }: { d: Domain }) {
  const o = d.outbox;
  if (!o) return <span className="text-faint text-[12.5px]">—</span>;
  if (o.warmup_day == null) return <span className="text-faint text-[12.5px]">Warm</span>;
  return (
    <span className="flex items-center gap-3 min-w-0">
      <Num className="text-[12.5px] text-fg-2 whitespace-nowrap">D{o.warmup_day}{o.warmup_days ? ` / ${o.warmup_days}` : ""}</Num>
      {o.cap_today != null && <CapMeter sent={o.sent_today} cap={o.cap_today} />}
    </span>
  );
}

function rate(v: number | undefined | null, limit: number, digits?: number) {
  if (v == null) return <span className="text-faint">—</span>;
  return <Num className="text-[12.5px]" style={{ color: v > limit ? "var(--danger)" : "var(--fg-2)" }}>{fmtRatio(v, digits)}</Num>;
}

function AddDomainDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState("");
  const clean = name.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const valid = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(clean);
  const create = useAction(() => domainsApi.create(clean), {
    success: "Domain registered",
    onSuccess: () => { onClose(); navigate(`/domains/${encodeURIComponent(clean)}`); },
  });
  return (
    <Drawer
      open={open} onClose={onClose} title="Add a domain" sub="Domains are onboarded in Cloudflare, then tracked here."
      footer={
        <>
          <Button variant="ghost" kbd="Esc" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} busy={create.busy} onClick={() => create.run()}>Check DNS</Button>
        </>
      }
    >
      <ol className="grid gap-5">
        {[
          { t: "Onboard it in Cloudflare", d: <>Open the Cloudflare dashboard, go to <span className="text-fg">Email Service</span> and add the domain. Cloudflare publishes the SPF and DKIM records for you when the zone is on Cloudflare.</> },
          { t: "Wait for the records to verify", d: <>Usually under <Num>5</Num> minutes. Add a DMARC record too: Gmail and Yahoo require one for bulk senders.</> },
          { t: "Send from it", d: <>Outbox registers the domain on its first send and starts a warmup. To start tracking now, check its DNS below.</> },
        ].map((s, i) => (
          <li key={s.t} className="grid grid-cols-[24px_minmax(0,1fr)] gap-3">
            <Num className="text-[12px] text-faint pt-[1px]">{String(i + 1).padStart(2, "0")}</Num>
            <div>
              <div className="text-[13px] font-semibold">{s.t}</div>
              <p className="text-[13px] text-muted mt-1 leading-[1.55]">{s.d}</p>
            </div>
          </li>
        ))}
      </ol>
      <a className="link text-[13px] mt-5" href="https://dash.cloudflare.com/?to=/:account/email-service" target="_blank" rel="noreferrer">
        Open Cloudflare Email Service <ArrowSquareOut size={12} />
      </a>
      <div className="h-px bg-line my-6" />
      <Field label="Check DNS for a domain" hint="Registers it for warmup and DNS checks. It does not create the domain in Cloudflare." error={create.field === "name" ? create.error : undefined}>
        <Input
          mono placeholder="mail.example.com" value={name} autoFocus spellCheck={false} autoComplete="off"
          onChange={(e) => setName(e.target.value)} invalid={!!name && !valid}
          onKeyDown={(e) => { if (e.key === "Enter" && valid) create.run(); }}
        />
      </Field>
    </Drawer>
  );
}

export function Domains() {
  const res = useApi<List<Domain>>(domainsApi.listPath(), 60000);
  const [q, setQ] = useQueryParam("q");
  const [adding, setAdding] = useState(false);
  const all = res.data?.data;
  const rows = useMemo(() => {
    const n = q.trim().toLowerCase();
    return n ? all?.filter((d) => d.name.toLowerCase().includes(n)) : all;
  }, [all, q]);

  const cols: Col<Domain>[] = [
    {
      id: "name", head: "Domain", w: "minmax(0, 1.4fr)", sort: (d) => d.name,
      cell: (d) => (
        <span className="flex items-center gap-[10px] min-w-0">
          <Dot square size={10} ring={d.outbox?.health === "insufficient"} color={healthColor(d.outbox?.health)} title={d.outbox?.health ? `Health: ${d.outbox.health}` : "Health not graded yet"} />
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-medium text-fg">{d.name}</span>
            <span className="md:hidden flex items-center gap-2 mt-[2px] text-[12px]">
              <StatusBadge status={domainStatus(d)} kind="domain" />
              <span className="text-faint">·</span>
              <Time value={d.outbox?.last_sent_at ?? d.last_sent_at} className="text-faint" />
            </span>
          </span>
        </span>
      ),
    },
    { id: "status", head: "Status", w: "120px", hideBelow: "md", sort: (d) => domainStatus(d), cell: (d) => <StatusBadge status={domainStatus(d)} kind="domain" /> },
    { id: "warmup", head: "Warmup", w: "220px", hideBelow: "lg", sort: (d) => d.outbox?.warmup_day ?? 999, cell: (d) => <WarmupCell d={d} /> },
    { id: "bounce", head: <>Bounce <span className="mono">7d</span></>, w: "88px", right: true, hideBelow: "lg", sort: (d) => d.outbox?.bounce_7d ?? -1, cell: (d) => rate(d.outbox?.bounce_7d, BOUNCE_LIMIT) },
    { id: "complaint", head: <>Complaint <span className="mono">7d</span></>, w: "104px", right: true, hideBelow: "xl", sort: (d) => d.outbox?.complaint_7d ?? -1, cell: (d) => rate(d.outbox?.complaint_7d, COMPLAINT_LIMIT, 2) },
    {
      id: "volume", head: <>Volume <span className="mono">14d</span></>, w: "120px", hideBelow: "xl", sort: (d) => d.emails ?? 0,
      cell: (d) => d.outbox?.volume_14d?.length
        ? <MiniBars values={d.outbox.volume_14d} label={`${d.name} volume, last 14 days`} />
        : <Num className="text-[12.5px] text-muted">{(d.emails ?? 0).toLocaleString("en-US")}</Num>,
    },
    {
      id: "last", head: "Last sent", w: "96px", right: true, hideBelow: "md",
      sort: (d) => parseTime(d.outbox?.last_sent_at ?? d.last_sent_at)?.getTime() ?? 0,
      cell: (d) => <Time value={d.outbox?.last_sent_at ?? d.last_sent_at} className="text-[12.5px] text-muted" />,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Domains"
        sub="Sending domains configured in Cloudflare Email Service, with warmup and reputation."
        actions={
          <>
            <ApiButton title="List domains" requests={{ method: "GET", path: "/domains" }} />
            <Button icon={<Plus size={14} weight="bold" />} onClick={() => setAdding(true)}>Add domain</Button>
          </>
        }
      />
      {(all?.length ?? 0) > 0 && (
        <Toolbar refreshing={res.refreshing} failed={!!res.err && !!all}>
          <SearchInput value={q} onChange={(v) => setQ(v || null)} placeholder="Search domains" />
        </Toolbar>
      )}
      <DataTable
        rows={rows} rowKey={(d) => d.id ?? d.name} cols={cols} loading={res.loading} skeletonRows={4} noun="domain"
        error={res.err} onRetry={res.reload} errorTitle="Couldn't load domains"
        rowHref={(d) => `/domains/${encodeURIComponent(d.name)}`} rowLabel={(d) => `Open ${d.name}`}
        filtered={!!q.trim()} onClearFilters={() => setQ(null)}
        sparse={{ text: <>Add more domains in Cloudflare → Email Service.</>, link: <button type="button" className="link" onClick={() => setAdding(true)}>How it works →</button> }}
        empty={
          <Empty
            title="No sending domains yet"
            description={<>Outbox lists a domain after you onboard it in Cloudflare Email Service and send from it. Each new domain starts a warmup at <Num>300</Num> emails a day.</>}
            action={<Button variant="primary" icon={<Plus size={14} weight="bold" />} onClick={() => setAdding(true)}>Add domain</Button>}
            secondary={<Button variant="ghost" to="/setup">Open Setup →</Button>}
          />
        }
      />
      <AddDomainDrawer open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

export default Domains;
