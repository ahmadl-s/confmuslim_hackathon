"use client";

import { useId, type ReactNode } from "react";
import { CircleAlert, FileText, Inbox, RotateCw } from "lucide-react";
import CardView, { type CardViewProps } from "@/components/CardView";
import { filterCards, groupByUrgency, type Filter } from "@/lib/board";
import type { Card } from "@/lib/schema";

// Relief_Board (Requirements 8.1, 8.2, 17.1; design.md "UI Design",
// decisions 1, 9 and 11).
//
// One list grouped under urgency section headers with counts (h3); each Card
// title is an h4. Groups and the order inside them come from groupByUrgency,
// which uses sortCards, so Parse_Failure_Cards sit after High.
//
// filterBar renders FilterBar (page.tsx); filter selects the subset; noMatches
// can replace the default "Nothing here for this filter" message.
//
// Later tasks plug in without restructuring:
// - 5.12 and 5.13: card handlers and cardProps (badge, notice, claimSlot).
// - 8.1: loadError with onRetry for a failed first load.

export const EMPTY_TITLE = "No reports yet";
export const EMPTY_TEXT = "Paste a message or load a sample flood alert to see it triaged here.";
export const LOAD_ERROR_TEXT = "Could not load the board. Retrying every 5 seconds.";
export const NO_MATCH_TEXT = "Nothing here for this filter";

export interface ReliefBoardProps {
  /** Every non-resolved card on the board. The board filters and sorts them. */
  cards: Card[];
  filter?: Filter;
  /** Rendered above the list when the board has cards (FilterBar in task 4.1). */
  filterBar?: ReactNode;
  /** Shown when the board has cards but none match the filter. Replaces the default message. */
  noMatches?: ReactNode;
  /** Adds a "Show all" button to the default no-match message. */
  onShowAll?: () => void;
  /** First load in progress: three skeleton cards while there are no cards yet. */
  loading?: boolean;
  /** A triage request is running: two skeleton cards at the top of the board. */
  busy?: boolean;
  /** True when the board could not be loaded. Shown only while there are no cards. */
  loadError?: boolean;
  onRetry?: () => void;
  /** Fills the text box with the sample flood alert. Must not call the API. */
  onLoadSample?: () => void;
  /** Reference time for card ages. */
  now?: Date | number;
  onClaim?: CardViewProps["onClaim"];
  onRelease?: CardViewProps["onRelease"];
  onResolve?: CardViewProps["onResolve"];
  onEdit?: CardViewProps["onEdit"];
  /** Per-card extras such as the "New" badge, an inline notice or the claim popover. */
  cardProps?: (card: Card) => Partial<Omit<CardViewProps, "card">>;
}

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700";

const secondaryButton = `inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-slate-500 bg-white px-4 py-2 text-base font-medium text-slate-900 hover:bg-slate-50 ${focusRing}`;

