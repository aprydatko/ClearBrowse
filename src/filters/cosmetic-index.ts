import type { CosmeticIndex } from "../shared/types.js";
import type { ParsedLine } from "./filter-parser.js";

/**
 * Builds and queries the cosmetic-rule index (Phase 5).
 *
 * The index is built from the parsed cosmetic lines of downloaded lists.
 * Scriptlet/JS hiding lines never reach here (the parser classifies them
 * unsupported). Selectors are sanitized before storage: anything that could
 * break out of a <style> element or smuggle declarations is rejected.
 *
 * Domain matching mirrors ABP cosmetic semantics:
 *  - "" (generic) applies everywhere.
 *  - An entry matches its host and subdomains (`example.com` → `www.example.com`).
 *  - A trailing `.*` entry (`ticketmaster.*`) matches any TLD suffix.
 * Exceptions (`#@#`) for matching keys subtract their selectors.
 */

const MAX_SELECTORS_PER_KEY = 300;
const MAX_GENERIC_SELECTORS = 1_000;
const MAX_TOTAL_SELECTORS = 30_000;
const MAX_SELECTOR_LENGTH = 1_000;
const MAX_RETURNED_SELECTORS = 1_000;

export function isSafeSelector(selector: string): boolean {
  const s = selector.trim();
  if (!s || s.length > MAX_SELECTOR_LENGTH) return false;
  // No declaration blocks, tag breakouts, or scriptable URLs in a selector.
  // (`>` is allowed: it is the CSS child combinator; breakout needs `<`.)
  return !/[<{}]/.test(s) && !/expression\s*\(/i.test(s) && !/javascript:/i.test(s) && !/url\s*\(/i.test(s);
}

function pushSelector(map: Record<string, string[]>, key: string, selector: string, cap: number): void {
  const existing = map[key] ?? (map[key] = []);
  if (existing.length < cap && !existing.includes(selector)) existing.push(selector);
}

export function buildCosmeticIndex(listsLines: ParsedLine[][]): CosmeticIndex {
  const index: CosmeticIndex = { rules: {}, exceptions: {} };
  let total = 0;
  for (const lines of listsLines) {
    for (const line of lines) {
      if (line.kind !== "cosmetic") continue;
      const selector = line.selector.trim();
      if (!isSafeSelector(selector)) continue;
      if (total >= MAX_TOTAL_SELECTORS) break;
      const cap = line.domain === "" ? MAX_GENERIC_SELECTORS : MAX_SELECTORS_PER_KEY;
      const before = (index[line.exception ? "exceptions" : "rules"][line.domain] ?? []).length;
      pushSelector(line.exception ? index.exceptions : index.rules, line.domain, selector, cap);
      const after = (index[line.exception ? "exceptions" : "rules"][line.domain] ?? []).length;
      if (after > before) total++;
    }
  }
  return index;
}

function domainPartMatches(domainPart: string, hostname: string): boolean {
  if (domainPart === "") return true;
  return domainPart.split(",").some((rawEntry) => {
    const entry = rawEntry.trim().toLowerCase();
    if (!entry) return false;
    if (entry.endsWith(".*")) {
      return hostname.startsWith(entry.slice(0, -1)); // "ticketmaster." prefix
    }
    return hostname === entry || hostname.endsWith(`.${entry}`);
  });
}

/** Selectors applicable to a hostname: matching rules minus matching exceptions. */
export function selectorsForHostname(index: CosmeticIndex, hostname: string): string[] {
  const host = hostname.toLowerCase();
  const selected: string[] = [];
  const seen = new Set<string>();
  for (const [domainPart, selectors] of Object.entries(index.rules)) {
    if (!domainPartMatches(domainPart, host)) continue;
    for (const sel of selectors) {
      if (!seen.has(sel)) {
        seen.add(sel);
        selected.push(sel);
      }
    }
  }
  const exempt = new Set<string>();
  for (const [domainPart, selectors] of Object.entries(index.exceptions)) {
    if (!domainPartMatches(domainPart, host)) continue;
    for (const sel of selectors) exempt.add(sel);
  }
  return selected.filter((s) => !exempt.has(s)).slice(0, MAX_RETURNED_SELECTORS);
}

/** Build the injected stylesheet text from validated selectors. */
export function buildCosmeticCss(selectors: string[], isValid?: (sel: string) => boolean): string {
  const valid = isValid ?? (() => true);
  const lines: string[] = [];
  for (const sel of selectors) {
    if (!isSafeSelector(sel)) continue;
    let ok = false;
    try {
      ok = valid(sel.trim());
    } catch {
      ok = false;
    }
    if (ok) lines.push(`${sel.trim()} { display: none !important; }`);
  }
  return lines.join("\n");
}
