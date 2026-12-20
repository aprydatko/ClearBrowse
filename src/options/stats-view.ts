import type { Stats } from "../shared/types.js";
import { totalBlocked } from "../shared/types.js";

/** Pure aggregation helpers for the settings-page statistics view. */

export interface DaySummary {
  date: string;
  adsBlocked: number;
  trackersBlocked: number;
  total: number;
}

export interface StatsSummary {
  totalAds: number;
  totalTrackers: number;
  totalBlocked: number;
  today: DaySummary;
  /** Highest-count sites first (ties broken by hostname for determinism). */
  topSites: Array<{ hostname: string; blocked: number }>;
  /** Most recent N days present in the data, newest first. */
  recentDays: DaySummary[];
  trackedSites: number;
}

export function summarizeStats(stats: Stats, today: string, topN = 10, recentN = 7): StatsSummary {
  const days: DaySummary[] = [...stats.daily]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((d) => ({ ...d, total: d.adsBlocked + d.trackersBlocked }));

  const todayBucket = days.find((d) => d.date === today) ?? {
    date: today,
    adsBlocked: 0,
    trackersBlocked: 0,
    total: 0,
  };

  const topSites = Object.entries(stats.perSite)
    .map(([hostname, blocked]) => ({ hostname, blocked }))
    .sort((a, b) => b.blocked - a.blocked || a.hostname.localeCompare(b.hostname))
    .slice(0, topN);

  return {
    totalAds: stats.adsBlocked,
    totalTrackers: stats.trackersBlocked,
    totalBlocked: totalBlocked(stats),
    today: todayBucket,
    topSites,
    recentDays: days.slice(0, recentN),
    trackedSites: Object.keys(stats.perSite).length,
  };
}