export default function ReliefBoard({
  cards,
  filter = "All",
  filterBar,
  noMatches,
  onShowAll,
  loading = false,
  busy = false,
  loadError = false,
  onRetry,
  onLoadSample,
  now,
  onClaim,
  onRelease,
  onResolve,
  onEdit,
  cardProps,
}: ReliefBoardProps) {
  const id = useId();
  const headingId = `${id}-heading`;

  const hasCards = cards.length > 0;
  const groups = groupByUrgency(filterCards(cards, filter));

  let body: ReactNode;
  if (!hasCards && loading) {
    body = <SkeletonList count={3} label="Loading the board…" />;
  } else if (!hasCards && loadError) {
    body = <LoadErrorState onRetry={onRetry} />;
  } else if (!hasCards && busy) {
    body = <SkeletonList count={2} label="Triaging…" />;
  } else if (!hasCards) {
    body = <EmptyState onLoadSample={onLoadSample} />;
  } else {
    body = (
      <>
        {filterBar}
        {busy ? <SkeletonList count={2} label="Triaging…" /> : null}
        {groups.length === 0 ? (
          (noMatches ?? <NoMatchState onShowAll={onShowAll} />)
        ) : (
          groups.map((group) => {
            const groupHeadingId = `${id}-group-${group.key.replace(/\s+/g, "-")}`;
            return (
              <section
                key={group.key}
                aria-labelledby={groupHeadingId}
                data-group={group.key}
                className="flex min-w-0 flex-col gap-2"
              >
                <h3
                  id={groupHeadingId}
                  className="flex min-w-0 items-center gap-2 text-base font-semibold text-slate-900"
                >
                  <span className="min-w-0">{group.label}</span>{" "}
                  <span className="inline-flex min-w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 px-2 py-0.5 text-sm font-semibold text-slate-900">
                    {group.count}
                  </span>
                  <span className="sr-only">{group.count === 1 ? " report" : " reports"}</span>
                </h3>
                <ul role="list" className="flex min-w-0 flex-col gap-4">
                  {group.cards.map((card) => (
                    <li key={card.id} className="min-w-0">
                      <CardView
                        card={card}
                        now={now}
                        headingLevel={4}
                        onClaim={onClaim}
                        onRelease={onRelease}
                        onResolve={onResolve}
                        onEdit={onEdit}
                        {...cardProps?.(card)}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </>
    );
  }

  return (
    <section
      aria-labelledby={headingId}
      aria-busy={busy || (loading && !hasCards) ? true : undefined}
      className="flex min-w-0 flex-col gap-6"
    >
      <h2 id={headingId} className="text-lg font-semibold text-slate-900">
        Relief board
      </h2>
      {body}
    </section>
  );
}

function SkeletonList({ count, label }: { count: number; label: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p role="status" className="sr-only">
        {label}
      </p>
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} />
      ))}
    </div>
  );
}

function SkeletonCard() {
  return (
    <div
      aria-hidden="true"
      data-skeleton
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-s-4 border-slate-200 border-s-slate-300 bg-white p-4 motion-safe:animate-pulse"
    >
      <div className="flex gap-2">
        <div className="h-7 w-24 rounded-full bg-slate-200" />
        <div className="h-7 w-20 rounded-full bg-slate-200" />
      </div>
      <div className="h-6 w-4/5 rounded bg-slate-200" />
      <div className="h-5 w-3/5 rounded bg-slate-200" />
      <div className="flex justify-end">
        <div className="h-11 w-24 rounded-lg bg-slate-200" />
      </div>
    </div>
  );
}

function EmptyState({ onLoadSample }: { onLoadSample?: () => void }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-4 rounded-xl border border-dashed border-slate-400 bg-white p-6">
      <Inbox aria-hidden="true" className="h-8 w-8 shrink-0 text-slate-700" />
      <div className="flex min-w-0 flex-col gap-2">
        <h3 className="text-lg font-semibold text-slate-900">{EMPTY_TITLE}</h3>
        <p className="min-w-0 text-base text-slate-700">{EMPTY_TEXT}</p>
      </div>
      {onLoadSample ? (
        <button type="button" onClick={onLoadSample} className={secondaryButton}>
          <FileText aria-hidden="true" className="h-5 w-5 shrink-0" />
          <span className="min-w-0">Load Sample Flood Alert</span>
        </button>
      ) : null}
    </div>
  );
}

function NoMatchState({ onShowAll }: { onShowAll?: () => void }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-4 rounded-xl border border-dashed border-slate-400 bg-white p-6">
      <p className="min-w-0 text-base font-semibold text-slate-900">{NO_MATCH_TEXT}</p>
      {onShowAll ? (
        <button type="button" onClick={onShowAll} className={secondaryButton}>
          <span>Show all</span>
        </button>
      ) : null}
    </div>
  );
}

function LoadErrorState({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-4 rounded-xl border border-red-700 bg-red-50 p-4">
      <div role="alert" className="flex min-w-0 items-start gap-2 text-base text-red-900">
        <CircleAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
        <p className="min-w-0">{LOAD_ERROR_TEXT}</p>
      </div>
      {onRetry ? (
        <button type="button" onClick={onRetry} className={secondaryButton}>
          <RotateCw aria-hidden="true" className="h-5 w-5 shrink-0" />
          <span>Try again</span>
        </button>
      ) : null}
    </div>
  );
}
