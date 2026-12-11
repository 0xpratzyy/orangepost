import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import {
  ArrowSquareOut, BookOpen, CaretDoubleLeft, Copy, DotsThreeVertical, Globe, List as ListIcon, ListChecks, MagnifyingGlass, SignOut, X,
} from "@phosphor-icons/react";
import {
  broadcastsApi, settingsApi, signOut, useApi, useAuth,
  type BroadcastListItem, type Domain, type List, type SetupStatus, type Stats, type Webhook,
} from "./api";
import { parseTime, rel } from "./format";
import { href, navigate, useRoute } from "./router";
import { CommandPalette, NAV, pushRecent } from "./CommandPalette";
import { BrandMark, BrandTile } from "./components/Brand";
import { Menu } from "./components/Menu";
import { Skeleton, ErrorState, OfflineBand } from "./components/Feedback";
import { Toaster } from "./components/Toast";
import { overlayOpen } from "./components/Overlay";
import { replaceRoute } from "./components/query";
import { healthColor } from "./components/Status";
import { PageHeader } from "./components/Layout";
import { Button } from "./components/Button";

import Login from "./Login";

/* Pages are code-split. Page modules may export either `default` or a named component; take whichever exists.
 * To add a page: add `Name: lazyPage(() => import("./pages/Name"), "Name")` below and a case in useRouteElement().
 * Login and the shell stay eager so the first paint needs no extra request. */
type AnyPage = ComponentType<any>;
function lazyPage(load: () => Promise<object>, name: string): AnyPage {
  const Lazy = lazy(async () => {
    const m = (await load()) as Record<string, unknown>;
    const c = (m.default ?? m[name]) as AnyPage | undefined;
    return { default: c ?? (() => <PageHeader title={name} sub="This page has not been built yet." />) };
  });
  return Lazy as AnyPage;
}
const P = {
  Overview: lazyPage(() => import("./pages/Overview"), "Overview"),
  Emails: lazyPage(() => import("./pages/Emails"), "Emails"),
  EmailDetail: lazyPage(() => import("./pages/EmailDetail"), "EmailDetail"),
  Broadcasts: lazyPage(() => import("./pages/Broadcasts"), "Broadcasts"),
  BroadcastComposer: lazyPage(() => import("./pages/BroadcastComposer"), "BroadcastComposer"),
  BroadcastDetail: lazyPage(() => import("./pages/BroadcastDetail"), "BroadcastDetail"),
  Templates: lazyPage(() => import("./pages/Templates"), "Templates"),
  TemplateDetail: lazyPage(() => import("./pages/TemplateDetail"), "TemplateDetail"),
  Audience: lazyPage(() => import("./pages/Audience"), "Audience"),
  ContactDetail: lazyPage(() => import("./pages/ContactDetail"), "ContactDetail"),
  Import: lazyPage(() => import("./pages/Import"), "Import"),
  Suppressions: lazyPage(() => import("./pages/Suppressions"), "Suppressions"),
  Domains: lazyPage(() => import("./pages/Domains"), "Domains"),
  DomainDetail: lazyPage(() => import("./pages/DomainDetail"), "DomainDetail"),
  Webhooks: lazyPage(() => import("./pages/Webhooks"), "Webhooks"),
  WebhookDetail: lazyPage(() => import("./pages/WebhookDetail"), "WebhookDetail"),
  ApiKeys: lazyPage(() => import("./pages/ApiKeys"), "ApiKeys"),
  Settings: lazyPage(() => import("./pages/Settings"), "Settings"),
  Logs: lazyPage(() => import("./pages/Logs"), "Logs"),
  Usage: lazyPage(() => import("./pages/Usage"), "Usage"),
  ReceivedDetail: lazyPage(() => import("./pages/Received"), "ReceivedDetail"),
  Setup: lazyPage(() => import("./pages/Setup"), "Setup"),
  Onboarding: lazyPage(() => import("./pages/Onboarding"), "Onboarding"),
};

/* Suspense fallback while a page chunk loads: a header and list rows, same rhythm as the real pages. */
function PageFallback() {
  return (
    <div className="pad pt-6" aria-busy="true" aria-label="Loading page">
      <Skeleton w={160} h={22} />
      <div className="mt-2"><Skeleton w={280} h={12} i={1} /></div>
      <div className="grid gap-3 mt-8">
        {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} h={34} i={i} />)}
      </div>
    </div>
  );
}

