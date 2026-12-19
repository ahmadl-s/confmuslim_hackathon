"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NewBadge } from "@/components/CardView";
import FilterBar from "@/components/FilterBar";
import HeaderBar, { type LiveStatus } from "@/components/HeaderBar";
import InputPanel from "@/components/InputPanel";
import PrivacyNotice from "@/components/PrivacyNotice";
import ReliefBoard from "@/components/ReliefBoard";
import { useCardActions } from "@/components/useCardActions";
import { errorMessage, fetchCards, triageMessage } from "@/lib/api";
import { counts, formatUpdatedAgo, mergeCards, newCardIds, newReportsText, type Filter } from "@/lib/board";
import type { Card } from "@/lib/schema";

// Main page (Requirements 6.3, 7.1, 8.1, 8.2, 8.6, 13.2, 13.3, 17.1; design.md
// "Front end" and "UI Design", decisions 1, 2, 7, 9, 10 and 11).
//
// The board polls GET /api/cards every 5 seconds while the tab is visible,
// refetches as soon as the tab becomes visible again, and refetches right
// after every successful action (call `refresh`). A failed poll keeps the last
// good cards and switches the header to "Offline, retrying".
//
// Claim, release and resolve live in components/useCardActions.tsx, which
// calls `refresh` after each request.
//
// Later tasks:
// - 5.14: edit through lib/api.ts editCard (onEdit and detailsSlot), then `await refresh()`.
// - 7.1 and 7.5: replace TEMP_SAMPLE_TEXT with SAMPLE_FLOOD_ALERT.text.

// Temporary fake sample until task 7.1 adds lib/samples.ts. No real people or places.
const TEMP_SAMPLE_TEXT = [
  "URGENT: family of 4 stuck on roof at Jalan Mawar 3, Taman Contoh. Air naik cepat, ada warga emas.",
  "Ada 100 botol air dan 30 food pack, boleh hantar ke mana-mana dekat Kampung Contoh Hilir.",
  "Dewan Orang Ramai Kampung Contoh can take 50 more evacuees tonight, mats provided.",
  "Need a medic at Surau Al-Contoh, one man with a deep cut on his leg, still bleeding.",
].join("\n");

// Next.js allows only its own named exports from a page, so these stay local.
const POLL_INTERVAL_MS = 5_000;
const NEW_BADGE_MS = 10_000;
const AGE_TICK_MS = 30_000;

type TriageState = {
  busy: boolean;
  error: string | null;
  fromFallback: boolean;
};

