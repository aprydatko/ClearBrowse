import {
  ALLOCATION_SHARES,
  EXCEPTION_RULE_PRIORITY,
  IMPORTANT_BLOCK_PRIORITY,
  IMPORTANT_EXCEPTION_PRIORITY,
  MAX_REGEX_RULES_BUDGET,
  POPULAR_DOMAIN_WATCHLIST,
} from "../shared/constants.js";

export { POPULAR_DOMAIN_WATCHLIST, ALLOCATION_SHARES };
import type { ListCategory } from "../shared/types.js";
import { parseFilterList, type NetworkRuleIR, type ParsedLine } from "./filter-parser.js";

/**
 * Converts parsed filter rules into Manifest V3 Declarative Net Request rules.
 *
 * Ranks: 0 = domain-anchored `requestDomains`, 1 = `||`/`|`-anchored urlFilter,
 * 2 = path-bearing urlFilter, 3 = broad substring/wildcard, 4 = regex.
 *
 * Phase 2.1 allocation (deterministic, rank-aware): strict rank-order capping
 * let 51k rank-0 rules in EasyList consume the entire budget, starving the
 * path rules that major ad networks actually use. Instead the non-regex
 * budget is split into reserved buckets (ALLOCATION_SHARES: exceptions 8%,
 * rank0 44%, rank1 32%, rank2 13%, rank3 3%), regex rules are reserved
 * count-wise under their own browser cap, and leftover slots from
 * under-filled buckets are redistributed rank0 → rank1 → rank2 → exceptions
 * → rank3. Within a bucket, rules mentioning a watchlist domain (when one is
 * supplied) are considered first — only when a valid converted rule mentioning
 * the domain exists in the pool. IDs are assigned by the caller (rule-manager
 * / baseline generator) inside fixed per-category ranges.
 *
 * Every input line is accounted for in ConversionReport: converted, cosmetic
 * (handled by the content-script pipeline, Phase 5), unsupported (no DNR
 * equivalent), invalid (malformed), duplicate, or capped-out. Nothing is
 * silently dropped and no full AdBlock-syntax compatibility is claimed.
 */

export interface ConvertedRule {
  action: chrome.declarativeNetRequest.RuleAction;
  condition: chrome.declarativeNetRequest.RuleCondition;
  priority: number;
  category: ListCategory;
  /** 0 = most specific … 4 = regex. Exposed for reporting/tests. */
  rank: number;
  isRegex: boolean;
  sourceLine: string;
}

export interface ConversionReport {
  sourceId: string;
  category: ListCategory;
  totalLines: number;
  metadataTitle: string | null;
  metadataVersion: string | null;
  expiresMs: number | null;
  networkParsed: number;
  exceptionsParsed: number;
  cosmeticParsed: number;
  cosmeticExceptionsParsed: number;
  converted: number;
  regexParsed: number;
  regexConverted: number;
  unsupported: number;
  invalid: number;
  duplicatesDropped: number;
  cappedOut: number;
  /** Reason → count, for unsupported/invalid buckets. */
  reasons: Record<string, number>;
  /** Phase 2.1: convertible pool and selected counts per rank (4 = regex). */
  poolByRank: Record<string, number>;
  selectedByRank: Record<string, number>;
  /** Phase 2.1: `@@` exception rules in the pool and how many were selected. */
  exceptionsSelected: number;
  /** Phase 2.1: per-watchlist-domain pool/selected mention counts (only when requested). */
  watchlistCoverage: Record<string, { poolRules: number; selectedRules: number }>;
}

export interface ConvertOptions {
  sourceId: string;
  category: ListCategory;
  /** Max rules to emit for this list. */
  maxRules: number;
  /** Max regex rules to emit for this list (global browser cap is shared). */
  maxRegexRules?: number;
  /** Domains to prioritise within each allocation bucket (Phase 2.1 watchlist).
   *  Only rules already in the convertible pool are affected. */
  watchlist?: readonly string[];
}

const MAX_URL_FILTER_LENGTH = 2_048;
const MAX_REGEX_LENGTH = 2_048; // browser compiles each regex to < 2 KB

function bump(reasons: Record<string, number>, reason: string): void {
  reasons[reason] = (reasons[reason] ?? 0) + 1;
}

