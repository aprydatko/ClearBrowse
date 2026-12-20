import {
  DAILY_STATS_RETENTION_DAYS,
  MAX_TRACKED_SITES,
  RULE_ID_RANGES,
  STATS_FLUSH_DELAY_MS,
} from "../shared/constants.js";
import type { ListCategory, Stats } from "../shared/types.js";
import { EMPTY_STATS } from "../shared/types.js";
import { dateKey, hostnameFromUrl } from "../shared/utils.js";
import { getStats, setStats } from "../storage/storage.js";

/**
 * Statistics (Phase 4: persistent; Phase 3: session).
 *
 * Event source is `chrome.declarativeNetRequest.onRuleMatchedDebug`, available
 * only in unpacked Chrome/Edge builds with `declarativeNetRequestFeedback`.
 * Firefox does not implement this event and its build excludes the listener.
 * Other packaged builds receive no events; the UI reports statistics as
 * unavailable rather than showing fabricated zeroes. No webRequest permission
 * is used.
 *
 * Two layers:
 *  - SessionCounter: in-memory counts since this worker started (popup).
 *  - PersistentStatsRecorder: all-time totals + per-site counts + daily
 *    buckets persisted to chrome.storage.local, written in debounced batches
 *    (never one storage write per request). Data never leaves the device.
 *
 * Categorization: static rules by ruleset ID, dynamic rules by fixed ID
 * ranges. Whitelist/user rules are not counted. Matched-rule payloads carry
 * no action field, so a matched exception rule inside a category ruleset is
 * counted with its category (dev/unpacked approximation, documented).
 */

export interface SessionStats {
  adsBlocked: number;
  trackersBlocked: number;
}

export interface MatchedRuleLike {
  ruleId: number;
  rulesetId: string;
}

const DYNAMIC_CATEGORY_BY_RANGE: Array<{ category: ListCategory; start: number; end: number }> = [
  { category: "ads", start: RULE_ID_RANGES.adsDynamic.start, end: RULE_ID_RANGES.adsDynamic.end },
  { category: "trackers", start: RULE_ID_RANGES.trackersDynamic.start, end: RULE_ID_RANGES.trackersDynamic.end },
];

export function categorizeMatchedRule(rule: MatchedRuleLike): ListCategory | null {
  if (rule.rulesetId === "ads_static") return "ads";
  if (rule.rulesetId === "trackers_static") return "trackers";
  for (const range of DYNAMIC_CATEGORY_BY_RANGE) {
    if (rule.ruleId >= range.start && rule.ruleId <= range.end) return range.category;
  }
  return null; // whitelist (1-9999), user rules, unknown rulesets
}

export class SessionCounter {
  private ads = 0;
  private trackers = 0;

  record(rule: MatchedRuleLike): void {
    const category = categorizeMatchedRule(rule);
    if (category === "ads") this.ads++;
    else if (category === "trackers") this.trackers++;
  }

  snapshot(): SessionStats & { totalBlocked: number } {
    return {
      adsBlocked: this.ads,
      trackersBlocked: this.trackers,
      totalBlocked: this.ads + this.trackers,
    };
  }

  reset(): void {
    this.ads = 0;
    this.trackers = 0;
  }
}

/** Process-wide session counter for this worker instance. */
export const sessionCounter = new SessionCounter();

/** Pure state transition: apply one blocked event to persistent stats. */
export function applyStatsEvent(
  stats: Stats,
  category: ListCategory,
  hostname: string | null,
  today: string,
): Stats {
  const next: Stats = {
    adsBlocked: stats.adsBlocked + (category === "ads" ? 1 : 0),
    trackersBlocked: stats.trackersBlocked + (category === "trackers" ? 1 : 0),
    perSite: { ...stats.perSite },
    daily: stats.daily.map((d) => ({ ...d })),
  };
  if (hostname) {
    next.perSite[hostname] = (next.perSite[hostname] ?? 0) + 1;
    // Cap tracked sites: evict oldest-inserted entries beyond the limit.
    const keys = Object.keys(next.perSite);
    if (keys.length > MAX_TRACKED_SITES) {
      for (const old of keys.slice(0, keys.length - MAX_TRACKED_SITES)) delete next.perSite[old];
    }
  }
  let bucket = next.daily.find((d) => d.date === today);
  if (!bucket) {
    bucket = { date: today, adsBlocked: 0, trackersBlocked: 0 };
    next.daily.push(bucket);
  }
  if (category === "ads") bucket.adsBlocked++;
  else bucket.trackersBlocked++;
  return pruneDaily(next);
}

/** Keep only the most recent `retentionDays` daily buckets (sorted by date). */
export function pruneDaily(stats: Stats, retentionDays = DAILY_STATS_RETENTION_DAYS): Stats {
  if (stats.daily.length <= retentionDays) return stats;
  const sorted = [...stats.daily].sort((a, b) => a.date.localeCompare(b.date));
  return { ...stats, daily: sorted.slice(sorted.length - retentionDays) };
}

