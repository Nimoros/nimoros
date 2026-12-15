import nextEnv from "@next/env";
import { readFileSync } from "node:fs";
import { siteOrigin } from "../lib/server/site-origin.mjs";
nextEnv.loadEnvConfig(process.cwd(),false,{ info(){},error(){} });
const env = process.env;
const failures = [];
const warnings = [];
let site;
try {
  site = siteOrigin(env, true);
  if (!site) warnings.push("No public site URL. Guest access is available. Sign-in and social preview images require a configured origin.");
} catch (error) {
  failures.push(error.message);
}
try {
  const html = readFileSync(".next/server/app/index.html","utf8");
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
  const shared = html.match(/<meta property="og:url" content="([^"]+)"/)?.[1];
  const image = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  if (site && (canonical?.replace(/\/$/, "") !== site || shared?.replace(/\/$/, "") !== site ||
      image !== site + "/opengraph-image")) failures.push("Rebuild with NIMOROS_SITE_URL so the canonical URL and social previews match this release.");
  if (!site && !failures.length && (canonical || shared || image)) failures.push("Rebuild with a blank site URL to remove the previous public origin.");
} catch {
  failures.push("Run npm run build before checking the release.");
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
else console.log("Build metadata and storage configuration verified.");
