import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  claimCard,
  fetchCards,
  NETWORK_ERROR_MESSAGE,
  triageMessage,
  UNEXPECTED_ERROR_MESSAGE,
} from "@/lib/api";

afterEach(() => vi.unstubAllGlobals());

function respond(status: number, body: string) {
  vi.stubGlobal("fetch", async () => new Response(body, { status, headers: { "Content-Type": "application/json" } }));
}

describe("lib/api", () => {
  it("returns cards and serverTime from GET /api/cards", async () => {
    respond(200, JSON.stringify({ cards: [], serverTime: "2026-12-19T06:00:00.000Z" }));
    await expect(fetchCards()).resolves.toEqual({ cards: [], serverTime: "2026-12-19T06:00:00.000Z" });
  });

  it("returns fromFallback and dropped from POST /api/triage", async () => {
    respond(200, JSON.stringify({ cards: [], fromFallback: true, dropped: 2 }));
    await expect(triageMessage("hi")).resolves.toEqual({ cards: [], fromFallback: true, dropped: 2 });
  });

  it("throws the server's error code and message", async () => {
    respond(409, JSON.stringify({ error: { code: "already_claimed", message: "This card was already claimed by Team A." } }));
    const err = await claimCard("id-1", "Team B").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: "already_claimed", message: "This card was already claimed by Team A." });
  });

  it("uses a generic message for a non-JSON error page", async () => {
    respond(502, "<html>Bad gateway</html>");
    await expect(fetchCards()).rejects.toMatchObject({ status: 502, message: UNEXPECTED_ERROR_MESSAGE });
  });

  it("uses the network message when the request never gets a response", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(fetchCards()).rejects.toMatchObject({ status: 0, code: "network_error", message: NETWORK_ERROR_MESSAGE });
  });
});
