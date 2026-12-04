import type { EmailRow } from "./events";
import { json } from "./util";

/** Resend-compatible email object, plus a few Outbox extras. */
export const serializeEmail = (e: EmailRow) => ({
  object: "email",
  id: e.id,
  from: e.from_addr,
  to: json<string[]>(e.to_addrs, []),
  cc: json<string[] | null>(e.cc, null),
  bcc: json<string[] | null>(e.bcc, null),
  reply_to: json<string[] | null>(e.reply_to, null),
  subject: e.subject,
  html: e.html,
  text: e.text,
  tags: json<{ name: string; value: string }[]>(e.tags, []),
  last_event: e.last_event,
  status: e.status,
  scheduled_at: e.scheduled_at,
  created_at: e.created_at,
  sent_at: e.sent_at,
  opened_at: e.opened_at,
  clicked_at: e.clicked_at,
  error: e.error,
  attachments: json<unknown[]>(e.attachments, []),
  message_id: e.message_id,
});
