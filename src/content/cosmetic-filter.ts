import { buildCosmeticCss } from "../filters/cosmetic-index.js";
import { sendMessage } from "../shared/messaging.js";
import { STORAGE_PREFIX } from "../shared/constants.js";
import { getSettings, getWhitelist } from "../storage/storage.js";
import type { Settings, Whitelist } from "../shared/types.js";
import { hostnameFromUrl, isHostWhitelisted } from "../shared/utils.js";
import { youtubeAdSelectors } from "./youtube-ad-selectors.js";

/**
 * Content script: cosmetic filtering (Phase 5).
 *
 * On each page (and whenever settings/whitelist change while the page is
 * open): if protection + cosmetic filtering are on and the host is not
 * whitelisted, combine trusted built-in selectors with the host's filter-list
 * selectors and inject one managed style. Turning protection/cosmetics off or
 * whitelisting the site removes the style immediately. No list JavaScript is
 * ever executed; selectors are validated before they reach the stylesheet.
 */
export const COSMETIC_STYLE_ID = "clearbrowse-cosmetic";

export function shouldApplyCosmetics(settings: Settings, whitelist: Whitelist, hostname: string): boolean {
  // Suffix-aware whitelist check, consistent with DNR initiatorDomains matching.
  return settings.protectionEnabled && settings.cosmeticEnabled && !isHostWhitelisted(hostname, whitelist);
}

function isValidSelector(selector: string): boolean {
  try {
    return CSS.supports("selector", selector);
  } catch {
    return false;
  }
}

function removeCosmeticStyle(): void {
  document.getElementById(COSMETIC_STYLE_ID)?.remove();
}

async function applyCosmetics(): Promise<void> {
  const hostname = hostnameFromUrl(window.location.href);
  if (!hostname) return;
  const [settings, whitelist] = await Promise.all([getSettings(), getWhitelist()]);
  if (!shouldApplyCosmetics(settings, whitelist, hostname)) {
    removeCosmeticStyle();
    return;
  }

  const builtinSelectors = youtubeAdSelectors(hostname);
  const response = await sendMessage({ type: "getCosmeticSelectors", hostname });
  const listSelectors = response.ok && "selectors" in response ? response.selectors : [];
  if (!response.ok) console.error("ClearBrowse could not load cosmetic filter rules.", response.error);

  const css = buildCosmeticCss([...builtinSelectors, ...listSelectors], isValidSelector);
  removeCosmeticStyle();
  if (!css || !document.documentElement) return;
  const style = document.createElement("style");
  style.id = COSMETIC_STYLE_ID;
  style.textContent = css;
  document.documentElement.append(style);
}

// Guarded so the gating predicate stays importable (and testable) outside a page context.
if (typeof window !== "undefined" && typeof chrome !== "undefined") {
  void applyCosmetics();

  // React live to protection/cosmetic toggles and whitelist changes.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const watched = [`${STORAGE_PREFIX}settings`, `${STORAGE_PREFIX}whitelist`];
    if (Object.keys(changes).some((k) => watched.includes(k))) {
      void applyCosmetics();
    }
  });
}
