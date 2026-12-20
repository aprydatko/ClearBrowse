import { describe, expect, it } from "vitest";
import { parseFilterList, parseLine } from "../../src/filters/filter-parser.js";

describe("parseLine network rules", () => {
  it("parses options: resource types, third-party negation, domain lists", () => {
    const parsed = parseLine("||ads.example.com/banner.js$script,~image,domain=foo.com|~bar.com,third-party");
    expect(parsed.kind).toBe("network");
    if (parsed.kind !== "network") return;
    expect(parsed.pattern).toBe("||ads.example.com/banner.js");
    expect(parsed.options.resourceTypes).toEqual(["script"]);
    expect(parsed.options.excludedResourceTypes).toEqual(["image"]);
    expect(parsed.options.domains).toEqual(["foo.com"]);
    expect(parsed.options.excludedDomains).toEqual(["bar.com"]);
    expect(parsed.options.thirdParty).toBe(true);
  });

  it("parses @@ exceptions and $important", () => {
    const parsed = parseLine("@@||example.com^$document,important");
    expect(parsed.kind).toBe("network");
    if (parsed.kind !== "network") return;
    expect(parsed.exception).toBe(true);
    expect(parsed.options.important).toBe(true);
    expect(parsed.options.resourceTypes).toEqual(["main_frame"]);
  });

  it("parses regex-form patterns with options", () => {
    const parsed = parseLine("/ads\\d+\\.js/$script");
    expect(parsed.kind).toBe("network");
    if (parsed.kind !== "network") return;
    expect(parsed.regex).toBe("ads\\d+\\.js");
    expect(parsed.options.resourceTypes).toEqual(["script"]);
  });

  it("does not misread plain path patterns as regexes (real EasyList lines)", () => {
    for (const line of ["/88/tag.min.js", "/a/display.php$script", "/.bootscripts/analytics.min.js$third-party"]) {
      const parsed = parseLine(line);
      expect(parsed.kind).toBe("network");
      if (parsed.kind !== "network") return;
      expect(parsed.regex).toBeNull();
      expect(parsed.pattern.startsWith("/")).toBe(true);
    }
  });

  it("records unknown options instead of dropping them", () => {
    const parsed = parseLine("||x.com^$popup,redirect=noop-js");
    expect(parsed.kind).toBe("network");
    if (parsed.kind !== "network") return;
    expect(parsed.unknownOptions).toContain("popup");
    expect(parsed.unknownOptions).toContain("redirect=noop-js");
  });
});

describe("parseLine cosmetic and other kinds", () => {
  it("parses generic and domain cosmetic rules and exceptions", () => {
    expect(parseLine("##.ad")).toMatchObject({ kind: "cosmetic", domain: "", selector: ".ad", exception: false });
    expect(parseLine("example.com#@#.ad")).toMatchObject({ kind: "cosmetic", domain: "example.com", exception: true });
  });

  it("marks scriptlet syntax unsupported", () => {
    expect(parseLine("example.com##+js(set, foo, bar)")).toMatchObject({ kind: "unsupported" });
    expect(parseLine("example.com#$#div")).toMatchObject({ kind: "unsupported" });
  });

  it("classifies empty, comment, and header lines", () => {
    expect(parseLine("  ")).toEqual({ kind: "empty" });
    expect(parseLine("! just a comment")).toEqual({ kind: "comment" });
    expect(parseLine("! Expires: 4 days")).toMatchObject({ kind: "header", key: "Expires", value: "4 days" });
  });
});

describe("parseFilterList metadata", () => {
  it("extracts title, version, and expiry (EasyList header shape)", () => {
    const { metadata } = parseFilterList("[Adblock Plus 2.0]\n! Version: 202612112237\n! Title: EasyList\n! Expires: 4 days (update frequency)");
    expect(metadata.title).toBe("EasyList");
    expect(metadata.version).toBe("202612112237");
    expect(metadata.expiresMs).toBe(4 * 86_400_000);
  });
});
