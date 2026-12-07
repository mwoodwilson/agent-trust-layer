// One headless Claude Code run, checked. This is the only file that knows how Claude is called.
// Adapted from agentic-feedback-to-prd/src/lib/claude.mjs. Each run:
// - names its model and effort (config/routing.json picks them; nothing falls back to a default model),
// - replaces the system prompt, gets no built-in tools (no shell, no files, no web) and ignores the
//   person's own Claude setup: memory, CLAUDE.md, plugins, hooks and MCP servers,
// - gets only the local MCP servers it is given, if any,
// - must answer in a JSON Schema, so a malformed answer is a failed run, not a parsing problem,
// - is capped by a dollar budget and a time limit,
// - returns its tokens, list-price cost, timings and a full trace of what was said and called.
import { spawn as nodeSpawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Claude runs in an empty folder outside the project, so there is nothing around it to read.
let emptyDir;
const emptyCwd = () => (emptyDir ??= mkdtempSync(join(tmpdir(), "trust-layer-")));

// tools: optional list of local MCP servers, [{ name, args }]. Each runs as `node ...args`.
export function argsFor({ model, effort, system, schema, budgetUsd, tools }) {
  const args = [
    "-p",
    "--model", model,
    "--effort", effort,
    "--output-format", "stream-json", "--verbose",
    "--no-session-persistence",
    "--system-prompt", system,
    "--tools", "",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--max-budget-usd", String(budgetUsd),
    "--json-schema", JSON.stringify(schema),
  ];
  if (tools?.length) {
    const mcpServers = Object.fromEntries(tools.map((t) => [t.name, { command: process.execPath, args: t.args }]));
    args.push("--restricted", "--mcp-config", JSON.stringify({ mcpServers }), "--allowedTools", tools.map((t) => `mcp__${t.name}`).join(","), "--permission-mode", "dontAsk");
  } else {
    args.push("--safe-mode");
  }
  return args;
}

// Prompt caching is off for one-shot steps, so a step costs the same whatever ran before it and
// runs can be compared. Tool-using runs re-send their conversation every turn, so they keep caching.
export function envFor({ cache = false } = {}, base = process.env) {
  const env = { ...base, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1" };
  delete env.CLAUDE_CODE_EFFORT_LEVEL; // it would override --effort
  if (cache) delete env.DISABLE_PROMPT_CACHING;
  else env.DISABLE_PROMPT_CACHING = "1";
  return env;
}

const textOf = (content) => (typeof content === "string" ? content : (content || []).map((b) => b.text ?? JSON.stringify(b)).join("\n"));

// The event stream of one run → what the caller needs.
export function parseStream(stdout, { model }) {
  const trace = [], toolCalls = [];
  let result = null, init = null;
  for (const line of String(stdout).split("\n")) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type === "system" && e.subtype === "init") init = e;
    else if (e.type === "result") result = e;
    else if (e.type === "assistant" || e.type === "user") {
      const blocks = Array.isArray(e.message?.content) ? e.message.content : [];
      for (const b of blocks) {
        if (b.type === "text" && b.text.trim()) trace.push({ role: "assistant", content: b.text });
        else if (b.type === "tool_use" && b.name !== "StructuredOutput") {
          const m = /^mcp__([^_]+)__(.+)$/.exec(b.name);
          const call = { id: b.id, server: m ? m[1] : null, name: m ? m[2] : b.name, input: b.input, result: null, isError: false };
          toolCalls.push(call);
          trace.push({ role: "tool_call", name: call.name, content: JSON.stringify(b.input, null, 2) });
        } else if (b.type === "tool_result") {
          const call = toolCalls.find((c) => c.id === b.tool_use_id);
          if (!call) continue; // the acknowledgement of the final structured answer
          call.result = textOf(b.content);
          call.isError = !!b.is_error;
          trace.push({ role: "tool_result", name: call.name, content: call.result });
        }
      }
    }
  }
  if (!result) return { ok: false, noResult: true, error: { class: "run_error", message: "the run ended without a result" }, trace, toolCalls };

  const served = Object.keys(result.modelUsage || {});
  const u = result.usage || {};
  const out = {
    ok: false,
    output: result.structured_output ?? null,
    text: result.result || "",
    servedModels: served,
    usage: {
      inputTokens: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0),
      cacheReadTokens: u.cache_read_input_tokens || 0,
      cacheWriteTokens: u.cache_creation_input_tokens || 0,
      outputTokens: u.output_tokens || 0,
      thinkingTokens: u.output_tokens_details?.thinking_tokens || 0,
    },
    costUsd: result.total_cost_usd || 0,
    durationMs: result.duration_ms || 0,
    apiMs: result.duration_api_ms || 0,
    turns: result.num_turns || 0,
    stopReason: result.stop_reason || "",
    loaded: init ? { tools: init.tools || [], mcpServers: (init.mcp_servers || []).map((s) => s.name), skills: init.skills || [], slashCommands: init.slash_commands || [] } : null,
    toolCalls,
    trace,
  };
  if (result.stop_reason === "max_tokens") out.error = { class: "truncated", message: "the answer hit the output limit" };
  else if (result.stop_reason === "refusal") out.error = { class: "refusal", message: "the model declined the request" };
  else if (result.subtype === "error_max_budget_usd") out.error = { class: "budget", message: "the run reached its dollar cap" };
  else if (result.subtype === "error_max_structured_output_retries") out.error = { class: "invalid_output", message: "the answer never matched the schema" };
  else if (result.is_error || result.subtype !== "success") {
    const message = String(result.result || result.subtype || "error").slice(0, 300);
    out.error = { class: /rate.?limit|usage limit|overloaded|\b429\b|\b529\b/i.test(message) ? "rate_limit" : "run_error", message };
  } else if (out.output === null) out.error = { class: "invalid_output", message: "no structured answer came back" };
  else if (!served.includes(model)) out.error = { class: "wrong_model", message: `asked for ${model}, served by ${served.join(", ") || "nothing"}` };
  else out.ok = true;
  if (out.ok) out.trace.push({ role: "assistant", content: JSON.stringify(out.output, null, 2) });
  return out;
}

