// Server only. Never import this file from a client component.
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

export class StorageNotConfigured extends Error {
  constructor() {
    super("Storage is not configured.");
    this.name = "StorageNotConfigured";
  }
}

let client: NeonQueryFunction<false, false> | null = null;

/** Returns the shared neon() tagged-template client; throws StorageNotConfigured if DATABASE_URL is missing. */
export function getSql(): NeonQueryFunction<false, false> {
  if (client) return client;
  const url = process.env.DATABASE_URL;
  if (!url) throw new StorageNotConfigured();
  // The driver queries over fetch; Next would otherwise cache those responses.
  client = neon(url, { fetchOptions: { cache: "no-store" } });
  return client;
}
