import { afterEach, describe, expect, it, vi } from "vitest";
import { APIConnectionError, APIError } from "openai";
import {
  MAX_REPORTS,
  ProviderUnavailable,
  extractIncident,
  extractWith,
  stripFences,
  type Complete,
} from "@/lib/extractor";

const TEXT = "Tolong! 3 orang terperangkap di Taman Sri Muda. Ada bot untuk pinjam di Klang.";

function report(originalText: string, extra: Record<string, unknown> = {}) {
  return {
    type: "Rescue",
    urgency: "Critical",
    location: "Taman Sri Muda",
    peopleCount: 3,
    neededAction: "Send a boat to rescue three trapped people.",
    confidence: {
      type: "confident",
      urgency: "confident",
      location: "confident",
      peopleCount: "confident",
      neededAction: "confident",
    },
    originalText,
    ...extra,
  };
}

const valid = JSON.stringify({ reports: [report("3 orang terperangkap di Taman Sri Muda")] });

function scripted(...replies: (string | Error)[]): Complete & { calls: number } {
  const fn = Object.assign(
    async () => {
      const next = replies[Math.min(fn.calls, replies.length - 1)];
      fn.calls++;
      if (next instanceof Error) throw next;
      return next;
    },
    { calls: 0 },
  );
  return fn;
}

afterEach(() => vi.restoreAllMocks());

describe("stripFences", () => {
  it("removes a json code fence", () => {
    expect(stripFences('```json\n{"a":1}\n```')).toBe('{"a":1}');
  });
  it("leaves plain JSON unchanged", () => {
    expect(stripFences(' {"a":1} ')).toBe('{"a":1}');
  });
});

describe("extractWith", () => {
  it("returns normalized reports from a valid reply on the first attempt", async () => {
    const complete = scripted("```json\n" + valid + "\n```");
    const result = await extractWith(TEXT, complete);
    expect(complete.calls).toBe(1);
    expect(result).toMatchObject({ ok: true, dropped: 0 });
    if (result.ok) expect(result.reports[0].originalText).toBe("3 orang terperangkap di Taman Sri Muda");
  });

  it("forces unverified confidence for unknown location and people count", async () => {
    const reply = JSON.stringify({
      reports: [report("Ada bot untuk pinjam", { location: "Unknown ", peopleCount: "unknown" })],
    });
    const result = await extractWith(TEXT, scripted(reply));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.reports[0].location).toBe("unknown");
      expect(result.reports[0].confidence.location).toBe("unverified");
      expect(result.reports[0].confidence.peopleCount).toBe("unverified");
    }
  });

  it("retries once after invalid JSON and succeeds", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const complete = scripted("not json", valid);
    const result = await extractWith(TEXT, complete);
    expect(complete.calls).toBe(2);
    expect(result.ok).toBe(true);
  });

  it("returns parse_failure after two invalid replies", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const complete = scripted(JSON.stringify({ reports: [{ type: "Rescue" }] }));
    expect(await extractWith(TEXT, complete)).toEqual({ ok: false, reason: "parse_failure" });
    expect(complete.calls).toBe(2);
  });

  it("treats an untraceable originalText as invalid structure", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const complete = scripted(JSON.stringify({ reports: [report("Three people are trapped")] }));
    expect(await extractWith(TEXT, complete)).toEqual({ ok: false, reason: "parse_failure" });
    expect(complete.calls).toBe(2);
  });

  it("caps the result at MAX_REPORTS and reports the dropped count", async () => {
    const many = Array.from({ length: MAX_REPORTS + 2 }, () => report("Ada bot untuk pinjam di Klang"));
    const result = await extractWith(TEXT, scripted(JSON.stringify({ reports: many })));
    expect(result).toMatchObject({ ok: true, dropped: 2 });
    if (result.ok) expect(result.reports).toHaveLength(MAX_REPORTS);
  });

  it.each([
    ["network error", new APIConnectionError({ message: "fetch failed" })],
    ["429", new APIError(429, undefined, "rate limited", undefined)],
    ["503", new APIError(503, undefined, "unavailable", undefined)],
    ["402", new APIError(402, undefined, "billing", undefined)],
  ])("throws ProviderUnavailable on %s without retrying", async (_label, err) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const complete = scripted(err, valid);
    await expect(extractWith(TEXT, complete)).rejects.toBeInstanceOf(ProviderUnavailable);
    expect(complete.calls).toBe(1);
    // Logs never include the submitted message text.
    for (const call of log.mock.calls) expect(String(call[0])).not.toContain("terperangkap");
  });
});

describe("extractIncident", () => {
  it("throws ProviderUnavailable when AI_API_KEY is missing, without throwing at import", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const saved = process.env.AI_API_KEY;
    delete process.env.AI_API_KEY;
    try {
      await expect(extractIncident(TEXT)).rejects.toBeInstanceOf(ProviderUnavailable);
    } finally {
      if (saved !== undefined) process.env.AI_API_KEY = saved;
    }
  });
});
