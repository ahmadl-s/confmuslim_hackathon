"use client";

import { useId, useState, type FormEvent } from "react";
import { CircleAlert, FileText, Info, LoaderCircle, Send } from "lucide-react";
import { MAX_INPUT_LENGTH, validateInput } from "@/lib/validateInput";

// Input_Panel (Requirements 1.1, 1.2, 1.3, 2.1, 7.1; design decision 8).
// Fully controlled: page.tsx owns the text, the request state and any server
// error. The only local state is the client-side validation message, so an
// empty or too-long message is rejected before any API call.

export const FALLBACK_NOTICE_TEXT = "Showing saved results (AI unavailable)";

export interface InputPanelProps {
  value: string;
  onChange: (value: string) => void;
  /** Called with the trimmed text, only after it passes validateInput. */
  onTriage: (text: string) => void;
  /** Fills the text box with the sample. Must not call the API. */
  onLoadSample: () => void;
  busy?: boolean;
  /** Server or network error message; shown as an alert under the textarea. */
  error?: string | null;
  /** True when the last triage used Saved_Results because the AI was unavailable. */
  fallbackNotice?: boolean;
}

// Counted after trimming, the same way the server counts (lib/validateInput.ts).
export function counterText(value: string): string {
  const length = value.trim().length;
  const over = length - MAX_INPUT_LENGTH;
  return over > 0
    ? `${length} / ${MAX_INPUT_LENGTH}, ${over} over the limit`
    : `${length} / ${MAX_INPUT_LENGTH}`;
}

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700";

export default function InputPanel({
  value,
  onChange,
  onTriage,
  onLoadSample,
  busy = false,
  error = null,
  fallbackNotice = false,
}: InputPanelProps) {
  const id = useId();
  const headingId = `${id}-heading`;
  const textareaId = `${id}-message`;
  const hintId = `${id}-hint`;
  const counterId = `${id}-counter`;
  const errorId = `${id}-error`;

  const [localError, setLocalError] = useState<string | null>(null);

  const overLimit = value.trim().length > MAX_INPUT_LENGTH;
  const shownError = localError ?? error;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const result = validateInput(value);
    if (!result.ok) {
      setLocalError(result.message);
      return;
    }
    setLocalError(null);
    onTriage(result.text);
  }

  function handleLoadSample() {
    setLocalError(null);
    onLoadSample();
  }

  const describedBy = [hintId, counterId, shownError ? errorId : null].filter(Boolean).join(" ");

  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4"
    >
      <h2 id={headingId} className="text-lg font-semibold text-slate-900">
        Triage a message
      </h2>

      <form onSubmit={handleSubmit} noValidate className="flex min-w-0 flex-col gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor={textareaId} className="text-base font-semibold text-slate-900">
            Flood message
          </label>
          <p id={hintId} className="text-base text-slate-700">
            Paste one or more messages. English, Malay or a mix is fine.
          </p>
          {/* No maxLength: a too-long paste is rejected with a clear message instead of being cut. */}
          <textarea
            id={textareaId}
            name="message"
            rows={8}
            value={value}
            onChange={(event) => {
              setLocalError(null);
              onChange(event.target.value);
            }}
            aria-describedby={describedBy}
            aria-invalid={shownError || overLimit ? true : undefined}
            className={`block w-full min-w-0 resize-y rounded-lg border border-slate-500 bg-white px-3 py-2 text-base text-slate-900 ${focusRing}`}
          />
          <p
            id={counterId}
            className={`text-end text-sm ${overLimit ? "font-semibold text-red-800" : "text-slate-700"}`}
          >
            {counterText(value)}
          </p>
        </div>

        {shownError ? (
          <div
            id={errorId}
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-700 bg-red-50 px-3 py-2 text-base text-red-900"
          >
            <CircleAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
            <p className="min-w-0 break-words">{shownError}</p>
          </div>
        ) : null}

        {fallbackNotice ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-base text-slate-900"
          >
            <Info aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-slate-700" />
            <p className="min-w-0">{FALLBACK_NOTICE_TEXT}</p>
          </div>
        ) : null}

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-between">
          <button
            type="button"
            onClick={handleLoadSample}
            disabled={busy}
            className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-slate-500 bg-white px-4 py-2 text-base font-medium text-slate-900 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 ${focusRing}`}
          >
            <FileText aria-hidden="true" className="h-5 w-5 shrink-0" />
            <span className="min-w-0">Load Sample Flood Alert</span>
          </button>

          <button
            type="submit"
            disabled={busy}
            aria-busy={busy}
            className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-2 text-base font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-teal-800 ${focusRing}`}
          >
            {busy ? (
              <LoaderCircle aria-hidden="true" className="h-5 w-5 shrink-0 motion-safe:animate-spin" />
            ) : (
              <Send aria-hidden="true" className="h-5 w-5 shrink-0" />
            )}
            <span className="min-w-0">{busy ? "Triaging…" : "Triage"}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
