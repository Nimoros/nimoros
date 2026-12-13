import nextEnv from "@next/env";
import { readFileSync } from "node:fs";
nextEnv.loadEnvConfig(process.cwd(),false,{ info(){},error(){} });
const env = process.env;
const failures = [];
const warnings = [];
const site = env.NIMOROS_SITE_URL || env.FLOWMEAD_SITE_URL;
try {
  const origin = new URL(site);
  if (origin.protocol !== "https:" || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(origin.hostname) ||
      origin.pathname !== "/" || origin.username || origin.password || origin.search || origin.hash) throw new Error();
  const html = readFileSync(".next/server/app/index.html","utf8");
  if (!html.includes('property="og:image" content="'+origin.origin+'/')) failures.push("Rebuild with the production origin so social previews point to this release.");
} catch {
  failures.push("Set NIMOROS_SITE_URL to the public HTTPS origin and run a production build.");
}
if (!env.DATABASE_URL) failures.push("Configure persistent PostgreSQL with DATABASE_URL.");
if (!env.GITHUB_TOKEN) warnings.push("Workspace GitHub calls share anonymous quota.");
if (!env.NIMOROS_SUPPORT_EMAIL) warnings.push("Set a private support and takedown email address.");
if (!env.NIMOROS_NOTIFICATION_KEY) warnings.push("External notifications are disabled.");
if (!env.NIMOROS_ERROR_ENDPOINT) warnings.push("Request errors use server logs only.");
const workers = (env.NIMOROS_REQUIRED_WORKERS || "").split(",").map(name=>name.trim());
if (!workers.includes("inspections") || !workers.includes("monitor")) warnings.push("Set NIMOROS_REQUIRED_WORKERS=inspections,monitor once workers are scheduled.");
if (!(env.NEXT_PUBLIC_SUPABASE_URL && (env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISABLE_KEY))) {
  warnings.push("Account recovery and team collaboration are unavailable without Supabase Auth.");
}
warnings.forEach(warning=>console.warn("Warning:",warning));
failures.forEach(message=>console.error("Blocked:",message));
if (failures.length) process.exitCode=1;
else console.log("Production origin, build metadata and storage configuration verified.");