export default function Home() {
  // Cards and the clock start empty so the server render and the first
  // browser render match; the first poll fills them after mount.
  const [cards, setCards] = useState<Card[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [status, setStatus] = useState<LiveStatus>("live");
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [now, setNow] = useState<number | undefined>(undefined);
  const [filter, setFilter] = useState<Filter>("All");
  const [text, setText] = useState("");
  const [triageState, setTriageState] = useState<TriageState>({ busy: false, error: null, fromFallback: false });
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(() => new Set());
  const [announcement, setAnnouncement] = useState("");

  const inputAreaRef = useRef<HTMLDivElement>(null);
  // Ids from every earlier successful poll; null until the first one.
  const seenRef = useRef<Set<string> | null>(null);
  // Ids created by this browser's own triage; never marked "New".
  const ownIdsRef = useRef<Set<string>>(new Set());
  // Running triage requests. While one runs, unseen ids are not judged yet,
  // because the poll may already contain this browser's own new cards.
  const triageInFlightRef = useRef(0);
  // Only the latest request may update the board, so a slow older poll
  // cannot overwrite fresher data.
  const requestSeqRef = useRef(0);
  // Server clock minus browser clock, so card ages ignore a wrong device clock.
  const clockOffsetRef = useRef(0);
  const badgeTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const markNew = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setNewIds((prev) => new Set([...prev, ...ids]));
    // A trailing no-break space makes a repeated count a new string, so it is announced again.
    setAnnouncement((prev) => {
      const next = newReportsText(ids.length);
      return prev === next ? `${next}\u00a0` : next;
    });
    const timer = setTimeout(() => {
      badgeTimersRef.current.delete(timer);
      setNewIds((prev) => {
        const rest = new Set(prev);
        for (const id of ids) rest.delete(id);
        return rest;
      });
    }, NEW_BADGE_MS);
    badgeTimersRef.current.add(timer);
  }, []);

  /**
   * Fetches the board now. Safe to call at any time; card actions call it after each request.
   * Resolves to the latest cards, or null when this fetch failed or a newer one superseded it.
   */
  const refresh = useCallback(async (): Promise<Card[] | null> => {
    const seq = ++requestSeqRef.current;
    try {
      const { cards: latest, serverTime } = await fetchCards();
      if (seq !== requestSeqRef.current) return null;
      const receivedAt = Date.now();
      const serverMs = Date.parse(serverTime);
      if (!Number.isNaN(serverMs)) clockOffsetRef.current = serverMs - receivedAt;

      if (triageInFlightRef.current === 0) {
        const fresh = newCardIds(seenRef.current, latest, ownIdsRef.current);
        const seen = seenRef.current ?? new Set<string>();
        for (const card of latest) seen.add(card.id);
        seenRef.current = seen;
        markNew(fresh);
      }

      setCards(latest);
      setLoaded(true);
      setLoadError(false);
      setStatus("live");
      setUpdatedAt(receivedAt);
      setNow(receivedAt + clockOffsetRef.current);
      return latest;
    } catch {
      if (seq !== requestSeqRef.current) return null;
      // Keep the last good cards (Requirement 6.3); the board shows the load
      // error only while it has no cards.
      setStatus("offline");
      setLoadError(true);
      return null;
    }
  }, [markNew]);

  // Poll every 5 s while visible; pause while hidden and refetch on return.
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer === null) timer = setInterval(() => void refresh(), POLL_INTERVAL_MS);
    };
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        stop();
      } else {
        void refresh();
        start();
      }
    };

    void refresh();
    if (document.visibilityState !== "hidden") start();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refresh]);

  // Card ages keep moving between polls (for example while offline).
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() + clockOffsetRef.current), AGE_TICK_MS);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const timers = badgeTimersRef.current;
    return () => {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const boardCounts = useMemo(() => counts(cards), [cards]);

  const loadSample = useCallback(() => {
    setText(TEMP_SAMPLE_TEXT);
    setTriageState((s) => ({ ...s, error: null }));
  }, []);

  // From the board's empty state the text box may be off screen on a phone,
  // so move focus (and the view) to it.
  const loadSampleFromBoard = useCallback(() => {
    loadSample();
    inputAreaRef.current?.querySelector("textarea")?.focus();
  }, [loadSample]);

  // POST /api/triage. On error the text stays in the box and the server's
  // message is shown; on success the box is cleared and the board refetches.
  // The message text is never logged.
  const handleTriage = useCallback(
    async (trimmed: string) => {
      triageInFlightRef.current++;
      setTriageState({ busy: true, error: null, fromFallback: false });
      let ok = false;
      try {
        const result = await triageMessage(trimmed);
        for (const card of result.cards) ownIdsRef.current.add(card.id);
        setCards((prev) => mergeCards(prev, result.cards));
        // Clear only if the box still holds what was sent, so edits made while waiting are kept.
        setText((current) => (current.trim() === trimmed ? "" : current));
        setTriageState({ busy: false, error: null, fromFallback: result.fromFallback });
        ok = true;
      } catch (err) {
        setTriageState({ busy: false, error: errorMessage(err), fromFallback: false });
      } finally {
        triageInFlightRef.current--;
      }
      if (ok) await refresh();
    },
    [refresh],
  );

  // Claim popover, inline notices, and Release / Mark resolved busy and error states.
  const actions = useCardActions({ cards, refresh });
  const actionCardProps = actions.cardProps;

  const cardProps = useCallback(
    (card: Card) => ({
      ...(newIds.has(card.id) ? { badge: <NewBadge />, highlight: true } : {}),
      ...actionCardProps(card),
    }),
    [newIds, actionCardProps],
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <LiveHeader open={boardCounts.open} claimed={boardCounts.claimed} status={status} updatedAt={updatedAt} />

      {/* New-card counts only; the live indicator is not announced on each poll (decision 11). */}
      <p aria-live="polite" data-new-announcer className="sr-only">
        {announcement}
      </p>

      <main className="mx-auto flex w-full min-w-0 max-w-7xl flex-col gap-6 px-4 py-6">
        <PrivacyNotice />

        <div className="flex min-w-0 flex-col gap-6 lg:grid lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start lg:gap-8">
          <div ref={inputAreaRef} className="min-w-0 lg:sticky lg:top-4">
            <InputPanel
              value={text}
              onChange={setText}
              onTriage={(trimmed) => void handleTriage(trimmed)}
              onLoadSample={loadSample}
              busy={triageState.busy}
              error={triageState.error}
              fallbackNotice={triageState.fromFallback}
            />
          </div>

          <ReliefBoard
            cards={cards}
            filter={filter}
            filterBar={<FilterBar cards={cards} value={filter} onChange={setFilter} />}
            loading={!loaded && !loadError}
            loadError={loadError}
            onRetry={() => void refresh()}
            busy={triageState.busy}
            onLoadSample={loadSampleFromBoard}
            onShowAll={() => setFilter("All")}
            now={now}
            onClaim={actions.onClaim}
            onRelease={actions.onRelease}
            onResolve={actions.onResolve}
            cardProps={cardProps}
          />
        </div>
      </main>
    </div>
  );
}

// Owns the 1-second tick for "updated Ns ago", so the board does not re-render every second.
function LiveHeader({
  open,
  claimed,
  status,
  updatedAt,
}: {
  open: number;
  claimed: number;
  status: LiveStatus;
  updatedAt: number | null;
}) {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setTick(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const updatedAgo = updatedAt === null ? null : formatUpdatedAgo(updatedAt, Math.max(tick, updatedAt));
  return <HeaderBar open={open} claimed={claimed} status={status} updatedAgo={updatedAgo} />;
}
