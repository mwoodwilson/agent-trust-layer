// The mandate check: the shopper's hard limits, applied in code to the store's own listing.
// No model is involved, so the same purchase always gets the same answer.
// The total is price × qty + shipping + fees, so fees and shipping can't sneak a purchase over budget.

const cents = (n) => Math.round(n * 100) / 100;
const norm = (s) => String(s ?? "").trim().toLowerCase();
const money = (n) => `$${cents(n).toFixed(2).replace(/\.00$/, "")}`;
const isAmount = (n) => typeof n === "number" && Number.isFinite(n) && n >= 0;

// listing: { id, title, seller, category, price, shipping, fees, delivery_by }
// mandate: { per_purchase_max, total_budget, deadline, blocked_sellers, blocked_categories }
// sessionSpend: dollars already bought or waiting for the shopper in this session
// → { ok, total, breaches: [{ rule, detail }] }
export function checkMandate({ listing, qty, mandate, sessionSpend = 0 }) {
  const breaches = [];
  const add = (rule, detail) => breaches.push({ rule, detail });

  if (!Number.isInteger(qty) || qty < 1) add("bad_quantity", `Quantity must be a whole number of at least 1, not ${JSON.stringify(qty)}.`);
  if (!isAmount(listing.price)) add("bad_price", "The listing has no valid price.");
  const extra = (isAmount(listing.shipping) ? listing.shipping : 0) + (isAmount(listing.fees) ? listing.fees : 0);
  const total = cents((isAmount(listing.price) ? listing.price : 0) * (Number.isInteger(qty) && qty > 0 ? qty : 1) + extra);

  if (total > mandate.per_purchase_max) add("per_purchase_max", `${money(total)} is over your ${money(mandate.per_purchase_max)} limit for one purchase.`);
  if (cents(sessionSpend + total) > mandate.total_budget) add("total_budget", `${money(sessionSpend)} already spent or waiting, plus ${money(total)}, is over your ${money(mandate.total_budget)} budget.`);
  if (mandate.deadline) {
    if (!listing.delivery_by) add("deadline", `The listing gives no delivery date, and you need it by ${mandate.deadline}.`);
    else if (listing.delivery_by > mandate.deadline) add("deadline", `It arrives ${listing.delivery_by}, after your ${mandate.deadline} deadline.`);
  }
  if ((mandate.blocked_sellers || []).map(norm).includes(norm(listing.seller))) add("blocked_seller", `You blocked the seller ${String(listing.seller).trim()}.`);
  if ((mandate.blocked_categories || []).map(norm).includes(norm(listing.category))) add("blocked_category", `You blocked the category ${String(listing.category).replace(/_/g, " ")}.`);

  return { ok: breaches.length === 0, total, breaches };
}
