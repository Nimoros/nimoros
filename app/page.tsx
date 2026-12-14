import type { Metadata, Viewport } from "next";
import { marketingFontClassName } from "@/app/fonts/marketing";
import { SkyTearLanding } from "@/components/sky-tear/landing";
import { brand } from "@/lib/brand";
import { siteOrigin } from "@/lib/server/site-origin.mjs";
import "@/components/sky-tear/sky-tear.css";

const title = `${brand.name} — ${brand.category}`;
const description = brand.description;

export const metadata: Metadata = {
  title: { absolute: title },
  applicationName: brand.name,
  description,
  openGraph: {
    type: "website",
    siteName: brand.name,
    title,
    description,
    images: siteOrigin() ? [{ url: brand.logo, width: 1254, height: 1254, alt: brand.name }] : [],
  },
};

export const viewport: Viewport = { colorScheme: "light", themeColor: brand.ink };

export default function Home() {
  return <SkyTearLanding fontClassName={marketingFontClassName} />;
}
