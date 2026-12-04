import { useEffect, useState } from "react";
import { CaretLeft, CaretRight, MagnifyingGlass, X } from "@phosphor-icons/react";
import { STATUSES, useApi, type EmailList } from "../api";
import { EmailsTable } from "../EmailsTable";
import { CodeBlock, Empty, ErrorLine, PageHeader, stagger } from "../ui";

export const FIRST_EMAIL_CURL = `curl -X POST ${location.origin}/emails \\
  -H "Authorization: Bearer $OUTBOX_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "from": "Acme <hello@yourdomain.com>",
    "to": ["you@example.com"],
    "subject": "Hello from Outbox",
    "html": "<p>It works.</p>"
  }'`;

const LIMIT = 20;

export function Emails({ initialStatus, initialQ = "" }: { initialStatus: string; initialQ?: string }) {
  const [input, setInput] = useState(initialQ);
  const [q, setQ] = useState(initialQ);
  const [status, setStatus] = useState(STATUSES.includes(initialStatus as never) ? initialStatus : "");
  const [cursor, setCursor] = useState<{ after?: string; before?: string }>({});

  useEffect(() => {
    const t = window.setTimeout(() => { setQ(input.trim()); setCursor({}); }, 300);
    return () => window.clearTimeout(t);
  }, [input]);

  const params = new URLSearchParams({ limit: String(LIMIT) });
  if (cursor.after) params.set("after", cursor.after);
  if (cursor.before) params.set("before", cursor.before);
  if (status) params.set("status", status);
  if (q) params.set("q", q);
  const { data, error, loading, reload } = useApi<EmailList>(`/emails?${params}`);

  const rows = data?.data ?? [];
  const hasPrev = cursor.after ? true : cursor.before ? !!data?.has_more : false;
  const hasNext = cursor.before ? true : !!data?.has_more;
  const filtered = !!(q || status);
  const first = rows[0]?.id, last = rows[rows.length - 1]?.id;

  return (
    <div>
      <PageHeader title="Emails" sub="Everything sent through the API, newest first." />

      <div className="flex flex-wrap items-center gap-3 pb-4 reveal" style={stagger(1)}>
        <div className="relative w-full sm:w-[320px]">
          <MagnifyingGlass size={14} className="absolute left-4 top-[13px] text-faint" />
          <input className="input !rounded-full !pl-10 !pr-10" placeholder="Search subject, recipient, id" value={input} onChange={(e) => setInput(e.target.value)} aria-label="Search emails" />
          {input && <button className="absolute right-2 top-[6px] btn btn-ghost btn-icon" aria-label="Clear search" onClick={() => setInput("")}><X size={12} /></button>}
        </div>
        <div className="seg" role="group" aria-label="Filter by status">
          {["", ...STATUSES].map((s) => (
            <button key={s || "all"} aria-pressed={status === s} onClick={() => { setStatus(s); setCursor({}); }}>{s ? s.replace("_", " ") : "All"}</button>
          ))}
        </div>
      </div>

      <ErrorLine message={error} onRetry={reload} />

      <EmailsTable
        rows={data?.data} loading={loading} dim={loading && !!data}
        empty={filtered ? (
          <Empty title="No emails match">
            Nothing found{q && <> for <span className="mono">"{q}"</span></>}{status && <> with status <span className="mono">{status}</span></>}. Try a broader search or clear the filter.
          </Empty>
        ) : (
          <Empty title="No emails yet">
            Send one through the API and it lands here within a moment. Replace the domain with one you onboarded in Cloudflare Email Service.
            <div className="mt-5 text-fg"><CodeBlock code={FIRST_EMAIL_CURL} lang="curl" /></div>
            <p className="mt-4 text-[13px]">Need a key first? <a className="text-fg underline underline-offset-2" href="#/api-keys">Create an API key</a>.</p>
          </Empty>
        )}
      />

      {rows.length > 0 && (
        <div className="flex items-center justify-between pt-4">
          <span className="mono text-[12px] text-faint">{rows.length} shown</span>
          <div className="flex gap-2">
            <button className="btn btn-sm" disabled={!hasPrev || loading} onClick={() => first && setCursor({ before: first })}><CaretLeft size={12} /> Newer</button>
            <button className="btn btn-sm" disabled={!hasNext || loading} onClick={() => last && setCursor({ after: last })}>Older <CaretRight size={12} /></button>
          </div>
        </div>
      )}
    </div>
  );
}
