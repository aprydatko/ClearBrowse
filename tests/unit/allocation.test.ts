import { describe, expect, it } from "vitest";
import { ALLOCATION_SHARES, convertFilterText } from "../../src/filters/filter-converter.js";

/** Phase 2.1 rank-reserved allocation regression tests. */

function buildPoolText(): string {
  const lines: string[] = [];
  // 100 rank-0 domain rules (source order: obscure first, popular late)
  for (let i = 0; i < 100; i++) lines.push(`||obscure-${i}.example.com^`);
  lines.push("||popular.example.net^");
  // 100 rank-1 path rules
  for (let i = 0; i < 100; i++) lines.push(`||host-${i}.example.com/banner-${i}.js`);
  // 20 rank-2 path rules
  for (let i = 0; i < 20; i++) lines.push(`/ads/pixel-${i}.gif`);
  // 10 exceptions
  for (let i = 0; i < 10; i++) lines.push(`@@||allow-${i}.example.com^`);
  // 5 regex rules
  for (let i = 0; i < 5; i++) lines.push(`/track[a-z]${i}\\.js/`);
  return lines.join("\n");
}

const convert = (maxRules = 50) =>
  convertFilterText(buildPoolText(), {
    sourceId: "alloc",
    category: "ads",
    maxRules,
    watchlist: ["popular.example.net"],
  });

describe("rank-reserved allocation", () => {
  it("rank-0 cannot consume the whole budget; every bucket gets its reserve", () => {
    const { rules, report } = convert(50);
    expect(rules).toHaveLength(50);

    const rank0 = report.selectedByRank["0"] ?? 0;
    const rank1 = report.selectedByRank["1"] ?? 0;
    const rank2 = report.selectedByRank["2"] ?? 0;
    const regex = report.selectedByRank["4"] ?? 0;

    // Regex reserve: all 5 regex rules fit under the cap.
    expect(regex).toBe(5);
    // Rank-1 quota is 32% of the non-regex budget (45) ≈ 14, plus any
    // redistribution; it must be substantial and bounded well below 50.
    expect(rank1).toBeGreaterThanOrEqual(14);
    expect(rank1).toBeLessThan(50);
    expect(rank2).toBeGreaterThanOrEqual(5); // 13% of 45 ≈ 5
    expect(rank0).toBeLessThan(50 - rank1); // rank0 alone must not fill the budget
    // Exceptions bucket: 8% of 45 ≈ 3 reserved, all 10 exist in pool.
    expect(report.exceptionsSelected).toBeGreaterThanOrEqual(3);
    expect(report.exceptionsSelected).toBeLessThanOrEqual(10);
    expect(ALLOCATION_SHARES.rank0).toBeLessThan(0.5);
  });

  it("selects exceptions at exception priority so they override matching blocks", () => {
    const { rules, report } = convert(50);
    expect(report.exceptionsSelected).toBeGreaterThan(0);
    const exceptions = rules.filter((r) => r.action.type === "allow");
    expect(exceptions.length).toBe(report.exceptionsSelected);
    for (const ex of exceptions) expect(ex.priority).toBe(900);
    const blocks = rules.filter((r) => r.action.type === "block");
    for (const b of blocks) expect(b.priority).toBeLessThan(900);
  });

  it("watchlist domain late in source order wins a rank-0 slot within quota", () => {
    const { rules, report } = convert(50);
    const domains = rules.flatMap((r) => r.condition.requestDomains ?? []);
    expect(domains).toContain("popular.example.net");
    expect(report.watchlistCoverage["popular.example.net"]).toMatchObject({
      poolRules: 1,
      selectedRules: 1,
    });
  });

  it("reports missing watchlist domains accurately instead of inventing rules", () => {
    const { rules, report } = convertFilterText(buildPoolText(), {
      sourceId: "alloc",
      category: "ads",
      maxRules: 50,
      watchlist: ["nonexistent-absent.example"],
    });
    expect(report.watchlistCoverage["nonexistent-absent.example"]).toEqual({ poolRules: 0, selectedRules: 0 });
    expect(rules.flatMap((r) => r.condition.requestDomains ?? [])).not.toContain("nonexistent-absent.example");
  });

  it("is deterministic: identical input+options produce identical output", () => {
    const a = convert(50);
    const b = convert(50);
    expect(JSON.stringify(a.rules)).toBe(JSON.stringify(b.rules));
    expect(JSON.stringify(a.report)).toBe(JSON.stringify(b.report));
  });

  it("redistributes leftover slots when a bucket pool is smaller than its quota", () => {
    const text = ["||only.example.com^", ...Array.from({ length: 30 }, (_, i) => `||r0-${i}.example.com^`)].join("\n");
    const { rules } = convertFilterText(text, { sourceId: "t", category: "ads", maxRules: 20 });
    // No rank-1/2/3/exception/regex rules exist: leftover must flow back to rank-0.
    expect(rules).toHaveLength(20);
  });

  it("respects the regex cap independently of other buckets", () => {
    const { report } = convertFilterText(buildPoolText(), {
      sourceId: "alloc",
      category: "ads",
      maxRules: 50,
      maxRegexRules: 2,
    });
    expect(report.regexConverted).toBe(2);
  });
});
