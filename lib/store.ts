// Server only. All card queries. Every value goes through a neon() tagged
// template, so it is sent as a query parameter, never spliced into SQL text.
import { getSql } from "./db";
import {
  CardStatus,
  ConfidenceSchema,
  Type,
  Urgency,
  type Card,
  type ConfidenceMap,
  type IncidentType,
  type PeopleCount,
  type Report,
  type UrgencyLevel,
} from "./schema";

/** A raw row from the `cards` table. */
export type CardRow = Record<string, unknown>;

/** Column values for an insert (snake_case, matching db/schema.sql). */
export interface CardInsertRow {
  type: IncidentType | null;
  urgency: UrgencyLevel | null;
  location: string;
  people_count: number | null;
  needed_action: string;
  confidence: ConfidenceMap;
  original_text: string;
  is_parse_failure: boolean;
}

export const PARSE_FAILURE_ACTION = "Needs manual review";

const ALL_UNVERIFIED: ConfidenceMap = {
  type: "unverified",
  urgency: "unverified",
  location: "unverified",
  peopleCount: "unverified",
  neededAction: "unverified",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Postgres rejects a malformed uuid with an error; treat it as "no such card" instead. */
function isUuid(id: string): boolean {
  return UUID_RE.test(id);
}

function toIso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  return new Date(String(v)).toISOString();
}

function toIsoOrNull(v: unknown): string | null {
  return v === null || v === undefined ? null : toIso(v);
}

