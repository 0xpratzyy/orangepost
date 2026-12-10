import { useState, type ReactNode } from "react";
import { CheckCircle, Cloud, CursorClick, Eye, EyeSlash, PaperPlaneTilt, Tray, WarningCircle } from "@phosphor-icons/react";
import { saveToken, useAuth } from "./api";
import { BrandMark, Button, Field, StatusTile, type Tone } from "./ui";

/* ---------- decorative delivery trace (static data, aria-hidden) ---------- */

interface Node { label: string; at: string; tone: Tone; icon: ReactNode }
const HOPS: { title: string; sub: string; nodes: Node[] }[] = [
  {
    title: "Outbox", sub: "queue · outbox-send",
    nodes: [
      { label: "Queued", at: "Dec 9 · 14:03:09", tone: "neutral", icon: <Tray size={15} /> },
      { label: "Sent", at: "Dec 9 · 14:03:10", tone: "neutral", icon: <PaperPlaneTilt size={15} /> },
    ],
  },
  {
    title: "Cloudflare Email Service", sub: "message 01JF3K…Q8",
    nodes: [{ label: "Accepted", at: "Dec 9 · 14:03:10", tone: "neutral", icon: <Cloud size={15} /> }],
  },
  {
    title: "Recipient server", sub: "gmail-smtp-in.l.google.com",
    nodes: [
      { label: "Delivered", at: "Dec 9 · 14:03:11", tone: "accent", icon: <CheckCircle size={15} /> },
      { label: "Opened", at: "Dec 9 · 14:19:42", tone: "accent", icon: <Eye size={15} /> },
      { label: "Clicked", at: "Dec 9 · 14:20:05", tone: "accent", icon: <CursorClick size={15} /> },
    ],
  },
];

function TraceDemo() {
  return (
    <div className="relative w-full max-w-[760px] px-10 py-16" aria-hidden>
      <div className="absolute inset-0 dot-grid" />
      <div className="relative" style={{ opacity: 0.7 }}>
        <div className="mb-10">
          <div className="eyebrow">Delivery trace</div>
          <div className="text-[15px] font-semibold text-fg mt-1">Your receipt</div>
          <div className="text-[12px] text-muted mt-[2px]">Lumen &lt;hello@mail.example.com&gt; → ines@example.com</div>
        </div>
        <div className="grid grid-cols-[1fr_1fr_1.2fr] gap-8">
          {HOPS.map((h, hi) => (
            <div key={h.title} className="relative min-w-0">
              {hi > 0 && <span className="absolute -left-8 top-[70px] w-8 h-px" style={{ background: "var(--line-strong)" }} />}
              <div className="text-[12px] font-medium text-fg-2 truncate">{h.title}</div>
              <div className="mono text-[11px] text-faint truncate mt-[2px]">{h.sub}</div>
              <div className="relative mt-5 grid gap-5">
                {h.nodes.length > 1 && <span className="absolute left-[15.5px] top-[32px] bottom-[32px] w-px" style={{ background: "var(--line-strong)" }} />}
                {h.nodes.map((n) => (
                  <div key={n.label} className="relative flex items-center gap-3 min-w-0">
                    <StatusTile size={32} tone={n.tone} icon={n.icon} />
                    <div className="min-w-0">
                      <div className="text-[12px] text-fg">{n.label}</div>
                      <div className="mono text-[11px] text-faint">{n.at}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- page ---------- */

export function Login() {
  const { error: kicked } = useAuth();
  const [token, setToken] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = token.trim();
    if (!t) { setErr("Paste your admin token or a full-access API key."); return; }
    setBusy(true); setErr(null);
    // Check the candidate token before committing it, so a rejection keeps this form (and its message) mounted.
    let res: Response;
    try {
      res = await fetch("/stats?days=1", { headers: { Authorization: `Bearer ${t}` } });
    } catch {
      setErr("Couldn't reach this Outbox deployment. Check that the worker is running.");
      setBusy(false);
      return;
    }
    if (res.ok) { saveToken(t); return; }
    let body: { name?: string; message?: string } | null = null;
    try { body = await res.json(); } catch { /* empty body */ }
    setErr(
      res.status === 401 || res.status === 403
        ? body?.name === "restricted_api_key"
          ? "That key is restricted to sending. Use the admin token or a full-access key."
          : body?.name === "weak_admin_token" && body.message
            ? body.message
            : "That token was rejected. Check it and try again."
        : body?.message ?? `Sign-in failed (${res.status}).`,
    );
    setBusy(false);
  }

  const shown = err ?? kicked;
  return (
    <div className="stage">
      <main className="frame !flex-row">
        <section className="flex flex-col justify-center w-full lg:w-[420px] lg:flex-none min-h-[100dvh] lg:min-h-0 pad lg:!pl-16 lg:!pr-10 py-12">
          <form onSubmit={submit} className="w-full max-w-[360px] reveal" noValidate>
            <BrandMark />
            <h1 className="t-h1 mt-10">Sign in</h1>
            <p className="text-[13px] text-muted mt-1 leading-[1.55]">
              Paste the <span className="mono text-fg-2">ADMIN_TOKEN</span> you set with <span className="mono text-fg-2">wrangler secret put</span>.
            </p>
            <Field label="Admin token" htmlFor="admin-token" className="mt-6">
              <div className="relative">
                <input
                  id="admin-token" className="input mono !pr-[38px]" type={show ? "text" : "password"} autoComplete="current-password" spellCheck={false} autoFocus
                  placeholder="ob_… or your admin token" value={token} onChange={(e) => setToken(e.target.value)} aria-invalid={!!shown || undefined}
                  aria-describedby={shown ? "login-error" : undefined}
                />
                <button type="button" className="icon-btn absolute right-[3px] top-1/2 -translate-y-1/2 !w-[26px] !h-[26px]" aria-label={show ? "Hide token" : "Show token"} onClick={() => setShow((s) => !s)}>
                  {show ? <EyeSlash size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </Field>
            <Button type="submit" variant="primary" kbd="↵" busy={busy} className="w-full mt-4 justify-center">Sign in</Button>
            {shown && (
              <p id="login-error" role="alert" className="flex items-start gap-2 text-[12.5px] text-danger mt-3 pop-in">
                <WarningCircle size={14} weight="bold" className="mt-[1px] flex-none" />
                <span className="min-w-0 break-words">{shown}</span>
              </p>
            )}
            <p className="text-[12px] text-faint mt-10 leading-[1.5]">Self-hosted. The token stays in this browser's localStorage.</p>
          </form>
        </section>
        <section className="hidden lg:flex flex-1 items-center justify-center min-w-0 border-l border-line overflow-hidden">
          <TraceDemo />
        </section>
      </main>
    </div>
  );
}

export default Login;
