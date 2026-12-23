import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowRight, CheckCircle, Copy, DotsThree, DownloadSimple, Flag, Gear, Megaphone, Pause, PencilSimple,
  PaperPlaneTilt, Play, Plus, Prohibit, ProhibitInset, RocketLaunch, Timer, X, XCircle, type Icon as PhIcon,
} from "@phosphor-icons/react";
import {
  broadcastsApi, contactsApi, segmentsApi, settingsApi, statsApi, suppressionsApi, topicsApi, useApi,
  type Broadcast, type BroadcastEvent, type BroadcastRecipient, type ClickedLink, type HealthStats, type List, type RampDay, type RampProjection,
  type RecipientType, type Segment, type Settings, type Topic,
} from "../api";
import { navigate } from "../router";
import {
  BackLink, BroadcastBadge, Button, Countdown, Callout, DataTable, ErrorLine, ErrorState, Field, MergeText, Menu, MetaGrid, Modal, NotFound, Num, PageHeader, RampChart,
  SearchInput, Section, Select, Skeleton, StatStrip, StatusBadge, StatusChip, StatusTile, Tabs, Time, downloadCsv, replaceRoute, toast, useAction, useCursor,
  useQueryParam, type Col, type MetaItem, type StatItem, type Tone,
} from "../ui";
import { AdjustDrawer, PauseCallout, ResumeControl } from "../components/broadcast/Pause";
import { PreviewFrame, InboxLine, usePreview } from "../components/broadcast/EmailPreview";
import { cap, fmtClock, fmtWall, gapLabel, growthLabel, pctStr, statPct, tzAbbr } from "../components/broadcast/delivery";
import { ApiButton } from "../components/ApiDrawer";

/* Broadcast detail (DESIGN_SPEC §5.6): progress, ramp curve (planned vs actual), today's batch, next
   batch time, counts, rates vs the broadcast's own thresholds, activity log, recipients, and every
   pause kind with its Resume path. */

const TONE: Record<string, Tone> = { running: "accent", paused: "warn", completed: "accent", scheduled: "muted", canceled: "faint", aborted: "faint", draft: "muted" };
const STATE_ICON: Record<string, PhIcon> = { running: PaperPlaneTilt, paused: Pause, completed: CheckCircle, scheduled: Timer, canceled: X, aborted: ProhibitInset, draft: PencilSimple };

const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
const dayTime = (iso?: string | null, tz?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  // Times are shown in the broadcast's window zone; label it when it differs from the viewer's (visual-21).
  const zone = tz && tz !== Intl.DateTimeFormat().resolvedOptions().timeZone ? ` ${tzAbbr(tz)}` : "";
  return `${d.toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" })} ${fmtClock(d, tz)}${zone}`;
};
const rate = (n: number, d: number) => (d > 0 ? statPct(n / d) : "—");
const TERMINAL = new Set(["canceled", "aborted"]);
/** An empty cell: a sans em dash in --faint, even inside mono columns. */
const Empty = () => <span className="text-faint font-sans">—</span>;

/** Canceled/aborted: days that never ran read as skipped, with no current-day highlight. */
function settleProjection(p: RampProjection, state: string): RampProjection {
  if (!TERMINAL.has(state)) return p;
  return { ...p, reached_all_on: null, days: p.days.map((d) => (d.status === "done" ? d : { ...d, status: "planned" as RampDay["status"] })) };
}

export default function BroadcastDetail({ id }: { id: string }) {
  const [poll, setPoll] = useState(0);
  const bq = useApi<Broadcast>(broadcastsApi.getPath(id), poll);
  const b = bq.data;
  const state = b?.outbox?.state;
  useEffect(() => { setPoll(state === "running" ? 10000 : state === "paused" || state === "scheduled" ? 30000 : 0); }, [state]);
  useEffect(() => { if (state === "draft") replaceRoute(`/broadcasts/${id}/edit`); }, [state, id]);

  if (bq.notFound) return <NotFound noun="Broadcast" id={id} back={{ to: "/broadcasts", label: "Broadcasts" }} />;
  if (bq.err && !b) {
    return (
      <div className="pad pt-6">
        <BackLink to="/broadcasts" label="Broadcasts" />
        <div className="mt-4"><ErrorState title="Couldn't load this broadcast" error={bq.err} onRetry={bq.reload} /></div>
      </div>
    );
  }
  if (!b || state === "draft") return <DetailSkeleton />;
  return <Detail b={b} reload={bq.reload} poll={poll} />;
}

function DetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading broadcast">
      <PageHeader.Skeleton back tile />
      <div className="pad"><Skeleton w={96} h={28} /><Skeleton h={6} className="mt-3 w-full" /><Skeleton w={360} h={12} className="mt-3" /></div>
      <div className="mt-8"><StatStrip.Skeleton n={5} /></div>
      <div className="pad mt-8 grid gap-8 lg:grid-cols-[8fr_4fr]">
        <RampChart.Skeleton />
        <div className="grid gap-4 content-start">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} h={14} w={`${50 + i * 8}%`} i={i} />)}</div>
      </div>
    </div>
  );
}

/* =====================================================================================
 * detail
 * ===================================================================================== */

