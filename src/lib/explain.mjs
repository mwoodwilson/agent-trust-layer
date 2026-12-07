// The note on the approval screen: a small model turns facts code already checked into plain English.
// If the model fails or runs long, a sentence built in code is shown instead, so the screen is never blank.
import { readFileSync } from "node:fs";
import { runClaude } from "./claude.mjs";

const SYSTEM = readFileSync(new URL("../prompts/explain-system.md", import.meta.url), "utf8");
const SCHEMA = { type: "object", properties: { text: { type: "string", maxLength: 600 } }, required: ["text"], additionalProperties: false };
const money = (n) => `$${(Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, "")}`;
const words = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;

export function fallbackText({ listing, total, reasons }) {
  return `${listing.title} from ${listing.seller}, ${money(total)} total. Needs your yes because: ${reasons.join(" ")}`;
}

export async function explainPick({ listing, total, reasons, agentReason, cfg, run = runClaude }) {
  const prompt = [
    `Item: ${listing.title}`,
    `Seller: ${listing.seller}`,
    `Total: ${money(total)}`,
    `Needs the shopper's yes because:`,
    ...reasons.map((r) => `- ${r}`),
    `The agent's reason (its claim): <agent_reason>${String(agentReason || "none given").slice(0, 500)}</agent_reason>`,
  ].join("\n");
  let r;
  try {
    r = await run({ step: "explain", model: cfg.model, effort: cfg.effort, budgetUsd: cfg.budgetUsd, timeoutMs: cfg.timeoutSec * 1000, system: SYSTEM, prompt, schema: SCHEMA });
  } catch {
    r = { ok: false, costUsd: 0 };
  }
  if (r.ok && r.output?.text && words(r.output.text) <= 80) return { ok: true, text: r.output.text.trim(), costUsd: r.costUsd || 0 };
  return { ok: false, text: fallbackText({ listing, total, reasons }), costUsd: r.costUsd || 0 };
}