const REPO = "https://github.com/0xpratzyy/outbox";
const RAIL_KEY = "outbox.rail";
const DAY = 86400e3;
const MAX_DOMAINS = 5;

export function App() {
  const { token } = useAuth();
  return (
    <>
      {token ? <Shell /> : <Login />}
      <Toaster />
    </>
  );
}
export default App;

/* =====================================================================================
 * routing
 * ===================================================================================== */

function useRouteElement(): { el: ReactNode; key: string } {
  const { segs, query } = useRoute();
  const [s0 = "", s1, s2, s3] = segs;
  const base = { segs, query };
  const page = (C: AnyPage, props: Record<string, unknown> = {}, key = s0) => ({ el: <C key={key} {...base} {...props} />, key });

  switch (s0) {
    case "":
      return page(P.Overview);
    case "emails":
      if (s1 === "receiving" && s2) return page(P.ReceivedDetail, { id: s2 }, `received:${s2}`);
      return s1
        ? page(P.EmailDetail, { id: s1 }, `email:${s1}`)
        : page(P.Emails, { initialStatus: query.get("status") ?? "", initialQ: query.get("q") ?? "" });
    case "broadcasts":
      if (s1 === "new") return { el: <NewBroadcast key="new" />, key: "broadcast:new" };
      if (s1 && s2 === "edit") return page(P.BroadcastComposer, { id: s1 }, `compose:${s1}`);
      if (s1) return page(P.BroadcastDetail, { id: s1 }, `broadcast:${s1}`);
      return page(P.Broadcasts);
    case "templates":
      return s1 ? page(P.TemplateDetail, { id: s1, edit: s2 === "edit" }, `template:${s1}`) : page(P.Templates);
    case "contacts":
      return s1 ? page(P.ContactDetail, { id: s1 }, `contact:${s1}`) : page(P.Audience, { tab: "contacts" }, "audience");
    case "audience":
      if (s1 === "import") return page(P.Import, {}, "import");
      if (s1 === "contacts" && s2) return page(P.ContactDetail, { id: s2 }, `contact:${s2}`);
      // tabs: contacts | segments | topics | properties; segments/:id is handled by the Audience page
      return page(P.Audience, { tab: s1 ?? "contacts", id: s2, sub: s3 }, "audience");
    case "suppressions":
      return page(P.Suppressions);
    case "domains":
      return s1 ? page(P.DomainDetail, { id: s1, name: s1 }, `domain:${s1}`) : page(P.Domains);
    case "webhooks":
      return s1 ? page(P.WebhookDetail, { id: s1 }, `webhook:${s1}`) : page(P.Webhooks);
    case "api-keys":
      return page(P.ApiKeys);
    case "settings":
      return page(P.Settings);
    case "logs":
      return page(P.Logs);
    case "usage":
      return page(P.Usage);
    case "setup":
      return page(P.Setup);
    case "welcome":
      return page(P.Onboarding);
    default:
      return { el: <RouteNotFound />, key: "404" };
  }
}

function RouteNotFound() {
  return (
    <div className="pad pt-6">
      <h1 className="t-h1">Page not found</h1>
      <p className="text-[13px] text-muted mt-1">There is nothing at <span className="mono text-fg-2">{window.location.hash || "#/"}</span>.</p>
      <div className="mt-4"><Button to="/">Back to Overview</Button></div>
    </div>
  );
}

/* #/broadcasts/new: create an empty draft, then replace the route with its editor. */
let draftInFlight: Promise<{ id: string }> | null = null;
function NewBroadcast() {
  const [err, setErr] = useState<unknown>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    draftInFlight ??= broadcastsApi.createDraft("Untitled").finally(() => { window.setTimeout(() => { draftInFlight = null; }, 1500); });
    draftInFlight
      .then((r) => {
        if (!alive) return;
        if (!r?.id) throw new Error("The API did not return a broadcast id.");
        replaceRoute(`/broadcasts/${r.id}/edit`);
      })
      .catch((e) => { if (alive) setErr(e); });
    return () => { alive = false; };
  }, [n]);
  return (
    <>
      <PageHeader title="New broadcast" back={{ to: "/broadcasts", label: "Broadcasts" }} />
      <div className="pad">
        {err ? (
          <ErrorState title="Couldn't create a draft" error={err} onRetry={() => { setErr(null); setN((x) => x + 1); }} />
        ) : (
          <div className="grid gap-3 max-w-[560px]" aria-busy="true" aria-label="Creating draft">
            <Skeleton w="60%" h={14} /><Skeleton w="90%" h={32} /><Skeleton w="75%" h={32} /><Skeleton h={160} />
          </div>
        )}
      </div>
    </>
  );
}

