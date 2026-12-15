import type { Metadata } from "next";
import { brand } from "../brand";
import { siteOrigin } from "./site-origin.mjs";

// Only fixed, public pages belong in the sitemap. Never include a workspace,
// search query, or a snapshot that can be withdrawn.
export const publicPaths = ["/", "/analyze", "/explore", "/docs", "/privacy"] as const;
export const siteTitle = `${brand.name} — ${brand.category}`;

export function publicMetadata(path: typeof publicPaths[number], title?: string, description: string = brand.description): Metadata {
  const site = siteOrigin();
  const url = site ? site + path : undefined;
  const fullTitle = title ? `${title} · ${brand.name}` : siteTitle;
  const image = site ? site + "/opengraph-image" : undefined;
  return {
    title: { absolute: fullTitle },
    description,
    alternates: url ? { canonical: url } : undefined,
    openGraph: {
      type: "website", siteName: brand.name, title: fullTitle, description, url,
      images: image ? [{ url: image, width: 1200, height: 630, type: "image/png", alt: siteTitle }] : [],
    },
    twitter: {
      card: image ? "summary_large_image" : "summary", title: fullTitle, description,
      images: image ? [{ url: image, alt: siteTitle }] : [],
    },
  };
}
