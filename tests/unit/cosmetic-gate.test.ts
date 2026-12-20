import { describe, expect, it } from "vitest";
import { shouldApplyCosmetics } from "../../src/content/cosmetic-filter.js";
import { isYoutubeHostname, youtubeAdSelectors } from "../../src/content/youtube-ad-selectors.js";
import { DEFAULT_SETTINGS } from "../../src/shared/types.js";

describe("shouldApplyCosmetics", () => {
  it("applies only when protection and cosmetics are on and the host is not whitelisted", () => {
    expect(shouldApplyCosmetics(DEFAULT_SETTINGS, [], "example.com")).toBe(true);
    expect(shouldApplyCosmetics({ ...DEFAULT_SETTINGS, protectionEnabled: false }, [], "example.com")).toBe(false);
    expect(shouldApplyCosmetics({ ...DEFAULT_SETTINGS, cosmeticEnabled: false }, [], "example.com")).toBe(false);
    expect(shouldApplyCosmetics(DEFAULT_SETTINGS, ["example.com"], "example.com")).toBe(false);
    expect(shouldApplyCosmetics(DEFAULT_SETTINGS, ["example.com"], "ads.example.com")).toBe(false);
    expect(shouldApplyCosmetics(DEFAULT_SETTINGS, ["other.com"], "example.com")).toBe(true);
  });

  describe("built-in YouTube ad selectors", () => {
    it("applies only to YouTube hosts and includes visible overlay placements", () => {
      expect(isYoutubeHostname("www.youtube.com")).toBe(true);
      expect(isYoutubeHostname("youtube.com.evil.test")).toBe(false);
      expect(youtubeAdSelectors("www.youtube.com")).toContain(".ytp-ad-overlay-container");
      expect(youtubeAdSelectors("example.com")).toEqual([]);
    });
  });
});
