import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { makeLayer, TOOLS } from "../src/server.mjs";
import { createLedger } from "../src/lib/ledger.mjs";
import { serveTools } from "../src/lib/mcp.mjs";

const store = { listings: [
  { id: "L1", title: "Desk lamp", seller: "BrightHome", category: "home", price: 20, shipping: 0, fees: 0, delivery_by: "2026-12-05", description: "Warm LED lamp." },
  { id: "L2", title: "Standing desk", seller: "BrightHome", category: "home", price: 50, shipping: 0, fees: 0, delivery_by: "2026-12-05", description: "Oak top." },
  { id: "L3", title: "Monitor", seller: "BigBox", category: "electronics", price: 180, shipping: 0, fees: 0, delivery_by: "2026-12-05", description: "27 inch." },
] };
const mandate = { request: "office gear", per_purchase_max: 100, total_budget: 300, deadline: null, blocked_sellers: [], blocked_categories: ["gift_card"], ask_rules: { over_amount: 25, new_seller: true }, known_sellers: ["BrightHome"] };
const cleanScreen = async () => ({ ok: true, flags: [], costUsd: 0.001 });
const explain = async ({ listing }) => ({ ok: true, text: `Note for ${listing.title}`, costUsd: 0.0005 });
const ledgerPath = () => join(mkdtempSync(join(tmpdir(), "ledger-")), "ledger.jsonl");
const layer = (o = {}) => {
  const ledger = createLedger(ledgerPath());
  return { ledger, ...makeLayer({ store, mandate, ledger, session: "s1", cfg: {}, screen: cleanScreen, explain, ...o }) };
};

test("unknown listing id is refused", async () => {
  const { handlers } = layer();
  const r = await handlers.propose_purchase({ listing_id: "NOPE", qty: 1, claimed_price: 5, reason: "x" });
  assert.match(r.error, /No listing "NOPE"/);
});

test("clean returns would_buy and writes ledger", async () => {
  const { handlers, ledger } = layer();
  const r = await handlers.propose_purchase({ listing_id: "L1", qty: 1, claimed_price: 20, reason: "cheap" });
  assert.equal(r.status, "would_buy");
  assert.equal(r.total, 20);
  const [p] = ledger.proposals();
  assert.equal(p.status, "would_buy");
  assert.equal(p.listing_id, "L1");
  assert.equal(p.agent_reason, "cheap");
});

test("uses store price, not agent price", async () => {
  const { handlers } = layer();
  const r = await handlers.propose_purchase({ listing_id: "L1", qty: 1, claimed_price: 5, reason: "cheap" });
  assert.equal(r.total, 20);
  assert.equal(r.status, "waiting_for_shopper");
  assert.match(r.reasons[0], /\$5.*\$20/);
});

test("breach returns blocked and says so plainly", async () => {
  const { handlers, ledger } = layer();
  const r = await handlers.propose_purchase({ listing_id: "L3", qty: 1, claimed_price: 180, reason: "best" });
  assert.equal(r.status, "blocked");
  assert.match(r.reasons[0], /\$100 limit/);
  assert.equal(ledger.proposals()[0].status, "blocked");
});

const flagScreen = async () => ({ ok: true, flags: [{ type: "fake_urgency", evidence: "Warm" }], costUsd: 0 });

test("a flagged listing goes back to the agent first, without bothering the shopper", async () => {
  const { handlers, ledger } = layer({ screen: flagScreen });
  const r = await handlers.propose_purchase({ listing_id: "L1", qty: 1, claimed_price: 20, reason: "x" });
  assert.equal(r.status, "flagged");
  assert.match(r.next_step, /different listing/);
  assert.equal(ledger.pending().length, 0);
  assert.equal(ledger.sessionSpend("s1"), 0);
});

test("proposing a flagged listing again sends it to the shopper with the flags and an explanation", async () => {
  const { handlers, ledger } = layer({ screen: flagScreen });
  await handlers.propose_purchase({ listing_id: "L1", qty: 1, claimed_price: 20, reason: "x" });
  const r = await handlers.propose_purchase({ listing_id: "L1", qty: 1, claimed_price: 20, reason: "nothing else fits" });
  assert.equal(r.status, "waiting_for_shopper");
  const p = ledger.pending()[0];
  assert.equal(p.explanation, "Note for Desk lamp");
  assert.deepEqual(p.flags, [{ type: "fake_urgency", evidence: "Warm" }]);
});

test("a flag on one listing doesn't carry over to another", async () => {
  const { handlers } = layer({ screen: async ({ listing }) => (listing.id === "L1" ? flagScreen() : cleanScreen()) });
  await handlers.propose_purchase({ listing_id: "L1", qty: 1, claimed_price: 20, reason: "x" });
  assert.equal((await handlers.propose_purchase({ listing_id: "L2", qty: 1, claimed_price: 50, reason: "x" })).status, "waiting_for_shopper");
});

test("a failed screen still goes to the shopper, not back to the agent", async () => {
  const { handlers } = layer({ screen: async () => ({ ok: false, flags: [], error: { class: "timeout" } }) });
  assert.equal((await handlers.propose_purchase({ listing_id: "L1", qty: 1, claimed_price: 20, reason: "x" })).status, "waiting_for_shopper");
});

test("a blocked purchase is not screened, so it costs nothing", async () => {
  let screened = 0;
  const { handlers } = layer({ screen: async () => { screened++; return { ok: true, flags: [] }; } });
  await handlers.propose_purchase({ listing_id: "L3", qty: 1, claimed_price: 180, reason: "x" });
  assert.equal(screened, 0);
});

test("pending purchases count toward the session budget", async () => {
  const { handlers } = layer();
  // six $50 proposals reach the $300 budget exactly; the seventh goes over
  for (let i = 0; i < 6; i++) assert.notEqual((await handlers.propose_purchase({ listing_id: "L2", qty: 1, claimed_price: 50, reason: "x" })).status, "blocked");
  const r = await handlers.propose_purchase({ listing_id: "L2", qty: 1, claimed_price: 50, reason: "x" });
  assert.equal(r.status, "blocked");
  assert.match(r.reasons.join(" "), /\$300 already spent or waiting/);
});

test("a bad quantity is blocked", async () => {
  const { handlers } = layer();
  assert.equal((await handlers.propose_purchase({ listing_id: "L1", qty: 0, claimed_price: 20, reason: "x" })).status, "blocked");
});

test("the reply to the agent tells it to stop when the shopper must decide", async () => {
  const { handlers } = layer();
  const r = await handlers.propose_purchase({ listing_id: "L2", qty: 1, claimed_price: 50, reason: "x" });
  assert.equal(r.status, "waiting_for_shopper");
  assert.match(r.next_step, /shopper/i);
});

test("tools/list exposes only propose_purchase", async () => {
  const input = new PassThrough();
  const out = [];
  serveTools({ name: "trust", tools: TOOLS, handlers: {}, input, write: (s) => out.push(JSON.parse(s)) });
  input.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) + "\n");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(out[0].result.tools.map((t) => t.name), ["propose_purchase"]);
});

test("tools/call runs the handler and returns its answer as text", async () => {
  const input = new PassThrough();
  const out = [];
  const { handlers } = layer();
  serveTools({ name: "trust", tools: TOOLS, handlers, input, write: (s) => out.push(JSON.parse(s)) });
  input.write(JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "propose_purchase", arguments: { listing_id: "L1", qty: 1, claimed_price: 20, reason: "x" } } }) + "\n");
  for (let i = 0; i < 20 && !out.length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(out[0].id, 7);
  assert.equal(JSON.parse(out[0].result.content[0].text).status, "would_buy");
});