function Detail({ b, reload, poll }: { b: Broadcast; reload: () => void; poll: number }) {
  const o = b.outbox;
  const state = o.state;
  const c = o.counts;
  const tz = o.window?.tz;
  const ramp = useApi<RampProjection>(state !== "scheduled" ? broadcastsApi.rampPath(b.id) : null, poll);
  const events = useApi<List<BroadcastEvent>>(broadcastsApi.eventsPath(b.id), poll);
  const health = useApi<HealthStats>(state === "paused" && o.pause.kind === "health" ? statsApi.healthPath() : null, 60000);
  const segments = useApi<List<Segment>>(segmentsApi.listPath());
  const topics = useApi<List<Topic>>(b.topic_id ? topicsApi.listPath() : null);
  const segIds = b.segment_ids?.length ? b.segment_ids : [b.segment_id || b.audience_id].filter(Boolean);
  const segName = segIds.length ? segIds.map((id) => segments.data?.data.find((s) => s.id === id)?.name ?? id).join(", ") : undefined;

  const [tab, setTab] = useQueryParam("tab", "recipients");
  const [rtype, setRtype] = useQueryParam("type", "sent");
  const [locked, setLocked] = useQueryParam("locked"); // set when the edit link of a started broadcast redirects here
  const [adjust, setAdjust] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const done = () => { reload(); ramp.reload(); events.reload(); };
  const pause = useAction(() => broadcastsApi.pause(b.id), { success: "Paused", onSuccess: done });
  const cancel = useAction(() => broadcastsApi.cancel(b.id), { success: state === "scheduled" ? "Moved back to drafts" : "Broadcast canceled", onSuccess: () => { setConfirmCancel(false); state === "scheduled" ? navigate(`/broadcasts/${b.id}/edit`) : done(); } });
  const sendNow = useAction(() => broadcastsApi.update(b.id, { scheduled_at: new Date(Date.now() + 120_000).toISOString() }), { success: <>Starts in <Num>2</Num> minutes</>, onSuccess: done });
  const duplicate = useAction(() => broadcastsApi.duplicate(b.id), { onSuccess: (r) => navigate(`/broadcasts/${r.id}/edit`) });

  const viewBounces = () => {
    setTab("recipients"); setRtype("bounced");
    requestAnimationFrame(() => document.getElementById("broadcast-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const exportRecipients = async () => {
    try {
      const rows: BroadcastRecipient[] = [];
      let after: string | undefined;
      for (let i = 0; i < 50; i++) {
        const page = await broadcastsApi.recipients(b.id, { type: (rtype as RecipientType) || "sent", limit: 100, after });
        rows.push(...page.data);
        if (!page.has_more || !page.data.length) break;
        after = page.data[page.data.length - 1]!.id;
      }
      downloadCsv(`${b.name || "broadcast"}-${rtype}.csv`, rows.map((r) => ({ email: r.email, contact_id: r.contact_id, status: r.email_status ?? r.status ?? rtype, opens: r.opens ?? "", clicks: r.clicks ?? "", bounce_type: r.bounce_type ?? "", sent_at: r.sent_at ?? "" })));
    } catch (e) { toast.error("Couldn't export recipients", { body: (e as Error).message }); }
  };

  const Icon = STATE_ICON[state] ?? Megaphone;
  const more = (
    <Menu
      label="More actions" align="right" width={200} triggerClass="btn btn-ghost btn-icon"
      trigger={<DotsThree size={18} weight="bold" />}
      items={[
        { label: "Duplicate", icon: <Copy size={13} />, onSelect: () => void duplicate.run() },
        { label: "Copy ID", icon: <Copy size={13} />, onSelect: () => { navigator.clipboard?.writeText(b.id).then(() => toast.success("ID copied"), () => toast.error("Couldn't copy the ID")); } },
        { label: "Export recipients", icon: <DownloadSimple size={13} />, onSelect: () => void exportRecipients() },
        ...(state === "paused" ? [{ label: "Cancel broadcast", icon: <XCircle size={13} />, danger: true, separator: true, onSelect: () => setConfirmCancel(true) }] : []),
      ]}
    />
  );

  const dupBtn = <Button icon={<Copy size={13} />} busy={duplicate.busy} onClick={() => void duplicate.run()}>Duplicate</Button>;
  let actions: ReactNode;
  switch (state) {
    case "running":
      actions = <><Button icon={<Pause size={13} weight="bold" />} busy={pause.busy} onClick={() => void pause.run()}>Pause</Button><Button variant="danger" onClick={() => setConfirmCancel(true)}>Cancel</Button>{dupBtn}</>;
      break;
    case "paused":
      actions = <><ResumeControl b={b} health={health.data} onDone={done} rampDays={ramp.data?.days} /><Button icon={<Gear size={13} />} onClick={() => setAdjust(true)}>Adjust settings</Button>{dupBtn}</>;
      break;
    case "scheduled":
      actions = <><Button icon={<PencilSimple size={13} />} to={`/broadcasts/${b.id}/edit`}>Edit</Button><Button variant="accent" icon={<RocketLaunch size={13} />} busy={sendNow.busy} onClick={() => void sendNow.run()}>Send now</Button><Button variant="danger" busy={cancel.busy} onClick={() => void cancel.run()}>Cancel schedule</Button></>;
      break;
    case "completed":
    case "canceled":
    case "aborted":
      actions = dupBtn;
      break;
    default:
      actions = null;
  }

  const evList = events.data?.data ?? [];
  const lastOf = (kind: string) => [...evList].reverse().find((e) => e.kind === kind) ?? evList.find((e) => e.kind === kind);

  return (
    <div>
      <PageHeader
        back={{ to: "/broadcasts", label: "Broadcasts" }}
        tile={<StatusTile tone={state === "paused" && o.pause.kind && o.pause.kind !== "manual" ? "danger" : TONE[state] ?? "neutral"} icon={<Icon size={18} />} />}
        eyebrow="Broadcast"
        title={b.name || "Untitled"}
        chip={<StatusChip tone={state === "paused" && o.pause.kind && o.pause.kind !== "manual" ? "danger" : TONE[state] ?? "neutral"}><BroadcastBadge state={state} pauseKind={o.pause.kind} nextAt={o.next_batch_at} started={o.counts.sent > 0} /></StatusChip>}
        sub={<>{b.subject ? <MergeText text={b.subject} /> : "No subject"}{segName ? <> · to {segName}</> : null}</>}
        actions={<><ApiButton title="Broadcast API" requests={[
          { method: "GET", path: `/broadcasts/${b.id}`, label: "Get this broadcast" },
          { method: "GET", path: `/broadcasts/${b.id}/recipients?type=${rtype || "sent"}&limit=20`, label: "List recipients" },
          ...(state === "running" ? [{ method: "POST" as const, path: `/broadcasts/${b.id}/pause`, label: "Pause" }] : []),
          ...(state === "paused" ? [{ method: "POST" as const, path: `/broadcasts/${b.id}/resume`, label: "Resume" }] : []),
        ]} />{actions}{more}</>}
      />

      {/* callouts */}
      <div className="pad grid gap-3">
        {locked && (
          <Callout tone="neutral" title="This broadcast can't be edited" actions={<><Button size="sm" busy={duplicate.busy} onClick={() => void duplicate.run()}>Duplicate</Button><Button size="sm" variant="ghost" onClick={() => setLocked(null)}>Dismiss</Button></>}>
            This broadcast has started sending, so it can't be edited. Duplicate it to make changes.
          </Callout>
        )}
        {state === "paused" && (
          <PauseCallout
            b={b} health={health.data}
            actions={
              <>
                {(o.pause.metric === "bounce" || o.pause.kind === "hard_stop") && <Button size="sm" variant="ghost" onClick={viewBounces}>View bounces <ArrowRight size={12} /></Button>}
                {o.pause.kind === "no_events" && <Button size="sm" to="/setup">Open Setup</Button>}
              </>
            }
          />
        )}
        {state === "scheduled" && (
          <Callout tone="neutral" title={<>Launches <Num className="text-fg">{b.scheduled_at ? `${fmtWall(new Date(b.scheduled_at), tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone)}` : "soon"}</Num>{tz ? ` ${tzAbbr(tz)}` : ""}</>}>
            Edits keep the schedule. Use Cancel schedule to move it back to drafts.
          </Callout>
        )}
        {state === "canceled" && (
          <Callout tone="neutral" title={<>Canceled{lastOf("canceled") ? <> on <Num>{dayTime(lastOf("canceled")!.created_at, tz)}</Num></> : null}.</>}>
            {lastOf("canceled")?.reason ?? "Canceled before every recipient was sent."} <Num>{c.skipped.toLocaleString("en-US")}</Num> {c.skipped === 1 ? "recipient was" : "recipients were"} skipped; the stats below cover what did go out.
          </Callout>
        )}
        {state === "aborted" && (
          <Callout tone="neutral" title={<>Expired{lastOf("aborted") ? <> on <Num>{day(lastOf("aborted")!.created_at)}</Num></> : o.pause.auto_cancel_at ? <> on <Num>{day(o.pause.auto_cancel_at)}</Num></> : null}.</>}>
            It stayed paused for <Num>14</Num> days and was canceled automatically{o.pause.reason ? <> (paused because: {o.pause.reason})</> : null}. <Num>{c.skipped.toLocaleString("en-US")}</Num> skipped.
          </Callout>
        )}
      </div>

      {/* progress */}
      {state !== "scheduled" && <ProgressBlock b={b} ramp={ramp.data} completedAt={lastOf("completed")?.created_at ?? b.sent_at} />}

      {/* stats */}
      <div className="mt-9"><BroadcastStats b={b} empty={state === "scheduled"} /></div>

      {/* ramp + activity */}
      <div className="pad mt-10 grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
        <section className="min-w-0">
          <h2 className="t-h2 mb-3">Day by day</h2>
          {state === "scheduled" ? (
            <p className="text-[13px] text-muted">The ramp starts when the broadcast launches.</p>
          ) : o.ramp.mode === "none" ? (
            <p className="text-[13px] text-muted">No ramp: it sends at <Num>1</Num> every <Num>{o.pacing_seconds}</Num>s with no daily cap.</p>
          ) : ramp.loading ? <RampChart.Skeleton /> : ramp.err && !ramp.data ? (
            <ErrorLine message={`Couldn't load the ramp: ${ramp.err.message}`} onRetry={ramp.reload} />
          ) : ramp.data ? (
            <>
              {TERMINAL.has(state) && <p className="text-[13px] text-fg-2 mb-3"><Num className="text-fg">{c.sent.toLocaleString("en-US")}</Num> of <Num className="text-fg">{c.total.toLocaleString("en-US")}</Num> sent before {state === "aborted" ? "it expired" : "cancel"}</p>}
              {ramp.data.days.length > BAR_DAYS && <div className="mb-6"><RampChart projection={settleProjection(ramp.data, state)} headline={false} /></div>}
              <RampTable days={ramp.data.days} terminal={TERMINAL.has(state)} />
            </>
          ) : null}
        </section>
        <section className="min-w-0">
          <h2 className="t-h2 mb-3">Activity</h2>
          <Activity events={events} tz={tz} />
        </section>
      </div>

      {/* tabs */}
      <div id="broadcast-tabs" className="pad mt-10 scroll-mt-4">
        <Tabs label="Broadcast sections" value={tab} onChange={(v) => setTab(v)} items={[{ id: "recipients", label: "Recipients" }, { id: "links", label: "Links" }, { id: "content", label: "Content" }, { id: "settings", label: "Settings" }]} />
      </div>
      <div className="mt-4">
        {tab === "recipients" && <Recipients b={b} type={(rtype as RecipientType) || "sent"} setType={(t) => setRtype(t)} segments={segments.data?.data ?? []} />}
        {tab === "links" && <Links id={b.id} tracked={b.outbox.tracking?.clicks !== false} />}
        {tab === "content" && <ContentTab b={b} onDuplicate={() => void duplicate.run()} duplicating={duplicate.busy} />}
        {tab === "settings" && <div className="pad"><MetaGrid items={settingsItems(b, segName, topics.data?.data.find((t) => t.id === b.topic_id)?.name, firstBounceUsed(evList))} /></div>}
      </div>

      <AdjustDrawer b={b} open={adjust} onClose={() => setAdjust(false)} onSaved={done} />
      <Modal
        open={confirmCancel} onClose={() => setConfirmCancel(false)} title="Cancel this broadcast?"
        sub={<>The <Num>{c.pending.toLocaleString("en-US")}</Num> recipients not sent yet are skipped. This can't be undone.</>}
        footer={<><Button variant="ghost" kbd="Esc" onClick={() => setConfirmCancel(false)}>Keep it</Button><Button variant="danger-solid" busy={cancel.busy} onClick={() => void cancel.run()}>Cancel broadcast</Button></>}
      />
    </div>
  );
}

/* ---------- progress ---------- */

/** One labelled fact beside the big number. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className="mt-[2px] text-[13px] text-fg whitespace-nowrap">{children}</dd>
    </div>
  );
}

/** Day boundaries are drawn on the bar up to this many ramp days; past it they'd be noise. */
const MARKED_DAYS = 8;

function ProgressBlock({ b, ramp, completedAt }: { b: Broadcast; ramp?: RampProjection; completedAt?: string | null }) {
  const o = b.outbox;
  const c = o.counts;
  const tz = o.window?.tz;
  const total = Math.max(1, c.total);
  const awaiting = Math.max(0, c.sent - c.delivered - c.bounced - c.failed);
  const left = Math.max(0, c.total - c.sent - c.skipped);
  const segs = [
    { n: c.delivered, color: "var(--accent)", label: "delivered" },
    { n: awaiting, color: "color-mix(in oklab, var(--accent) 38%, transparent)", label: "waiting for delivery" },
    { n: c.bounced + c.failed, color: "var(--danger)", label: "bounced or failed" },
    { n: c.skipped, color: "var(--faint)", label: "skipped" },
  ];
  const live = o.state === "running" || o.state === "paused";
  const today = ramp?.days.find((d) => d.status === "today" || d.status === "paused");
  const facts: ReactNode[] = [];
  if (live && today) {
    facts.push(<Fact key="today" label={o.ramp.mode !== "none" ? `Today, day ${o.ramp.day}${o.ramp.days_total ? ` of ${o.ramp.days_total}` : ""}` : "Today"}><Num>{(today.sent ?? 0).toLocaleString("en-US")}</Num> <span className="text-muted">of <Num>{today.planned.toLocaleString("en-US")}</Num></span></Fact>);
  } else if (live && o.cap_today != null) {
    facts.push(<Fact key="today" label="Today"><Num>{o.sent_today.toLocaleString("en-US")}</Num> <span className="text-muted">of <Num>{o.cap_today.toLocaleString("en-US")}</Num></span></Fact>);
  }
  if (o.state === "running" && o.next_batch_at) {
    const n = new Date(o.next_batch_at);
    const sameDay = n.toDateString() === new Date().toDateString();
    const batchDone = today && (today.sent ?? 0) >= today.planned;
    facts.push(
      <Fact key="next" label={batchDone ? `Day ${o.ramp.day + 1} starts` : "Next send"}>
        <Num>{sameDay ? fmtClock(n, tz) : fmtWall(n, tz ?? "UTC")}</Num> <span className="text-muted"><Countdown at={o.next_batch_at} /></span>
      </Fact>,
    );
  }
  if (live && ramp?.reached_all_on) facts.push(<Fact key="all" label="Everyone reached by"><Num>{new Date(`${ramp.reached_all_on.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</Num></Fact>);
  if (live) facts.push(<Fact key="pace" label="Pace"><Num>1</Num> every <Num>{o.pacing_seconds}s</Num></Fact>);
  if (live && o.window) facts.push(<Fact key="window" label="Send window"><Num>{o.window.start}–{o.window.end}</Num> <span className="text-muted">{tzAbbr(o.window.tz)}</span></Fact>);
  if (o.state === "completed" && completedAt) facts.push(<Fact key="done" label="Finished"><Num>{dayTime(completedAt, tz)}</Num></Fact>);

  const days = ramp?.days ?? [];
  let sum = 0;
  const marks = live && days.length > 1 && days.length <= MARKED_DAYS ? days.map((d) => { const from = sum; sum += d.planned; return { day: d.day, from: from / total, w: d.planned / total, on: d.status === "today" || d.status === "paused" }; }) : [];

  return (
    <div className="pad mt-5">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <div className="flex items-baseline gap-[10px]">
          <span className="metric-hero">{c.sent.toLocaleString("en-US")}</span>
          <span className="mono text-[15px] text-muted">/ {c.total.toLocaleString("en-US")} sent</span>
        </div>
        {facts.length > 0 && <dl className="grid grid-cols-2 w-full gap-x-8 gap-y-3 sm:flex sm:flex-wrap sm:w-auto">{facts}</dl>}
      </div>
      <div className="relative mt-5">
        <div className="flex h-[10px] rounded-full overflow-hidden" style={{ background: "var(--line)" }} role="img" aria-label={segs.map((s) => `${s.n} ${s.label}`).join(", ")}>
          {segs.map((s, i) => s.n > 0 && (
            <i key={i} title={`${s.n.toLocaleString("en-US")} ${s.label}`} className="block h-full" style={{ width: `${(s.n / total) * 100}%`, minWidth: 2, background: s.color, transition: "width var(--t-slow) var(--ease)" }} />
          ))}
        </div>
        {marks.slice(1).map((m) => <i key={m.day} aria-hidden className="absolute top-0 h-[10px] w-[3px] -ml-[1.5px]" style={{ left: `${Math.min(1, m.from) * 100}%`, background: "var(--bg)" }} />)}
      </div>
      {marks.length > 0 && (
        <div className="relative h-[16px] mt-[6px]" aria-hidden>
          {marks.map((m) => m.w >= 0.05 && <span key={m.day} className={`absolute text-[11.5px] whitespace-nowrap ${m.on ? "text-fg" : "text-faint"}`} style={{ left: `${m.from * 100}%`, paddingLeft: m.from ? 3 : 0 }}>Day <span className="mono">{m.day}</span></span>)}
        </div>
      )}
      <ul className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12.5px] text-muted">
        {segs.map((s) => s.n > 0 && (
          <li key={s.label} className="inline-flex items-center gap-[6px]"><i aria-hidden className="w-[8px] h-[8px] rounded-full flex-none" style={{ background: s.color }} /><Num className="text-fg-2">{s.n.toLocaleString("en-US")}</Num> {s.label}</li>
        ))}
        {live && left > 0 && <li className="inline-flex items-center gap-[6px]"><i aria-hidden className="w-[8px] h-[8px] rounded-full flex-none" style={{ background: "var(--line-strong)" }} /><Num className="text-fg-2">{left.toLocaleString("en-US")}</Num> to go</li>}
      </ul>
    </div>
  );
}

/* ---------- stats ---------- */

function BroadcastStats({ b, empty }: { b: Broadcast; empty: boolean }) {
  const o = b.outbox;
  const c = o.counts;
  const s = o.safety;
  if (empty) {
    return <StatStrip items={["Delivered", "Bounce rate", "Complaint rate", "Human opens", "Clicks"].map((label) => ({ label, value: <span className="text-ghost">—</span>, caption: "not launched" }))} />;
  }
  const settled = o.rates.settled;
  const ofDelivered = <>of <Num>{c.delivered.toLocaleString("en-US")}</Num> delivered</>;
  const bounceCaption = c.sent > 0 && settled === 0 ? "awaiting events"
    : settled < s.min_sample ? <><Num>{settled}</Num> of <Num>{s.min_sample}</Num> needed</> : <>of <Num>{settled.toLocaleString("en-US")}</Num> settled</>;
  const complaintCaption = c.sent > 0 && c.delivered === 0 ? "awaiting events"
    : c.delivered < s.min_sample ? <><Num>{c.delivered}</Num> of <Num>{s.min_sample}</Num> needed</> : ofDelivered;
  const unsubs = c.unsubscribed > 0 ? <><Num>{c.unsubscribed}</Num> unsubscribed</> : null;
  const untracked = { value: <span className="font-sans tracking-normal">Off</span>, muted: true, caption: <a href="#/settings" className="link-muted">Tracking settings</a> };
  const items: StatItem[] = [
    {
      key: "delivered", label: "Delivered", info: "delivered ÷ sent",
      value: rate(c.delivered, c.sent), count: c.delivered.toLocaleString("en-US"),
      ...(c.sent > 0 && c.delivered === 0 && c.bounced === 0 ? { value: "—" } : {}),
      caption: c.sent > 0 && c.delivered === 0 ? "awaiting events" : <>of <Num>{c.sent.toLocaleString("en-US")}</Num> sent</>,
      muted: c.sent === 0,
    },
    {
      key: "bounce", label: "Bounce rate", info: "hard bounces ÷ (delivered + hard bounces). Soft bounces never pause.",
      value: o.rates.bounce != null ? statPct(o.rates.bounce) : settled > 0 ? statPct(c.bounced / settled) : "—",
      count: c.bounced.toLocaleString("en-US"), muted: settled < s.min_sample,
      caption: <>{bounceCaption}{c.soft_bounced > 0 && <>{bounceCaption ? " · " : ""}<Num>{c.soft_bounced}</Num> soft</>}</>,
      threshold: { value: o.rates.bounce ?? (settled > 0 ? c.bounced / settled : null), limit: s.max_bounce_rate },
    },
    {
      key: "complaint", label: "Complaint rate", info: "complained ÷ delivered. Gmail does not report complaints.",
      value: o.rates.complaint != null ? statPct(o.rates.complaint, 2) : c.delivered > 0 ? statPct(c.complained / c.delivered, 2) : "—",
      count: c.complained.toLocaleString("en-US"), muted: c.delivered < s.min_sample, caption: complaintCaption,
      threshold: { value: o.rates.complaint ?? (c.delivered > 0 ? c.complained / c.delivered : null), limit: s.max_complaint_rate },
    },
    // Nothing recorded and tracking off is "not measured", never 0%.
    o.tracking && !o.tracking.opens && c.opened === 0 ? { key: "opens", label: "Human opens", ...untracked } :
    { key: "opens", label: "Human opens", info: "unique human opens ÷ delivered", value: rate(c.opened, c.delivered), count: c.opened.toLocaleString("en-US"), muted: c.delivered === 0, caption: ofDelivered },
    o.tracking && !o.tracking.clicks && c.clicked === 0 ? { key: "clicks", label: "Clicks", ...untracked, caption: <>{untracked.caption}{unsubs && <> · {unsubs}</>}</> } :
    { key: "clicks", label: "Clicks", info: "unique clicks ÷ delivered", value: rate(c.clicked, c.delivered), count: c.clicked.toLocaleString("en-US"), muted: c.delivered === 0, caption: unsubs ?? ofDelivered },
  ];
  return <StatStrip items={items} />;
}

/* ---------- ramp days ---------- */

/** Past this many days a curve reads better than rows of bars, so the chart comes back above the table. */
const BAR_DAYS = 14;

/** One row per ramp day. The bar's length is that day's cap, its fill what went out. */
function RampTable({ days, terminal }: { days: RampDay[]; terminal?: boolean }) {
  const max = Math.max(1, ...days.map((d) => Math.max(d.planned, d.sent ?? 0)));
  const isNow = (d: RampDay) => !terminal && (d.status === "today" || d.status === "paused");
  const result = (d: RampDay) => d.status === "done" ? <span className="text-ok">Passed</span>
    : terminal ? <span className="text-faint">Skipped</span>
    : d.status === "paused" ? <span className="text-warn">Paused</span>
    : d.status === "today" ? <span className="text-fg">Running</span> : <span className="text-faint">Planned</span>;
  const cols: Col<RampDay>[] = [
    {
      id: "day", head: "Day", w: "minmax(84px, 104px)",
      cell: (d) => <span className="whitespace-nowrap"><span className={`mono inline-block min-w-[16px] ${isNow(d) || d.status === "done" ? "text-fg" : "text-muted"}`}>{d.day}</span><span className="text-[12px] text-faint ml-2">{day(d.date + "T12:00:00Z")}</span></span>,
    },
    ...(days.length <= BAR_DAYS ? [{
      id: "bar", head: "", w: "minmax(72px, 4fr)",
      cell: (d: RampDay) => {
        const sent = d.sent ?? 0;
        return (
          <span className="block w-full" aria-hidden>
            <span className="relative block h-[8px] rounded-full overflow-hidden" style={{ width: `${Math.max(3, (Math.max(d.planned, sent) / max) * 100)}%`, background: "var(--line)" }}>
              {sent > 0 && <i className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, (sent / Math.max(1, d.planned)) * 100)}%`, minWidth: 4, background: d.status === "paused" ? "var(--warn)" : "var(--accent)", transition: "width var(--t-slow) var(--ease)" }} />}
            </span>
          </span>
        );
      },
    }] : []),
    { id: "sent", head: "Sent", w: "minmax(108px, 1fr)", right: true, mono: true, cell: (d) => <span className="whitespace-nowrap">{d.sent != null && <span className="text-fg">{d.sent.toLocaleString("en-US")}</span>}<span className="text-faint">{d.sent != null ? " / " : ""}{d.planned.toLocaleString("en-US")}</span></span> },
    { id: "delivered", head: "Delivered", w: "minmax(72px, 1fr)", right: true, mono: true, hideBelow: "md", cell: (d) => (d.delivered != null ? d.delivered.toLocaleString("en-US") : <Empty />) },
    { id: "bounced", head: "Bounced", w: "minmax(64px, 1fr)", right: true, mono: true, hideBelow: "md", cell: (d) => (d.bounced != null ? <span className={d.bounced ? "text-danger" : ""}>{d.bounced.toLocaleString("en-US")}</span> : <Empty />) },
    { id: "complained", head: "Complaints", w: "minmax(76px, 1fr)", right: true, mono: true, hideBelow: "lg", cell: (d) => (d.complained != null ? <span className={d.complained ? "text-danger" : ""}>{d.complained}</span> : <Empty />) },
    { id: "result", head: "Result", w: "68px", right: true, cell: (d) => <span className="text-[12px]">{result(d)}</span> },
  ];
  return <DataTable<RampDay> className="!px-0" compact noun="day" rows={days} rowKey={(d) => String(d.day)} cols={cols} sparse={false} empty={<p className="px-4 py-3 text-[13px] text-muted">No days planned.</p>} />;
}

