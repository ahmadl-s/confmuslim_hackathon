"use client";

import { FILTERS, FILTER_LABELS, filterCards, type Filter } from "@/lib/board";
import type { Card } from "@/lib/schema";

// Filter chips with counts (Requirements 11.1, 11.2, 11.3, 11.4; design.md
// "UI Design", decisions 3 and 11).
//
// Each chip shows its count, taken from filterCards(cards, filter).length on
// the current board cards. On phones the row scrolls sideways inside its own
// container and bleeds to the screen edge, so the next chip peeks in; the page
// itself never scrolls sideways. From `sm` the chips wrap instead.

export const FILTER_GROUP_LABEL = "Filter reports";

export interface FilterBarProps {
  /** Every non-resolved card on the board. Counts are computed from these. */
  cards: Card[];
  value: Filter;
  onChange: (filter: Filter) => void;
}

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700";

const chipBase = `inline-flex min-h-11 min-w-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 py-2 text-base font-medium ${focusRing}`;
const chipActive = "border-teal-700 bg-teal-700 text-white hover:border-teal-800 hover:bg-teal-800";
const chipInactive = "border-slate-500 bg-white text-slate-900 hover:bg-slate-50";

const countActive = "bg-teal-900 text-white";
const countInactive = "bg-slate-200 text-slate-900";

export default function FilterBar({ cards, value, onChange }: FilterBarProps) {
  return (
    // -mx-4 / px-4 cancel the page padding on phones so chips scroll to the
    // screen edge; py-1 keeps the focus outline from being clipped.
    <div
      role="group"
      aria-label={FILTER_GROUP_LABEL}
      className="-mx-4 flex min-w-0 gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
    >
      {FILTERS.map((filter) => {
        const active = filter === value;
        const count = filterCards(cards, filter).length;
        return (
          <button
            key={filter}
            type="button"
            aria-pressed={active}
            data-filter={filter}
            onClick={() => onChange(filter)}
            className={`${chipBase} ${active ? chipActive : chipInactive}`}
          >
            <span>{FILTER_LABELS[filter]}</span>{" "}
            <span
              className={`inline-flex min-w-7 shrink-0 items-center justify-center rounded-full px-2 py-0.5 text-sm font-semibold ${
                active ? countActive : countInactive
              }`}
            >
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
}
