# Outbox

**An open-source, Resend-compatible email API that runs entirely on your own Cloudflare account.**

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/0xpratzyy/outbox)

Outbox puts a developer-friendly product layer on top of [Cloudflare Email Service](https://developers.cloudflare.com/email-service/): API keys, a Resend-compatible REST API, delivery tracking, signed webhooks, scheduled sends and a dashboard. Cloudflare handles delivery, DKIM, IP reputation, retries and suppression lists. One `wrangler deploy` and you're running.

- **Drop-in for the Resend SDK.** Set `RESEND_BASE_URL` to your Outbox URL and existing code keeps working.
- **No servers.** One Worker, D1 for storage, Queues for events and webhooks, a cron trigger for scheduled sends.
- **Cheap.** You pay Cloudflare's Email Sending price ($0.35 per 1,000 after 3,000 included on Workers Paid). Outbox's own Workers, D1 and Queues usage stays inside the Workers Paid allowance for most workloads.

> Cloudflare Email Sending is in **public beta**, so expect changes. Outbox is early software too.

## Features

| | |
|---|---|
| `POST /emails`, `POST /emails/batch` | Resend-compatible request and response shapes, `Idempotency-Key` support |
| Attachments | base64 `content`, Node `Buffer`, or remote `path`; inline images via `content_id` |
| Scheduling | `scheduled_at` as ISO 8601 or `"in 10 minutes"`; reschedule with `PATCH`, cancel with `POST /emails/:id/cancel` |
| Delivery tracking | `delivered`, `delivery_delayed`, `bounced`, `complained`, `failed`, `suppressed`, from Cloudflare event subscriptions |
| Open & click tracking | Optional pixel and signed redirect links |
| Webhooks | Resend-style payloads, **Svix-compatible signatures**, retries with exponential backoff and a delivery log |
| API keys | `full_access` or `sending_access`, stored hashed |
| Dashboard | Overview, email log with event timelines and previews, domains, keys, webhooks, setup guide |

## Quick start

You need a domain on Cloudflare DNS and a Cloudflare account on the **Workers Paid** plan. On the Free plan Email Sending only delivers to verified destination addresses.

There are two ways in. Both end with the same Worker, database and dashboard.

### Option A: one click

1. Click **Deploy to Cloudflare** above. Cloudflare copies this repo into your GitHub or GitLab account, creates the D1 database and queues, and deploys.
2. On the setup page, keep the default queue names (`outbox-events`, `outbox-webhooks`). Set `ADMIN_TOKEN` to the output of `openssl rand -hex 32`. It is your dashboard login. A placeholder or a token under 32 characters is refused on a public URL.
3. Check the deploy command is `npm run deploy` (Worker → Settings → Build). It builds the dashboard and applies the database migrations before deploying.

Then finish the two parts the button can't do:

4. **Onboard your sending domain.** Dashboard → Compute & AI → Email Service → Email Sending → add your domain (or a subdomain like `mail.example.com`) and let Cloudflare add the DNS records. Or run `npx wrangler email sending enable mail.example.com`.
5. **Subscribe to delivery events.** Queues → `outbox-events` → Subscriptions → Subscribe to events → source **Email Sending** → your domain → select all `message.*` events. Do this once per sending domain. Without it, nothing is marked delivered or bounced.
6. Open your `*.workers.dev` URL, sign in with the admin token and follow the **Setup** page. It checks everything above and sends you a test email.

<details>
<summary>If the one-click deploy fails</summary>

- **`Authentication error [code: 10000]` on a D1 or queue step:** the Workers Builds API token is missing D1 Edit or Queues Edit. Add them under My Profile → API Tokens, then retry the build.
- **The new repo only has a README, or the Worker shows "Hello World":** the button failed silently, which is a known Cloudflare issue. Use option B.

</details>

### Option B: from your terminal

```bash
git clone https://github.com/0xpratzyy/outbox && cd outbox
npm install
npm run setup
```

Setup asks for your sending domain (for example `mail.example.com`), then does the rest, including the domain and event subscription steps the button can't do. When it finishes it prints your dashboard URL, an admin token and a curl command to send a test email.

What `npm run setup` does:

1. Logs you in to Cloudflare if needed (`wrangler login`).
2. Enables Email Sending for your domain and checks its DNS records.
3. Finds or creates the `outbox` D1 database and writes its id into `wrangler.jsonc`.
4. Creates the four queues: `outbox-events`, `outbox-webhooks` and their `-dlq` dead-letter queues.
5. Subscribes `outbox-events` to the domain's delivery events (`message.*`).
6. Generates an admin token, builds the dashboard, applies migrations and deploys with the token set as a secret.
7. Saves everything to `.outbox.local.json` (gitignored).

It is safe to run again: every step checks first and skips what is already done, so it doubles as a health check. Flags: `--domain <d>`, `--yes` (no prompts), `--skip-deploy`, `--dry-run` (only runs read-only commands and prints what it would change), `--account <id>` (if your login has several accounts).

Open your Worker URL, sign in with the admin token, and create an API key.

<details>
<summary>Manual setup</summary>

```bash
npx wrangler login
```

**1. Onboard your sending domain.** In the Cloudflare dashboard go to **Compute & AI → Email Service → Email Sending**, add your domain (or a subdomain like `mail.example.com`) and let Cloudflare add the DNS records.

**2. Create the database and queues.**

```bash
npx wrangler d1 create outbox            # paste the database_id into wrangler.jsonc
npx wrangler queues create outbox-events
npx wrangler queues create outbox-webhooks
npx wrangler queues create outbox-events-dlq
npx wrangler queues create outbox-webhooks-dlq
```

**3. Subscribe to delivery events.** In **Queues → outbox-events → Subscriptions → Subscribe to events**, choose source **Email Sending**, pick your sending domain and select all `message.*` events. Repeat for each sending domain. Or from the CLI:

```bash
npx wrangler queues subscription create outbox-events --source email.sending \
  --zone-id <zone id> --domain mail.example.com \
  --events message.delivered,message.deferred,message.bounced,message.failed,message.rejected,message.complained
```

**4. Set the admin token and deploy.**

```bash
npx wrangler secret put ADMIN_TOKEN      # a long random string; it's your dashboard login
npm run deploy                           # builds the dashboard, applies migrations, deploys
```

</details>

## Send an email

**With the Resend SDK (Node):**

```bash
npm i resend
export RESEND_BASE_URL=https://outbox.<your-subdomain>.workers.dev
```

```ts
import { Resend } from "resend";

const resend = new Resend(process.env.OUTBOX_API_KEY); // ob_...

const { data, error } = await resend.emails.send({
  from: "Acme <hello@mail.example.com>",
  to: ["customer@example.net"],
  subject: "Your receipt",
  html: "<p>Thanks for your order.</p>",
});
```

**With curl:**

```bash
curl -X POST https://outbox.<your-subdomain>.workers.dev/emails \
  -H "Authorization: Bearer $OUTBOX_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "from": "Acme <hello@mail.example.com>",
    "to": ["customer@example.net"],
    "subject": "Your receipt",
    "html": "<p>Thanks for your order.</p>"
  }'
```

## Webhooks

Create one in the dashboard or with the API:

```bash
curl -X POST $OUTBOX_URL/webhooks -H "Authorization: Bearer $OUTBOX_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "endpoint": "https://app.example.com/hooks/email", "events": ["email.delivered", "email.bounced"] }'
```

The response includes a `signing_secret` (`whsec_...`). Each delivery has `svix-id`, `svix-timestamp` and `svix-signature` headers, so you can verify it with the [`svix`](https://www.npmjs.com/package/svix) package or any Resend webhook verification helper:

```ts
import { Webhook } from "svix";
const event = new Webhook(process.env.OUTBOX_WEBHOOK_SECRET).verify(rawBody, headers);
```

Event types: `email.scheduled`, `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.failed`, `email.suppressed`, `email.opened`, `email.clicked`, `email.canceled`.

## Configuration

| Name | Type | Description |
|---|---|---|
| `ADMIN_TOKEN` | secret | Dashboard login. Also accepted as a full-access API token. |
| `PUBLIC_URL` | var | Public URL of the deployment, used for tracking links in scheduled sends. Defaults to the request origin. |
| `TRACK_OPENS` | var | `"true"` to add an open-tracking pixel to HTML emails. |
| `TRACK_CLICKS` | var | `"true"` to rewrite links through signed `/t/c/` redirects. |

To limit which addresses the Worker may send from, add `allowed_sender_addresses` to the `send_email` binding in `wrangler.jsonc` ([docs](https://developers.cloudflare.com/email-service/configuration/send-bindings/)).

## API reference

All endpoints take `Authorization: Bearer <api key or ADMIN_TOKEN>`. Errors use Resend's shape: `{ "statusCode": 422, "name": "validation_error", "message": "..." }`.

| Method | Path | Notes |
|---|---|---|
| `POST` | `/emails` | Send or schedule. `sending_access` keys allowed. |
| `POST` | `/emails/batch` | Up to 100 emails, no attachments or scheduling. `sending_access` keys allowed. |
| `GET` | `/emails` | `limit`, `after`, `before`, `status`, `q` |
| `GET` | `/emails/:id` | |
| `GET` | `/emails/:id/events` | Outbox extension: full event timeline |
| `PATCH` | `/emails/:id` | Reschedule (`scheduled_at`) |
| `POST` | `/emails/:id/cancel` | Cancel a scheduled email |
| `POST` / `GET` / `DELETE` | `/api-keys`, `/api-keys/:id` | |
| `POST` / `GET` / `PATCH` / `DELETE` | `/webhooks`, `/webhooks/:id` | |
| `GET` | `/webhooks/:id/deliveries` | Last 50 delivery attempts |
| `GET` | `/stats?days=14` | Daily event counts |
| `GET` | `/domains` | Sending domains seen in your mail |

## How it works

```
your app ──POST /emails──▶ Outbox Worker ──env.EMAIL.send()──▶ Cloudflare Email Service ──▶ inbox
                               │  ▲                                     │
                               ▼  │ D1 (emails, events, keys, webhooks)  │ event subscription
                     cron (scheduled sends)                             ▼
                               ▲                              Queue: outbox-events
                               └──────── queue consumer ◀───────────────┘
                                              │ status update + fan-out
                                              ▼
                                    Queue: outbox-webhooks ──signed POST──▶ your endpoint
```

## Development

```bash
npm run setup:local      # creates .dev.vars with a random ADMIN_TOKEN and migrates the local database
npm run dev              # Worker + built dashboard on http://localhost:8787
npm run dev:dashboard    # dashboard with hot reload on :5173, proxying the API to :8787
npm run typecheck
```

With `wrangler dev`, the `send_email` binding runs in a local simulator: messages are accepted and given a message id, but nothing is delivered. Delivery events only arrive in production.

## Limits

These come from Cloudflare Email Service: 50 recipients per message (to + cc + bcc), 32 attachments, and a size limit that includes attachments (see the [limits page](https://developers.cloudflare.com/email-service/platform/limits/)). Scheduled emails are stored in D1 until sent, so keep their attachments small (a D1 row maxes out at 2 MB).

## Roadmap

- Domain onboarding from the dashboard (Cloudflare API)
- Inbound email (Email Routing → webhook)
- Templates (React Email)
- Contacts, audiences, broadcasts and one-click unsubscribe
- Pluggable providers (for example Amazon SES for very high volume)
- Data retention settings

## License

[MIT](./LICENSE)
