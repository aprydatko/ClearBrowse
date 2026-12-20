import { describe, expect, it, vi } from "vitest";
import { isValidMessage, isValidSettingsPatch, sendMessage } from "../../src/shared/messaging.js";

describe("isValidMessage", () => {
  it("accepts well-formed messages", () => {
    expect(isValidMessage({ type: "getState" })).toBe(true);
    expect(isValidMessage({ type: "setSettings", patch: { theme: "dark" } })).toBe(true);
    expect(isValidMessage({ type: "addToWhitelist", hostname: "example.com" })).toBe(true);
  });

  it("rejects malformed messages", () => {
    expect(isValidMessage(null)).toBe(false);
    expect(isValidMessage({ type: "nope" })).toBe(false);
    expect(isValidMessage({ type: "addToWhitelist" })).toBe(false);
    expect(isValidMessage({ type: "setSettings", patch: { theme: "neon", protectionEnabled: "yes" } })).toBe(true); // patch object exists; sanitizer drops bad fields
  });
});

describe("sendMessage response normalization (the '.ok' TypeError regression)", () => {
  it("returns a well-formed error when Chrome resolves undefined (no receiver)", async () => {
    vi.stubGlobal("chrome", { runtime: { sendMessage: async () => undefined } });
    await expect(sendMessage({ type: "getState" })).resolves.toMatchObject({ ok: false });
  });

  it("returns a well-formed error for malformed responses", async () => {
    vi.stubGlobal("chrome", { runtime: { sendMessage: async () => "garbage" } });
    await expect(sendMessage({ type: "ping" })).resolves.toMatchObject({ ok: false });
    vi.stubGlobal("chrome", { runtime: { sendMessage: async () => ({ noOkField: true }) } });
    await expect(sendMessage({ type: "ping" })).resolves.toMatchObject({ ok: false });
  });

  it("passes through well-formed responses untouched", async () => {
    vi.stubGlobal("chrome", { runtime: { sendMessage: async () => ({ ok: true, pong: true }) } });
    await expect(sendMessage({ type: "ping" })).resolves.toEqual({ ok: true, pong: true });
  });

  it("converts rejections to ok:false instead of throwing", async () => {
    vi.stubGlobal("chrome", {
      runtime: { sendMessage: async () => { throw new Error("The message port closed"); } },
    });
    const res = await sendMessage({ type: "getState" });
    expect(res.ok).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe("isValidSettingsPatch", () => {
  it("keeps only typed known fields", () => {
    expect(isValidSettingsPatch({ protectionEnabled: true, theme: "neon", extra: 1 })).toEqual({ protectionEnabled: true });
  });

  it("returns null for non-objects", () => {
    expect(isValidSettingsPatch("dark")).toBeNull();
    expect(isValidSettingsPatch(null)).toBeNull();
  });
});
