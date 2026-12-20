import { FILTER_UPDATE_ALARM, FILTER_UPDATE_PERIOD_MINUTES } from "../shared/constants.js";
import { isValidSettingsPatch, onMessage, type Message, type MessageResponse } from "../shared/messaging.js";
import type { ExtensionState } from "../shared/types.js";
import { normalizeHostname, toWhitelistHostname } from "../shared/utils.js";
import { selectorsForHostname } from "../filters/cosmetic-index.js";
import { updateFilterLists } from "../filters/filter-manager.js";
import {
  addToWhitelist,
  getCosmeticIndex,
  getFilterLists,
  getSettings,
  getStats,
  getWhitelist,
  initializeStorage,
  removeFromWhitelist,
  setSettings,
} from "../storage/storage.js";
import { getBrowserCapabilities, syncAllRules, syncWhitelistRules } from "./rule-manager.js";
import {
  matchedEventDiagnostics,
  persistentRecorder,
  registerSessionStatsListener,
  sessionCounter,
} from "./statistics.js";

/**
 * Background service worker (Phase 1).
 *
 * Responsibilities now: initialize storage, register the periodic filter-update
 * alarm (the update pipeline itself lands in Phase 5 and is the alarm's only
 * consumer), and answer typed messages from popup/options/content script.
 * Rule application (rule-manager) and filter updates replace/augment this
 * file in later phases without changing the messaging contract.
 *
 * Statistics note (approved Option B): exact per-rule counts are only
 * available to unpacked extensions via onRuleMatchedDebug, so statsAvailable
 * is true only for unpacked installs. Production correctly reports false and
 * the UI explains why instead of showing invented numbers. No webRequest
 * permission is requested for statistics.
 */

async function buildState(): Promise<ExtensionState> {
  const [settings, whitelist, stats] = await Promise.all([getSettings(), getWhitelist(), getStats()]);
  const manifest = chrome.runtime.getManifest();
  const statsAvailable = !("update_url" in manifest); // unpacked installs have no update_url
  return { settings, whitelist, statsAvailable, stats };
}

async function handle(msg: Message): Promise<MessageResponse> {
  switch (msg.type) {
    case "ping":
      return { ok: true, pong: true };
    case "getState":
      return { ok: true, state: await buildState() };
    case "getWhitelist":
      return { ok: true, whitelist: await getWhitelist() };
    case "getSessionStats":
      return { ok: true, sessionStats: sessionCounter.snapshot() };
    case "getCosmeticSelectors": {
      const host = normalizeHostname(msg.hostname);
      const index = await getCosmeticIndex();
      return { ok: true, selectors: selectorsForHostname(index, host) };
    }
    case "updateFilterLists": {
      const summary = await updateFilterLists({ force: true });
      return { ok: true, updateSummary: summary };
    }
    case "resetStats": {
      await persistentRecorder.reset();
      sessionCounter.reset();
      return { ok: true, state: await buildState() };
    }
    case "getDiagnostics": {
      const [capabilities, filterLists, state] = await Promise.all([
        getBrowserCapabilities(),
        getFilterLists(),
        buildState(),
      ]);
      return {
        ok: true,
        diagnostics: {
          statsAvailable: state.statsAvailable,
          maxDynamicRules: capabilities.maxDynamicRules,
          maxRegexRules: capabilities.maxRegexRules,
          availableStaticRules: capabilities.availableStaticRules,
          maxEnabledStaticRulesets: capabilities.maxEnabledStaticRulesets,
          filterLists,
          matchedEventsReceived: matchedEventDiagnostics.received,
          matchedEventsByRuleset: { ...matchedEventDiagnostics.byRuleset },
        },
      };
    }
    case "setSettings": {
      // Re-sanitize here as well as in storage: never trust the sender.
      const patch = isValidSettingsPatch(msg.patch) ?? {};
      await setSettings(patch);
      await syncAllRules(); // protection/category toggles take effect immediately
      return { ok: true, state: await buildState() };
    }
    case "addToWhitelist":
    case "removeFromWhitelist": {
      const host = typeof msg.hostname === "string" ? toWhitelistHostname(msg.hostname) : null;
      if (!host) return { ok: false, error: "Invalid hostname." };
      if (msg.type === "addToWhitelist") await addToWhitelist(host);
      else await removeFromWhitelist(host);
      await syncWhitelistRules(); // allow-rules (priority 1000) apply immediately
      return { ok: true, state: await buildState() };
    }
    default:
      return { ok: false, error: "Unknown message." };
  }
}

async function onWake(): Promise<void> {
  await initializeStorage();
  await chrome.alarms.create(FILTER_UPDATE_ALARM, { periodInMinutes: FILTER_UPDATE_PERIOD_MINUTES });
  await syncAllRules();
}

chrome.runtime.onInstalled.addListener(() => {
  void onWake();
});

chrome.runtime.onStartup.addListener(() => {
  void onWake();
});

// Hourly alarm: the filter manager itself decides per list whether its
// declared expiry has passed (304/ETag revalidation), so this stays cheap.
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === FILTER_UPDATE_ALARM) {
    void updateFilterLists().catch(() => undefined);
  }
});

onMessage((message) => handle(message));

// Session statistics via DNR debug events: fires only for unpacked installs
// (see statistics.ts). Registration is guarded; packaged builds simply never
// receive events and the popup reports stats as unavailable there.
registerSessionStatsListener();
