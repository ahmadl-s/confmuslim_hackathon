import { describe, expect, it } from "vitest";
import {
  MAX_INPUT_LENGTH,
  MESSAGE_REQUIRED,
  MESSAGE_TOO_LONG,
  validateInput,
} from "@/lib/validateInput";

describe("validateInput", () => {
  it("rejects empty and whitespace-only text with 400", () => {
    for (const input of ["", "   ", "\n\t  \r\n"]) {
      expect(validateInput(input)).toEqual({
        ok: false,
        code: "empty",
        status: 400,
        message: MESSAGE_REQUIRED,
      });
    }
  });

  it("treats a non-string value as a missing message", () => {
    expect(validateInput(undefined)).toMatchObject({ ok: false, code: "empty" });
    expect(validateInput(42)).toMatchObject({ ok: false, code: "empty" });
  });

  it("accepts exactly 2000 characters after trimming", () => {
    const text = "a".repeat(MAX_INPUT_LENGTH);
    expect(validateInput(`  ${text}\n`)).toEqual({ ok: true, text });
  });

  it("rejects 2001 characters after trimming with 413 and states the limit", () => {
    const result = validateInput("a".repeat(MAX_INPUT_LENGTH + 1));
    expect(result).toEqual({
      ok: false,
      code: "too_long",
      status: 413,
      message: MESSAGE_TOO_LONG,
    });
    expect(MESSAGE_TOO_LONG).toBe("Message is too long. The limit is 2000 characters.");
  });

  it("returns the trimmed text for a normal message", () => {
    expect(validateInput("  Tolong! Air naik di Taman Sri Muda  ")).toEqual({
      ok: true,
      text: "Tolong! Air naik di Taman Sri Muda",
    });
  });
});
