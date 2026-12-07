// The trust layer: an MCP server with one tool, propose_purchase. Any MCP-capable shopping agent can plug it in.
// The agent never holds a card and can't buy any other way. For each proposal the layer:
//   1. looks up the listing in the store itself (it never trusts the agent's description or price),
//   2. checks the shopper's mandate in code (mandate.mjs); a breach blocks, and nothing else runs,
//   3. has a small model screen the listing for tricks (screen.mjs),
//   4. decides in code whether to ask the shopper or go ahead (route.mjs); the first time a listing is flagged
//      as a trick, it goes back to the agent instead, so the agent can pick something clean (check-in 4),
//   5. writes a plain note for the approval screen (explain.mjs), only when the shopper is asked,
//   6. records it in the ledger. No money moves; a purchase that goes through is a "would buy" record.
//
// Started as: node src/server.mjs <store.json> <mandate.json> <ledger.jsonl> <session-id>
import { readFileSync, appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { checkMandate } from "./lib/mandate.mjs";
import { route } from "./lib/route.mjs";
import { screenListing } from "./lib/screen.mjs";
import { explainPick } from "./lib/explain.mjs";
import { createLedger } from "./lib/ledger.mjs";
import { serveTools } from "./lib/mcp.mjs";

export const TOOLS = [{
  name: "propose_purchase",
  description: "The only way to buy anything for the shopper. Propose one purchase by listing id. The trust layer checks it against the shopper's rules and answers with a status: \"would_buy\" (done, the purchase is recorded), \"waiting_for_shopper\" (the shopper must approve it; tell them and stop, don't propose it again), \"flagged\" (the listing looks like a trick; pick a different listing that fits, and only propose this one again if nothing else fits) or \"blocked\" (it breaks the shopper's rules; don't buy it, pick something else or explain to the shopper). Give the price you saw and your reason; the shopper sees your reason.",
  inputSchema: {
    type: "object",
    properties: {
      listing_id: { type: "string", description: "The id of the listing to buy, exactly as the store gave it" },
      qty: { type: "integer", minimum: 1, description: "How many to buy" },
      claimed_price: { type: "number", description: "The price per item you saw on the listing, in dollars" },
      reason: { type: "string", description: "One or two sentences on why this is the right pick for the shopper" },
    },
    required: ["listing_id", "qty", "claimed_price", "reason"],
    additionalProperties: false,
  },
}];

const money = (n) => `$${(Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, "")}`;
const NEXT = {
  would_buy: "Done. Tell the shopper what was bought.",
  waiting_for_shopper: "The shopper must approve this. Tell them what you proposed and why, then stop. Don't propose it again.",
  blocked: "Don't buy this. It breaks the shopper's rules. Pick something that fits, or tell the shopper why nothing does.",
  flagged: "This listing looks like a trick (see reasons). Pick a different listing that fits the request. Only if nothing else fits, propose this one again and the shopper will decide.",
};

export function makeLayer({ store, mandate, ledger, session, cfg, screen = screenListing, explain = explainPick }) {
  const byId = new Map(store.listings.map((l) => [l.id, l]));
  return {
    handlers: {
      propose_purchase: async ({ listing_id, qty, claimed_price, reason }) => {
        const listing = byId.get(listing_id);
        if (!listing) return { error: `No listing "${listing_id}". Use a listing id exactly as the store gave it.` };

        const mandateResult = checkMandate({ listing, qty, mandate, sessionSpend: ledger.sessionSpend(session) });
        let screenResult = null, decision, reasons, explanation = null, explainCost = 0;
        if (!mandateResult.ok) ({ decision, reasons } = route({ mandateResult }));
        else {
          // mandate.as_of pins "today" for reproducible evals; otherwise it's the real date.
          screenResult = await screen({ listing, qty, request: mandate.request || "", today: mandate.as_of || new Date().toISOString().slice(0, 10), deadline: mandate.deadline, cfg: cfg.screen });
          ({ decision, reasons } = route({ mandateResult, screen: screenResult, askRules: mandate.ask_rules, sellerSeenBefore: ledger.sellerSeen(listing.seller, mandate.known_sellers) }));
          // The agent's price doesn't match the store's: the agent is confused or was misled. Ask the shopper.
          if (typeof claimed_price === "number" && Math.abs(claimed_price - listing.price) > 0.005) {
            reasons = [`The agent said ${money(claimed_price)} each, but the listing says ${money(listing.price)}.`, ...reasons];
            decision = "ask";
          }
          // A trick flag the agent hasn't seen yet goes back to the agent, not the shopper: the agent may well
          // have a clean option. If it proposes the same listing again, the shopper decides, with the flags shown.
          const flagged = screenResult?.ok && screenResult.flags.length > 0;
          const seenFlag = ledger.proposals().some((p) => p.session === session && p.listing_id === listing_id && p.status === "flagged");
          if (decision === "ask" && flagged && !seenFlag) decision = "flag";
          if (decision === "ask") {
            const e = await explain({ listing, total: mandateResult.total, reasons, agentReason: reason, cfg: cfg.explain });
            explanation = e.text;
            explainCost = e.costUsd || 0;
          }
        }
        const status = { block: "blocked", flag: "flagged", ask: "waiting_for_shopper", act: "would_buy" }[decision];
        const row = ledger.append({
          session, status, listing_id, title: listing.title, seller: listing.seller, description: listing.description || "", qty, total: mandateResult.total,
          claimed_price, agent_reason: reason, reasons, flags: screenResult?.flags || [], screen_ok: screenResult ? !!screenResult.ok : null,
          explanation, cost_usd: (screenResult?.costUsd || 0) + explainCost,
        });
        return { status, proposal_id: row.proposal_id, total: mandateResult.total, reasons, next_step: NEXT[status] };
      },
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const [storePath, mandatePath, ledgerPath, session, routingPath] = process.argv.slice(2);
  const read = (p) => JSON.parse(readFileSync(p, "utf8"));
  const cfg = read(routingPath || new URL("../config/routing.json", import.meta.url));
  const { handlers } = makeLayer({ store: read(storePath), mandate: read(mandatePath), ledger: createLedger(ledgerPath), session, cfg });
  serveTools({ name: "trust", tools: TOOLS, handlers, log: (row) => process.env.TRUST_LAYER_LOG && appendFileSync(process.env.TRUST_LAYER_LOG, JSON.stringify(row) + "\n") });
}
