import { SCHEMA_VERSION } from "../shared/constants.js";
import { sendMessage } from "../shared/messaging.js";
import type { ExtensionState, Settings, Theme } from "../shared/types.js";
import { dateKey, toWhitelistHostname } from "../shared/utils.js";
import "./options.css";
import { summarizeStats } from "./stats-view.js";

/**
 * Options page: protection toggles, theme, whitelist management, persistent
 * statistics with reset, filter subscriptions with manual update, and
 * diagnostics. Every control writes through the background worker and
 * reflects stored state on render — no placeholder controls.
 */

type ToggleKind = "protectionEnabled" | "adsEnabled" | "trackersEnabled" | "cosmeticEnabled";

const el = {
  icon: document.getElementById("brand-icon") as HTMLImageElement | null,
  error: document.getElementById("page-error"),
  protection: document.getElementById("protection-toggle") as HTMLInputElement | null,
  ads: document.getElementById("ads-toggle") as HTMLInputElement | null,
  trackers: document.getElementById("trackers-toggle") as HTMLInputElement | null,
  cosmetic: document.getElementById("cosmetic-toggle") as HTMLInputElement | null,
  theme: document.getElementById("theme-select") as HTMLSelectElement | null,
  wlForm: document.getElementById("whitelist-form") as HTMLFormElement | null,
  wlInput: document.getElementById("whitelist-input") as HTMLInputElement | null,
  wlError: document.getElementById("whitelist-error"),
  wlList: document.getElementById("whitelist-list"),
  wlEmpty: document.getElementById("whitelist-empty"),
  statsUnavailable: document.getElementById("stats-unavailable"),
  statsBody: document.getElementById("stats-body"),
  statTotal: document.getElementById("stat-total"),
  statAds: document.getElementById("stat-ads"),
  statTrackers: document.getElementById("stat-trackers"),
  statToday: document.getElementById("stat-today"),
  topSites: document.getElementById("top-sites"),
  topSitesEmpty: document.getElementById("top-sites-empty"),
  recentDays: document.getElementById("recent-days"),
  recentDaysEmpty: document.getElementById("recent-days-empty"),
  resetBtn: document.getElementById("reset-stats") as HTMLButtonElement | null,
  schema: document.getElementById("schema-version"),
  diagStatic: document.getElementById("diag-static"),
  diagMatched: document.getElementById("diag-matched"),
  filterList: document.getElementById("filter-list"),
  filterListEmpty: document.getElementById("filter-list-empty"),
  updateFiltersBtn: document.getElementById("update-filters") as HTMLButtonElement | null,
  filterStatus: document.getElementById("filter-update-status"),
};

let state: ExtensionState | null = null;
let resetArmed = false;
let resetTimer: ReturnType<typeof setTimeout> | null = null;

function applyTheme(theme: Theme): void {
  document.documentElement.dataset["theme"] = theme;
}

function showPageError(message: string | null): void {
  if (!el.error) return;
  el.error.hidden = message === null;
  el.error.textContent = message ?? "";
}

function showWhitelistError(message: string | null): void {
  if (!el.wlError) return;
  el.wlError.hidden = message === null;
  el.wlError.textContent = message ?? "";
}

function renderToggles(settings: Settings): void {
  applyTheme(settings.theme);
  if (el.theme) el.theme.value = settings.theme;
  const categoryDisabled = !settings.protectionEnabled;
  if (el.protection) { el.protection.checked = settings.protectionEnabled; el.protection.disabled = false; }
  if (el.ads) { el.ads.checked = settings.adsEnabled; el.ads.disabled = categoryDisabled; }
  if (el.trackers) { el.trackers.checked = settings.trackersEnabled; el.trackers.disabled = categoryDisabled; }
  if (el.cosmetic) { el.cosmetic.checked = settings.cosmeticEnabled; el.cosmetic.disabled = categoryDisabled; }
}

