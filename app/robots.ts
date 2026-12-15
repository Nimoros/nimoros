import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/server/site-origin.mjs";

export default function robots(): MetadataRoute.Robots {
  const site = siteOrigin();
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/app$", "/app/", "/api/"] },
    sitemap: site ? site + "/sitemap.xml" : undefined,
  };
}
