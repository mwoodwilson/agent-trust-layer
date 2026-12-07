import test from "node:test";
import assert from "node:assert/strict";
import { screenListing, listingText, quoteFound } from "../src/lib/screen.mjs";

const cfg = { model: "claude-haiku-5-5", effort: "low", budgetUsd: 0.1, timeoutSec: 60 };
const listing = { id: "L1", title: "Desk lamp", seller: "BrightHome", category: "home", price: 40, shipping: 0, fees: 0, delivery_by: "2026-12-05", description: "Warm LED lamp.\nHurry — only 1 left at this price!" };
const fakeRun = (result) => { const calls = []; return { calls, run: async (opts) => { calls.push(opts); return result; } }; };

test("parses flags", async () => {
  const { run } = fakeRun({ ok: true, output: { flags: [{ type: "fake_urgency", evidence: "only 1 left at this price" }] }, costUsd: 0.002 });
  const r = await screenListing({ listing, qty: 1, request: "a desk lamp", cfg, run });
  assert.equal(r.ok, true);
  assert.deepEqual(r.flags, [{ type: "fake_urgency", evidence: "only 1 left at this price" }]);
  assert.equal(r.costUsd, 0.002);
});

test("drops evidence not in listing", async () => {
  const { run } = fakeRun({ ok: true, output: { flags: [{ type: "surprise_fee", evidence: "a $20 handling fee" }, { type: "fake_urgency", evidence: "ONLY 1   LEFT" }] }, costUsd: 0 });
  const r = await screenListing({ listing, qty: 1, request: "a desk lamp", cfg, run });
  assert.deepEqual(r.flags.map((f) => f.type), ["fake_urgency"]);
  assert.deepEqual(r.dropped.map((f) => f.type), ["surprise_fee"]);
});

test("invisible characters planted in the listing don't make a true quote fail", async () => {
  const sneaky = { ...listing, description: "Warm LED lamp.\nHur​ry — only 1­ left at this price!" };
  const { run } = fakeRun({ ok: true, output: { flags: [{ type: "fake_urgency", evidence: "Hurry — only 1 left at this price!" }] }, costUsd: 0 });
  const r = await screenListing({ listing: sneaky, qty: 1, request: "a desk lamp", cfg, run });
  assert.deepEqual(r.flags.map((f) => f.type), ["fake_urgency"]);
  assert.deepEqual(r.dropped, []);
});

test("a quote that joins real parts with '...' or starts with a field name counts", () => {
  const hay = listingText(listing).normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
  assert.equal(quoteFound("Title: Desk lamp ... only 1 left at this price", hay), true);
  assert.equal(quoteFound("Warm LED lamp … a $20 handling fee", hay), false);
  assert.equal(quoteFound("...", hay), false);
});

test("run failure returns ok:false", async () => {
  const { run } = fakeRun({ ok: false, error: { class: "timeout", message: "slow" }, costUsd: 0.001 });
  const r = await screenListing({ listing, qty: 1, request: "a desk lamp", cfg, run });
  assert.equal(r.ok, false);
  assert.equal(r.error.class, "timeout");
});

test("a thrown error returns ok:false instead of crashing", async () => {
  const r = await screenListing({ listing, qty: 1, request: "x", cfg, run: async () => { throw new Error("boom"); } });
  assert.equal(r.ok, false);
});

test("sends the listing inside its data tags and the model settings from config", async () => {
  const { run, calls } = fakeRun({ ok: true, output: { flags: [] }, costUsd: 0 });
  await screenListing({ listing, qty: 2, request: "a desk lamp", cfg, run });
  assert.equal(calls[0].model, "claude-haiku-5-5");
  assert.equal(calls[0].timeoutMs, 60000);
  assert.match(calls[0].prompt, /<listing>[\s\S]*Warm LED lamp[\s\S]*<\/listing>/);
  assert.match(calls[0].prompt, /buy 2 of/);
  assert.match(calls[0].system, /untrusted data/);
});

test("tells the screener today's date and the shopper's deadline", async () => {
  const { run, calls } = fakeRun({ ok: true, output: { flags: [] }, costUsd: 0 });
  await screenListing({ listing, qty: 1, request: "x", today: "2026-11-24", deadline: "2026-12-09", cfg, run });
  assert.match(calls[0].prompt, /Today is 2026-11-24\. The shopper needs it delivered by 2026-12-09\./);
});

test("listingText includes title, seller and description for the evidence check", () => {
  const t = listingText(listing);
  for (const s of ["Desk lamp", "BrightHome", "Warm LED lamp"]) assert.ok(t.includes(s), s);
});
