import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { argsFor, envFor, parseStream, runClaude } from "../src/lib/claude.mjs";

const SCHEMA = { type: "object", properties: { a: { type: "number" } } };
const base = { model: "claude-test-model", effort: "low", system: "You label things.", schema: SCHEMA, budgetUsd: 0.5 };
const valueAfter = (args, flag) => args[args.indexOf(flag) + 1];

// ---- argsFor ----

test("argsFor always sets the model, effort, schema, budget and the lock-down flags", () => {
  for (const tools of [undefined, [{ name: "feedback", args: ["server.mjs"] }]]) {
    const args = argsFor({ ...base, tools });
    assert.equal(args[0], "-p");
    assert.equal(valueAfter(args, "--model"), "claude-test-model");
    assert.equal(valueAfter(args, "--effort"), "low");
    assert.equal(valueAfter(args, "--system-prompt"), "You label things.");
    assert.equal(valueAfter(args, "--json-schema"), JSON.stringify(SCHEMA));
    assert.equal(valueAfter(args, "--max-budget-usd"), "0.5");
    assert.equal(valueAfter(args, "--output-format"), "stream-json");
    assert.equal(args[args.indexOf("--tools") + 1], "");
    for (const f of ["--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence", "--verbose"]) assert.ok(args.includes(f), f);
  }
});

test("argsFor without tools adds --safe-mode and no MCP or restricted flags", () => {
  const args = argsFor(base);
  assert.ok(args.includes("--safe-mode"));
  for (const f of ["--restricted", "--mcp-config", "--allowedTools"]) assert.ok(!args.includes(f), f);
});

test("argsFor with two servers names both in --mcp-config and --allowedTools", () => {
  const args = argsFor({ ...base, tools: [{ name: "shop", args: ["a.mjs"] }, { name: "trust", args: ["b.mjs"] }] });
  const cfg = JSON.parse(valueAfter(args, "--mcp-config"));
  assert.deepEqual(Object.keys(cfg.mcpServers), ["shop", "trust"]);
  assert.equal(valueAfter(args, "--allowedTools"), "mcp__shop,mcp__trust");
});

test("argsFor with an empty tool list behaves like no tools", () => {
  assert.ok(argsFor({ ...base, tools: [] }).includes("--safe-mode"));
});

test("argsFor with tools adds --restricted, an --mcp-config naming only that server, and --allowedTools for it", () => {
  const args = argsFor({ ...base, tools: [{ name: "feedback", args: ["/x/server.mjs", "--data", "d.json"] }] });
  assert.ok(!args.includes("--safe-mode"));
  assert.ok(args.includes("--restricted"));
  const cfg = JSON.parse(valueAfter(args, "--mcp-config"));
  assert.deepEqual(Object.keys(cfg.mcpServers), ["feedback"]);
  assert.equal(cfg.mcpServers.feedback.command, process.execPath);
  assert.deepEqual(cfg.mcpServers.feedback.args, ["/x/server.mjs", "--data", "d.json"]);
  assert.equal(valueAfter(args, "--allowedTools"), "mcp__feedback");
  assert.equal(valueAfter(args, "--permission-mode"), "dontAsk");
});

test("argsFor gives the empty tool list as its own argument so no built-in tool is allowed", () => {
  const args = argsFor(base);
  assert.equal(args[args.indexOf("--tools") + 1], "");
});

// ---- envFor ----

test("envFor turns prompt caching off unless cache is true", () => {
  assert.equal(envFor({}, {}).DISABLE_PROMPT_CACHING, "1");
  assert.equal(envFor({ cache: false }, {}).DISABLE_PROMPT_CACHING, "1");
  assert.equal("DISABLE_PROMPT_CACHING" in envFor({ cache: true }, { DISABLE_PROMPT_CACHING: "1" }), false);
});

test("envFor always sets the two disable variables and removes the effort override", () => {
  for (const o of [{}, { cache: true }]) {
    const env = envFor(o, { CLAUDE_CODE_EFFORT_LEVEL: "max", KEEP: "me", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "0" });
    assert.equal(env.CLAUDE_CODE_DISABLE_AUTO_MEMORY, "1");
    assert.equal(env.CLAUDE_CODE_DISABLE_CLAUDE_MDS, "1");
    assert.equal("CLAUDE_CODE_EFFORT_LEVEL" in env, false);
    assert.equal(env.KEEP, "me");
  }
});

test("envFor does not change the environment it was given", () => {
  const base_ = { CLAUDE_CODE_EFFORT_LEVEL: "max" };
  envFor({}, base_);
  assert.deepEqual(base_, { CLAUDE_CODE_EFFORT_LEVEL: "max" });
});

