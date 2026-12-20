import { describe, expect, it } from "vitest";
import {
  PersistentStatsRecorder,
  applyStatsEvent,
  pruneDaily,
} from "../../src/background/statistics.js";
import { EMPTY_STATS, type Stats } from "../../src/shared/types.js";

const clone = (s: Stats): Stats => structuredClone(s);

describe("applyStatsEvent", () => {
  it("increments totals, per-site, and the daily bucket", () => {
    let stats = clone(EMPTY_STATS);
    stats = applyStatsEvent(stats, "ads", "example.com", "2026-12-11");
    stats = applyStatsEvent(stats, "trackers", "example.com", "2026-12-11");
    stats = applyStatsEvent(stats, "ads", "other.org", "2026-12-12");
    expect(stats.adsBlocked).toBe(2);
    expect(stats.trackersBlocked).toBe(1);
    expect(stats.perSite).toEqual({ "example.com": 2, "other.org": 1 });
    expect(stats.daily).toEqual([
      { date: "2026-12-11", adsBlocked: 1, trackersBlocked: 1 },
      { date: "2026-12-12", adsBlocked: 1, trackersBlocked: 0 },
    ]);
  });

  it("does not mutate the input stats object", () => {
    const before = clone(EMPTY_STATS);
    applyStatsEvent(before, "ads", "a.com", "2026-12-11");
    expect(before).toEqual(EMPTY_STATS);
  });

  it("caps tracked sites at 500, evicting oldest first", () => {
    let stats = clone(EMPTY_STATS);
    for (let i = 0; i < 501; i++) stats = applyStatsEvent(stats, "ads", `site${i}.com`, "2026-12-11");
    expect(Object.keys(stats.perSite)).toHaveLength(500);
    expect(stats.perSite["site0.com"]).toBeUndefined();
    expect(stats.perSite["site500.com"]).toBe(1);
    // Repeat hits on an existing site do not grow the map.
    stats = applyStatsEvent(stats, "ads", "site500.com", "2026-12-11");
    expect(Object.keys(stats.perSite)).toHaveLength(500);
    expect(stats.perSite["site500.com"]).toBe(2);
  });
});

describe("pruneDaily", () => {
  it("keeps only the newest retentionDays buckets", () => {
    const daily = Array.from({ length: 120 }, (_, i) => ({
      date: `2026-${String((i % 12) + 1).padStart(2, "0")}-${String(Math.floor(i / 12) + 1).padStart(2, "0")}`,
      adsBlocked: i,
      trackersBlocked: 0,
    }));
    // Use lexicographically sortable unique dates instead:
    const unique = Array.from({ length: 120 }, (_, i) => {
      const d = new Date(2026, 0, 1 + i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      return { date: key, adsBlocked: i, trackersBlocked: 0 };
    });
    void daily;
    const pruned = pruneDaily({ ...clone(EMPTY_STATS), daily: unique }, 90);
    expect(pruned.daily).toHaveLength(90);
    expect(pruned.daily[0]?.adsBlocked).toBe(30);
    expect(pruned.daily[89]?.adsBlocked).toBe(119);
  });

  it("leaves short histories untouched", () => {
    const stats = clone(EMPTY_STATS);
    stats.daily = [{ date: "2026-12-11", adsBlocked: 1, trackersBlocked: 0 }];
    expect(pruneDaily(stats).daily).toHaveLength(1);
  });
});

describe("PersistentStatsRecorder", () => {
  function fakeStore(initial: Stats = clone(EMPTY_STATS)) {
    let stored = clone(initial);
    let saves = 0;
    return {
      deps: {
        load: async () => clone(stored),
        save: async (s: Stats) => { saves++; stored = clone(s); return clone(s); },
      },
      get stored() { return stored; },
      get saves() { return saves; },
    };
  }

  it("batches many events into a single storage write on flush", async () => {
    const store = fakeStore();
    const recorder = new PersistentStatsRecorder(store.deps, 60_000);
    for (let i = 0; i < 25; i++) await recorder.record("ads", "example.com", "2026-12-11");
    expect(store.saves).toBe(0);
    await recorder.flush();
    expect(store.saves).toBe(1);
    expect(store.stored.adsBlocked).toBe(25);
    expect(store.stored.perSite["example.com"]).toBe(25);
    expect(store.stored.daily).toEqual([{ date: "2026-12-11", adsBlocked: 25, trackersBlocked: 0 }]);
  });

  it("concurrent record() calls never lose updates (burst regression)", async () => {
    const store = fakeStore();
    const recorder = new PersistentStatsRecorder(store.deps, 60_000);
    // Fire 25 records concurrently (not awaited one-by-one), as the debug
    // listener does during a page-load burst. The Phase 4 recorder lost
    // nearly all of these to a load-cache race (persisted 1 of 4 in diagnosis).
    await Promise.all(Array.from({ length: 25 }, () => recorder.record("ads", "example.com", "2026-12-11")));
    await recorder.flush();
    expect(store.stored.adsBlocked).toBe(25);
    expect(store.stored.perSite["example.com"]).toBe(25);
  });

  it("loads existing persisted stats before recording", async () => {
    const existing: Stats = {
      adsBlocked: 10, trackersBlocked: 5, perSite: { "a.com": 15 },
      daily: [{ date: "2026-12-10", adsBlocked: 10, trackersBlocked: 5 }],
    };
    const store = fakeStore(existing);
    const recorder = new PersistentStatsRecorder(store.deps, 60_000);
    await recorder.record("trackers", "a.com", "2026-12-11");
    await recorder.flush();
    expect(store.stored.trackersBlocked).toBe(6);
    expect(store.stored.daily).toHaveLength(2);
  });

  it("reset clears persisted stats immediately", async () => {
    const store = fakeStore({ adsBlocked: 9, trackersBlocked: 9, perSite: { "a.com": 18 }, daily: [{ date: "2026-12-11", adsBlocked: 9, trackersBlocked: 9 }] });
    const recorder = new PersistentStatsRecorder(store.deps, 60_000);
    await recorder.record("ads", "a.com", "2026-12-11");
    await recorder.reset();
    expect(store.stored).toEqual(EMPTY_STATS);
    await recorder.flush();
    expect(store.stored).toEqual(EMPTY_STATS);
  });
});
