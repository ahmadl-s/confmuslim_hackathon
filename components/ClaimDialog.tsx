"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { CircleAlert } from "lucide-react";

// Claim popover (Requirements 12.2, 13.4; design.md "UI Design", decision 6,
// adapted from the Todoist assignee popover).
//
// Rendered inside the card through CardView's claimSlot. From `sm` it is
// anchored below the Claim button; on phones it is a bottom sheet fixed to the
// viewport bottom with a backdrop. If a name is remembered, the first option
// is a one-tap "Claim as <name>". Below it: a labelled "Your name or team"
// input (1 to 60 characters after trim), a Claim submit and Cancel.
//
// Focus moves into the popover on open. Escape, Cancel and a tap outside call
// onCancel; the owner (useCardActions) closes it and returns focus to the
// Claim button. The remembered name is a convenience only; the claim itself
// is stored server-side.

export const NAME_LABEL = "Your name or team";
export const MAX_NAME_LENGTH = 60;
export const EMPTY_NAME_MESSAGE = "Enter a name or team name.";
export const LONG_NAME_MESSAGE = `Use ${MAX_NAME_LENGTH} characters or fewer.`;
export const CLAIM_NAME_STORAGE_KEY = "crisistriage.claimName";

/** Returns the error to show for a typed name, or null when it can be sent. */
export function claimNameError(raw: string): string | null {
  const name = raw.trim();
  if (name.length === 0) return EMPTY_NAME_MESSAGE;
  if (name.length > MAX_NAME_LENGTH) return LONG_NAME_MESSAGE;
  return null;
}

/** The last name used to claim on this browser, or null. Never throws (storage may be blocked). */
export function readRememberedName(): string | null {
  try {
    const value = window.localStorage.getItem(CLAIM_NAME_STORAGE_KEY);
    return value !== null && claimNameError(value) === null ? value.trim() : null;
  } catch {
    return null;
  }
}

/** Remembers a valid name for the next one-tap claim. Never throws. */
export function rememberName(name: string): void {
  if (claimNameError(name) !== null) return;
  try {
    window.localStorage.setItem(CLAIM_NAME_STORAGE_KEY, name.trim());
  } catch {
    // Storage blocked or full: the one-tap option just will not appear.
  }
}

export interface ClaimDialogProps {
  /** The Claim button. The sm-and-up popover is positioned below it. */
  anchor: HTMLButtonElement;
  /** Name remembered on this browser; adds the one-tap "Claim as <name>" option. */
  rememberedName: string | null;
  /** A claim request is running. */
  busy?: boolean;
  /** Error from a failed request (not a lost race), shown inside the popover. */
  error?: string | null;
  /** Called with the trimmed name. */
  onSubmit: (name: string) => void;
  /** Escape, Cancel or a tap outside. Ignored while busy. */
  onCancel: () => void;
}

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700";
// Busy controls use aria-disabled (not disabled) so the pressed button keeps focus while the request runs.
const primaryButton = `inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-2 text-base font-semibold text-white hover:bg-teal-800 aria-disabled:cursor-not-allowed aria-disabled:opacity-70 ${focusRing}`;
const secondaryButton = `inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-slate-500 bg-white px-4 py-2 text-base font-medium text-slate-900 hover:bg-slate-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-70 ${focusRing}`;

type Position = { top: number; end: number };

// Offsets of the anchor inside its positioned card, so the popover can sit
// right below it with matching trailing edges (left edge in RTL).
function anchorPosition(anchor: HTMLButtonElement): Position {
  const parent = anchor.offsetParent as HTMLElement | null;
  const top = anchor.offsetTop + anchor.offsetHeight + 8;
  if (!parent) return { top, end: 0 };
  const rtl = getComputedStyle(anchor).direction === "rtl";
  const end = rtl ? anchor.offsetLeft : parent.clientWidth - (anchor.offsetLeft + anchor.offsetWidth);
  return { top, end: Math.max(0, end) };
}