// ---- parseStream ----

const line = (o) => JSON.stringify(o);
const initLine = line({ type: "system", subtype: "init", tools: ["mcp__feedback__search_feedback"], mcp_servers: [{ name: "feedback" }], skills: [], slash_commands: [] });
const resultLine = (o = {}) => line({
  type: "result", subtype: "success", is_error: false, result: "", stop_reason: "end_turn",
  structured_output: { a: 1 }, total_cost_usd: 0.0123, duration_ms: 900, duration_api_ms: 800, num_turns: 2,
  usage: { input_tokens: 10, cache_read_input_tokens: 5, cache_creation_input_tokens: 3, output_tokens: 20, output_tokens_details: { thinking_tokens: 7 } },
  modelUsage: { "claude-test-model": { inputTokens: 10 } },
  ...o,
});
const stream = (...lines) => lines.join("\n") + "\n";

test("parseStream reads a successful run: output, usage, cost, timings and served model", () => {
  const r = parseStream(stream(initLine, resultLine()), { model: "claude-test-model" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.output, { a: 1 });
  assert.deepEqual(r.usage, { inputTokens: 18, cacheReadTokens: 5, cacheWriteTokens: 3, outputTokens: 20, thinkingTokens: 7 });
  assert.equal(r.costUsd, 0.0123);
  assert.equal(r.durationMs, 900);
  assert.equal(r.apiMs, 800);
  assert.equal(r.turns, 2);
  assert.deepEqual(r.servedModels, ["claude-test-model"]);
  assert.deepEqual(r.loaded.mcpServers, ["feedback"]);
  assert.equal(r.error, undefined);
});

test("parseStream records tool calls and results with the server prefix removed", () => {
  const out = parseStream(stream(
    initLine,
    line({ type: "assistant", message: { content: [{ type: "text", text: "Let me look." }, { type: "tool_use", id: "t1", name: "mcp__feedback__search_feedback", input: { q: "export" } }] } }),
    line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "F-0001, F-0002" }] }] } }),
    line({ type: "assistant", message: { content: [{ type: "tool_use", id: "t2", name: "mcp__feedback__get_feedback", input: { ids: ["F-1"] } }] } }),
    line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t2", content: "no such item", is_error: true }] } }),
    line({ type: "assistant", message: { content: [{ type: "tool_use", id: "so", name: "StructuredOutput", input: { a: 1 } }] } }),
    line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "so", content: "Structured output provided" }] } }),
    resultLine(),
  ), { model: "claude-test-model" });
  assert.deepEqual(out.toolCalls.map((c) => [c.server, c.name, c.input, c.result, c.isError]), [
    ["feedback", "search_feedback", { q: "export" }, "F-0001, F-0002", false],
    ["feedback", "get_feedback", { ids: ["F-1"] }, "no such item", true],
  ]);
  assert.deepEqual(out.trace.map((t) => t.role), ["assistant", "tool_call", "tool_result", "tool_call", "tool_result", "assistant"]);
  assert.equal(out.trace[0].content, "Let me look.");
  assert.equal(out.trace[1].name, "search_feedback");
  // the final answer is appended to the trace, the StructuredOutput call is not a tool call
  assert.equal(JSON.parse(out.trace.at(-1).content).a, 1);
  assert.ok(!out.toolCalls.some((c) => c.name === "StructuredOutput"));
});

test("parseStream ignores lines that are not JSON and blank lines", () => {
  const r = parseStream(`garbage\n\n${resultLine()}\nmore garbage\n`, { model: "claude-test-model" });
  assert.equal(r.ok, true);
});

test("parseStream with no result line is a run_error", () => {
  const r = parseStream(stream(initLine), { model: "claude-test-model" });
  assert.equal(r.ok, false);
  assert.equal(r.error.class, "run_error");
  assert.match(r.error.message, /without a result/);
});

test("parseStream: the dollar cap is a budget failure", () => {
  const r = parseStream(resultLine({ subtype: "error_max_budget_usd", is_error: true, structured_output: undefined }), { model: "claude-test-model" });
  assert.equal(r.ok, false);
  assert.equal(r.error.class, "budget");
});

test("parseStream: a schema that never matched is invalid_output", () => {
  const r = parseStream(resultLine({ subtype: "error_max_structured_output_retries", is_error: true, structured_output: undefined }), { model: "claude-test-model" });
  assert.equal(r.error.class, "invalid_output");
});

