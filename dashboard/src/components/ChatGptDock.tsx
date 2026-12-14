import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ChatCircleText,
  CheckCircle,
  Copy,
  EnvelopeSimple,
  FlowArrow,
  FunnelSimple,
  GearSix,
  Key,
  Lightning,
  PaperPlaneTilt,
  PlugsConnected,
  ShieldCheck,
  SignOut,
  Sparkle,
  Terminal,
  X,
  type Icon as PhIcon,
} from "@phosphor-icons/react";
import {
  automationsApi,
  broadcastsApi,
  chatgptApi,
  segmentsApi,
  templatesApi,
  useApi,
  type ChatGptAppDef,
  type ChatGptStatus,
} from "../api";
import { navigate } from "../router";
import { Button, Skeleton, toast } from "../ui";
import { STEP_CATALOG } from "./automation/catalog";

/* =====================================================================================
 * Right-hand ChatGPT Side Dock — lives inside `.frame` beside every Orangepost page.
 *
 * - Toggle with ⌘J / Ctrl+J or the ChatGPT trigger from any page.
 * - Context-aware: auto-picks the best in-product app for the current route
 *   (Automations → Workflow Architect, Broadcasts/Templates → Email Writer,
 *    Audience → Segment Builder, Domains → Deliverability Lab, else Copilot).
 * - Inline Sign in with ChatGPT (OAuth 2.0 + PKCE `chatgpt.tokens.use.direct`),
 *   OpenAI API key fallback, and 2-way MCP endpoint config — no nested drawers.
 * ===================================================================================== */

const APP_SHORT: Record<ChatGptAppDef["id"], { label: string; Icon: PhIcon }> = {
  "workflow-architect": { label: "Workflows", Icon: FlowArrow },
  "email-writer": { label: "Writer", Icon: EnvelopeSimple },
  "segment-builder": { label: "Segments", Icon: FunnelSimple },
  "deliverability-lab": { label: "Health", Icon: ShieldCheck },
  "workspace-copilot": { label: "Copilot", Icon: ChatCircleText },
};

interface ChatMsg {
  role: "user" | "assistant";
  content: string;
}

export function defaultAppForRoute(section: string): ChatGptAppDef["id"] {
  if (section === "automations") return "workflow-architect";
  if (section === "broadcasts" || section === "templates" || section === "emails") return "email-writer";
  if (section === "audience" || section === "contacts" || section === "suppressions") return "segment-builder";
  if (section === "domains") return "deliverability-lab";
  return "workspace-copilot";
}

/** Open the right-hand ChatGPT dock from any page (optionally targeting a specific in-product app). */
export function openChatGptDock(app?: ChatGptAppDef["id"]) {
  window.dispatchEvent(new CustomEvent("orangepost:chatgpt", { detail: { open: true, app: app ?? null } }));
}

export interface ChatGptDockProps {
  open: boolean;
  onClose: () => void;
  routeSection: string;
  requestedApp?: ChatGptAppDef["id"] | null;
}

