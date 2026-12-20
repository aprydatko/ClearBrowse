import { beforeEach, describe, expect, it } from "vitest";
import {
  applyDynamicRules,
  getBrowserCapabilities,
  syncAllRules,
  syncWhitelistRules,
} from "../../src/background/rule-manager.js";
import { setSettings, setWhitelist } from "../../src/storage/storage.js";
import { installChromeMock, type DnrCall } from "../helpers/chromeMock.js";

interface MockStoreWithDnr {
  dnr: {
    dynamicRules: Array<Record<string, unknown>>;
    enabledRulesets: Set<string>;
    calls: DnrCall[];
  };
  data: Record<string, unknown>;
}

function setup() {
  const store = installChromeMock() as unknown as MockStoreWithDnr;
  return store;
}

const storedRule = (domain: string, priority = 1) => ({
  action: { type: "block" },
  condition: { requestDomains: [domain] },
  priority,
});

beforeEach(() => {
  setup();
});

describe("getBrowserCapabilities", () => {
  it("reads limits from the browser API and clamps to our budgets", async () => {
    const caps = await getBrowserCapabilities();
    expect(caps.maxDynamicRules).toBeLessThanOrEqual(30_000);
    expect(caps.maxRegexRules).toBeLessThanOrEqual(900);
    expect(caps.availableStaticRules).toBe(330_000);
  });
});

describe("applyDynamicRules", () => {
  it("assigns IDs inside the category range and replaces atomically", async () => {
    const store = setup();
    store.dnr.dynamicRules = [{ id: 100_005, priority: 1, action: { type: "block" }, condition: {} }];
    const result = await applyDynamicRules("ads", [storedRule("a.com"), storedRule("b.com")]);
    expect(result.applied).toBe(2);
    const ids = store.dnr.dynamicRules.map((r) => r["id"] as number).sort((a, b) => a - b);
    expect(ids).toEqual([100_000, 100_001]); // old 100005 removed in the same update
    expect(store.dnr.dynamicRules.every((r) => (r["id"] as number) < 200_000)).toBe(true);
  });

  it("drops regexes the browser says are unsupported, keeps the rest", async () => {
    const store = setup();
    const result = await applyDynamicRules("trackers", [
      { action: { type: "block" }, condition: { regexFilter: "good[0-9]+" }, priority: 1 },
      { action: { type: "block" }, condition: { regexFilter: "(?=look)ahead" }, priority: 1 },
      storedRule("t.example"),
    ]);
    expect(result.droppedRegex).toBe(1);
    expect(result.applied).toBe(2);
    expect(store.dnr.dynamicRules).toHaveLength(2);
  });

  it("skips the update call when the identical rules are already installed (Phase 6 optimization)", async () => {
    const store = setup();
    const rules = [storedRule("a.com"), storedRule("b.com")];
    await applyDynamicRules("ads", rules);
    const callsAfterFirst = store.dnr.calls.filter((c) => c.method === "updateDynamicRules").length;
    expect(callsAfterFirst).toBe(1);

    // Second application of the same set (e.g. next worker startup): no-op.
    const result = await applyDynamicRules("ads", rules);
    expect(result.applied).toBe(2);
    expect(store.dnr.calls.filter((c) => c.method === "updateDynamicRules").length).toBe(1);

    // A changed set still goes through the atomic replace.
    await applyDynamicRules("ads", [storedRule("c.com")]);
    expect(store.dnr.calls.filter((c) => c.method === "updateDynamicRules").length).toBe(2);
  });

  it("leaves previous rules in place when the update throws", async () => {
    const store = setup();
    store.dnr.dynamicRules = [{ id: 200_000, priority: 1, action: { type: "block" }, condition: {} }];
    const dnr = chrome.declarativeNetRequest as unknown as Record<string, unknown>;
    const original = dnr["updateDynamicRules"];
    dnr["updateDynamicRules"] = async () => { throw new Error("quota"); };
    await expect(applyDynamicRules("trackers", [storedRule("x.com")])).rejects.toThrow("quota");
    // The mock throws before mutating, mirroring a rejected browser update:
    // previously installed rules are untouched because we issue exactly one call.
    expect(store.dnr.dynamicRules.map((r) => r["id"])).toEqual([200_000]);
    dnr["updateDynamicRules"] = original;
  });
});

describe("syncWhitelistRules and priority", () => {
  it("installs allow rules at priority 1000, above $important blocks and exceptions", async () => {
    const store = setup();
    await setWhitelist(["example.com"]);
    await syncWhitelistRules();
    const rule = store.dnr.dynamicRules.find((r) => r["id"] === 1);
    expect(rule).toMatchObject({
      priority: 1000,
      action: { type: "allow" },
      condition: { initiatorDomains: ["example.com"] },
    });
  });

  it("removes whitelist rules when protection is off", async () => {
    const store = setup();
    await setWhitelist(["example.com"]);
    await syncWhitelistRules();
    await setSettings({ protectionEnabled: false });
    await syncWhitelistRules();
    expect(store.dnr.dynamicRules).toHaveLength(0);
  });
});

describe("syncAllRules toggles", () => {
  it("disables both static rulesets and clears dynamics when protection is off", async () => {
    const store = setup();
    await setSettings({ protectionEnabled: false });
    await syncAllRules();
    expect([...store.dnr.enabledRulesets]).toEqual([]);
  });

  it("disables only the trackers ruleset when trackers are off", async () => {
    const store = setup();
    await setSettings({ trackersEnabled: false });
    await syncAllRules();
    expect(store.dnr.enabledRulesets.has("ads_static")).toBe(true);
    expect(store.dnr.enabledRulesets.has("trackers_static")).toBe(false);
  });
});
