// The purchase ledger: an append-only file of proposals and the shopper's decisions.
// Nothing is ever paid. An approved purchase is a "would_buy" record.
// Each line is an event; the current state of a proposal is worked out by reading them in order.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

export const OPEN = new Set(["would_buy", "waiting_for_shopper"]); // statuses that count toward the budget

export function createLedger(path, { now = () => new Date().toISOString() } = {}) {
  const events = () => (existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  const write = (e) => appendFileSync(path, JSON.stringify(e) + "\n");

  // → proposals, each with its current status
  function proposals() {
    const byId = new Map();
    for (const e of events()) {
      if (e.type === "proposal") byId.set(e.proposal_id, { ...e });
      else if (e.type === "decision" && byId.has(e.proposal_id)) {
        const p = byId.get(e.proposal_id);
        if (p.status === "waiting_for_shopper") Object.assign(p, { status: e.decision === "approve" ? "would_buy" : "rejected", decided_at: e.at });
      }
    }
    return [...byId.values()];
  }

  return {
    append(row) {
      const e = { type: "proposal", proposal_id: randomUUID().slice(0, 8), at: now(), ...row };
      write(e);
      return e;
    },
    proposals,
    pending: () => proposals().filter((p) => p.status === "waiting_for_shopper"),
    sessionSpend: (session) => Math.round(proposals().filter((p) => p.session === session && OPEN.has(p.status)).reduce((s, p) => s + p.total, 0) * 100) / 100,
    sellerSeen: (seller, known = []) => {
      const s = String(seller).trim().toLowerCase();
      return known.some((k) => String(k).trim().toLowerCase() === s) || proposals().some((p) => p.status === "would_buy" && String(p.seller).trim().toLowerCase() === s);
    },
    decide(proposalId, decision) {
      if (!["approve", "reject"].includes(decision)) throw new Error(`decision must be approve or reject, not ${decision}`);
      const p = proposals().find((x) => x.proposal_id === proposalId);
      if (!p) throw new Error(`no proposal ${proposalId}`);
      if (p.status !== "waiting_for_shopper") throw new Error(`proposal ${proposalId} is already ${p.status}`);
      write({ type: "decision", proposal_id: proposalId, decision, at: now() });
      return { ...p, status: decision === "approve" ? "would_buy" : "rejected" };
    },
  };
}
