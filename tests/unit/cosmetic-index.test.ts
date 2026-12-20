import { describe, expect, it } from "vitest";
import { buildCosmeticIndex, buildCosmeticCss, isSafeSelector, selectorsForHostname } from "../../src/filters/cosmetic-index.js";
import { parseFilterList, type ParsedLine } from "../../src/filters/filter-parser.js";

const lines = (text: string): ParsedLine[] => parseFilterList(text).lines;

const index = buildCosmeticIndex([
  lines([
    "##.generic-ad",
    "example.com##.banner",
    "example.com#@#.banner", // exception removes .banner on example.com
    "shop.example.org##.promo",
    "ticketmaster.*##.ad-slot",
    "example.com##+js(set, x, y)", // scriptlet — parser marks unsupported, never indexed
  ].join("\n")),
]);

describe("cosmetic index selectorsForHostname", () => {
  it("generic selectors apply everywhere", () => {
    expect(selectorsForHostname(index, "anything.io")).toContain(".generic-ad");
  });

  it("domain selectors apply to the host and its subdomains", () => {
    expect(selectorsForHostname(index, "shop.example.org")).toContain(".promo");
    expect(selectorsForHostname(index, "example.com")).not.toContain(".banner"); // exception subtracted
    void index;
  });

  it("exceptions subtract on matching domains only", () => {
    const idx = buildCosmeticIndex([lines("example.com##.banner\nexample.com#@#.banner\n##.banner")]);
    // Generic .banner remains except where the domain exception matches.
    expect(selectorsForHostname(idx, "other.com")).toContain(".banner");
    expect(selectorsForHostname(idx, "example.com")).not.toContain(".banner");
    expect(selectorsForHostname(idx, "www.example.com")).not.toContain(".banner");
  });

  it("wildcard TLD entries match any suffix", () => {
    expect(selectorsForHostname(index, "ticketmaster.com")).toContain(".ad-slot");
    expect(selectorsForHostname(index, "ticketmaster.co.uk")).toContain(".ad-slot");
    expect(selectorsForHostname(index, "otherticketmaster.com")).not.toContain(".ad-slot");
  });

  it("scriptlet lines are never indexed", () => {
    const all = Object.values(index.rules).flat();
    expect(all.some((s) => s.includes("+js"))).toBe(false);
  });

  it("deduplicates selectors across matching keys", () => {
    const idx = buildCosmeticIndex([lines("##.dup\nexample.com##.dup")]);
    const sels = selectorsForHostname(idx, "example.com");
    expect(sels.filter((s) => s === ".dup")).toHaveLength(1);
  });
});

describe("selector safety + CSS building", () => {
  it("rejects style-breakout and scriptable selectors", () => {
    expect(isSafeSelector(".ad")).toBe(true);
    expect(isSafeSelector(".ad { color: red")).toBe(false);
    expect(isSafeSelector("</style><script>alert(1)</script>")).toBe(false);
    expect(isSafeSelector("a { background: url(javascript:alert(1)) }")).toBe(false);
    expect(isSafeSelector("")).toBe(false);
  });

  it("buildCosmeticCss emits display:none rules only for valid selectors", () => {
    const css = buildCosmeticCss([".good", ".bad {x}", "#also-good > div"], (sel) => !sel.includes("bad"));
    expect(css).toContain(".good { display: none !important; }");
    expect(css).toContain("#also-good > div { display: none !important; }");
    expect(css).not.toContain(".bad");
  });
});