/**
 * Conservative RE2 compatibility check used offline (baseline generator) and in
 * tests. Runtime application additionally calls the browser's own
 * `declarativeNetRequest.isRegexSupported` before installing dynamic rules, so
 * anything this heuristic misses is still caught by the browser API itself.
 */
/**
 * Conservative compiled-size estimate for a regex. Edge/Chrome reject regex
 * rules whose *compiled* form exceeds ~2 KB — source length alone does not
 * predict this: `.{100,}`, `\w{30,}` twice, or a 20-way alternation under
 * `.*` all explode the automaton. This estimator expands bounded repetitions
 * and weighs alternations/classes; it is deliberately pessimistic. It gates
 * the dynamic-rule path (where the browser's own isRegexSupported also runs);
 * the offline static baseline excludes regex rules entirely (see generator).
 */
export function estimateRegexComplexity(regex: string): number {
  interface Level { total: number; lastAtom: number }
  const stack: Level[] = [{ total: 0, lastAtom: 0 }];
  const cap = 100_000;
  const addAtom = (w: number) => {
    const lvl = stack[stack.length - 1]!;
    lvl.total = Math.min(cap, lvl.total + w);
    lvl.lastAtom = w;
  };
  const applyQuantifier = (mult: number) => {
    const lvl = stack[stack.length - 1]!;
    lvl.total = Math.min(cap, lvl.total + lvl.lastAtom * (mult - 1));
  };

  for (let i = 0; i < regex.length; i++) {
    const ch = regex[i]!;
    if (ch === "\\") {
      addAtom(2);
      i++; // skip escaped char
    } else if (ch === "[") {
      let j = i + 1;
      if (regex[j] === "^") j++;
      if (regex[j] === "]") j++;
      while (j < regex.length && regex[j] !== "]") { if (regex[j] === "\\") j++; j++; }
      addAtom(Math.min(cap, j - i + 2));
      i = j;
    } else if (ch === "(") {
      // Flag groups like (?i) are zero-width; (?...) otherwise opens a group.
      const flagEnd = regex.indexOf(")", i);
      const colon = regex.indexOf(":", i);
      if (regex.startsWith("(?", i) && flagEnd > i && (colon === -1 || flagEnd < colon) && !/[=<>!P]/.test(regex[i + 2] ?? "")) {
        i = flagEnd; // zero-weight, no group push
      } else {
        if (regex.startsWith("(?:", i)) i += 2;
        stack.push({ total: 2, lastAtom: 0 });
      }
    } else if (ch === ")") {
      const finished = stack.pop() ?? { total: 0, lastAtom: 0 };
      addAtom(finished.total);
      if (stack.length === 0) stack.push({ total: 0, lastAtom: 0 });
    } else if (ch === "|") {
      const lvl = stack[stack.length - 1]!;
      lvl.total = Math.min(cap, lvl.total + 4);
      lvl.lastAtom = 0;
    } else if (ch === "*" || ch === "+") {
      applyQuantifier(6);
    } else if (ch === "?") {
      applyQuantifier(1);
    } else if (ch === "{") {
      const end = regex.indexOf("}", i);
      if (end > i) {
        const inner = regex.slice(i + 1, end);
        const m = /^(\d+)(?:,(\d*))?$/.exec(inner);
        if (m) {
          const lo = Number(m[1]);
          const mult = m[2] === undefined ? lo : m[2] === "" ? lo + 16 : Number(m[2]);
          applyQuantifier(Math.min(mult, 512));
          i = end;
        } else {
          addAtom(1);
        }
      } else {
        addAtom(1);
      }
    } else if (ch === "." ) {
      addAtom(2);
    } else if (ch === "^" || ch === "$") {
      addAtom(0);
    } else {
      addAtom(1);
    }
    if (stack[stack.length - 1]!.total >= cap) return cap;
  }
  return stack.reduce((sum, lvl) => sum + lvl.total, 0);
}

/**
 * Conservative compiled-complexity ceiling for converted regex rules.
 * Calibrated against real EasyList/EasyPrivacy regexes (Edge-flagged class
 * measures ~200–700 here; simple patterns measure <20). Deliberately strict:
 * the dynamic path additionally validates with the browser's isRegexSupported.
 */
export const MAX_REGEX_COMPLEXITY_ESTIMATE = 128;

