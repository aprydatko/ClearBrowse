import { DEFAULT_FILTER_LISTS, DYNAMIC_BUDGET_SPLIT, SCHEMA_VERSION, STORAGE_PREFIX } from "../shared/constants.js";
import {
  DEFAULT_SETTINGS,
  EMPTY_COSMETIC_INDEX,
  EMPTY_STATS,
  type CosmeticIndex,
  type FilterListMeta,
  type ListCategory,
  type Settings,
  type Stats,
  type Whitelist,
} from "../shared/types.js";
import { isSafeSelector } from "../filters/cosmetic-index.js";
import { isValidHostname, normalizeHostname } from "../shared/utils.js";

/**
 * Typed, versioned wrapper over chrome.storage.local.
 *
 * Keys: `${STORAGE_PREFIX}<name>` holding `{ version, value }` envelopes so a
 * future schema migration is possible. Every read validates and falls back to
 * defaults rather than trusting whatever is in storage — a corrupted entry
 * must never crash the worker or silently disable protection defaults.
 */

const KEYS = {
  settings: `${STORAGE_PREFIX}settings`,
  whitelist: `${STORAGE_PREFIX}whitelist`,
  stats: `${STORAGE_PREFIX}stats`,
  filterLists: `${STORAGE_PREFIX}filterLists`,
  dynamicAds: `${STORAGE_PREFIX}dynamicAds`,
  dynamicTrackers: `${STORAGE_PREFIX}dynamicTrackers`,
  cosmeticIndex: `${STORAGE_PREFIX}cosmeticIndex`,
} as const;

/** A converted DNR rule as persisted for later (re)application by the rule manager.
 *  IDs are assigned by the manager at apply time, never stored. */
export interface StoredRule {
  action: { type: string };
  condition: Record<string, unknown>;
  priority: number;
}

export function createDefaultFilterLists(): FilterListMeta[] {
  return DEFAULT_FILTER_LISTS.map((l) => ({
    id: l.id,
    name: l.name,
    category: l.category,
    url: l.url,
    enabled: l.enabled,
    lastUpdated: null,
    etag: null,
    lastModified: null,
    expiresMs: null,
    totalLines: 0,
    convertedRules: 0,
    skippedRules: 0,
    lastError: null,
  }));
}

export function sanitizeStoredRules(raw: unknown, max: number): StoredRule[] {
  if (!Array.isArray(raw)) return [];
  const out: StoredRule[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const rec = entry as Record<string, unknown>;
    const action = rec["action"] as { type?: unknown } | undefined;
    const condition = rec["condition"] as Record<string, unknown> | undefined;
    if (typeof action?.type !== "string" || typeof condition !== "object" || condition === null) continue;
    const priority = typeof rec["priority"] === "number" && rec["priority"] > 0 ? rec["priority"] : 1;
    out.push({ action: { type: action.type }, condition, priority });
    if (out.length >= max) break;
  }
  return out;
}

const DYNAMIC_KEYS: Record<ListCategory, string> = {
  ads: KEYS.dynamicAds,
  trackers: KEYS.dynamicTrackers,
};

export async function getDynamicRules(category: ListCategory): Promise<StoredRule[]> {
  return sanitizeStoredRules(await readEnvelope<unknown>(DYNAMIC_KEYS[category]), DYNAMIC_BUDGET_SPLIT[category]);
}

export async function setDynamicRules(category: ListCategory, rules: StoredRule[]): Promise<StoredRule[]> {
  const clean = sanitizeStoredRules(rules, DYNAMIC_BUDGET_SPLIT[category]);
  await writeEnvelope(DYNAMIC_KEYS[category], clean);
  return clean;
}

interface Envelope<T> {
  version: number;
  value: T;
}

async function readEnvelope<T>(key: string): Promise<T | null> {
  const stored = await chrome.storage.local.get(key);
  const raw = stored[key] as Envelope<T> | undefined;
  if (!raw || typeof raw !== "object" || typeof raw.version !== "number" || !("value" in raw)) {
    return null;
  }
  // Phase 1 writes SCHEMA_VERSION only; future migrations branch here.
  if (raw.version !== SCHEMA_VERSION) return null;
  return raw.value;
}

async function writeEnvelope<T>(key: string, value: T): Promise<void> {
  const envelope: Envelope<T> = { version: SCHEMA_VERSION, value };
  await chrome.storage.local.set({ [key]: envelope });
}

/** Sanitize an untrusted settings object into a complete Settings. */
export function sanitizeSettings(raw: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  if (typeof raw !== "object" || raw === null) return out;
  const rec = raw as Record<string, unknown>;
  for (const key of ["protectionEnabled", "adsEnabled", "trackersEnabled", "cosmeticEnabled"] as const) {
    if (typeof rec[key] === "boolean") out[key] = rec[key];
  }
  const theme = rec["theme"];
  if (theme === "system" || theme === "light" || theme === "dark") out.theme = theme;
  return out;
}

export function sanitizeWhitelist(raw: unknown): Whitelist {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const host = normalizeHostname(entry);
    if (isValidHostname(host)) seen.add(host);
  }
  return [...seen];
}