export function ChatGptDock({ open, onClose, routeSection, requestedApp }: ChatGptDockProps) {
  const status = useApi<ChatGptStatus>(open ? chatgptApi.statusPath() : null);

  const [activeAppId, setActiveAppId] = useState<ChatGptAppDef["id"]>(() => requestedApp ?? defaultAppForRoute(routeSection));
  const [userPicked, setUserPicked] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [authTab, setAuthTab] = useState<"oauth" | "api_key" | "mcp">("oauth");

  // Connection form state
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [savingCfg, setSavingCfg] = useState(false);
  const [startingOAuth, setStartingOAuth] = useState(false);
  const [pendingAuthUrl, setPendingAuthUrl] = useState<string | null>(null);
  const [callbackInput, setCallbackInput] = useState("");
  const [completingOAuth, setCompletingOAuth] = useState(false);

  // Runner state
  const [prompt, setPrompt] = useState("");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Record<string, any> | null>(null);
  const [history, setHistory] = useState<ChatMsg[]>([]);
  const [applying, setApplying] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (requestedApp) {
      setActiveAppId(requestedApp);
      setUserPicked(true);
      setShowSetup(false);
    }
  }, [requestedApp]);

  useEffect(() => {
    if (!userPicked) {
      setActiveAppId(defaultAppForRoute(routeSection));
    }
  }, [routeSection, userPicked]);

  useEffect(() => {
    if (status.data?.client_id_raw && !clientId) {
      setClientId(status.data.client_id_raw);
    }
  }, [status.data, clientId]);

  useEffect(() => {
    if (open && !showSetup) {
      const t = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 80);
      return () => window.clearTimeout(t);
    }
  }, [open, showSetup, activeAppId]);

  const apps = status.data?.apps ?? [];
  const activeApp = useMemo(
    () => apps.find((a) => a.id === activeAppId) ?? apps[0] ?? null,
    [apps, activeAppId],
  );

  if (!open) return null;

  const selectApp = (id: ChatGptAppDef["id"]) => {
    setActiveAppId(id);
    setUserPicked(true);
    setShowSetup(false);
    setResult(null);
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).then(() => toast.success(`${label} copied`));
  };

  const handleSaveOAuthConfig = async () => {
    setSavingCfg(true);
    try {
      await chatgptApi.saveConfig({
        client_id: clientId.trim() || null,
        ...(clientSecret.trim() ? { client_secret: clientSecret.trim() } : {}),
      });
      toast.success("ChatGPT OAuth config saved");
      status.reload();
    } catch (e: any) {
      toast.error("Couldn't save OAuth config", { body: e?.message ?? String(e) });
    } finally {
      setSavingCfg(false);
    }
  };

  const handleSignInWithChatGpt = async () => {
    setStartingOAuth(true);
    try {
      if (clientId.trim() && clientId.trim() !== status.data?.client_id_raw) {
        await chatgptApi.saveConfig({
          client_id: clientId.trim(),
          ...(clientSecret.trim() ? { client_secret: clientSecret.trim() } : {}),
        });
      }
      const res = await chatgptApi.startOAuth();
      if (res.flow === "redirect") {
        window.location.href = res.authorize_url;
        return;
      }
      setPendingAuthUrl(res.authorize_url);
      setCallbackInput("");
      setAuthTab("oauth");
      setShowSetup(true);
      window.open(res.authorize_url, "_blank", "noopener,noreferrer");
    } catch (e: any) {
      toast.error("Couldn't start ChatGPT sign-in", { body: e?.message ?? String(e) });
      setShowSetup(true);
      setAuthTab("oauth");
    } finally {
      setStartingOAuth(false);
    }
  };

  const handleCompleteCallback = async (raw?: string) => {
    const val = (raw ?? callbackInput).trim();
    if (!val || completingOAuth) return;
    setCompletingOAuth(true);
    try {
      await chatgptApi.completeOAuth(val);
      setPendingAuthUrl(null);
      setCallbackInput("");
      setShowSetup(false);
      toast.success("Signed in with ChatGPT", { body: "Your ChatGPT plan is now connected." });
      status.reload();
    } catch (e: any) {
      toast.error("Couldn't finish ChatGPT sign-in", { body: e?.message ?? String(e) });
    } finally {
      setCompletingOAuth(false);
    }
  };

  const handleSaveApiKey = async () => {
    if (!apiKey.trim()) return;
    setSavingCfg(true);
    try {
      await chatgptApi.saveConfig({ api_key: apiKey.trim() });
      setApiKey("");
      toast.success("OpenAI API key saved");
      status.reload();
      setShowSetup(false);
    } catch (e: any) {
      toast.error("Invalid API key", { body: e?.message ?? String(e) });
    } finally {
      setSavingCfg(false);
    }
  };

  const handleModelChange = async (model: string) => {
    try {
      await chatgptApi.saveConfig({ model });
      status.reload();
      toast.success(`Model: ${model}`);
    } catch (e: any) {
      toast.error("Couldn't switch model", { body: e?.message ?? String(e) });
    }
  };

  const handleDisconnect = async () => {
    try {
      await chatgptApi.disconnect(status.data?.mode === "api_key");
      toast.success("Disconnected");
      status.reload();
    } catch (error) {
      toast.error("Could not disconnect", { body: String(error) });
    }
  };

  const runCurrentApp = async (overridePrompt?: string) => {
    if (!activeApp) return;
    const text = (overridePrompt ?? prompt).trim();
    if (!text || running) return;
    if (!status.data?.connected) {
      setShowSetup(true);
      return;
    }

    setRunning(true);
    try {
      const nextHistory = activeApp.id === "workspace-copilot" ? [...history, { role: "user" as const, content: text }] : [];
      if (activeApp.id === "workspace-copilot") {
        setHistory(nextHistory);
        setPrompt("");
      }
      const res = await chatgptApi.runApp(activeApp.id, {
        prompt: text,
        history: activeApp.id === "workspace-copilot" ? history.slice(-12) : undefined,
      });
      setResult(res);
      if (activeApp.id === "workspace-copilot") {
        setHistory([...nextHistory, { role: "assistant", content: String(res.message ?? "") }]);
      }
    } catch (e: any) {
      toast.error("ChatGPT error", { body: e?.message ?? String(e) });
    } finally {
      setRunning(false);
    }
  };

  const applyWorkflow = async () => {
    const auto = result?.automation;
    if (!auto?.steps?.length) return;
    setApplying(true);
    try {
      const created = await automationsApi.create({
        name: auto.name || "ChatGPT Automation",
        description: auto.description || null,
        status: "disabled",
        steps: auto.steps,
        connections: auto.connections ?? [],
      });
      toast.success(`Created "${created.name}"`);
      navigate(`/automations/${created.id}/edit`);
    } catch (e: any) {
      toast.error("Couldn't create automation", { body: e?.message ?? String(e) });
    } finally {
      setApplying(false);
    }
  };

  const saveAsTemplate = async () => {
    const em = result?.email;
    if (!em?.html) return;
    setApplying(true);
    try {
      const created = await templatesApi.create({
        name: em.name || em.subject || "ChatGPT Draft",
        subject: em.subject || "",
        html: em.html,
        text: em.text || undefined,
      });
      toast.success("Saved as template");
      navigate(`/templates/${created.id}/edit`);
    } catch (e: any) {
      toast.error("Couldn't save template", { body: e?.message ?? String(e) });
    } finally {
      setApplying(false);
    }
  };

  const saveAsBroadcast = async () => {
    const em = result?.email;
    if (!em?.html) return;
    setApplying(true);
    try {
      const created = await broadcastsApi.create({
        name: em.name || em.subject || "ChatGPT Broadcast",
        subject: em.subject || "",
        html: em.html,
        text: em.text || undefined,
        draft: true,
        send: false,
      });
      toast.success("Created broadcast draft");
      navigate(`/broadcasts/${created.id}/edit`);
    } catch (e: any) {
      toast.error("Couldn't create broadcast", { body: e?.message ?? String(e) });
    } finally {
      setApplying(false);
    }
  };

  const createSegment = async () => {
    const seg = result?.segment;
    if (!seg?.filter) return;
    setApplying(true);
    try {
      await segmentsApi.create({ name: seg.name || "ChatGPT Segment", filter: seg.filter });
      toast.success(`Created segment "${seg.name}"`);
      navigate("/audience/segments");
    } catch (e: any) {
      toast.error("Couldn't create segment", { body: e?.message ?? String(e) });
    } finally {
      setApplying(false);
    }
  };

  const mcpUrl = status.data?.redirect_uri
    ? status.data.redirect_uri.replace(/\/chatgpt\/oauth\/callback$/, "/chatgpt/mcp")
    : `${window.location.origin}/chatgpt/mcp`;

  const panelContent = (
    <div className="flex-1 flex flex-col min-h-0 h-full bg-side">
      {/* Compact Top Header */}
      <div className="h-[48px] px-3.5 border-b border-line flex items-center gap-2 flex-none">
        <span
          className="w-6 h-6 rounded-md grid place-items-center flex-none"
          style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
        >
          <Sparkle size={14} weight="fill" />
        </span>
        <span className="text-[13.5px] font-semibold text-fg">ChatGPT</span>
        {status.data?.connected && (
          <span
            className="w-[6px] h-[6px] rounded-full flex-none"
            style={{ background: "var(--ok)" }}
            title={status.data.mode === "oauth" ? "Signed in with ChatGPT" : "API key connected"}
          />
        )}
        <div className="flex-1" />
        {status.data?.connected && (
          <select
            aria-label="Model"
            className="input !h-[26px] !w-auto !px-2 !pr-6 mono text-[11px]"
            value={status.data.model}
            onChange={(e) => void handleModelChange(e.target.value)}
          >
            {status.data.models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          className={`icon-btn ${showSetup ? "!bg-active !text-fg" : ""}`}
          title="ChatGPT connection & MCP settings"
          aria-label="ChatGPT settings"
          onClick={() => setShowSetup((v) => !v)}
        >
          <GearSix size={14} />
        </button>
        <button type="button" className="icon-btn" title="Close (⌘J)" aria-label="Close ChatGPT" onClick={onClose}>
          <X size={14} />
        </button>
      </div>

      {/* App Switcher Pills */}
      {!showSetup && apps.length > 0 && (
        <div className="px-3 py-2 border-b border-line flex items-center flex-wrap gap-1 flex-none">
          {apps.map((app) => {
            const meta = APP_SHORT[app.id];
            const Icon = meta.Icon;
            const active = activeApp?.id === app.id;
            return (
              <button
                key={app.id}
                type="button"
                aria-selected={active}
                onClick={() => selectApp(app.id)}
                className={`h-[26px] px-2 rounded-full inline-flex items-center gap-1 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                  active ? "bg-active text-fg" : "text-muted hover:text-fg-2 hover:bg-hover"
                }`}
              >
                <Icon size={12} weight={active ? "fill" : "regular"} style={active ? { color: "var(--accent)" } : undefined} />
                {meta.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Body: either Connection Setup OR Active App Workspace */}
      <div className="flex-1 min-h-0 overflow-y-auto thin-scroll p-3.5 space-y-3.5">
        {status.loading && !status.data ? (
          <div className="space-y-2.5">
            <Skeleton h={48} />
            <Skeleton h={48} i={1} />
            <Skeleton h={48} i={2} />
          </div>
        ) : showSetup ? (
          /* INLINE CONNECTION / SIGN IN WITH CHATGPT VIEW */
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="text-[13px] font-semibold text-fg">Connection</div>
              <button type="button" className="text-[11.5px] text-accent hover:underline" onClick={() => setShowSetup(false)}>
                ← Back to apps
              </button>
            </div>

            {status.data?.connected && (
              <div className="p-3 rounded-lg border border-line bg-raised flex items-center gap-2.5">
                <CheckCircle size={15} weight="fill" style={{ color: "var(--ok)" }} />
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium text-fg truncate">
                    {status.data.mode === "oauth"
                      ? status.data.profile?.name || status.data.profile?.email || "Signed in with ChatGPT"
                      : `OpenAI API key ••${status.data.api_key_last4}`}
                  </div>
                  {status.data.mode === "oauth" && (
                    <div className="text-[11px] text-faint mono truncate">chatgpt.tokens.use.direct</div>
                  )}
                </div>
                {status.data.mode === "api_key" && status.data.api_key_source === "secret" ? (
                  <span className="text-[11px] text-muted">Worker secret</span>
                ) : <button
                  type="button"
                  className="icon-btn hover:text-[var(--danger)]"
                  title="Disconnect"
                  onClick={() => void handleDisconnect()}
                >
                  <SignOut size={14} />
                </button>}
              </div>
            )}

            <div className="seg w-full">
              <button type="button" className="seg-item flex-1" aria-selected={authTab === "oauth"} onClick={() => setAuthTab("oauth")}>
                ChatGPT OAuth
              </button>
              <button type="button" className="seg-item flex-1" aria-selected={authTab === "api_key"} onClick={() => setAuthTab("api_key")}>
                API key
              </button>
              <button type="button" className="seg-item flex-1" aria-selected={authTab === "mcp"} onClick={() => setAuthTab("mcp")}>
                MCP
              </button>
            </div>

            {authTab === "oauth" && (
              <div className="space-y-3">
                <p className="text-[12px] text-muted leading-relaxed">
                  Sign in or sign up with your ChatGPT account to use your Plus/Pro plan directly inside Orangepost — no API key needed.
                </p>

                <Button
                  variant="primary"
                  size="sm"
                  className="w-full"
                  busy={startingOAuth}
                  icon={<PlugsConnected size={14} />}
                  onClick={() => void handleSignInWithChatGpt()}
                >
                  Continue with ChatGPT
                </Button>

                {pendingAuthUrl && (
                  <div className="p-3 rounded-[10px] border border-[var(--accent-line)] bg-raised space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-fg">Finish sign-in</span>
                      <a
                        href={pendingAuthUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11.5px] text-accent hover:underline"
                      >
                        Open ChatGPT tab ↗
                      </a>
                    </div>
                    <p className="text-[11.5px] text-muted leading-snug">
                      After clicking <strong className="text-fg-2">Allow</strong> on ChatGPT, copy the redirect URL from that tab&apos;s address bar (<span className="mono text-[10.5px]">http://127.0.0.1:1455/auth/callback?…</span>) and paste it below.
                    </p>
                    <input
                      className="input mono text-[11.5px]"
                      placeholder="http://127.0.0.1:1455/auth/callback?code=…"
                      value={callbackInput}
                      onChange={(e) => {
                        const v = e.target.value;
                        setCallbackInput(v);
                        if (v.includes("code=") && v.includes("state=")) {
                          void handleCompleteCallback(v);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void handleCompleteCallback();
                      }}
                    />
                    <div className="flex gap-1.5">
                      <Button
                        variant="primary"
                        size="sm"
                        className="flex-1"
                        busy={completingOAuth}
                        disabled={!callbackInput.trim()}
                        onClick={() => void handleCompleteCallback()}
                      >
                        Complete sign-in
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => setPendingAuthUrl(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}

                <details className="pt-2 border-t border-line">
                  <summary className="text-[11.5px] text-muted cursor-pointer hover:text-fg select-none">
                    Custom OAuth Client ID (optional)
                  </summary>
                  <div className="mt-3 space-y-3">
                    <div>
                      <label className="label">Redirect URI</label>
                      <div className="flex gap-1.5">
                        <input readOnly className="input mono text-[11.5px]" value={status.data?.redirect_uri ?? ""} />
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm !px-2"
                          onClick={() => status.data?.redirect_uri && copyText(status.data.redirect_uri, "Redirect URI")}
                        >
                          <Copy size={13} />
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="label">OpenAI OAuth Client ID</label>
                      <input
                        className="input mono text-[12px]"
                        placeholder="oaiapp_…"
                        value={clientId}
                        onChange={(e) => setClientId(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="label">Client Secret (optional)</label>
                      <input
                        type="password"
                        className="input mono text-[12px]"
                        placeholder={status.data?.has_client_secret ? "•••••••• (saved)" : "Leave blank for PKCE"}
                        value={clientSecret}
                        onChange={(e) => setClientSecret(e.target.value)}
                      />
                    </div>
                    <Button variant="secondary" size="sm" busy={savingCfg} onClick={() => void handleSaveOAuthConfig()}>
                      Save custom client
                    </Button>
                  </div>
                </details>
              </div>
            )}

            {authTab === "api_key" && (
              <div className="space-y-3">
                <p className="text-[12px] text-muted">
                  Set the <span className="mono">OPENAI_API_KEY</span> Worker secret or save a key in D1 for this workspace. OpenAI bills API usage separately.
                </p>
                <input
                  type="password"
                  className="input mono text-[12px]"
                  disabled={status.data?.api_key_source === "secret"}
                  placeholder={status.data?.api_key_last4 ? `sk-••••${status.data.api_key_last4}` : "sk-proj-…"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                />
                <Button variant="primary" size="sm" className="w-full" busy={savingCfg} disabled={status.data?.api_key_source === "secret" || !apiKey.trim()} icon={<Key size={13} />} onClick={() => void handleSaveApiKey()}>
                  Connect API key
                </Button>
              </div>
            )}

            {authTab === "mcp" && (
              <div className="space-y-3">
                <p className="text-[12px] text-muted">
                  For MCP clients that support a full-access Orangepost bearer key. The send_event tool can run live workflows.
                </p>
                <div>
                  <label className="label">MCP Endpoint</label>
                  <div className="flex gap-1.5">
                    <input readOnly className="input mono text-[11.5px]" value={mcpUrl} />
                    <button type="button" className="btn btn-secondary btn-sm !px-2" onClick={() => copyText(mcpUrl, "MCP URL")}>
                      <Copy size={13} />
                    </button>
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-raised border border-line text-[11.5px] text-muted">
                  <div className="font-medium text-fg-2 mb-1 flex items-center gap-1.5">
                    <Terminal size={12} /> Exposed tools
                  </div>
                  <div className="mono text-[11px]">list_automations · send_event · list_segments · list_templates</div>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* ACTIVE APP VIEW */
          <>
            {/* Compact Connect Prompt if disconnected */}
            {status.data && !status.data.connected && (
              <div className="p-3 rounded-[10px] border border-[var(--accent-line)] bg-raised space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <PlugsConnected size={16} style={{ color: "var(--accent)" }} className="mt-0.5 flex-none" />
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold text-fg">Continue with ChatGPT</div>
                    <p className="text-[11.5px] text-muted mt-0.5">
                      Sign in or sign up with ChatGPT to use your Plus/Pro plan directly, or connect an OpenAI API key.
                    </p>
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <Button
                    variant="primary"
                    size="sm"
                    className="flex-1"
                    busy={startingOAuth}
                    onClick={() => void handleSignInWithChatGpt()}
                  >
                    Continue with ChatGPT
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => { setAuthTab("api_key"); setShowSetup(true); }}>
                    API key
                  </Button>
                </div>
              </div>
            )}

            {activeApp && (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-semibold text-fg">{activeApp.name}</div>
                    <div className="text-[11.5px] text-muted mt-0.5">{activeApp.tagline}</div>
                  </div>
                  {activeApp.id === "workspace-copilot" && history.length > 0 && (
                    <button type="button" className="text-[11px] text-faint hover:text-fg" onClick={() => setHistory([])}>
                      Clear
                    </button>
                  )}
                </div>

                {/* Starters when empty */}
                {!result && history.length === 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="eyebrow">Quick starters</div>
                    {activeApp.starters.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => {
                          setPrompt(s);
                          if (status.data?.connected) void runCurrentApp(s);
                        }}
                        className="w-full p-2.5 rounded-[9px] border border-line bg-raised hover:border-line-strong text-left text-[12px] text-fg-2 flex items-start gap-2 group transition-colors"
                      >
                        <Sparkle size={12.5} className="text-faint group-hover:text-accent flex-none mt-0.5" />
                        <span className="flex-1 leading-snug">{s}</span>
                        <ArrowRight size={12} className="text-faint group-hover:text-fg flex-none mt-0.5" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Copilot thread */}
                {activeApp.id === "workspace-copilot" && history.length > 0 && (
                  <div className="space-y-2.5">
                    {history.map((m, i) => (
                      <div
                        key={i}
                        className={`p-2.5 rounded-[9px] text-[12.5px] whitespace-pre-wrap leading-relaxed ${
                          m.role === "user" ? "bg-active text-fg ml-6" : "bg-raised border border-line text-fg-2 mr-2"
                        }`}
                      >
                        {m.content}
                      </div>
                    ))}
                  </div>
                )}

                {/* Workflow Architect card */}
                {activeApp.id === "workflow-architect" && result?.automation && (
                  <div className="p-3 rounded-[10px] border border-line bg-raised space-y-2.5">
                    {result.message && <p className="text-[12px] text-muted">{result.message}</p>}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-fg truncate">{result.automation.name}</span>
                      <span className="chip mono text-[10.5px]">
                        <Lightning size={10} weight="fill" style={{ color: "var(--accent)" }} />
                        {result.automation.trigger_event}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {(result.automation.steps ?? []).map((st: any, idx: number) => {
                        const meta = STEP_CATALOG[st.type as keyof typeof STEP_CATALOG];
                        const I = meta?.Icon ?? Lightning;
                        return (
                          <div key={st.key} className="flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-sunk border border-line text-[12px]">
                            <span className="mono text-[10.5px] text-faint">{idx + 1}.</span>
                            <I size={13} className="text-muted flex-none" />
                            <span className="text-fg truncate">{st.label || meta?.label || st.type}</span>
                          </div>
                        );
                      })}
                    </div>
                    <Button variant="primary" size="sm" className="w-full" busy={applying} icon={<FlowArrow size={13} />} onClick={() => void applyWorkflow()}>
                      Open in Visual Builder
                    </Button>
                  </div>
                )}

                {/* Email Writer card */}
                {activeApp.id === "email-writer" && result?.email && (
                  <div className="rounded-[10px] border border-line bg-raised overflow-hidden">
                    <div className="px-3 py-2 border-b border-line text-[12px]">
                      <div className="font-medium text-fg truncate">{result.email.subject}</div>
                      {result.email.preheader && <div className="text-[11px] text-faint truncate">{result.email.preheader}</div>}
                    </div>
                    <iframe
                      title="Email draft preview"
                      className="block w-full h-[220px] bg-white"
                      sandbox=""
                      srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>body{font:14px/1.5 system-ui;margin:16px;overflow-wrap:anywhere}</style>${String(result.email.html ?? "")}`}
                    />
                    <div className="px-3 py-2 border-t border-line flex gap-1.5">
                      <Button variant="secondary" size="sm" className="flex-1" busy={applying} onClick={() => void saveAsTemplate()}>
                        Save template
                      </Button>
                      <Button variant="primary" size="sm" className="flex-1" busy={applying} onClick={() => void saveAsBroadcast()}>
                        Broadcast draft
                      </Button>
                    </div>
                  </div>
                )}

                {/* Segment Builder card */}
                {activeApp.id === "segment-builder" && result?.segment && (
                  <div className="p-3 rounded-[10px] border border-line bg-raised space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-fg">{result.segment.name}</span>
                      <span className="chip mono text-[10.5px]">{result.segment.filter?.match}</span>
                    </div>
                    <div className="space-y-1">
                      {(result.segment.filter?.rules ?? []).map((r: any, idx: number) => (
                        <div key={idx} className="px-2.5 py-1.5 rounded-md bg-sunk border border-line mono text-[11.5px] text-fg-2">
                          {r.field}{r.key ? `.${r.key}` : ""} <span className="text-accent">{r.op}</span> {r.value ?? ""}
                        </div>
                      ))}
                    </div>
                    <Button variant="primary" size="sm" className="w-full" busy={applying} onClick={() => void createSegment()}>
                      Create segment
                    </Button>
                  </div>
                )}

                {/* Deliverability Lab card */}
                {activeApp.id === "deliverability-lab" && result && (
                  <div className="p-3 rounded-[10px] border border-line bg-raised space-y-3">
                    <div className="flex items-center gap-2.5">
                      {typeof result.score === "number" && (
                        <div className="px-2.5 py-1 rounded-md bg-sunk border border-line mono text-[16px] font-semibold" style={{ color: result.score >= 80 ? "var(--ok)" : "var(--warn)" }}>
                          {result.score}
                        </div>
                      )}
                      <p className="text-[12px] text-fg-2 flex-1">{result.message}</p>
                    </div>
                    {Array.isArray(result.variants) && result.variants.length > 0 && (
                      <div className="space-y-1">
                        <div className="eyebrow">Subject variants</div>
                        {result.variants.map((v: string, i: number) => (
                          <div key={i} className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-md bg-sunk border border-line text-[12px]">
                            <span className="text-fg truncate">{v}</span>
                            <button type="button" className="icon-btn !w-6 !h-6" onClick={() => copyText(v, "Subject")}>
                              <Copy size={12} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    {Array.isArray(result.tips) && result.tips.length > 0 && (
                      <ul className="list-disc pl-4 text-[12px] text-muted space-y-1">
                        {result.tips.map((t: string, i: number) => <li key={i}>{t}</li>)}
                      </ul>
                    )}
                  </div>
                )}

                {running && (
                  <div className="space-y-2 py-1">
                    <Skeleton w="70%" h={12} />
                    <Skeleton w="92%" h={12} i={1} />
                    <Skeleton w="50%" h={12} i={2} />
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>

      {/* Bottom Prompt Bar */}
      {!showSetup && activeApp && (
        <div className="p-3 border-t border-line bg-raised flex items-end gap-1.5 flex-none">
          <textarea
            ref={inputRef}
            rows={2}
            className="input flex-1 !min-h-[42px] !py-2 text-[12.5px] resize-none"
            placeholder={activeApp.placeholder}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void runCurrentApp();
              }
            }}
          />
          <Button
            variant="primary"
            size="sm"
            className="!h-[34px] !px-2.5"
            busy={running}
            disabled={!prompt.trim()}
            aria-label="Send to ChatGPT"
            onClick={() => void runCurrentApp()}
          >
            <PaperPlaneTilt size={14} weight="fill" />
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop: docked cleanly on the right edge inside .frame (no blocking scrim!) */}
      <aside
        className="hidden lg:flex flex-col flex-none h-full w-[392px] border-l border-line overflow-hidden"
        aria-label="ChatGPT assistant"
      >
        {panelContent}
      </aside>

      {/* Mobile / tablet: slide-over right sheet */}
      <div className="lg:hidden fixed inset-0 z-[68]" role="dialog" aria-modal="true" aria-label="ChatGPT assistant">
        <div className="scrim" onClick={onClose} />
        <div className="drawer !w-[min(400px,100%)]">{panelContent}</div>
      </div>
    </>
  );
}
