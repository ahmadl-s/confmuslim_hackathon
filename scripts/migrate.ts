// Applies db/schema.sql to the Neon database. Run with `npm run db:migrate`.
// Uses pg over port 5432 first. If that connection fails (some networks reset or block 5432),
// it falls back to Neon's pg-compatible WebSocket client over port 443.
// Never prints the connection string.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { Client as NeonClient } from "@neondatabase/serverless";

type Queryable = {
  query<R extends Record<string, unknown>>(text: string): Promise<{ rows: R[]; rowCount: number | null }>;
  end(): Promise<void>;
};

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.error(
    "Storage is not configured: DATABASE_URL is missing. Connect the Neon integration to the Vercel project, then run `vercel env pull .env.development.local`.",
  );
  process.exit(1);
}
const source = process.env.DATABASE_URL_UNPOOLED ? "DATABASE_URL_UNPOOLED" : "DATABASE_URL";

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function connect(connectionString: string): Promise<Queryable> {
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 10_000 });
  try {
    await client.connect();
    console.log("Connected with pg (port 5432).");
    return client as unknown as Queryable;
  } catch (err) {
    await client.end().catch(() => {});
    console.warn(`pg connection failed (${errMessage(err)}); retrying over WebSocket (port 443).`);
  }
  const ws = new NeonClient({ connectionString });
  await ws.connect();
  console.log("Connected with Neon WebSocket client (port 443).");
  return ws as unknown as Queryable;
}

async function main(connectionString: string) {
  const sql = readFileSync(join(process.cwd(), "db", "schema.sql"), "utf8");
  const client = await connect(connectionString);
  try {
    console.log(`Applying db/schema.sql using ${source}...`);
    // One query with the whole file: no parameters, so the simple query protocol runs every statement.
    await client.query(sql);

    const tables = await client.query<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = 'public' and table_name in ('cards', 'rate_limits')
       order by table_name`,
    );
    const names = tables.rows.map((r) => r.table_name);
    console.log("Tables:", names.join(", ") || "(none)");

    const fn = await client.query<{ routine_name: string }>(
      `select routine_name from information_schema.routines
       where routine_schema = 'public' and routine_name = 'check_rate_limit'`,
    );
    console.log("Function check_rate_limit:", fn.rowCount ? "present" : "missing");

    if (names.length !== 2 || !fn.rowCount) {
      console.error("Migration check failed: expected tables cards and rate_limits and function check_rate_limit.");
      process.exitCode = 1;
    }
  } finally {
    await client.end();
  }
}

main(url).catch((err: unknown) => {
  // Driver errors do not include the connection string; print only the message.
  console.error("Migration failed:", errMessage(err));
  process.exit(1);
});
