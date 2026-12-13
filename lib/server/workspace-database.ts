import { resolve } from "node:path";
import type postgres from "postgres";
import { createPostgresClient } from "./postgres-client.mjs";

type Parameter = string | number | null;
type Row = Record<string, unknown>;
export interface WorkspaceDatabase {
  query<T extends Row = Row>(sql: string, params?: readonly Parameter[]): Promise<T[]>;
  transaction<T>(workspace: string | undefined, write: boolean, work: (db: WorkspaceDatabase) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function transactionConnection(query: WorkspaceDatabase["query"]): WorkspaceDatabase {
  const connection: WorkspaceDatabase = {
    query,
    transaction: (_workspace, _write, work) => work(connection),
    close: async () => {},
  };
  return connection;
}

function postgresQuery(client: Pick<postgres.Sql, "unsafe">): WorkspaceDatabase["query"] {
  return async <T extends Row>(sql: string, params: readonly Parameter[] = []) => {
    let index = 0;
    // Only the store's static SQL templates are translated. Values always travel separately.
    return client.unsafe<T[]>(sql.replace(/\?/g, () => "$" + ++index), [...params]);
  };
}

let sqliteModule: Promise<typeof import("./workspace-sqlite")> | undefined;

export function createWorkspaceDatabase(filename?: string): WorkspaceDatabase {
  const env = process.env;
  if (filename === undefined && env.DATABASE_URL) {
    const pool = createPostgresClient(env.DATABASE_URL);
    return {
      query: postgresQuery(pool),
      async transaction(workspace, write, work) {
        const result = await pool.begin(write ? "read write" : "isolation level repeatable read read only", async tx => {
          if (write && workspace) await tx`SELECT pg_advisory_xact_lock(hashtextextended(${workspace}, 0))`;
          return { value: await work(transactionConnection(postgresQuery(tx))) };
        });
        return result.value;
      },
      close: () => pool.end({ timeout: 5 }),
    };
  }

  const supabaseVariables = ["DIRECT_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISABLE_KEY"];
  if (filename === undefined && (supabaseVariables.some(name => env[name]) || (env.NODE_ENV === "production" && !env.FLOWMEAD_DB_PATH))) {
    throw new Error("Set DATABASE_URL to connect the workspace to PostgreSQL.");
  }

  const path = filename ?? (env.FLOWMEAD_DB_PATH || resolve(".flowmead", "workspace.sqlite"));
  sqliteModule ??= import("./workspace-sqlite");
  const database = sqliteModule.then(module => module.openSqliteWorkspace(path));
  return {
    query: async (sql, params) => (await database).query(sql, params),
    transaction: async (workspace, write, work) => (await database).transaction(workspace, write, work),
    close: async () => (await database).close(),
  };
}

let sharedDatabase: WorkspaceDatabase | undefined;
export function getWorkspaceDatabase() {
  return sharedDatabase ??= createWorkspaceDatabase();
}
