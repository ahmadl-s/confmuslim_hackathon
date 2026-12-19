"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ClaimDialog, { readRememberedName, rememberName } from "@/components/ClaimDialog";
import {
  CardNotice,
  CLAIM_BUTTON_SELECTOR,
  DETAILS_TOGGLE_SELECTOR,
  type CardAction,
  type CardViewProps,
} from "@/components/CardView";
import { ApiError, claimCard, errorMessage, releaseCard, resolveCard } from "@/lib/api";
import type { Card } from "@/lib/schema";

// Claim, release and resolve on the Relief_Board (Requirements 12.2-12.4,
// 13.3, 13.4, 14.1, 14.2; design.md "UI Design", decisions 5 and 6).
//
// - Claim opens ClaimDialog anchored to the pressed Claim button. Success
//   remembers the name and refreshes. A 409 closes the popover, shows
//   "Already claimed by X" inline on the card (X from the refreshed card) and
//   refreshes. Other errors stay inside the popover.
// - Release and Mark resolved call the API, then refresh. The pressed button
//   is busy until the refresh lands; a failure shows an inline error in
//   Details.
// - If a poll shows the card claimed or gone while its popover is open, the
//   popover closes with the same inline notice.
// - When the focused control disappears or becomes disabled after an action,
//   focus moves to the card's Claim button, or its Details button.

export const UNKNOWN_CLAIMER = "another volunteer";
export const alreadyClaimedText = (name: string) => `Already claimed by ${name}`;

type ClaimState = {
  cardId: string;
  anchor: HTMLButtonElement;
  rememberedName: string | null;
  busy: boolean;
  error: string | null;
};

type Notice = { kind: "claimed"; name: string } | { kind: "message"; text: string };

// Fallback when the refreshed card is not available: the 409 message is
// "This card was already claimed by X."
function claimerFromMessage(message: string): string | null {
  const match = /claimed by (.+?)\.?$/.exec(message);
  return match ? match[1] : null;
}

function without<T>(map: Record<string, T>, id: string): Record<string, T> {
  if (!(id in map)) return map;
  const rest = { ...map };
  delete rest[id];
  return rest;
}

function prune<T>(map: Record<string, T>, keep: (id: string) => boolean): Record<string, T> {
  const ids = Object.keys(map);
  if (ids.every(keep)) return map;
  const rest: Record<string, T> = {};
  for (const id of ids) if (keep(id)) rest[id] = map[id];
  return rest;
}

function focusWasLost(): boolean {
  const active = document.activeElement as HTMLElement | null;
  if (!active || active === document.body) return true;
  return !active.isConnected || (active instanceof HTMLButtonElement && active.disabled);
}

function focusCardControl(cardId: string) {
  const article = Array.from(document.querySelectorAll<HTMLElement>("[data-card-id]")).find(
    (el) => el.getAttribute("data-card-id") === cardId,
  );
  if (!article) return;
  const claim = article.querySelector<HTMLButtonElement>(CLAIM_BUTTON_SELECTOR);
  if (claim && !claim.disabled) {
    claim.focus();
    return;
  }
  article.querySelector<HTMLButtonElement>(DETAILS_TOGGLE_SELECTOR)?.focus();
}

