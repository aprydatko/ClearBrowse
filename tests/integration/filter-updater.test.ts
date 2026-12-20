import { beforeEach, describe, expect, it } from "vitest";
import { updateFilterLists, isListDue, type FetchFn } from "../../src/filters/filter-manager.js";
import { getCosmeticIndex, getDynamicRules, getFilterLists, initializeStorage } from "../../src/storage/storage.js";
import { selectorsForHostname } from "../../src/filters/cosmetic-index.js";
import { installChromeMock } from "../helpers/chromeMock.js";

/**
 * End-to-end updater test: downloads (mocked) -> conversion -> stored dynamic
 * rules -> applied DNR rules, plus cosmetic index, and the failure contract
 * (previously working rules preserved when a download fails).
 */

const ADS_TEXT = [
  "! Title: EasyList (test)",
  "! Expires: 4 days",
  "||ads.example.com^",
  "||doubleclick.net^",
  "##.generic-ad",
  "example.com##.banner",
].join("\n");

const PRIVACY_TEXT = [
  "! Title: EasyPrivacy (test)",
  "! Expires: 4 days",
  "||tracker.example.net^",
  "example.org##.tracker-slot",
].join("\n");

function fakeFetch(responses: Record<string, () => Promise<unknown>>): FetchFn {
  return (async (url: string) => {
    // Longest-key match first: ".../easylist/easyprivacy.txt" contains "easylist".
    const hit = Object.entries(responses)
      .filter(([k]) => url.includes(k))
      .sort((a, b) => b[0].length - a[0].length)[0];
    if (!hit) throw new Error(`unexpected fetch ${url}`);
    return hit[1]();
  }) as unknown as FetchFn;
}

const okResponse = (text: string) => ({
  ok: true,
  status: 200,
  text: async () => text,
  headers: { get: () => null },
});

interface MockStoreWithDnr {
  dnr: { dynamicRules: Array<Record<string, unknown>>; calls: Array<{ method: string }> };
}

function setup() {
  const store = installChromeMock() as unknown as MockStoreWithDnr;
  return store;
}

beforeEach(async () => {
  setup();
  await initializeStorage();
});

describe("successful update", () => {
  it("downloads, converts, stores and applies dynamic rules + cosmetic index", async () => {
    const store = setup();
    await initializeStorage();
    const summary = await updateFilterLists({
      force: true,
      fetchFn: fakeFetch({
        easylist: async () => okResponse(ADS_TEXT),
        easyprivacy: async () => okResponse(PRIVACY_TEXT),
      }),
    });

    expect(summary.appliedByCategory.ads).toBeGreaterThanOrEqual(2);
    expect(summary.appliedByCategory.trackers).toBeGreaterThanOrEqual(1);
    expect(summary.outcomes.every((o) => o.status === "updated")).toBe(true);

    const adsStored = await getDynamicRules("ads");
    expect(adsStored.length).toBeGreaterThanOrEqual(2);
    // Applied into the (mocked) browser DNR dynamic ruleset in the ads range.
    const applied = store.dnr.dynamicRules.filter((r) => {
      const id = r["id"] as number;
      return id >= 100_000 && id < 200_000;
    });
    expect(applied.length).toBe(summary.appliedByCategory.ads);

    const metas = await getFilterLists();
    const easylist = metas.find((m) => m.id === "easylist");
    expect(easylist?.convertedRules).toBeGreaterThanOrEqual(2);
    expect(easylist?.lastError).toBeNull();
    expect(easylist?.lastUpdated).not.toBeNull();

    const cosmetic = await getCosmeticIndex();
    expect(selectorsForHostname(cosmetic, "example.com")).toContain(".generic-ad");
    expect(selectorsForHostname(cosmetic, "example.com")).toContain(".banner");
    expect(selectorsForHostname(cosmetic, "example.org")).toContain(".tracker-slot");
  });
});

describe("failure preservation", () => {
  it("keeps previously working rules when a download fails", async () => {
    await updateFilterLists({
      force: true,
      fetchFn: fakeFetch({
        easylist: async () => okResponse(ADS_TEXT),
        easyprivacy: async () => okResponse(PRIVACY_TEXT),
      }),
    });
    const before = await getDynamicRules("ads");
    expect(before.length).toBeGreaterThanOrEqual(2);

    const summary = await updateFilterLists({
      force: true,
      fetchFn: fakeFetch({
        easylist: async () => { throw new Error("network unreachable"); },
        easyprivacy: async () => okResponse(PRIVACY_TEXT),
      }),
    });

    const failed = summary.outcomes.find((o) => o.status === "failed");
    expect(failed?.id).toBe("easylist");
    expect(summary.appliedByCategory.ads).toBeUndefined();
    const after = await getDynamicRules("ads");
    expect(after).toEqual(before); // untouched

    const metas = await getFilterLists();
    const easylist = metas.find((m) => m.id === "easylist");
    expect(easylist?.lastError).toContain("network unreachable");
    expect(easylist?.convertedRules).toBeGreaterThanOrEqual(2); // prior counts retained
  });

  it("304 not-modified keeps stored rules and refreshes the timestamp", async () => {
    await updateFilterLists({
      force: true,
      fetchFn: fakeFetch({
        easylist: async () => okResponse(ADS_TEXT),
        easyprivacy: async () => okResponse(PRIVACY_TEXT),
      }),
    });
    const before = await getDynamicRules("trackers");
    const summary = await updateFilterLists({
      force: true,
      fetchFn: (async () => ({ ok: false, status: 304, text: async () => "", headers: { get: () => null } })) as unknown as FetchFn,
    });
    expect(summary.outcomes.every((o) => o.status === "not-modified")).toBe(true);
    expect(await getDynamicRules("trackers")).toEqual(before);
  });
});

describe("isListDue", () => {
  it("due when never updated or expiry passed; not due when fresh", () => {
    const base = {
      id: "x", name: "X", category: "ads" as const, url: "https://x", enabled: true,
      etag: null, lastModified: null, expiresMs: 4 * 86_400_000,
      totalLines: 0, convertedRules: 0, skippedRules: 0, lastError: null,
    };
    const now = Date.parse("2026-12-12T00:00:00Z");
    expect(isListDue({ ...base, lastUpdated: null }, now)).toBe(true);
    expect(isListDue({ ...base, lastUpdated: "2026-12-11T00:00:00Z" }, now)).toBe(false);
    expect(isListDue({ ...base, lastUpdated: "2026-12-01T00:00:00Z" }, now)).toBe(true);
    expect(isListDue({ ...base, enabled: false, lastUpdated: null }, now)).toBe(false);
  });
});
