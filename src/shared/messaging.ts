import type { ExtensionState, FilterListMeta, Settings, Theme, Whitelist } from "./types.js";

/**
 * Typed messages between popup/options/content script and the background
 * service worker. The background is the single writer of settings/whitelist
 * state; pages never write storage keys directly for these.
 */
export interface SessionStatsSnapshot {
  adsBlocked: number;
  trackersBlocked: number;
  totalBlocked: number;
}

export interface FilterUpdateSummary {
  outcomes: Array<{ id: string; status: "updated" | "not-modified" | "failed"; error?: string }>;
  appliedByCategory: Partial<Record<"ads" | "trackers", number>>;
}

export type Message =
  | { type: "getState" }
  | { type: "ping" }
  | { type: "setSettings"; patch: Partial<Settings> }
  | { type: "addToWhitelist"; hostname: string }
  | { type: "removeFromWhitelist"; hostname: string }
  | { type: "getWhitelist" }
  | { type: "getSessionStats" }
  | { type: "resetStats" }
  | { type: "getDiagnostics" }
  | { type: "getCosmeticSelectors"; hostname: string }
  | { type: "updateFilterLists" };

export interface Diagnostics {
  statsAvailable: boolean;
  maxDynamicRules: number;
  maxRegexRules: number;
  availableStaticRules: number | null;
  maxEnabledStaticRulesets: number;
  filterLists: FilterListMeta[];
  /** Worker-memory matched-event counters (diagnosing the stats pipeline). */
  matchedEventsReceived: number;
  matchedEventsByRuleset: Record<string, number>;
}

export type MessageResponse =
  | { ok: true; state: ExtensionState }
  | { ok: true; whitelist: Whitelist }
  | { ok: true; sessionStats: SessionStatsSnapshot }
  | { ok: true; diagnostics: Diagnostics }
  | { ok: true; selectors: string[] }
  | { ok: true; updateSummary: FilterUpdateSummary }
  | { ok: true; pong: true }
  | { ok: false; error: string };

const THEMES: Theme[] = ["system", "light", "dark"];

export function isValidSettingsPatch(raw: unknown): Partial<Settings> | null {
  if (typeof raw !== "object" || raw === null) return null;
  const patch: Partial<Settings> = {};
  const rec = raw as Record<string, unknown>;
  for (const key of ["protectionEnabled", "adsEnabled", "trackersEnabled", "cosmeticEnabled"] as const) {
    if (typeof rec[key] === "boolean") patch[key] = rec[key];
  }
  if (typeof rec["theme"] === "string" && (THEMES as string[]).includes(rec["theme"])) {
    patch.theme = rec["theme"] as Theme;
  }
  return patch;
}

export function isValidMessage(raw: unknown): raw is Message {
  if (typeof raw !== "object" || raw === null) return false;
  const rec = raw as Record<string, unknown>;
  switch (rec["type"]) {
    case "getState":
    case "ping":
    case "getWhitelist":
    case "getSessionStats":
    case "resetStats":
    case "getDiagnostics":
    case "updateFilterLists":
      return true;
    case "getCosmeticSelectors":
      return typeof rec["hostname"] === "string" && (rec["hostname"] as string).length > 0;
    case "setSettings":
      return isValidSettingsPatch(rec["patch"]) !== null;
    case "addToWhitelist":
    case "removeFromWhitelist":
      return typeof rec["hostname"] === "string" && (rec["hostname"] as string).length > 0;
    default:
      return false;
  }
}

/**
 * Send a message to the background worker and unwrap its response.
 *
 * Chrome resolves `undefined` (not a rejection) when no receiver responds —
 * e.g. the service worker is restarting/reloading while a popup is open.
 * Normalizing that here is the single fix for the observed
 * "Uncaught (in promise) TypeError: Cannot read properties of undefined
 * (reading 'ok')" at every popup/options call site: they all dereference
 * `.ok` on this result. Malformed responses are likewise converted to a
 * well-formed error instead of being trusted.
 */
export async function sendMessage<T extends Message>(message: T): Promise<MessageResponse> {
  try {
    const raw: unknown = await chrome.runtime.sendMessage(message);
    if (typeof raw !== "object" || raw === null || typeof (raw as { ok?: unknown }).ok !== "boolean") {
      return { ok: false, error: "No response from the ClearBrowse background worker." };
    }
    return raw as MessageResponse;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function onMessage(
  handler: (message: Message) => Promise<MessageResponse>,
): void {
  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!isValidMessage(message)) return undefined;
    handler(message).then(sendResponse, (err: unknown) =>
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) } satisfies MessageResponse),
    );
    return true; // async response
  });
}
