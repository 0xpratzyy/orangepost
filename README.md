# Outbox

**An open-source, Resend-compatible email API that runs on your own Cloudflare account.**

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/0xpratzyy/outbox)

Outbox puts a product layer on top of [Cloudflare Email Service](https://developers.cloudflare.com/email-service/): a Resend-compatible REST API, API keys, delivery tracking, signed webhooks, scheduled sends, broadcasts with warmup and safety limits, contacts and segments, inbound email and a dashboard. Cloudflare handles delivery, DKIM and IP reputation. Outbox is one Worker with D1, two Queues and a cron trigger, and you point the official `resend` SDK at it.

![Overview](docs/screenshots/overview.png)

> Cloudflare Email Sending is in public beta and Outbox is early software. Expect changes.

## Quick start

You need a domain on Cloudflare DNS and a Cloudflare account on the Workers Paid plan. On the Free plan, Email Sending only delivers to verified destination addresses.

```bash
git clone https://github.com/0xpratzyy/outbox && cd outbox
npm install
npm run setup
```

`npm run setup` asks for a sending domain, then does everything the Deploy button cannot: it enables Email Sending for the domain, creates the D1 database and the four queues, subscribes `outbox-events` to the domain's delivery events, generates an admin token, builds the dashboard, applies migrations and deploys. It prints your dashboard URL, the token and a curl command for a test email. It is idempotent, so re-running it doubles as a health check. Flags: `--domain <d>`, `--account <id>`, `--yes`, `--skip-deploy`, `--dry-run`, `--local`.

Local development, with no Cloudflare account needed:

```bash
npm run setup:local   # writes .dev.vars with a random ADMIN_TOKEN and migrates the local D1
npm run dev           # builds the dashboard and starts wrangler dev on http://localhost:8787
```

Locally the `send_email` binding is a simulator: messages are accepted but nothing is delivered, and no delivery events arrive.

### Deploy to Cloudflare button

1. Click the button. Cloudflare copies the repo to your GitHub or GitLab account, creates the D1 database and queues, and deploys.
2. Keep the default queue names (`outbox-events`, `outbox-webhooks`). Set `ADMIN_TOKEN` to the output of `openssl rand -hex 32` (32 characters minimum; a placeholder is refused on a public URL).
3. Check that the deploy command is `npm run deploy` (Worker, Settings, Build).
4. Onboard your sending domain: Cloudflare dashboard, Email Service, Email Sending, add the domain. Or run `npx wrangler email sending enable mail.example.com`. Or connect a Cloudflare API token (see [Onboarding a domain from the dashboard](#onboarding-a-domain-from-the-dashboard)) and use Domains, Add domain, which does steps 4 and 5 for you.
5. Subscribe to delivery events: Queues, `outbox-events`, Subscriptions, source Email Sending, your domain, all `message.*` events. Once per sending domain. Without this nothing is marked delivered or bounced.
6. Open the `*.workers.dev` URL, sign in with the token and follow the onboarding flow and the Setup page, which checks each step and sends a test email.

If the button fails with `Authentication error [code: 10000]` on a D1 or queue step, the Workers Builds API token needs D1 Edit and Queues Edit. If the new repo only has a README or the Worker shows "Hello World", use `npm run setup` instead.

### Deploying and upgrading

```bash
npm run deploy   # builds the dashboard, applies remote D1 migrations, then wrangler deploy
```

Migrations run before the new code goes live, in that order, so the schema is always ready for the Worker. When upgrading an existing deployment, pull the new version and run `npm run deploy`. If you deploy some other way, run `npm run db:migrate` first. Never deploy new code against an unmigrated database.

## Send an email

Create an API key in the dashboard (API keys) or use `ADMIN_TOKEN` directly, then:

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

### Using the Resend SDK

Point the SDK at your deployment with `RESEND_BASE_URL` and use an Outbox API key (`ob_...`). The dashboard Setup page shows the same snippets with your URL filled in.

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

Python works the same way: `pip install resend`, set `resend.api_key` and export `RESEND_BASE_URL`.

## Features

**Transactional**
- `POST /emails` and `POST /emails/batch` (up to 100, strict or permissive validation via `x-batch-validation`), Resend request and response shapes.
- `Idempotency-Key` (a replay returns the original; same key with a different payload returns 409).
- Scheduled sends (`scheduled_at` as ISO 8601 or `"in 10 minutes"`), reschedule with `PATCH`, cancel with `POST /emails/:id/cancel`.
- Attachments as base64 `content` or a remote `path`. Remote URLs must be https and public (private, loopback and link-local hosts are refused, redirects are re-checked, 10 s timeout). Limits: 25 MB per fetched file, 40 MB per email after base64. Inline images via `content_id`. Not supported in batch.
- `tags` and custom `headers`, `cc`, `bcc`, one `reply_to`, `template` with variables.
- Open and click tracking, optional (`TRACK_OPENS`, `TRACK_CLICKS`, or per domain).
- Delivery events from Cloudflare update status: delivered, delayed, bounced, complained, failed, suppressed.

**Webhooks**
- Resend-style payloads with Svix-compatible signatures (`svix-id`, `svix-timestamp`, `svix-signature`), retries with backoff through a queue, a delivery log, event history, replay of any event and signing-secret rotation.

**Domains**
- Domain list with DNS check, per-domain open and click tracking, and warmup: new domains start at 300 a day and grow 1.25x per healthy day up to 10,000, editable per domain.
- Account and domain health levels from bounce and complaint rates. At Suspended, broadcasts are blocked; with `HARD_SUSPEND=true` transactional mail is blocked too.

**Broadcasts**
- Compose in the dashboard or API against a segment, with a topic if you want opt-out per topic.
- Gradual warmup ramp: a starting volume and a growth factor, or a custom per-day schedule, with a day gap and a projection chart.
- Send window (start, end, timezone), pacing between sends, scheduled or immediate start, test sends, preflight checks (postal address, unsubscribe link, public URL, suppressions, typos).
- Safety: auto-pause on bounce or complaint thresholds (conservative, balanced, aggressive or custom), a hard stop at a high bounce rate, and a circuit breaker that pauses a broadcast for a while when sends keep failing for every recipient. Per-recipient retries with backoff.
- One-click unsubscribe: `List-Unsubscribe` and `List-Unsubscribe-Post` headers, a footer link, and a hosted preference page for topics. The page title, description and logo are settings.

**Audience**
- Contacts (global), segments, topics (opt-in or opt-out) and contact properties.
- Dynamic segments: a segment with a filter (email, name, property, created date, status, topic) matches live instead of holding a fixed list.
- CSV import with validation and retry, CSV export, suppressions (with batch add and remove).
- `/audiences` is a legacy alias over segments and contacts.

**Templates and editor**
- Templates with draft and published versions, restore, duplicate and preview with variables.
- A visual email editor. Images are uploaded to D1 (PNG, JPEG, GIF or WebP, up to 1.5 MB) and served from `/a/:file`.

**Inbound**
- Mail routed through Cloudflare Email Routing is stored and fires `email.received`. Read it with `GET /emails/receiving`.

**Operations**
- Request logs (`GET /logs`, `GET /logs/:id`), kept 30 days.
- Usage (`GET /usage`): 30 days of sent, delivered, bounced, complained and request counts, plus the current month.
- Optional daily digest email to your admin address (off by default).
- Alert email when a broadcast is paused.
- Dashboard: Overview, Emails, Broadcasts, Templates, Audience, Suppressions, Domains, Webhooks, API keys, Logs, Usage, Settings, Setup, and a first-run onboarding flow. Most product choices (send window, pacing, warmup, safety preset, pause rules, postal address, preference page, digest) are dashboard Settings with sensible defaults.
- API keys are `full_access` or `sending_access` (optionally scoped to one domain), stored hashed.

| Broadcast composer, Delivery tab | Audience |
|---|---|
| ![Delivery settings](docs/screenshots/broadcast-delivery.png) | ![Audience](docs/screenshots/audience.png) |

## API reference

Every endpoint takes `Authorization: Bearer <api key or ADMIN_TOKEN>`. `sending_access` keys may call only `POST /emails` and `POST /emails/batch`; everything else needs `full_access`. Errors use Resend's shape: `{ "statusCode": 422, "name": "validation_error", "message": "..." }`. List endpoints take `limit`, `after` and `before`.

Compat: `R` matches a Resend endpoint, `X` is an Outbox extension.

### Emails

| Method and path | | Purpose |
|---|---|---|
| `POST /emails` | R | Send or schedule |
| `POST /emails/batch` | R | Send up to 100, no attachments |
| `GET /emails` | R | List (also `status`, `q`, `domain`, `broadcast_id`, `api_key_id`, `from`, `to`) |
| `GET /emails/metrics` | R | Aggregate metrics |
| `GET /emails/:id` | R | Retrieve |
| `PATCH /emails/:id` | R | Reschedule (`scheduled_at`) |
| `POST /emails/:id/cancel` | R | Cancel a scheduled email |
| `GET /emails/:id/events` | X | Event timeline |
| `GET /emails/:id/attachments`, `/:attachmentId` | R | Always 404, see differences below |
| `GET /emails/receiving` | R | List received emails |
| `GET /emails/receiving/:id` | R | Retrieve a received email |

### Broadcasts

| Method and path | | Purpose |
|---|---|---|
| `POST /broadcasts` | R | Create |
| `GET /broadcasts` | R | List |
| `GET /broadcasts/:id` | R | Retrieve |
| `PATCH /broadcasts/:id` | R | Update |
| `DELETE /broadcasts/:id` | R | Delete a draft or scheduled broadcast |
| `POST /broadcasts/:id/send` | R | Send or schedule |
| `GET /broadcasts/:id/recipients` | X | Recipients with status, opens, clicks |
| `GET /broadcasts/:id/clicked-links` | X | Clicked links |
| `GET /broadcasts/:id/events` | X | Pause, resume and ramp events |
| `GET /broadcasts/:id/ramp` | X | Ramp plan and progress |
| `GET /broadcasts/:id/eligibility` | X | Contacts, unsubscribed, suppressed and who would receive it |
| `POST /broadcasts/ramp-preview` | X | Project a ramp before saving |
| `POST /broadcasts/:id/launch` | X | Preflight, then launch a draft or scheduled broadcast now |
| `POST /broadcasts/:id/preflight` | X | Run launch checks |
| `POST /broadcasts/:id/test` | X | Send a test copy |
| `POST /broadcasts/:id/send-now` | X | Move a scheduled broadcast to now (120 s buffer) |
| `POST /broadcasts/:id/pause`, `/resume`, `/cancel`, `/duplicate` | X | Lifecycle |

### Audience

| Method and path | | Purpose |
|---|---|---|
| `POST /contacts`, `GET /contacts`, `GET /contacts/:id`, `PATCH /contacts/:id`, `DELETE /contacts/:id` | R | Contacts |
| `GET /contacts/stats` | X | Counts |
| `GET /contacts/:id/segments`, `POST` and `DELETE /contacts/:id/segments/:segmentId` | R | Segment membership |
| `GET /contacts/:id/topics`, `PATCH /contacts/:id/topics` | R | Topic subscriptions |
| `POST /contacts/imports/validate`, `POST /contacts/imports`, `GET /contacts/imports`, `GET /contacts/imports/:id`, `POST /contacts/imports/:id/retry` | X | CSV import |
| `POST /segments`, `GET /segments`, `GET /segments/:id`, `PATCH /segments/:id`, `DELETE /segments/:id` | R | Segments, static or filter-based |
| `GET /segments/:id/contacts` | X | Members of a segment |
| `POST /segments/preview` | X | Count and sample for a filter |
| `POST /topics`, `GET /topics`, `GET /topics/:id`, `PATCH /topics/:id`, `DELETE /topics/:id` | R | Topics |
| `POST /contact-properties`, `GET /contact-properties`, `GET /contact-properties/:id`, `PATCH /contact-properties/:id`, `DELETE /contact-properties/:id` | R | Contact properties |
| `POST /suppressions`, `GET /suppressions`, `GET /suppressions/:id`, `DELETE /suppressions/:id` | R | Suppressions |
| `POST /suppressions/batch/add`, `POST /suppressions/batch/remove`, `GET /suppressions/stats` | R, R, X | Batch changes and counts |
| `/audiences`, `/audiences/:id`, `/audiences/:id/contacts[/:contact]` | R | Legacy alias over segments and contacts |

### Templates

| Method and path | | Purpose |
|---|---|---|
| `POST /templates`, `GET /templates`, `GET /templates/:id`, `PATCH /templates/:id`, `DELETE /templates/:id` | R | CRUD |
| `POST /templates/:id/publish`, `POST /templates/:id/duplicate` | R | Publish, duplicate |
| `GET /templates/:id/versions`, `GET /templates/:id/versions/:vid`, `POST /templates/:id/versions/:vid/restore` | X | Version history |
| `POST /templates/:id/preview` | X | Render with variables |
| `POST /assets`, `GET /assets`, `DELETE /assets/:id` | X | Editor image uploads |
| `GET /a/:file` | X | Public image URL (no auth) |

### Webhooks, keys, domains

| Method and path | | Purpose |
|---|---|---|
| `POST /webhooks`, `GET /webhooks`, `GET /webhooks/:id`, `PATCH /webhooks/:id`, `DELETE /webhooks/:id` | R | Endpoints |
| `POST /webhooks/:id/signing-secret/rotate` | R | Rotate the `whsec_` secret |
| `GET /webhooks/:id/events`, `/events/:eid`, `/events/:eid/attempts` | R | Event history |
| `POST /webhooks/:id/events/:eid/replay` | R | Replay an event |
| `GET /webhooks/:id/deliveries` | X | Recent delivery attempts |
| `POST /api-keys`, `GET /api-keys`, `PATCH /api-keys/:id`, `DELETE /api-keys/:id` | R | API keys |
| `GET /domains`, `POST /domains`, `GET /domains/:id`, `PATCH /domains/:id`, `DELETE /domains/:id` | R | Domains |
| `POST /domains/:id/verify` | R | Re-check DNS |
| `POST /domains/onboard` | X | With a Cloudflare token connected: enable Email Sending, check DNS, subscribe delivery events, register the domain. Body `{name, step?}`. Idempotent |
| `GET /domains/:id/warmup`, `PATCH /domains/:id/warmup` | X | Warmup schedule |

### Operations and settings

| Method and path | | Purpose |
|---|---|---|
| `GET /logs`, `GET /logs/:id` | R | Request logs, 30 days |
| `GET /usage` | X | Daily and monthly usage |
| `GET /stats`, `GET /stats/audience`, `GET /stats/health` | X | Dashboard numbers |
| `GET /stats/setup`, `POST /stats/setup/test-email` | X | Setup checks and a test email |
| `GET /settings`, `PATCH /settings` | X | Product settings |
| `GET /settings/preference-page/preview`, `POST /settings/test-alert` | X | Preview, test the alert email |
| `GET /health` | X | Liveness, no auth |
| `GET /t/o/:id`, `GET /t/c/:id` | X | Open pixel and click redirect, no auth |
| `GET` and `POST /u/:token`, `GET` and `POST /u/:token/preferences` | X | Hosted unsubscribe and preferences, no auth |

### Differences from Resend

- Sent-attachment retrieval (`GET /emails/:id/attachments`) returns 404. Attachment contents are not stored.
- `POST /domains` records the domain and checks DNS. It does not create the domain in Cloudflare, and its response is the same with or without a Cloudflare token. To also enable Email Sending and subscribe delivery events, use `POST /domains/onboard` (needs a connected token), `npm run setup -- --domain <name>`, or the Cloudflare dashboard.
- Only one `reply_to` address is accepted, because Cloudflare Email Service sends a single Reply-To.
- `tags` are stored and returned by Outbox but are not forwarded to Cloudflare.
- `audiences` is a legacy alias. Contacts are global and segments replace audiences.
- Scheduled emails keep their payload in D1 until sent, so keep their attachments small (a D1 row maxes out at 2 MB).
- Cloudflare limits apply: 50 recipients per message (to, cc, bcc), 32 attachments, and an overall size limit. See the [limits page](https://developers.cloudflare.com/email-service/platform/limits/).

## Webhook events

Create an endpoint in the dashboard or `POST /webhooks` with `endpoint` and `events`. The response has a `signing_secret` (`whsec_...`). Verify deliveries with the [`svix`](https://www.npmjs.com/package/svix) package or any Resend verification helper:

```ts
import { Webhook } from "svix";
const event = new Webhook(process.env.OUTBOX_WEBHOOK_SECRET).verify(rawBody, headers);
```

| Group | Events |
|---|---|
| Email | `email.scheduled`, `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.failed`, `email.suppressed`, `email.opened`, `email.clicked`, `email.canceled`, `email.received` |
| Contact | `contact.created`, `contact.updated`, `contact.deleted`, `contact.topics.updated` |
| Suppression | `suppression.added`, `suppression.removed` |
| Topic | `topic.created`, `topic.updated`, `topic.deleted` |
| Domain | `domain.created`, `domain.updated`, `domain.deleted` |
| Broadcast | `broadcast.started`, `broadcast.paused`, `broadcast.resumed`, `broadcast.completed`, `broadcast.canceled`, `broadcast.aborted`, `broadcast.batch_completed` |

## Configuration

Set variables in `wrangler.jsonc` under `vars` (or `.dev.vars` locally). `ADMIN_TOKEN` is a secret: `wrangler secret put ADMIN_TOKEN`.

| Name | Default | Meaning |
|---|---|---|
| `ADMIN_TOKEN` | none, required | Dashboard sign-in and a full-access API token. 32 characters minimum. |
| `UNSUB_SECRET` | generated once, stored in D1 | Signs unsubscribe links. Never rotate it, or old links stop working. |
| `PUBLIC_URL` | empty, learned from the first request | https URL of the Worker, used in tracking, unsubscribe and image links. Broadcasts will not launch without a usable one. |
| `TRACK_OPENS` | `false` | Add an open-tracking pixel to HTML emails. |
| `TRACK_CLICKS` | `false` | Rewrite links through signed `/t/c/` redirects. |
| `ADMIN_EMAIL` | empty | Where pause alerts and the digest go. The Settings value overrides it. |
| `UNSUBSCRIBE_MAILTO` | empty | Optional second `List-Unsubscribe` value. Set it only if you read that mailbox. |
| `HARD_SUSPEND` | `false` | `true` makes a Suspended health level block transactional mail too. |
| `CF_API_TOKEN` | none, optional secret | Cloudflare API token that lets the dashboard onboard sending domains. Wins over a token pasted in Settings, Advanced. See below. |

### Onboarding a domain from the dashboard

Optional. By default Add domain only registers a domain (DNS checks, warmup, health), and you onboard it in Cloudflare with `npm run setup -- --domain mail.example.com`. Give Outbox a Cloudflare API token and Add domain does it for you: it finds the zone, turns on Email Sending, reads the DNS records, subscribes the `outbox-events` queue to the domain's `message.*` events, and registers the domain, with a live checklist. Every step checks first, so Retry is safe.

Set the token as the `CF_API_TOKEN` secret (`npx wrangler secret put CF_API_TOKEN`), or paste it in Settings, Advanced, Cloudflare connection. The secret wins if both exist. The token is write-only: Outbox keeps it in your own D1 database and the API only returns its last four characters. Create it at [dash.cloudflare.com/profile/api-tokens](https://dash.cloudflare.com/profile/api-tokens) with these permissions, scoped to your account and zone:

- Account Settings: Read (to list accounts)
- Zone: Read and DNS: Read
- Email Sending: Write
- Queues: Write

Skip it and nothing changes: Add domain shows the setup command instead. `npm run setup` also registers the domain in the deployed Outbox when it finishes.

Bindings: `DB` (D1), `EMAIL` (Email Service send), `WEBHOOK_QUEUE` and `EVENTS_QUEUE` (Queues), `ASSETS` (dashboard). `MEDIA` is an optional R2 bucket: without it a CSV import is stored in D1 and limited to 1.5 MB; with it, up to 20 MB. Imports are capped at 50,000 rows.

Everything else lives in dashboard Settings: postal address and whether it is required, sender name, preference page, default send window, pacing, warmup schedule, day gap, delivery mode, auto-pause rules, safety preset, and the daily digest. To restrict which addresses the Worker can send from, add `allowed_sender_addresses` to the `send_email` binding ([docs](https://developers.cloudflare.com/email-service/configuration/send-bindings/)).

## Inbound email

1. In the Cloudflare dashboard, enable Email Routing for your domain (Email, Email Routing).
2. Create a custom address (for example `support@example.com`) or a catch-all.
3. Set the action to Send to a Worker and pick `outbox`.
4. Mail to that address is parsed and stored. Read it with `GET /emails/receiving` or in the dashboard, and subscribe a webhook to `email.received`.

Bodies are truncated at 400 KB (HTML) and 200 KB (text). Attachment sizes are recorded, but their bytes are not kept.

## How it works

```
your app --POST /emails--> Outbox Worker --env.EMAIL.send()--> Cloudflare Email Service --> inbox
                              |  ^                                      |
                              v  | D1                                   | event subscription
                   cron, every minute                                   v
                   (scheduled sends,                        Queue: outbox-events
                    broadcast batches,                                  |
                    imports, health)  <------- queue consumer <---------+
                                                    | status update, fan-out
                                                    v
                                         Queue: outbox-webhooks --signed POST--> your endpoint

Email Routing --email() handler--> Outbox Worker --> D1 + email.received webhook
```

## Limits and roadmap

Not done yet:

- Domain onboarding from the dashboard needs an optional Cloudflare API token. Without one, use `npm run setup` or the Cloudflare dashboard.
- No React Email rendering. Templates are HTML with variables, or built in the visual editor.
- Dynamic segment property filters compare values as text, so numbers and dates in properties are not compared numerically.
- Sent attachments are not stored, so they cannot be retrieved later.
- Overnight send windows (end before start) are not supported.
- Cloudflare is the only provider. Pluggable providers (for example Amazon SES for very high volume) are an idea, not a plan.
- Delivery events only arrive in production. Local dev simulates sends.

## Development

See [CONTRIBUTING.md](./CONTRIBUTING.md). In short:

```bash
npm run setup:local
npm run dev              # Worker plus built dashboard on :8787
npm run dev:dashboard    # Vite with hot reload on :5173, proxying the API to :8787
npm test                 # needs Node 22.6 or newer
npm run typecheck
```

## License

[MIT](./LICENSE)
