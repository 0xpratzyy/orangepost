# Changelog

## Unreleased

- Broadcasts: gradual warmup ramp, send windows, pacing, a circuit breaker, per-recipient retries and launch preflight checks.
- Safety: auto-pause on bounce and complaint thresholds, a hard stop, account and domain health levels, `HARD_SUSPEND`.
- Domains: warmup schedules, health and per-domain tracking settings.
- Unsubscribe: `List-Unsubscribe` and `List-Unsubscribe-Post` headers, a hosted preference page with topics.
- Audience: contacts, segments (including dynamic filter segments), topics, contact properties, CSV import and export, suppressions.
- Templates with versions, and a visual email editor with image upload stored in D1 (`/assets`, `/a/:file`).
- Inbound email through Cloudflare Email Routing: `email()` handler, `GET /emails/receiving`, `email.received` webhook event.
- Request logs (`GET /logs`, kept 30 days) and usage (`GET /usage`).
- Optional daily digest and pause alert emails.
- Webhooks: event history, replay and signing-secret rotation.
- Dashboard: onboarding flow, Settings, Logs, Usage, Received mail, command palette.
- Attachment fetching hardened: https only, public hosts, redirect checks, size and time limits.
- Migrations 0011 to 0014 (send reliability, request logs, inbound, assets). Run `npm run deploy`, which migrates before deploying.
- Tooling: `npm test`, CI runs tests, `engines.node >= 22.6`, CONTRIBUTING and SECURITY docs.

## 0.1.0

- Initial release: Resend-compatible send, batch, scheduling, delivery tracking, signed webhooks, API keys and dashboard on Cloudflare Workers, D1 and Queues.
