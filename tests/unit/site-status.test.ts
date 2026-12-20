import { describe, expect, it } from "vitest";
import {
  canToggleWhitelist,
  categoryTogglesDisabled,
  globalStatusLabel,
  nextTheme,
  settingsPatchForToggle,
  siteProtectionStatus,
  siteStatusLabel,
  whitelistButtonLabel,
} from "../../src/popup/site-status.js";
import { DEFAULT_SETTINGS } from "../../src/shared/types.js";

const on = DEFAULT_SETTINGS;

describe("siteProtectionStatus", () => {
  it("protected on a normal site with protection on", () => {
    expect(siteProtectionStatus(on, [], "example.com")).toBe("protected");
    expect(siteStatusLabel("protected")).toMatch(/Protected/);
  });

  it("whitelisted sites report paused blocking (exact host and subdomains)", () => {
    expect(siteProtectionStatus(on, ["example.com"], "example.com")).toBe("whitelisted");
    expect(siteProtectionStatus(on, ["example.com"], "www.example.com")).toBe("whitelisted");
    expect(siteProtectionStatus(on, ["example.com"], "shop.example.com")).toBe("whitelisted");
  });

  it("lookalike domains are not whitelisted by suffix tricks", () => {
    expect(siteProtectionStatus(on, ["example.com"], "notexample.com")).toBe("protected");
    expect(siteProtectionStatus(on, ["example.com"], "example.com.evil.io")).toBe("protected");
  });

  it("protection-off dominates whitelist state", () => {
    const off = { ...on, protectionEnabled: false };
    expect(siteProtectionStatus(off, ["example.com"], "example.com")).toBe("protection-off");
    expect(siteStatusLabel("protection-off")).toMatch(/off/);
  });

  it("unknown (browser/internal pages) has no site protection state", () => {
    expect(siteProtectionStatus(on, [], null)).toBe("unknown");
  });
});

describe("popup toggle view-model", () => {
  it("builds the right settings patch per toggle", () => {
    expect(settingsPatchForToggle("protectionEnabled", false)).toEqual({ protectionEnabled: false });
    expect(settingsPatchForToggle("adsEnabled", true)).toEqual({ adsEnabled: true });
    expect(settingsPatchForToggle("trackersEnabled", false)).toEqual({ trackersEnabled: false });
  });

  it("disables category toggles while master protection is off", () => {
    expect(categoryTogglesDisabled(on)).toBe(false);
    expect(categoryTogglesDisabled({ ...on, protectionEnabled: false })).toBe(true);
  });

  it("global status label reflects category combinations", () => {
    expect(globalStatusLabel(on)).toBe("On");
    expect(globalStatusLabel({ ...on, adsEnabled: false })).toMatch(/ads off/);
    expect(globalStatusLabel({ ...on, trackersEnabled: false })).toMatch(/trackers off/);
    expect(globalStatusLabel({ ...on, protectionEnabled: false })).toBe("Off");
  });

  it("cycles through system, light, and dark themes", () => {
    expect(nextTheme("system")).toBe("light");
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("system");
  });
});

describe("whitelist button state", () => {
  it("labels add vs remove", () => {
    expect(whitelistButtonLabel(false)).toMatch(/Add to whitelist/);
    expect(whitelistButtonLabel(true)).toMatch(/Remove from whitelist/);
  });

  it("enabled only on identifiable, whitelistable hosts", () => {
    expect(canToggleWhitelist("example.com")).toBe(true);
    expect(canToggleWhitelist("www.example.com")).toBe(true);
    expect(canToggleWhitelist(null)).toBe(false);
    expect(canToggleWhitelist("")).toBe(false);
    // Dotless hosts display as the current site but are not whitelistable.
    expect(canToggleWhitelist("localhost")).toBe(false);
  });
});