/* ---------- activity ---------- */

const EV: Record<string, { icon: PhIcon; tone: string }> = {
  launched: { icon: RocketLaunch, tone: "var(--accent)" },
  scheduled: { icon: Timer, tone: "var(--muted)" },
  day_started: { icon: Play, tone: "var(--fg-2)" },
  day_completed: { icon: CheckCircle, tone: "var(--accent)" },
  paused: { icon: Pause, tone: "var(--warn)" },
  resumed: { icon: Play, tone: "var(--accent)" },
  completed: { icon: CheckCircle, tone: "var(--accent)" },
  canceled: { icon: X, tone: "var(--faint)" },
  aborted: { icon: Prohibit, tone: "var(--faint)" },
  settings_changed: { icon: Gear, tone: "var(--muted)" },
  created: { icon: Plus, tone: "var(--muted)" },
  test_sent: { icon: PaperPlaneTilt, tone: "var(--muted)" },
};
const ACTIVITY_CAP = 4;

function eventLabel(e: BroadcastEvent): ReactNode {
  const m = e.meta ?? {};
  const actor = e.actor && e.actor !== "system" ? e.actor : null;
  switch (e.kind) {
    case "launched": return <>Launched{actor ? ` by ${actor}` : ""}{m.total != null && <> to <Num>{Number(m.total).toLocaleString("en-US")}</Num></>}</>;
    case "scheduled": return <>Scheduled{actor ? ` by ${actor}` : ""}</>;
    case "day_started": return <>Day <Num>{m.day ?? "?"}</Num> started{m.cap != null && <> (cap <Num>{Number(m.cap).toLocaleString("en-US")}</Num>)</>}</>;
    case "day_completed": return <>Day <Num>{m.day ?? "?"}</Num> completed: <Num>{Number(m.sent ?? 0).toLocaleString("en-US")}</Num> sent, <Num>{m.bounced ?? 0}</Num> bounced</>;
    case "paused": {
      const auto = m.kind && m.kind !== "manual";
      return <>{auto ? "Paused automatically" : `Paused${actor ? ` by ${actor}` : ""}`}{e.reason ? ` (${e.reason})` : ""}</>;
    }
    case "resumed": return <>Resumed{actor ? ` by ${actor}` : ""}{m.daily_cap != null && <> (cap lowered to <Num>{Number(m.daily_cap).toLocaleString("en-US")}</Num>)</>}</>;
    case "completed": return "Completed";
    case "canceled": return <>Canceled{actor ? ` by ${actor}` : ""}</>;
    case "aborted": return "Expired after 14 days paused";
    case "created": return <>Created{actor ? ` by ${actor}` : ""}</>;
    case "test_sent": return <>Test sent{m.to ? <> to {Array.isArray(m.to) ? m.to.join(", ") : String(m.to)}</> : null}</>;
    default: return <>{cap(e.kind.replace(/_/g, " "))}{e.reason ? ` (${e.reason})` : ""}</>;
  }
}

