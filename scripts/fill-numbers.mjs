#!/usr/bin/env node
// A number in the docs that comes from an eval is written as  <!--n:key-->value<!--/n-->  (the markers do not
// show on GitHub). This script rewrites each value from evals/results/summary.json, which evals/summarize.mjs builds
// from the result files. tests/docs.test.mjs fails when a doc is out of date or names a key that does not exist,
// so a marked number cannot drift from the run it came from. Two things this cannot catch: a number typed
// without a marker, and the trust-test figures, which were typed into evals/results/trust-test.json from the
// tester report and which no script computes.
//   node scripts/fill-numbers.mjs           rewrite the docs
//   node scripts/fill-numbers.mjs --check   change nothing; exit 1 if a doc is out of date
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DOCS = ["README.md", "docs/GUIDE.md", "docs/CASE_STUDY.md", "docs/EVALS.md", "docs/DECISIONS.md", "docs/QUESTIONS.md", "docs/TRUST_TEST.md", "evals/PLAN.md"];
const MARK = /<!--n:([\w.-]+)-->([\s\S]*?)<!--\/n-->/g;

export function fill(text, summary) {
  return text.replace(MARK, (_, key) => {
    if (!(key in summary)) throw new Error(`the docs use the number "${key}", which is not in evals/results/summary.json`);
    return `<!--n:${key}-->${summary[key]}<!--/n-->`;
  });
}
export const keysIn = (text) => [...text.matchAll(MARK)].map((m) => m[1]);
export const loadSummary = () => JSON.parse(readFileSync(join(ROOT, "evals", "results", "summary.json"), "utf8")).numbers;

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const check = process.argv.includes("--check"), summary = loadSummary();
  let stale = 0;
  for (const rel of DOCS) {
    const path = join(ROOT, rel);
    if (!existsSync(path)) continue;
    const before = readFileSync(path, "utf8"), after = fill(before, summary);
    if (before === after) continue;
    stale++;
    if (check) console.log(`out of date: ${rel}`);
    else { writeFileSync(path, after); console.log(`updated ${rel}`); }
  }
  if (check && stale) process.exitCode = 1;
  if (!stale) console.log("every number in the docs matches evals/results/summary.json");
}
