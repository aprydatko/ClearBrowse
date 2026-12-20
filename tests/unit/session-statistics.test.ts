import { describe, expect, it } from "vitest";
import { SessionCounter, categorizeMatchedRule } from "../../src/background/statistics.js";

describe("categorizeMatchedRule", () => {
  it("categorizes static rulesets by id", () => {
    expect(categorizeMatchedRule({ ruleId: 42, rulesetId: "ads_static" })).toBe("ads");
    expect(categorizeMatchedRule({ ruleId: 7, rulesetId: "trackers_static" })).toBe("trackers");
  });

  it("categorizes dynamic rules by fixed ID ranges", () => {
    expect(categorizeMatchedRule({ ruleId: 100_000, rulesetId: "_dynamic" })).toBe("ads");
    expect(categorizeMatchedRule({ ruleId: 129_999, rulesetId: "_dynamic" })).toBe("ads");
    expect(categorizeMatchedRule({ ruleId: 200_000, rulesetId: "_dynamic" })).toBe("trackers");
    expect(categorizeMatchedRule({ ruleId: 229_999, rulesetId: "_dynamic" })).toBe("trackers");
  });

  it("ignores whitelist allow-rules, user rules, and unknown rulesets", () => {
    expect(categorizeMatchedRule({ ruleId: 1, rulesetId: "_dynamic" })).toBeNull();
    expect(categorizeMatchedRule({ ruleId: 300_000, rulesetId: "_dynamic" })).toBeNull();
    expect(categorizeMatchedRule({ ruleId: 5, rulesetId: "something_else" })).toBeNull();
  });
});

describe("SessionCounter accuracy", () => {
  it("counts ads/trackers/total exactly for a scripted match stream", () => {
    const counter = new SessionCounter();
    const stream = [
      { ruleId: 10, rulesetId: "ads_static" },
      { ruleId: 11, rulesetId: "ads_static" },
      { ruleId: 12, rulesetId: "ads_static" },
      { ruleId: 3, rulesetId: "trackers_static" },
      { ruleId: 100_500, rulesetId: "_dynamic" },
      { ruleId: 200_500, rulesetId: "_dynamic" },
      { ruleId: 1, rulesetId: "_dynamic" }, // whitelist allow — not counted
    ];
    for (const rule of stream) counter.record(rule);
    expect(counter.snapshot()).toEqual({ adsBlocked: 4, trackersBlocked: 2, totalBlocked: 6 });
  });

  it("starts at zero and resets cleanly", () => {
    const counter = new SessionCounter();
    expect(counter.snapshot().totalBlocked).toBe(0);
    counter.record({ ruleId: 1, rulesetId: "ads_static" });
    counter.reset();
    expect(counter.snapshot()).toEqual({ adsBlocked: 0, trackersBlocked: 0, totalBlocked: 0 });
  });
});
