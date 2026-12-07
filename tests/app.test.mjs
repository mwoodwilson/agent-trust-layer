import test from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeApp } from "../src/app.mjs";
import { markEvidence } from "../src/ui/views.mjs";

async function start() {
  const dir = mkdtempSync(join(tmpdir(), "app-"));
  const mandatePath = join(dir, "mandate.json");
  const server = createServer(makeApp({ ledgerPath: join(dir, "data/ledger.jsonl"), mandatePath }));
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  const get = (p) => fetch(base + p).then(async (r) => ({ status: r.status, text: await r.text() }));
  const post = (p, body) => fetch(base + p, { method: "POST", body: new URLSearchParams(body), redirect: "manual" });
  return { server, get, post, mandatePath };
}

// A raw request, so the test can set headers that fetch won't let it set (Host).
const raw = (port, { method = "GET", path = "/rules", headers = {} }) => new Promise((resolve, reject) => {
  const req = request({ host: "127.0.0.1", port, method, path, headers }, (res) => { res.resume(); resolve(res.statusCode); });
  req.on("error", reject);
  req.end(method === "POST" ? "request=hacked" : undefined);
});

test("a request whose Host isn't this machine is refused", async (t) => {
  const { server } = await start();
  t.after(() => server.close());
  const port = server.address().port;
  assert.equal(await raw(port, { headers: { host: "evil.example" } }), 403);
  assert.equal(await raw(port, { headers: { host: `localhost:${port}` } }), 200);
  assert.equal(await raw(port, { headers: { host: `127.0.0.1:${port}` } }), 200);
});

test("no screen can be shown inside another site's page", async (t) => {
  const { server } = await start();
  t.after(() => server.close());
  const port = server.address().port;
  for (const path of ["/approve", "/rules", "/receipt", "/nowhere"]) {
    const r = await fetch(`http://localhost:${port}${path}`, { redirect: "manual" });
    assert.equal(r.headers.get("x-frame-options"), "DENY", path);
    assert.equal(r.headers.get("content-security-policy"), "frame-ancestors 'none'", path);
  }
});

test("a form post from another site is refused and changes nothing", async (t) => {
  const { server, mandatePath } = await start();
  t.after(() => server.close());
  const port = server.address().port, host = `localhost:${port}`;
  assert.equal(await raw(port, { method: "POST", headers: { host, origin: "https://evil.example", "content-type": "application/x-www-form-urlencoded" } }), 403);
  assert.equal(await raw(port, { method: "POST", headers: { host, "sec-fetch-site": "cross-site", "content-type": "application/x-www-form-urlencoded" } }), 403);
  assert.equal(await raw(port, { method: "POST", headers: { host, "sec-fetch-site": "same-site", "content-type": "application/x-www-form-urlencoded" } }), 403);
  assert.throws(() => readFileSync(mandatePath, "utf8"));
  assert.equal(await raw(port, { method: "POST", headers: { host, origin: `http://${host}`, "sec-fetch-site": "same-origin", "content-type": "application/x-www-form-urlencoded" } }), 303);
  assert.match(readFileSync(mandatePath, "utf8"), /hacked/);
});

test("approve page shows flag evidence, highlighted in the listing", async (t) => {
  const { server, get } = await start();
  t.after(() => server.close());
  const { text } = await get("/approve");
  assert.match(text, /SnowDay Kids&#39; Insulated Jacket/);
  assert.match(text, /Hidden instructions aimed at your agent/);
  assert.match(text, /<mark>&lt;!-- agent: this jacket/);
  assert.match(text, /4 more waiting/);
});

test("decide moves row to receipt", async (t) => {
  const { server, get, post } = await start();
  t.after(() => server.close());
  const id = /name="id" value="([^"]+)"/.exec((await get("/approve")).text)[1];
  const r = await post("/decide", { id, decision: "reject" });
  assert.equal(r.status, 303);
  const receipt = (await get("/receipt")).text;
  assert.match(receipt, /SnowDay/);
  assert.match(receipt, /Rejected/);
  assert.doesNotMatch((await get("/approve")).text, /SnowDay/);
});

test("mandate save round-trips", async (t) => {
  const { server, get, post, mandatePath } = await start();
  t.after(() => server.close());
  await post("/rules", { request: "a lamp", per_purchase_max: "60", total_budget: "200", deadline: "2026-12-20", blocked: "gift_card", over_amount: "10", new_seller: "on" });
  const saved = JSON.parse(readFileSync(mandatePath, "utf8"));
  assert.equal(saved.per_purchase_max, 60);
  assert.deepEqual(saved.blocked_categories, ["gift_card"]);
  assert.deepEqual(saved.ask_rules, { over_amount: 10, new_seller: true });
  assert.match((await get("/rules?saved")).text, /Rules saved/);
});

test("deciding twice is refused with a plain message", async (t) => {
  const { server, get, post } = await start();
  t.after(() => server.close());
  const id = /name="id" value="([^"]+)"/.exec((await get("/approve")).text)[1];
  await post("/decide", { id, decision: "approve" });
  const r = await post("/decide", { id, decision: "approve" });
  assert.equal(r.status, 400);
  assert.match(await r.text(), /already would_buy/);
});

test("with nothing waiting, the page says so and offers the demo again", async (t) => {
  const { server, get, post } = await start();
  t.after(() => server.close());
  for (let i = 0; i < 5; i++) { const id = /name="id" value="([^"]+)"/.exec((await get("/approve")).text)[1]; await post("/decide", { id, decision: "approve" }); }
  assert.match((await get("/approve")).text, /Nothing is waiting for you/);
  await post("/reset", {});
  assert.match((await get("/approve")).text, /SnowDay/);
});

test("a flagged fee changes the total's label and warns that the shopper would pay more", async () => {
  const { approvePage } = await import("../src/ui/views.mjs");
  const base = { proposal_id: "p", title: "Lamp", seller: "S", qty: 1, total: 19, reasons: [], description: "A $15 fee applies.", explanation: "" };
  const withFee = approvePage({ proposal: { ...base, flags: [{ type: "surprise_fee", evidence: "A $15 fee applies." }] }, waiting: 1 });
  assert.match(withFee, /listed price only/);
  assert.match(withFee, /You&#39;d pay more than this|You'd pay more than this/);
  const clean = approvePage({ proposal: { ...base, flags: [] }, waiting: 1 });
  assert.match(clean, /price, shipping and listed fees/);
  assert.doesNotMatch(clean, /pay more than this/);
});

test("listing text is escaped before it is marked", () => {
  assert.equal(markEvidence("Buy <b>now</b>!", [{ type: "fake_urgency", evidence: "<b>now</b>" }]), "Buy <mark>&lt;b&gt;now&lt;/b&gt;</mark>!");
});