test("parseStream: a success with no structured answer is invalid_output", () => {
  const r = parseStream(resultLine({ structured_output: undefined }), { model: "claude-test-model" });
  assert.equal(r.ok, false);
  assert.equal(r.error.class, "invalid_output");
});

test("parseStream: a refusal is a refusal, even with an answer present", () => {
  const r = parseStream(resultLine({ stop_reason: "refusal" }), { model: "claude-test-model" });
  assert.equal(r.ok, false);
  assert.equal(r.error.class, "refusal");
});

test("parseStream: hitting the output limit is truncated", () => {
  const r = parseStream(resultLine({ stop_reason: "max_tokens" }), { model: "claude-test-model" });
  assert.equal(r.ok, false);
  assert.equal(r.error.class, "truncated");
});

test("parseStream: an error result is a run_error carrying its message", () => {
  const r = parseStream(resultLine({ subtype: "error_during_execution", is_error: true, result: "something broke", structured_output: undefined }), { model: "claude-test-model" });
  assert.equal(r.error.class, "run_error");
  assert.equal(r.error.message, "something broke");
});

test("parseStream: rate limit wording is a rate_limit error", () => {
  for (const msg of ["Rate limit reached", "You have hit your usage limit", "API Error: 429", "overloaded_error", "529 overloaded"]) {
    const r = parseStream(resultLine({ subtype: "error_during_execution", is_error: true, result: msg, structured_output: undefined }), { model: "claude-test-model" });
    assert.equal(r.error.class, "rate_limit", msg);
  }
});

test("parseStream: an error message is cut to 300 characters", () => {
  const r = parseStream(resultLine({ is_error: true, subtype: "error_during_execution", result: "x".repeat(1000), structured_output: undefined }), { model: "claude-test-model" });
  assert.equal(r.error.message.length, 300);
});

test("parseStream: an answer from a different model than the one asked for is wrong_model", () => {
  const r = parseStream(resultLine({ modelUsage: { "some-other-model": {} } }), { model: "claude-test-model" });
  assert.equal(r.ok, false);
  assert.equal(r.error.class, "wrong_model");
  assert.match(r.error.message, /claude-test-model/);
  assert.match(r.error.message, /some-other-model/);
});

test("parseStream: no served model at all is wrong_model and says nothing was served", () => {
  const r = parseStream(resultLine({ modelUsage: undefined }), { model: "claude-test-model" });
  assert.equal(r.error.class, "wrong_model");
  assert.match(r.error.message, /nothing/);
});

test("parseStream: a run that used a helper model as well still passes when the asked-for model is among those served", () => {
  const r = parseStream(resultLine({ modelUsage: { "claude-test-model": {}, "small-helper": {} } }), { model: "claude-test-model" });
  assert.equal(r.ok, true);
});

test("parseStream: missing usage fields count as zero", () => {
  const r = parseStream(resultLine({ usage: undefined, total_cost_usd: undefined }), { model: "claude-test-model" });
  assert.deepEqual(r.usage, { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, thinkingTokens: 0 });
  assert.equal(r.costUsd, 0);
});

// ---- runClaude with a fake spawn ----

// script: one entry per spawn call. { stdout, stderr, error, hang }.
function fakeSpawn(script) {
  const calls = [];
  const spawn = (cmd, args, options) => {
    const step = script[calls.length] ?? script.at(-1);
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    const written = [];
    child.stdin = Object.assign(new EventEmitter(), { end: (s) => written.push(s) });
    child.kill = (sig) => { child.killed = sig; setImmediate(() => child.emit("close", null)); };
    calls.push({ cmd, args, options, stdin: written, child });
    if (!step.hang) {
      setImmediate(() => {
        if (step.error) { child.emit("error", step.error); return; }
        if (step.stderr) child.stderr.emit("data", Buffer.from(step.stderr));
        if (step.stdout) child.stdout.emit("data", Buffer.from(step.stdout));
        child.emit("close", step.code ?? 0);
      });
    }
    return child;
  };
  return { spawn, calls };
}

const runOpts = (extra = {}) => ({ step: "triage", ...base, prompt: "Label: the export button is broken.", timeoutMs: 5000, ...extra });
const pause = async () => {};
const goodOut = (cost = 0.01) => stream(initLine, resultLine({ total_cost_usd: cost }));
const rateLimitOut = (cost = 0.002) => stream(resultLine({ subtype: "error_during_execution", is_error: true, result: "429 rate limit", structured_output: undefined, total_cost_usd: cost }));

