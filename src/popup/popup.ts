import { sendMessage } from "../shared/messaging.js";
import type { ExtensionState, Settings } from "../shared/types.js";
import { dateKey, isHostWhitelisted, siteHostnameFromUrl } from "../shared/utils.js";
import "./popup.css";
import {
  canToggleWhitelist,
  categoryTogglesDisabled,
  globalStatusLabel,
  settingsPatchForToggle,
  siteProtectionStatus,
  siteStatusLabel,
  todayStats,
  whitelistButtonLabel,
  nextTheme,
  type ToggleKind,
} from "./site-status.js";

/**
 * Popup (Phase 3): branding, global + per-category toggles, current-site
 * status, whitelist toggle, and session statistics.
 *
 * Statistics honesty (approved Option B): exact counts come from the
 * background's onRuleMatchedDebug listener (persisted daily buckets since
 * Phase 4), which only fires for unpacked installs. In packaged builds the
 * popup shows an explicit "unavailable" notice — never fabricated zeroes.
 */

interface PopupView {
  state: ExtensionState;
  hostname: string | null;
}

const el = {
  root: document.getElementById("popup-root"),
  globalStatus: document.getElementById("global-status"),
  pill: document.getElementById("status-pill"),
  themeToggle: document.getElementById("theme-toggle") as HTMLButtonElement | null,
  offBanner: document.getElementById("off-banner"),
  hostname: document.getElementById("hostname"),
  siteStatus: document.getElementById("site-status"),
  whitelistBtn: document.getElementById("whitelist-btn") as HTMLButtonElement | null,
  statTotal: document.getElementById("stat-total"),
  statAds: document.getElementById("stat-ads"),
  statTrackers: document.getElementById("stat-trackers"),
  statsCaption: document.getElementById("stats-caption"),
  protectionToggle: document.getElementById("protection-toggle") as HTMLInputElement | null,
  adsToggle: document.getElementById("ads-toggle") as HTMLInputElement | null,
  trackersToggle: document.getElementById("trackers-toggle") as HTMLInputElement | null,
  error: document.getElementById("error"),
  optionsBtn: document.getElementById("open-options"),
  icon: document.getElementById("brand-icon") as HTMLImageElement | null,
};

function showError(message: string | null): void {
  if (!el.error) return;
  el.error.hidden = message === null;
  el.error.textContent = message ?? "";
}

function applyTheme(theme: Settings["theme"]): void {
  document.documentElement.dataset["theme"] = theme;
}

function render(view: PopupView): void {
  const { state, hostname } = view;
  const { settings, whitelist } = state;
  applyTheme(settings.theme);
  if (el.themeToggle) {
    const targetTheme = nextTheme(settings.theme);
    el.themeToggle.title = `Theme: ${settings.theme}. Switch to ${targetTheme}.`;
    el.themeToggle.setAttribute("aria-label", `Switch to ${targetTheme} theme`);
  }

  // Header + global status
  if (el.globalStatus) el.globalStatus.textContent = `Protection ${globalStatusLabel(settings)}`;
  if (el.pill) {
    // Reset pill state fully each render (no stale modifier classes).
    el.pill.classList.remove("is-off", "is-whitelisted");
    el.pill.textContent = settings.protectionEnabled ? "ON" : "OFF";
    el.pill.classList.toggle("is-off", !settings.protectionEnabled);
  }
  if (el.offBanner) el.offBanner.hidden = settings.protectionEnabled;
  el.root?.classList.toggle("is-off", !settings.protectionEnabled);

  // Current site
  const siteStatus = siteProtectionStatus(settings, whitelist, hostname);
  if (el.hostname) el.hostname.textContent = hostname ?? "This page can't be identified";
  if (el.siteStatus) {
    el.siteStatus.textContent = siteStatusLabel(siteStatus);
    el.siteStatus.classList.toggle("is-off", siteStatus === "protection-off");
  }
  if (el.pill && siteStatus === "whitelisted") {
    el.pill.textContent = "ON · Paused here";
    el.pill.classList.add("is-whitelisted");
    el.pill.classList.remove("is-off");
  }
  if (el.whitelistBtn) {
    const whitelisted = hostname !== null && isHostWhitelisted(hostname, whitelist);
    el.whitelistBtn.textContent = whitelistButtonLabel(whitelisted);
    el.whitelistBtn.setAttribute("aria-pressed", String(whitelisted));
    el.whitelistBtn.disabled = !canToggleWhitelist(hostname);
  }

  // Statistics: today's persistent counts (Phase 4), exact in unpacked builds only.
  if (state.statsAvailable) {
    const today = todayStats(state.stats, dateKey());
    if (el.statTotal) el.statTotal.textContent = String(today.totalBlocked);
    if (el.statAds) el.statAds.textContent = String(today.adsBlocked);
    if (el.statTrackers) el.statTrackers.textContent = String(today.trackersBlocked);
    if (el.statsCaption) {
      el.statsCaption.textContent = "Blocked today · exact counts (unpacked build). All-time totals are in Settings.";
    }
  } else {
    if (el.statTotal) el.statTotal.textContent = "–";
    if (el.statAds) el.statAds.textContent = "–";
    if (el.statTrackers) el.statTrackers.textContent = "–";
    if (el.statsCaption) {
      el.statsCaption.textContent =
        "Exact blocked-request counts aren't available in packaged builds — the browser only exposes them to unpacked extensions. Blocking itself is unaffected.";
    }
  }

  // Toggles
  const categoryDisabled = categoryTogglesDisabled(settings);
  if (el.protectionToggle) {
    el.protectionToggle.checked = settings.protectionEnabled;
    el.protectionToggle.disabled = false;
  }
  if (el.adsToggle) {
    el.adsToggle.checked = settings.adsEnabled;
    el.adsToggle.disabled = categoryDisabled;
  }
  if (el.trackersToggle) {
    el.trackersToggle.checked = settings.trackersEnabled;
    el.trackersToggle.disabled = categoryDisabled;
  }

  el.root?.setAttribute("aria-busy", "false");
}

