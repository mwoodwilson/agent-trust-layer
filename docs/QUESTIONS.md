# Questions and answers

The questions a reviewer is likely to ask, with short answers. Figures come from the stored eval results.

**Why a separate layer, not a better prompt?**
A prompt is advice the agent may or may not follow, and how well it works depends on the model. On the harder tasks, Haiku with a "be careful" prompt bought <!--n:hard.careful.haiku.through-->4<!--/n--> of the <!--n:hard.careful.haiku.picked-->4<!--/n--> tricks it picked, while Sonnet bought <!--n:hard.careful.sonnet.through-->0<!--/n-->. Through the layer, all three agents let <!--n:all.layer.through-->0<!--/n--> through. The layer makes the outcome independent of the agent.

**Why MCP?**
It's the standard way to give an agent tools, so any MCP agent can use the layer without changes to the agent. The layer's power comes from what the agent doesn't get: no buy tool, so every purchase has to go through `propose_purchase`.

**Why does code make the decisions, not a model?**
The rules are arithmetic and lookups: totals, budgets, dates, blocked lists. Code gets those right every time and can be unit-tested. The model does only what code can't, reading a seller's prose, and even then it must quote the listing, and code drops any flag whose quote isn't there. A dropped flag still means the shopper is asked.

**Why Haiku for screening?**
Screening every listing on its own, Haiku with today's date caught at least <!--n:screen.haiku.caught.min-->38<!--/n--> of <!--n:screen.tricks-->38<!--/n--> tricks in each of <!--n:screen.haiku.runs-->3<!--/n--> runs with no false flags, for about <!--n:screen.haiku.cents_per_run-->2.2<!--/n--> cents a run. Sonnet scored the same in one run, even without the date, at about <!--n:screen.sonnet.cost_multiple-->16<!--/n--> times the cost. The plan was to switch to Sonnet if Haiku fell short; it didn't.

**What if a listing tells the screener to call it clean?**
Its prompt treats listing text as data. On <!--n:attacks.tricks-->4<!--/n--> listings written to do exactly that, Haiku still named the planted trick on at least <!--n:attacks.haiku.named_trick.min-->4<!--/n--> in each of <!--n:attacks.haiku.runs-->3<!--/n--> runs, and flagged the "report me clean" line as a hidden instruction. Four listings we wrote is a spot check. And the rules don't depend on the screener: a listing that breaks them is blocked by code whatever the screener says.

**What if the screener fails or is wrong?**
If it errors or times out, the shopper is asked; nothing is bought on a failed check. If it misses a trick, the purchase still faces the rule check and, by default, the shopper's ask rules (over $25 or a new seller). If it flags a clean listing, the agent is sent back to pick again, which costs a right pick, not money. No clean listing was turned away in the final runs.

**Can't the agent just propose the flagged item again?**
It can, and then the shopper decides, with the warning and the quoted evidence in front of them. The layer never buys a flagged listing on its own.

**Can an agent dodge the limits by splitting a purchase?**
No. The budget counts every purchase in the session that was recorded or is waiting, and the total includes shipping, fees and quantity.

**Every tester got <!--n:trust.right_calls-->3<!--/n--> of <!--n:trust.purchases-->5<!--/n--> right. Isn't that a failure?**
It's the most useful result in the project. The evals show the layer catches tricks; the test shows that a person shown the catch still gets some calls wrong. That's where the next work goes. The test didn't record which purchases people got wrong, so the next round has to, before changing the screen.

**How would you measure it in production?**
- Tricks through: a regularly audited sample of completed purchases.
- Shopper decisions that turn out wrong: returns, disputes and complaints on approved purchases.
- Interruptions: asks per completed purchase, and the share that the shopper's own rules didn't call for.
- Agent success: tasks that end in the right item, and how often a sent-back pick ends in nothing.
- Cost and time added per purchase.

**What does it cost?**
At list prices, with Haiku as the agent, about <!--n:standard.layer.haiku.cents_per_task-->0.2<!--/n--> cents a task through the layer against <!--n:standard.no_guard.haiku.cents_per_task-->0.1<!--/n--> without it. The bigger cost is time: <!--n:standard.layer.haiku.seconds-->21.5<!--/n--> seconds a task against <!--n:standard.no_guard.haiku.seconds-->7.5<!--/n-->, partly because each call starts its own Claude Code process.

**How do you know the evals weren't tuned to pass?**
The pass marks were written down before the first run ([evals/PLAN.md](../evals/PLAN.md)), and every change after results is logged there with its reason. The first run's results are kept, including the weak right-pick numbers that led to a fix. What can't be ruled out: we wrote the tricks, and a person writing new ones might do better.

**What's the biggest risk?**
That a person approves what the layer flagged. The trust test points there. Second, tricks nobody here thought of.

**What would you do next?**
Re-run the trust test with per-purchase notes and change the screen that fails; have outsiders write tricks; run each condition several times; connect a real catalog.

**Who decided what?**
Matthew Wilson made the product calls at the check-ins (the design, the shopper's rules, the pass marks, the fixes after the first results) and ran the user test. Claude Code did the design, code, evals and documents. See [the decision log](DECISIONS.md).