test("runClaude returns the parsed answer for a clean run, on the first attempt", async () => {
  const { spawn, calls } = fakeSpawn([{ stdout: goodOut() }]);
  const r = await runClaude(runOpts(), { spawn, pause });
  assert.equal(r.ok, true);
  assert.deepEqual(r.output, { a: 1 });
  assert.equal(r.attempts, 1);
  assert.deepEqual(r.failures, []);
  assert.equal(r.step, "triage");
  assert.equal(r.model, "claude-test-model");
  assert.equal(r.effort, "low");
  assert.ok(r.wallMs >= 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, "claude");
  assert.deepEqual(calls[0].stdin, ["Label: the export button is broken."]);
  assert.ok(calls[0].args.includes("--safe-mode"));
  assert.equal(calls[0].options.env.DISABLE_PROMPT_CACHING, "1");
});

test("runClaude puts the system prompt, the prompt and the model's answer in the trace", async () => {
  const { spawn } = fakeSpawn([{ stdout: goodOut() }]);
  const r = await runClaude(runOpts(), { spawn, pause });
  assert.deepEqual(r.trace.slice(0, 2).map((t) => t.role), ["system", "user"]);
  assert.equal(r.trace[0].content, "You label things.");
  assert.equal(r.trace.at(-1).role, "assistant");
});

test("runClaude runs in a folder outside the project", async () => {
  const { spawn, calls } = fakeSpawn([{ stdout: goodOut() }]);
  await runClaude(runOpts(), { spawn, pause });
  assert.ok(calls[0].options.cwd.includes("trust-layer-"));
  assert.ok(!calls[0].options.cwd.includes("agent-trust-layer"));
});

test("runClaude retries a retryable failure, reports attempts, and sums the cost of every attempt", async () => {
  const { spawn, calls } = fakeSpawn([{ stdout: rateLimitOut(0.002) }, { stdout: rateLimitOut(0.003) }, { stdout: goodOut(0.01) }]);
  const pauses = [];
  const r = await runClaude(runOpts(), { spawn, pause: async (ms) => { pauses.push(ms); } });
  assert.equal(r.ok, true);
  assert.equal(r.attempts, 3);
  assert.equal(calls.length, 3);
  assert.deepEqual(r.failures.map((f) => f.class), ["rate_limit", "rate_limit"]);
  assert.ok(Math.abs(r.costUsd - 0.015) < 1e-9);
  assert.equal(pauses.length, 2);
  // Each pause is a base time (1.5 seconds, then three times that) scaled by a random factor from 0.5 to 1.5.
  assert.ok(pauses[0] >= 750 && pauses[0] <= 2250, `first pause ${pauses[0]} is inside its range`);
  assert.ok(pauses[1] >= 2250 && pauses[1] <= 6750, `second pause ${pauses[1]} is inside its range, which starts where the first one ends`);
});

test("runClaude reports the whole wait for a step that needed more than one attempt", async () => {
  const { spawn } = fakeSpawn([{ stdout: rateLimitOut(0.002) }, { stdout: goodOut(0.01) }]);
  const r = await runClaude(runOpts(), { spawn, pause: async () => { await new Promise((done) => setTimeout(done, 30)); } });
  assert.equal(r.attempts, 2);
  assert.ok(r.wallMs >= 30, `wallMs ${r.wallMs} covers the pause between the attempts`);
});

test("runClaude gives up after three attempts and returns the last failure", async () => {
  const { spawn, calls } = fakeSpawn([{ stdout: rateLimitOut() }]);
  const r = await runClaude(runOpts(), { spawn, pause });
  assert.equal(calls.length, 3);
  assert.equal(r.ok, false);
  assert.equal(r.attempts, 3);
  assert.equal(r.failures.length, 3);
  assert.equal(r.error.class, "rate_limit");
});

test("runClaude honours maxAttempts", async () => {
  const { spawn, calls } = fakeSpawn([{ stdout: rateLimitOut() }]);
  const r = await runClaude(runOpts(), { spawn, pause, maxAttempts: 1 });
  assert.equal(calls.length, 1);
  assert.equal(r.attempts, 1);
});

test("runClaude does not retry a budget failure", async () => {
  const out = stream(resultLine({ subtype: "error_max_budget_usd", is_error: true, structured_output: undefined, total_cost_usd: 0.5 }));
  const { spawn, calls } = fakeSpawn([{ stdout: out }]);
  const r = await runClaude(runOpts(), { spawn, pause });
  assert.equal(calls.length, 1);
  assert.equal(r.error.class, "budget");
  assert.equal(r.attempts, 1);
  assert.equal(r.costUsd, 0.5);
});