export function useCardActions({
  cards,
  refresh,
}: {
  cards: Card[];
  /** Refetches the board; resolves to the latest cards, or null if this fetch failed or was superseded. */
  refresh: () => Promise<Card[] | null>;
}) {
  const [claim, setClaim] = useState<ClaimState | null>(null);
  const [notices, setNotices] = useState<Record<string, Notice>>({});
  const [pending, setPending] = useState<Record<string, CardAction>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const claimBusyRef = useRef(false);
  const pendingRef = useRef(new Set<string>());

  // Focus repair runs after the render that follows an action.
  const focusTargetRef = useRef<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const requestFocus = useCallback((cardId: string) => {
    focusTargetRef.current = cardId;
    setFocusTick((n) => n + 1);
  }, []);
  useEffect(() => {
    const cardId = focusTargetRef.current;
    focusTargetRef.current = null;
    if (cardId !== null && focusWasLost()) focusCardControl(cardId);
  }, [focusTick]);

  // Drop notices once their card is open again or gone, and errors for gone cards.
  // Runs only when the cards change, so a notice set right after a 409 waits for the refresh.
  useEffect(() => {
    const byId = new Map(cards.map((card) => [card.id, card]));
    setNotices((prev) => prune(prev, (id) => (byId.get(id)?.status ?? "open") !== "open"));
    setErrors((prev) => prune(prev, (id) => byId.has(id)));
  }, [cards]);

  // Someone else claimed (or removed) the card while its popover was open.
  useEffect(() => {
    if (!claim || claim.busy) return;
    const card = cards.find((c) => c.id === claim.cardId);
    if (card?.status === "open") return;
    setClaim(null);
    if (card?.status === "claimed") {
      setNotices((prev) => ({ ...prev, [card.id]: { kind: "claimed", name: card.claimedBy ?? UNKNOWN_CLAIMER } }));
      requestFocus(card.id);
    }
  }, [cards, claim, requestFocus]);

  const onClaim = useCallback((card: Card, button: HTMLButtonElement) => {
    if (claimBusyRef.current) return;
    const rememberedName = readRememberedName();
    setNotices((prev) => without(prev, card.id));
    // Pressing Claim again closes the popover; focus is already on the button.
    setClaim((prev) =>
      prev?.cardId === card.id ? null : { cardId: card.id, anchor: button, rememberedName, busy: false, error: null },
    );
  }, []);

  // Escape, Cancel or an outside tap: close and return focus to the Claim button.
  const cancelClaim = useCallback(() => {
    if (claimBusyRef.current || !claim) return;
    setClaim(null);
    if (claim.anchor.isConnected && !claim.anchor.disabled) claim.anchor.focus();
  }, [claim]);

  const submitClaim = useCallback(
    async (name: string) => {
      const current = claim;
      if (!current || claimBusyRef.current) return;
      const { cardId } = current;
      claimBusyRef.current = true;
      setClaim({ ...current, busy: true, error: null });
      try {
        await claimCard(cardId, name);
        rememberName(name);
        setClaim(null);
        await refresh();
        requestFocus(cardId);
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          // Lost the race (or the card was resolved): close and explain on the card.
          setClaim(null);
          setNotices((prev) => ({
            ...prev,
            [cardId]:
              err.code === "already_claimed"
                ? { kind: "claimed", name: claimerFromMessage(err.message) ?? UNKNOWN_CLAIMER }
                : { kind: "message", text: err.message },
          }));
          await refresh();
          requestFocus(cardId);
        } else {
          setClaim((prev) => (prev?.cardId === cardId ? { ...prev, busy: false, error: errorMessage(err) } : prev));
          // The card may be gone (404); the refresh removes it and its popover.
          if (err instanceof ApiError && err.status === 404) void refresh();
        }
      } finally {
        claimBusyRef.current = false;
      }
    },
    [claim, refresh, requestFocus],
  );

  const runAction = useCallback(
    async (card: Card, action: CardAction) => {
      if (pendingRef.current.has(card.id)) return;
      pendingRef.current.add(card.id);
      setPending((prev) => ({ ...prev, [card.id]: action }));
      setErrors((prev) => without(prev, card.id));
      let failure: string | null = null;
      try {
        await (action === "release" ? releaseCard(card.id) : resolveCard(card.id));
      } catch (err) {
        failure = errorMessage(err);
      }
      // Refresh either way: a failure often means the card changed elsewhere.
      await refresh();
      pendingRef.current.delete(card.id);
      setPending((prev) => without(prev, card.id));
      if (failure !== null) {
        const message = failure;
        setErrors((prev) => ({ ...prev, [card.id]: message }));
      }
      requestFocus(card.id);
    },
    [refresh, requestFocus],
  );

  const onRelease = useCallback((card: Card) => void runAction(card, "release"), [runAction]);
  const onResolve = useCallback((card: Card) => void runAction(card, "resolve"), [runAction]);

  const cardProps = useCallback(
    (card: Card): Partial<Omit<CardViewProps, "card">> => {
      const props: Partial<Omit<CardViewProps, "card">> = {};
      if (claim?.cardId === card.id) {
        props.claimOpen = true;
        props.claimSlot = (
          <ClaimDialog
            key={card.id}
            anchor={claim.anchor}
            rememberedName={claim.rememberedName}
            busy={claim.busy}
            error={claim.error}
            onSubmit={(name) => void submitClaim(name)}
            onCancel={cancelClaim}
          />
        );
      } else if (card.status === "open") {
        props.claimOpen = false;
      }
      const notice = notices[card.id];
      if (notice) {
        const text =
          notice.kind === "message"
            ? notice.text
            : alreadyClaimedText(card.status === "claimed" && card.claimedBy ? card.claimedBy : notice.name);
        props.notice = <CardNotice>{text}</CardNotice>;
      }
      if (pending[card.id]) props.busyAction = pending[card.id];
      if (errors[card.id]) props.actionError = errors[card.id];
      return props;
    },
    [claim, notices, pending, errors, submitClaim, cancelClaim],
  );

  return { onClaim, onRelease, onResolve, cardProps };
}
