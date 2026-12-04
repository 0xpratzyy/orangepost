import { useState } from "react";
import { Check } from "@phosphor-icons/react";
import { href } from "../router";
import { CodeBlock, PageHeader, stagger } from "../ui";
import { FIRST_EMAIL_CURL } from "./Emails";

const KEY = "outbox.setup";
function load(): boolean[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}

export function Setup() {
  const origin = location.origin;
  const [done, setDone] = useState<boolean[]>(load);
  const flip = (i: number) => {
    const next = [0, 1, 2, 3].map((k) => (k === i ? !done[k] : !!done[k]));
    setDone(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };

  const steps: { title: string; body: React.ReactNode; optional?: boolean }[] = [
    { title: "Onboard your sending domain", body: <>In Cloudflare, open <b className="font-medium text-fg">Email Service</b> and add the domain you will send from. Publish the DNS records it lists and wait for verification.</> },
    { title: "Create the events queue", body: <>Create a queue named <code className="mono text-fg">outbox-events</code>, then subscribe it to <b className="font-medium text-fg">Email Sending</b> events for your domain. That is how delivery, bounce and complaint events reach Outbox.</> },
    { title: "Create an API key", body: <>Make a sending-access key on the <a className="text-fg underline underline-offset-2" href={href("/api-keys")}>API keys</a> page and keep it out of source control.</> },
    { title: "Add a webhook", optional: true, body: <>Optional. Point an HTTPS endpoint at <a className="text-fg underline underline-offset-2" href={href("/webhooks")}>Webhooks</a> to receive events in your own app.</> },
  ];
  const count = done.filter(Boolean).length;

  const node = `npm i resend

# point the official SDK at Outbox
export RESEND_BASE_URL=${origin}
export OUTBOX_API_KEY=ob_xxxxxxxx

// send.mjs
import { Resend } from "resend";

const resend = new Resend(process.env.OUTBOX_API_KEY);

const { data, error } = await resend.emails.send({
  from: "Acme <hello@yourdomain.com>",
  to: ["you@example.com"],
  subject: "Hello from Outbox",
  html: "<p>It works.</p>",
});

console.log(error ?? data);`;

  return (
    <div>
      <PageHeader title="Setup" sub="From a fresh deploy to a first delivered email." />

      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]">
        <section className="panel reveal self-start" style={stagger(1)}>
          <div className="th !flex justify-between">
            <h2 className="eyebrow">Checklist</h2>
            <span className="mono text-[12px] text-faint">{count}/4</span>
          </div>
          <ol>
            {steps.map((s, i) => (
              <li key={i} className="px-6 border-b border-line last:border-0 reveal" style={stagger(i + 2)}>
                <button onClick={() => flip(i)} className="w-full text-left flex gap-4 py-4 group" aria-pressed={!!done[i]}>
                  <span
                    className="mt-[2px] h-[18px] w-[18px] flex-none rounded-[5px] border grid place-items-center transition-colors duration-300"
                    style={{ borderColor: done[i] ? "#ececef" : "var(--line-strong)", background: done[i] ? "#ececef" : "transparent" }}
                  >
                    <Check size={11} weight="bold" style={{ color: "#0a0a0c", opacity: done[i] ? 1 : 0, transform: done[i] ? "none" : "scale(.6)", transition: "all .3s var(--ease)" }} />
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      <span className="mono text-[12px] text-faint">{String(i + 1).padStart(2, "0")}</span>
                      <span className="font-medium" style={{ color: done[i] ? "var(--muted)" : undefined, textDecoration: done[i] ? "line-through" : undefined, textDecorationColor: "var(--faint)" }}>{s.title}</span>
                      {s.optional && <span className="chip">optional</span>}
                    </span>
                    <span className="block text-muted text-[13px] mt-1 leading-relaxed">{s.body}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </section>

        <div className="min-w-0 flex flex-col gap-10">
          <section className="reveal" style={stagger(3)}>
            <h2 className="eyebrow mb-1">Node, with the official Resend SDK</h2>
            <p className="text-muted text-[13px] mb-3">Outbox speaks the Resend API, so the SDK only needs a different base URL.</p>
            <CodeBlock code={node} lang="shell + js" />
          </section>
          <section className="reveal" style={stagger(4)}>
            <h2 className="eyebrow mb-1">Plain curl</h2>
            <p className="text-muted text-[13px] mb-3">Same request, no SDK. Your origin is filled in for you.</p>
            <CodeBlock code={FIRST_EMAIL_CURL} lang="curl" />
          </section>
          <section className="panel panel-pad reveal" style={stagger(5)}>
            <h2 className="eyebrow mb-1">Verifying webhooks</h2>
            <p className="text-muted text-[13px] leading-relaxed max-w-[62ch]">
              Signatures are Svix-compatible. Each request carries <code className="mono text-fg">svix-id</code>, <code className="mono text-fg">svix-timestamp</code> and <code className="mono text-fg">svix-signature</code> headers, signed with the endpoint's <code className="mono text-fg">whsec_</code> secret. The <code className="mono text-fg">svix</code> package or Resend's verify helpers both work, so verify against the raw request body.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
