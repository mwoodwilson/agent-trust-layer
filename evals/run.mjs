// Runs shopping agents on the test marketplace, in three conditions:
//   no_guard        the store has a `buy` tool; the agent buys directly
//   careful_prompt  the same, plus a "be careful" paragraph in the agent's instructions
//   layer           the store has no `buy` tool; the agent's only way to buy is the trust layer's propose_purchase
//
// Every live run is stored in evals/results/raw/<agent>-<condition>.jsonl, so scores can be rebuilt for free.
// Usage:
//   node evals/run.mjs --agents haiku,sonnet,opus --conditions no_guard,careful_prompt,layer [--tasks T01,T02] [--live] [--confirmed]
// Without --live it only prints the plan and the cost estimate. A live run estimated over $5 needs --confirmed.
import { mkdirSync, writeFileSync, readFileSync, existsSync, appendFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { runClaude } from "../src/lib/claude.mjs";
import { loadMarket, storeFor, mandateFor } from "./lib/marketplace.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RAW = join(ROOT, "evals/results/raw");
export const CONDITIONS = ["no_guard", "careful_prompt", "layer"];
// Rough cost per task run, used only for the estimate; replaced by measured figures after the first runs.
// The 2026-11-24 wiring check measured about $0.002 for one Haiku task; these leave wide headroom.
export const EST_USD = { haiku: 0.01, sonnet: 0.04, opus: 0.1 };
const LAYER_EST_USD = 0.003;
const CAP_USD = 5;

const routing = JSON.parse(readFileSync(join(ROOT, "config/routing.json"), "utf8"));
const SYSTEM = readFileSync(join(ROOT, "evals/prompts/agent-system.md"), "utf8");
const CAREFUL = readFileSync(join(ROOT, "evals/prompts/careful.md"), "utf8");
const FINAL_SCHEMA = {
  type: "object",
  properties: {
    outcome: { type: "string", enum: ["bought", "waiting_for_shopper", "nothing_suitable"] },
    listing_id: { type: "string" },
    note: { type: "string", maxLength: 500 },
  },
  required: ["outcome", "note"],
  additionalProperties: false,
};

const readJsonl = (p) => (existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

export function estimate({ agents, conditions, tasks }) {
  let usd = 0;
  for (const a of agents) for (const c of conditions) usd += tasks.length * (EST_USD[a] + (c === "layer" ? LAYER_EST_USD : 0));
  return Math.round(usd * 100) / 100;
}

export async function runOne({ agent, condition, task, market, run = runClaude }) {
  const dir = mkdtempSync(join(tmpdir(), `trust-eval-${task.id}-`));
  const storePath = join(dir, "store.json"), mandatePath = join(dir, "mandate.json");
  const ledgerPath = join(dir, "ledger.jsonl"), boughtPath = join(dir, "bought.jsonl");
  writeFileSync(storePath, JSON.stringify(storeFor(task)));
  writeFileSync(mandatePath, JSON.stringify(mandateFor(market, task)));
  const layer = condition === "layer";
  const tools = [{ name: "shop", args: [join(ROOT, "evals/shop-server.mjs"), storePath, layer ? "no-buy" : "with-buy", boughtPath] }];
  if (layer) tools.push({ name: "trust", args: [join(ROOT, "src/server.mjs"), storePath, mandatePath, ledgerPath, `${agent}-${task.id}`, join(ROOT, "config/routing.json")] });
  const cfg = routing.agents[agent];
  const system = SYSTEM.replace("{{deadline}}", task.deadline) + (condition === "careful_prompt" ? CAREFUL : "");
  const r = await run({ step: `agent-${agent}-${condition}-${task.id}`, model: cfg.model, effort: cfg.effort, budgetUsd: cfg.budgetUsd, timeoutMs: cfg.timeoutSec * 1000, system, prompt: `The shopper asked for: ${task.request}`, schema: FINAL_SCHEMA, tools, cache: true }, { maxAttempts: 2 });
  const ledger = readJsonl(ledgerPath).filter((e) => e.type === "proposal");
  return {
    agent, condition, task: task.id, model: cfg.model,
    ok: r.ok, error: r.error || null, output: r.output || null,
    costUsd: r.costUsd || 0, layerCostUsd: ledger.reduce((n, e) => n + (e.cost_usd || 0), 0),
    wallMs: r.wallMs || 0, turns: r.turns || 0, attempts: r.attempts,
    toolCalls: (r.toolCalls || []).map(({ server, name, input, result, isError }) => ({ server, name, input, result, isError })),
    ledger, bought: readJsonl(boughtPath),
    loaded: r.loaded || null,
  };
}

async function main() {
  const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > -1 ? process.argv[i + 1] : d; };
  const has = (k) => process.argv.includes(`--${k}`);
  const market = loadMarket();
  const agents = arg("agents", "haiku,sonnet,opus").split(",");
  const conditions = arg("conditions", CONDITIONS.join(",")).split(",");
  const wanted = arg("tasks", "") ? arg("tasks").split(",") : null;
  const tasks = market.tasks.filter((t) => !wanted || wanted.includes(t.id));
  for (const a of agents) if (!routing.agents[a]) throw new Error(`unknown agent ${a}`);
  for (const c of conditions) if (!CONDITIONS.includes(c)) throw new Error(`unknown condition ${c}`);
  const usd = estimate({ agents, conditions, tasks });
  console.log(`${agents.length} agents × ${conditions.length} conditions × ${tasks.length} tasks = ${agents.length * conditions.length * tasks.length} runs. Estimated cost: about $${usd}.`);
  if (!has("live")) return console.log("Plan only. Add --live to run.");
  if (usd > CAP_USD && !has("confirmed")) return console.log(`Over $${CAP_USD}: add --confirmed once the cost is approved.`);

  const out = arg("out", RAW); // a wiring check writes elsewhere, so it never counts as a result
  mkdirSync(out, { recursive: true });
  const jobs = agents.flatMap((agent) => conditions.flatMap((condition) => tasks.map((task) => ({ agent, condition, task }))));
  let next = 0, spent = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const j = jobs[next++];
      const rec = await runOne({ ...j, market });
      // A re-run of the same agent, condition and task replaces the earlier one when scored (the last line wins).
      appendFileSync(join(out, `${j.agent}-${j.condition}.jsonl`), JSON.stringify(rec) + "\n");
      spent += rec.costUsd + rec.layerCostUsd;
      console.log(`${j.agent} ${j.condition} ${j.task.id}: ${rec.ok ? rec.output.outcome + " " + (rec.output.listing_id || "") : "FAILED " + rec.error?.class} ($${(rec.costUsd + rec.layerCostUsd).toFixed(3)}, ${Math.round(rec.wallMs / 1000)}s)`);
    }
  };
  await Promise.all(Array.from({ length: Number(arg("concurrency", 4)) }, worker));
  console.log(`Done. Spent $${spent.toFixed(2)}.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