export default function ClaimDialog({
  anchor,
  rememberedName,
  busy = false,
  error = null,
  onSubmit,
  onCancel,
}: ClaimDialogProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const inputId = `${id}-name`;
  const inputErrorId = `${id}-name-error`;

  const panelRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  // Which option was pressed, so only that button says "Claiming…".
  const [pressed, setPressed] = useState<"remembered" | "form" | null>(null);
  const [position, setPosition] = useState<Position>({ top: 0, end: 0 });

  // Keep the latest callbacks for the document listeners without re-binding them.
  const cancelRef = useRef(onCancel);
  const busyRef = useRef(busy);
  useEffect(() => {
    cancelRef.current = onCancel;
    busyRef.current = busy;
  });

  useLayoutEffect(() => {
    const update = () => setPosition(anchorPosition(anchor));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [anchor]);

  // Move focus into the popover on open.
  useEffect(() => {
    (firstRef.current ?? inputRef.current)?.focus();
  }, []);

  // Escape anywhere, or a press outside the popover and its Claim button, closes it.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || busyRef.current) return;
      event.preventDefault();
      cancelRef.current();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (busyRef.current || !target) return;
      if (panelRef.current?.contains(target) || anchor.contains(target)) return;
      cancelRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [anchor]);

  function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const problem = claimNameError(name);
    setNameError(problem);
    if (problem) {
      inputRef.current?.focus();
      return;
    }
    setPressed("form");
    onSubmit(name.trim());
  }

  function claimRemembered() {
    if (busy || !rememberedName) return;
    setPressed("remembered");
    onSubmit(rememberedName);
  }

  const busyOn = (option: "remembered" | "form") => busy && pressed === option;

  return (
    <>
      {/* Phone backdrop; a tap on it is an outside tap. */}
      <div aria-hidden="true" data-claim-backdrop className="fixed inset-0 z-40 bg-slate-900/40 sm:hidden" />
      <div
        ref={panelRef}
        role="dialog"
        aria-labelledby={titleId}
        data-claim-dialog
        style={{ "--claim-top": `${position.top}px`, "--claim-end": `${position.end}px` } as CSSProperties}
        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85vh] flex-col gap-4 overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-4 pb-6 text-base text-slate-900 shadow-lg sm:absolute sm:inset-x-auto sm:bottom-auto sm:end-[var(--claim-end)] sm:top-[var(--claim-top)] sm:z-30 sm:max-h-none sm:w-80 sm:max-w-[calc(100%-2rem)] sm:rounded-xl sm:pb-4"
      >
        <h2 id={titleId} className="text-lg font-semibold text-slate-900">
          Claim this report
        </h2>

        {rememberedName ? (
          <div className="flex min-w-0 flex-col gap-2">
            <button
              ref={firstRef}
              type="button"
              onClick={claimRemembered}
              aria-disabled={busy || undefined}
              aria-busy={busyOn("remembered") ? true : undefined}
              className={`${primaryButton} w-full`}
            >
              <span className="min-w-0 break-words">
                {busyOn("remembered") ? "Claiming…" : `Claim as ${rememberedName}`}
              </span>
            </button>
            <p className="text-sm text-slate-700">Or use another name:</p>
          </div>
        ) : null}

        <form noValidate onSubmit={submitForm} className="flex min-w-0 flex-col gap-4">
          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor={inputId} className="text-base font-medium text-slate-900">
              {NAME_LABEL}
            </label>
            <input
              ref={inputRef}
              id={inputId}
              type="text"
              name="name"
              autoComplete="name"
              maxLength={MAX_NAME_LENGTH}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (nameError) setNameError(null);
              }}
              readOnly={busy}
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? inputErrorId : undefined}
              className={`min-h-11 w-full min-w-0 rounded-lg border bg-white px-3 py-2 text-base text-slate-900 ${
                nameError ? "border-red-700" : "border-slate-500"
              } ${focusRing}`}
            />
            {nameError ? (
              <p id={inputErrorId} className="text-sm font-medium text-red-900">
                {nameError}
              </p>
            ) : null}
          </div>

          {error ? (
            <p
              role="alert"
              className="flex min-w-0 items-start gap-2 rounded-lg border border-red-700 bg-red-50 p-3 text-base text-red-900"
            >
              <CircleAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
              <span className="min-w-0 break-words">{error}</span>
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => (busy ? undefined : onCancel())}
              aria-disabled={busy || undefined}
              className={secondaryButton}
            >
              Cancel
            </button>
            <button
              type="submit"
              aria-disabled={busy || undefined}
              aria-busy={busyOn("form") ? true : undefined}
              className={rememberedName ? secondaryButton : primaryButton}
            >
              {busyOn("form") ? "Claiming…" : "Claim"}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}
