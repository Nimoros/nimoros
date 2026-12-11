import postgres from "postgres";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** @param {string} connectionString */
export function createPostgresClient(connectionString, max = 3) {
  let url;
  try {
    url = new URL(connectionString);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname) throw new Error();
  } catch {
    throw new Error("Configure a valid PostgreSQL connection URL.");
  }

  // These parameters configure ORM clients. PostgreSQL does not accept them at startup.
  for (const name of ["pgbouncer", "connection_limit", "pool_timeout", "schema"]) url.searchParams.delete(name);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const supabase = url.hostname.endsWith(".pooler.supabase.com") || /^db\.[\w-]+\.supabase\.co$/.test(url.hostname);
  const ssl = supabase
    ? { ca: readFileSync(resolve("lib/server/supabase-root-2021.crt"), "utf8"), rejectUnauthorized: true }
    : local && (!url.searchParams.has("sslmode") || url.searchParams.get("sslmode") === "disable") ? false : "verify-full";
  return postgres(url.toString(), {
    max, prepare: false, fetch_types: false, connect_timeout: 10, idle_timeout: 20,
    ssl,
    onnotice: () => {},
  });
}
