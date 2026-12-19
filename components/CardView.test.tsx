import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import CardView, { initialsOf, peopleText } from "@/components/CardView";
import { mockCards } from "@/lib/mock";
import type { Card } from "@/lib/schema";

afterEach(cleanup);

const NOW = Date.parse("2026-12-19T03:00:00.000Z");
const cards = mockCards(NOW);
const byId = (id: string): Card => cards.find((c) => c.id === id)!;

describe("mockCards", () => {
  it("covers every type, urgency, a claimed card, an unverified location and a parse failure", () => {
    expect(new Set(cards.map((c) => c.type).filter(Boolean))).toEqual(
      new Set(["Rescue", "Supply Offer", "Shelter", "Medical"]),
    );
    expect(new Set(cards.map((c) => c.urgency).filter(Boolean))).toEqual(new Set(["Critical", "High", "Medium"]));
    expect(cards.some((c) => c.status === "claimed" && c.claimedBy && c.claimedAt)).toBe(true);
    expect(cards.some((c) => !c.isParseFailure && c.confidence.location === "unverified")).toBe(true);
    expect(cards.filter((c) => c.isParseFailure)).toHaveLength(1);
  });
});

describe("CardView", () => {
  it("shows urgency, type, location, people, needed action, age and an enabled Claim button", () => {
    const card = byId("mock-1");
    const onClaim = vi.fn();
    render(<CardView card={card} now={NOW} onClaim={onClaim} />);
    const article = screen.getByRole("article");
    const text = article.textContent ?? "";
    for (const part of ["Critical", "Rescue", card.location, "5 people", card.neededAction, "3 min ago", "Unclaimed"]) {
      expect(text).toContain(part);
    }
    expect(article.querySelectorAll("[data-unverified]")).toHaveLength(0);

    const claim = screen.getByRole("button", { name: "Claim" });
    fireEvent.click(claim);
    expect(onClaim).toHaveBeenCalledWith(card, claim);
  });

  it("marks exactly the unverified fields", () => {
    render(<CardView card={byId("mock-5")} now={NOW} />);
    const marked = Array.from(document.querySelectorAll("[data-unverified]")).map((el) =>
      el.getAttribute("data-unverified"),
    );
    expect(marked.sort()).toEqual(["location", "peopleCount"]);
    expect(screen.getAllByText("unverified")).toHaveLength(2);
  });

  it("shows the claimer, the claim age and a disabled Claimed button", () => {
    render(<CardView card={byId("mock-3")} now={NOW} />);
    expect(screen.getByRole("article").textContent).toContain("Claimed by Team Boat 2, 4 min ago");
    expect(screen.queryByRole("button", { name: "Claim" })).toBeNull();
    expect((screen.getByRole("button", { name: "Claimed" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("reveals the original message and the provided actions from Details", () => {
    const card = byId("mock-3");
    const onRelease = vi.fn();
    render(<CardView card={card} now={NOW} onRelease={onRelease} onResolve={() => {}} onEdit={() => {}} />);
    const details = screen.getByRole("button", { name: "Details" });
    expect(details.getAttribute("aria-expanded")).toBe("false");
    const panel = document.getElementById(details.getAttribute("aria-controls")!)!;
    expect(panel.hidden).toBe(true);

    fireEvent.click(details);
    expect(details.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hidden).toBe(false);
    expect(panel.textContent).toContain(card.originalText);
    fireEvent.click(within(panel).getByRole("button", { name: "Release" }));
    expect(onRelease).toHaveBeenCalledWith(card);
    expect(within(panel).getByRole("button", { name: "Mark resolved" })).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Edit" })).toBeTruthy();
  });

  it("shows a parse failure as Could not parse and Needs manual review with the original text", () => {
    const card = byId("mock-7");
    render(<CardView card={card} now={NOW} />);
    const text = screen.getByRole("article").textContent ?? "";
    expect(text).toContain("Could not parse");
    expect(text).toContain("Needs manual review");
    expect(text).toContain(card.originalText);
  });

  it("renders markup in field values as literal text", () => {
    const payload = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
    const card: Card = { ...byId("mock-1"), neededAction: payload, location: payload, originalText: payload };
    render(<CardView card={card} now={NOW} />);
    const article = screen.getByRole("article");
    expect(article.querySelector("img, script")).toBeNull();
    expect(article.textContent).toContain(payload);
  });
});

describe("helpers", () => {
  it("formats people counts and initials", () => {
    expect(peopleText(1)).toBe("1 person");
    expect(peopleText(12)).toBe("12 people");
    expect(peopleText("unknown")).toBe("unknown");
    expect(initialsOf("Team Boat 2")).toBe("TB");
    expect(initialsOf("  ")).toBe("?");
  });
});
