import { describe, expect, it } from "vitest";
import { convertFilterText, estimateRegexComplexity, isLikelyUnsupportedRegex } from "../../src/filters/filter-converter.js";
import { VALID_DNR_RESOURCE_TYPES } from "../../src/filters/filter-parser.js";

const convert = (lines: string[], maxRules = 100) =>
  convertFilterText(lines.join("\n"), { sourceId: "test", category: "ads", maxRules });

describe("network pattern conversion", () => {
  it("converts ||host^ to a requestDomains block rule (rank 0)", () => {
    const { rules, report } = convert(["||doubleclick.net^"]);
    expect(report.converted).toBe(1);
    expect(rules[0]).toMatchObject({
      action: { type: "block" },
      condition: { requestDomains: ["doubleclick.net"] },
      priority: 1,
      rank: 0,
    });
  });

  it("converts ||host/path to an anchored urlFilter (rank 1)", () => {
    const { rules } = convert(["||ads.example.com/banner.js"]);
    expect(rules[0]?.condition).toEqual({ urlFilter: "||ads.example.com/banner.js" });
    expect(rules[0]?.rank).toBe(1);
  });

  it("maps resource types, thirdParty, initiatorDomains/excluded", () => {
    const { rules } = convert(["/trk.js$script,image,third-party,domain=a.com|~b.com"]);
    expect(rules[0]?.condition).toMatchObject({
      resourceTypes: ["script", "image"],
      domainType: "thirdParty",
      initiatorDomains: ["a.com"],
      excludedInitiatorDomains: ["b.com"],
    });
  });

  it("only ever emits valid DNR resourceTypes (never webRequest names like img/subdocument)", () => {
    const { rules } = convert([
      "||a.com/x.js$script,image,subdocument,stylesheet,font,media,xmlhttprequest,ping,websocket,other,object",
      "||b.com^$~image,~script",
      "||c.com^$document",
    ]);
    for (const rule of rules) {
      for (const t of [...(rule.condition.resourceTypes ?? []), ...(rule.condition.excludedResourceTypes ?? [])]) {
        expect(VALID_DNR_RESOURCE_TYPES.has(t)).toBe(true);
      }
    }
    const resourceRule = rules.find((r) => r.sourceLine.includes("||a.com/x.js"));
    expect(resourceRule?.condition.resourceTypes).toContain("image");
    expect(resourceRule?.condition.resourceTypes).toContain("sub_frame");
  });

  it("treats $prefetch as unsupported (no DNR equivalent), not converted", () => {
    const { report } = convert(["||a.com^$prefetch"]);
    expect(report.converted).toBe(0);
    expect(report.unsupported).toBe(1);
  });

  it("converts regex rules and ranks them last", () => {
    const { rules } = convert(["/ads\\d+\\.js/", "||tracker.example^"]);
    expect(rules.map((r) => r.isRegex)).toEqual([false, true]);
    expect(rules[1]?.condition).toEqual({ regexFilter: "ads\\d+\\.js" });
  });
});

describe("exceptions and priorities", () => {
  it("converts @@ to allow above normal blocks, and $important exceptions higher still", () => {
    const { rules } = convert(["||a.com^", "@@||a.com^$script", "@@||a.com^$important"]);
    const byPriority = rules.map((r) => r.priority).sort((x, y) => x - y);
    expect(byPriority).toEqual([1, 900, 950]);
    expect(rules.find((r) => r.priority === 900)?.action.type).toBe("allow");
  });

  it("converts @@$document to allowAllRequests", () => {
    const { rules } = convert(["@@||example.com^$document"]);
    expect(rules[0]?.action.type).toBe("allowAllRequests");
  });

  it("boosts $important blocks above normal blocks but below exceptions", () => {
    const { rules } = convert(["||a.com^$important", "@@||a.com^"]);
    expect(rules.map((r) => r.priority).sort((x, y) => x - y)).toEqual([10, 900]);
  });
});

