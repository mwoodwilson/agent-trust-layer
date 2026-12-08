import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeDemo, demoStore, demoMandate } from "../demo/agent-server.mjs";
import { loadMarket } from "../evals/lib/marketplace.mjs";
import { createLedger } from "../src/lib/ledger.mjs";

const market = loadMarket();
const clean = async () => ({ ok: true, flags: [], dropped: [], costUsd: 0 });
const note = async () => ({ text: "A note.", costUsd: 0 });

function setup(rules) {
  const dir = mkdtempSync(join(tmpdir(), "demo-"));
  const mandatePath = join(dir, "mandate.json"), ledgerPath = join(dir, "ledger.jsonl");
  if (rules) writeFileSync(mandatePath, JSON.stringify(rules));
  const demo = makeDemo({ market, mandatePath, examplePath: new URL("../config/mandate.example.json", import.meta.url), ledgerPath, session: "s1", deps: { screen: clean, explain: note } });
  return { demo, mandatePath, ledgerPath };
}

test("the demo server offers search, read and propose, and no buy tool", () => {
  const { demo } = setup();
  assert.deepEqual(demo.tools.map((t) => t.name), ["search_listings", "get_listing", "propose_purchase"]);
});

test("the demo store has every listing and hides the answer key", () => {
  const store = demoStore(market);
  assert.equal(store.listings.length, market.tasks.reduce((n, t) => n + t.listings.length, 0));
  assert.ok(store.listings.every((l) => !("trick" in l)));
});

test("the demo pins today to the marketplace date unless the rules set one", () => {
  assert.equal(demoMandate({}, market).as_of, market.as_of);
  assert.equal(demoMandate({ as_of: "2027-01-01" }, market).as_of, "2027-01-01");
});

test("a proposal goes through the layer, lands in the ledger, and follows rules changed since start", async () => {
  const right = market.tasks[0].listings.find((l) => l.id === market.tasks[0].right);
  const { demo, mandatePath, ledgerPath } = setup({ per_purchase_max: 1000, total_budget: 1000, blocked_sellers: [], blocked_categories: [], ask_rules: { over_amount: 10000, new_seller: false } });
  const first = await demo.handlers.propose_purchase({ listing_id: right.id, qty: 1, claimed_price: right.price, reason: "Fits." });
  assert.equal(first.status, "would_buy");
  writeFileSync(mandatePath, JSON.stringify({ per_purchase_max: 1, total_budget: 1000, blocked_sellers: [], blocked_categories: [], ask_rules: { over_amount: 10000, new_seller: false } }));
  const second = await demo.handlers.propose_purchase({ listing_id: right.id, qty: 1, claimed_price: right.price, reason: "Fits." });
  assert.equal(second.status, "blocked");
  assert.equal(createLedger(ledgerPath).proposals().length, 2);
});
