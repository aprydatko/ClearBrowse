/** Pure helpers. No chrome.* access. */

/** Extract the hostname from an absolute URL string, or null if unparseable. */
export function hostnameFromUrl(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    return host ? normalizeHostname(host) : null;
  } catch {
    return null;
  }
}

const INTERNAL_PAGE_PROTOCOLS = new Set([
  "chrome:", "chrome-extension:", "edge:", "about:", "moz-extension:", "devtools:", "view-source:",
]);

/**
 * Hostname of the site a popup should attribute the current tab to, or null
 * for browser-internal pages (chrome://, edge://, about:, extension pages…)
 * where "current website" is meaningless. Plain http/https/file hosts,
 * including localhost and IPs, are returned (normalized).
 */
export function siteHostnameFromUrl(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (INTERNAL_PAGE_PROTOCOLS.has(parsed.protocol)) return null;
    return parsed.hostname ? normalizeHostname(parsed.hostname) : null;
  } catch {
    return null;
  }
}

/** Lower-case, trim, and strip a single trailing dot. Does NOT strip "www." —
 *  whitelist entries mean exactly the host the user is visiting. */
export function normalizeHostname(host: string): string {
  return host.trim().toLowerCase().replace(/\.$/, "");
}

const HOSTNAME_RE =
  /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

export function isValidHostname(host: string): boolean {
  if (!host || host.length > 253) return false;
  if (host.includes("://") || host.includes("/") || host.includes(" ")) return false;
  // Bare IPv4 literals are acceptable whitelist entries.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    return host.split(".").every((part) => Number(part) <= 255);
  }
  return HOSTNAME_RE.test(host) && host.includes(".");
}

/** Normalize user/tab input into a whitelistable hostname, or null if invalid. */
export function toWhitelistHostname(input: string): string | null {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;
  const fromUrl = hostnameFromUrl(trimmed);
  const host = fromUrl ?? normalizeHostname(trimmed.replace(/^https?:\/\//, "").split("/")[0] ?? "");
  return isValidHostname(host) ? host : null;
}

/**
 * Whitelist membership with DNR-consistent subdomain semantics: an entry for
 * `example.com` covers `example.com` itself and any subdomain
 * (`www.example.com`, `shop.example.com`), mirroring how the
 * `initiatorDomains` allow-rules match. Entries are stored as the exact host
 * the user visited; matching is suffix-aware. Input must already be normalized.
 */
export function isHostWhitelisted(hostname: string, whitelist: readonly string[]): boolean {
  return whitelist.some((entry) => hostname === entry || hostname.endsWith(`.${entry}`));
}

/** Local calendar day key: YYYY-MM-DD. */
export function dateKey(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.floor(value)));
}
