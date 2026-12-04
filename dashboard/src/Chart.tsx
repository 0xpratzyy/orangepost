import { useEffect, useMemo, useRef, useState } from "react";
import type { Stats } from "./api";
import { num } from "./format";

interface Point { day: string; sent: number; delivered: number; bad: number }

export function lastDays(n: number): string[] {
  const out: string[] = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
function niceMax(v: number) {
  if (v <= 4) return 4;
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= v) return m * pow;
  return v;
}

export function VolumeChart({ stats, days = 14 }: { stats?: Stats; days?: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(720);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setW(Math.max(280, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pts: Point[] = useMemo(() => {
    const byDay = new Map((stats?.series ?? []).map((r) => [r.day, r]));
    return lastDays(days).map((day) => {
      const r = byDay.get(day);
      return { day, sent: r?.sent ?? 0, delivered: r?.delivered ?? 0, bad: (r?.bounced ?? 0) + (r?.failed ?? 0) };
    });
  }, [stats, days]);

  const H = 264, m = { l: 40, r: 6, t: 14, b: 26 };
  const iw = w - m.l - m.r, ih = H - m.t - m.b;
  const max = niceMax(Math.max(0, ...pts.map((p) => Math.max(p.sent, p.delivered, p.bad))));
  const band = iw / pts.length;
  const x = (i: number) => m.l + band * i + band / 2;
  const y = (v: number) => m.t + ih - (v / max) * ih;
  const empty = pts.every((p) => p.sent + p.delivered + p.bad === 0);
  const ticks = [0, 1, 2, 3, 4].map((i) => (max / 4) * i);
  const labelEvery = w < 480 ? 3 : w < 640 ? 2 : 1;

  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.delivered).toFixed(1)}`).join(" ");
  const area = `${line} L${x(pts.length - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`;

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.min(pts.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * pts.length)));
    setHover(i);
  };
  const hp = hover != null ? pts[hover] : null;
  const tipW = 168;
  const tipLeft = hover != null ? Math.min(w - tipW - 4, Math.max(m.l, x(hover) - tipW / 2)) : 0;

  return (
    <div ref={wrap} className="relative select-none">
      <svg width={w} height={H} role="img" aria-label={`Email volume for the last ${days} days`} className="block overflow-visible">
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={m.l} x2={w - m.r} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeDasharray={i === 0 ? undefined : "2 4"} />
            <text x={m.l - 8} y={y(t) + 3.5} textAnchor="end" className="mono" fontSize="10.5" fill="var(--faint)">
              {t >= 1000 ? `${t / 1000}k` : Math.round(t * 10) / 10}
            </text>
          </g>
        ))}

        {pts.map((p, i) => {
          const bw = Math.max(6, band * 0.58);
          const isH = hover === i;
          return (
            <g key={p.day}>
              <rect
                x={x(i) - bw / 2} y={y(p.sent)} width={bw} height={Math.max(0, y(0) - y(p.sent))} rx={2}
                fill="var(--bar)" opacity={hover != null && !isH ? 0.55 : 1}
                style={{ transformBox: "fill-box", transformOrigin: "bottom", animation: `grow 0.8s var(--ease) both`, animationDelay: `${i * 35}ms`, transition: "opacity .2s var(--ease)" }}
              />
              {p.bad > 0 && (
                <rect
                  x={x(i) - bw * 0.22} y={y(p.bad)} width={bw * 0.44} height={Math.max(0, y(0) - y(p.bad))} rx={1.5}
                  fill="var(--danger)"
                  style={{ transformBox: "fill-box", transformOrigin: "bottom", animation: `grow 0.8s var(--ease) both`, animationDelay: `${i * 35 + 120}ms` }}
                />
              )}
            </g>
          );
        })}

        <g className="fade-in" style={{ animationDelay: "500ms" }}>
          <path d={area} fill="var(--accent)" opacity={0.1} />
          <path d={line} fill="none" stroke="var(--accent)" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
          {pts.map((p, i) => (
            <circle key={p.day} cx={x(i)} cy={y(p.delivered)} r={hover === i ? 4 : 2.25} fill="var(--bg)" stroke="var(--accent)" strokeWidth={1.5} />
          ))}
        </g>

        {pts.map((p, i) =>
          i % labelEvery === (pts.length - 1) % labelEvery ? (
            <text key={p.day} x={x(i)} y={H - 6} textAnchor="middle" className="mono" fontSize="10.5" fill={hover === i ? "var(--fg)" : "var(--faint)"}>
              {p.day.slice(5)}
            </text>
          ) : null,
        )}

        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={m.t} y2={y(0)} stroke="var(--line-strong)" />}
        <rect x={m.l} y={0} width={iw} height={H - m.b} fill="transparent" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)} style={{ touchAction: "pan-y" }} />
      </svg>

      {empty && (
        <div className="absolute inset-x-0 top-[34%] text-center pointer-events-none px-8 fade-in">
          <div className="text-[13px] text-muted">No sends in this window yet.</div>
          <div className="text-[12px] text-faint mt-1">
            <a href="#/setup" className="pointer-events-auto text-fg underline underline-offset-2">Send a first email</a> and it will draw here.
          </div>
        </div>
      )}

      {hp && (
        <div className="absolute pointer-events-none pop-in rounded-md border border-line-strong bg-bg px-3 py-2 text-[12px]" style={{ left: tipLeft, top: 0, width: tipW, boxShadow: "0 8px 24px -12px rgb(0 0 0 / 0.25)" }}>
          <div className="mono text-faint mb-1">{hp.day}</div>
          <Row color="var(--bar)" label="Sent" v={hp.sent} />
          <Row color="var(--accent)" label="Delivered" v={hp.delivered} />
          <Row color="var(--danger)" label="Bounced + failed" v={hp.bad} />
        </div>
      )}
    </div>
  );
}

function Row({ color, label, v }: { color: string; label: string; v: number }) {
  return (
    <div className="flex items-center justify-between gap-3 leading-[1.7]">
      <span className="flex items-center gap-2 text-muted"><i className="inline-block h-[7px] w-[7px] rounded-[2px]" style={{ background: color }} />{label}</span>
      <span className="mono text-fg">{num(v)}</span>
    </div>
  );
}

export function Legend() {
  const item = (c: string, l: string, line?: boolean) => (
    <span className="flex items-center gap-2 text-[12px] text-muted">
      <i className="inline-block" style={{ background: c, width: line ? 14 : 8, height: line ? 2 : 8, borderRadius: 2 }} />
      {l}
    </span>
  );
  return <div className="flex flex-wrap gap-x-5 gap-y-1">{item("var(--bar)", "Sent")}{item("var(--accent)", "Delivered", true)}{item("var(--danger)", "Bounced + failed")}</div>;
}
