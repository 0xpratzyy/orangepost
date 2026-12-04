import { useId, useState } from "react";
import { num } from "./format";

const W = 300, H = 52, PT = 8, PB = 4;

/** Smooth area sparkline. Safe for all-zero / flat / sparse series. */
export function Spark({ values, labels, color }: { values: number[]; labels: string[]; color: string }) {
  const id = useId().replace(/:/g, "");
  const [hover, setHover] = useState<number | null>(null);
  const n = values.length;
  const min = Math.min(...values), max = Math.max(...values);
  const flat = max === min;
  const y = (v: number) => (flat ? H * 0.74 : PT + (1 - (v - min) / (max - min)) * (H - PT - PB));
  const x = (i: number) => (n <= 1 ? W / 2 : (i / (n - 1)) * W);

  let d = "";
  values.forEach((v, i) => {
    if (i === 0) { d = `M${x(0).toFixed(1)},${y(v).toFixed(1)}`; return; }
    const cx = (x(i - 1) + x(i)) / 2;
    d += ` C${cx.toFixed(1)},${y(values[i - 1]!).toFixed(1)} ${cx.toFixed(1)},${y(v).toFixed(1)} ${x(i).toFixed(1)},${y(v).toFixed(1)}`;
  });
  const area = `${d} L${W},${H} L0,${H} Z`;
  // At rest, mark the peak (latest one on ties) instead of the clipped last point.
  const peak = values.reduce((best, v, i) => (v >= values[best]! ? i : best), 0);
  const idx = hover ?? (flat ? Math.floor((n - 1) * 0.7) : peak);
  const prev = idx > 0 ? values[idx - 1]! : null;
  const diff = prev == null ? null : values[idx]! - prev;
  const label = diff == null ? "—" : diff === 0 ? "0" : `${diff > 0 ? "+" : "−"}${num(Math.abs(diff))}`;
  const lp = (x(idx) / W) * 100;

  return (
    <div className="relative h-[52px] w-full">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 w-full h-full" aria-hidden>
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.32" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
          <clipPath id={`c${id}`}><rect className="spark-wipe" x={0} y={0} width={W} height={H} /></clipPath>
        </defs>
        <path d={area} fill={`url(#g${id})`} className="fade-in" style={{ animationDelay: "500ms", animationDuration: "0.9s" }} />
        <path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" vectorEffect="non-scaling-stroke" clipPath={`url(#c${id})`} />
        <rect x={0} y={0} width={W} height={H} fill="transparent"
          onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.min(n - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (n - 1))))); }}
          onPointerLeave={() => setHover(null)} />
      </svg>
      <span className="absolute pointer-events-none h-[7px] w-[7px] rounded-full" style={{ left: `${Math.min(96, Math.max(4, lp))}%`, top: `${Math.max(10, (y(values[idx]!) / H) * 100)}%`, transform: "translate(-50%,-50%)", background: "#0a0a0c", boxShadow: `0 0 0 1.5px ${color}, 0 0 0 4px rgba(255,255,255,0.06)` }} />
      {hover != null && (
        <span className="absolute pointer-events-none mono text-[11px] rounded-full px-2 py-[2px] bg-[#1d1d22] border border-line-strong whitespace-nowrap pop-in" style={{ left: `${Math.min(86, Math.max(14, lp))}%`, top: 0, transform: "translateX(-50%)" }}>
          <span className="text-faint">{labels[idx]?.slice(5)} </span>{label}
        </span>
      )}
    </div>
  );
}
