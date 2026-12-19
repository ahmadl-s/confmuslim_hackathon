import { describe, expect, it } from "vitest";
import {
  counts,
  filterCards,
  formatAge,
  formatUpdatedAgo,
  groupByUrgency,
  mergeCards,
  newCardIds,
  newReportsText,
  sortCards,
  type Filter,
} from "@/lib/board";
import type { Card } from "@/lib/schema";

function card(overrides: Partial<Card> & { id: string }): Card {
  return {
    createdAt: "2026-12-19T06:00:00.000Z",
    status: "open",
    claimedBy: null,
    claimedAt: null,
    isParseFailure: false,
    type: "Rescue",
    urgency: "High",
    location: "Taman Sri Muda",
    peopleCount: 3,
    neededAction: "Send a boat",
    confidence: {
      type: "confident",
      urgency: "confident",
      location: "confident",
      peopleCount: "confident",
      neededAction: "confident",
    },
    originalText: "Tolong, air naik",
    ...overrides,
  };
}

function parseFailure(id: string, createdAt = "2026-12-19T06:00:00.000Z"): Card {
  return card({
    id,
    createdAt,
    isParseFailure: true,
    type: null,
    urgency: null,
    location: "unknown",
    peopleCount: "unknown",
    neededAction: "Needs manual review",
  });
}

const ids = (cards: Card[]) => cards.map((c) => c.id);

describe("sortCards", () => {
  it("orders by urgency, with a parse failure ranked like High", () => {
    const cards = [
      card({ id: "m", urgency: "Medium" }),
      parseFailure("p", "2026-12-19T05:00:00.000Z"),
      card({ id: "h", urgency: "High", createdAt: "2026-12-19T06:00:00.000Z" }),
      card({ id: "c", urgency: "Critical" }),
    ];
    expect(ids(sortCards(cards))).toEqual(["c", "h", "p", "m"]);
  });

  it("orders newest first within a rank, then by id", () => {
    const cards = [
      card({ id: "b", createdAt: "2026-12-19T06:00:00.000Z" }),
      card({ id: "old", createdAt: "2026-12-19T05:00:00.000Z" }),
      card({ id: "a", createdAt: "2026-12-19T06:00:00.000Z" }),
      card({ id: "new", createdAt: "2026-12-19T07:00:00.000Z" }),
    ];
    expect(ids(sortCards(cards))).toEqual(["new", "a", "b", "old"]);
  });

  it("does not change the input array", () => {
    const cards = [card({ id: "m", urgency: "Medium" }), card({ id: "c", urgency: "Critical" })];
    sortCards(cards);
    expect(ids(cards)).toEqual(["m", "c"]);
  });
});

describe("filterCards", () => {
  const board = [
    card({ id: "cr", type: "Rescue", urgency: "Critical" }),
    card({ id: "hr", type: "Rescue", urgency: "High", status: "claimed", claimedBy: "Boat 2" }),
    card({ id: "cm", type: "Medical", urgency: "Critical" }),
    card({ id: "so", type: "Supply Offer", urgency: "Medium" }),
    parseFailure("pf"),
    { ...parseFailure("pfc"), status: "claimed" as const, claimedBy: "Team A" },
  ];

  const expected: Record<Filter, string[]> = {
    All: ["cr", "hr", "cm", "so", "pf", "pfc"],
    "Critical Rescue": ["cr"],
    "Supplies Available": ["so"],
    Claimed: ["hr", "pfc"],
    Unclaimed: ["cr", "cm", "so", "pf"],
  };

  for (const [f, want] of Object.entries(expected) as [Filter, string[]][]) {
    it(`${f} returns the matching cards in input order`, () => {
      expect(ids(filterCards(board, f))).toEqual(want);
    });
  }

  it("excludes a parse failure from Critical Rescue and Supplies Available", () => {
    const pf = parseFailure("pf");
    expect(filterCards([pf], "Critical Rescue")).toEqual([]);
    expect(filterCards([pf], "Supplies Available")).toEqual([]);
  });
});

