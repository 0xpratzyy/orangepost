import { useMemo, useState, type ReactNode } from "react";
import { CaretUpDown } from "@phosphor-icons/react";
import type { Email } from "./api";
import { parseTime, recipients } from "./format";
import { navigate } from "./router";
import { RowsSkeleton, StatusBadge, Time, stagger } from "./ui";

const COLS = "grid-cols-[44px_minmax(0,1.2fr)_minmax(0,1.6fr)_90px_136px]";
type Key = "recipient" | "time" | "status";

export function Avatar({ name }: { name: string }) {
  return <span className="tile h-9 w-9 text-[13px] font-medium uppercase text-fg">{(name.match(/[a-z0-9]/i)?.[0] ?? "?")}</span>;
}

export function EmailsTable({ rows, loading, empty, offset = 0, dim }: { rows?: Email[]; loading?: boolean; empty?: ReactNode; offset?: number; dim?: boolean }) {
  const [sort, setSort] = useState<{ k: Key; dir: 1 | -1 } | null>(null);
  const list = useMemo(() => {
    const r = [...(rows ?? [])];
    if (!sort) return r;
    const val = (e: Email) => sort.k === "recipient" ? (e.to[0] ?? "") : sort.k === "status" ? e.status : (parseTime(e.created_at)?.getTime() ?? 0);
    return r.sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0) * sort.dir);
  }, [rows, sort]);
  const th = (k: Key, label: string, right?: boolean) => (
    <button type="button" className={right ? "justify-self-end" : "justify-self-start"} onClick={() => setSort((s) => (s?.k === k ? { k, dir: (s.dir * -1) as 1 | -1 } : { k, dir: 1 }))}>
      {label}<CaretUpDown size={11} />
    </button>
  );

  return (
    <div className="panel">
      <div className="scroll-x thin-scroll">
        <div className="min-w-[760px]">
          <div className={`th ${COLS} gap-x-5`}>
            <span>#</span>{th("recipient", "Recipient")}<span>Subject</span>{th("time", "Time", true)}{th("status", "Status")}
          </div>
          {loading && !rows ? <div className="px-6"><RowsSkeleton rows={5} cols={[1, 3, 4, 1, 2]} /></div> : list.length === 0 ? <div className="px-8">{empty}</div> : (
            <ul style={{ opacity: dim ? 0.55 : 1, transition: "opacity .25s var(--ease)" }}>
              {list.map((e, i) => {
                const r = recipients(e.to);
                return (
                  <li key={e.id} tabIndex={0} role="link" onClick={() => navigate(`/emails/${e.id}`)} onKeyDown={(ev) => ev.key === "Enter" && navigate(`/emails/${e.id}`)}
                    className={`tr trow trow-link ${COLS} gap-x-5 h-16 reveal`} style={stagger(Math.min(i, 12))}>
                    <span className="mono text-[12px] text-faint">#{offset + i + 1}</span>
                    <span className="flex items-center gap-3 min-w-0">
                      <Avatar name={r.first} />
                      <span className="mono text-[13px] truncate">{r.first}{r.more > 0 && <span className="text-faint"> +{r.more}</span>}</span>
                    </span>
                    <span className="truncate text-muted">{e.subject || <span className="text-faint">(no subject)</span>}</span>
                    <Time value={e.created_at} className="text-[12px] text-muted text-right" />
                    <span><StatusBadge status={e.status} /></span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
