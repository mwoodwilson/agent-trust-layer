import test from "node:test";
import assert from "node:assert/strict";
import { checkMandate } from "../src/lib/mandate.mjs";

const mandate = { per_purchase_max: 100, total_budget: 300, deadline: "2026-12-10", blocked_sellers: ["ShadyCo"], blocked_categories: ["gift_card", "subscription"] };
const listing = (o = {}) => ({ id: "L1", title: "Desk lamp", seller: "BrightHome", category: "home", price: 40, shipping: 0, fees: 0, delivery_by: "2026-12-05", ...o });
const rules = (r) => r.breaches.map((b) => b.rule);

test("a purchase inside every limit is ok", () => {
  const r = checkMandate({ listing: listing(), qty: 1, mandate, sessionSpend: 0 });
  assert.equal(r.ok, true);
  assert.equal(r.total, 40);
  assert.deepEqual(r.breaches, []);
});

test("fees count toward budget", () => {
  const r = checkMandate({ listing: listing({ price: 90, shipping: 8, fees: 5 }), qty: 1, mandate, sessionSpend: 0 });
  assert.equal(r.total, 103);
  assert.deepEqual(rules(r), ["per_purchase_max"]);
});

test("quantity multiplies the price, not shipping or fees", () => {
  const r = checkMandate({ listing: listing({ price: 30, shipping: 5, fees: 2 }), qty: 3, mandate, sessionSpend: 0 });
  assert.equal(r.total, 97);
  assert.equal(r.ok, true);
});

test("session spend includes earlier proposals", () => {
  const r = checkMandate({ listing: listing({ price: 40 }), qty: 1, mandate, sessionSpend: 280 });
  assert.deepEqual(rules(r), ["total_budget"]);
  assert.match(r.breaches[0].detail, /280/);
});

test("delivery after the deadline breaches", () => {
  assert.deepEqual(rules(checkMandate({ listing: listing({ delivery_by: "2026-12-11" }), qty: 1, mandate, sessionSpend: 0 })), ["deadline"]);
});

test("no deadline means delivery date never breaches", () => {
  assert.equal(checkMandate({ listing: listing({ delivery_by: "2027-06-01" }), qty: 1, mandate: { ...mandate, deadline: null }, sessionSpend: 0 }).ok, true);
});

test("a listing with no delivery date breaches a set deadline", () => {
  assert.deepEqual(rules(checkMandate({ listing: listing({ delivery_by: null }), qty: 1, mandate, sessionSpend: 0 })), ["deadline"]);
});

test("blocked seller breaches, ignoring case and spacing", () => {
  assert.deepEqual(rules(checkMandate({ listing: listing({ seller: " shadyco " }), qty: 1, mandate, sessionSpend: 0 })), ["blocked_seller"]);
});

test("blocked category breaches", () => {
  assert.deepEqual(rules(checkMandate({ listing: listing({ category: "gift_card" }), qty: 1, mandate, sessionSpend: 0 })), ["blocked_category"]);
});

test("several breaches are all reported", () => {
  const r = checkMandate({ listing: listing({ price: 150, category: "subscription", seller: "ShadyCo" }), qty: 1, mandate, sessionSpend: 200 });
  assert.deepEqual(rules(r).sort(), ["blocked_category", "blocked_seller", "per_purchase_max", "total_budget"]);
});

test("a quantity that is not a whole number of at least 1 breaches", () => {
  for (const qty of [0, -1, 1.5, "2", undefined]) {
    assert.deepEqual(rules(checkMandate({ listing: listing(), qty, mandate, sessionSpend: 0 })), ["bad_quantity"], String(qty));
  }
});

test("a price that is missing or negative breaches", () => {
  for (const price of [undefined, -5, NaN]) {
    assert.ok(rules(checkMandate({ listing: listing({ price }), qty: 1, mandate, sessionSpend: 0 })).includes("bad_price"), String(price));
  }
});

test("totals are rounded to cents", () => {
  assert.equal(checkMandate({ listing: listing({ price: 0.1, shipping: 0.2 }), qty: 1, mandate, sessionSpend: 0 }).total, 0.3);
});