describe("counts", () => {
  it("counts open and claimed and ignores resolved", () => {
    const cards = [
      card({ id: "1" }),
      card({ id: "2" }),
      card({ id: "3", status: "claimed" }),
      card({ id: "4", status: "resolved" }),
      parseFailure("5"),
    ];
    expect(counts(cards)).toEqual({ open: 3, claimed: 1 });
  });

  it("returns zeros for an empty board", () => {
    expect(counts([])).toEqual({ open: 0, claimed: 0 });
  });
});

describe("groupByUrgency", () => {
  it("groups in Critical, High, Needs manual review, Medium order and hides empty groups", () => {
    const groups = groupByUrgency([
      card({ id: "m", urgency: "Medium" }),
      parseFailure("p"),
      card({ id: "c2", urgency: "Critical", createdAt: "2026-12-19T07:00:00.000Z" }),
      card({ id: "c1", urgency: "Critical", createdAt: "2026-12-19T05:00:00.000Z" }),
    ]);
    expect(groups.map((g) => [g.label, g.count, ids(g.cards)])).toEqual([
      ["Critical", 2, ["c2", "c1"]],
      ["Needs manual review", 1, ["p"]],
      ["Medium", 1, ["m"]],
    ]);
  });

  it("returns no groups for an empty list", () => {
    expect(groupByUrgency([])).toEqual([]);
  });
});

describe("formatAge", () => {
  const now = Date.parse("2026-12-19T06:00:00.000Z");
  const ago = (ms: number) => new Date(now - ms).toISOString();

  it.each([
    [0, "Just now"],
    [59_999, "Just now"],
    [60_000, "1 min ago"],
    [3 * 60_000 + 30_000, "3 min ago"],
    [59 * 60_000, "59 min ago"],
    [60 * 60_000, "1 h ago"],
    [2 * 3_600_000 + 59 * 60_000, "2 h ago"],
    [24 * 3_600_000, "1 d ago"],
    [3 * 24 * 3_600_000, "3 d ago"],
  ])("%i ms ago reads %s", (ms, text) => {
    expect(formatAge(ago(ms), now)).toBe(text);
  });

  it("reads Just now for a time slightly in the future", () => {
    expect(formatAge(ago(-5_000), new Date(now))).toBe("Just now");
  });

  it("returns an empty string for an unparseable date", () => {
    expect(formatAge("not a date", now)).toBe("");
  });
});

describe("polling helpers", () => {
  const a = card({ id: "a" });
  const b = card({ id: "b" });
  const c = card({ id: "c" });

  it("newCardIds marks nothing on the first poll", () => {
    expect(newCardIds(null, [a, b], new Set())).toEqual([]);
  });

  it("newCardIds returns unseen ids that this browser did not create", () => {
    expect(newCardIds(new Set(["a"]), [a, b, c], new Set(["c"]))).toEqual(["b"]);
    expect(newCardIds(new Set(["a", "b"]), [a, b], new Set())).toEqual([]);
  });

  it("mergeCards replaces by id and adds new cards", () => {
    const claimed = { ...a, status: "claimed" as const, claimedBy: "Team Boat 2" };
    const merged = mergeCards([a, b], [claimed, c]);
    expect(merged.map((x) => x.id).sort()).toEqual(["a", "b", "c"]);
    expect(merged.find((x) => x.id === "a")?.claimedBy).toBe("Team Boat 2");
  });

  it("formatUpdatedAgo shows seconds under a minute, then minutes", () => {
    const t = Date.parse("2026-12-19T06:00:00.000Z");
    expect(formatUpdatedAgo(t, t)).toBe("0s ago");
    expect(formatUpdatedAgo(t, t + 4_900)).toBe("4s ago");
    expect(formatUpdatedAgo(t, t - 2_000)).toBe("0s ago");
    expect(formatUpdatedAgo(t, t + 125_000)).toBe("2 min ago");
  });

  it("newReportsText uses singular and plural", () => {
    expect(newReportsText(1)).toBe("1 new report");
    expect(newReportsText(3)).toBe("3 new reports");
  });
});
