import type { Card } from "@/lib/schema";

// Test helper: an in-memory stand-in for the HTTP API at the fetch boundary,
// so page tests exercise lib/api.ts and the page's real polling logic.
// Install with vi.stubGlobal("fetch", api.fetch).
//
// The card actions follow app/api/cards/[id]/*: claim (400 bad name, 404,
// 409 already_claimed or resolved), release (404, 409 not_claimed) and
// resolve (404, idempotent). GET /api/cards leaves out resolved cards.

export type FakeReply = { status: number; body: unknown };
export type CardActionName = "claim" | "release" | "resolve";

const MAX_NAME = 60;

const errorReply = (status: number, code: string, message: string): FakeReply => ({
  status,
  body: { error: { code, message } },
});

export function fakeApi(initial: Card[] = []) {
  const state = {
    cards: [...initial],
    /** When true, GET /api/cards answers 500. */
    failCards: false,
    /** Reply for POST /api/triage; the default stores nothing and answers 502. */
    triage: (_text: string): FakeReply => ({
      status: 502,
      body: { error: { code: "provider_unavailable", message: "The AI service is unavailable right now." } },
    }),
    /** A one-off reply for the next call of a card action, used instead of the normal handling. */
    failNext: {} as Partial<Record<CardActionName, FakeReply>>,
    calls: [] as { method: string; url: string; body: unknown }[],
  };

  const reply = ({ status, body }: FakeReply) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  function update(id: string, change: Partial<Card>): Card {
    const index = state.cards.findIndex((c) => c.id === id);
    const card = { ...state.cards[index], ...change };
    state.cards = state.cards.map((c, i) => (i === index ? card : c));
    return card;
  }

  function cardAction(action: CardActionName, id: string, body: unknown): FakeReply {
    const failure = state.failNext[action];
    if (failure) {
      delete state.failNext[action];
      return failure;
    }
    if (action === "claim") {
      const raw = body && typeof body === "object" ? (body as { name?: unknown }).name : undefined;
      const name = typeof raw === "string" ? raw.trim() : "";
      if (name.length === 0) return errorReply(400, "invalid_name", "Enter your name or team name to claim this card.");
      if (name.length > MAX_NAME) return errorReply(400, "invalid_name", `Name must be ${MAX_NAME} characters or fewer.`);
    }
    const card = state.cards.find((c) => c.id === id);
    if (!card) return errorReply(404, "not_found", "This card no longer exists.");

    switch (action) {
      case "claim": {
        if (card.status === "claimed") {
          return errorReply(409, "already_claimed", `This card was already claimed by ${card.claimedBy}.`);
        }
        if (card.status === "resolved") {
          return errorReply(409, "resolved", "This card is already resolved and cannot be claimed.");
        }
        const name = String((body as { name: string }).name).trim();
        return { status: 200, body: { card: update(id, { status: "claimed", claimedBy: name, claimedAt: new Date().toISOString() }) } };
      }
      case "release":
        if (card.status !== "claimed") return errorReply(409, "not_claimed", "This card is not claimed.");
        return { status: 200, body: { card: update(id, { status: "open", claimedBy: null, claimedAt: null }) } };
      case "resolve":
        return { status: 200, body: { card: update(id, { status: "resolved" }) } };
    }
  }

  async function fetchImpl(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    state.calls.push({ method, url, body });

    if (method === "GET" && url === "/api/cards") {
      if (state.failCards) {
        return reply({ status: 500, body: { error: { code: "storage_error", message: "Could not load the board." } } });
      }
      const cards = state.cards.filter((c) => c.status !== "resolved");
      return reply({ status: 200, body: { cards, serverTime: new Date().toISOString() } });
    }
    if (method === "POST" && url === "/api/triage") {
      return reply(state.triage(String((body as { text?: unknown })?.text ?? "")));
    }
    const action = /^\/api\/cards\/([^/]+)\/(claim|release|resolve)$/.exec(url);
    if (method === "POST" && action) {
      return reply(cardAction(action[2] as CardActionName, decodeURIComponent(action[1]), body));
    }
    return reply({ status: 404, body: { error: { code: "not_found", message: "Not found." } } });
  }

  return { state, fetch: fetchImpl };
}
