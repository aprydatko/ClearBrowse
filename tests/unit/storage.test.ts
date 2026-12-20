import { beforeEach, describe, expect, it } from "vitest";
import {
  addToWhitelist,
  getSettings,
  getStats,
  getWhitelist,
  initializeStorage,
  removeFromWhitelist,
  sanitizeSettings,
  sanitizeStats,
  sanitizeWhitelist,
  setSettings,
  setStats,
} from "../../src/storage/storage.js";
import { DEFAULT_SETTINGS, EMPTY_STATS } from "../../src/shared/types.js";
import { installChromeMock } from "../helpers/chromeMock.js";

beforeEach(() => {
  installChromeMock();
});

describe("settings storage", () => {
  it("returns defaults when nothing is stored", async () => {
    await expect(getSettings()).resolves.toEqual(DEFAULT_SETTINGS);
  });

  it("persists a partial update and keeps other fields", async () => {
    await setSettings({ protectionEnabled: false });
    const settings = await getSettings();
    expect(settings.protectionEnabled).toBe(false);
    expect(settings.adsEnabled).toBe(DEFAULT_SETTINGS.adsEnabled);
    expect(settings.theme).toBe(DEFAULT_SETTINGS.theme);
  });

  it("falls back to defaults for corrupt stored values", async () => {
    await chrome.storage.local.set({ "clearbrowse:v1:settings": { version: 1, value: { protectionEnabled: "yes", theme: "neon", adsEnabled: 0 } } });
    await expect(getSettings()).resolves.toEqual(DEFAULT_SETTINGS);
  });

  it("ignores envelopes from a different schema version", async () => {
    await chrome.storage.local.set({ "clearbrowse:v1:settings": { version: 999, value: { protectionEnabled: false } } });
    await expect(getSettings()).resolves.toEqual(DEFAULT_SETTINGS);
  });
});

describe("sanitizers", () => {
  it("sanitizeSettings keeps only known, well-typed fields", () => {
    expect(sanitizeSettings({ theme: "dark", evil: true, cosmeticEnabled: false })).toEqual({
      ...DEFAULT_SETTINGS,
      theme: "dark",
      cosmeticEnabled: false,
    });
  });

  it("sanitizeWhitelist dedupes, normalizes, and drops invalid entries", () => {
    expect(sanitizeWhitelist(["Example.COM.", "example.com", "not a host", 42, "ok.org"])).toEqual(["example.com", "ok.org"]);
    expect(sanitizeWhitelist("nope")).toEqual([]);
  });

  it("sanitizeStats clamps counts and drops invalid daily rows", () => {
    const stats = sanitizeStats({
      adsBlocked: 12.9,
      trackersBlocked: -5,
      perSite: { "example.com": 3, "bad host": 9 },
      daily: [{ date: "2026-12-11", adsBlocked: 1, trackersBlocked: 2 }, { nope: true }],
    });
    expect(stats.adsBlocked).toBe(12);
    expect(stats.trackersBlocked).toBe(0);
    expect(stats.perSite).toEqual({ "example.com": 3 });
    expect(stats.daily).toHaveLength(1);
  });
});

describe("whitelist storage", () => {
  it("adds without duplicates and removes case-insensitively", async () => {
    await addToWhitelist("Example.com");
    await addToWhitelist("example.com");
    await expect(getWhitelist()).resolves.toEqual(["example.com"]);
    await removeFromWhitelist("EXAMPLE.COM");
    await expect(getWhitelist()).resolves.toEqual([]);
  });

  it("rejects invalid hostnames", async () => {
    await addToWhitelist("https://bad host/x");
    await addToWhitelist("nodot");
    await expect(getWhitelist()).resolves.toEqual([]);
  });
});

describe("stats storage and initialization", () => {
  it("round-trips stats", async () => {
    await setStats({ adsBlocked: 4, trackersBlocked: 2, perSite: { "a.com": 6 }, daily: [] });
    await expect(getStats()).resolves.toMatchObject({ adsBlocked: 4, trackersBlocked: 2 });
  });

  it("initializeStorage writes defaults once and does not overwrite", async () => {
    await initializeStorage();
    await setSettings({ protectionEnabled: false });
    await initializeStorage();
    expect((await getSettings()).protectionEnabled).toBe(false);
    await expect(getStats()).resolves.toEqual(EMPTY_STATS);
  });
});
