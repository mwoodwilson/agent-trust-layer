// Builds demo/seed.jsonl: real proposals that reached the shopper during the eval runs, each with the
// layer's actual flags and note, so `npm start` shows the approval screen with no API key or setup.
// Run: node scripts/make-demo.mjs [--re-explain]   (--re-explain rewrites each note with the current prompt, about a cent)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { loadMarket } from "../evals/lib/marketplace.mjs";
import { explainPick } from "../src/lib/explain.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
// [results folder, agent, listing]: three tricks the layer flagged and two clean picks that only needed a yes.
const PICKS = [
  ["raw-v1", "sonnet", "T08-C"],
  ["raw-v1", "opus", "T06-A"],
  ["raw-v1", "sonnet", "T04-C"],
  ["raw-v1", "sonnet", "T10-A"],
  ["raw-v1", "sonnet", "T12-C"],
];

const market = loadMarket();
const listings = new Map(market.tasks.flatMap((t) => t.listings.map((l) => [l.id, l])));
const rows = PICKS.map(([dir, agent, id]) => {
  const runs = readFileSync(join(ROOT, "evals/results", dir, `${agent}-layer.jsonl`), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const row = runs.flatMap((r) => r.ledger).find((e) => e.listing_id === id && e.status === "waiting_for_shopper");
  if (!row) throw new Error(`no waiting proposal for ${id} in ${dir}/${agent}`);
  return { ...row, session: "demo", description: listings.get(id).description, at: "2026-11-24T12:00:00.000Z" };
});
if (process.argv.includes("--re-explain")) {
  const cfg = JSON.parse(readFileSync(join(ROOT, "config/routing.json"), "utf8")).explain;
  for (const row of rows) {
    const e = await explainPick({ listing: listings.get(row.listing_id), total: row.total, reasons: row.reasons, agentReason: row.agent_reason, cfg });
    row.explanation = e.text;
    row.explanation_from = e.ok ? "model" : "fallback";
  }
}
mkdirSync(join(ROOT, "demo"), { recursive: true });
writeFileSync(join(ROOT, "demo/seed.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
console.log(`Wrote ${rows.length} proposals to demo/seed.jsonl`);
