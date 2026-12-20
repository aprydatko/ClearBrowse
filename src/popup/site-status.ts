import type { Settings, Stats, Whitelist } from "../shared/types.js";
import { isHostWhitelisted, toWhitelistHostname } from "../shared/utils.js";

/**
 * Pure popup view-model logic: everything the popup renders from
 * (settings, whitelist, hostname) is derived here, unit-tested in Node.
 * The DOM layer (popup.ts) only feeds inputs in and renders the result.
 */

export type SiteProtectionStatus = "protected" | "whitelisted" | "protection-off" | "unknown";

export function siteProtectionStatus(
  settings: Settings,
  whitelist: Whitelist,
  hostname: string | null,
): SiteProtectionStatus {
  if (!hostname) return "unknown";
  if (!settings.protectionEnabled) return "protection-off";
  if (isHostWhitelisted(hostname, whitelist)) return "whitelisted";
  return "protected";
}

export function siteStatusLabel(status: SiteProtectionStatus): string {
  switch (status) {
    case "protected": return "Protected on this site";
    case "whitelisted": return "Whitelisted — blocking paused here";
    case "protection-off": return "Protection is off";
    case "unknown": return "Browser page — nothing to protect";
  }
}

export function globalStatusLabel(settings: Settings): string {
  if (!settings.protectionEnabled) return "Off";
  if (!settings.adsEnabled && !settings.trackersEnabled) return "On (ads & trackers off)";
  if (!settings.adsEnabled) return "On (ads off)";
  if (!settings.trackersEnabled) return "On (trackers off)";
  return "On";
}

/**
 * Whitelist button is only meaningful on a real, identifiable, whitelistable
 * host. Dotless/internal hosts (localhost, intranet names) display as the
 * current site but cannot be whitelisted — documented limitation, and the
 * button stays disabled instead of failing on click.
 */
export function canToggleWhitelist(hostname: string | null): boolean {
  return hostname !== null && toWhitelistHostname(hostname) !== null;
}

export function whitelistButtonLabel(whitelisted: boolean): string {
  return whitelisted ? "Remove from whitelist" : "Add to whitelist";
}

export type ToggleKind = "protectionEnabled" | "adsEnabled" | "trackersEnabled";

/** The settings patch a popup toggle produces. Pure and unit-tested. */
export function settingsPatchForToggle(kind: ToggleKind, value: boolean): Partial<Settings> {
  return { [kind]: value };
}

export function nextTheme(theme: Settings["theme"]): Settings["theme"] {
  if (theme === "system") return "light";
  if (theme === "light") return "dark";
  return "system";
}

/** Today's persistent counts (Phase 4), for the popup stats strip. */
export function todayStats(stats: Stats, today: string): { adsBlocked: number; trackersBlocked: number; totalBlocked: number } {
  const bucket = stats.daily.find((d) => d.date === today);
  const ads = bucket?.adsBlocked ?? 0;
  const trackers = bucket?.trackersBlocked ?? 0;
  return { adsBlocked: ads, trackersBlocked: trackers, totalBlocked: ads + trackers };
}

/** Category toggles are inert (preserve their stored values) while the master
 *  protection switch is off. */
export function categoryTogglesDisabled(settings: Settings): boolean {
  return !settings.protectionEnabled;
}
