import { beforeAll, describe, expect, it } from "vitest";
import {
  PersistentStatsRecorder,
  SessionCounter,
  matchedEventDiagnostics,
  registerSessionStatsListener,
  type MatchedRuleLike,
} from "../../src/background/statistics.js";
import { EMPTY_STATS, type Stats } from "../../src/shared/types.js";
import { installChromeMock } from "../helpers/chromeMock.js";

/**
 * End-to-end stats pipeline test (Phase 4 diagnosis):
 * onRuleMatchedDebug event -> classification -> session counter +
 * PersistentStatsRecorder -> storage. Fires a concurrent burst exactly like
 * a real page load (dozens of matched rules within milliseconds), which is
 * what exposed the lost-update race in the recorder.
 */

type DebugListener = (info: { rule: MatchedRuleLike; request: { url: string } }) => void;

let fireEvent: DebugListener;
const counter = new SessionCounter();
let savedStats: Stats = structuredClone(EMPTY_STATS);
let saveCount = 0;
const recorder = new PersistentStatsRecorder(
  {
    load: async () => structuredClone(savedStats),
    save: async (s) => { saveCount++; savedStats = structuredClone(s); return structuredClone(s); },
  },
  60_000,
);

beforeAll(() => {
  installChromeMock();
  let captured: DebugListener | null = null;
  (chrome.declarativeNetRequest as unknown as Record<string, unknown>)["onRuleMatchedDebug"] = {
    addListener: (fn: DebugListener) => { captured = fn; },
  };
  const registered = registerSessionStatsListener(counter, recorder);
  expect(registered).toBe(true);
  if (!captured) throw new Error("listener was not captured from the mock event");
  fireEvent = captured;
});

const evt = (ruleId: number, rulesetId: string, url: string) => fireEvent({ rule: { ruleId, rulesetId }, request: { url } });

describe("event -> storage flow", () => {
  it("persists every event in a concurrent burst (no lost updates)", async () => {
    // Fire 30 events synchronously without awaiting between them, like a page load.
    for (let i = 0; i < 10; i++) evt(100 + i, "ads_static", "https://example.com/page");
    for (let i = 0; i < 5; i++) evt(200 + i, "trackers_static", "https://example.com/page");
    for (let i = 0; i < 15; i++) evt(100_000 + i, "_dynamic", "https://ads.example.net/x.js");
    evt(1, "_dynamic", "https://example.com/allowed.js"); // whitelist allow — must not count

    await recorder.flush();

    expect(counter.snapshot()).toEqual({ adsBlocked: 25, trackersBlocked: 5, totalBlocked: 30 });
    expect(savedStats.adsBlocked).toBe(25);
    expect(savedStats.trackersBlocked).toBe(5);
    expect(savedStats.perSite["example.com"]).toBe(15);
    expect(savedStats.perSite["ads.example.net"]).toBe(15);
    const today = savedStats.daily[savedStats.daily.length - 1];
    expect(today?.adsBlocked).toBe(25);
    expect(today?.trackersBlocked).toBe(5);
    expect(saveCount).toBeGreaterThanOrEqual(1);
  });

  it("diagnostics counters saw the same events by ruleset", () => {
    expect(matchedEventDiagnostics.received).toBe(31);
    expect(matchedEventDiagnostics.byRuleset["ads_static"]).toBe(10);
    expect(matchedEventDiagnostics.byRuleset["trackers_static"]).toBe(5);
    expect(matchedEventDiagnostics.byRuleset["_dynamic"]).toBe(16);
  });

  it("resetStats path clears recorder + session counter", async () => {
    await recorder.reset();
    counter.reset();
    expect(savedStats).toEqual(EMPTY_STATS);
    expect(counter.snapshot().totalBlocked).toBe(0);
  });
});