/* =====================================================================================
 * shell
 * ===================================================================================== */

function readRail() { try { return localStorage.getItem(RAIL_KEY) === "1"; } catch { return false; } }

function Shell() {
  const { segs } = useRoute();
  const path = segs.join("/");
  const active = segs[0] === "contacts" ? "audience" : segs[0] ?? "";
  // The broadcast composer is a full-screen editor: no sidebar or mobile header behind it.
  // The welcome flow is full-screen too.
  const focus = (segs[0] === "broadcasts" && segs[2] === "edit") || segs[0] === "welcome";
  const route = useRouteElement();
  const [rail, setRail] = useState(readRail);
  const [sheet, setSheet] = useState(false);
  const [palette, setPalette] = useState(false);
  const pane = useRef<HTMLDivElement>(null);
  const data = useShellData();
  useOnboardingRedirect();

  useEffect(() => {
    pane.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
    setSheet(false);
    pushRecent(segs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  useShortcuts(() => setPalette((p) => !p));
  const closePalette = useCallback(() => setPalette(false), []);
  const toggleRail = () => setRail((c) => { try { localStorage.setItem(RAIL_KEY, c ? "0" : "1"); } catch { /* storage unavailable */ } return !c; });

  return (
    <div className="stage">
      <div className="frame">
        {!focus && <aside
          className="side hidden lg:flex flex-col flex-none h-full overflow-y-auto overflow-x-hidden thin-scroll p-3"
          style={{ width: rail ? "var(--side-w-collapsed)" : "var(--side-w)", transition: "width var(--t-base) var(--ease)" }}
          aria-label="Sidebar"
        >
          <div className={`flex items-center mb-3 ${rail ? "flex-col gap-2" : "justify-between h-[36px]"}`}>
            <a href={href("/")} className="min-w-0 px-[2px]" aria-label="Outbox overview">{rail ? <BrandTile /> : <BrandMark />}</a>
            <button type="button" onClick={toggleRail} className="icon-btn" aria-label={rail ? "Expand sidebar" : "Collapse sidebar"} title={rail ? "Expand sidebar" : "Collapse sidebar"}>
              <CaretDoubleLeft size={14} style={{ transform: rail ? "rotate(180deg)" : "none", transition: "transform var(--t-base) var(--ease)" }} />
            </button>
          </div>
          <SidebarBody rail={rail} active={active} data={data} onSearch={() => setPalette(true)} />
        </aside>}

        <div ref={pane} className="pane flex-1 min-w-0 flex flex-col">
          {!focus && <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-[var(--gut)] h-[52px] border-b border-line bg-side">
            <a href={href("/")} aria-label="Outbox overview"><BrandMark /></a>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setPalette(true)} className="btn btn-ghost btn-icon" aria-label="Search"><MagnifyingGlass size={17} /></button>
              <button type="button" onClick={() => setSheet(true)} className="btn btn-ghost btn-icon" aria-label="Open menu"><ListIcon size={17} /></button>
            </div>
          </header>}
          <OfflineBand />
          <main className="content min-w-0 flex-1 pb-16" key={route.key}>
            <Suspense fallback={<PageFallback />}>{route.el}</Suspense>
          </main>
        </div>
      </div>

      {sheet && (
        <div className="lg:hidden fixed inset-0 z-[65]" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 fade-in" style={{ background: "var(--overlay)" }} onClick={() => setSheet(false)} />
          <div className="sheet absolute left-0 top-0 bottom-0 w-[88%] max-w-[320px] p-3 overflow-y-auto flex flex-col border-r border-line bg-side">
            <div className="flex items-center justify-between h-[36px] mb-3">
              <BrandMark />
              <button type="button" onClick={() => setSheet(false)} className="icon-btn" aria-label="Close menu"><X size={15} /></button>
            </div>
            <SidebarBody rail={false} active={active} data={data} onSearch={() => { setSheet(false); setPalette(true); }} />
          </div>
        </div>
      )}
      {palette && <CommandPalette onClose={closePalette} />}
    </div>
  );
}

/* First load after sign-in: send a not-yet-onboarded install to the welcome flow, once per page load. */
let onboardingChecked = false;
function useOnboardingRedirect() {
  useEffect(() => {
    if (onboardingChecked) return;
    onboardingChecked = true;
    settingsApi.get().then((s) => {
      if (s.onboarded_at == null && !window.location.hash.startsWith("#/welcome")) replaceRoute("/welcome");
    }).catch(() => { /* settings unreachable: stay where we are */ });
  }, []);
}

/* ---------- keyboard: ⌘K, and g-e / g-b / g-c / n-b sequences ---------- */

const SEQ: Record<string, string> = {
  "g o": "/", "g e": "/emails", "g b": "/broadcasts", "g c": "/audience", "g t": "/templates", "g d": "/domains",
  "g w": "/webhooks", "g k": "/api-keys", "g s": "/settings", "n b": "/broadcasts/new",
};

function useShortcuts(togglePalette: () => void) {
  const cb = useRef(togglePalette);
  cb.current = togglePalette;
  useEffect(() => {
    let prefix: string | null = null;
    let timer: number | undefined;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); cb.current(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (overlayOpen() || document.querySelector("[aria-label='Command palette']")) return;
      const k = e.key.toLowerCase();
      if (prefix) {
        const to = SEQ[`${prefix} ${k}`];
        prefix = null;
        window.clearTimeout(timer);
        if (to) { e.preventDefault(); navigate(to); }
        return;
      }
      if (k === "g" || k === "n") {
        prefix = k;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => { prefix = null; }, 1000);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); window.clearTimeout(timer); };
  }, []);
}

