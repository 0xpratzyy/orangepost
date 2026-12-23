/* Human or automatic opens. Run: node --experimental-strip-types --test src/worker/lib/open-kind.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-ignore -- Node needs the extension
import { isMachineOpen } from "./open-kind.ts";

const GMAIL = "Mozilla/5.0 (Windows NT 5.1; rv:11.0) Gecko Firefox/11.0 (via ggpht.com GoogleImageProxy)";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15";
const sentAt = "2026-12-23T12:00:00.000Z";
const after = (s: number, from = sentAt) => Date.parse(from) + s * 1000;

test("Gmail: a fetch on arrival is automatic, a later one is a person", () => {
  const t = { sentAt, deliveredAt: "2026-12-23T12:00:02.000Z" };
  assert.equal(isMachineOpen(GMAIL, t, after(5)), true);
  assert.equal(isMachineOpen(GMAIL, t, after(61)), true); // 59 s after delivery
  assert.equal(isMachineOpen(GMAIL, t, after(62)), false);
  assert.equal(isMachineOpen(GMAIL, t, after(686)), false);
});

test("Gmail: a delayed email is timed from its delivery, not from the send", () => {
  const deliveredAt = "2026-12-23T12:20:00.000Z";
  assert.equal(isMachineOpen(GMAIL, { sentAt, deliveredAt, delayed: true }, after(4, deliveredAt)), true);
  assert.equal(isMachineOpen(GMAIL, { sentAt, deliveredAt, delayed: true }, after(90, deliveredAt)), false);
  assert.equal(isMachineOpen(GMAIL, { sentAt, deliveredAt: null, delayed: true }, after(1200)), true);
});

test("Gmail: without a delivery event the send time counts", () => {
  assert.equal(isMachineOpen(GMAIL, { sentAt }, after(30)), true);
  assert.equal(isMachineOpen(GMAIL, { sentAt }, after(120)), false);
});

test("Apple prefetch, scanners and an empty agent stay automatic however late", () => {
  for (const ua of ["Mozilla/5.0", "YahooMailProxy; https://help.yahoo.com", "Mimecast", "", null]) assert.equal(isMachineOpen(ua, { sentAt }, after(86_400)), true);
});

test("an ordinary mail app counts after ten seconds", () => {
  assert.equal(isMachineOpen(PHONE, { sentAt }, after(5)), true);
  assert.equal(isMachineOpen(PHONE, { sentAt }, after(11)), false);
});