function renderWhitelist(whitelist: string[]): void {
  if (!el.wlList) return;
  el.wlList.replaceChildren();
  for (const host of whitelist) {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = host;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn remove-btn";
    remove.textContent = "Remove";
    remove.dataset["hostname"] = host;
    remove.setAttribute("aria-label", `Remove ${host} from whitelist`);
    li.append(name, remove);
    el.wlList.append(li);
  }
  if (el.wlEmpty) el.wlEmpty.hidden = whitelist.length > 0;
}

function renderStats(current: ExtensionState): void {
  const available = current.statsAvailable;
  if (el.statsUnavailable) el.statsUnavailable.hidden = available;
  if (el.statsBody) el.statsBody.hidden = !available;
  if (!available) return;

  const summary = summarizeStats(current.stats, dateKey());
  if (el.statTotal) el.statTotal.textContent = String(summary.totalBlocked);
  if (el.statAds) el.statAds.textContent = String(summary.totalAds);
  if (el.statTrackers) el.statTrackers.textContent = String(summary.totalTrackers);
  if (el.statToday) el.statToday.textContent = String(summary.today.total);

  if (el.topSites) {
    el.topSites.replaceChildren();
    for (const site of summary.topSites) {
      const li = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = site.hostname;
      const count = document.createElement("span");
      count.className = "count";
      count.textContent = String(site.blocked);
      li.append(name, count);
      el.topSites.append(li);
    }
  }
  if (el.topSitesEmpty) el.topSitesEmpty.hidden = summary.topSites.length > 0;

  if (el.recentDays) {
    el.recentDays.replaceChildren();
    for (const day of summary.recentDays) {
      const li = document.createElement("li");
      const date = document.createElement("span");
      date.textContent = day.date;
      const detail = document.createElement("span");
      detail.className = "muted";
      detail.textContent = `${day.adsBlocked} ads · ${day.trackersBlocked} trackers`;
      const total = document.createElement("span");
      total.className = "count";
      total.textContent = String(day.total);
      li.append(date, detail, total);
      el.recentDays.append(li);
    }
  }
  if (el.recentDaysEmpty) el.recentDaysEmpty.hidden = summary.recentDays.length > 0;
}

function render(current: ExtensionState): void {
  state = current;
  renderToggles(current.settings);
  renderWhitelist(current.whitelist);
  renderStats(current);
  if (el.schema) el.schema.textContent = String(SCHEMA_VERSION);
}

async function applySettings(patch: Partial<Settings>): Promise<boolean> {
  const res = await sendMessage({ type: "setSettings", patch });
  if (res.ok && "state" in res) {
    showPageError(null);
    render(res.state);
    return true;
  }
  showPageError("Could not save that change. Please try again.");
  if (state) render(state);
  return false;
}

