import type { Card } from "@/lib/schema";

// Pure board logic: sorting, filtering, counts, urgency groups and age text.
// No I/O; used by the browser on the polled card list.

export type Filter = "All" | "Critical Rescue" | "Supplies Available" | "Claimed" | "Unclaimed";

// Chip order and visible labels (design.md, UI Design decision 3).
export const FILTERS: readonly Filter[] = [
  "All",
  "Critical Rescue",
  "Supplies Available",
  "Unclaimed",
  "Claimed",
];

export const FILTER_LABELS: Record<Filter, string> = {
  All: "All",
  "Critical Rescue": "Critical rescue",
  "Supplies Available": "Supplies available",
  Unclaimed: "Unclaimed",
  Claimed: "Claimed",
};

export const PARSE_FAILURE_LABEL = "Needs manual review";

// Critical 0, High 1, Medium 2. A Parse_Failure_Card has no urgency and takes
// rank 1 so a human reviews it soon.
export function urgencyRank(card: Card): number {
  if (card.isParseFailure || card.urgency === null) return 1;
  switch (card.urgency) {
    case "Critical":
      return 0;
    case "High":
      return 1;
    case "Medium":
      return 2;
  }
}

function timeOf(iso: string): number {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

export function compareCards(a: Card, b: Card): number {
  const byRank = urgencyRank(a) - urgencyRank(b);
  if (byRank !== 0) return byRank;
  const byTime = timeOf(b.createdAt) - timeOf(a.createdAt); // newest first
  if (byTime !== 0) return byTime;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// Returns a new array; the input is not changed.
export function sortCards(cards: Card[]): Card[] {
  return [...cards].sort(compareCards);
}

export function matchesFilter(card: Card, f: Filter): boolean {
  switch (f) {
    case "All":
      return true;
    case "Critical Rescue":
      return !card.isParseFailure && card.type === "Rescue" && card.urgency === "Critical";
    case "Supplies Available":
      return !card.isParseFailure && card.type === "Supply Offer";
    case "Claimed":
      return card.status === "claimed";
    case "Unclaimed":
      return card.status === "open";
  }
}

// Keeps the input order.
export function filterCards(cards: Card[], f: Filter): Card[] {
  return cards.filter((card) => matchesFilter(card, f));
}

// Resolved cards are never counted.
export function counts(cards: Card[]): { open: number; claimed: number } {
  let open = 0;
  let claimed = 0;
  for (const card of cards) {
    if (card.status === "open") open++;
    else if (card.status === "claimed") claimed++;
  }
  return { open, claimed };
}

export type UrgencyGroupKey = "Critical" | "High" | "Needs manual review" | "Medium";

export type UrgencyGroup = {
  key: UrgencyGroupKey;
  label: string;
  count: number;
  cards: Card[];
};

const GROUP_ORDER: readonly UrgencyGroupKey[] = ["Critical", "High", "Needs manual review", "Medium"];

function groupKeyOf(card: Card): UrgencyGroupKey {
  if (card.isParseFailure || card.urgency === null) return "Needs manual review";
  return card.urgency;
}

// One list grouped under urgency headers (design.md, UI Design decision 1).
// Groups follow sortCards order, so parse failures (rank 1) sit after High.
// Cards inside each group are sorted; empty groups are left out.
export function groupByUrgency(cards: Card[]): UrgencyGroup[] {
  const buckets = new Map<UrgencyGroupKey, Card[]>(GROUP_ORDER.map((k) => [k, []]));
  for (const card of sortCards(cards)) {
    buckets.get(groupKeyOf(card))!.push(card);
  }
  return GROUP_ORDER.filter((key) => buckets.get(key)!.length > 0).map((key) => {
    const groupCards = buckets.get(key)!;
    return { key, label: key, count: groupCards.length, cards: groupCards };
  });
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// Age text for a card: "Just now", "3 min ago", "2 h ago", "1 d ago".
// A createdAt in the future (clock skew) reads "Just now". An unparseable
// createdAt returns an empty string.
export function formatAge(createdAt: string | Date, now: Date | number = Date.now()): string {
  const created = createdAt instanceof Date ? createdAt.getTime() : Date.parse(createdAt);
  const nowMs = now instanceof Date ? now.getTime() : now;
  if (Number.isNaN(created) || Number.isNaN(nowMs)) return "";
  const diff = nowMs - created;
  if (diff < MINUTE) return "Just now";
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)} min ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)} h ago`;
  return `${Math.floor(diff / DAY)} d ago`;
}

// Header text for the last successful poll: "4s ago", then "2 min ago".
export function formatUpdatedAgo(updatedAt: number, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.floor((now - updatedAt) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  return formatAge(new Date(updatedAt), now);
}

// Cards that arrived from other people since the previous poll (design.md,
// UI Design decision 7): ids not seen before and not created by this
// browser's own triage. `seen` is null before the first successful poll, so
// the first load never marks anything as new.
export function newCardIds(seen: ReadonlySet<string> | null, cards: Card[], own: ReadonlySet<string>): string[] {
  if (seen === null) return [];
  return cards.filter((card) => !seen.has(card.id) && !own.has(card.id)).map((card) => card.id);
}

// Adds or replaces cards by id; cards in `incoming` win. Order does not matter
// because the board sorts.
export function mergeCards(current: Card[], incoming: Card[]): Card[] {
  const byId = new Map(current.map((card) => [card.id, card]));
  for (const card of incoming) byId.set(card.id, card);
  return Array.from(byId.values());
}

// Text for the polite live region: "1 new report", "3 new reports".
export function newReportsText(count: number): string {
  return `${count} new ${count === 1 ? "report" : "reports"}`;
}
