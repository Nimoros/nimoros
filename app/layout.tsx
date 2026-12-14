import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { brand } from "@/lib/brand";
import { siteOrigin } from "@/lib/server/site-origin.mjs";
import "./globals.css";

const sans = localFont({ src: "./fonts/geist-latin.woff2", variable: "--geist-sans", weight: "100 900", display: "swap" });
const mono = localFont({ src: "./fonts/geist-mono-latin.woff2", variable: "--geist-mono", weight: "100 900", display: "swap", preload: false });

const siteUrl = siteOrigin();
export const metadata: Metadata = {
  metadataBase: siteUrl ? new URL(siteUrl) : undefined,
  applicationName: brand.name,
  title: { default: brand.name + " · " + brand.tagline, template: `%s · ${brand.name}` },
  description: brand.description,
  openGraph: {
    type: "website", siteName: brand.name, title: brand.name + " · " + brand.tagline, description: brand.description,
    // Only advertise the image when it can be resolved to a public URL.
    images: siteUrl ? [{ url: "/opengraph-image", width: 1200, height: 630, type: "image/png",
      alt: `${brand.name}. ${brand.tagline}` }] : [],
  },
};

export const viewport: Viewport = { colorScheme: "light", themeColor: brand.ink, interactiveWidget: "resizes-content" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={`${sans.variable} ${mono.variable}`}><body>
    <a href="#main-content" className="skip-link">Skip to content</a>{children}
  </body></html>;
}
