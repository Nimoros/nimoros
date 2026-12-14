import type { MetadataRoute } from "next";
import { publicPaths } from "@/lib/server/site-metadata";
import { siteOrigin } from "@/lib/server/site-origin.mjs";

export default function sitemap(): MetadataRoute.Sitemap {
  const site = siteOrigin();
  return site ? publicPaths.map(path => ({ url: site + path })) : [];
}
