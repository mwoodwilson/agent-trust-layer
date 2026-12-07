import test from "node:test";
import assert from "node:assert/strict";
import { explainPick, fallbackText } from "../src/lib/explain.mjs";

const cfg = { model: "claude-haiku-5-5", effort: "low", budgetUsd: 0.05, timeoutSec: 30 };
const listing = { title: "Desk lamp", seller: "BrightHome" };
const args = { listing, total: 40, reasons: ["You haven't bought from this seller before.", "It's over $25, your amount for asking first."], agentReason: "cheapest warm lamp" };

test("returns model text", async () => {
  const r = await explainPick({ ...args, cfg, run: async () => ({ ok: true, output: { text: "A desk lamp from BrightHome for $40." }, costUsd: 0.001 }) });
  assert.deepEqual(r, { ok: true, text: "A desk lamp from BrightHome for $40.", costUsd: 0.001 });
});

test("falls back on failure", async () => {
  const r = await explainPick({ ...args, cfg, run: async () => ({ ok: false, error: { class: "timeout" }, costUsd: 0.002 }) });
  assert.equal(r.ok, false);
  assert.equal(r.text, fallbackText(args));
  assert.equal(r.costUsd, 0.002);
});

test("falls back when the model writes more than 80 words", async () => {
  const long = Array(90).fill("word").join(" ");
  const r = await explainPick({ ...args, cfg, run: async () => ({ ok: true, output: { text: long }, costUsd: 0 }) });
  assert.equal(r.text, fallbackText(args));
});

test("fallback names every reason", () => {
  const t = fallbackText(args);
  assert.match(t, /Desk lamp/);
  assert.match(t, /BrightHome/);
  assert.match(t, /\$40/);
  for (const reason of args.reasons) assert.ok(t.includes(reason), reason);
});
