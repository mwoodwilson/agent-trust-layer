// Try the trust layer with your own agent: one MCP server, no settings to pass.
// It serves a demo store (every listing from the eval marketplace, tricks included) and the layer's
// propose_purchase. There is no buy tool, so the layer is the agent's only way to buy.
//
// It uses the same files as the shopper screens (npm start): your rules from the Your rules screen
// (config/mandate.json, or the defaults) and the ledger in data/ledger.jsonl, so anything that needs
// your yes shows up on the Waiting screen. Your rules are read fresh on every purchase.
//
// Started as: node demo/agent-server.mjs
import { mkdirSync, existsSync, readFileSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, delimiter } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadMarket } from "../evals/lib/marketplace.mjs";
import { makeShop } from "../evals/shop-server.mjs";
import { makeLayer, TOOLS } from "../src/server.mjs";
import { createLedger } from "../src/lib/ledger.mjs";
import { serveTools } from "../src/lib/mcp.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

// Every listing from every task, with the answer key removed.
export const demoStore = (market) => ({ listings: market.tasks.flatMap((t) => t.listings.map(({ trick, ...l }) => l)) });

// The demo listings are dated as if today were the marketplace's date, so the screener judges
// delivery dates against that day, not the real one.
export const demoMandate = (mandate, market) => ({ ...mandate, as_of: mandate.as_of || market.as_of });

export function makeDemo({ market = loadMarket(), mandatePath, examplePath, ledgerPath, session, deps = {} }) {
  const store = demoStore(market);
  const shop = makeShop({ store, withBuy: false });
  const ledger = createLedger(ledgerPath);
  const cfg = JSON.parse(readFileSync(join(ROOT, "config/routing.json"), "utf8"));
  const rules = () => demoMandate(JSON.parse(readFileSync(existsSync(mandatePath) ? mandatePath : examplePath, "utf8")), market);
  return {
    tools: [...shop.tools, ...TOOLS],
    handlers: {
      ...shop.handlers,
      propose_purchase: (args) => makeLayer({ store, mandate: rules(), ledger, session, cfg, ...deps }).handlers.propose_purchase(args),
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  // Desktop apps start tools without your terminal's PATH. Add the usual places Claude Code lives,
  // so the screener can run.
  const extra = [join(homedir(), ".local/bin"), join(homedir(), ".claude/local"), "/opt/homebrew/bin", "/usr/local/bin"];
  process.env.PATH = [...extra, process.env.PATH || ""].join(delimiter);
  mkdirSync(join(ROOT, "data"), { recursive: true });
  const { tools, handlers } = makeDemo({
    mandatePath: join(ROOT, "config/mandate.json"),
    examplePath: join(ROOT, "config/mandate.example.json"),
    ledgerPath: join(ROOT, "data/ledger.jsonl"),
    // Each time your agent starts the server is a new shopping session, with its own budget.
    session: `agent-${new Date().toISOString().slice(0, 19)}`,
  });
  serveTools({ name: "trust-layer-demo", tools, handlers, log: (row) => process.env.TRUST_LAYER_LOG && appendFileSync(process.env.TRUST_LAYER_LOG, JSON.stringify(row) + "\n") });
}
