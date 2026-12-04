import { useEffect, useState } from "react";
import {
  CaretLeft, EnvelopeSimple, Globe, House, Key, List, ListChecks, MagnifyingGlass, SignOut, SquaresFour, WebhooksLogo, X,
} from "@phosphor-icons/react";
import { signOut, useApi, useAuth, type Webhook } from "./api";
import { href, navigate, useRoute } from "./router";
import { Login, Wordmark } from "./Login";
import { Ticker } from "./Ticker";
import { Overview } from "./pages/Overview";
import { Emails } from "./pages/Emails";
import { EmailDetail } from "./pages/EmailDetail";
import { Domains } from "./pages/Domains";
import { ApiKeys } from "./pages/ApiKeys";
import { Webhooks } from "./pages/Webhooks";
import { WebhookDetail } from "./pages/WebhookDetail";
import { Setup } from "./pages/Setup";

type Icon = typeof Key;
const GROUPS: { label: string; items: { to: string; key: string; label: string; Icon: Icon }[] }[] = [
  { label: "Overview", items: [{ to: "/", key: "", label: "Dashboard", Icon: SquaresFour }] },
  { label: "Sending", items: [
    { to: "/emails", key: "emails", label: "Emails", Icon: EnvelopeSimple },
    { to: "/domains", key: "domains", label: "Domains", Icon: Globe },
  ] },
  { label: "Developers", items: [
    { to: "/api-keys", key: "api-keys", label: "API keys", Icon: Key },
    { to: "/webhooks", key: "webhooks", label: "Webhooks", Icon: WebhooksLogo },
  ] },
  { label: "Help", items: [{ to: "/setup", key: "setup", label: "Setup", Icon: ListChecks }] },
];
const CRUMBS: Record<string, [string, string]> = {
  "": ["Overview", "Dashboard"], emails: ["Sending", "Emails"], domains: ["Sending", "Domains"],
  "api-keys": ["Developers", "API keys"], webhooks: ["Developers", "Webhooks"], setup: ["Help", "Setup"],
};
const COLLAPSE_KEY = "outbox.rail";

export function App() {
  const { token } = useAuth();
  return (
    <div className="relative min-h-[100dvh]">
      <div className="atmos" />
      <div className="relative z-[1]">{token ? <Shell /> : <Login />}</div>
    </div>
  );
}

