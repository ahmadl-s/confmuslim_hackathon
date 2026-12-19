// Server only. Wrapper over the check_rate_limit Postgres function in db/schema.sql.
import { getSql, StorageNotConfigured } from "@/lib/db";

export const RATE_LIMIT = 30;
export const RATE_WINDOW_SECONDS = 60;
export const MESSAGE_RATE_LIMITED = "Too many requests. Please wait a minute and try again.";

/** Longest client key stored; guards the rate_limits table against oversized header values. */
const MAX_KEY_LENGTH = 100;

type HeaderSource = { get(name: string): string | null };

/**
 * Client key for rate limiting: the first address in x-forwarded-for, trimmed,
 * or "unknown" when the header is missing or its first entry is empty.
 */
export function getClientKey(headers: HeaderSource): string {
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  return first === "" ? "unknown" : first.slice(0, MAX_KEY_LENGTH);
}

type SqlTag = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;

/**
 * Counts one request for `key` and returns true while the key is within
 * 30 requests in the current 60-second window.
 *
 * Failure policy:
 * - StorageNotConfigured is rethrown, so the route returns 500 "Storage is not
 *   configured." before spending an AI call it could not save anyway.
 * - Any other database error fails open (returns true) so a database hiccup does
 *   not block the demo. One line is logged with the error name only; the key and
 *   connection details are not logged.
 */
export async function checkRateLimit(key: string, sql?: SqlTag): Promise<boolean> {
  const query = sql ?? (getSql() as unknown as SqlTag);
  try {
    const rows = (await query`select check_rate_limit(${key}, ${RATE_LIMIT}, ${RATE_WINDOW_SECONDS}) as ok`) as Array<{
      ok: boolean | null;
    }>;
    return rows[0]?.ok !== false;
  } catch (err) {
    if (err instanceof StorageNotConfigured) throw err;
    console.warn(`rate limit check failed, allowing request: ${err instanceof Error ? err.name : "unknown error"}`);
    return true;
  }
}
