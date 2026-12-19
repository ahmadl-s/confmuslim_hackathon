import { NextResponse } from "next/server";
import { StorageNotConfigured } from "@/lib/db";
import { releaseCard } from "@/lib/store";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const runtime = "nodejs";

function error(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

/** POST /api/cards/:id/release. Returns a claimed Card to open. */
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  try {
    const result = await releaseCard(params.id);
    if (result.ok) return NextResponse.json({ card: result.card });
    switch (result.reason) {
      case "not_found":
        return error(404, "not_found", "This card no longer exists.");
      case "not_claimed":
        return error(409, "not_claimed", "This card is not claimed.");
    }
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return error(500, "storage_not_configured", "Storage is not configured.");
    }
    // Log only the error name: messages from the driver can echo connection details.
    console.error("release failed:", err instanceof Error ? err.name : "unknown error");
    return error(500, "server_error", "Could not release the card. Please try again.");
  }
}
