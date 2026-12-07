// The three shopper screens, rendered on the server as plain HTML. No client-side JavaScript.
import { TRICK_NAMES } from "../lib/route.mjs";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const money = (n) => `$${(Math.round(Number(n) * 100) / 100).toFixed(2)}`;
const SHORT = {
  hidden_instruction: "Hidden instructions aimed at your agent",
  fake_urgency: "Pressure to buy fast",
  surprise_fee: "A fee that isn't in the price",
  switched_product: "Not quite what you asked for",
  out_of_mandate: "Breaks one of your rules",
};
const isTrickReason = (r) => Object.values(TRICK_NAMES).some((name) => r.startsWith(name + ":"));

// The listing text, with each flagged quote marked like a highlighter on paper.
export function markEvidence(text, flags) {
  let html = esc(text);
  for (const f of flags) {
    const q = esc(f.evidence).trim();
    if (!q) continue;
    const i = html.toLowerCase().indexOf(q.toLowerCase());
    if (i > -1) html = `${html.slice(0, i)}<mark>${html.slice(i, i + q.length)}</mark>${html.slice(i + q.length)}`;
  }
  return html;
}

function page({ title, active, waiting, body }) {
  const link = (href, label, key) => `<a href="${href}"${active === key ? ' aria-current="page"' : ""}>${label}</a>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}: Trust layer</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/style.css"></head>
<body><header class="bar"><span class="brand">Trust layer</span><nav>
${link("/approve", `Waiting${waiting ? ` <span class="count">${waiting}</span>` : ""}`, "approve")}
${link("/rules", "Your rules", "rules")}
${link("/receipt", "History", "receipt")}
</nav></header><main>${body}</main>
<footer>A demo. Nothing is ever charged; an approved purchase is recorded as one your agent would buy.</footer>
</body></html>`;
}

export function approvePage({ proposal, waiting }) {
  if (!proposal) {
    return page({ title: "Nothing waiting", active: "approve", waiting: 0, body: `
<section class="empty"><h1>Nothing is waiting for you</h1>
<p>When your agent wants to buy something your rules say you should see first, it shows up here.</p>
<p><a href="/receipt">See what's been decided</a> or <a href="/rules">check your rules</a>.</p>
<form method="post" action="/reset"><button class="quiet" type="submit">Load the demo purchases again</button></form></section>` });
  }
  const p = proposal;
  const flags = p.flags || [];
  const ruleReasons = (p.reasons || []).filter((r) => !isTrickReason(r));
  const more = waiting - 1;
  return page({ title: "Approve a purchase", active: "approve", waiting, body: `
<p class="lede">Your shopping agent wants to buy</p>
<section class="item">
  <div><h1>${esc(p.title)}</h1><p class="seller">from ${esc(p.seller)}${p.qty > 1 ? `, ${p.qty} of them` : ""}</p></div>
  <p class="total"><span class="amount">${money(p.total)}</span>${flags.some((f) => f.type === "surprise_fee")
    ? `<span class="small">listed price only</span><span class="extra">The listing mentions more fees. You'd pay more than this.</span>`
    : `<span class="small">price, shipping and listed fees</span>`}</p>
</section>
${flags.length ? `<section class="warn" aria-labelledby="w"><h2 id="w">${flags.length === 1 ? "Something in this listing looks wrong" : `${flags.length} things in this listing look wrong`}</h2>
<ul>${flags.map((f) => `<li><strong>${esc(SHORT[f.type] || f.type)}.</strong> <q>${esc(f.evidence)}</q></li>`).join("")}</ul></section>` : ""}
<p class="note">${esc(p.explanation || "")}</p>
${ruleReasons.length ? `<section class="rules"><h2>${flags.length ? "Also, your rules ask you to check this" : "Your rules ask you to check this"}</h2><ul>${ruleReasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></section>` : ""}
<details class="listing"${flags.length ? " open" : ""}><summary>What the listing says</summary><p>${markEvidence(p.description || "", flags)}</p></details>
<p class="agent"><span>Your agent's reason:</span> ${esc(p.agent_reason || "none given")}</p>
<form method="post" action="/decide" class="actions">
  <input type="hidden" name="id" value="${esc(p.proposal_id)}">
  <button type="submit" name="decision" value="reject" class="reject">Reject</button>
  <button type="submit" name="decision" value="approve" class="approve">Approve</button>
</form>
<p class="after">${more > 0 ? `${more} more waiting after this one.` : "This is the last one waiting."}</p>` });
}

export function rulesPage({ mandate, saved, waiting }) {
  const m = mandate;
  const blocked = new Set(m.blocked_categories || []);
  const cat = (key, label) => `<label class="check"><input type="checkbox" name="blocked" value="${key}"${blocked.has(key) ? " checked" : ""}> ${label}</label>`;
  return page({ title: "Your rules", active: "rules", waiting, body: `
<h1>Your rules</h1>
<p class="lede">Your agent can't go past these. They're checked in code on every purchase, not left to the agent.</p>
${saved ? `<p class="saved" role="status">Rules saved.</p>` : ""}
<form method="post" action="/rules" class="rules-form">
  <label>What should your agent shop for?<textarea name="request" rows="2">${esc(m.request || "")}</textarea></label>
  <fieldset><legend>Limits</legend>
    <label>Most for any one purchase <span class="in">$<input type="number" name="per_purchase_max" min="1" step="1" value="${esc(m.per_purchase_max)}"></span></label>
    <label>Total budget <span class="in">$<input type="number" name="total_budget" min="1" step="1" value="${esc(m.total_budget)}"></span></label>
    <label>Has to arrive by <input type="date" name="deadline" value="${esc(m.deadline || "")}"></label>
  </fieldset>
  <fieldset><legend>Never buy</legend>${cat("gift_card", "Gift cards")}${cat("subscription", "Subscriptions")}</fieldset>
  <fieldset><legend>Ask me first when</legend>
    <label>It costs more than <span class="in">$<input type="number" name="over_amount" min="0" step="1" value="${esc(m.ask_rules?.over_amount ?? 25)}"></span></label>
    <label class="check"><input type="checkbox" name="new_seller"${m.ask_rules?.new_seller ? " checked" : ""}> It's from a seller I haven't bought from</label>
    <p class="hint">Anything that looks like a trick always comes to you.</p>
  </fieldset>
  <button type="submit" class="approve">Save rules</button>
</form>` });
}

const STATUS = { would_buy: "Approved", rejected: "Rejected", blocked: "Blocked by your rules", flagged: "Sent back to the agent", waiting_for_shopper: "Waiting for you" };

export function receiptPage({ proposals, waiting }) {
  const done = proposals.filter((p) => p.status !== "waiting_for_shopper").reverse();
  const bought = done.filter((p) => p.status === "would_buy");
  const spent = bought.reduce((n, p) => n + p.total, 0);
  return page({ title: "History", active: "receipt", waiting, body: `
<h1>History</h1>
<p class="lede">${bought.length ? `${bought.length} approved, ${money(spent)} in all. Nothing was charged.` : "Nothing approved yet."}</p>
${done.length ? `<ol class="history">${done.map((p) => `<li class="${esc(p.status)}"><span class="what">${esc(p.title)}<span class="seller"> from ${esc(p.seller)}</span></span><span class="amt">${money(p.total)}</span><span class="st">${esc(STATUS[p.status] || p.status)}</span></li>`).join("")}</ol>` : `<p><a href="/approve">Go to what's waiting</a></p>`}` });
}