async function currentHostname(): Promise<string | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return siteHostnameFromUrl(tab?.url);
}

async function loadView(): Promise<PopupView | null> {
  const response = await sendMessage({ type: "getState" });
  if (!response.ok || !("state" in response)) return null;
  return { state: response.state, hostname: await currentHostname() };
}

async function refresh(): Promise<PopupView | null> {
  const view = await loadView();
  if (!view) {
    showError("Could not load ClearBrowse state. Reopen the popup to retry.");
    el.root?.setAttribute("aria-busy", "false");
    return null;
  }
  showError(null);
  render(view);
  return view;
}

/** Disable all toggles while a save is in flight; render() re-enables them
 *  with the correct per-toggle state afterwards. */
function setControlsEnabled(enabled: boolean): void {
  for (const toggle of [el.protectionToggle, el.adsToggle, el.trackersToggle]) {
    if (toggle) toggle.disabled = !enabled;
  }
  if (el.whitelistBtn) el.whitelistBtn.disabled = !enabled;
}

async function init(): Promise<void> {
  if (el.icon) el.icon.src = chrome.runtime.getURL("icons/icon48.png");

  let view = await refresh();

  const onToggle = (kind: ToggleKind, input: HTMLInputElement | null) => {
    input?.addEventListener("change", () => {
      void (async () => {
        if (!input) return;
        setControlsEnabled(false);
        const res = await sendMessage({
          type: "setSettings",
          patch: settingsPatchForToggle(kind, input.checked),
        });
        if (res.ok && "state" in res) {
          showError(null);
          const base = view ?? (await loadView());
          if (base) {
            view = { ...base, state: res.state };
            render(view); // render restores correct enabled/disabled states
          }
        } else {
          showError("Could not save that change. Please try again.");
          if (view) render(view); // revert toggle + disabled states to stored truth
          else setControlsEnabled(true);
        }
      })();
    });
  };
  onToggle("protectionEnabled", el.protectionToggle);
  onToggle("adsEnabled", el.adsToggle);
  onToggle("trackersEnabled", el.trackersToggle);

  const whitelistBtn = el.whitelistBtn;
  whitelistBtn?.addEventListener("click", () => {
    void (async () => {
      const hostname = view?.hostname ?? null;
      if (!view || !whitelistBtn || !canToggleWhitelist(hostname) || !hostname) return;
      const whitelisted = isHostWhitelisted(hostname, view.state.whitelist);
      whitelistBtn.disabled = true; // prevents double-click add/remove races
      const res = await sendMessage({
        type: whitelisted ? "removeFromWhitelist" : "addToWhitelist",
        hostname,
      });
      if (res.ok && "state" in res) {
        showError(null);
        view = { ...view, state: res.state };
        render(view);
      } else {
        showError("Could not update the whitelist. Please try again.");
        if (view) render(view);
      }
    })();
  });

  el.themeToggle?.addEventListener("click", () => {
    void (async () => {
      if (!view || !el.themeToggle) return;
      el.themeToggle.disabled = true;
      const res = await sendMessage({
        type: "setSettings",
        patch: { theme: nextTheme(view.state.settings.theme) },
      });
      if (res.ok && "state" in res) {
        showError(null);
        view = { ...view, state: res.state };
        render(view);
      } else {
        showError("Could not save the theme change. Please try again.");
        render(view);
      }
      el.themeToggle.disabled = false;
    })();
  });

  el.optionsBtn?.addEventListener("click", () => {
    void chrome.runtime.openOptionsPage();
  });
}

if (typeof document !== "undefined") {
  void init();
}