function Activity({ events, tz }: { events: ReturnType<typeof useApi<List<BroadcastEvent>>>; tz?: string }) {
  const [all, setAll] = useState(false);
  if (events.loading) return <div className="grid gap-4">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="flex gap-3"><Skeleton w={14} h={14} i={i} /><Skeleton h={12} w={`${50 + i * 9}%`} i={i} /></div>)}</div>;
  if (events.err && !events.data) return <ErrorLine message={`Couldn't load activity: ${events.err.message}`} onRetry={events.reload} />;
  const list = events.data?.data ?? [];
  if (!list.length) return <p className="text-[13px] text-muted">No activity yet. Launch, pauses and each day's batch show up here.</p>;
  // Newest first, with a run of autosaves folded into one line. The list arrives oldest first.
  const groups: { e: BroadcastEvent; n: number }[] = [];
  for (const e of [...list].reverse().sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const last = groups[groups.length - 1];
    if (last && e.kind === "settings_changed" && last.e.kind === e.kind && last.e.actor === e.actor) last.n++;
    else groups.push({ e, n: 1 });
  }
  const sorted = all ? groups : groups.slice(0, ACTIVITY_CAP);
  const hidden = groups.length - sorted.length;
  return (
    <>
    <ol className="relative">
      {sorted.map(({ e, n }, i) => {
        const def = EV[e.kind] ?? { icon: Flag, tone: "var(--muted)" };
        const I = def.icon;
        const color = e.kind === "paused" && e.meta?.kind && e.meta.kind !== "manual" ? "var(--danger)" : def.tone;
        return (
          <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
            {i < sorted.length - 1 && <span aria-hidden className="absolute left-[6.5px] top-[18px] bottom-0 w-px" style={{ background: "var(--line)" }} />}
            <span className="relative mt-[2px] flex-none grid place-items-center w-[14px] h-[14px]" style={{ color }}><I size={14} weight="bold" /></span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] text-fg-2 leading-[18px] break-words">{eventLabel(e)}{n > 1 && <span className="text-muted"> <Num>{n}</Num> times</span>}</div>
              <div className="mono text-[11.5px] text-faint mt-[2px]" title={new Date(e.created_at).toISOString()}>{dayTime(e.created_at, tz)}</div>
            </div>
          </li>
        );
      })}
    </ol>
    {hidden > 0 && (
      <button type="button" className="mt-4 text-[12px] text-muted hover:text-fg transition-colors" onClick={() => setAll(true)}>
        Show <Num>{hidden}</Num> earlier {hidden === 1 ? "event" : "events"}
      </button>
    )}
    </>
  );
}

