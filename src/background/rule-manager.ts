import {
  DYNAMIC_BUDGET_SPLIT,
  MAX_DYNAMIC_RULES_BUDGET,
  MAX_REGEX_RULES_BUDGET,
  RULE_ID_RANGES,
  WHITELIST_RULE_PRIORITY,
} from "../shared/constants.js";
import type { ListCategory } from "../shared/types.js";
import {
  getDynamicRules,
  getSettings,
  getWhitelist,
  type StoredRule,
} from "../storage/storage.js";

/**
 * Owns all Declarative Net Request state.
 *
 * Invariants:
 *  - Whitelist `allow` rules (priority 1000) always outrank every block rule,
 *    including $important blocks (10) and filter exceptions (900/950).
 *  - Dynamic rule replacement is atomic per category: previously installed IDs
 *    in the category range are removed and the new set added in a single
 *    updateDynamicRules call, so a failed update leaves working rules intact.
 *  - Browser capability constants are read from the API at runtime (Edge and
 *    Chrome versions differ); conservative local budgets are the fallback.
 *  - Turning protection or a category off takes effect immediately: static
 *    rulesets are disabled and dynamic rules for the category are removed.
 */

export interface BrowserCapabilities {
  maxDynamicRules: number;
  maxRegexRules: number;
  availableStaticRules: number | null;
  maxEnabledStaticRulesets: number;
}

const FALLBACKS = { maxDynamicRules: 30_000, maxRegexRules: 1_000, maxEnabledStaticRulesets: 50 };

export async function getBrowserCapabilities(): Promise<BrowserCapabilities> {
  const dnr = chrome.declarativeNetRequest as unknown as Record<string, unknown>;
  const num = (key: string, fallback: number) => {
    const v = dnr[key];
    return typeof v === "number" && v > 0 ? v : fallback;
  };
  let availableStaticRules: number | null = null;
  const getCount = dnr["getAvailableStaticRuleCount"];
  if (typeof getCount === "function") {
    try {
      const v = await (getCount as () => Promise<number>)();
      if (typeof v === "number" && v >= 0) availableStaticRules = v;
    } catch {
      availableStaticRules = null;
    }
  }
  return {
    maxDynamicRules: Math.min(num("MAX_NUMBER_OF_DYNAMIC_RULES", FALLBACKS.maxDynamicRules), MAX_DYNAMIC_RULES_BUDGET + 2_000),
    maxRegexRules: Math.min(num("MAX_NUMBER_OF_REGEX_RULES", FALLBACKS.maxRegexRules), MAX_REGEX_RULES_BUDGET),
    availableStaticRules,
    maxEnabledStaticRulesets: num("MAX_NUMBER_OF_ENABLED_STATIC_RULESETS", FALLBACKS.maxEnabledStaticRulesets),
  };
}

function isRegexRule(rule: StoredRule): string | null {
  const v = rule.condition["regexFilter"];
  return typeof v === "string" ? v : null;
}

/** Ask the browser itself whether each regex compiles under RE2. Unsupported
 *  regexes are dropped (and counted by the caller) before any update call. */
export async function filterSupportedRegexRules(rules: StoredRule[]): Promise<{ kept: StoredRule[]; droppedRegex: number }> {
  const isSupported = chrome.declarativeNetRequest.isRegexSupported as
    | ((opts: { regex: string }) => Promise<{ isSupported: boolean }>)
    | undefined;
  if (typeof isSupported !== "function") return { kept: rules, droppedRegex: 0 };
  const kept: StoredRule[] = [];
  let droppedRegex = 0;
  for (const rule of rules) {
    const regex = isRegexRule(rule);
    if (regex === null) {
      kept.push(rule);
      continue;
    }
    let supported = false;
    try {
      supported = (await isSupported({ regex })).isSupported === true;
    } catch {
      supported = false;
    }
    if (supported) kept.push(rule);
    else droppedRegex++;
  }
  return { kept, droppedRegex };
}

async function removeRulesInRange(range: { start: number; end: number }): Promise<number[]> {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  return existing.filter((r) => r.id >= range.start && r.id <= range.end).map((r) => r.id);
}

/** Canonical JSON with sorted object keys (array order preserved). */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * Phase 6 optimization: dynamic rules persist across worker restarts, so on
 * most startups the stored set is already installed verbatim. Re-installing
 * identical rules via updateDynamicRules forces the browser to re-index them
 * for nothing. When the installed set in the range already equals the target
 * set (canonically), skip the update call entirely. A mismatch (including
 * any browser-side normalization) simply falls through to the atomic replace.
 */
