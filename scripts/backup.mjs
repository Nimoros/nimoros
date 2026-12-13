import { spawnSync } from "node:child_process";
import { mkdirSync, openSync, closeSync, renameSync, realpathSync, unlinkSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";

// Use standard libpq environment variables or a protected service file. Credentials
// never enter command arguments, the application environment loader, or logs.
const destination = process.env.NIMOROS_BACKUP_DIR;
if (!destination || !isAbsolute(destination) || !process.env.PGHOST || !process.env.PGDATABASE) {
  throw new Error("Set an absolute NIMOROS_BACKUP_DIR outside the checkout, PGHOST and PGDATABASE.");
}
if (!["localhost","127.0.0.1","::1"].includes(process.env.PGHOST) && process.env.PGSSLMODE !== "verify-full") {
  throw new Error("Use PGSSLMODE=verify-full with a trusted CA for remote PostgreSQL.");
}
mkdirSync(destination,{mode:0o700,recursive:true});
const dir=realpathSync(destination);
if (!relative(process.cwd(),dir).startsWith("../")) throw new Error("Use a backup directory outside the project.");
const name="nimoros-"+new Date().toISOString().replaceAll(":","-")+".dump";
const output=join(dir,name);
const pending=output+".partial";
const bin=process.env.NIMOROS_PG_BIN;
const file=openSync(pending,"wx",0o600);
try {
  const run=spawnSync(bin ? join(bin,"pg_dump") : "pg_dump", [
    "--no-password","--format=custom","--no-owner","--no-privileges",
    "--table=nimoros.*","--table=public.reports","--exclude-table-data=nimoros.workspace_sessions",
    "--exclude-table-data=nimoros.team_invites","--exclude-table-data=nimoros.request_limits",
    "--exclude-table-data=nimoros.worker_heartbeats","--exclude-table-data=nimoros.inspection_runs",
    "--exclude-table-data=nimoros.inventory_pairings","--exclude-table-data=nimoros.github_bind_codes",
    "--exclude-table-data=nimoros.explorer_previews",
  ],{stdio:["ignore",file,"pipe"]});
  if(run.status!==0) throw new Error("PostgreSQL backup failed. Check pg_dump, connection settings and read privileges.");
  renameSync(pending,output);
  console.log("Backup completed",name);
} catch (error) {
  unlinkSync(pending);
  throw error;
} finally { closeSync(file); }
