import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import Home from "@/app/page";
import HeaderBar, { liveText } from "@/components/HeaderBar";
import ReliefBoard, { EMPTY_TEXT, EMPTY_TITLE, LOAD_ERROR_TEXT, NO_MATCH_TEXT } from "@/components/ReliefBoard";
import { fakeApi } from "@/lib/fakeApi.testutil";
import { mockCards } from "@/lib/mock";

afterEach(cleanup);

const NOW = Date.parse("2026-12-19T03:00:00.000Z");
const cards = mockCards(NOW);

const skeletons = () => document.querySelectorAll("[data-skeleton]");

describe("ReliefBoard", () => {
  it("groups cards under urgency headers with counts, in sort order, with h4 card titles", () => {
    render(<ReliefBoard cards={cards} now={NOW} />);
    const headers = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headers).toEqual(["Critical 2 reports", "High 2 reports", "Needs manual review 1 report", "Medium 2 reports"]);

    const ids = Array.from(document.querySelectorAll("[data-card-id]")).map((el) => el.getAttribute("data-card-id"));
    // Critical newest first, High, the parse failure, then Medium newest first.
    expect(ids).toEqual(["mock-1", "mock-2", "mock-3", "mock-4", "mock-7", "mock-5", "mock-6"]);
    expect(screen.getAllByRole("heading", { level: 4 })).toHaveLength(cards.length);
  });

  it("hides empty groups and applies the filter", () => {
    render(<ReliefBoard cards={cards} filter="Claimed" now={NOW} filterBar={<div data-testid="filters" />} />);
    expect(screen.getByTestId("filters")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["High 1 report"]);
    expect(screen.getAllByRole("article")).toHaveLength(1);
  });

  it("shows the no-match message with Show all when the filter matches nothing", () => {
    const onShowAll = vi.fn();
    const openOnly = cards.filter((c) => c.status === "open");
    render(<ReliefBoard cards={openOnly} filter="Claimed" onShowAll={onShowAll} />);
    expect(screen.getByText(NO_MATCH_TEXT)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(onShowAll).toHaveBeenCalledOnce();
  });

  it("shows the empty state with a button that loads the sample", () => {
    const onLoadSample = vi.fn();
    render(<ReliefBoard cards={[]} onLoadSample={onLoadSample} />);
    expect(screen.getByRole("heading", { name: EMPTY_TITLE })).toBeTruthy();
    expect(screen.getByText(EMPTY_TEXT)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Load Sample Flood Alert" }));
    expect(onLoadSample).toHaveBeenCalledOnce();
  });

  it("shows three skeletons on first load and two above the cards while triaging", () => {
    render(<ReliefBoard cards={[]} loading />);
    expect(skeletons()).toHaveLength(3);
    expect(screen.queryByText(EMPTY_TITLE)).toBeNull();
    cleanup();

    render(<ReliefBoard cards={cards} busy now={NOW} />);
    expect(skeletons()).toHaveLength(2);
    expect(screen.getAllByRole("article")).toHaveLength(cards.length);
    expect(screen.getByRole("region", { name: "Relief board" }).getAttribute("aria-busy")).toBe("true");
  });

  it("shows the load error with Try again only while there are no cards", () => {
    const onRetry = vi.fn();
    render(<ReliefBoard cards={[]} loadError onRetry={onRetry} />);
    expect(screen.getByRole("alert").textContent).toContain(LOAD_ERROR_TEXT);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
    cleanup();

    render(<ReliefBoard cards={cards} loadError now={NOW} />);
    expect(screen.queryByText(LOAD_ERROR_TEXT)).toBeNull();
    expect(screen.getAllByRole("article")).toHaveLength(cards.length);
  });
});

describe("HeaderBar", () => {
  it("shows the app name, the live text and the counts", () => {
    render(<HeaderBar open={8} claimed={4} />);
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("heading", { level: 1 }).textContent).toBe("CrisisTriage AI");
    expect(header.textContent).toContain("Live");
    expect(header.querySelector("[data-counts]")?.textContent).toBe("8 open, 4 claimed");
  });

  it("formats the live indicator text", () => {
    expect(liveText("live")).toBe("Live");
    expect(liveText("live", "4s ago")).toBe("Live, updated 4s ago");
    expect(liveText("offline", "4s ago")).toBe("Offline, retrying");
  });
});

describe("Home page", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("renders the polled board with counts, and Load Sample Flood Alert fills the text box", async () => {
    vi.stubGlobal("fetch", fakeApi(cards).fetch);
    render(<Home />);
    expect(await screen.findAllByRole("article")).toHaveLength(7);
    expect(screen.getByRole("banner").querySelector("[data-counts]")?.textContent).toBe("6 open, 1 claimed");

    const textarea = screen.getByLabelText("Flood message") as HTMLTextAreaElement;
    expect(textarea.value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Load Sample Flood Alert" }));
    expect(textarea.value.length).toBeGreaterThan(0);
  });
});
