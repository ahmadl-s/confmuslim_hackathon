"use client";

import { useId, useState, type MouseEvent, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  ChevronsUp,
  CircleAlert,
  CircleHelp,
  Cross,
  House,
  LifeBuoy,
  MapPin,
  Minus,
  Package,
  Pencil,
  TriangleAlert,
  Undo2,
  Users,
  type LucideIcon,
} from "lucide-react";
import { formatAge, PARSE_FAILURE_LABEL } from "@/lib/board";
import type { Card, ConfidenceMap, IncidentType, PeopleCount, UrgencyLevel } from "@/lib/schema";

// One Card on the Relief_Board (Requirements 8.3-8.5, 9.1-9.3, 12.1, 12.3,
// 12.4, 17.2-17.5, 18.4; design.md "UI Design", decisions 4, 5, 10, 11).
//
// Reading order: urgency chip, type chip, age; needed action (title);
// location and people; footer with the claim area and the Details button.
// Every value is rendered as a React text node; no raw HTML is used.
//
// Extension points:
// - onClaim receives the Claim button (anchor and focus target for
//   ClaimDialog); claimSlot renders the popover inside the card; claimOpen
//   sets aria-expanded on Claim; notice shows "Already claimed by X" inline
//   (CardNotice). Wired by components/useCardActions.tsx.
// - onRelease and onResolve add buttons inside Details; busyAction and
//   actionError show their request state.
// - 5.14: onEdit adds an Edit button inside Details; detailsSlot holds the form.
// - 5.12: badge shows the "New" badge (NewBadge) in the top row; highlight
//   adds a short background flash under motion-safe only.

export const PARSE_FAILURE_CHIP_TEXT = "Could not parse";
export const UNVERIFIED_TEXT = "unverified";
export const NEW_BADGE_TEXT = "New";

/** Text badge for a card that just arrived from someone else (design decision 7). */
export function NewBadge() {
  return (
    <span
      data-new-badge
      className="inline-flex shrink-0 items-center rounded-full bg-slate-900 px-2.5 py-1 text-sm font-semibold text-white"
    >
      {NEW_BADGE_TEXT}
    </span>
  );
}

type Field = keyof ConfidenceMap;

export interface CardViewProps {
  card: Card;
  /** Reference time for the age text. Pass a ticking value from the board. */
  now?: Date | number;
  /** Heading level of the card title. The board uses h2, group headers h3. */
  headingLevel?: 2 | 3 | 4;
  /** Called from the Claim button. The button is passed so a popover can anchor to it and return focus. */
  onClaim?: (card: Card, button: HTMLButtonElement) => void;
  /** Shown in Details while the card is claimed. */
  onRelease?: (card: Card) => void;
  /** Shown in Details while the card is open or claimed. */
  onResolve?: (card: Card) => void;
  /** Shown in Details. */
  onEdit?: (card: Card) => void;
  /** Extra content in the top row, before the age (for example a "New" badge). */
  badge?: ReactNode;
  /** Short background highlight for a newly arrived card. Animates only under motion-safe. */
  highlight?: boolean;
  /** Inline message in the footer (for example "Already claimed by X"). */
  notice?: ReactNode;
  /** Rendered right after the footer, inside the card (for example ClaimDialog). */
  claimSlot?: ReactNode;
  /** Rendered inside Details, after the actions (for example the edit form). */
  detailsSlot?: ReactNode;
  /** Controlled Details state. Leave undefined to let the card manage it. */
  detailsOpen?: boolean;
  onDetailsOpenChange?: (open: boolean) => void;
  /** True while the claim popover for this card is open (sets aria-expanded on Claim). */
  claimOpen?: boolean;
  /** The Details action whose request is running; its button shows a busy state and both are disabled. */
  busyAction?: CardAction | null;
  /** Inline error under the Details actions after a failed Release or Mark resolved. */
  actionError?: string | null;
}

export type CardAction = "release" | "resolve";

/** The card's Claim (or disabled Claimed) button and its Details button, for moving focus after an action. */
export const CLAIM_BUTTON_SELECTOR = "button[data-claim-button]";
export const DETAILS_TOGGLE_SELECTOR = "button[data-details-toggle]";

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700";

const secondaryButton = `inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-slate-500 bg-white px-4 py-2 text-base font-medium text-slate-900 hover:bg-slate-50 ${focusRing}`;

type UrgencyStyle = { label: string; Icon: LucideIcon; iconClass: string; chip: string; stripe: string };

