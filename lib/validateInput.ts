// Pure input check for POST /api/triage (Requirements 1.3, 18.3).
// Runs before rate limiting and before any AI call.

export const MAX_INPUT_LENGTH = 2000;

export const MESSAGE_REQUIRED = "A message is required.";
export const MESSAGE_TOO_LONG = `Message is too long. The limit is ${MAX_INPUT_LENGTH} characters.`;

export type ValidateInputResult =
  | { ok: true; text: string }
  | { ok: false; code: "empty"; status: 400; message: string }
  | { ok: false; code: "too_long"; status: 413; message: string };

// Accepts `unknown` so the route can pass the raw `body.text`; anything that
// is not a string is treated as a missing message. Length is counted in
// UTF-16 code units (`String.length`), the same unit a textarea counter uses.
export function validateInput(input: unknown): ValidateInputResult {
  const text = typeof input === "string" ? input.trim() : "";

  if (text.length === 0) {
    return { ok: false, code: "empty", status: 400, message: MESSAGE_REQUIRED };
  }
  if (text.length > MAX_INPUT_LENGTH) {
    return { ok: false, code: "too_long", status: 413, message: MESSAGE_TOO_LONG };
  }
  return { ok: true, text };
}
