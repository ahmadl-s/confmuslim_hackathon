import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Home from "@/app/page";
import { FALLBACK_NOTICE_TEXT } from "@/components/InputPanel";
import { fakeApi } from "@/lib/fakeApi.testutil";
import { mockCards } from "@/lib/mock";
import type { Card } from "@/lib/schema";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NOW = Date.parse("2026-12-19T03:00:00.000Z");
const [first, second, third] = mockCards(NOW);

const liveText = () => document.querySelector("[data-live]")?.textContent ?? "";
const announcer = () => document.querySelector("[data-new-announcer]");
const cardIds = () => Array.from(document.querySelectorAll("[data-card-id]")).map((el) => el.getAttribute("data-card-id"));
const newIds = () => Array.from(document.querySelectorAll("[data-new-badge]")).map((el) => el.closest("[data-card-id]")?.getAttribute("data-card-id"));

// The page refetches as soon as the tab becomes visible, which triggers a poll without waiting 5 s.
async function poll() {
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

function setup(cards: Card[]) {
  const api = fakeApi(cards);
  vi.stubGlobal("fetch", api.fetch);
  render(<Home />);
  return api;
}

function textbox() {
  return screen.getByLabelText("Flood message") as HTMLTextAreaElement;
}

function triage(text: string) {
  fireEvent.change(textbox(), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Triage" }));
}

describe("Home page with the API", () => {
  it("loads cards from GET /api/cards and shows the live indicator", async () => {
    setup([first, second]);
    expect(await screen.findAllByRole("article")).toHaveLength(2);
    expect(liveText()).toMatch(/^Live, updated \d+s ago$/);
  });

  it("keeps the last good cards and shows Offline, retrying when a poll fails, then recovers", async () => {
    const api = setup([first, second]);
    expect(await screen.findAllByRole("article")).toHaveLength(2);

    api.state.failCards = true;
    await poll();
    await waitFor(() => expect(liveText()).toBe("Offline, retrying"));
    expect(cardIds().sort()).toEqual([first.id, second.id].sort());

    api.state.failCards = false;
    await poll();
    await waitFor(() => expect(liveText()).toMatch(/^Live, updated/));
  });

  it("keeps the text and shows the server message when triage fails", async () => {
    setup([first]);
    await screen.findAllByRole("article");

    triage("Banjir di Jalan Contoh, 2 orang terperangkap");
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "The AI service is unavailable right now.",
    );
    expect(textbox().value).toBe("Banjir di Jalan Contoh, 2 orang terperangkap");
    expect(screen.getByRole("button", { name: "Triage" })).toHaveProperty("disabled", false);
  });

  it("clears the text on success, shows own cards without New, and marks cards from others as New", async () => {
    const api = setup([first]);
    await screen.findAllByRole("article");

    api.state.triage = () => {
      api.state.cards = [...api.state.cards, second];
      return { status: 200, body: { cards: [second], fromFallback: false, dropped: 0 } };
    };
    triage("  Medic needed at Kampung Contoh  ");
    await waitFor(() => expect(textbox().value).toBe(""));
    await waitFor(() => expect(cardIds()).toContain(second.id));
    expect(api.state.calls.at(-1)).toMatchObject({ method: "GET", url: "/api/cards" });
    // The client sends the trimmed text.
    expect(api.state.calls.find((c) => c.url === "/api/triage")?.body).toEqual({ text: "Medic needed at Kampung Contoh" });
    expect(newIds()).toEqual([]);
    expect(screen.queryByText(FALLBACK_NOTICE_TEXT)).toBeNull();

    // Someone else adds a card; the next poll marks it New and announces it once.
    api.state.cards = [...api.state.cards, third];
    await poll();
    await waitFor(() => expect(newIds()).toEqual([third.id]));
    expect(announcer()?.getAttribute("aria-live")).toBe("polite");
    expect(announcer()?.textContent).toBe("1 new report");
    expect(document.querySelector(`[data-card-id="${third.id}"]`)?.className).toContain("motion-safe:animate-new-card");

    // A poll with nothing new keeps the announcement unchanged.
    await poll();
    await waitFor(() => expect(announcer()?.textContent).toBe("1 new report"));
  });

  it("shows the fallback notice when the result came from saved samples", async () => {
    const api = setup([]);
    await screen.findByText("No reports yet");

    api.state.triage = () => {
      api.state.cards = [first];
      return { status: 200, body: { cards: [first], fromFallback: true, dropped: 0 } };
    };
    triage("Sample flood alert");
    expect(await screen.findByText(FALLBACK_NOTICE_TEXT)).toBeTruthy();
    await waitFor(() => expect(cardIds()).toEqual([first.id]));
    expect(newIds()).toEqual([]);
  });
});
