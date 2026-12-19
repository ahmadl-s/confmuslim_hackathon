import type { Report } from "@/lib/schema";

// Deterministic corrections applied to every model Report, so Requirement 4
// and Requirement 3.5 hold even if the model misbehaves.

const PUNCT_OR_SYMBOL = /[\p{P}\p{S}]/gu; // also covers emoji
const WHITESPACE_RUN = /\s+/g;

/**
 * Loose comparison key: lowercase, punctuation and symbols replaced by a
 * space, whitespace runs collapsed to one space, trimmed.
 */
export function matchKey(s: string): string {
  return s
    .toLowerCase()
    .replace(PUNCT_OR_SYMBOL, " ")
    .replace(WHITESPACE_RUN, " ")
    .trim();
}

/**
 * True when `originalText` can be traced to `submittedText`: its matchKey is
 * non-empty and is a substring of the submitted text's matchKey.
 */
export function isTraceable(originalText: string, submittedText: string): boolean {
  const key = matchKey(originalText);
  return key.length > 0 && matchKey(submittedText).includes(key);
}

/**
 * Returns a corrected copy of `report`, or `null` when the report is invalid
 * because its original text is not traceable to the submitted text. The
 * extractor treats `null` as a validation failure for retry purposes.
 * The input report is not mutated.
 */
export function normalizeReport(report: Report, submittedText: string): Report | null {
  const originalText = report.originalText.trim();
  if (!isTraceable(originalText, submittedText)) return null;

  const confidence = { ...report.confidence };
  let location = report.location;

  if (location.trim().toLowerCase() === "unknown") {
    location = "unknown";
    confidence.location = "unverified";
  }

  if (report.peopleCount === "unknown") {
    confidence.peopleCount = "unverified";
  }

  return { ...report, location, confidence, originalText };
}