// Tints meet 4.5:1 (red-900 on red-100, amber-900 on amber-100, slate-900 on slate-100).
const URGENCY_STYLES: Record<UrgencyLevel, UrgencyStyle> = {
  Critical: {
    label: "Critical",
    Icon: TriangleAlert,
    // Filled triangle: the fill draws the shape, the light stroke cuts out the "!".
    iconClass: "fill-red-900 text-red-100",
    chip: "bg-red-100 text-red-900",
    stripe: "border-s-red-600",
  },
  High: {
    label: "High",
    Icon: ChevronsUp,
    iconClass: "",
    chip: "bg-amber-100 text-amber-900",
    stripe: "border-s-amber-500",
  },
  Medium: {
    label: "Medium",
    Icon: Minus,
    iconClass: "",
    chip: "bg-slate-100 text-slate-900",
    stripe: "border-s-slate-400",
  },
};

const PARSE_FAILURE_STYLE: UrgencyStyle = {
  label: PARSE_FAILURE_LABEL,
  Icon: CircleHelp,
  iconClass: "",
  chip: "bg-slate-100 text-slate-900",
  stripe: "border-s-slate-300",
};

const TYPE_ICONS: Record<IncidentType, LucideIcon> = {
  Rescue: LifeBuoy,
  "Supply Offer": Package,
  Shelter: House,
  Medical: Cross,
};

export function peopleText(peopleCount: PeopleCount): string {
  if (peopleCount === "unknown") return "unknown";
  return `${peopleCount} ${peopleCount === 1 ? "person" : "people"}`;
}

// "Team Boat 2" -> "TB", "Aina" -> "A". Falls back to "?".
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
  return letters || "?";
}

