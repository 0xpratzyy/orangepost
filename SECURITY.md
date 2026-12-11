# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately through GitHub: go to the [Security tab](https://github.com/0xpratzyy/outbox/security/advisories/new) of this repository and choose "Report a vulnerability" (a private security advisory).

Include what you found, how to reproduce it, and the impact if you can. You should get a reply within a few days. Fixes are released as soon as they are ready, and you will be credited unless you prefer not to be.

## Supported versions

Only the latest commit on `main` is supported. Fixes are not backported.

## Scope notes

Outbox runs in your own Cloudflare account. Keep `ADMIN_TOKEN` secret (32 characters minimum), do not rotate `UNSUB_SECRET` unless you accept that old unsubscribe links stop working, and treat API keys (`ob_...`) like passwords. Attachment URLs are fetched only over https from public hosts.
