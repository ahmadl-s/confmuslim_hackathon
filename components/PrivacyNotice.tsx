import { ShieldAlert } from "lucide-react";

// Persistent banner shown under the header (Requirement 18.7, design decision 1).
// Neutral slate styling: urgency colours are reserved for urgency and the
// teal accent for primary actions.
export const PRIVACY_NOTICE_TEXT = "Demo only. Do not enter real names, phone numbers or addresses.";

export default function PrivacyNotice() {
  return (
    <div
      role="note"
      aria-label="Privacy notice"
      className="flex items-start gap-2 rounded-xl border border-slate-300 bg-slate-100 px-4 py-3 text-base text-slate-900"
    >
      <ShieldAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-slate-700" />
      <p className="min-w-0 text-start">
        <strong className="font-semibold">Demo only.</strong> Do not enter real names, phone numbers or addresses.
      </p>
    </div>
  );
}
