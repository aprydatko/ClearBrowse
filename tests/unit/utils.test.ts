import { describe, expect, it } from "vitest";
import { dateKey, hostnameFromUrl, isHostWhitelisted, isValidHostname, siteHostnameFromUrl, toWhitelistHostname } from "../../src/shared/utils.js";

describe("hostnameFromUrl", () => {
  it("extracts and normalizes the host", () => {
    expect(hostnameFromUrl("https://WWW.Example.COM:8443/path?q=1")).toBe("www.example.com");
  });

  it("returns null for missing or unparseable input", () => {
    expect(hostnameFromUrl(undefined)).toBeNull();
    expect(hostnameFromUrl("")).toBeNull();
    expect(hostnameFromUrl("not a url")).toBeNull();
    expect(hostnameFromUrl("chrome://extensions")).toBe("extensions");
  });
});

describe("isValidHostname", () => {
  it("accepts normal hosts and IPv4", () => {
    expect(isValidHostname("example.com")).toBe(true);
    expect(isValidHostname("sub.example.co.uk")).toBe(true);
    expect(isValidHostname("192.168.0.1")).toBe(true);
    expect(isValidHostname("999.1.1.1")).toBe(false);
  });

  it("rejects schemes, paths, spaces, and dotless names", () => {
    expect(isValidHostname("https://example.com")).toBe(false);
    expect(isValidHostname("example.com/path")).toBe(false);
    expect(isValidHostname("exa mple.com")).toBe(false);
    expect(isValidHostname("localhost")).toBe(false);
    expect(isValidHostname("-bad.com")).toBe(false);
  });
});

describe("toWhitelistHostname", () => {
  it("accepts urls and bare hosts, keeping www as-is", () => {
    expect(toWhitelistHostname("https://www.example.com/article")).toBe("www.example.com");
    expect(toWhitelistHostname("Example.com")).toBe("example.com");
  });
});

describe("siteHostnameFromUrl (popup current-site detection)", () => {
  it("returns the host for real websites including localhost and IPs", () => {
    expect(siteHostnameFromUrl("https://WWW.Example.COM/page")).toBe("www.example.com");
    expect(siteHostnameFromUrl("http://localhost:3000/dev")).toBe("localhost");
    expect(siteHostnameFromUrl("http://192.168.1.10/admin")).toBe("192.168.1.10");
  });

  it("returns null for browser-internal pages instead of a fake hostname", () => {
    expect(siteHostnameFromUrl("chrome://extensions")).toBeNull();
    expect(siteHostnameFromUrl("edge://settings/appearance")).toBeNull();
    expect(siteHostnameFromUrl("chrome-extension://abc123/popup.html")).toBeNull();
    expect(siteHostnameFromUrl("about:blank")).toBeNull();
    expect(siteHostnameFromUrl("about:config")).toBeNull();
    expect(siteHostnameFromUrl("devtools://devtools/bundled/inspector.html")).toBeNull();
  });

  it("returns null for missing/unparseable input and file pages without a host", () => {
    expect(siteHostnameFromUrl(undefined)).toBeNull();
    expect(siteHostnameFromUrl("")).toBeNull();
    expect(siteHostnameFromUrl("file:///home/user/page.html")).toBeNull();
  });
});

describe("isHostWhitelisted (subdomain semantics)", () => {
  const wl = ["example.com", "shop.other.org"];
  it("matches the exact host and any subdomain", () => {
    expect(isHostWhitelisted("example.com", wl)).toBe(true);
    expect(isHostWhitelisted("www.example.com", wl)).toBe(true);
    expect(isHostWhitelisted("deep.sub.example.com", wl)).toBe(true);
    expect(isHostWhitelisted("shop.other.org", wl)).toBe(true);
  });

  it("does not match lookalikes or parent domains of entries", () => {
    expect(isHostWhitelisted("notexample.com", wl)).toBe(false);
    expect(isHostWhitelisted("example.com.evil.io", wl)).toBe(false);
    expect(isHostWhitelisted("other.org", wl)).toBe(false);
    expect(isHostWhitelisted("example.com", [])).toBe(false);
  });
});

describe("dateKey", () => {
  it("formats local YYYY-MM-DD with zero padding", () => {
    expect(dateKey(new Date(2026, 0, 5))).toBe("2026-01-05");
    expect(dateKey(new Date(2026, 11, 31))).toBe("2026-12-31");
  });
});
