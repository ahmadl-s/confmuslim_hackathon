import { NextResponse } from "next/server";
import { StorageNotConfigured } from "@/lib/db";
import { getCard, resolveCard } from "@/lib/store";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const runtime = "nodejs";

function error(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

/**
 * POST /api/cards/:id/resolve. Marks an open or claimed Card resolved.
 * Idempotent: resolving an already resolved Card returns 200 with the stored Card,
 * so two volunteers pressing "Mark resolved" at once both succeed.
 */
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  try {
    const result = await resolveCard(params.id);
    if (result.ok) return NextResponse.json({ card: result.card });
    if (result.reason === "already_resolved") {
      const card = await getCard(params.id);
      if (card) return NextResponse.json({ card });
    }
    return error(404, "not_found", "This card no longer exists.");
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return error(500, "storage_not_configured", "Storage is not configured.");
    }
    // Log only the error name: messages from the driver can echo connection details.
    console.error("resolve failed:", err instanceof Error ? err.name : "unknown error");
    return error(500, "server_error", "Could not resolve the card. Please try again.");
  }
}