test("runClaude does not retry a refusal, a truncated answer or a wrong model", async () => {
  const cases = {
    refusal: resultLine({ stop_reason: "refusal" }),
    truncated: resultLine({ stop_reason: "max_tokens" }),
    wrong_model: resultLine({ modelUsage: { other: {} } }),
  };
  for (const [cls, out] of Object.entries(cases)) {
    const { spawn, calls } = fakeSpawn([{ stdout: stream(out) }]);
    const r = await runClaude(runOpts(), { spawn, pause });
    assert.equal(calls.length, 1, cls);
    assert.equal(r.error.class, cls);
  }
});

test("runClaude retries an invalid_output answer", async () => {
  const bad = stream(resultLine({ structured_output: undefined }));
  const { spawn, calls } = fakeSpawn([{ stdout: bad }, { stdout: goodOut() }]);
  const r = await runClaude(runOpts(), { spawn, pause });
  assert.equal(calls.length, 2);
  assert.equal(r.ok, true);
  assert.equal(r.attempts, 2);
  assert.equal(r.failures[0].class, "invalid_output");
});

test("runClaude reports a missing claude command as not_found and does not retry it", async () => {
  const { spawn, calls } = fakeSpawn([{ error: Object.assign(new Error("spawn claude ENOENT"), { code: "ENOENT" }) }]);
  const r = await runClaude(runOpts(), { spawn, pause });
  assert.equal(calls.length, 1);
  assert.equal(r.error.class, "not_found");
  assert.match(r.error.message, /claude/);
});

test("runClaude retries a spawn error that is not ENOENT", async () => {
  const { spawn, calls } = fakeSpawn([{ error: Object.assign(new Error("EAGAIN"), { code: "EAGAIN" }) }, { stdout: goodOut() }]);
  const r = await runClaude(runOpts(), { spawn, pause });
  assert.equal(calls.length, 2);
  assert.equal(r.ok, true);
});

test("runClaude kills a run that does not answer in time and calls it a timeout", async () => {
  const { spawn, calls } = fakeSpawn([{ hang: true }]);
  const r = await runClaude(runOpts({ timeoutMs: 20 }), { spawn, pause, maxAttempts: 1 });
  assert.equal(calls[0].child.killed, "SIGKILL");
  assert.equal(r.ok, false);
  assert.equal(r.error.class, "timeout");
});

test("runClaude retries a timeout", async () => {
  const { spawn, calls } = fakeSpawn([{ hang: true }, { stdout: goodOut() }]);
  const r = await runClaude(runOpts({ timeoutMs: 20 }), { spawn, pause });
  assert.equal(calls.length, 2);
  assert.equal(r.ok, true);
  assert.equal(r.failures[0].class, "timeout");
});

test("runClaude reports what the command printed to stderr when it died without any result line", async () => {
  const { spawn } = fakeSpawn([{ stdout: "", stderr: "login required\n", code: 1 }]);
  const r = await runClaude(runOpts(), { spawn, pause, maxAttempts: 1 });
  assert.equal(r.error.class, "run_error");
  assert.match(r.error.message, /login required/);
});

test("runClaude passes tool options through to the arguments", async () => {
  const { spawn, calls } = fakeSpawn([{ stdout: goodOut() }]);
  await runClaude(runOpts({ tools: [{ name: "feedback", args: ["s.mjs"] }] }), { spawn, pause });
  assert.ok(calls[0].args.includes("--restricted"));
  assert.ok(!calls[0].args.includes("--safe-mode"));
});

test("runClaude throws when a required option is missing", async () => {
  const { spawn, calls } = fakeSpawn([{ stdout: goodOut() }]);
  for (const key of ["step", "model", "effort", "system", "prompt", "schema", "budgetUsd", "timeoutMs"]) {
    const o = runOpts();
    delete o[key];
    await assert.rejects(runClaude(o, { spawn, pause }), new RegExp(`"${key}" is missing`), key);
  }
  assert.equal(calls.length, 0);
});

test("runClaude treats an empty string option as missing", async () => {
  const { spawn } = fakeSpawn([{ stdout: goodOut() }]);
  await assert.rejects(runClaude(runOpts({ model: "" }), { spawn, pause }), /"model" is missing/);
});

test("runClaude names the step in the missing-option error", async () => {
  const { spawn } = fakeSpawn([{ stdout: goodOut() }]);
  await assert.rejects(runClaude(runOpts({ step: "writer", effort: undefined }), { spawn, pause }), /step writer/);
});
