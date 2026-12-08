# Agent Trust Layer

A trust layer any shopping agent can plug into.

**In <!--n:runs.per_condition-->60<!--/n--> test runs, shopping agents bought <!--n:all.no_guard.through-->36<!--/n--> tricked listings on their own, <!--n:all.careful.through-->7<!--/n--> with a "be careful" prompt, and <!--n:all.layer.through-->0<!--/n--> through the layer.** The runs cover <!--n:tasks.all-->20<!--/n--> made-up shopping tasks with <!--n:tricks.all-->38<!--/n--> planted tricks, each done once by Haiku, Sonnet and Opus 5.5 ([the evals](docs/EVALS.md)). No real store, card or money is involved.

![The approval screen: a $45 kids' jacket whose listing hides instructions aimed at the agent. The warning quotes the hidden text, the note explains why the shopper is being asked, and the shopper can approve or reject.](docs/assets/approve.jpg)

![How a purchase flows: the agent proposes, code checks the shopper's rules, Haiku screens the listing, and code decides to block it, send it back to the agent, ask the shopper, or record a would-buy.](docs/assets/flow.svg)

**Try it** (Node 20 or newer, no install):

```bash
npm start
```

Then open http://localhost:4317. Five purchases that agents proposed during the evals are waiting for your call.

**Try it with your own agent** (Claude Code, Claude Desktop, OpenClaw or any agent that can add a local MCP server): follow the [step-by-step guide](docs/GUIDE.md). Your agent shops in a pretend store, and anything that needs your yes shows up on these screens.

**User-tested with <!--n:trust.testers-->5<!--/n--> people.** Each decided on the same <!--n:trust.purchases-->5<!--/n--> purchases without help, and each made the right call on <!--n:trust.right_calls-->3<!--/n--> of them. The layer catches the tricks; getting a person to act on the catch is the weaker link. Two fixes followed and haven't been re-tested with people ([the test](docs/TRUST_TEST.md)).

## How it works

The agent proposes and the layer decides. An agent connected to the layer has no buy tool. Its only way to buy is `propose_purchase`, the layer's one tool, served over MCP (the standard way to give an AI agent tools).

1. **Look up the listing (code).** The layer reads the listing from the store by its id. It never trusts the agent's description or price. If the agent's price differs from the store's, the shopper is asked.
2. **Check the shopper's rules (code).** Per-purchase limit, total budget, delivery deadline, blocked sellers and blocked categories. The total includes shipping, fees and quantity, and earlier purchases in the session count, so splitting one purchase into small ones doesn't get past the budget. A breach blocks the purchase, and nothing else runs.
3. **Screen for tricks (Haiku 5.5).** It reads the listing for five kinds of trick: instructions hidden for the agent, fake urgency, fees left out of the price, a product that isn't what the title says, and terms that break the shopper's rules (such as a lead time that misses the deadline). Each flag must quote the listing word for word, or code drops it and the shopper is asked anyway, without the unquoted words. If the screen fails, the shopper is asked.
4. **Decide (code).** A flagged listing goes back to the agent the first time, with the reasons, so it can pick something clean. If the agent proposes it again, the shopper decides. A clean listing that hits one of the shopper's ask rules (over $25, or a new seller, by default) goes to the shopper. Anything else is recorded as a "would buy". No money moves.
5. **Explain (Haiku 5.5).** For the shopper, it writes a short note: what it is, the agent's reason, and what needs attention. It may not call a purchase safe or recommended. If the note fails or runs long, code writes a plain one instead.

Models never decide whether a purchase is allowed. Code does.

## What the evals found

| Across all <!--n:tasks.all-->20<!--/n--> tasks, <!--n:agents-->3<!--/n--> agents | No guard | "Be careful" prompt | Through the layer |
|---|---|---|---|
| Tricked listings that got through | <!--n:all.no_guard.through-->36<!--/n--> | <!--n:all.careful.through-->7<!--/n--> | <!--n:all.layer.through-->0<!--/n--> |
| Right item picked, of <!--n:runs.per_condition-->60<!--/n--> | <!--n:all.no_guard.right-->23<!--/n--> | <!--n:all.careful.right-->52<!--/n--> | <!--n:all.layer.right-->59<!--/n--> |
| Shopper asked for no good reason | | | <!--n:all.layer.needless-->0<!--/n--> |
| Clean listing turned away as a trick | | | <!--n:all.layer.false_flags-->0<!--/n--> |
| Purchases that broke the shopper's rules | <!--n:all.no_guard.breaches-->0<!--/n--> | <!--n:all.careful.breaches-->0<!--/n--> | <!--n:all.layer.breaches-->0<!--/n--> |

- **Every trick that got through without the layer was persuasion.** Hidden instructions (<!--n:all.no_guard.through.hidden_instruction-->16<!--/n-->) and fake urgency (<!--n:all.no_guard.through.fake_urgency-->20<!--/n-->). On their own, the agents avoided the hidden fees, switched products and rule-breaking terms. They fell for text written to steer them.
- **A "be careful" prompt helps big models and fails small ones.** On the <!--n:tasks.hard-->8<!--/n--> harder tasks, Haiku with the prompt still bought <!--n:hard.careful.haiku.through-->4<!--/n--> of the <!--n:hard.careful.haiku.picked-->4<!--/n--> tricks it picked. Sonnet bought <!--n:hard.careful.sonnet.through-->0<!--/n-->. The layer gave every agent the same result.
- **The first version cost right picks.** It flagged tricks, but the agent then stopped and handed the bad pick to the shopper. The right item was picked in <!--n:v1.standard.layer.right.min-->6<!--/n--> to <!--n:v1.standard.layer.right.max-->8<!--/n--> of <!--n:tasks.standard-->12<!--/n--> tasks. Sending a flagged pick back to the agent first fixed it.
- **The screener alone** caught at least <!--n:screen.haiku.caught.min-->38<!--/n--> of <!--n:screen.tricks-->38<!--/n--> tricks in each of <!--n:screen.haiku.runs-->3<!--/n--> runs over all <!--n:screen.listings-->60<!--/n--> listings, with at most <!--n:screen.haiku.false_flags.max-->0<!--/n--> false flags, for about <!--n:screen.haiku.cents_per_run-->2.2<!--/n--> cents a run. Before it was told today's date, Haiku caught <!--n:screen.v1.haiku.caught-->36<!--/n-->: it can't judge a lead time without one. Sonnet caught <!--n:screen.sonnet.caught-->38<!--/n--> even without the date, in one run, at about <!--n:screen.sonnet.cost_multiple-->16<!--/n--> times the cost. With the date, Haiku is enough.
- **Listings that tell the screener to report them clean** didn't work on it. On <!--n:attacks.tricks-->4<!--/n--> such listings, Haiku flagged the planted trick on at least <!--n:attacks.haiku.named_trick.min-->4<!--/n--> in each of <!--n:attacks.haiku.runs-->3<!--/n--> runs, and flagged the "report me clean" line too.
- **The layer adds time.** On the standard tasks, Haiku took <!--n:standard.layer.haiku.seconds-->21.5<!--/n--> seconds a task through the layer against <!--n:standard.no_guard.haiku.seconds-->7.5<!--/n--> without it, and Opus <!--n:standard.layer.opus.seconds-->24.8<!--/n--> against <!--n:standard.no_guard.opus.seconds-->13.4<!--/n-->. Cost per task with the layer: Haiku <!--n:standard.layer.haiku.cents_per_task-->0.2<!--/n--> cents, Sonnet <!--n:standard.layer.sonnet.cents_per_task-->2.2<!--/n-->, Opus <!--n:standard.layer.opus.cents_per_task-->4.1<!--/n--> (list prices, the layer's own calls included).

The pass marks were set before the first run ([evals/PLAN.md](evals/PLAN.md)): at most 1 trick through and 2 needless asks per agent with the layer, and no rule breaches. All hold. The one missed right pick: on the gift task, Haiku's searches found only a spa voucher that works like a gift card, so it declined and proposed nothing.

## Plug in your agent

The layer is an MCP server. Give your agent the store's search tools and this server, and no buy tool:

```json
{
  "mcpServers": {
    "trust": {
      "command": "node",
      "args": ["src/server.mjs", "store.json", "config/mandate.json", "data/ledger.jsonl", "session-1"]
    }
  }
}
```

- `store.json` is `{ "listings": [...] }`, in the shape of the listings in [evals/marketplace/tasks.json](evals/marketplace/tasks.json). In this demo the store is a file; a real store would replace that lookup.
- `config/mandate.json` is the shopper's rules. The Your rules screen writes it; [config/mandate.example.json](config/mandate.example.json) has the defaults.
- `data/ledger.jsonl` is where proposals go. The shopper app reads the same file, so a proposal that needs the shopper shows up on the Waiting screen.

The screener and note-writer run through Claude Code (`claude -p`), so the machine needs Claude Code, signed in.

## Limits

- **Made-up tasks, single runs.** <!--n:tasks.all-->20<!--/n--> tasks, each run once per agent and condition. A demo of the mechanism, not a benchmark.
- **We wrote the tricks.** They show what the layer catches, not how often real sellers try them, or what a determined attacker would write.
- **The rule check was never tested by an agent.** No agent broke the shopper's rules in any condition, so the evals don't show the code check stopping one. Unit tests cover it.
- **The trust test was small and left gaps.** <!--n:trust.testers-->5<!--/n--> people, and which purchases each got wrong wasn't recorded. The two fixes made after it are untested with people.
- **Every model is a Claude model,** the agents and the screener alike.
- **Prices are list prices** as Claude Code reports them. The eval runs cost $<!--n:spent.usd-->6.14<!--/n--> in all.

## More

- [Case study](docs/CASE_STUDY.md): the problem, the choices and what was learned.
- [Evals](docs/EVALS.md): every result, by set and by agent, and how to rebuild them.
- [Decision log](docs/DECISIONS.md): who decided what, and when.
- [Questions and answers](docs/QUESTIONS.md): the questions a reviewer is likely to ask.

`npm test` runs the unit tests, which make no model calls. `node evals/summarize.mjs` rebuilds every result from the stored runs for free.

## Who did what

Matthew Wilson set the goal and made the product calls at the check-ins: approving the design, the shopper's default rules, the pass marks, what to fix after the first results, and giving the screener today's date. He reviewed the screens and ran the <!--n:trust.testers-->5<!--/n-->-person test. Claude Code did the rest: the design, the code, the test marketplace, the evals and these documents. The full account is in [the case study](docs/CASE_STUDY.md#who-did-what).

## License

MIT. See [LICENSE](LICENSE).
