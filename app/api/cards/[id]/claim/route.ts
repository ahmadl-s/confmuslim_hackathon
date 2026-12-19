import { NextResponse } from "next/server";
import { StorageNotConfigured } from "@/lib/db";
import { claimCard } from "@/lib/store";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const runtime = "nodejs";

const MAX_NAME = 60;

function error(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

/** POST /api/cards/:id/claim with { name }. Exactly one concurrent claim wins; the rest get 409. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return error(400, "invalid_body", "Send a JSON body with your name.");
  }
  const raw =
    body && typeof body === "object" ? (body as Record<string, unknown>).name : undefined;
  const name = typeof raw === "string" ? raw.trim() : "";
  if (name.length === 0) {
    return error(400, "invalid_name", "Enter your name or team name to claim this card.");
  }
  if (name.length > MAX_NAME) {
    return error(400, "invalid_name", `Name must be ${MAX_NAME} characters or fewer.`);
  }

  try {
    const result = await claimCard(params.id, name);
    if (result.ok) return NextResponse.json({ card: result.card });
    switch (result.reason) {
      case "not_found":
        return error(404, "not_found", "This card no longer exists.");
      case "already_claimed":
        return error(
          409,
          "already_claimed",
          `This card was already claimed by ${result.claimedBy ?? "another volunteer"}.`,
        );
      case "resolved":
        return error(409, "resolved", "This card is already resolved and cannot be claimed.");
    }
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return error(500, "storage_not_configured", "Storage is not configured.");
    }
    // Log only the error name: messages from the driver can echo connection details.
    console.error("claim failed:", err instanceof Error ? err.name : "unknown error");
    return error(500, "server_error", "Could not claim the card. Please try again.");
  }
}