interface RecorderDeps {
  load: () => Promise<Stats>;
  save: (stats: Stats) => Promise<Stats>;
}

const defaultDeps: RecorderDeps = { load: getStats, save: setStats };

export class PersistentStatsRecorder {
  private cache: Stats | null = null;
  private loadPromise: Promise<Stats> | null = null;
  private queue: Promise<void> = Promise.resolve();
  private dirty = false;
  private dirtySinceFlush = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly deps: RecorderDeps = defaultDeps,
    private readonly flushDelayMs: number = STATS_FLUSH_DELAY_MS,
  ) {}

  /** Single shared load: concurrent first events must all apply onto the same
   *  loaded snapshot. (Phase 4 bug found in diagnosis: every concurrent
   *  record() loaded its own snapshot and last-writer-won, losing burst
   *  counts — 4 events persisted as 1.) */
  private ensureLoaded(): Promise<Stats> {
    if (this.cache) return Promise.resolve(this.cache);
    if (!this.loadPromise) {
      this.loadPromise = this.deps.load().then((loaded) => {
        this.cache = pruneDaily(loaded);
        return this.cache;
      });
    }
    return this.loadPromise;
  }

  record(category: ListCategory, hostname: string | null, today: string = dateKey()): Promise<void> {
    // Serialize mutations through a queue so concurrent events can never
    // overwrite each other's increments.
    this.queue = this.queue.then(async () => {
      const loaded = await this.ensureLoaded();
      this.cache = applyStatsEvent(loaded, category, hostname, today);
      this.dirty = true;
      this.dirtySinceFlush++;
      if (this.dirtySinceFlush >= 100) {
        void this.flush();
      } else {
        this.scheduleFlush();
      }
    });
    return this.queue;
  }

  /** Throttle (not debounce): schedule once per window. A continuous event
   *  stream must not postpone the write indefinitely — the worker may be
   *  terminated with dirty, unflushed counts. */
  private scheduleFlush(): void {
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.flushDelayMs);
  }

  async flush(): Promise<void> {
    await this.queue;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.dirty || !this.cache) return;
    const toSave = this.cache;
    this.dirty = false;
    this.dirtySinceFlush = 0;
    const saved = await this.deps.save(toSave);
    // Records applied while the save was in flight live in a newer cache
    // object; only adopt the saved snapshot if nothing newer superseded it.
    if (this.cache === toSave) this.cache = saved;
  }

  async reset(): Promise<void> {
    await this.queue;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.dirty = false;
    this.dirtySinceFlush = 0;
    this.cache = await this.deps.save(structuredClone(EMPTY_STATS));
    this.loadPromise = Promise.resolve(this.cache);
  }

  async peek(): Promise<Stats> {
    await this.queue;
    return structuredClone(await this.ensureLoaded());
  }
}

/** Process-wide persistent recorder (storage-backed). */
export const persistentRecorder = new PersistentStatsRecorder();

/** Lightweight diagnostics for the stats pipeline (worker-memory only):
 *  how many debug events arrived and under which ruleset IDs. Exposed via
 *  the getDiagnostics message so support/debugging can tell "browser never
 *  fired the event" apart from "pipeline dropped it" without console spam. */
export const matchedEventDiagnostics = {
  received: 0,
  byRuleset: {} as Record<string, number>,
  reset(): void {
    this.received = 0;
    this.byRuleset = {};
  },
};

let listenerRegistered = false;

/** Register the debug listener if the API exists. Safe to call repeatedly and
 *  in environments without the API (tests, older browsers). */
export function registerSessionStatsListener(
  counter: SessionCounter = sessionCounter,
  recorder: PersistentStatsRecorder = persistentRecorder,
): boolean {
  if (listenerRegistered) return true;
  const event = (
    chrome.declarativeNetRequest as unknown as {
      onRuleMatchedDebug?: {
        addListener: (fn: (info: { rule: MatchedRuleLike; request: { url?: string } }) => void) => void;
      };
    }
  ).onRuleMatchedDebug;
  if (!event || typeof event.addListener !== "function") return false;
  event.addListener((info) => {
    matchedEventDiagnostics.received++;
    const rs = info.rule.rulesetId;
    matchedEventDiagnostics.byRuleset[rs] = (matchedEventDiagnostics.byRuleset[rs] ?? 0) + 1;
    counter.record(info.rule);
    const category = categorizeMatchedRule(info.rule);
    if (category) {
      void recorder.record(category, hostnameFromUrl(info.request?.url)).catch(() => undefined);
    }
  });
  listenerRegistered = true;
  return true;
}