export function isLikelyUnsupportedRegex(regex: string): string | null {
  if (regex.length > MAX_REGEX_LENGTH) return "regex exceeds 2 KB compile limit";
  if (/\(\?<[=!]/.test(regex) || /\(\?[=!]/.test(regex)) return "lookahead/lookbehind not supported by RE2";
  if (/\(\?>/.test(regex)) return "atomic groups not supported by RE2";
  if (/\\[1-9]/.test(regex)) return "backreferences not supported by RE2";
  if (regex.includes("\\K")) return "\\K not supported by RE2";
  if (/\(\?P[=<]/.test(regex)) return "named groups with python syntax not supported by RE2";
  if (estimateRegexComplexity(regex) > MAX_REGEX_COMPLEXITY_ESTIMATE) {
    return "regex estimated compiled complexity exceeds safe limit (Edge 2KB rule)";
  }
  return null;
}

const HOSTNAME_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i;

interface PatternResult {
  condition: chrome.declarativeNetRequest.RuleCondition;
  rank: number;
  isRegex: boolean;
}

type ConvertOutcome =
  | { ok: true; rule: Omit<ConvertedRule, "category" | "priority"> & { priority: number } }
  | { ok: false; bucket: "unsupported" | "invalid"; reason: string };

function convertPattern(rule: NetworkRuleIR): PatternResult | { error: ConvertOutcome } {
  const { regex, pattern } = rule;

  if (regex !== null) {
    const problem = isLikelyUnsupportedRegex(regex);
    if (problem) return { error: { ok: false, bucket: "unsupported", reason: problem } };
    return { condition: { regexFilter: regex }, rank: 4, isRegex: true };
  }

  if (!pattern) return { error: { ok: false, bucket: "invalid", reason: "empty pattern" } };
  if (pattern.length > MAX_URL_FILTER_LENGTH) {
    return { error: { ok: false, bucket: "invalid", reason: "urlFilter exceeds length limit" } };
  }
  // ABP `^` separators and `*` wildcards map directly onto DNR urlFilter syntax
  // for the overwhelmingly common cases; exotic escapes are rejected below.
  if (pattern.includes("\\")) {
    return { error: { ok: false, bucket: "unsupported", reason: "escaped characters in pattern" } };
  }

  if (pattern.startsWith("||")) {
    const rest = pattern.slice(2);
    const hostEnd = rest.search(/[/^|*]/);
    const host = hostEnd >= 0 ? rest.slice(0, hostEnd) : rest;
    const remainder = hostEnd >= 0 ? rest.slice(hostEnd) : "";
    if (HOSTNAME_RE.test(host) && (remainder === "" || remainder === "^")) {
      return { condition: { requestDomains: [host.toLowerCase()] }, rank: 0, isRegex: false };
    }
    if (HOSTNAME_RE.test(host)) {
      return { condition: { urlFilter: pattern }, rank: 1, isRegex: false };
    }
    // Wildcard hosts (`||cacheserve.*/path`) still convert faithfully as an
    // anchored urlFilter; only a truly empty/degenerate host is invalid.
    if (host.length > 0) {
      return { condition: { urlFilter: pattern }, rank: 1, isRegex: false };
    }
    return { error: { ok: false, bucket: "invalid", reason: "invalid domain-anchor host" } };
  }

  if (pattern.startsWith("|")) {
    return { condition: { urlFilter: pattern }, rank: 1, isRegex: false };
  }

  const rank = pattern.includes("/") ? 2 : 3;
  return { condition: { urlFilter: pattern }, rank, isRegex: false };
}

function convertNetworkRule(rule: NetworkRuleIR): ConvertOutcome {
  if (rule.unknownOptions.length > 0) {
    return { ok: false, bucket: "unsupported", reason: `unsupported option(s): ${rule.unknownOptions.join(",")}` };
  }
  const converted = convertPattern(rule);
  if ("error" in converted) return converted.error;

  const condition: chrome.declarativeNetRequest.RuleCondition = { ...converted.condition };
  const { options } = rule;
  if (options.resourceTypes.length > 0) condition.resourceTypes = [...new Set(options.resourceTypes)] as chrome.declarativeNetRequest.ResourceType[];
  if (options.excludedResourceTypes.length > 0) {
    condition.excludedResourceTypes = [...new Set(options.excludedResourceTypes)] as chrome.declarativeNetRequest.ResourceType[];
  }
  if (options.thirdParty === true) condition.domainType = "thirdParty";
  else if (options.thirdParty === false) condition.domainType = "firstParty";
  if (options.domains.length > 0) condition.initiatorDomains = options.domains;
  if (options.excludedDomains.length > 0) condition.excludedInitiatorDomains = options.excludedDomains;

  // A `$document` exception must stop the main-frame load, which needs
  // allowAllRequests; every other exception is a plain allow.
  const onlyMainFrame =
    options.resourceTypes.length === 1 && options.resourceTypes[0] === "main_frame";
  // String literals (not the chrome.* enum) so this module also runs in the
  // Node-based baseline generator, where the chrome global does not exist.
  const action: chrome.declarativeNetRequest.RuleAction = {
    type: (rule.exception ? (onlyMainFrame ? "allowAllRequests" : "allow") : "block") as chrome.declarativeNetRequest.RuleActionType,
  };

  const priority = rule.exception
    ? options.important
      ? IMPORTANT_EXCEPTION_PRIORITY
      : EXCEPTION_RULE_PRIORITY
    : options.important
      ? IMPORTANT_BLOCK_PRIORITY
      : 1;

  return {
    ok: true,
    rule: { action, condition, priority, rank: converted.rank, isRegex: converted.isRegex, sourceLine: rule.raw },
  };
}

function dedupeKey(rule: ConvertedRule): string {
  return JSON.stringify({ a: rule.action.type, p: rule.priority, c: rule.condition });
}

export function convertFilterText(
  text: string,
  opts: ConvertOptions,
): { rules: ConvertedRule[]; report: ConversionReport } {
  const { lines, metadata } = parseFilterList(text);
  const report: ConversionReport = {
    sourceId: opts.sourceId,
    category: opts.category,
    totalLines: lines.length,
    metadataTitle: metadata.title,
    metadataVersion: metadata.version,
    expiresMs: metadata.expiresMs,
    networkParsed: 0,
    exceptionsParsed: 0,
    cosmeticParsed: 0,
    cosmeticExceptionsParsed: 0,
    converted: 0,
    regexParsed: 0,
    regexConverted: 0,
    unsupported: 0,
    invalid: 0,
    duplicatesDropped: 0,
    cappedOut: 0,
    reasons: {},
    poolByRank: {},
    selectedByRank: {},
    exceptionsSelected: 0,
    watchlistCoverage: {},
  };

  const convertedList: ConvertedRule[] = [];
  const seen = new Set<string>();

  const countLine = (parsed: ParsedLine) => {
    switch (parsed.kind) {
      case "network":
        report.networkParsed++;
        if (parsed.exception) report.exceptionsParsed++;
        if (parsed.regex !== null) report.regexParsed++;
        break;
      case "cosmetic":
        if (parsed.exception) report.cosmeticExceptionsParsed++;
        else report.cosmeticParsed++;
        break;
      case "unsupported":
        report.unsupported++;
        bump(report.reasons, parsed.reason);
        break;
      case "empty":
      case "comment":
      case "header":
        break;
    }
  };

  for (const parsed of lines) {
    countLine(parsed);
    if (parsed.kind !== "network") continue;
    const outcome = convertNetworkRule(parsed);
    if (!outcome.ok) {
      if (outcome.bucket === "unsupported") report.unsupported++;
      else report.invalid++;
      bump(report.reasons, outcome.reason);
      continue;
    }
    const rule: ConvertedRule = { ...outcome.rule, category: opts.category };
    const key = dedupeKey(rule);
    if (seen.has(key)) {
      report.duplicatesDropped++;
      continue;
    }
    seen.add(key);
    convertedList.push(rule);
  }

  // ── Phase 2.1 deterministic rank-reserved allocation ─────────────────────
  // Buckets are built from the deduped pool in source order. Exceptions form
  // their own bucket regardless of rank; regex rules are reserved count-wise.
  const indexed = convertedList.map((rule, index) => ({ rule, index }));
  const isException = (r: ConvertedRule) => r.action.type !== "block";

  const buckets: Record<string, typeof indexed> = {
    exceptions: indexed.filter((e) => isException(e.rule)),
    rank0: indexed.filter((e) => !isException(e.rule) && e.rule.rank === 0),
    rank1: indexed.filter((e) => !isException(e.rule) && e.rule.rank === 1),
    rank2: indexed.filter((e) => !isException(e.rule) && e.rule.rank === 2),
    rank3: indexed.filter((e) => !isException(e.rule) && e.rule.rank === 3),
    regex: indexed.filter((e) => e.rule.isRegex && !isException(e.rule)),
  };
  for (const e of indexed) report.poolByRank[String(e.rule.rank)] = (report.poolByRank[String(e.rule.rank)] ?? 0) + 1;

  // Watchlist mention: computed against the pool, used both for within-bucket
  // prioritisation and for accurate coverage reporting.
  const watchlist = opts.watchlist ?? [];
  const mentionsDomain = (rule: ConvertedRule, domain: string): boolean => {
    const c = rule.condition;
    const haystacks: string[] = [
      ...(c.requestDomains ?? []),
      ...(typeof c.urlFilter === "string" ? [c.urlFilter] : []),
      ...(typeof c.regexFilter === "string" ? [c.regexFilter.replace(/\\(.)/g, "$1")] : []),
    ];
    return haystacks.some((h) => h.toLowerCase().includes(domain));
  };
  const mentionedWatchlistIndex = (rule: ConvertedRule): number => {
    let best = Number.POSITIVE_INFINITY;
    watchlist.forEach((domain, i) => {
      if (mentionsDomain(rule, domain)) best = Math.min(best, i);
    });
    return best;
  };
  if (watchlist.length > 0) {
    for (const domain of watchlist) {
      report.watchlistCoverage[domain] = {
        poolRules: convertedList.filter((r) => mentionsDomain(r, domain)).length,
        selectedRules: 0, // filled in below
      };
    }
  }

  // Within-bucket candidate order: watchlist-mentioned rules first (by
  // watchlist order), then stable source order. Fully deterministic.
  const orderBucket = (bucket: typeof indexed): typeof indexed =>
    [...bucket].sort(
      (a, b) =>
        mentionedWatchlistIndex(a.rule) - mentionedWatchlistIndex(b.rule) || a.index - b.index,
    );

  const maxRegex = opts.maxRegexRules ?? MAX_REGEX_RULES_BUDGET;
  const regexReserve = Math.min(maxRegex, buckets["regex"]?.length ?? 0, opts.maxRules);
  const nonRegexBudget = Math.max(0, opts.maxRules - regexReserve);
  const quota = (share: number) => Math.floor(share * nonRegexBudget);

  const selected = new Set<ConvertedRule>();
  const take = (bucketName: string, count: number) => {
    const orderedBucket = orderBucket(buckets[bucketName] ?? []);
    let taken = 0;
    for (const e of orderedBucket) {
      if (taken >= count) break;
      if (!selected.has(e.rule)) {
        selected.add(e.rule);
        taken++;
      }
    }
    return taken;
  };

  take("exceptions", quota(ALLOCATION_SHARES.exceptions));
  take("rank1", quota(ALLOCATION_SHARES.rank1));
  take("rank2", quota(ALLOCATION_SHARES.rank2));
  take("rank3", quota(ALLOCATION_SHARES.rank3));
  take("regex", regexReserve);
  take("rank0", quota(ALLOCATION_SHARES.rank0));

  // Redistribute leftover (under-filled buckets, quota rounding) in a fixed
  // overflow order until the budget is spent or pools are exhausted.
  let leftover = opts.maxRules - selected.size;
  for (const bucketName of ["rank0", "rank1", "rank2", "exceptions", "rank3"] as const) {
    if (leftover <= 0) break;
    leftover -= take(bucketName, leftover);
  }

  // Final deterministic output order: rank, then source order.
  const rules = indexed
    .filter((e) => selected.has(e.rule))
    .sort((a, b) => a.rule.rank - b.rule.rank || a.index - b.index)
    .map((e) => e.rule);

  report.cappedOut = convertedList.length - rules.length;
  report.converted = rules.length;
  report.regexConverted = rules.filter((r) => r.isRegex).length;
  report.exceptionsSelected = rules.filter(isException).length;
  for (const r of rules) {
    const k = String(r.rank);
    report.selectedByRank[k] = (report.selectedByRank[k] ?? 0) + 1;
  }
  if (watchlist.length > 0) {
    for (const domain of watchlist) {
      const cov = report.watchlistCoverage[domain];
      if (cov) cov.selectedRules = rules.filter((r) => mentionsDomain(r, domain)).length;
    }
  }
  return { rules, report };
}
