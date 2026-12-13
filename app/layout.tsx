import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { brand } from "@/lib/brand";
import "./globals.css";

const sans = localFont({ src: "./fonts/geist-latin.woff2", variable: "--geist-sans", weight: "100 900", display: "swap" });
const mono = localFont({ src: "./fonts/geist-mono-latin.woff2", variable: "--geist-mono", weight: "100 900", display: "swap", preload: false });

const siteUrl = process.env.NIMOROS_SITE_URL || process.env.FLOWMEAD_SITE_URL;
export const metadata: Metadata = {
  metadataBase: siteUrl ? new URL(siteUrl) : new URL("http://localhost:3000"),
  applicationName: brand.name,
  title: { default: brand.name + " · " + brand.tagline, template: `%s · ${brand.name}` },
  description: brand.description,
  openGraph: { type: "website", siteName: brand.name, title: brand.name + " · " + brand.tagline, description: brand.description },
};

export const viewport: Viewport = { colorScheme: "light", themeColor: brand.ink, interactiveWidget: "resizes-content" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={`${sans.variable} ${mono.variable}`}><body>
    <a href="#main-content" className="skip-link">Skip to content</a>{children}
  </body></html>;
}
