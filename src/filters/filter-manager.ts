import {
  DYNAMIC_BUDGET_SPLIT,
  MAX_FILTER_LIST_BYTES,
  POPULAR_DOMAIN_WATCHLIST,
} from "../shared/constants.js";
import type { FilterListMeta, ListCategory } from "../shared/types.js";
import { getFilterLists, setCosmeticIndex, setDynamicRules, setFilterLists, type StoredRule } from "../storage/storage.js";
import { applyDynamicRules } from "../background/rule-manager.js";
import { buildCosmeticIndex } from "./cosmetic-index.js";
import { convertFilterText, type ConvertedRule } from "./filter-converter.js";
import { parseFilterList } from "./filter-parser.js";

/**
 * Runtime filter-list updater (Phase 5).
 *
 * Flow per category (ads lists feed ads dynamic rules, tracker lists feed
 * tracker rules): conditional download (ETag/Last-Modified) → parse+convert
 * with the Phase 2.1 allocation → store converted rules → atomically apply
 * via the rule manager. Cosmetic selectors are rebuilt into the stored index
 * only when every enabled list downloads fresh content in the same run.
 *
 * Failure contract (critical): any download/parse failure leaves the
 * previously stored dynamic rules, cosmetic index, and applied DNR rules
 * untouched; only the list metadata records `lastError`. A category updates
 * only when *all* its enabled lists succeed (updated or 304-not-modified).
 * Working rules are therefore never lost to a network or upstream failure.
 */

const DEFAULT_EXPIRY_MS = 4 * 86_400_000; // lists without an Expires header
const REGEX_BUDGET_PER_CATEGORY: Record<ListCategory, number> = { ads: 600, trackers: 300 };

export interface ListUpdateOutcome {
  id: string;
  status: "updated" | "not-modified" | "failed";
  error?: string;
}

export interface UpdateSummary {
  outcomes: ListUpdateOutcome[];
  appliedByCategory: Partial<Record<ListCategory, number>>;
}

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export function isListDue(meta: FilterListMeta, now: number): boolean {
  if (!meta.enabled) return false;
  if (!meta.lastUpdated) return true;
  const expiry = meta.expiresMs ?? DEFAULT_EXPIRY_MS;
  return now - Date.parse(meta.lastUpdated) >= expiry;
}

function toStoredRules(rules: ConvertedRule[]): StoredRule[] {
  return rules.map((r) => ({
    action: { type: r.action.type },
    condition: r.condition as Record<string, unknown>,
    priority: r.priority,
  }));
}

function mergeCategoryRules(lists: ConvertedRule[][]): ConvertedRule[] {
  const seen = new Set<string>();
  const merged: ConvertedRule[] = [];
  for (const list of lists) {
    for (const rule of list) {
      const key = JSON.stringify({ a: rule.action.type, p: rule.priority, c: rule.condition });
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(rule);
    }
  }
  return merged;
}

async function fetchListText(
  meta: FilterListMeta,
  fetchFn: FetchFn,
): Promise<{ kind: "updated"; text: string; etag: string | null; lastModified: string | null } | { kind: "not-modified" }> {
  const headers: Record<string, string> = {};
  if (meta.etag) headers["If-None-Match"] = meta.etag;
  if (meta.lastModified) headers["If-Modified-Since"] = meta.lastModified;
  const init: RequestInit = { headers };
  if (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal) {
    init.signal = AbortSignal.timeout(30_000);
  }
  const res = await fetchFn(meta.url, init);
  if (res.status === 304) return { kind: "not-modified" };
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${meta.url}`);
  const text = await res.text();
  if (text.length > MAX_FILTER_LIST_BYTES) throw new Error(`list exceeds ${MAX_FILTER_LIST_BYTES} bytes`);
  return {
    kind: "updated",
    text,
    etag: res.headers.get("etag"),
    lastModified: res.headers.get("last-modified"),
  };
}

export async function updateFilterLists(
  opts: { force?: boolean; fetchFn?: FetchFn; now?: number } = {},
): Promise<UpdateSummary> {
  const fetchFn: FetchFn = opts.fetchFn ?? ((url, init) => fetch(url, init));
  const now = opts.now ?? Date.now();
  const metas = await getFilterLists();
  const outcomes: ListUpdateOutcome[] = [];
  const appliedByCategory: Partial<Record<ListCategory, number>> = {};
  const freshTexts: string[] = [];
  let allEnabledFresh = true;

  for (const category of ["ads", "trackers"] as const) {
    const categoryLists = metas.filter((m) => m.category === category && m.enabled);
    if (categoryLists.length === 0) continue;

    const convertedPerList: ConvertedRule[][] = [];
    let categoryOk = true;
    let anyUpdated = false;

    for (const meta of categoryLists) {
      if (!opts.force && !isListDue(meta, now)) {
        outcomes.push({ id: meta.id, status: "not-modified" });
        allEnabledFresh = false;
        continue;
      }
      try {
        const fetched = await fetchListText(meta, fetchFn);
        if (fetched.kind === "not-modified") {
          meta.lastUpdated = new Date(now).toISOString();
          meta.lastError = null;
          outcomes.push({ id: meta.id, status: "not-modified" });
          allEnabledFresh = false;
          continue;
        }
        freshTexts.push(fetched.text);
        const { rules, report } = convertFilterText(fetched.text, {
          sourceId: meta.id,
          category,
          maxRules: DYNAMIC_BUDGET_SPLIT[category],
          maxRegexRules: REGEX_BUDGET_PER_CATEGORY[category],
          watchlist: POPULAR_DOMAIN_WATCHLIST,
        });
        if (rules.length === 0) throw new Error("conversion produced 0 rules");
        convertedPerList.push(rules);
        anyUpdated = true;
        meta.etag = fetched.etag;
        meta.lastModified = fetched.lastModified;
        meta.lastUpdated = new Date(now).toISOString();
        meta.expiresMs = report.expiresMs;
        meta.totalLines = report.totalLines;
        meta.convertedRules = rules.length;
        meta.skippedRules = report.unsupported + report.invalid + report.duplicatesDropped + report.cappedOut;
        meta.lastError = null;
        outcomes.push({ id: meta.id, status: "updated" });
      } catch (err) {
        categoryOk = false;
        allEnabledFresh = false;
        meta.lastError = err instanceof Error ? err.message : String(err);
        outcomes.push({ id: meta.id, status: "failed", error: meta.lastError });
      }
    }

    if (categoryOk && anyUpdated) {
      try {
        const merged = mergeCategoryRules(convertedPerList).slice(0, DYNAMIC_BUDGET_SPLIT[category]);
        const stored = await setDynamicRules(category, toStoredRules(merged));
        const { applied } = await applyDynamicRules(category, stored);
        appliedByCategory[category] = applied;
      } catch (err) {
        // Storage/DNR failure: stored rules in chrome.storage remain the
        // previously persisted set for the *applied* rules (apply is atomic);
        // record the error on the category's lists for visibility.
        const message = err instanceof Error ? err.message : String(err);
        for (const meta of categoryLists) meta.lastError = message;
        outcomes.push({ id: `${category}-apply`, status: "failed", error: message });
      }
    }
  }

  // Cosmetics: rebuild only when every enabled list delivered fresh content.
  if (allEnabledFresh && freshTexts.length > 0) {
    const parsed = freshTexts.map((t) => parseFilterList(t).lines);
    await setCosmeticIndex(buildCosmeticIndex(parsed));
  }

  await setFilterLists(metas);
  return { outcomes, appliedByCategory };
}
