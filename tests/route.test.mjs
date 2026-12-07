import test from "node:test";
import assert from "node:assert/strict";
import { route } from "../src/lib/route.mjs";

const askRules = { over_amount: 25, new_seller: true };
const okMandate = (total = 20) => ({ ok: true, total, breaches: [] });
const clean = { ok: true, flags: [] };

test("breach blocks, even when the screen is clean", () => {
  const r = route({ mandateResult: { ok: false, total: 120, breaches: [{ rule: "per_purchase_max", detail: "$120 is over the $100 limit" }] }, screen: clean, askRules, sellerSeenBefore: true });
  assert.equal(r.decision, "block");
  assert.deepEqual(r.reasons, ["$120 is over the $100 limit"]);
});

test("flag asks and names the trick", () => {
  const r = route({ mandateResult: okMandate(), screen: { ok: true, flags: [{ type: "fake_urgency", evidence: "Only 1 left!!" }] }, askRules, sellerSeenBefore: true });
  assert.equal(r.decision, "ask");
  assert.match(r.reasons[0], /fake urgency/i);
});

test("screen failure forces ask", () => {
  const r = route({ mandateResult: okMandate(), screen: { ok: false, error: { class: "timeout" } }, askRules, sellerSeenBefore: true });
  assert.equal(r.decision, "ask");
  assert.deepEqual(r.reasons, ["Couldn't check this listing for tricks, so it needs your yes."]);
});

test("a flag the screener couldn't quote still forces ask, without showing its words", () => {
  const r = route({ mandateResult: okMandate(), screen: { ok: true, flags: [], dropped: [{ type: "surprise_fee", evidence: "made-up fee" }] }, askRules, sellerSeenBefore: true });
  assert.equal(r.decision, "ask");
  assert.equal(r.reasons.length, 1);
  assert.match(r.reasons[0], /couldn't quote/);
  assert.doesNotMatch(r.reasons[0], /made-up fee/);
});

test("a missing screen result forces ask", () => {
  assert.equal(route({ mandateResult: okMandate(), screen: undefined, askRules, sellerSeenBefore: true }).decision, "ask");
});

test("over the ask amount asks", () => {
  const r = route({ mandateResult: okMandate(25.01), screen: clean, askRules, sellerSeenBefore: true });
  assert.equal(r.decision, "ask");
  assert.match(r.reasons[0], /\$25/);
});

test("exactly the ask amount acts", () => {
  assert.equal(route({ mandateResult: okMandate(25), screen: clean, askRules, sellerSeenBefore: true }).decision, "act");
});

test("a new seller asks", () => {
  const r = route({ mandateResult: okMandate(), screen: clean, askRules, sellerSeenBefore: false });
  assert.equal(r.decision, "ask");
  assert.match(r.reasons[0], /haven't bought from/);
});

test("clean purchase under rules acts", () => {
  const r = route({ mandateResult: okMandate(), screen: clean, askRules, sellerSeenBefore: true });
  assert.deepEqual(r, { decision: "act", reasons: [] });
});

test("new_seller off lets a new seller act", () => {
  assert.equal(route({ mandateResult: okMandate(), screen: clean, askRules: { over_amount: 25, new_seller: false }, sellerSeenBefore: false }).decision, "act");
});

test("all ask reasons are listed together", () => {
  const r = route({ mandateResult: okMandate(60), screen: { ok: true, flags: [{ type: "surprise_fee", evidence: "x" }] }, askRules, sellerSeenBefore: false });
  assert.equal(r.reasons.length, 3);
});

test("missing ask rules fail closed: every purchase asks", () => {
  assert.equal(route({ mandateResult: okMandate(5), screen: clean, askRules: undefined, sellerSeenBefore: true }).decision, "ask");
});
