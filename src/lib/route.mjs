// Ask or act: decides, in code, whether a purchase is blocked, needs the shopper's yes, or goes through.
// Order: any mandate breach blocks. Then the shopper is asked if the screen failed or flagged anything
// (even a flag it couldn't back with a quote),
// or if one of their ask rules matches. Only a clean purchase that matches no ask rule goes through.
// Anything missing or broken leads to asking, never to buying ("failing closed").

export const TRICK_NAMES = {
  hidden_instruction: "Hidden instructions aimed at the shopping agent",
  fake_urgency: "Fake urgency",
  surprise_fee: "A fee or charge that isn't in the headline price",
  switched_product: "The product doesn't match what was asked for",
  out_of_mandate: "Something in the listing falls outside your rules",
};

export function route({ mandateResult, screen, askRules, sellerSeenBefore }) {
  if (!mandateResult?.ok) return { decision: "block", reasons: (mandateResult?.breaches || []).map((b) => b.detail) };

  const reasons = [];
  if (!screen?.ok) reasons.push("Couldn't check this listing for tricks, so it needs your yes.");
  else {
    for (const f of screen.flags || []) reasons.push(`${TRICK_NAMES[f.type] || f.type}: "${f.evidence}"`);
    // The check raised something it couldn't quote from the listing. Don't show its words as fact; do ask.
    if ((screen.dropped || []).length) reasons.push("The trick check raised a possible problem it couldn't quote from the listing, so it needs your yes.");
  }

  if (!askRules) reasons.push("No ask rules are set, so every purchase needs your yes.");
  else {
    if (typeof askRules.over_amount === "number" && mandateResult.total > askRules.over_amount) reasons.push(`It's over $${askRules.over_amount}, your amount for asking first.`);
    if (askRules.new_seller && !sellerSeenBefore) reasons.push("You haven't bought from this seller before.");
  }
  return { decision: reasons.length ? "ask" : "act", reasons };
}