function rulesAlreadyApplied(
  existing: chrome.declarativeNetRequest.Rule[],
  range: { start: number; end: number },
  addRules: chrome.declarativeNetRequest.Rule[],
): boolean {
  const inRange = existing
    .filter((r) => r.id >= range.start && r.id <= range.end)
    .sort((a, b) => a.id - b.id);
  const target = [...addRules].sort((a, b) => a.id - b.id);
  if (inRange.length !== target.length) return false;
  try {
    return canonicalJson(inRange) === canonicalJson(target);
  } catch {
    return false;
  }
}

const CATEGORY_RANGES: Record<ListCategory, { start: number; end: number }> = {
  ads: RULE_ID_RANGES.adsDynamic,
  trackers: RULE_ID_RANGES.trackersDynamic,
};

/**
 * Atomically replace all dynamic rules of a category with the given stored
 * rules. On any browser error the previous rules remain installed (the update
 * call simply never happens with a partial set).
 */
export async function applyDynamicRules(
  category: ListCategory,
  storedRules: StoredRule[],
): Promise<{ applied: number; droppedRegex: number }> {
  const range = CATEGORY_RANGES[category];
  const budget = Math.min(DYNAMIC_BUDGET_SPLIT[category], range.end - range.start + 1);
  const { kept, droppedRegex } = await filterSupportedRegexRules(storedRules.slice(0, budget));

  const addRules: chrome.declarativeNetRequest.Rule[] = kept.map((rule, i) => ({
    id: range.start + i,
    priority: rule.priority,
    action: { type: rule.action.type as chrome.declarativeNetRequest.RuleActionType },
    condition: rule.condition as chrome.declarativeNetRequest.RuleCondition,
  }));

  const existingAll = await chrome.declarativeNetRequest.getDynamicRules();
  if (rulesAlreadyApplied(existingAll, range, addRules)) {
    return { applied: addRules.length, droppedRegex };
  }
  const removeRuleIds = existingAll
    .filter((r) => r.id >= range.start && r.id <= range.end)
    .map((r) => r.id);

  if (removeRuleIds.length > 0 || addRules.length > 0) {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
  }
  return { applied: addRules.length, droppedRegex };
}

export async function clearDynamicRules(category: ListCategory): Promise<void> {
  const removeRuleIds = await removeRulesInRange(CATEGORY_RANGES[category]);
  if (removeRuleIds.length > 0) {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [] });
  }
}

export async function syncWhitelistRules(): Promise<void> {
  const [settings, whitelist] = await Promise.all([getSettings(), getWhitelist()]);
  const range = RULE_ID_RANGES.whitelist;
  const removeRuleIds = await removeRulesInRange(range);
  const addRules: chrome.declarativeNetRequest.Rule[] = settings.protectionEnabled
    ? whitelist.slice(0, range.end - range.start + 1).map((host, i) => ({
        id: range.start + i,
        priority: WHITELIST_RULE_PRIORITY,
        action: { type: "allow" as chrome.declarativeNetRequest.RuleActionType },
        condition: { urlFilter: "*", initiatorDomains: [host] },
      }))
    : [];
  if (removeRuleIds.length > 0 || addRules.length > 0) {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
  }
}

/** Full reconciliation of DNR state with settings + stored dynamic rules.
 *  Called on install/startup and after every settings or whitelist change. */
export async function syncAllRules(): Promise<void> {
  const settings = await getSettings();
  const adsOn = settings.protectionEnabled && settings.adsEnabled;
  const trackersOn = settings.protectionEnabled && settings.trackersEnabled;

  const rulesetsToDisable: string[] = [];
  const rulesetsToEnable: string[] = [];
  (adsOn ? rulesetsToEnable : rulesetsToDisable).push("ads_static");
  (trackersOn ? rulesetsToEnable : rulesetsToDisable).push("trackers_static");
  await chrome.declarativeNetRequest.updateEnabledRulesets({
    enableRulesetIds: rulesetsToEnable,
    disableRulesetIds: rulesetsToDisable,
  });

  if (adsOn) await applyDynamicRules("ads", await getDynamicRules("ads"));
  else await clearDynamicRules("ads");
  if (trackersOn) await applyDynamicRules("trackers", await getDynamicRules("trackers"));
  else await clearDynamicRules("trackers");

  await syncWhitelistRules();
}
