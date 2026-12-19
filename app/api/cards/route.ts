import { NextResponse } from "next/server";
import { StorageNotConfigured } from "@/lib/db";
import { listCards } from "@/lib/store";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };

/** GET /api/cards: every non-resolved Card plus the server clock. */
export async function GET() {
  try {
    const cards = await listCards();
    return NextResponse.json(
      { cards, serverTime: new Date().toISOString() },
      { status: 200, headers: NO_STORE },
    );
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return NextResponse.json(
        { error: { code: "storage_not_configured", message: "Storage is not configured." } },
        { status: 500, headers: NO_STORE },
      );
    }
    console.error("GET /api/cards failed:", err instanceof Error ? err.name : "unknown error");
    return NextResponse.json(
      { error: { code: "storage_error", message: "Could not load the board. Please try again." } },
      { status: 500, headers: NO_STORE },
    );
  }
}