describe("accounting: unsupported, invalid, duplicates, caps", () => {
  it("counts unsupported options and non-RE2 regexes without dropping silently", () => {
    const { report } = convert([
      "||a.com^$popup",
      "||b.com^$redirect=noop-js",
      "/(?=a)b/",
      "/(a)\\1/",
    ]);
    expect(report.converted).toBe(0);
    expect(report.unsupported).toBe(4);
    expect(Object.keys(report.reasons).length).toBeGreaterThan(0);
  });

  it("counts malformed rules as invalid", () => {
    const { report } = convert(["||^", "$script"]);
    expect(report.invalid).toBe(2);
  });

  it("deduplicates identical rules", () => {
    const { rules, report } = convert(["||a.com^", "||a.com^"]);
    expect(rules).toHaveLength(1);
    expect(report.duplicatesDropped).toBe(1);
  });

  it("applies the rule cap keeping most-specific rules first", () => {
    const { rules, report } = convert(["broadpattern", "/regex$/", "||specific.example^"], 2);
    expect(rules).toHaveLength(2);
    expect(rules[0]?.condition).toEqual({ requestDomains: ["specific.example"] });
    expect(report.cappedOut).toBe(1);
  });

  it("applies the regex cap independently", () => {
    const text = ["/a/", "/b/", "/c/"].join("\n");
    const { rules, report } = convertFilterText(text, { sourceId: "t", category: "ads", maxRules: 10, maxRegexRules: 2 });
    expect(rules).toHaveLength(2);
    expect(report.regexConverted).toBe(2);
    expect(report.cappedOut).toBe(1);
  });

  it("classifies cosmetic rules separately from network conversion", () => {
    const { report } = convert(["##.ad", "x.com#@#.ad", "||a.com^"]);
    expect(report.cosmeticParsed).toBe(1);
    expect(report.cosmeticExceptionsParsed).toBe(1);
    expect(report.converted).toBe(1);
  });
});

describe("isLikelyUnsupportedRegex", () => {
  it("accepts RE2-compatible, low-complexity patterns", () => {
    expect(isLikelyUnsupportedRegex("ads[0-9]+\\.js")).toBeNull();
    expect(isLikelyUnsupportedRegex("\\.gsmarena\\.com\\/[0-9]+\\.[a-z]+\\?s?Search=")).toBeNull();
  });

  it("rejects lookahead, backreferences, atomic groups, oversize", () => {
    expect(isLikelyUnsupportedRegex("(?=x)y")).not.toBeNull();
    expect(isLikelyUnsupportedRegex("(a)\\1")).not.toBeNull();
    expect(isLikelyUnsupportedRegex("(?>a)")).not.toBeNull();
    expect(isLikelyUnsupportedRegex("a".repeat(3000))).not.toBeNull();
  });

  it("rejects patterns whose compiled form risks Edge's 2KB limit (real EasyList cases)", () => {
    // Source-short but compiled-huge patterns actually shipped in EasyList:
    expect(isLikelyUnsupportedRegex("(https?:\\/\\/)104\\.154\\..{100,}")).not.toBeNull();
    expect(isLikelyUnsupportedRegex("(https?:\\/\\/)\\w{30,}\\.me\\/\\w{30,}\\.")).not.toBeNull();
    expect(isLikelyUnsupportedRegex("^https?:\\/\\/.*\\.(club|bid|biz|xyz|site|pro|info|online|icu|monster|buzz|website|biz|re|casa|top|one|space|network|live|systems|ml|world|life|co)\\/.*")).not.toBeNull();
    expect(isLikelyUnsupportedRegex("^https?:\\/\\/s3\\.*\\.amazonaws\\.com\\/[a-f0-9]{45,}\\/")).not.toBeNull();
  });

  it("complexity estimator ranks simple patterns far below expansive ones", () => {
    expect(estimateRegexComplexity("ads\\.js")).toBeLessThan(20);
    expect(estimateRegexComplexity("(https?:\\/\\/)104\\.154\\..{100,}")).toBeGreaterThan(100);
    expect(estimateRegexComplexity("/[0-9a-f]{32}/invoke\\.js")).toBeGreaterThan(estimateRegexComplexity("invoke\\.js"));
  });
});
