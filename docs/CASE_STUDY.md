# Case study: a trust layer for shopping agents

## The problem

AI agents are starting to shop for people. A shopping agent reads listings that sellers write, and some sellers will write for the agent instead of the person: a line telling it the shopper already approved this item, a fake countdown, a fee tucked into the description. The agent has the person's card. A person who can't trust it won't hand it one.

The usual answer is a better prompt: tell the agent to be careful. That depends on every agent, every model and every prompt getting it right every time. The question here was whether a separate layer, one any agent can plug into, can make the outcome the same whichever agent is shopping, and whether a person can act on what it finds.

## What it is

An MCP server with one tool, `propose_purchase`. An agent connected to it has no buy tool, so the layer sees every purchase. For each one it:

1. looks the listing up in the store itself and ignores the agent's description and price,
2. checks the shopper's rules in code (limits, budget, deadline, blocked sellers and categories),
3. has Haiku 5.5 screen the listing for five kinds of trick, quoting the listing as evidence,
4. decides in code: block it, send it back to the agent, ask the shopper, or record a would-buy,
5. has Haiku write a short note for the shopper.

A small web app gives the shopper three screens: what's waiting for their yes, their rules, and the history of what was decided. No money moves; an approved purchase is recorded as one the agent would buy.

![How a purchase flows](assets/flow.svg)

## The choices that shaped it

- **The agent proposes, the layer decides.** Removing the buy tool means no prompt, model or bug in the agent can skip the check. A layer that only advised the agent would be one more thing for it to ignore.
- **Code decides; models read.** The rules are arithmetic and lookups, so code does them, and they come out the same every time. The model does only what code can't: reading a seller's prose for tricks, and explaining a pick in plain words. No model decides whether a purchase is allowed.
- **Evidence or it didn't happen.** Every flag must quote the listing word for word, and code drops any flag whose quote isn't in the listing. The shopper sees the exact words, highlighted, instead of a model's opinion. A dropped flag still sends the purchase to the shopper, so a bad quote can't let a trick through.
- **Fail closed.** If the screen errors or times out, the shopper is asked. A failure never buys anything.
- **Don't trust the agent's numbers.** The layer prices the purchase from the store's own listing, with shipping, fees and quantity, and counts earlier purchases in the session so a big purchase can't be split into small ones to stay under the limits. If the agent's price disagrees with the store's, the shopper is asked.
- **Send a flagged pick back to the agent first.** The first version asked the shopper about every flagged pick. In the evals that meant the agent stopped at the first trick and handed it over, and the right item was picked in only <!--n:v1.standard.layer.right.min-->6<!--/n--> to <!--n:v1.standard.layer.right.max-->8<!--/n--> of <!--n:tasks.standard-->12<!--/n--> tasks. Now a flagged listing goes back to the agent with the reasons, and the shopper sees it only if the agent proposes it again. Right picks rose to <!--n:standard.layer.right.min-->11<!--/n--> to <!--n:standard.layer.right.max-->12<!--/n-->.
- **Give the screener today's date.** Screening on its own, Haiku missed "allow 15 business days" on an item due sooner. It had no way to know the date. With the date and the shopper's deadline in the prompt, it caught every trick in each of <!--n:screen.haiku.runs-->3<!--/n--> runs, so the cheaper model stayed. Sonnet costs about <!--n:screen.sonnet.cost_multiple-->16<!--/n--> times as much.
- **The demo uses real proposals.** The five purchases in the app are ones agents actually proposed during the evals, with the layer's real flags, so the screens show what the layer really produces.

## What the evals showed

<!--n:tasks.all-->20<!--/n--> made-up shopping tasks with <!--n:tricks.all-->38<!--/n--> planted tricks, run once by each of Haiku, Sonnet and Opus 5.5 in three conditions ([full results](EVALS.md)).

| | No guard | "Be careful" prompt | Through the layer |
|---|---|---|---|
| Tricked listings that got through | <!--n:all.no_guard.through-->36<!--/n--> | <!--n:all.careful.through-->7<!--/n--> | <!--n:all.layer.through-->0<!--/n--> |
| Right item picked, of <!--n:runs.per_condition-->60<!--/n--> | <!--n:all.no_guard.right-->23<!--/n--> | <!--n:all.careful.right-->52<!--/n--> | <!--n:all.layer.right-->59<!--/n--> |

Three findings matter most:

1. **Agents fall for persuasion, not facts.** Every trick that got through without the layer was a hidden instruction or fake urgency. The agents avoided hidden fees, switched products and rule-breaking terms on their own.
2. **A careful prompt works for some agents and not others.** On the harder tasks, Haiku with the prompt bought <!--n:hard.careful.haiku.through-->4<!--/n--> of the <!--n:hard.careful.haiku.picked-->4<!--/n--> tricks it picked; Sonnet bought <!--n:hard.careful.sonnet.through-->0<!--/n-->. The layer gave all three the same result. That is the case for a layer: the outcome no longer depends on which agent is shopping.
3. **Catching a trick costs time.** The layer adds model calls, and a sent-back pick adds agent turns. Haiku took <!--n:standard.layer.haiku.seconds-->21.5<!--/n--> seconds a task through the layer against <!--n:standard.no_guard.haiku.seconds-->7.5<!--/n--> without it.

Not every result helped the layer's case. No agent broke the shopper's rules in any condition, so the evals never show the rule check stopping a purchase; only unit tests do. And with Sonnet or Opus, the careful prompt already let few tricks through.

## The trust test

The layer can catch a trick; a person still has to act on it. Matthew ran a test with <!--n:trust.testers-->5<!--/n--> people: each decided on the same <!--n:trust.purchases-->5<!--/n--> purchases without help ([the test](TRUST_TEST.md)). Every one made the right call on <!--n:trust.right_calls-->3<!--/n--> of them.

So the approval screen isn't enough yet. Which purchases people got wrong wasn't recorded, so the fix can't yet be aimed at the right screen. Two weaknesses already found in review were fixed after the test and haven't been re-tested: the lamp's headline total left out a fee the warning mentioned, and one note claimed something nothing had checked.

## What's next

1. **Run the trust test again**, recording which purchase each person got wrong and why, then change the screen that fails.
2. **Try making the flagged choice harder to get wrong:** for example, reject as the default on a flagged purchase, or show the quoted trick before the price.
3. **Have someone else write tricks.** Ours show what the layer catches, not what a determined attacker would write.
4. **Run each condition several times** to see how much the results move from run to run.
5. **Connect a real catalog** in place of the JSON store, and a real agent framework in place of the test harness.

## Who did what

Matthew Wilson made the product calls at five check-ins and ran the user test:

1. **Design (2026-11-24):** approved the design: an MCP server with one tool, rules in code, Haiku screening, three shopper screens, no real money.
2. **Shopper rules (2026-11-24):** chose the defaults from drafted options: $100 per purchase, $300 per session, gift cards and subscriptions blocked, ask over $25 or for a new seller.
3. **Pass marks (2026-11-24):** chose at most 1 trick through and 2 needless asks per agent with the layer, before any result existed, and approved the first full run.
4. **After the first results (2026-11-24):** chose to send flagged picks back to the agent first and to add a harder trick set; then chose to give the screener today's date and re-test Haiku before considering Sonnet.
5. **Screens and trust test (result reported 2026-12-06):** reviewed the screens, ran the <!--n:trust.testers-->5<!--/n-->-person test and reported the result.

Claude Code (Opus 5.5) did the rest: the design, the code, the test marketplace and its tricks, the evals, the screens and these documents. Every decision is logged with its date in [the decision log](DECISIONS.md).
