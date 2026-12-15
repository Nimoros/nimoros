import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { brand } from "@/lib/brand";
import { siteTitle } from "@/lib/server/site-metadata";
import { siteOrigin } from "@/lib/server/site-origin.mjs";
import "./globals.css";

const sans = localFont({ src: "./fonts/geist-latin.woff2", variable: "--geist-sans", weight: "100 900", display: "swap" });
const mono = localFont({ src: "./fonts/geist-mono-latin.woff2", variable: "--geist-mono", weight: "100 900", display: "swap", preload: false });

const siteUrl = siteOrigin();
export const metadata: Metadata = {
  metadataBase: siteUrl ? new URL(siteUrl) : undefined,
  applicationName: brand.name,
  title: { default: siteTitle, template: `%s · ${brand.name}` },
  description: brand.description,
};

export const viewport: Viewport = { colorScheme: "light", themeColor: brand.ink, interactiveWidget: "resizes-content" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={`${sans.variable} ${mono.variable}`}><body>
    <a href="#main-content" className="skip-link">Skip to content</a>{children}
  </body></html>;
}
