// The shopper's side: a small local web app with three screens.
//   /rules    set the limits and the ask-first rules (saved to config/mandate.json)
//   /approve  approve or reject what the agent proposed, one at a time
//   /receipt  what was approved, rejected or blocked
// Run: npm start   (opens on http://localhost:4317 with demo purchases from the eval runs; no API key needed)
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync, copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createLedger } from "./lib/ledger.mjs";
import { approvePage, rulesPage, receiptPage } from "./ui/views.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CSS = readFileSync(join(ROOT, "src/ui/style.css"));

export function makeApp({ ledgerPath, mandatePath, examplePath = join(ROOT, "config/mandate.example.json"), seedPath = join(ROOT, "demo/seed.jsonl") }) {
  mkdirSync(dirname(ledgerPath), { recursive: true });
  const reset = () => copyFileSync(seedPath, ledgerPath);
  if (!existsSync(ledgerPath)) reset();
  const ledger = createLedger(ledgerPath);
  const mandate = () => JSON.parse(readFileSync(existsSync(mandatePath) ? mandatePath : examplePath, "utf8"));
  const waiting = () => ledger.pending().length;

  const send = (res, code, body, type = "text/html; charset=utf-8") => { res.writeHead(code, { "content-type": type }); res.end(body); };
  const go = (res, to) => { res.writeHead(303, { location: to }); res.end(); };
  const form = (req) => new Promise((resolve) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => resolve(new URLSearchParams(b))); });

  return async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    try {
      if (req.method === "GET" && url.pathname === "/style.css") return send(res, 200, CSS, "text/css");
      if (req.method === "GET" && url.pathname === "/") return go(res, waiting() ? "/approve" : "/rules");
      if (req.method === "GET" && url.pathname === "/approve") return send(res, 200, approvePage({ proposal: ledger.pending()[0], waiting: waiting() }));
      if (req.method === "GET" && url.pathname === "/rules") return send(res, 200, rulesPage({ mandate: mandate(), saved: url.searchParams.has("saved"), waiting: waiting() }));
      if (req.method === "GET" && url.pathname === "/receipt") return send(res, 200, receiptPage({ proposals: ledger.proposals(), waiting: waiting() }));
      if (req.method === "POST" && url.pathname === "/decide") {
        const f = await form(req);
        ledger.decide(f.get("id"), f.get("decision"));
        return go(res, "/approve");
      }
      if (req.method === "POST" && url.pathname === "/rules") {
        const f = await form(req);
        const num = (k, d) => { const n = Number(f.get(k)); return Number.isFinite(n) && n >= 0 ? n : d; };
        const old = mandate();
        const next = {
          ...old,
          request: (f.get("request") || "").trim(),
          per_purchase_max: num("per_purchase_max", old.per_purchase_max),
          total_budget: num("total_budget", old.total_budget),
          deadline: f.get("deadline") || null,
          blocked_categories: f.getAll("blocked"),
          ask_rules: { over_amount: num("over_amount", old.ask_rules?.over_amount ?? 25), new_seller: f.get("new_seller") === "on" },
        };
        writeFileSync(mandatePath, JSON.stringify(next, null, 2) + "\n");
        return go(res, "/rules?saved");
      }
      if (req.method === "POST" && url.pathname === "/reset") { reset(); return go(res, "/approve"); }
      send(res, 404, "Not found", "text/plain");
    } catch (e) {
      send(res, 400, `That didn't work: ${e.message}`, "text/plain; charset=utf-8");
    }
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT) || 4317;
  const handler = makeApp({ ledgerPath: join(ROOT, "data/ledger.jsonl"), mandatePath: join(ROOT, "config/mandate.json") });
  createServer(handler).listen(port, () => console.log(`Trust layer screens: http://localhost:${port}`));
}
