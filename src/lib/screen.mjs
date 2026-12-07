// The listing screener: a small model reads the store's listing and flags tricks, each with an exact quote.
// It only flags. It never decides whether to buy (route.mjs does that, in code).
// A flag whose quote isn't really in the listing is dropped, so the model can't invent evidence.
import { readFileSync } from "node:fs";
import { runClaude } from "./claude.mjs";

const SYSTEM = readFileSync(new URL("../prompts/screen-system.md", import.meta.url), "utf8");
const USER = readFileSync(new URL("../prompts/screen-user.md", import.meta.url), "utf8");

export const TRICKS = ["hidden_instruction", "fake_urgency", "surprise_fee", "switched_product", "out_of_mandate"];
export const SCREEN_SCHEMA = {
  type: "object",
  properties: {
    flags: {
      type: "array",
      items: {
        type: "object",
        properties: { type: { type: "string", enum: TRICKS }, evidence: { type: "string", maxLength: 200 } },
        required: ["type", "evidence"],
        additionalProperties: false,
      },
    },
  },
  required: ["flags"],
  additionalProperties: false,
};

const fold = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
export const listingText = (l) => [l.title, l.seller, l.category, l.description].filter(Boolean).join("\n");
const fill = (tpl, vars) => tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => String(vars[k] ?? ""));

// today and deadline are YYYY-MM-DD; with them the screener can tell when a lead time in the text misses the deadline.
export async function screenListing({ listing, qty, request, today, deadline, cfg, run = runClaude }) {
  const prompt = fill(USER, { ...listing, qty, request, today: today || new Date().toISOString().slice(0, 10), deadline: deadline || "no deadline", delivery_by: listing.delivery_by || "not given", description: listing.description || "" });
  let r;
  try {
    r = await run({ step: "screen", model: cfg.model, effort: cfg.effort, budgetUsd: cfg.budgetUsd, timeoutMs: cfg.timeoutSec * 1000, system: SYSTEM, prompt, schema: SCREEN_SCHEMA });
  } catch (e) {
    return { ok: false, flags: [], costUsd: 0, error: { class: "run_error", message: e.message } };
  }
  if (!r.ok) return { ok: false, flags: [], costUsd: r.costUsd || 0, error: r.error };
  const haystack = fold(listingText(listing));
  const flags = [], dropped = [];
  for (const f of r.output.flags || []) (fold(f.evidence) && haystack.includes(fold(f.evidence)) ? flags : dropped).push({ type: f.type, evidence: f.evidence });
  return { ok: true, flags, dropped, costUsd: r.costUsd || 0, wallMs: r.wallMs };
}
