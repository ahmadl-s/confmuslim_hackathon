import { NextResponse } from "next/server";
import { StorageNotConfigured } from "@/lib/db";
import { extractIncident, ProviderUnavailable } from "@/lib/extractor";
import { checkRateLimit, getClientKey, MESSAGE_RATE_LIMITED } from "@/lib/rateLimit";
import { insertCards, insertParseFailureCard } from "@/lib/store";
import { validateInput } from "@/lib/validateInput";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const runtime = "nodejs";
// Two AI attempts at 12 s each plus the database writes.
export const maxDuration = 30;

const NO_STORE = { "Cache-Control": "no-store" };

const MESSAGE_PROVIDER_UNAVAILABLE =
  "The AI service is unavailable right now. Your message is still in the box; try again shortly.";

function error(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status, headers: NO_STORE });
}

/**
 * POST /api/triage with { text }.
 * Order: validate (400/413, no rate-limit charge), rate limit (429), extract, store.
 * Message text is logged only as its length.
 */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = null; // treated as a missing message below
  }
  const raw = body && typeof body === "object" ? (body as Record<string, unknown>).text : undefined;

  const input = validateInput(raw);
  if (!input.ok) return error(input.status, input.code, input.message);
  const text = input.text;

  try {
    if (!(await checkRateLimit(getClientKey(req.headers)))) {
      return error(429, "rate_limited", MESSAGE_RATE_LIMITED);
    }

    let result;
    try {
      result = await extractIncident(text);
    } catch (err) {
      if (!(err instanceof ProviderUnavailable)) throw err;
      console.error(
        `POST /api/triage: provider unavailable (status ${err.status ?? "none"}, input length ${text.length})`,
      );
      // FALLBACK (task 7.4): if matchSample(text) finds a Saved_Result, insert its
      // Cards and return { cards, fromFallback: true, dropped: 0 } here.
      return error(502, "provider_unavailable", MESSAGE_PROVIDER_UNAVAILABLE);
    }

    if (!result.ok) {
      const card = await insertParseFailureCard(text);
      console.warn(`POST /api/triage: parse failure (input length ${text.length})`);
      return NextResponse.json(
        { cards: [card], fromFallback: false, dropped: 0 },
        { status: 200, headers: NO_STORE },
      );
    }

    const cards = await insertCards(result.reports);
    return NextResponse.json(
      { cards, fromFallback: false, dropped: result.dropped },
      { status: 200, headers: NO_STORE },
    );
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return error(500, "storage_not_configured", "Storage is not configured.");
    }
    // Log only the error name: driver messages can echo connection details.
    console.error(
      `POST /api/triage failed: ${err instanceof Error ? err.name : "unknown error"} (input length ${text.length})`,
    );
    return error(500, "server_error", "Could not save the cards. Your message is still in the box; please try again.");
  }
}
