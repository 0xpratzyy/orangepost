/* Which open/click switch wins. Run: node --experimental-strip-types --test src/worker/lib/tracking-flags.test.ts */
import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});
const { resolveTracking, effectiveTracking } = await import("./tracking-flags.ts");

const on = { TRACK_OPENS: "true", TRACK_CLICKS: "true" };

test("off unless something turns it on", () => {
  assert.deepEqual(resolveTracking({}), { opens: false, clicks: false });
});

test("the vars apply when Settings and the domain say nothing", () => {
  assert.deepEqual(resolveTracking(on, { set_opens: null, dom_opens: null }), { opens: true, clicks: true });
});

test("Settings beat the vars, one switch at a time", () => {
  assert.deepEqual(resolveTracking(on, { set_opens: "0" }), { opens: false, clicks: true });
  assert.deepEqual(resolveTracking({}, { set_clicks: "1" }), { opens: false, clicks: true });
});

test("a domain switch beats Settings in both directions", () => {
  assert.deepEqual(resolveTracking({}, { set_opens: "1", dom_opens: 0, set_clicks: "0", dom_clicks: 1 }), { opens: false, clicks: true });
});

test("a failed read falls back to the vars", async () => {
  const env = { ...on, DB: { prepare() { throw new Error("no such table"); } } };
  assert.deepEqual(await effectiveTracking(env as never, "Refs <hi@example.com>"), { opens: true, clicks: true });
});
