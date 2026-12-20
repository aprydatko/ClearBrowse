#!/usr/bin/env node
/**
 * Baseline diagnostics: audits public/rules/*.json the way a browser's DNR
 * loader would — schema validity, enum values, duplicates, coverage of
 * well-known ad/tracker domains, and rank/action distribution.
 *
 *   npm run check:baseline
 *
 * Exit code 1 only for INVALID rules (things Edge would reject/ignore);
 * missing watchlist domains are WARNINGS (coverage gaps, not schema errors).
 * Added in Phase 2 investigation: the first baseline contained invalid
 * resourceTypes ("img"/"subdocument") and 0 rules for doubleclick.net —
 * this script reports both classes of problem directly.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VALID_RESOURCE_TYPES = new Set([
  "main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object",
  "xmlhttprequest", "ping", "csp_report", "media", "websocket", "webbundle", "other",
]);
// Keep in sync with POPULAR_DOMAIN_WATCHLIST in src/shared/constants.ts.
const WATCHLIST = [
  "doubleclick.net", "googlesyndication.com", "googleadservices.com", "criteo.com",
  "amazon-adsystem.com", "adnxs.com", "google-analytics.com",
  "scorecardresearch.com", "connect.facebook.net", "adsafeprotected.com",
];

/** Approximate rank classifier for an emitted DNR rule (mirrors converter ranks). */
function classifyRank(rule) {
  const c = rule.condition ?? {};
  if (c.regexFilter !== undefined) return 4;
  if (c.requestDomains !== undefined) return 0;
  const uf = c.urlFilter ?? "";
  if (uf.startsWith("||") || uf.startsWith("|")) return 1;
  if (uf.includes("/")) return 2;
  return 3;
}

// Budget accounting comes from the generator's provenance report, when present.
let baselineReport = null;
try {
  baselineReport = JSON.parse(readFileSync(join(ROOT, "docs", "baseline-report.json"), "utf8"));
} catch { /* report optional for diagnostics */ }

let invalidTotal = 0;
let warnings = 0;

for (const file of ["ads.json", "trackers.json"]) {
  const path = join(ROOT, "public", "rules", file);
  const rules = JSON.parse(readFileSync(path, "utf8"));
  const ids = new Set();
  const actions = {};
  const shapes = { requestDomains: 0, urlFilter: 0, regexFilter: 0 };
  const byRank = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
  let invalid = 0;
  let exceptions = 0;
  let urlPathRules = 0;

  for (const rule of rules) {
    const bad = (why) => { invalid++; if (invalid <= 5) console.log(`  INVALID id=${rule.id}: ${why}`); };
    if (!Number.isInteger(rule.id) || rule.id < 1) bad("id not a positive integer");
    else if (ids.has(rule.id)) bad("duplicate id");
    else ids.add(rule.id);
    if (!(rule.priority >= 1)) bad(`priority ${rule.priority}`);
    if (!rule.action?.type) bad("missing action.type");
    actions[rule.action?.type ?? "?"] = (actions[rule.action?.type ?? "?"] ?? 0) + 1;
    const c = rule.condition ?? {};
    for (const k of Object.keys(shapes)) if (c[k] !== undefined) shapes[k]++;
    if (c.urlFilter === undefined && c.regexFilter === undefined && c.requestDomains === undefined) {
      bad("no url anchor (urlFilter/regexFilter/requestDomains)");
    }
    for (const t of [...(c.resourceTypes ?? []), ...(c.excludedResourceTypes ?? [])]) {
      if (!VALID_RESOURCE_TYPES.has(t)) bad(`invalid resourceType "${t}" (not a DNR ResourceType)`);
    }
    if (typeof c.urlFilter === "string" && c.urlFilter.length > 2048) bad("urlFilter > 2048 chars");
    if (typeof c.regexFilter === "string" && c.regexFilter.length > 2048) bad("regexFilter > 2048 chars");
    if (c.domainType !== undefined && !["firstParty", "thirdParty"].includes(c.domainType)) bad(`bad domainType ${c.domainType}`);
    byRank[classifyRank(rule)]++;
    if (rule.action?.type && rule.action.type !== "block") exceptions++;
    if (typeof c.urlFilter === "string") urlPathRules++;
  }

  const text = JSON.stringify(rules);
  const category = file === "ads.json" ? "ads" : "trackers";
  console.log(`\n== rules/${file} [${category}]: ${rules.length} rules, ${invalid} invalid`);
  console.log(`   actions: ${JSON.stringify(actions)}  shapes: ${JSON.stringify(shapes)}`);
  console.log(`   selected by rank: rank0=${byRank[0]} rank1=${byRank[1]} rank2=${byRank[2]} rank3=${byRank[3]} regex(rank4)=${byRank[4]}`);
  console.log(`   exceptions (@@ allow rules): ${exceptions}   urlFilter/path rules: ${urlPathRules}`);
  const srcReport = baselineReport?.sources?.[category];
  if (srcReport) {
    console.log(`   pool by rank: ${JSON.stringify(srcReport.poolByRank)}`);
    console.log(`   skipped due to budget (cappedOut): ${srcReport.cappedOut}   unsupported: ${srcReport.unsupported}   invalid(source): ${srcReport.invalid}   duplicates dropped: ${srcReport.duplicatesDropped}`);
  } else {
    console.log("   (no docs/baseline-report.json found — budget/unsupported accounting unavailable)");
  }
  console.log("   watchlist coverage:");
  for (const d of WATCHLIST) {
    const selected = text.includes(d);
    const cov = srcReport?.watchlistCoverage?.[d];
    const poolNote = cov ? ` (pool rules mentioning: ${cov.poolRules})` : "";
    console.log(`     ${selected ? "PRESENT" : "MISSING"} ${d}${selected ? "" : poolNote}`);
    if (!selected) warnings++;
  }
  if (actions["allow"] === undefined && actions["allowAllRequests"] === undefined) {
    console.log("   WARNING: no exception (allow) rules — @@ rules all capped/filtered out");
    warnings++;
  }
  invalidTotal += invalid;
}

console.log(`\nTOTAL: ${invalidTotal} invalid rules, ${warnings} warning(s)`);
process.exit(invalidTotal > 0 ? 1 : 0);
