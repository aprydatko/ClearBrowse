import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { VALID_DNR_RESOURCE_TYPES } from "../../src/filters/filter-parser.js";
import { POPULAR_DOMAIN_WATCHLIST } from "../../src/shared/constants.js";

/**
 * Regression tests over the ACTUAL generated baseline JSON files
 * (public/rules/*.json — the exact artifacts copied into dist/).
 * Added after Edge rejected a stale copy containing webRequest enum names
 * ("img"/"subdocument") and over-complex regexes: converter unit tests alone
 * did not inspect the shipped files.
 */

interface GeneratedRule {
  id: number;
  priority: number;
  action: { type: string };
  condition: Record<string, unknown> & {
    resourceTypes?: string[];
    excludedResourceTypes?: string[];
    requestDomains?: string[];
    urlFilter?: string;
    regexFilter?: string;
  };
}

const load = (name: string): GeneratedRule[] =>
  JSON.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../public/rules", name), "utf8")) as GeneratedRule[];

const ads = load("ads.json");
const trackers = load("trackers.json");
const all = [...ads, ...trackers];

describe("generated baseline JSON files", () => {
  it("respect the 15,000-rule budget (9,000 ads / 6,000 trackers)", () => {
    expect(ads).toHaveLength(9_000);
    expect(trackers).toHaveLength(6_000);
    expect(all).toHaveLength(15_000);
  });

  it("contain no invalid DNR resource types (no img/subdocument/prefetch)", () => {
    for (const rule of all) {
      for (const t of [...(rule.condition.resourceTypes ?? []), ...(rule.condition.excludedResourceTypes ?? [])]) {
        expect(VALID_DNR_RESOURCE_TYPES.has(t), `rule ${rule.id} resourceType "${t}"`).toBe(true);
        expect(t).not.toBe("img");
        expect(t).not.toBe("subdocument");
      }
    }
  });

  it("contain no regex rules (static baseline excludes them: Edge 2KB compiled limit)", () => {
    const regexRules = all.filter((r) => typeof r.condition.regexFilter === "string");
    expect(regexRules).toHaveLength(0);
  });

  it("have unique positive integer IDs and valid priorities per file", () => {
    for (const rules of [ads, trackers]) {
      const ids = new Set(rules.map((r) => r.id));
      expect(ids.size).toBe(rules.length);
      for (const r of rules) {
        expect(Number.isInteger(r.id) && r.id >= 1).toBe(true);
        expect(r.priority).toBeGreaterThanOrEqual(1);
        expect(["block", "allow", "allowAllRequests"]).toContain(r.action.type);
      }
    }
  });

  it("include exception (allow) rules in both files so @@ overrides exist", () => {
    expect(ads.some((r) => r.action.type !== "block")).toBe(true);
    expect(trackers.some((r) => r.action.type !== "block")).toBe(true);
  });

  it("cover the required popular networks somewhere in the baseline", () => {
    const text = JSON.stringify(all);
    for (const domain of ["doubleclick.net", "googlesyndication.com", "googleadservices.com", "criteo.com", "amazon-adsystem.com", "adnxs.com"]) {
      expect(text).toContain(domain);
    }
    // Full watchlist: every domain with pool rules should be represented;
    // that per-domain accounting lives in docs/baseline-report.json — here we
    // assert at least the union coverage the report claims.
    const present = POPULAR_DOMAIN_WATCHLIST.filter((d) => text.includes(d));
    expect(present.length).toBeGreaterThanOrEqual(6);
  });

  it("every rule has a URL anchor the browser can match", () => {
    for (const rule of all) {
      const c = rule.condition;
      const anchored =
        c.urlFilter !== undefined || c.regexFilter !== undefined || c.requestDomains !== undefined;
      expect(anchored, `rule ${rule.id}`).toBe(true);
    }
  });
});