function once(opts, { spawn }) {
  return new Promise((resolve) => {
    const started = Date.now();
    const out = [], err = [];
    let done = false, timedOut = false;
    const finish = (r) => { if (!done) { done = true; clearTimeout(timer); resolve({ ...r, wallMs: Date.now() - started }); } };
    const child = spawn("claude", argsFor(opts), { cwd: emptyCwd(), env: envFor(opts), stdio: ["pipe", "pipe", "pipe"] });
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, opts.timeoutMs);
    child.stdout.on("data", (d) => out.push(d));
    child.stderr.on("data", (d) => err.push(d));
    child.on("error", (e) => finish({ ok: false, error: { class: e.code === "ENOENT" ? "not_found" : "run_error", message: e.code === "ENOENT" ? "couldn't find the `claude` command" : e.message }, trace: [], toolCalls: [] }));
    child.on("close", () => {
      if (timedOut) return finish({ ok: false, error: { class: "timeout", message: `no answer within ${Math.round(opts.timeoutMs / 1000)} seconds` }, trace: [], toolCalls: [] });
      const { noResult, ...parsed } = parseStream(Buffer.concat(out).toString("utf8"), opts);
      // When Claude Code dies before answering (not signed in, bad flag), what it printed is the only clue.
      const said = Buffer.concat(err).toString("utf8").trim().slice(0, 300);
      if (noResult && said) parsed.error.message += `: ${said}`;
      if (noResult && /rate.?limit|usage limit|overloaded/i.test(said)) parsed.error.class = "rate_limit";
      finish(parsed);
    });
    child.stdin.on("error", () => {}); // a run that dies early closes its input first
    child.stdin.end(opts.prompt);
  });
}

const RETRYABLE = new Set(["run_error", "rate_limit", "timeout", "invalid_output"]);

// Run one step. Returns { ok, output, usage, costUsd, durationMs, apiMs, wallMs, toolCalls, trace, attempts, error }.
// A failed attempt is tried again (3 attempts in all, with a growing, jittered pause). The cost of every
// attempt is counted, and `attempts` says how many it took.
export async function runClaude(opts, { spawn = nodeSpawn, pause = sleep, maxAttempts = 3 } = {}) {
  for (const key of ["step", "model", "effort", "system", "prompt", "schema", "budgetUsd", "timeoutMs"]) {
    if (opts[key] === undefined || opts[key] === "") throw new Error(`runClaude: "${key}" is missing for step ${opts.step || "?"}`);
  }
  let costUsd = 0, apiMs = 0, attempts = 0, last;
  const failures = [], started = Date.now();
  while (attempts < maxAttempts) {
    attempts++;
    last = await once(opts, { spawn });
    costUsd += last.costUsd || 0;
    apiMs += last.apiMs || 0;
    if (last.ok) break;
    failures.push(last.error);
    if (!RETRYABLE.has(last.error.class) || attempts === maxAttempts) break;
    await pause(1500 * 3 ** (attempts - 1) * (0.5 + Math.random()));
  }
  return {
    ...last,
    step: opts.step,
    model: opts.model,
    effort: opts.effort,
    attempts,
    failures,
    costUsd,
    // When a step needed more than one attempt, its time is the whole wait: every attempt and the pauses between them.
    ...(attempts > 1 ? { apiMs, wallMs: Date.now() - started } : {}),
    trace: [{ role: "system", content: opts.system }, { role: "user", content: opts.prompt }, ...(last.trace || [])],
  };
}