export function sanitizeStats(raw: unknown): Stats {
  if (typeof raw !== "object" || raw === null) return structuredClone(EMPTY_STATS);
  const rec = raw as Record<string, unknown>;
  const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  const perSite: Record<string, number> = {};
  if (typeof rec["perSite"] === "object" && rec["perSite"] !== null) {
    for (const [host, n] of Object.entries(rec["perSite"] as Record<string, unknown>)) {
      if (isValidHostname(host)) perSite[host] = count(n);
    }
  }
  const daily = Array.isArray(rec["daily"])
    ? (rec["daily"] as unknown[])
        .filter(
          (d): d is { date: string; adsBlocked: number; trackersBlocked: number } =>
            typeof d === "object" && d !== null && typeof (d as { date?: unknown }).date === "string",
        )
        .map((d) => ({ date: d.date, adsBlocked: count(d.adsBlocked), trackersBlocked: count(d.trackersBlocked) }))
    : [];
  return { adsBlocked: count(rec["adsBlocked"]), trackersBlocked: count(rec["trackersBlocked"]), perSite, daily };
}

export async function getSettings(): Promise<Settings> {
  return sanitizeSettings(await readEnvelope<unknown>(KEYS.settings));
}

export async function setSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = sanitizeSettings({ ...(await getSettings()), ...patch });
  await writeEnvelope(KEYS.settings, next);
  return next;
}

export async function getWhitelist(): Promise<Whitelist> {
  return sanitizeWhitelist(await readEnvelope<unknown>(KEYS.whitelist));
}

export async function setWhitelist(whitelist: Whitelist): Promise<Whitelist> {
  const clean = sanitizeWhitelist(whitelist);
  await writeEnvelope(KEYS.whitelist, clean);
  return clean;
}

export async function addToWhitelist(hostname: string): Promise<Whitelist> {
  const host = normalizeHostname(hostname);
  if (!isValidHostname(host)) return getWhitelist();
  const current = await getWhitelist();
  if (current.includes(host)) return current;
  return setWhitelist([...current, host]);
}

export async function removeFromWhitelist(hostname: string): Promise<Whitelist> {
  const host = normalizeHostname(hostname);
  const current = await getWhitelist();
  return setWhitelist(current.filter((h) => h !== host));
}

export async function getStats(): Promise<Stats> {
  return sanitizeStats(await readEnvelope<unknown>(KEYS.stats));
}

export async function setStats(stats: Stats): Promise<Stats> {
  const clean = sanitizeStats(stats);
  await writeEnvelope(KEYS.stats, clean);
  return clean;
}

export async function getFilterLists(): Promise<FilterListMeta[]> {
  const raw = await readEnvelope<unknown>(KEYS.filterLists);
  return Array.isArray(raw) && raw.length > 0 ? (raw as FilterListMeta[]) : createDefaultFilterLists();
}

export async function setFilterLists(lists: FilterListMeta[]): Promise<void> {
  await writeEnvelope(KEYS.filterLists, lists);
}

const MAX_COSMETIC_SELECTORS_PER_KEY = 300;
const MAX_COSMETIC_TOTAL = 30_000;

export function sanitizeCosmeticIndex(raw: unknown): CosmeticIndex {
  const out: CosmeticIndex = { rules: {}, exceptions: {} };
  if (typeof raw !== "object" || raw === null) return out;
  let total = 0;
  for (const side of ["rules", "exceptions"] as const) {
    const section = (raw as Record<string, unknown>)[side];
    if (typeof section !== "object" || section === null) continue;
    for (const [key, value] of Object.entries(section as Record<string, unknown>)) {
      if (!Array.isArray(value)) continue;
      const selectors: string[] = [];
      for (const entry of value) {
        if (typeof entry !== "string") continue;
        const sel = entry.trim();
        if (!isSafeSelector(sel) || selectors.includes(sel)) continue;
        if (selectors.length >= MAX_COSMETIC_SELECTORS_PER_KEY || total >= MAX_COSMETIC_TOTAL) break;
        selectors.push(sel);
        total++;
      }
      if (selectors.length > 0) out[side][key] = selectors;
    }
  }
  return out;
}

export async function getCosmeticIndex(): Promise<CosmeticIndex> {
  const raw = await readEnvelope<unknown>(KEYS.cosmeticIndex);
  return raw === null ? structuredClone(EMPTY_COSMETIC_INDEX) : sanitizeCosmeticIndex(raw);
}

export async function setCosmeticIndex(index: CosmeticIndex): Promise<CosmeticIndex> {
  const clean = sanitizeCosmeticIndex(index);
  await writeEnvelope(KEYS.cosmeticIndex, clean);
  return clean;
}

/** Write defaults for any missing keys. Safe to call on every startup/install. */
export async function initializeStorage(): Promise<void> {
  const existing = await chrome.storage.local.get(Object.values(KEYS));
  const writes: Record<string, Envelope<unknown>> = {};
  if (!(KEYS.settings in existing)) writes[KEYS.settings] = { version: SCHEMA_VERSION, value: DEFAULT_SETTINGS };
  if (!(KEYS.whitelist in existing)) writes[KEYS.whitelist] = { version: SCHEMA_VERSION, value: [] };
  if (!(KEYS.stats in existing)) writes[KEYS.stats] = { version: SCHEMA_VERSION, value: EMPTY_STATS };
  if (!(KEYS.filterLists in existing)) {
    writes[KEYS.filterLists] = { version: SCHEMA_VERSION, value: createDefaultFilterLists() };
  }
  if (!(KEYS.dynamicAds in existing)) writes[KEYS.dynamicAds] = { version: SCHEMA_VERSION, value: [] };
  if (!(KEYS.dynamicTrackers in existing)) writes[KEYS.dynamicTrackers] = { version: SCHEMA_VERSION, value: [] };
  if (!(KEYS.cosmeticIndex in existing)) writes[KEYS.cosmeticIndex] = { version: SCHEMA_VERSION, value: EMPTY_COSMETIC_INDEX };
  if (Object.keys(writes).length > 0) await chrome.storage.local.set(writes);
}

export { KEYS as STORAGE_KEYS };
