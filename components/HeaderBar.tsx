// Header bar (Requirement 8.6; design.md "UI Design", decision 2).
// App name, live indicator and the open and claimed counts as text.
//
// Later tasks plug in without restructuring:
// - 5.12: pass updatedAgo ("4s ago") from the last successful poll.
// - 8.1: pass status="offline" when a poll fails.
//
// The live indicator is not a live region, so it is not announced on every
// poll (decision 11). New-card counts get their own polite region in 5.12.

export type LiveStatus = "live" | "offline";

export interface HeaderBarProps {
  open: number;
  claimed: number;
  status?: LiveStatus;
  /** Age of the last successful poll, for example "4s ago". Leave null to show "Live" only. */
  updatedAgo?: string | null;
}

export function liveText(status: LiveStatus, updatedAgo?: string | null): string {
  if (status === "offline") return "Offline, retrying";
  return updatedAgo ? `Live, updated ${updatedAgo}` : "Live";
}

export default function HeaderBar({ open, claimed, status = "live", updatedAgo = null }: HeaderBarProps) {
  const offline = status === "offline";
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
        <h1 className="min-w-0 text-xl font-semibold text-slate-900">CrisisTriage AI</h1>
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-base text-slate-700">
          <p data-live={status} className="inline-flex min-w-0 items-center gap-2">
            {/* Filled dot when live, hollow when offline; the text carries the meaning. */}
            <span
              aria-hidden="true"
              className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
                offline ? "border-2 border-slate-700 bg-transparent" : "bg-teal-700"
              }`}
            />
            <span className="min-w-0">{liveText(status, updatedAgo)}</span>
          </p>
          <p data-counts className="min-w-0">
            <span className="font-semibold text-slate-900">{open}</span> open,{" "}
            <span className="font-semibold text-slate-900">{claimed}</span> claimed
          </p>
        </div>
      </div>
    </header>
  );
}