async function init(): Promise<void> {
  if (el.icon) el.icon.src = chrome.runtime.getURL("icons/icon48.png");

  const response = await sendMessage({ type: "getState" });
  if (!response.ok || !("state" in response)) {
    showPageError("Could not load ClearBrowse settings. Reopen this page to retry.");
    return;
  }
  render(response.state);

  const renderDiagnostics = async () => {
    const diagnostics = await sendMessage({ type: "getDiagnostics" });
    if (!diagnostics.ok || !("diagnostics" in diagnostics)) return;
    const d = diagnostics.diagnostics;
    if (el.diagStatic) {
      el.diagStatic.textContent = d.availableStaticRules === null
        ? "Unavailable (browser did not report a count)"
        : `${d.availableStaticRules.toLocaleString()} rules available browser-wide`;
    }
    if (el.diagMatched) {
      el.diagMatched.textContent = d.statsAvailable
        ? `${d.matchedEventsReceived.toLocaleString()} events (${Object.entries(d.matchedEventsByRuleset).map(([k, v]) => `${k}: ${v}`).join(", ") || "none yet"})`
        : "Unavailable in packaged builds";
    }
    if (el.filterList) {
      el.filterList.replaceChildren();
      for (const meta of d.filterLists) {
        const li = document.createElement("li");
        const name = document.createElement("span");
        name.textContent = `${meta.name} (${meta.category})`;
        const detail = document.createElement("span");
        detail.className = "muted";
        detail.textContent = meta.lastError
          ? `Last update failed: ${meta.lastError}`
          : meta.lastUpdated
            ? `Updated ${meta.lastUpdated.slice(0, 10)} · ${meta.convertedRules.toLocaleString()} rules · ${meta.skippedRules.toLocaleString()} skipped`
            : "Not downloaded yet — using bundled baseline + previously downloaded rules";
        li.append(name, detail);
        el.filterList.append(li);
      }
      if (el.filterListEmpty) el.filterListEmpty.hidden = d.filterLists.length > 0;
    }
  };
  await renderDiagnostics();

  el.updateFiltersBtn?.addEventListener("click", () => {
    void (async () => {
      if (!el.updateFiltersBtn) return;
      el.updateFiltersBtn.disabled = true;
      if (el.filterStatus) el.filterStatus.textContent = "Updating filter lists…";
      const res = await sendMessage({ type: "updateFilterLists" });
      if (res.ok && "updateSummary" in res) {
        const failed = res.updateSummary.outcomes.filter((o) => o.status === "failed");
        if (el.filterStatus) {
          el.filterStatus.textContent = failed.length > 0
            ? `Update finished with errors (${failed.map((f) => f.id).join(", ")}). Previously working rules are still active.`
            : "Filter lists are up to date.";
        }
      } else if (el.filterStatus) {
        el.filterStatus.textContent = "Update could not run. Previously working rules remain active.";
      }
      el.updateFiltersBtn.disabled = false;
      await renderDiagnostics();
    })();
  });

  const bindToggle = (input: HTMLInputElement | null, kind: ToggleKind) => {
    input?.addEventListener("change", () => {
      void applySettings({ [kind]: input.checked });
    });
  };
  bindToggle(el.protection, "protectionEnabled");
  bindToggle(el.ads, "adsEnabled");
  bindToggle(el.trackers, "trackersEnabled");
  bindToggle(el.cosmetic, "cosmeticEnabled");

  el.theme?.addEventListener("change", () => {
    void applySettings({ theme: el.theme!.value as Theme });
  });

  el.wlForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    void (async () => {
      const raw = el.wlInput?.value ?? "";
      const host = toWhitelistHostname(raw);
      if (!host) {
        showWhitelistError("Please enter a valid website hostname, e.g. example.com.");
        el.wlInput?.focus();
        return;
      }
      showWhitelistError(null);
      const res = await sendMessage({ type: "addToWhitelist", hostname: host });
      if (res.ok && "state" in res) {
        if (el.wlInput) el.wlInput.value = "";
        render(res.state);
      } else {
        showWhitelistError("Could not add that website. Please try again.");
      }
    })();
  });

  el.wlList?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const host = target.dataset["hostname"];
    if (!host) return;
    void (async () => {
      const res = await sendMessage({ type: "removeFromWhitelist", hostname: host });
      if (res.ok && "state" in res) render(res.state);
      else showPageError("Could not update the whitelist. Please try again.");
    })();
  });

  el.resetBtn?.addEventListener("click", () => {
    void (async () => {
      if (!resetArmed) {
        resetArmed = true;
        el.resetBtn!.textContent = "Click again to confirm reset";
        el.resetBtn!.classList.add("armed");
        resetTimer = setTimeout(() => {
          resetArmed = false;
          if (el.resetBtn) {
            el.resetBtn.textContent = "Reset statistics";
            el.resetBtn.classList.remove("armed");
          }
        }, 4000);
        return;
      }
      if (resetTimer) clearTimeout(resetTimer);
      resetArmed = false;
      const res = await sendMessage({ type: "resetStats" });
      if (res.ok && "state" in res) {
        render(res.state);
      } else {
        showPageError("Could not reset statistics. Please try again.");
      }
      if (el.resetBtn) {
        el.resetBtn.textContent = "Reset statistics";
        el.resetBtn.classList.remove("armed");
      }
    })();
  });
}

if (typeof document !== "undefined") {
  void init();
}