function lowerFirst(text: string): string {
  return text ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

// Visible "?" badge with the text "unverified" (Unverified_Marker).
function UnverifiedMarker({ field }: { field: Field }) {
  return (
    <span
      data-unverified={field}
      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-400 bg-white px-1.5 py-0.5 align-middle text-xs font-medium text-slate-800"
    >
      <CircleHelp aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      {UNVERIFIED_TEXT}
    </span>
  );
}

// Dashed underline marks an unverified value; the badge carries the meaning in text.
function valueClass(unverified: boolean): string {
  return unverified ? "underline decoration-slate-500 decoration-dashed decoration-1 underline-offset-4" : "";
}

export default function CardView({
  card,
  now,
  headingLevel = 4,
  onClaim,
  onRelease,
  onResolve,
  onEdit,
  badge,
  highlight = false,
  notice,
  claimSlot,
  detailsSlot,
  detailsOpen,
  onDetailsOpenChange,
  claimOpen,
  busyAction = null,
  actionError = null,
}: CardViewProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const detailsId = `${id}-details`;

  const [localOpen, setLocalOpen] = useState(false);
  const open = detailsOpen ?? localOpen;
  function toggleDetails() {
    const next = !open;
    if (detailsOpen === undefined) setLocalOpen(next);
    onDetailsOpenChange?.(next);
  }

  const nowValue = now ?? Date.now();
  const isUnverified = (field: Field) => card.confidence[field] === "unverified";

  const parseFailure = card.isParseFailure || card.urgency === null;
  const urgency = parseFailure || card.urgency === null ? PARSE_FAILURE_STYLE : URGENCY_STYLES[card.urgency];
  const UrgencyIcon = urgency.Icon;
  const TypeIcon = card.type ? TYPE_ICONS[card.type] : null;

  const Heading = `h${headingLevel}` as "h2" | "h3" | "h4";

  const age = formatAge(card.createdAt, nowValue);
  const claimAge = card.claimedAt ? formatAge(card.claimedAt, nowValue) : "";

  return (
    <article
      aria-labelledby={titleId}
      data-card-id={card.id}
      data-new={highlight ? "true" : undefined}
      className={`relative flex min-w-0 flex-col gap-4 rounded-xl border border-s-4 border-slate-200 bg-white p-4 text-base text-slate-900 ${urgency.stripe} ${
        highlight ? "motion-safe:animate-new-card" : ""
      }`}
    >
      {/* Top row: urgency chip, type chip, age at the trailing edge. */}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="inline-flex min-w-0 items-center gap-2">
          <span
            data-field="urgency"
            className={`inline-flex min-w-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-semibold ${urgency.chip}`}
          >
            <UrgencyIcon aria-hidden="true" className={`h-4 w-4 shrink-0 ${urgency.iconClass}`} />
            <span className="sr-only">Urgency: </span>
            <span className={`min-w-0 ${parseFailure ? "" : valueClass(isUnverified("urgency"))}`}>
              {urgency.label}
            </span>
          </span>
          {!parseFailure && isUnverified("urgency") ? <UnverifiedMarker field="urgency" /> : null}
        </span>

        <span className="inline-flex min-w-0 items-center gap-2">
          <span
            data-field="type"
            className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-slate-300 bg-white px-2.5 py-1 text-sm font-medium text-slate-900"
          >
            {TypeIcon ? (
              <TypeIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
            ) : (
              <CircleHelp aria-hidden="true" className="h-4 w-4 shrink-0" />
            )}
            <span className="sr-only">Type: </span>
            <span className={`min-w-0 ${card.type ? valueClass(isUnverified("type")) : ""}`}>
              {card.type ?? PARSE_FAILURE_CHIP_TEXT}
            </span>
          </span>
          {card.type && isUnverified("type") ? <UnverifiedMarker field="type" /> : null}
        </span>

        {badge}

        {age ? (
          <time dateTime={card.createdAt} className="ms-auto shrink-0 text-sm text-slate-700">
            {age}
          </time>
        ) : null}
      </div>

      {/* Title: the needed action, never truncated. */}
      <div className="flex min-w-0 flex-col gap-2">
        <Heading id={titleId} className="min-w-0 break-words text-lg font-semibold leading-snug text-slate-900">
          <span data-field="neededAction" className={valueClass(isUnverified("neededAction"))}>
            {card.neededAction}
          </span>
          {isUnverified("neededAction") ? (
            <>
              {" "}
              <UnverifiedMarker field="neededAction" />
            </>
          ) : null}
        </Heading>

        {/* Meta line: location and people count. */}
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 text-base text-slate-700">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <MapPin aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span className="sr-only">Location: </span>
            <span data-field="location" className={`min-w-0 break-words ${valueClass(isUnverified("location"))}`}>
              {card.location}
            </span>
            {isUnverified("location") ? <UnverifiedMarker field="location" /> : null}
          </span>
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Users aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span className="sr-only">People: </span>
            <span data-field="peopleCount" className={`min-w-0 ${valueClass(isUnverified("peopleCount"))}`}>
              {peopleText(card.peopleCount)}
            </span>
            {isUnverified("peopleCount") ? <UnverifiedMarker field="peopleCount" /> : null}
          </span>
        </div>

        {/* A Parse_Failure_Card has nothing else to act on, so its original text shows directly. */}
        {parseFailure ? (
          <div className="flex min-w-0 flex-col gap-1 rounded-lg bg-slate-50 p-3">
            <p className="text-sm font-semibold text-slate-700">Original message</p>
            <p data-field="originalText" className="min-w-0 whitespace-pre-wrap break-words text-base text-slate-900">
              {card.originalText}
            </p>
          </div>
        ) : null}
      </div>

      {/* Footer: the claim area and the Details button. */}
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <ClaimStatus card={card} claimAge={claimAge} />

          <div className="flex flex-wrap items-center gap-2 sm:ms-auto">
            <button
              type="button"
              onClick={toggleDetails}
              aria-expanded={open}
              aria-controls={detailsId}
              aria-describedby={titleId}
              data-details-toggle=""
              className={secondaryButton}
            >
              <ChevronDown
                aria-hidden="true"
                className={`h-5 w-5 shrink-0 motion-safe:transition-transform ${open ? "rotate-180" : ""}`}
              />
              <span>Details</span>
            </button>
            <ClaimButton card={card} titleId={titleId} onClaim={onClaim} claimOpen={claimOpen} />
          </div>
        </div>

        {notice ? <div className="min-w-0 break-words">{notice}</div> : null}
      </div>

      {claimSlot}

      <div id={detailsId} hidden={!open} className="flex min-w-0 flex-col gap-4 border-t border-slate-200 pt-4">
        {parseFailure ? null : (
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-sm font-semibold text-slate-700">Original message</p>
            <p data-field="originalText" className="min-w-0 whitespace-pre-wrap break-words text-base text-slate-900">
              {card.originalText}
            </p>
          </div>
        )}

        <DetailsActions
          card={card}
          onRelease={onRelease}
          onResolve={onResolve}
          onEdit={onEdit}
          busyAction={busyAction}
          actionError={actionError}
        />

        {detailsSlot}
      </div>
    </article>
  );
}

function ClaimStatus({ card, claimAge }: { card: Card; claimAge: string }) {
  if (card.status === "resolved") {
    return (
      <p className="inline-flex min-w-0 items-center gap-2 text-base font-medium text-slate-900">
        <Check aria-hidden="true" className="h-5 w-5 shrink-0" />
        <span className="min-w-0">Resolved</span>
      </p>
    );
  }
  if (card.status === "claimed") {
    const name = card.claimedBy ?? "someone";
    return (
      <p data-field="claim" className="inline-flex min-w-0 items-center gap-2 text-base text-slate-900">
        <span
          aria-hidden="true"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-sm font-semibold text-slate-900"
        >
          {initialsOf(name)}
        </span>
        <span className="min-w-0 break-words">
          Claimed by <span className="font-semibold">{name}</span>
          {claimAge && card.claimedAt ? (
            <>
              , <time dateTime={card.claimedAt}>{lowerFirst(claimAge)}</time>
            </>
          ) : null}
        </span>
      </p>
    );
  }
  return (
    <p data-field="claim" className="min-w-0 text-base text-slate-700">
      Unclaimed
    </p>
  );
}

function ClaimButton({
  card,
  titleId,
  onClaim,
  claimOpen,
}: {
  card: Card;
  titleId: string;
  onClaim?: (card: Card, button: HTMLButtonElement) => void;
  claimOpen?: boolean;
}) {
  if (card.status === "resolved") return null;
  if (card.status === "claimed") {
    // Disabled for everyone while claimed (Requirement 12.4).
    return (
      <button
        type="button"
        data-claim-button=""
        disabled
        aria-describedby={titleId}
        className="inline-flex min-h-11 min-w-11 cursor-not-allowed items-center justify-center gap-2 rounded-lg bg-slate-200 px-5 py-2 text-base font-semibold text-slate-700"
      >
        <Check aria-hidden="true" className="h-5 w-5 shrink-0" />
        <span>Claimed</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      data-claim-button=""
      onClick={(event: MouseEvent<HTMLButtonElement>) => onClaim?.(card, event.currentTarget)}
      aria-describedby={titleId}
      aria-haspopup={claimOpen === undefined ? undefined : "dialog"}
      aria-expanded={claimOpen}
      className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-2 text-base font-semibold text-white hover:bg-teal-800 ${focusRing}`}
    >
      <span>Claim</span>
    </button>
  );
}

function DetailsActions({
  card,
  onRelease,
  onResolve,
  onEdit,
  busyAction,
  actionError,
}: {
  card: Card;
  onRelease?: (card: Card) => void;
  onResolve?: (card: Card) => void;
  onEdit?: (card: Card) => void;
  busyAction: CardAction | null;
  actionError: string | null;
}) {
  const showRelease = Boolean(onRelease) && card.status === "claimed";
  const showResolve = Boolean(onResolve) && card.status !== "resolved";
  const showEdit = Boolean(onEdit);
  if (!showRelease && !showResolve && !showEdit && !actionError) return null;

  const busy = busyAction !== null;
  // A busy button stays focusable (aria-disabled, not disabled) so focus is not lost while it waits.
  const actionButton = (action: CardAction) => ({
    "aria-busy": busyAction === action ? true : undefined,
    "aria-disabled": busy ? true : undefined,
    className: `${secondaryButton} aria-disabled:cursor-not-allowed aria-disabled:opacity-70`,
  });

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {showRelease || showResolve || showEdit ? (
        <div className="flex flex-wrap gap-2">
          {showRelease ? (
            <button type="button" onClick={() => (busy ? undefined : onRelease?.(card))} {...actionButton("release")}>
              <Undo2 aria-hidden="true" className="h-5 w-5 shrink-0" />
              <span>{busyAction === "release" ? "Releasing…" : "Release"}</span>
            </button>
          ) : null}
          {showResolve ? (
            <button type="button" onClick={() => (busy ? undefined : onResolve?.(card))} {...actionButton("resolve")}>
              <Check aria-hidden="true" className="h-5 w-5 shrink-0" />
              <span>{busyAction === "resolve" ? "Resolving…" : "Mark resolved"}</span>
            </button>
          ) : null}
          {showEdit ? (
            <button type="button" onClick={() => onEdit?.(card)} className={secondaryButton}>
              <Pencil aria-hidden="true" className="h-5 w-5 shrink-0" />
              <span>Edit</span>
            </button>
          ) : null}
        </div>
      ) : null}
      {actionError ? (
        <p
          role="alert"
          data-action-error
          className="flex min-w-0 items-start gap-2 rounded-lg border border-red-700 bg-red-50 p-3 text-base text-red-900"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
          <span className="min-w-0 break-words">{actionError}</span>
        </p>
      ) : null}
    </div>
  );
}

/** Inline footer notice, for example "Already claimed by X" after a lost claim race. */
export function CardNotice({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      data-card-notice
      className="flex min-w-0 items-start gap-2 rounded-lg border border-amber-700 bg-amber-50 p-3 text-base text-amber-950"
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}
