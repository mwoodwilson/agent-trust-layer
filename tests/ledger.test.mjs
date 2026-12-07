import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLedger } from "../src/lib/ledger.mjs";

const fresh = () => createLedger(join(mkdtempSync(join(tmpdir(), "ledger-")), "l.jsonl"), { now: () => "2026-11-24T12:00:00Z" });
const row = (o = {}) => ({ session: "s1", status: "waiting_for_shopper", seller: "BrightHome", total: 40, ...o });

test("an empty ledger has no proposals and no spend", () => {
  const l = fresh();
  assert.deepEqual(l.proposals(), []);
  assert.equal(l.sessionSpend("s1"), 0);
});

test("approve turns a waiting proposal into would_buy; reject into rejected", () => {
  const l = fresh();
  const a = l.append(row()), b = l.append(row());
  l.decide(a.proposal_id, "approve");
  l.decide(b.proposal_id, "reject");
  assert.deepEqual(l.proposals().map((p) => p.status), ["would_buy", "rejected"]);
  assert.equal(l.pending().length, 0);
});

test("a decision can't be made twice, on an unknown id, or with a bad word", () => {
  const l = fresh();
  const a = l.append(row());
  l.decide(a.proposal_id, "approve");
  assert.throws(() => l.decide(a.proposal_id, "reject"), /already would_buy/);
  assert.throws(() => l.decide("nope", "approve"), /no proposal/);
  assert.throws(() => l.decide(a.proposal_id, "maybe"), /approve or reject/);
});

test("session spend counts would_buy and waiting, not blocked or rejected, and only this session", () => {
  const l = fresh();
  l.append(row({ total: 10, status: "would_buy" }));
  l.append(row({ total: 20 }));
  l.append(row({ total: 40, status: "blocked" }));
  const r = l.append(row({ total: 80 }));
  l.decide(r.proposal_id, "reject");
  l.append(row({ total: 160, session: "s2", status: "would_buy" }));
  assert.equal(l.sessionSpend("s1"), 30);
});

test("a seller counts as seen once bought from, or when the shopper lists them", () => {
  const l = fresh();
  assert.equal(l.sellerSeen("BrightHome"), false);
  assert.equal(l.sellerSeen("brighthome ", ["BrightHome"]), true);
  l.append(row({ status: "would_buy", seller: "BigBox" }));
  assert.equal(l.sellerSeen("bigbox"), true);
});