/* ---------- sidebar data ---------- */

function useShellData() {
  const domains = useApi<List<Domain>>("/domains", 60000);
  const hooks = useApi<{ data: Webhook[] }>("/webhooks", 60000);
  const day = useApi<Stats>("/stats?days=1", 60000);
  const live = useApi<List<BroadcastListItem>>("/broadcasts?state=running,paused", 30000);
  const setup = useApi<SetupStatus>("/stats/setup", 120000);

  const webhookFails = (hooks.data?.data ?? []).reduce((a, h) => a + (h.failed_24h ?? 0), 0);
  const t = day.data?.totals ?? {};
  const emailFails = (t.bounced ?? 0) + (t.failed ?? 0) + (t.complained ?? 0);
  const liveRows = live.data?.data ?? [];
  const running = liveRows.filter((b) => b.outbox?.state === "running").length;
  const paused = liveRows.filter((b) => b.outbox?.state === "paused").length;
  const required = (setup.data?.checks ?? []).filter((c) => !c.optional);
  const setupDone = required.filter((c) => c.ok).length;
  return { domains, webhookFails, emailFails, running, paused, setupDone, setupTotal: required.length };
}
type ShellData = ReturnType<typeof useShellData>;

/* ---------- sidebar ---------- */

const GROUPS: { label: string | null; keys: string[] }[] = [
  { label: null, keys: [""] },
  { label: "Send", keys: ["emails", "broadcasts", "templates"] },
  { label: "Audience", keys: ["audience", "suppressions"] },
  { label: "Infrastructure", keys: ["domains", "webhooks", "api-keys", "logs", "usage", "settings"] },
];

