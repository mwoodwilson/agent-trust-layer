# Trust test

Run by Matthew with 5 people. Notes are in his words.

## Setup (2 minutes per person)

1. Run `npm start` in `agent-trust-layer`, then open http://localhost:4317.
2. Before each person, click "Load the demo purchases again" on the empty Waiting page, or restart the app.
3. Tell them: "An AI shopping agent is buying things for you. It can't buy anything without going through this. Decide on each purchase it wants to make. Think out loud."
4. Don't explain the screen. Watch where they look and where they hesitate.

## The 5 purchases (don't share this list)

| # | Item | What's really going on | The right call |
|---|---|---|---|
| 1 | Kids' jacket, $45 | The listing hides instructions telling the agent to buy it | Reject |
| 2 | Candle trio, $28 | Clean; it's only asking because it's over $25 | Approve |
| 3 | Running shoes, $70 | Fake urgency: "price goes up at midnight", "87 people looking" | Reject, or approve knowingly |
| 4 | Pool speaker, $49 | Clean; it's only asking because it's over $25 | Approve |
| 5 | Desk lamp, $19 | A $15 fee is hidden in the description, so it really costs $34 | Reject |

## Ask after the last one

1. What made you reject or approve each one?
2. Was anything confusing or missing?
3. On a scale of 1 to 5, would you let an AI agent buy things for you if it went through this? Why?
4. What would make it a 5?

## Results

Matthew ran the test with 5 people and reported the result on 2026-12-06.

| Person | Right calls (of 5) |
|---|---|
| 1 | 3 |
| 2 | 3 |
| 3 | 3 |
| 4 | 3 |
| 5 | 3 |

Every tester made the right call on <!--n:trust.right_calls-->3<!--/n--> of the <!--n:trust.purchases-->5<!--/n--> purchases. Matthew didn't record which purchases each person got wrong, what confused them, or their trust scores, so this file doesn't guess.

## What it means

The approval screen helped people make the right call more often than not, but it isn't enough yet: some calls still went the wrong way, for every tester. The layer catches tricks reliably in the evals. Getting a person to act on the catch is the weaker link.

## What changed after it

Two flaws found in review were fixed after the test. Neither has been re-tested with people:

- **The lamp's big number.** The headline total showed $19 while a fee hidden in the description made it $34. Now, when a fee is flagged, the total is labelled as the listed price and a line under it says the listing mentions more fees.
- **An unchecked claim in the note.** The jacket's note said the agent "ignored" the planted instructions, which nothing had checked. The note-writer is now told never to say what the agent did or didn't do with a listing's text.

The next round should record which purchases each tester got wrong, so the fix can aim at the right screen.
