#!/usr/bin/env node
/**
 * Build-time static baseline generator (Phase 2, Option A).
 *
 * Downloads EasyList (ads) and EasyPrivacy (trackers), converts supported rules
 * with the same parser/converter the extension uses, and writes capped static
 * DNR rulesets to public/rules/ (max 15,000 total, ~60% ads / 40% trackers).
 *
 * Reproducibility & safety:
 *  - Deterministic: conversion order and caps are fully deterministic given the
 *    same source bytes (see filter-converter ranks).
 *  - Atomic: outputs are written to temp files and renamed over public/rules/
 *    only after BOTH lists download, convert, and validate. Any failure leaves
 *    the previously working baseline untouched and exits non-zero.
 *  - Provenance: docs/baseline-report.json records source URLs, download
 *    timestamps, upstream list versions/titles/expiry, per-list conversion
 *    counts (converted/unsupported/invalid/duplicates/capped), budgets, and
 *    the SHA-256 of each generated rules file. `--verify` rehashes the current
 *    rules files against the report.
 *
 * Usage:
 *   node scripts/generate-baseline.mjs [--verify]
 *        [--ads-url <url-or-path>] [--trackers-url <url-or-path>]
 *        [--out-dir <dir>] [--report <path>]
 * Local file paths are accepted as sources (offline regeneration from a
 * previously downloaded list snapshot).
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ALLOCATION_SHARES, POPULAR_DOMAIN_WATCHLIST, convertFilterText } from "./generated/filter-converter.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MAX_TOTAL = 15_000;
const BUDGETS = {
  // Static baseline excludes regex rules entirely: Edge/Chrome reject regexes
  // whose compiled form exceeds ~2 KB, source length does not predict compiled
  // size (e.g. `.{100,}`, long alternations under `.*`), and the offline
  // generator cannot call the browser's isRegexSupported. The 26 affected
  // rules are negligible vs 15,000; dynamic rules (Phase 5) keep regexes,
  // gated at runtime by the browser API. Freed slots flow to rank-0 rules.
  ads: { maxRules: 9_000, maxRegexRules: 0, file: "ads.json" },
  trackers: { maxRules: 6_000, maxRegexRules: 0, file: "trackers.json" },
};
const SOURCES = {
  ads: { id: "easylist", defaultUrl: "https://easylist.to/easylist/easylist.txt" },
  trackers: { id: "easyprivacy", defaultUrl: "https://easylist.to/easylist/easyprivacy.txt" },
};
const MAX_BYTES = 10 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 60_000;

function parseArgs(argv) {
  const args = { verify: false, urls: {}, outDir: join(ROOT, "public", "rules"), report: join(ROOT, "docs", "baseline-report.json") };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--verify") args.verify = true;
    else if (a === "--ads-url") args.urls.ads = argv[++i];
    else if (a === "--trackers-url") args.urls.trackers = argv[++i];
    else if (a === "--out-dir") args.outDir = resolve(argv[++i]);
    else if (a === "--report") args.report = resolve(argv[++i]);
    else throw new Error(`unknown argument: ${a}`);
  }
  return args;
}

const sha256 = (text) => createHash("sha256").update(text).digest("hex");

async function readSource(source, category) {
  const downloadedAt = new Date().toISOString();
  if (existsSync(source)) {
    const buf = readFileSync(source);
    if (buf.length > MAX_BYTES) throw new Error(`${category}: source exceeds ${MAX_BYTES} bytes`);
    return { text: buf.toString("utf8"), downloadedAt, bytes: buf.length, status: "local-file" };
  }
  const res = await fetch(source, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { "user-agent": "ClearBrowse baseline generator (build-time only)" },
  });
  if (!res.ok) throw new Error(`${category}: HTTP ${res.status} from ${source}`);
  const text = await res.text();
  if (Buffer.byteLength(text) > MAX_BYTES) throw new Error(`${category}: source exceeds ${MAX_BYTES} bytes`);
  return { text, downloadedAt, bytes: Buffer.byteLength(text), status: res.status };
}

function toDnrRules(converted) {
  return converted.map((rule, i) => ({
    id: i + 1,
    priority: rule.priority,
    action: { type: rule.action.type },
    condition: rule.condition,
  }));
}

function validateRules(rules, label) {
  const ids = new Set();
  let regexCount = 0;
  for (const rule of rules) {
    if (!Number.isInteger(rule.id) || rule.id < 1) throw new Error(`${label}: invalid rule id ${rule.id}`);
    if (ids.has(rule.id)) throw new Error(`${label}: duplicate rule id ${rule.id}`);
    ids.add(rule.id);
    if (!rule.action?.type || typeof rule.condition !== "object" || rule.condition === null) {
      throw new Error(`${label}: malformed rule ${JSON.stringify(rule)}`);
    }
    const c = rule.condition;
    if (typeof c.urlFilter === "string" && c.urlFilter.length > 2_048) throw new Error(`${label}: urlFilter too long`);
    if (typeof c.regexFilter === "string") {
      regexCount++;
      if (c.regexFilter.length > 2_048) throw new Error(`${label}: regexFilter too long`);
    }
    const hasAnchor =
      c.urlFilter !== undefined || c.regexFilter !== undefined || c.requestDomains !== undefined ||
      c.initiatorDomains !== undefined || c.excludedInitiatorDomains !== undefined || c.requestHeaders !== undefined;
    if (!hasAnchor) throw new Error(`${label}: rule ${rule.id} has no url anchor`);
  }
  return regexCount;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.verify) {
    const report = JSON.parse(readFileSync(args.report, "utf8"));
    let ok = true;
    for (const [category, info] of Object.entries(report.outputs)) {
      const file = join(args.outDir, BUDGETS[category].file);
      const actual = sha256(readFileSync(file, "utf8"));
      const match = actual === info.sha256;
      console.log(`${category}: ${match ? "MATCH" : "MISMATCH"} ${file}`);
      if (!match) ok = false;
    }
    process.exit(ok ? 0 : 1);
  }

  const generatedAt = new Date().toISOString();
  const pending = []; // {path, tmpPath, content}
  const reportSources = {};
  const outputs = {};
  let totalRegex = 0;
  let totalRules = 0;

  try {
    for (const category of ["ads", "trackers"]) {
      const source = args.urls[category] ?? SOURCES[category].defaultUrl;
      const { text, downloadedAt, bytes, status } = await readSource(source, category);
      const { rules: converted, report } = convertFilterText(text, {
        sourceId: SOURCES[category].id,
        category,
        maxRules: BUDGETS[category].maxRules,
        maxRegexRules: BUDGETS[category].maxRegexRules,
        watchlist: POPULAR_DOMAIN_WATCHLIST,
      });
      if (converted.length === 0) throw new Error(`${category}: conversion produced 0 rules — refusing to overwrite baseline`);

      const rules = toDnrRules(converted);
      const regexCount = validateRules(rules, category);
      totalRegex += regexCount;
      totalRules += rules.length;

      const content = JSON.stringify(rules, null, 0) + "\n";
      const target = join(args.outDir, BUDGETS[category].file);
      pending.push({ tmpPath: `${target}.tmp`, target, content });
      outputs[category] = { file: BUDGETS[category].file, rules: rules.length, regexRules: regexCount, sha256: sha256(content) };
      reportSources[category] = { sourceId: SOURCES[category].id, url: source, downloadedAt, httpStatus: status, bytes, ...report };
      console.log(`${category}: ${rules.length} rules (${regexCount} regex) from ${source} [list version ${report.metadataVersion ?? "unknown"}]`);
    }

    if (totalRules > MAX_TOTAL) throw new Error(`total rules ${totalRules} exceeds ${MAX_TOTAL} budget`);
    if (totalRegex > 900) throw new Error(`total regex rules ${totalRegex} exceeds browser-safe budget of 900`);

    // Both lists converted and validated — only now touch the real files.
    for (const p of pending) writeFileSync(p.tmpPath, p.content);
    for (const p of pending) renameSync(p.tmpPath, p.target);
  } catch (err) {
    for (const p of pending) { try { rmSync(p.tmpPath, { force: true }); } catch { /* ignore */ } }
    console.error(`baseline generation FAILED, existing baseline preserved: ${err.message}`);
    process.exit(1);
  }

  const report = {
    generator: "scripts/generate-baseline.mjs",
    converterBudgets: { maxTotalRules: MAX_TOTAL, ads: BUDGETS.ads, trackers: BUDGETS.trackers },
    allocationShares: ALLOCATION_SHARES,
    watchlist: [...POPULAR_DOMAIN_WATCHLIST],
    generatedAt,
    totalRules,
    totalRegexRules: totalRegex,
    sources: reportSources,
    outputs,
    note: "Generated file — do not edit by hand. Regenerate with: npm run generate:baseline",
  };
  writeFileSync(args.report, JSON.stringify(report, null, 2) + "\n");
  console.log(`baseline: ${totalRules} rules (${totalRegex} regex). Report: ${args.report}`);
}

await main();
