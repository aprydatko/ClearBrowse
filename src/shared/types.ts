/** Shared data model for ClearBrowse. No chrome.* access in this module. */

export type Theme = "system" | "light" | "dark";

export interface Settings {
  /** Master switch: when false, no rules (ads, trackers, or cosmetics) apply. */
  protectionEnabled: boolean;
  adsEnabled: boolean;
  trackersEnabled: boolean;
  cosmeticEnabled: boolean;
  theme: Theme;
}

export const DEFAULT_SETTINGS: Settings = {
  protectionEnabled: true,
  adsEnabled: true,
  trackersEnabled: true,
  cosmeticEnabled: true,
  theme: "system",
};

/** Whitelist entries are bare hostnames, e.g. "example.com" (no scheme, no path). */
export type Whitelist = string[];

export type ListCategory = "ads" | "trackers";

export interface FilterListMeta {
  id: string;
  name: string;
  category: ListCategory;
  url: string;
  enabled: boolean;
  /** ISO timestamp of the last successful update, or null if never updated. */
  lastUpdated: string | null;
  /** HTTP validators for conditional revalidation. */
  etag: string | null;
  lastModified: string | null;
  /** Declared update interval from the list's own `Expires:` header, in ms. */
  expiresMs: number | null;
  /** Counts from the last successful parse/convert pass. */
  totalLines: number;
  convertedRules: number;
  skippedRules: number;
  /** Last update error message, or null after a success. */
  lastError: string | null;
}

/**
 * Cosmetic-rule index built from downloaded lists.
 * Keys are raw ABP domain parts: "" = generic (all sites), otherwise a
 * comma-separated domain list possibly containing `.*` wildcards.
 */
export interface CosmeticIndex {
  rules: Record<string, string[]>;
  exceptions: Record<string, string[]>;
}

export const EMPTY_COSMETIC_INDEX: CosmeticIndex = { rules: {}, exceptions: {} };

export interface DailyStats {
  /** Local calendar day, YYYY-MM-DD. */
  date: string;
  adsBlocked: number;
  trackersBlocked: number;
}

export interface Stats {
  adsBlocked: number;
  trackersBlocked: number;
  /** Per-hostname blocked counts. Capped in size by the statistics module. */
  perSite: Record<string, number>;
  /** Recent daily buckets, oldest first. */
  daily: DailyStats[];
}

export const EMPTY_STATS: Stats = {
  adsBlocked: 0,
  trackersBlocked: 0,
  perSite: {},
  daily: [],
};

export interface ExtensionState {
  settings: Settings;
  whitelist: Whitelist;
  /** Exact counts are available only in unpacked Chrome/Edge builds (see statistics.ts). */
  statsAvailable: boolean;
  stats: Stats;
}

export function totalBlocked(stats: Stats): number {
  return stats.adsBlocked + stats.trackersBlocked;
}