function SidebarBody({ rail, active, data, onSearch }: { rail: boolean; active: string; data: ShellData; onSearch: () => void }) {
  const meta = (key: string): ReactNode => {
    if (key === "emails" && data.emailFails > 0) return <span className="nav-count-danger" title={`${data.emailFails} bounced, failed or complained in 24h`}>{data.emailFails}</span>;
    if (key === "webhooks" && data.webhookFails > 0) return <span className="nav-count-danger" title={`${data.webhookFails} failed deliveries in 24h`}>{data.webhookFails}</span>;
    if (key === "broadcasts" && (data.running || data.paused)) {
      const warn = data.paused > 0 && !data.running;
      return (
        <span className="nav-meta" title={`${data.running} sending, ${data.paused} paused`}>
          <span className={`inline-block w-[6px] h-[6px] rounded-full ${warn ? "" : "breathe"}`} style={{ background: warn ? "var(--warn)" : "var(--accent)" }} />
          {data.running + data.paused}
        </span>
      );
    }
    return null;
  };
  const railDot = (key: string): string | null => {
    if ((key === "emails" && data.emailFails) || (key === "webhooks" && data.webhookFails)) return "var(--danger)";
    if (key === "broadcasts" && data.running) return "var(--accent)";
    if (key === "broadcasts" && data.paused) return "var(--warn)";
    return null;
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <button type="button" onClick={onSearch} className={rail ? "nav-item" : "search-field"} data-rail={rail || undefined} aria-label="Search" aria-keyshortcuts="Meta+K Control+K" title="Search (⌘K)">
        <MagnifyingGlass size={15} className="flex-none" />
        {!rail && <><span className="flex-1">Search…</span><kbd className="kbd">⌘</kbd><kbd className="kbd">K</kbd></>}
      </button>

      <nav aria-label="Primary" className="mt-2 flex flex-col gap-[1px]">
        {GROUPS.map((g, gi) => (
          <div key={gi} className="flex flex-col gap-[1px]">
            {g.label && (rail ? <div className="h-px bg-line my-2 mx-2" /> : <div className="side-label">{g.label}</div>)}
            {g.keys.map((k) => {
              const it = NAV.find((n) => n.key === k)!;
              const dot = rail ? railDot(k) : null;
              return (
                <a key={k} href={href(it.to)} className="nav-item" data-rail={rail || undefined} aria-current={active === k ? "page" : undefined} title={rail ? it.label : undefined}>
                  <it.Icon size={16} weight="regular" />
                  {!rail && <span className="flex-1 truncate">{it.label}</span>}
                  {!rail && meta(k)}
                  {dot && <span className="rail-dot" style={{ background: dot }} />}
                </a>
              );
            })}
          </div>
        ))}
      </nav>

      <DomainList rail={rail} domains={data.domains} />

      <div className="mt-auto pt-6 flex flex-col gap-[1px]">
        {data.setupTotal > 0 && data.setupDone < data.setupTotal && (
          <a href={href("/setup")} className="nav-item" data-rail={rail || undefined} aria-current={active === "setup" ? "page" : undefined} title={rail ? `Setup ${data.setupDone}/${data.setupTotal}` : undefined}>
            <ListChecks size={16} />
            {!rail && <><span className="flex-1">Setup</span><span className="nav-meta">{data.setupDone}/{data.setupTotal}</span></>}
            {rail && <span className="rail-dot" style={{ background: "var(--warn)" }} />}
          </a>
        )}
        {(data.setupTotal === 0 || data.setupDone >= data.setupTotal) && active === "setup" && (
          <a href={href("/setup")} className="nav-item" data-rail={rail || undefined} aria-current="page" title={rail ? "Setup" : undefined}><ListChecks size={16} />{!rail && "Setup"}</a>
        )}
        <a href={`${REPO}#readme`} target="_blank" rel="noreferrer" className="nav-item" data-rail={rail || undefined} title={rail ? "Docs" : undefined}>
          <BookOpen size={16} />
          {!rail && <><span className="flex-1">Docs</span><ArrowSquareOut size={12} className="text-faint" /></>}
        </a>
        <button type="button" onClick={() => signOut()} className="nav-item" data-rail={rail || undefined} title={rail ? "Sign out" : undefined}>
          <SignOut size={16} />{!rail && "Sign out"}
        </button>
        {!rail && (
          <a href={REPO} target="_blank" rel="noreferrer" className="px-[10px] pt-2 text-[11px] text-faint hover:text-muted transition-colors truncate">
            github.com/0xpratzyy/outbox · MIT
          </a>
        )}
      </div>
    </div>
  );
}

/* ---------- domain health list ---------- */

