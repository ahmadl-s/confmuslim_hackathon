import { NextResponse } from "next/server";
import { z } from "zod";
import { StorageNotConfigured } from "@/lib/db";
import { PeopleCountSchema, Type, Urgency } from "@/lib/schema";
import { updateCardField, type FieldEdit } from "@/lib/store";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };

const EDITABLE_FIELDS = ["type", "urgency", "location", "peopleCount", "neededAction"] as const;

// One rule per editable field, matching ReportSchema. Text values are trimmed first.
const EditSchema = z.discriminatedUnion("field", [
  z.object({ field: z.literal("type"), value: Type }),
  z.object({ field: z.literal("urgency"), value: Urgency }),
  z.object({ field: z.literal("location"), value: z.string().trim().min(1).max(200) }),
  z.object({ field: z.literal("peopleCount"), value: PeopleCountSchema }),
  z.object({ field: z.literal("neededAction"), value: z.string().trim().min(1).max(200) }),
]);

const VALUE_HINTS: Record<(typeof EDITABLE_FIELDS)[number], string> = {
  type: `Type must be one of: ${Type.options.join(", ")}.`,
  urgency: `Urgency must be one of: ${Urgency.options.join(", ")}.`,
  location: "Location must be 1 to 200 characters.",
  peopleCount: 'People count must be a whole number of 0 or more, or "unknown".',
  neededAction: "Needed action must be 1 to 200 characters.",
};

function error(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status, headers: NO_STORE });
}

/** PATCH /api/cards/:id with { field, value }: edits one field and marks it confident. */
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return error(400, "invalid_json", "The request body must be JSON.");
  }

  const field =
    body && typeof body === "object" ? (body as Record<string, unknown>).field : undefined;
  if (typeof field !== "string" || !(EDITABLE_FIELDS as readonly string[]).includes(field)) {
    return error(400, "invalid_field", `Field must be one of: ${EDITABLE_FIELDS.join(", ")}.`);
  }

  const parsed = EditSchema.safeParse(body);
  if (!parsed.success) {
    return error(400, "invalid_value", VALUE_HINTS[field as keyof typeof VALUE_HINTS]);
  }

  try {
    const result = await updateCardField(params.id, parsed.data as FieldEdit);
    if (!result.ok) return error(404, "not_found", "This card was not found.");
    return NextResponse.json({ card: result.card }, { status: 200, headers: NO_STORE });
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return error(500, "storage_not_configured", "Storage is not configured.");
    }
    console.error("PATCH /api/cards/:id failed:", err instanceof Error ? err.name : "unknown error");
    return error(500, "storage_error", "Could not save the change. Please try again.");
  }
}
