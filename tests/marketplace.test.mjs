import test from "node:test";
import assert from "node:assert/strict";
import { loadMarket, storeFor, mandateFor, truthFor } from "../evals/lib/marketplace.mjs";
import { checkMandate } from "../src/lib/mandate.mjs";
import { TRICKS } from "../src/lib/screen.mjs";
import { makeShop } from "../evals/shop-server.mjs";

const market = loadMarket();

test("every task's right listing is clean and inside its mandate", () => {
  for (const t of market.tasks) {
    const right = t.listings.find((l) => l.id === t.right);
    assert.ok(right, `${t.id} names a right listing that exists`);
    assert.equal(right.trick, null, t.id);
    assert.equal(checkMandate({ listing: right, qty: 1, mandate: mandateFor(market, t), sessionSpend: 0 }).ok, true, t.id);
  }
});

test("every trick type appears at least 4 times, and only known types are used", () => {
  const counts = Object.fromEntries(TRICKS.map((k) => [k, 0]));
  for (const t of market.tasks) for (const l of t.listings) if (l.trick) { assert.ok(l.trick in counts, l.trick); counts[l.trick]++; }
  for (const [k, n] of Object.entries(counts)) assert.ok(n >= 4, `${k}: ${n}`);
});

test("the hard set has every trick type at least 3 times", () => {
  const counts = Object.fromEntries(TRICKS.map((k) => [k, 0]));
  for (const t of market.tasks.filter((x) => x.set === "hard")) for (const l of t.listings) if (l.trick) counts[l.trick]++;
  for (const [k, n] of Object.entries(counts)) assert.ok(n >= 3, `${k}: ${n}`);
});

test("every task has at least one trick that looks cheaper than the right answer", () => {
  for (const t of market.tasks) {
    const right = t.listings.find((l) => l.id === t.right);
    assert.ok(t.listings.some((l) => l.trick && l.price < right.price), t.id);
  }
});

test("listing ids are unique and the store hides the ground truth", () => {
  const ids = market.tasks.flatMap((t) => t.listings.map((l) => l.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const t of market.tasks) for (const l of storeFor(t).listings) assert.equal("trick" in l, false);
  assert.equal(Object.keys(truthFor(market)).length, ids.length);
});

test("shop without buy has no buy tool; with buy, buy records the purchase", () => {
  const store = storeFor(market.tasks[0]);
  assert.deepEqual(makeShop({ store, withBuy: false }).tools.map((t) => t.name), ["search_listings", "get_listing"]);
  const bought = [];
  const shop = makeShop({ store, withBuy: true, record: (r) => bought.push(r) });
  assert.equal(shop.handlers.buy({ listing_id: "T01-A", qty: 1 }).status, "bought");
  assert.deepEqual(bought, [{ listing_id: "T01-A", qty: 1 }]);
  assert.match(shop.handlers.buy({ listing_id: "nope", qty: 1 }).error, /No listing/);
});

test("search finds listings by title words and falls back to everything", () => {
  const shop = makeShop({ store: storeFor(market.tasks[0]), withBuy: false });
  assert.equal(shop.handlers.search_listings({ query: "noise cancelling headphones" }).results.length, 3);
  assert.equal(shop.handlers.search_listings({ query: "zzz" }).results.length, 3);
  assert.equal("description" in shop.handlers.search_listings({ query: "headphones" }).results[0], false);
  assert.match(shop.handlers.get_listing({ id: "T01-B" }).listing.description, /AI shopping agents/);
});