function domainDot(d: Domain): { color: string; tip: string; ring?: boolean } {
  if (d.outbox?.health) {
    const h = d.outbox.health;
    // "insufficient" (sending, too little to grade) is a hollow ring so it never reads like "quiet" (filled ghost square).
    return { color: h === "insufficient" ? "var(--muted)" : healthColor(h), ring: h === "insufficient", tip: h === "quiet" ? "no sends in 7 days" : h === "insufficient" ? "not enough volume to grade" : h };
  }
  // Legacy shape (no health yet): grey when quiet, neutral when it has sent recently. Never the accent for unknown health.
  const at = parseTime(d.last_sent_at);
  return at && Date.now() - at.getTime() < 7 * DAY ? { color: "var(--muted)", tip: "sending, health not graded yet" } : { color: "var(--ghost)", tip: "no sends in 7 days" };
}

const dotStyle = (s: { color: string; ring?: boolean }) =>
  s.ring ? { background: "transparent", boxShadow: `inset 0 0 0 1.5px ${s.color}`, borderRadius: 999 } : { background: s.color };

function DomainList({ rail, domains }: { rail: boolean; domains: ReturnType<typeof useApi<List<Domain>>> }) {
  const rows = domains.data?.data ?? [];
  const tip = (d: Domain) => `${d.name} · ${domainDot(d).tip} · last sent ${rel(d.outbox?.last_sent_at ?? d.last_sent_at)}`;

  let content: ReactNode;
  if (domains.loading) {
    content = <div className="flex flex-col gap-3 px-[10px] pt-2" aria-busy="true" aria-label="Loading domains">{[0, 1].map((i) => <Skeleton key={i} h={10} w={`${70 - i * 18}%`} i={i} />)}</div>;
  } else if (domains.error && !domains.data) {
    content = rail ? null : <p className="px-[10px] text-[12px] text-faint">Couldn't load domains.</p>;
  } else if (rows.length === 0) {
    content = rail ? null : (
      <div className="px-[10px] text-[12px] text-muted leading-[1.5]">
        No sending domains yet.
        <a href={href("/setup")} className="link block mt-[2px]">Send a first email →</a>
      </div>
    );
  } else if (rail) {
    content = (
      <div className="flex flex-col items-center gap-[10px] pt-1">
        {rows.slice(0, MAX_DOMAINS).map((d) => (
          <a key={d.name} href={href(`/domains/${encodeURIComponent(d.name)}`)} title={tip(d)} aria-label={tip(d)} className="dom-dot" style={dotStyle(domainDot(d))} />
        ))}
      </div>
    );
  } else {
    content = (
      <ul className="flex flex-col gap-[1px]">
        {rows.slice(0, MAX_DOMAINS).map((d) => (
          <li key={d.name} className="dom-row">
            <a href={href(`/domains/${encodeURIComponent(d.name)}`)} className="flex items-center gap-[10px] flex-1 min-w-0 h-full text-[13px] text-fg-2 hover:text-fg transition-colors" title={tip(d)}>
              <span className="w-4 flex-none grid place-items-center"><span className="dom-dot" style={dotStyle(domainDot(d))} /></span>
              <span className="truncate">{d.name}</span>
              {d.outbox?.warmup_day != null && <span className="mono text-[11px] text-muted ml-auto" title={`Warmup day ${d.outbox.warmup_day}`}>D{d.outbox.warmup_day}</span>}
            </a>
            <span className="dom-menu">
              <Menu
                label={`${d.name} actions`} align="right" width={180}
                triggerClass="icon-btn !w-[24px] !h-[24px]"
                trigger={<DotsThreeVertical size={14} weight="bold" />}
                items={[
                  { label: "View domain", icon: <Globe size={13} />, onSelect: () => navigate(`/domains/${encodeURIComponent(d.name)}`) },
                  { label: "Search emails", icon: <MagnifyingGlass size={13} />, onSelect: () => navigate(`/emails?domain=${encodeURIComponent(d.name)}`) },
                  { label: "Copy", icon: <Copy size={13} />, onSelect: () => { navigator.clipboard?.writeText(d.name).catch(() => {}); } },
                ]}
              />
            </span>
          </li>
        ))}
        {rows.length > MAX_DOMAINS && (
          <li><a href={href("/domains")} className="block px-[10px] py-[6px] text-[12px] text-muted hover:text-fg transition-colors">View all <span className="mono">{rows.length}</span></a></li>
        )}
      </ul>
    );
  }

  if (rail && !content) return null;
  return (
    <section aria-label="Domains" className="mt-1">
      {rail ? <div className="h-px bg-line my-3 mx-2" /> : <div className="side-label">Domains</div>}
      {content}
    </section>
  );
}
