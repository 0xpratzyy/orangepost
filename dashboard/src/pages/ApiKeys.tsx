import { useState } from "react";
import { Plus } from "@phosphor-icons/react";
import { api, useApi, type ApiKey } from "../api";
import { ConfirmButton, Empty, ErrorLine, Field, PageHeader, RowsSkeleton, SecretOnce, Time, stagger } from "../ui";

export function ApiKeys() {
  const { data, error, loading, reload } = useApi<{ data: ApiKey[] }>("/api-keys");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [perm, setPerm] = useState<ApiKey["permission"]>("sending_access");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const [token, setToken] = useState<string>();
  const rows = data?.data ?? [];

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setErr("Give the key a name so you can recognise it later."); return; }
    setBusy(true); setErr(undefined);
    try {
      const r = await api<{ id: string; token: string }>("/api-keys", { method: "POST", body: { name: name.trim(), permission: perm } });
      setToken(r.token); setCreating(false); setName(""); reload();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  async function remove(id: string) {
    setErr(undefined);
    try { await api(`/api-keys/${encodeURIComponent(id)}`, { method: "DELETE" }); reload(); } catch (x) { setErr((x as Error).message); }
  }

  const form = (
    <form onSubmit={create} className="panel panel-pad mb-8 pop-in grid gap-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] items-end">
      <Field label="Name"><input className="input" autoFocus placeholder="production, ci, staging" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Permission">
        <select className="input" value={perm} onChange={(e) => setPerm(e.target.value as ApiKey["permission"])}>
          <option value="sending_access">Sending access</option>
          <option value="full_access">Full access</option>
        </select>
      </Field>
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={busy}>Create key</button>
        <button type="button" className="btn btn-ghost" onClick={() => { setCreating(false); setErr(undefined); }}>Cancel</button>
      </div>
    </form>
  );

  return (
    <div>
      <PageHeader
        title="API keys" sub="Sending access can only send mail. Full access can also manage keys, webhooks and read data, so it can sign in here."
        actions={!creating && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={14} weight="bold" /> New key</button>}
      />
      {token && <SecretOnce title="Your new API key" secret={token} onDismiss={() => setToken(undefined)} />}
      {creating && form}
      <ErrorLine message={err ?? error} onRetry={error ? reload : undefined} />

      {loading && !data ? <RowsSkeleton rows={3} cols={[2, 2, 1, 1]} /> : rows.length === 0 && !error ? (
        <Empty title="No API keys" action={!creating && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={14} weight="bold" /> Create your first key</button>}>
          Create a key, then pass it as <span className="mono text-fg">Authorization: Bearer &lt;key&gt;</span> or to the Resend SDK. Your <span className="mono">ADMIN_TOKEN</span> keeps working for this dashboard either way.
        </Empty>
      ) : (
        <div className="panel"><div className="scroll-x thin-scroll">
          <div className="min-w-[760px]">
            <div className="th grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_120px_90px_90px_auto] gap-x-5">
              <span>Name</span><span>Key</span><span>Permission</span><span className="text-right">Created</span><span className="text-right">Last used</span><span className="w-[130px]" />
            </div>
            <ul>
              {rows.map((k, i) => (
                <li key={k.id} className="tr trow h-16 grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_120px_90px_90px_auto] gap-x-5 reveal" style={stagger(Math.min(i, 12))}>
                  <span className="truncate font-medium">{k.name}</span>
                  <span className="mono text-[12.5px] text-muted truncate">{k.prefix}…</span>
                  <span className={`chip ${k.permission === "full_access" ? "!text-fg" : ""}`}>{k.permission === "full_access" ? "full access" : "sending"}</span>
                  <Time value={k.created_at} className="text-[12px] text-muted text-right" />
                  <Time value={k.last_used_at} className="text-[12px] text-muted text-right" />
                  <span className="w-[130px] flex justify-end"><ConfirmButton label="Delete" onConfirm={() => remove(k.id)} /></span>
                </li>
              ))}
            </ul>
          </div>
        </div></div>
      )}
    </div>
  );
}