function parseJson(v: unknown): unknown {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

/** Maps a database row to the API Card. people_count null becomes "unknown". */
export function toCard(row: CardRow): Card {
  const type = row.type === null || row.type === undefined ? null : Type.parse(row.type);
  const urgency =
    row.urgency === null || row.urgency === undefined ? null : Urgency.parse(row.urgency);
  const conf = ConfidenceSchema.safeParse(parseJson(row.confidence));
  const peopleCount: PeopleCount =
    row.people_count === null || row.people_count === undefined
      ? "unknown"
      : Number(row.people_count);
  return {
    id: String(row.id),
    createdAt: toIso(row.created_at),
    status: CardStatus.parse(row.status),
    claimedBy: row.claimed_by === null || row.claimed_by === undefined ? null : String(row.claimed_by),
    claimedAt: toIsoOrNull(row.claimed_at),
    isParseFailure: row.is_parse_failure === true,
    type,
    urgency,
    location: String(row.location),
    peopleCount,
    neededAction: String(row.needed_action),
    // A malformed stored value shows every field as unverified rather than breaking the board.
    confidence: conf.success ? conf.data : { ...ALL_UNVERIFIED },
    originalText: String(row.original_text),
  };
}

/** Maps a Report to insert values. "unknown" people count becomes null. */
export function toRow(report: Report): CardInsertRow {
  return {
    type: report.type,
    urgency: report.urgency,
    location: report.location,
    people_count: report.peopleCount === "unknown" ? null : report.peopleCount,
    needed_action: report.neededAction,
    confidence: report.confidence,
    original_text: report.originalText,
    is_parse_failure: false,
  };
}

/** Insert values for a Parse_Failure_Card holding the full trimmed submitted text. */
export function parseFailureRow(submittedText: string): CardInsertRow {
  return {
    type: null,
    urgency: null,
    location: "unknown",
    people_count: null,
    needed_action: PARSE_FAILURE_ACTION,
    confidence: { ...ALL_UNVERIFIED },
    original_text: submittedText.trim(),
    is_parse_failure: true,
  };
}

function insertQuery(sql: ReturnType<typeof getSql>, r: CardInsertRow) {
  return sql`
    insert into cards
      (type, urgency, location, people_count, needed_action, confidence, original_text, is_parse_failure)
    values
      (${r.type}, ${r.urgency}, ${r.location}, ${r.people_count}, ${r.needed_action},
       ${JSON.stringify(r.confidence)}::jsonb, ${r.original_text}, ${r.is_parse_failure})
    returning *`;
}

async function insertRows(rows: CardInsertRow[]): Promise<Card[]> {
  if (rows.length === 0) return [];
  const sql = getSql();
  // One transaction: either every Card from a submission appears or none does.
  const results = await sql.transaction(rows.map((r) => insertQuery(sql, r)));
  return results.map((res) => toCard(res[0] as CardRow));
}

/** Inserts one Card per Report, in the same order. */
export function insertCards(reports: Report[]): Promise<Card[]> {
  return insertRows(reports.map(toRow));
}

/** Inserts one Parse_Failure_Card for the submitted text. */
export async function insertParseFailureCard(submittedText: string): Promise<Card> {
  const [card] = await insertRows([parseFailureRow(submittedText)]);
  return card;
}

/** Every non-resolved Card, newest first. Resolved Cards leave the board. */
export async function listCards(): Promise<Card[]> {
  const sql = getSql();
  const rows = await sql`
    select * from cards
    where status <> 'resolved'
    order by created_at desc, id
    limit 500`;
  return rows.map((r) => toCard(r as CardRow));
}

export async function getCard(id: string): Promise<Card | null> {
  if (!isUuid(id)) return null;
  const sql = getSql();
  const rows = await sql`select * from cards where id = ${id}`;
  return rows.length ? toCard(rows[0] as CardRow) : null;
}

export type NotFound = { ok: false; reason: "not_found" };

export type ClaimResult =
  | { ok: true; card: Card }
  | NotFound
  | { ok: false; reason: "already_claimed"; claimedBy: string | null }
  | { ok: false; reason: "resolved" };

export type ReleaseResult =
  | { ok: true; card: Card }
  | NotFound
  | { ok: false; reason: "not_claimed"; status: Card["status"] };

export type ResolveResult =
  | { ok: true; card: Card }
  | NotFound
  | { ok: false; reason: "already_resolved" };

export type UpdateResult = { ok: true; card: Card } | NotFound;

async function tryClaim(id: string, name: string): Promise<Card | null> {
  const sql = getSql();
  const rows = await sql`
    update cards
    set status = 'claimed', claimed_by = ${name}, claimed_at = now(), updated_at = now()
    where id = ${id} and status = 'open'
    returning *`;
  return rows.length ? toCard(rows[0] as CardRow) : null;
}

/**
 * Atomic claim: one conditional UPDATE, so exactly one concurrent caller wins.
 * On a loss the card is read back to tell "missing" from "claimed by X".
 */
export async function claimCard(id: string, name: string): Promise<ClaimResult> {
  if (!isUuid(id)) return { ok: false, reason: "not_found" };
  for (let attempt = 0; attempt < 2; attempt++) {
    const won = await tryClaim(id, name);
    if (won) return { ok: true, card: won };
    const current = await getCard(id);
    if (!current) return { ok: false, reason: "not_found" };
    if (current.status === "claimed") {
      return { ok: false, reason: "already_claimed", claimedBy: current.claimedBy };
    }
    if (current.status === "resolved") return { ok: false, reason: "resolved" };
    // Released between our UPDATE and the read: the card is open again, so try once more.
  }
  const latest = await getCard(id);
  if (!latest) return { ok: false, reason: "not_found" };
  return { ok: false, reason: "already_claimed", claimedBy: latest.claimedBy };
}

/** Returns a claimed Card to open. Fails with not_claimed for open or resolved Cards. */
export async function releaseCard(id: string): Promise<ReleaseResult> {
  if (!isUuid(id)) return { ok: false, reason: "not_found" };
  const sql = getSql();
  const rows = await sql`
    update cards
    set status = 'open', claimed_by = null, claimed_at = null, updated_at = now()
    where id = ${id} and status = 'claimed'
    returning *`;
  if (rows.length) return { ok: true, card: toCard(rows[0] as CardRow) };
  const current = await getCard(id);
  if (!current) return { ok: false, reason: "not_found" };
  return { ok: false, reason: "not_claimed", status: current.status };
}

/** Marks an open or claimed Card resolved. The claimer is kept for the record. */
export async function resolveCard(id: string): Promise<ResolveResult> {
  if (!isUuid(id)) return { ok: false, reason: "not_found" };
  const sql = getSql();
  const rows = await sql`
    update cards
    set status = 'resolved', updated_at = now()
    where id = ${id} and status in ('open', 'claimed')
    returning *`;
  if (rows.length) return { ok: true, card: toCard(rows[0] as CardRow) };
  const current = await getCard(id);
  if (!current) return { ok: false, reason: "not_found" };
  return { ok: false, reason: "already_resolved" };
}

/** An edit to one Card field. The route validates `value` with zod first. */
export type FieldEdit =
  | { field: "type"; value: IncidentType }
  | { field: "urgency"; value: UrgencyLevel }
  | { field: "location"; value: string }
  | { field: "peopleCount"; value: PeopleCount }
  | { field: "neededAction"; value: string };

/**
 * Updates one field and marks its confidence "confident" (a human reviewed it).
 * Exception: a location or people count set to "unknown" stays "unverified" (Requirement 4).
 * Each field has its own fixed query, so no column name is ever built from input.
 */
export async function updateCardField(id: string, edit: FieldEdit): Promise<UpdateResult> {
  if (!isUuid(id)) return { ok: false, reason: "not_found" };
  const sql = getSql();
  let rows: CardRow[];
  switch (edit.field) {
    case "type":
      rows = await sql`
        update cards
        set type = ${edit.value},
            confidence = jsonb_set(confidence, '{type}', '"confident"'), updated_at = now()
        where id = ${id} returning *`;
      break;
    case "urgency":
      rows = await sql`
        update cards
        set urgency = ${edit.value},
            confidence = jsonb_set(confidence, '{urgency}', '"confident"'), updated_at = now()
        where id = ${id} returning *`;
      break;
    case "location": {
      const trimmed = edit.value.trim();
      const unknown = trimmed.toLowerCase() === "unknown";
      const location = unknown ? "unknown" : trimmed;
      const conf = JSON.stringify(unknown ? "unverified" : "confident");
      rows = await sql`
        update cards
        set location = ${location},
            confidence = jsonb_set(confidence, '{location}', ${conf}::jsonb), updated_at = now()
        where id = ${id} returning *`;
      break;
    }
    case "peopleCount": {
      const unknown = edit.value === "unknown";
      const count = unknown ? null : edit.value;
      const conf = JSON.stringify(unknown ? "unverified" : "confident");
      rows = await sql`
        update cards
        set people_count = ${count},
            confidence = jsonb_set(confidence, '{peopleCount}', ${conf}::jsonb), updated_at = now()
        where id = ${id} returning *`;
      break;
    }
    case "neededAction":
      rows = await sql`
        update cards
        set needed_action = ${edit.value.trim()},
            confidence = jsonb_set(confidence, '{neededAction}', '"confident"'), updated_at = now()
        where id = ${id} returning *`;
      break;
  }
  if (!rows.length) return { ok: false, reason: "not_found" };
  return { ok: true, card: toCard(rows[0]) };
}
