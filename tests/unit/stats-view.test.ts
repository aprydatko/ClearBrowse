import { describe, expect, it } from "vitest";
import { summarizeStats } from "../../src/options/stats-view.js";
import { todayStats } from "../../src/popup/site-status.js";
import { EMPTY_STATS, type Stats } from "../../src/shared/types.js";

const stats: Stats = {
  adsBlocked: 120,
  trackersBlocked: 30,
  perSite: { "b.com": 50, "a.com": 50, "c.com": 10 },
  daily: [
    { date: "2026-12-09", adsBlocked: 5, trackersBlocked: 1 },
    { date: "2026-12-11", adsBlocked: 7, trackersBlocked: 3 },
    { date: "2026-12-10", adsBlocked: 2, trackersBlocked: 2 },
  ],
};

describe("summarizeStats", () => {
  it("totals and today's bucket", () => {
    const s = summarizeStats(stats, "2026-12-11");
    expect(s.totalAds).toBe(120);
    expect(s.totalTrackers).toBe(30);
    expect(s.totalBlocked).toBe(150);
    expect(s.today).toEqual({ date: "2026-12-11", adsBlocked: 7, trackersBlocked: 3, total: 10 });
    expect(s.trackedSites).toBe(3);
  });

  it("missing today yields a zero bucket for that date", () => {
    const s = summarizeStats(stats, "2026-12-25");
    expect(s.today.total).toBe(0);
    expect(s.today.date).toBe("2026-12-25");
  });

  it("top sites sorted by count desc, hostname tie-break, capped", () => {
    const s = summarizeStats(stats, "2026-12-11", 2);
    expect(s.topSites).toEqual([
      { hostname: "a.com", blocked: 50 },
      { hostname: "b.com", blocked: 50 },
    ]);
  });

  it("recent days newest first", () => {
    const s = summarizeStats(stats, "2026-12-11", 10, 2);
    expect(s.recentDays.map((d) => d.date)).toEqual(["2026-12-11", "2026-12-10"]);
    expect(s.recentDays[0]?.total).toBe(10);
  });

  it("empty stats summarize to zeroes", () => {
    const s = summarizeStats(structuredClone(EMPTY_STATS), "2026-12-11");
    expect(s.totalBlocked).toBe(0);
    expect(s.topSites).toEqual([]);
    expect(s.recentDays).toEqual([]);
  });
});

describe("todayStats (popup)", () => {
  it("returns today's ads/trackers/total", () => {
    expect(todayStats(stats, "2026-12-11")).toEqual({ adsBlocked: 7, trackersBlocked: 3, totalBlocked: 10 });
  });

  it("returns zeroes when today has no bucket", () => {
    expect(todayStats(stats, "2027-01-01")).toEqual({ adsBlocked: 0, trackersBlocked: 0, totalBlocked: 0 });
  });
});
