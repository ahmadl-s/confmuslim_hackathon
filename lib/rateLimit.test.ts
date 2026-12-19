import { afterEach, describe, expect, it, vi } from "vitest";
import { StorageNotConfigured } from "@/lib/db";
import { checkRateLimit, getClientKey, MESSAGE_RATE_LIMITED } from "@/lib/rateLimit";

const headers = (value?: string) => new Headers(value === undefined ? {} : { "x-forwarded-for": value });

describe("getClientKey", () => {
  it("uses the first address in x-forwarded-for, trimmed", () => {
    expect(getClientKey(headers("203.0.113.7, 10.0.0.1, 10.0.0.2"))).toBe("203.0.113.7");
    expect(getClientKey(headers("  198.51.100.4  "))).toBe("198.51.100.4");
  });

  it("falls back to unknown when the header is missing or its first entry is empty", () => {
    expect(getClientKey(headers())).toBe("unknown");
    expect(getClientKey(headers(""))).toBe("unknown");
    expect(getClientKey(headers(" , 10.0.0.1"))).toBe("unknown");
  });

  it("caps the key length", () => {
    expect(getClientKey(headers("a".repeat(500)))).toHaveLength(100);
  });
});

describe("checkRateLimit", () => {
  afterEach(() => vi.restoreAllMocks());

  it("calls check_rate_limit with 30 per 60 seconds and returns its result", async () => {
    const calls: unknown[][] = [];
    const sql = (strings: TemplateStringsArray, ...values: unknown[]) => {
      calls.push([strings.join("?"), ...values]);
      return Promise.resolve([{ ok: false }]);
    };
    await expect(checkRateLimit("203.0.113.7", sql)).resolves.toBe(false);
    expect(calls).toEqual([["select check_rate_limit(?, ?, ?) as ok", "203.0.113.7", 30, 60]]);
  });

  it("fails open on a database error and logs one line without the key", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const sql = () => Promise.reject(new TypeError("connection to postgres://secret failed"));
    await expect(checkRateLimit("203.0.113.7", sql)).resolves.toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).not.toContain("203.0.113.7");
    expect(line).not.toContain("secret");
  });

  it("rethrows StorageNotConfigured", async () => {
    const sql = () => Promise.reject(new StorageNotConfigured());
    await expect(checkRateLimit("x", sql)).rejects.toBeInstanceOf(StorageNotConfigured);
  });

  it("uses the agreed 429 message", () => {
    expect(MESSAGE_RATE_LIMITED).toBe("Too many requests. Please wait a minute and try again.");
  });
});
