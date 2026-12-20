/** Central constants. Browser DNR limits are read at runtime where possible;
 *  these values are only fallbacks/caps chosen for our own rule budgeting. */

export const STORAGE_PREFIX = "clearbrowse:v1:";
export const SCHEMA_VERSION = 1;

/** Upper bound on dynamic rules we will ever install (Chrome allows 30,000
 *  "safe" dynamic rules; we stay below that to leave headroom). */
export const MAX_DYNAMIC_RULES_BUDGET = 28_000;

/** Regex rules are capped by the browser at 1,000 across all rulesets. */
export const MAX_REGEX_RULES_BUDGET = 900;

/** Priority ladder (higher wins in DNR matching):
 *  whitelist (1000) > $important exceptions (950) > exceptions (900)
 *  > $important blocks (10) > normal blocks (1). */
export const WHITELIST_RULE_PRIORITY = 1000;
export const IMPORTANT_EXCEPTION_PRIORITY = 950;
export const EXCEPTION_RULE_PRIORITY = 900;
export const IMPORTANT_BLOCK_PRIORITY = 10;
export const BLOCK_RULE_PRIORITY = 1;

/** Fixed dynamic-rule ID ranges, partitioned per purpose so a list/category
 *  can be removed and replaced independently in one updateDynamicRules call. */
export const RULE_ID_RANGES = {
  whitelist: { start: 1, end: 9_999 },
  adsDynamic: { start: 100_000, end: 129_999 },
  trackersDynamic: { start: 200_000, end: 229_999 },
  userDynamic: { start: 300_000, end: 399_999 },
} as const;

/** How often the background worker checks filter lists for updates. */
export const FILTER_UPDATE_ALARM = "clearbrowse:filter-update";
/** Chrome alarms cannot fire more often than every 30 seconds; in practice we
 *  check hourly and let each list's own expiry gate the actual download. */
export const FILTER_UPDATE_PERIOD_MINUTES = 60;

/** Ads/trackers split of the dynamic-rule budget (whitelist rules excluded). */
export const DYNAMIC_BUDGET_SPLIT: Record<"ads" | "trackers", number> = {
  ads: 19_000,
  trackers: 9_000,
};

/** Default filter subscriptions. URLs are fetched over HTTPS only. */
export const DEFAULT_FILTER_LISTS = [
  {
    id: "easylist",
    name: "EasyList",
    category: "ads" as const,
    url: "https://easylist.to/easylist/easylist.txt",
    enabled: true,
  },
  {
    id: "easyprivacy",
    name: "EasyPrivacy",
    category: "trackers" as const,
    url: "https://easylist.to/easylist/easyprivacy.txt",
    enabled: true,
  },
];

/**
 * Well-known ad/tracker domains used for coverage validation (Phase 2.1).
 * Rules mentioning these domains are prioritised *within their allocation
 * bucket* — a domain is only ever included when a valid converted source rule
 * mentioning it actually exists; missing domains are reported, never invented.
 */
export const POPULAR_DOMAIN_WATCHLIST: readonly string[] = [
  "doubleclick.net",
  "googlesyndication.com",
  "googleadservices.com",
  "criteo.com",
  "amazon-adsystem.com",
  "adnxs.com",
  "google-analytics.com",
  "scorecardresearch.com",
  "connect.facebook.net",
  "adsafeprotected.com",
];

/**
 * Phase 2.1 rank-reserved allocation: share of the *non-regex* category budget
 * reserved per bucket. Leftover from under-filled buckets is redistributed in
 * the order rank0 → rank1 → rank2 → exceptions → rank3, so the full budget is
 * still used when a bucket's pool is smaller than its quota. Regex rules are
 * reserved separately (count-based, capped by the caller) because they have
 * their own browser-side limit.
 */
export const ALLOCATION_SHARES = {
  exceptions: 0.08,
  rank0: 0.44,
  rank1: 0.32,
  rank2: 0.13,
  rank3: 0.03,
} as const;

/** Maximum accepted filter-list download size (bytes). Protects memory in the
 *  short-lived service worker; EasyList/EasyPrivacy are well below this. */
export const MAX_FILTER_LIST_BYTES = 10 * 1024 * 1024;

/** Cap on generic (all-sites) cosmetic selectors applied per page. */
export const MAX_GENERIC_COSMETIC_RULES_PER_PAGE = 500;

/** Cap on per-hostname entries kept in statistics.perSite. */
export const MAX_TRACKED_SITES = 500;

/** How many daily buckets are retained in persistent statistics. */
export const DAILY_STATS_RETENTION_DAYS = 90;

/** Debounce window for batched statistics writes to storage. */
export const STATS_FLUSH_DELAY_MS = 1_500;
