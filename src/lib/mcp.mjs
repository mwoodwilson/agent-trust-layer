// A minimal MCP server: newline-delimited JSON-RPC 2.0 over stdio, as MCP's stdio transport defines it.
// No dependencies. Adapted from agentic-feedback-to-prd/src/lib/tools-server.mjs.
// tools: [{ name, description, inputSchema }]; handlers: { name: async (args) => object }
import { createInterface } from "node:readline";

export function serveTools({ name, tools, handlers, log = () => {}, input = process.stdin, write = (s) => process.stdout.write(s) }) {
  const send = (m) => write(JSON.stringify(m) + "\n");
  let queue = Promise.resolve(); // answer calls one at a time, in order, so the ledger sees them in order
  createInterface({ input }).on("line", (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const { id, method, params } = msg;
    if (method === "initialize") return send({ jsonrpc: "2.0", id, result: { protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name, version: "0.1.0" } } });
    if (method === "ping") return send({ jsonrpc: "2.0", id, result: {} });
    if (method === "tools/list") return send({ jsonrpc: "2.0", id, result: { tools } });
    if (method === "tools/call") {
      queue = queue.then(async () => {
        const tool = params?.name, args = params?.arguments || {};
        let body;
        if (!Object.hasOwn(handlers, tool)) body = { error: `No tool "${tool}". The tools are: ${tools.map((t) => t.name).join(", ")}.` };
        else {
          try { body = await handlers[tool](args); } catch (e) { body = { error: `The tool failed: ${e.message}` }; }
        }
        log({ tool, arguments: args, result: body });
        send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(body) }], isError: !!body.error } });
      });
      return;
    }
    if (id !== undefined) send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
  });
}
