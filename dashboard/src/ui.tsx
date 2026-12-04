import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Check, Copy, Warning } from "@phosphor-icons/react";
import { abs, rel } from "./format";
import type { Status } from "./api";

export const stagger = (i: number): CSSProperties => ({ ["--i" as string]: i });

export function StatusBadge({ status }: { status: Status | string }) {
  return (
    <span className={`badge b-${status}`}>
      <i />
      {String(status).replace("_", " ")}
    </span>
  );
}

export function Skeleton({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return <div className={`skeleton ${className}`} style={style} aria-hidden />;
}

export function Time({ value, className = "" }: { value?: string | null; className?: string }) {
  if (!value) return <span className={`mono text-faint ${className}`}>never</span>;
  return (
    <time className={`mono ${className}`} title={abs(value)} dateTime={value}>
      {rel(value)}
    </time>
  );
}

export function useCopy() {
  const [done, setDone] = useState(false);
  const t = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(t.current), []);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch { /* ignore */ }
      ta.remove();
    }
    setDone(true);
    window.clearTimeout(t.current);
    t.current = window.setTimeout(() => setDone(false), 1600);
  };
  return { done, copy };
}

export function CopyButton({ text, label, className = "" }: { text: string; label?: string; className?: string }) {
  const { done, copy } = useCopy();
  return (
    <button
      type="button"
      className={`btn btn-ghost btn-sm ${label ? "" : "btn-icon"} ${className}`}
      onClick={(e) => { e.stopPropagation(); copy(text); }}
      aria-label={label ?? "Copy"}
      title="Copy"
    >
      {done ? <Check size={14} weight="bold" className="text-accent" /> : <Copy size={14} />}
      {label && <span>{done ? "Copied" : label}</span>}
    </button>
  );
}

export function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const { done, copy } = useCopy();
  return (
    <div className="relative group">
      <div className="absolute right-2 top-2 flex items-center gap-2">
        {lang && <span className="eyebrow">{lang}</span>}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => copy(code)}>
          {done ? <Check size={13} weight="bold" className="text-accent" /> : <Copy size={13} />}
          {done ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="code" style={{ paddingTop: 40 }}>{code}</pre>
    </div>
  );
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pb-8 reveal">
      <div className="min-w-0">
        <h1 className="display text-[36px]">{title}</h1>
        {sub && <p className="text-muted mt-3 max-w-[60ch] leading-relaxed">{sub}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}

export function ErrorLine({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex items-start gap-2 text-danger text-[13px] py-2 pop-in">
      <Warning size={16} weight="bold" className="mt-[2px] flex-none" />
      <span className="min-w-0 break-words">{message}</span>
      {onRetry && <button className="underline underline-offset-2 ml-1" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="py-14 reveal max-w-[560px]">
      <div className="mb-5 h-px w-10 bg-line-strong" />
      <h2 className="text-[20px] font-semibold tracking-tight">{title}</h2>
      {children && <div className="text-muted mt-2 leading-relaxed">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function RowsSkeleton({ rows = 6, cols = [2, 3, 1, 1] }: { rows?: number; cols?: number[] }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-6 py-[14px] border-b border-line">
          {cols.map((c, i) => (
            <Skeleton key={i} className="h-3" style={{ flex: c, opacity: 1 - r * 0.1 }} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onChange(!checked); }}
      className="relative h-[20px] w-[36px] rounded-full flex-none border transition-colors duration-300 disabled:opacity-50"
      style={{ background: checked ? "#ececef" : "var(--sunk)", borderColor: checked ? "#ececef" : "var(--line-strong)", transitionTimingFunction: "var(--ease)" }}
    >
      <span
        className="absolute top-[2px] left-[2px] h-[14px] w-[14px] rounded-full transition-transform duration-300"
        style={{ background: checked ? "#0a0a0c" : "var(--muted)", transform: checked ? "translateX(16px)" : "none", transitionTimingFunction: "var(--ease)" }}
      />
    </button>
  );
}

/** Two-step inline confirm so destructive actions are never one click. */
export function ConfirmButton({ label, onConfirm, busy }: { label: string; onConfirm: () => void; busy?: boolean }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return <button type="button" className="btn btn-danger btn-sm" onClick={(e) => { e.stopPropagation(); setAsking(true); }}>{label}</button>;
  }
  return (
    <span className="inline-flex items-center gap-1 pop-in" onClick={(e) => e.stopPropagation()}>
      <span className="text-[12px] text-muted mr-1">Sure?</span>
      <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={onConfirm}>Yes, {label.toLowerCase()}</button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsking(false)}>Cancel</button>
    </span>
  );
}

/** One-time secret reveal with strong warning. */
export function SecretOnce({ title, secret, onDismiss }: { title: string; secret: string; onDismiss: () => void }) {
  return (
    <section className="py-5 px-6 mb-8 rounded-[24px] border border-warn/30 pop-in" style={{ background: "var(--warn-soft)" }}>
      <div className="flex items-start gap-2 text-warn font-medium">
        <Warning size={16} weight="bold" className="mt-[3px] flex-none" />
        <span>{title}</span>
      </div>
      <p className="text-[13px] text-muted mt-1">This is the only time it is shown. Store it somewhere safe before you leave this page.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="mono text-[13px] break-all px-3 py-[7px] rounded-xl bg-sunk border border-line select-all flex-1 min-w-[220px]">{secret}</code>
        <CopyButton text={secret} label="Copy" className="!border-line-strong" />
        <button className="btn btn-sm" onClick={onDismiss}>I have saved it</button>
      </div>
    </section>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
      {hint && <p className="text-[12px] text-faint mt-[6px]">{hint}</p>}
    </div>
  );
}
