import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import Home from "@/app/page";
import FilterBar, { FILTER_GROUP_LABEL } from "@/components/FilterBar";
import ReliefBoard, { NO_MATCH_TEXT } from "@/components/ReliefBoard";
import type { Filter } from "@/lib/board";
import { fakeApi } from "@/lib/fakeApi.testutil";
import { mockCards } from "@/lib/mock";
import type { Card } from "@/lib/schema";

afterEach(cleanup);

const NOW = Date.parse("2026-12-19T03:00:00.000Z");
const cards = mockCards(NOW);

const chips = () => within(screen.getByRole("group", { name: FILTER_GROUP_LABEL })).getAllByRole("button");

describe("FilterBar", () => {
  it("renders five chips in order with counts from the current cards", () => {
    render(<FilterBar cards={cards} value="All" onChange={() => {}} />);
    expect(chips().map((b) => b.textContent)).toEqual([
      "All 7",
      "Critical rescue 1",
      "Supplies available 1",
      "Unclaimed 6",
      "Claimed 1",
    ]);
  });

  it("marks only the active chip with aria-pressed and the filled accent style", () => {
    render(<FilterBar cards={cards} value="Unclaimed" onChange={() => {}} />);
    const pressed = chips().map((b) => b.getAttribute("aria-pressed"));
    expect(pressed).toEqual(["false", "false", "false", "true", "false"]);
    const active = screen.getByRole("button", { name: "Unclaimed 6" });
    expect(active.className).toContain("bg-teal-700");
    expect(active.className).toContain("text-white");
    expect(screen.getByRole("button", { name: "All 7" }).className).toContain("border-slate-500");
  });

  it("calls onChange with the chosen filter", () => {
    const onChange = vi.fn();
    render(<FilterBar cards={cards} value="All" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Critical rescue 1" }));
    expect(onChange).toHaveBeenCalledWith("Critical Rescue");
  });

  it("shows zero counts for an empty card list", () => {
    render(<FilterBar cards={[]} value="All" onChange={() => {}} />);
    expect(chips().map((b) => b.textContent)).toEqual([
      "All 0",
      "Critical rescue 0",
      "Supplies available 0",
      "Unclaimed 0",
      "Claimed 0",
    ]);
  });
});

describe("Home page filtering", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("filters the board in the browser and Show all resets an empty filter", async () => {
    vi.stubGlobal("fetch", fakeApi(cards).fetch);
    render(<Home />);
    expect(await screen.findAllByRole("article")).toHaveLength(7);

    fireEvent.click(screen.getByRole("button", { name: "Claimed 1" }));
    expect(screen.getByRole("button", { name: "Claimed 1" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("article")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Critical rescue 1" }));
    const ids = Array.from(document.querySelectorAll("[data-card-id]")).map((el) => el.getAttribute("data-card-id"));
    expect(ids).toEqual(["mock-1"]);

    fireEvent.click(screen.getByRole("button", { name: "All 7" }));
    expect(screen.getAllByRole("article")).toHaveLength(7);
  });

  it("shows Nothing here for this filter, and Show all returns to every card", () => {
    // The mock data matches every filter, so use the same wiring as page.tsx
    // with open cards only.
    const openOnly = cards.filter((c) => c.status === "open");
    render(<Board cards={openOnly} />);
    expect(screen.getAllByRole("article")).toHaveLength(6);

    fireEvent.click(screen.getByRole("button", { name: "Claimed 0" }));
    expect(screen.getByText(NO_MATCH_TEXT)).toBeTruthy();
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    // The chips stay visible so the user can pick another filter.
    expect(chips()).toHaveLength(5);

    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(screen.getByRole("button", { name: "All 6" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("article")).toHaveLength(6);
  });
});

function Board({ cards }: { cards: Card[] }) {
  const [filter, setFilter] = useState<Filter>("All");
  return (
    <ReliefBoard
      cards={cards}
      filter={filter}
      filterBar={<FilterBar cards={cards} value={filter} onChange={setFilter} />}
      onShowAll={() => setFilter("All")}
      now={NOW}
    />
  );
}