/* ---------- recipients ---------- */

const RTYPES: { id: RecipientType; label: string; count: (c: Broadcast["outbox"]["counts"]) => number }[] = [
  { id: "sent", label: "Sent", count: (c) => c.sent },
  { id: "delivered", label: "Delivered", count: (c) => c.delivered },
  { id: "opened", label: "Opened", count: (c) => c.opened },
  { id: "clicked", label: "Clicked", count: (c) => c.clicked },
  { id: "bounced", label: "Bounced", count: (c) => c.bounced },
  { id: "complained", label: "Complained", count: (c) => c.complained },
  { id: "unsubscribed", label: "Unsubscribed", count: (c) => c.unsubscribed },
  { id: "skipped", label: "Skipped", count: (c) => c.skipped },
  { id: "pending", label: "Pending", count: (c) => c.pending },
];


function Recipients({ b, type, setType, segments }: { b: Broadcast; type: RecipientType; setType: (t: RecipientType) => void; segments: Segment[] }) {
  const [q, setQ] = useState("");
  const pg = useCursor(20);
  useEffect(() => { pg.reset(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [type, q]);
  const list = useApi<List<BroadcastRecipient>>(broadcastsApi.recipientsPath(b.id, { type, email: q || undefined, limit: pg.limit, after: pg.after }));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [segFor, setSegFor] = useState<BroadcastRecipient[] | null>(null);
  const suppress = useAction((emails: string[]) => suppressionsApi.addBatch(emails), { success: (r) => <>Suppressed <Num>{r.data?.length ?? 0}</Num></>, onSuccess: () => setSelected(new Set()) });
  const rows = list.data?.data;
  // Columns and filters that can only ever be empty stay out: opens and clicks while untracked, bounce types without a bounce.
  const counts = b.outbox.counts;
  const showOpens = b.outbox.tracking?.opens !== false || counts.opened > 0;
  const showClicks = b.outbox.tracking?.clicks !== false || counts.clicked > 0;
  const types = RTYPES.filter((t) => t.id === type || (t.id === "opened" ? showOpens : t.id === "clicked" ? showClicks : true));
  const cols: Col<BroadcastRecipient>[] = [
    {
      id: "email", head: "Email", w: "minmax(0, 2fr)",
      cell: (r) => r.contact_id
        ? <a href={`#/audience/contacts/${r.contact_id}`} className="dt-primary truncate block hover:text-accent transition-colors">{r.email}</a>
        : <span className="dt-primary truncate block">{r.email}</span>,
    },
    { id: "status", head: "Status", w: "minmax(96px, 1fr)", hideBelow: "md", cell: (r) => <StatusBadge status={r.email_status ?? r.status ?? type} /> },
    ...(showOpens ? [{ id: "opens", head: "Opens", w: "64px", right: true, mono: true, hideBelow: "lg" as const, cell: (r: BroadcastRecipient) => (r.opens ? r.opens : r.opens === 0 ? <span className="text-faint">0</span> : <Empty />) }] : []),
    ...(showClicks ? [{ id: "clicks", head: "Clicks", w: "64px", right: true, mono: true, hideBelow: "lg" as const, cell: (r: BroadcastRecipient) => (r.clicks ? r.clicks : r.clicks === 0 ? <span className="text-faint">0</span> : <Empty />) }] : []),
    ...(counts.bounced + counts.soft_bounced > 0 ? [{ id: "bounce", head: "Bounce type", w: "minmax(80px, 1fr)", hideBelow: "lg" as const, cell: (r: BroadcastRecipient) => (r.bounce_type ? <span className="text-danger text-[12.5px]">{r.bounce_type}</span> : <Empty />) }] : []),
    { id: "time", head: "Sent", w: "88px", right: true, cell: (r) => (r.sent_at ? <Time value={r.sent_at} className="text-[12px] text-faint" /> : <Empty />) },
  ];
  return (
    <div>
      <div className="pad flex flex-col gap-3">
        <Tabs label="Recipient type" value={type} onChange={(v) => { setSelected(new Set()); setType(v as RecipientType); }} items={types.map((t) => ({ id: t.id, label: t.label, count: t.count(b.outbox.counts) }))} />
        <div className="flex items-center gap-2 pb-2"><SearchInput value={q} onChange={setQ} placeholder="Search recipients…" shortcut={false} /></div>
      </div>
      <DataTable<BroadcastRecipient>
        noun="recipient" rows={rows} rowKey={(r) => r.id} cols={cols} loading={list.loading} error={list.err} errorTitle="Couldn't load recipients" onRetry={list.reload}
        dim={list.refreshing} selected={selected} onSelectedChange={setSelected} filtered={!!q}
        empty={<div className="reveal px-4 py-6 text-[13px] text-muted">No {RTYPES.find((t) => t.id === type)?.label.toLowerCase()} recipients{b.outbox.state === "scheduled" ? " yet: it hasn't launched" : ""}.</div>}
        bulkActions={(ids, picked) => [
          { label: "Add to suppressions", icon: <Prohibit size={13} />, onClick: () => void suppress.run(picked.map((r) => r.email)) },
          { label: "Add to segment", icon: <ArrowRight size={13} />, disabled: !picked.some((r) => r.contact_id), onClick: () => setSegFor(picked.filter((r) => r.contact_id)) },
        ]}
        pagination={{
          from: pg.from, hasPrev: pg.page > 0, hasNext: !!list.data?.has_more,
          onPrev: pg.prev, onNext: () => pg.next(rows?.[rows.length - 1]?.id),
        }}
      />
      <AddToSegment rows={segFor} segments={segments} onClose={() => setSegFor(null)} onDone={() => { setSegFor(null); setSelected(new Set()); }} />
    </div>
  );
}

function AddToSegment({ rows, segments, onClose, onDone }: { rows: BroadcastRecipient[] | null; segments: Segment[]; onClose: () => void; onDone: () => void }) {
  const [seg, setSeg] = useState("");
  useEffect(() => { if (rows) setSeg(segments[0]?.id ?? ""); }, [rows, segments]);
  const add = useAction(async () => { for (const r of rows ?? []) if (r.contact_id) await contactsApi.addToSegment(r.contact_id, seg); return rows?.length ?? 0; },
    { success: (n) => <>Added <Num>{n}</Num> to the segment</>, onSuccess: onDone });
  return (
    <Modal open={!!rows} onClose={onClose} title="Add to segment" sub={<><Num>{rows?.length ?? 0}</Num> contacts</>}
      footer={<><Button variant="ghost" kbd="Esc" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!seg} busy={add.busy} onClick={() => void add.run()}>Add</Button></>}>
      {segments.length ? (
        <Field label="Segment"><Select value={seg} onChange={setSeg}>{segments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
      ) : <p className="text-[13px] text-muted">No segments yet. Create one under Audience first.</p>}
    </Modal>
  );
}

/* ---------- links ---------- */

function midTruncate(s: string, n = 64) { return s.length <= n ? s : `${s.slice(0, Math.ceil(n / 2) - 1)}…${s.slice(-Math.floor(n / 2) + 1)}`; }

function Links({ id, tracked }: { id: string; tracked: boolean }) {
  const q = useApi<List<ClickedLink>>(broadcastsApi.clickedLinksPath(id, { limit: 100 }));
  const rows = useMemo(() => (q.data ? [...q.data.data].sort((a, b) => b.clicks - a.clicks) : undefined), [q.data]);
  const cols: Col<ClickedLink>[] = [
    { id: "url", head: "URL", w: "minmax(0, 3fr)", cell: (l) => <a href={l.url} target="_blank" rel="noreferrer" className="mono text-[12px] text-fg-2 hover:text-fg transition-colors truncate block" title={l.url}>{midTruncate(l.url)}</a> },
    { id: "clicks", head: "Clicks", w: "88px", right: true, mono: true, cell: (l) => l.clicks.toLocaleString("en-US") },
    { id: "unique", head: "Unique", w: "88px", right: true, mono: true, cell: (l) => l.unique_clicks.toLocaleString("en-US") },
  ];
  return (
    <DataTable<ClickedLink>
      noun="link" rows={rows} rowKey={(l) => l.id} cols={cols} loading={q.loading} error={q.err} errorTitle="Couldn't load clicked links" onRetry={q.reload}
      empty={<div className="reveal px-4 py-6 text-[13px] text-muted">{tracked ? "No clicks yet. Each link shows up here after its first click." : <>Click tracking is off, so clicks aren't recorded. <a href="#/settings" className="text-fg hover:text-accent transition-colors">Turn it on in Settings</a> for mail sent from then on.</>}</div>}
    />
  );
}

/* ---------- content ---------- */

function ContentTab({ b, onDuplicate, duplicating }: { b: Broadcast; onDuplicate: () => void; duplicating: boolean }) {
  const settings = useApi<Settings>(settingsApi.path());
  const preview = usePreview({
    html: b.html ?? "", subject: b.subject ?? "", previewText: b.preview_text, text: b.text,
    vars: useMemo(() => ({ email: "imani.okafor@example.com", first_name: "Imani", last_name: "Okafor" }), []), postalAddress: settings.data?.postal_address,
  });
  return (
    <Section pad className="!mt-0">
      {b.outbox.state !== "scheduled" && (
        <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-line">
          <p className="text-[13px] text-muted">Content is locked once sending starts. Duplicate this broadcast to change it.</p>
          <Button size="sm" icon={<Copy size={13} />} busy={duplicating} onClick={onDuplicate}>Duplicate</Button>
        </div>
      )}
      <InboxLine from={b.from} subject={preview.subject} previewText={preview.previewText} />
      <div className="pt-6">
        {b.html ? <PreviewFrame html={preview.html} device="desktop" theme="light" /> : <p className="text-[13px] text-muted">This broadcast has no HTML content.</p>}
      </div>
    </Section>
  );
}

/* ---------- settings ---------- */

/**
 * Whether the one-time first-bounce rule is spent: the latest resume acknowledged a bounce pause
 * (worker lib/safety.ts AckCounts.bounce_seen; legacy acks: any bounce).
 */
function firstBounceUsed(evs: BroadcastEvent[]): boolean {
  const last = evs.filter((e) => e.kind === "resumed").sort((a, z) => z.created_at.localeCompare(a.created_at))[0];
  const ack = last?.meta?.ack as { bounced?: number; bounce_seen?: boolean } | undefined;
  if (!ack) return false;
  return typeof ack.bounce_seen === "boolean" ? ack.bounce_seen : (ack.bounced ?? 0) > 0;
}

function settingsItems(b: Broadcast, segName?: string, topicName?: string, bounceUsed = false): MetaItem[] {
  const o = b.outbox;
  const r = o.ramp;
  const plan = r.mode === "none" ? "No ramp" : r.mode === "flat" ? `Flat · ${r.daily_cap?.toLocaleString("en-US")}/day` : r.mode === "multiplier" ? `${r.start} → ${growthLabel(String(r.multiplier) as "1.5")}` : (r.schedule ?? []).join(", ");
  return [
    { label: "ID", value: b.id, mono: true, copy: b.id, span: true },
    { label: "Created via", value: cap(o.created_via) },
    { label: "Created", value: <Time value={b.created_at} absolute /> },
    { label: "From", value: b.from || null, span: true },
    { label: "Reply-to", value: b.reply_to?.length ? b.reply_to.join(", ") : null },
    { label: (b.segment_ids?.length ?? 0) > 1 ? "Segments" : "Segment", value: segName ?? null },
    { label: "Topic", value: topicName ?? (b.topic_id || "None") },
    { label: "Scheduled", value: b.scheduled_at ? <Time value={b.scheduled_at} absolute /> : null },
    { label: "Ramp", value: <span className="mono">{plan}</span> },
    { label: "Days", value: r.days_total != null ? <Num>{r.days_total}</Num> : null },
    ...(r.mode !== "none" ? [{ label: "Day gap", value: (r.day_gap_hours ?? 8) === 0 ? "No minimum" : <>at least <Num>{gapLabel(r.day_gap_hours ?? 8)}</Num></> }] : []),
    { label: "Window", value: o.window ? <><Num>{o.window.start}-{o.window.end}</Num> {o.window.tz}</> : "Any time" },
    { label: "Pacing", value: <><Num>1</Num> every <Num>{o.pacing_seconds}s</Num></> },
    { label: "Hourly cap", value: o.hourly_cap != null ? <Num>{o.hourly_cap.toLocaleString("en-US")}</Num> : "None" },
    { label: "Safety", value: cap(o.safety.preset) },
    { label: "Max bounce", value: <Num>{pctStr(o.safety.max_bounce_rate)}</Num> },
    { label: "Max complaint", value: <Num>{pctStr(o.safety.max_complaint_rate)}</Num> },
    { label: "Min sample", value: <Num>{o.safety.min_sample}</Num> },
    { label: "Pause on first bounce", value: !o.safety.pause_on_bounce ? "Off" : bounceUsed ? "Used · resumed after a bounce pause" : "On · any day" },
    { label: "Pause on first complaint", value: o.safety.pause_on_complaint ? <>On · day <Num>1</Num></> : "Off" },
    ...(o.tracking ? [{ label: "Tracking", value: o.tracking.opens && o.tracking.clicks ? "Opens and clicks" : o.tracking.opens ? "Opens only" : o.tracking.clicks ? "Clicks only" : "Off" }] : []),
    { label: "Last test", value: o.last_test_at ? <Time value={o.last_test_at} /> : "Never" },
  ];
}
