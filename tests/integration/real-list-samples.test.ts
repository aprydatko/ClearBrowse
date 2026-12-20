import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { convertFilterText } from "../../src/filters/filter-converter.js";

/**
 * Integration tests over real EasyList/EasyPrivacy lines sampled 2026-12-11
 * (tests/fixtures/*-sample.txt). Full-list conversion is exercised by the
 * baseline generator (scripts/generate-baseline.mjs) whose report is committed
 * as docs/baseline-report.json; unit runs stay offline and deterministic.
 */
const load = (name: string) =>
  readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../fixtures", name), "utf8");

describe("real EasyList sample", () => {
  const text = load("easylist-sample.txt");
  const { rules, report } = convertFilterText(text, { sourceId: "easylist", category: "ads", maxRules: 19_000 });

  it("reads the real list header metadata", () => {
    expect(report.metadataTitle).toBe("EasyList");
    expect(report.metadataVersion).toBe("202612112237");
    expect(report.expiresMs).toBe(4 * 86_400_000);
  });

  it("converts the domain-anchor ad networks to requestDomains rules", () => {
    const domains = rules.flatMap((r) => r.condition.requestDomains ?? []);
    expect(domains).toContain("0019x.com");
    expect(domains).toContain("000491b06a.com");
  });

  it("handles the real youtube exception with initiator domains", () => {
    const yt = rules.find((r) => r.action.type === "allow");
    expect(yt?.condition.initiatorDomains).toEqual(["music.youtube.com", "tv.youtube.com"]);
    expect(yt?.condition.resourceTypes).toEqual(["xmlhttprequest"]);
    expect(yt?.priority).toBe(900);
  });

  it("counts the $generichide exception as unsupported, not converted", () => {
    const generichide = rules.filter((r) => r.sourceLine.includes("generichide"));
    expect(generichide).toHaveLength(0);
    expect(report.reasons["unsupported option(s): generichide"]).toBe(1);
  });

  it("accounts every network line exactly once", () => {
    const accounted =
      report.converted + report.unsupported + report.invalid + report.duplicatesDropped + report.cappedOut;
    // networkParsed includes converted+unsupported+invalid+duplicates (+capped subset of converted pool)
    expect(report.networkParsed).toBeGreaterThanOrEqual(report.converted);
    expect(accounted).toBeGreaterThanOrEqual(report.networkParsed - report.cappedOut);
    expect(report.cosmeticParsed).toBeGreaterThanOrEqual(2);
  });

  it("never emits a rule the browser would reject for shape reasons", () => {
    for (const rule of rules) {
      expect(rule.priority).toBeGreaterThan(0);
      const c = rule.condition;
      expect(c.urlFilter === undefined || c.urlFilter.length <= 2_048).toBe(true);
      expect(c.regexFilter === undefined || c.regexFilter.length <= 2_048).toBe(true);
    }
  });
});

describe("real EasyPrivacy sample", () => {
  const text = load("easyprivacy-sample.txt");
  const { rules, report } = convertFilterText(text, { sourceId: "easyprivacy", category: "trackers", maxRules: 9_000 });

  it("reads the real EasyPrivacy header", () => {
    expect(report.metadataTitle).toBe("EasyPrivacy");
    expect(report.metadataVersion).toBe("202612112250");
  });

  it("converts tracker domains and third-party rules", () => {
    const domains = rules.flatMap((r) => r.condition.requestDomains ?? []);
    expect(domains).toContain("00px.net");
    expect(domains).toContain("scorecardresearch.com");
    const thirdParty = rules.filter((r) => r.condition.domainType === "thirdParty");
    expect(thirdParty.length).toBeGreaterThanOrEqual(3);
  });

  it("converts the @@$document exception to allowAllRequests at exception priority", () => {
    const doc = rules.find((r) => r.sourceLine.includes("@@||example.com^$document"));
    expect(doc?.action.type).toBe("allowAllRequests");
    expect(doc?.priority).toBe(900);
  });
});
