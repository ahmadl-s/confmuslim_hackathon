import type { Card } from "@/lib/schema";

// Browser client for the HTTP API (design.md "HTTP API"). Every call is
// uncached and has a timeout, and every failure becomes an ApiError whose
// message is safe to show: the server's { error: { message } } when there is
// one, otherwise a plain network message.

export const NETWORK_ERROR_MESSAGE = "Could not reach the server. Check your connection and try again.";
export const UNEXPECTED_ERROR_MESSAGE = "Something went wrong. Please try again.";

// GET and the card actions are quick; triage can take up to maxDuration (30 s).
const DEFAULT_TIMEOUT_MS = 10_000;
const TRIAGE_TIMEOUT_MS = 35_000;

export class ApiError extends Error {
  /** HTTP status, or 0 when the request never got a response. */
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export type CardsResponse = { cards: Card[]; serverTime: string };
export type TriageResponse = { cards: Card[]; fromFallback: boolean; dropped: number };
export type CardResponse = { card: Card };
export type EditableField = "type" | "urgency" | "location" | "peopleCount" | "neededAction";

function errorFrom(status: number, body: unknown): ApiError {
  const error = body && typeof body === "object" ? (body as { error?: unknown }).error : undefined;
  if (error && typeof error === "object") {
    const { code, message } = error as { code?: unknown; message?: unknown };
    if (typeof message === "string" && message.trim()) {
      return new ApiError(status, typeof code === "string" ? code : "error", message);
    }
  }
  return new ApiError(status, "error", UNEXPECTED_ERROR_MESSAGE);
}

async function request(
  path: string,
  init: { method?: string; body?: unknown; timeoutMs?: number } = {},
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? "GET",
      cache: "no-store",
      headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(0, "network_error", NETWORK_ERROR_MESSAGE);
  } finally {
    clearTimeout(timer);
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Not JSON (for example a proxy error page); handled below.
  }
  if (!res.ok) throw errorFrom(res.status, body);
  if (body === null || typeof body !== "object") {
    throw new ApiError(res.status, "invalid_response", UNEXPECTED_ERROR_MESSAGE);
  }
  return body;
}

function cardsOf(body: unknown): Card[] {
  const cards = (body as { cards?: unknown }).cards;
  if (!Array.isArray(cards)) throw new ApiError(200, "invalid_response", UNEXPECTED_ERROR_MESSAGE);
  return cards as Card[];
}

function cardOf(body: unknown): CardResponse {
  const card = (body as { card?: unknown }).card;
  if (!card || typeof card !== "object") throw new ApiError(200, "invalid_response", UNEXPECTED_ERROR_MESSAGE);
  return { card: card as Card };
}

/** GET /api/cards: every non-resolved Card plus the server clock. */
export async function fetchCards(): Promise<CardsResponse> {
  const body = await request("/api/cards");
  const serverTime = (body as { serverTime?: unknown }).serverTime;
  return { cards: cardsOf(body), serverTime: typeof serverTime === "string" ? serverTime : "" };
}

/** POST /api/triage with the trimmed message. */
export async function triageMessage(text: string): Promise<TriageResponse> {
  const body = await request("/api/triage", { method: "POST", body: { text }, timeoutMs: TRIAGE_TIMEOUT_MS });
  const { fromFallback, dropped } = body as { fromFallback?: unknown; dropped?: unknown };
  return {
    cards: cardsOf(body),
    fromFallback: fromFallback === true,
    dropped: typeof dropped === "number" ? dropped : 0,
  };
}

const cardPath = (id: string, action?: string) =>
  `/api/cards/${encodeURIComponent(id)}${action ? `/${action}` : ""}`;

/** POST /api/cards/:id/claim. A lost race throws ApiError with status 409 and code "already_claimed". */
export async function claimCard(id: string, name: string): Promise<CardResponse> {
  return cardOf(await request(cardPath(id, "claim"), { method: "POST", body: { name } }));
}

/** POST /api/cards/:id/release. Throws ApiError 409 "not_claimed" when the card is not claimed. */
export async function releaseCard(id: string): Promise<CardResponse> {
  return cardOf(await request(cardPath(id, "release"), { method: "POST" }));
}

/** POST /api/cards/:id/resolve. */
export async function resolveCard(id: string): Promise<CardResponse> {
  return cardOf(await request(cardPath(id, "resolve"), { method: "POST" }));
}

/** PATCH /api/cards/:id with one field and its new value. */
export async function editCard(id: string, field: EditableField, value: unknown): Promise<CardResponse> {
  return cardOf(await request(cardPath(id), { method: "PATCH", body: { field, value } }));
}

/** Shows any thrown value as a safe, human-readable message. */
export function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : UNEXPECTED_ERROR_MESSAGE;
}
