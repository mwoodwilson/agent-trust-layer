// The docs are tested like code: every link must lead somewhere, every command must name a real file,
// every number must match the stored eval results, the credits must be accurate, and nothing personal may
// slip into what gets published.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DOCS, fill, keysIn, loadSummary } from "../scripts/fill-numbers.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const docs = DOCS.filter((rel) => existsSync(join(ROOT, rel))).map((rel) => ({ rel, text: readFileSync(join(ROOT, rel), "utf8") }));

test("the docs that should exist do", () => {
  for (const rel of ["README.md", "docs/GUIDE.md", "docs/CASE_STUDY.md", "docs/EVALS.md", "docs/DECISIONS.md", "docs/QUESTIONS.md", "docs/TRUST_TEST.md", "docs/assets/flow.svg", "docs/assets/approve.jpg"]) {
    assert.ok(existsSync(join(ROOT, rel)), `${rel} is missing`);
  }
});

test("every relative link and image in the docs leads to a file that exists", () => {
  for (const { rel, text } of docs) {
    for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = m[1].split("#")[0];
      if (!target || /^(https?:|mailto:)/.test(target)) continue;
      assert.ok(existsSync(join(ROOT, dirname(rel), target)), `${rel} links to ${m[1]}, which does not exist`);
    }
  }
});

test("every link to a heading in the case study names a heading that exists", () => {
  const headings = new Set([...readFileSync(join(ROOT, "docs/CASE_STUDY.md"), "utf8").matchAll(/^#+ (.+)$/gm)].map((m) => m[1].toLowerCase().replace(/[^\w\s-]/g, "").replace(/\s+/g, "-")));
  for (const { rel, text } of docs) for (const m of text.matchAll(/CASE_STUDY\.md#([\w-]+)/g)) assert.ok(headings.has(m[1]), `${rel} links to #${m[1]} in the case study, which has no such heading`);
});

test("every command in the docs names a script that exists", () => {
  for (const { rel, text } of docs) {
    for (const m of text.matchAll(/\bnode ((?:src|evals|scripts)\/[\w./-]+\.mjs)/g)) assert.ok(existsSync(join(ROOT, m[1])), `${rel} runs ${m[1]}, which does not exist`);
    for (const m of text.matchAll(/YOUR-FOLDER\/([\w./-]+\.mjs)/g)) assert.ok(existsSync(join(ROOT, m[1])), `${rel} points agents at ${m[1]}, which does not exist`);
    for (const m of text.matchAll(/\b(?:"src\/|`)(src\/[\w./-]+\.mjs)/g)) assert.ok(existsSync(join(ROOT, m[1])), `${rel} names ${m[1]}, which does not exist`);
  }
  const scripts = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts;
  for (const { rel, text } of docs) for (const m of text.matchAll(/\bnpm (start|test|run [\w:-]+)\b/g)) {
    const name = m[1].replace(/^run /, "");
    assert.ok(name in scripts, `${rel} runs npm ${m[1]}, which package.json does not define`);
  }
});

test("every number in the docs is one the evals produced, and is up to date", () => {
  const summary = loadSummary();
  for (const { rel, text } of docs) {
    for (const key of keysIn(text)) assert.ok(key in summary, `${rel} uses the number "${key}", which is not in evals/results/summary.json`);
    assert.equal(fill(text, summary), text, `${rel} is out of date: run node scripts/fill-numbers.mjs`);
  }
});

test("the docs name only models the routing file uses", () => {
  const routing = readFileSync(join(ROOT, "config/routing.json"), "utf8");
  for (const { rel, text } of docs) for (const m of text.matchAll(/\bclaude-(?:haiku|sonnet|opus|fable)-[\d-]+\b/g)) assert.ok(routing.includes(m[0]), `${rel} names ${m[0]}`);
});

// Matthew made the product calls and ran the user test. Claude Code did the building. A sentence that names
// him (or refers to him as he/his) must not say he built, wrote or coded anything.
const BUILD_WORDS = /\b(built|build|builds|building|wrote|writes|coded|codes|implemented|programmed|developed|engineered|designed)\b/i;
export function creditsBuildWork(text) {
  const sentences = text.replace(/<!--[\s\S]*?-->/g, "").split(/(?<=[.!?:])\s+|\n+/);
  return sentences.filter((s) => /\b(Matthew|He|he|his|His)\b/.test(s) && BUILD_WORDS.test(s));
}
test("the credit check catches a sentence that says Matthew built it", () => {
  assert.equal(creditsBuildWork("Matthew built the layer.").length, 1);
  assert.equal(creditsBuildWork("He wrote the evals.").length, 1);
  assert.equal(creditsBuildWork("Matthew chose the pass marks. Claude Code built the layer.").length, 0);
});
test("no doc credits Matthew with build work", () => {
  for (const { rel, text } of docs) {
    if (rel.endsWith(".svg")) continue;
    const hits = creditsBuildWork(text);
    assert.deepEqual(hits, [], `${rel} credits Matthew with build work: ${hits.join(" | ")}`);
  }
});

// Everything that would be published: no home folders, no real email addresses.
function* files(dir) {
  for (const name of readdirSync(dir)) {
    if ([".git", "node_modules", "data"].includes(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (/\.(md|mjs|json|jsonl|svg|txt)$/.test(name)) yield path;
  }
}
test("nothing personal is in the files that get published", () => {
  const email = /[A-Za-z0-9._%+-]+@(?!(?:[\w-]+\.)*example\.(?:com|org|net)\b|[\w.-]+\.(?:example|test|invalid)\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
  for (const path of files(ROOT)) {
    const rel = path.slice(ROOT.length + 1);
    if (rel.startsWith("tests/")) continue; // tests build their own made-up paths and addresses
    const text = readFileSync(path, "utf8");
    assert.ok(!/\/Users\/|\/home\/[a-z]|\/private\/tmp\//.test(text), `${rel} contains a path from someone's machine`);
    const hit = text.match(email);
    assert.ok(!hit || /noreply@anthropic\.com/.test(hit[0]), `${rel} contains an email address: ${hit && hit[0]}`);
  }
});
