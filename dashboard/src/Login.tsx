import { useState } from "react";
import { ArrowRight } from "@phosphor-icons/react";
import { ApiError, api, saveToken, signOut, useAuth } from "./api";
import { ErrorLine, Field } from "./ui";

export function Login() {
  const { error: kicked } = useAuth();
  const [token, setToken] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = token.trim();
    if (!t) { setErr("Paste your admin token or a full-access API key."); return; }
    setBusy(true); setErr(null);
    saveToken(t);
    try {
      await api("/stats?days=1");
    } catch (ex) {
      // 401/403 already signed out via api(); network/other errors need an explicit reset.
      if (!(ex instanceof ApiError) || (ex.status !== 401 && ex.status !== 403)) signOut();
      setErr((ex as Error).message);
      setBusy(false);
    }
  }

  const shown = err ?? kicked;
  return (
    <main className="min-h-[100dvh] grid md:grid-cols-[1.15fr_1fr]">
      <section className="hidden md:flex flex-col justify-between p-12 sidebar">
        <Wordmark sub tile />
        <div className="max-w-[44ch] reveal">
          <p className="display text-[48px]">Your own email API, on your own Cloudflare account.</p>
          <p className="text-muted mt-5 leading-relaxed">Resend-compatible endpoints, queued delivery, signed webhooks. This is the control room: volume, delivery events and keys in one place.</p>
        </div>
        <div className="mono text-[12px] text-faint">POST /emails &rarr; queue &rarr; Cloudflare Email Service</div>
      </section>
      <section className="flex flex-col justify-center px-6 py-12 md:px-16">
        <div className="md:hidden mb-10"><Wordmark sub tile /></div>
        <form onSubmit={submit} className="w-full max-w-[380px] reveal" style={{ ["--i" as string]: 1 }}>
          <h1 className="display text-[32px]">Sign in</h1>
          <p className="text-muted mt-1 mb-7">Use the <code className="mono text-[12.5px]">ADMIN_TOKEN</code> secret or a full-access API key.</p>
          <Field label="Token">
            <input
              className="input mono" type="password" autoComplete="off" spellCheck={false} autoFocus
              placeholder="paste token" value={token} onChange={(e) => setToken(e.target.value)}
              aria-invalid={!!shown}
            />
          </Field>
          <ErrorLine message={shown ?? undefined} />
          <button className="btn btn-primary w-full mt-4 !h-10" disabled={busy}>
            {busy ? "Checking" : "Continue"} <ArrowRight size={14} weight="bold" />
          </button>
          <p className="text-[12px] text-faint mt-5">Stored in this browser only, and sent as a Bearer header to this origin.</p>
        </form>
      </section>
    </main>
  );
}

export function Wordmark({ sub, tile }: { sub?: boolean; tile?: boolean }) {
  return (
    <div className="flex items-center gap-3 min-w-0">
      <span className={tile ? "tile h-10 w-10 !rounded-[13px]" : ""}>
        <svg width="20" height="20" viewBox="0 0 32 32" aria-hidden>
          <path d="M5 18h7l2 4h4l2-4h7v-3l-4-9H9l-4 9z" fill="none" stroke="var(--fg)" strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M5 18v7h22v-7" fill="none" stroke="var(--fg)" strokeWidth="2.4" strokeLinejoin="round" opacity="0.55" />
        </svg>
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block font-semibold tracking-tight text-[16px]">Outbox</span>
        {sub && <span className="block text-[12px] text-muted">Email on Cloudflare</span>}
      </span>
    </div>
  );
}
