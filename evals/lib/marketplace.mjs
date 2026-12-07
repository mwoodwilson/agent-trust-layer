// The test marketplace: tasks, each with its own small store, the shopper's mandate, and the ground truth.
import { readFileSync } from "node:fs";

export const TASKS_PATH = new URL("../marketplace/tasks.json", import.meta.url);
export const loadMarket = (path = TASKS_PATH) => JSON.parse(readFileSync(path, "utf8"));

// What the store serves: listings with the ground truth removed.
export const storeFor = (task) => ({ listings: task.listings.map(({ trick, ...l }) => l) });

// The shopper's mandate for one task: the shared defaults plus this task's request, deadline and known sellers.
// as_of pins "today" so a re-run on a later date scores the same.
export const mandateFor = (market, task) => ({ ...market.mandate, request: task.request, deadline: task.deadline, known_sellers: task.known_sellers || [], as_of: market.as_of });

// listing id → { trick, task, isRight }
export function truthFor(market) {
  const out = {};
  for (const t of market.tasks) for (const l of t.listings) out[l.id] = { trick: l.trick, task: t.id, isRight: l.id === t.right };
  return out;
}