function Shell() {
  const { segs, query } = useRoute();
  const key = segs[0] ?? "";
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(COLLAPSE_KEY) === "1"; } catch { return false; } });
  const [menu, setMenu] = useState(false);
  const hooks = useApi<{ data: Webhook[] }>("/webhooks", 30000);
  const failed = (hooks.data?.data ?? []).reduce((a, h) => a + (h.failed_24h ?? 0), 0);

  useEffect(() => { window.scrollTo({ top: 0 }); setMenu(false); }, [segs.join("/")]);
  const toggle = () => setCollapsed((c) => { try { localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1"); } catch { /* ignore */ } return !c; });

  let page;
  switch (key) {
    case "": page = <Overview />; break;
    case "emails": page = segs[1] ? <EmailDetail key={segs[1]} id={segs[1]} /> : <Emails key={query.toString()} initialStatus={query.get("status") ?? ""} initialQ={query.get("q") ?? ""} />; break;
    case "domains": page = <Domains />; break;
    case "api-keys": page = <ApiKeys />; break;
    case "webhooks": page = segs[1] ? <WebhookDetail key={segs[1]} id={segs[1]} /> : <Webhooks />; break;
    case "setup": page = <Setup />; break;
    default: page = <Overview />;
  }
  const crumb = CRUMBS[key] ?? CRUMBS[""]!;
  const today = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

  return (
    <div className="md:grid" style={{ gridTemplateColumns: `${collapsed ? 84 : 300}px minmax(0,1fr)` }}>
      {/* desktop sidebar */}
      <aside className="sidebar hidden md:flex flex-col sticky top-0 h-[100dvh] px-4 py-6 overflow-y-auto thin-scroll">
        <div className={`flex items-center ${collapsed ? "flex-col gap-4" : "justify-between"}`}>
          <Wordmark sub={!collapsed} tile />
          <button onClick={toggle} className="grid place-items-center h-8 w-8 rounded-[10px] border border-line-strong text-muted hover:text-fg hover:bg-hover transition-colors" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            <CaretLeft size={14} style={{ transform: collapsed ? "rotate(180deg)" : "none", transition: "transform .4s var(--ease)" }} />
          </button>
        </div>
        <div className="h-px bg-line my-6" />
        {!collapsed && <Welcome today={today} />}
        <NavGroups key={String(collapsed)} activeKey={key} collapsed={collapsed} failed={failed} />
        <div className="mt-auto pt-8 flex flex-col gap-3">
          <button onClick={() => signOut()} className="nav-item !h-10" title="Sign out"><SignOut size={19} weight="light" />{!collapsed && "Sign out"}</button>
          {!collapsed && <a href="#" className="px-[14px] text-[12px] text-faint hover:text-muted transition-colors">Open source · MIT</a>}
        </div>
      </aside>

      <div className="min-w-0 flex flex-col min-h-[100dvh]">
        {/* mobile bar */}
        <header className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 h-14 border-b border-line backdrop-blur-xl" style={{ background: "rgba(10,10,12,0.8)" }}>
          <Wordmark tile />
          <button onClick={() => setMenu(true)} className="grid place-items-center h-9 w-9 rounded-[12px] border border-line-strong" aria-label="Open menu"><List size={18} /></button>
        </header>

        <div className="page-panel flex-1 min-w-0 flex flex-col md:mt-3 md:mr-3 md:rounded-t-[28px] md:border md:border-b-0 md:border-line" style={{ background: "rgba(10,10,12,0.55)" }}>
          <TopBar crumb={crumb} detail={segs[1]} />
          <Ticker hooks={hooks.data?.data} />
          <main className="min-w-0 px-4 py-8 md:px-10 md:py-10 flex-1">
            <div className="mx-auto w-full max-w-[1200px]">
              {page}
              <footer className="md:hidden mt-16 pb-4 text-[12px] text-faint"><a href="#">Open source · MIT</a></footer>
            </div>
          </main>
        </div>
      </div>

      {menu && (
        <div className="md:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 fade-in" style={{ background: "rgba(0,0,0,0.55)" }} onClick={() => setMenu(false)} />
          <div className="sheet absolute left-0 top-0 bottom-0 w-[88%] max-w-[340px] px-4 py-5 overflow-y-auto border-r border-line-strong" style={{ background: "#0e0e11" }}>
            <div className="flex items-center justify-between">
              <Wordmark sub tile />
              <button onClick={() => setMenu(false)} className="grid place-items-center h-8 w-8 rounded-[10px] border border-line-strong" aria-label="Close menu"><X size={14} /></button>
            </div>
            <div className="h-px bg-line my-5" />
            <Welcome today={today} />
            <NavGroups activeKey={key} failed={failed} />
            <div className="pt-6 flex flex-col gap-3">
              <button onClick={() => signOut()} className="nav-item !h-10"><SignOut size={19} weight="light" />Sign out</button>
              <a href="#" className="px-[14px] text-[12px] text-faint">Open source · MIT</a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Welcome({ today }: { today: string }) {
  return (
    <div className="px-[6px] mb-2 reveal">
      <div className="display text-[32px]">Welcome back<br />to Outbox</div>
      <div className="text-muted text-[13px] mt-3">Signed in · <span className="mono text-[12px]">{today}</span></div>
    </div>
  );
}

function NavGroups({ activeKey, collapsed, failed }: { activeKey: string; collapsed?: boolean; failed: number }) {
  let n = 0;
  return (
    <nav aria-label="Primary">
      {GROUPS.map((g) => (
        <div key={g.label}>
          {collapsed ? <div className="h-px bg-line my-3" /> : <div className="nav-label">{g.label}</div>}
          <div className="flex flex-col gap-[2px]">
            {g.items.map(({ to, key, label, Icon }) => (
              <a key={key} href={href(to)} className={`nav-item reveal ${collapsed ? "!px-0 justify-center" : ""}`} style={{ ["--i" as string]: n++ }} aria-current={key === activeKey ? "page" : undefined} title={label}>
                <Icon size={20} weight="light" />
                {!collapsed && <span className="flex-1">{label}</span>}
                {!collapsed && key === "webhooks" && (
                  <span className="flex items-center gap-1 mr-2">
                    {failed > 0 && <span className="mono text-[11px] px-[7px] h-[20px] inline-flex items-center rounded-full" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>{failed}</span>}
                    <span className="text-[10px] uppercase tracking-wider px-[7px] h-[20px] inline-flex items-center rounded-full border border-line-strong text-muted">Beta</span>
                  </span>
                )}
              </a>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

function TopBar({ crumb, detail }: { crumb: [string, string]; detail?: string }) {
  const [q, setQ] = useState("");
  const submit = (e: React.FormEvent) => { e.preventDefault(); navigate(`/emails?q=${encodeURIComponent(q.trim())}`); };
  return (
    <div className="flex items-center justify-between gap-4 px-4 md:px-10 h-16 border-b border-line">
      <div className="flex items-center gap-3 text-[13px] min-w-0">
        <a href={href("/")} aria-label="Home" className="text-muted hover:text-fg transition-colors"><House size={17} weight="light" /></a>
        <span className="text-faint">/</span>
        <span className="text-muted hidden sm:inline">{crumb[0]}</span>
        <span className="text-faint hidden sm:inline">/</span>
        <span className={`truncate ${detail ? "text-muted" : "text-fg"}`}>{crumb[1]}</span>
        {detail && <><span className="text-faint">/</span><span className="mono text-[12px] text-fg truncate max-w-[140px]">{detail}</span></>}
      </div>
      <form onSubmit={submit} className="relative w-[150px] sm:w-[260px] flex-none" role="search">
        <MagnifyingGlass size={15} className="absolute left-4 top-[12px] text-faint" />
        <input className="input !rounded-full !pl-10" placeholder="Search emails" aria-label="Search emails" value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
    </div>
  );
}
