import type { Metadata } from "next";
import { marketingFontClassName } from "@/app/fonts/marketing";
import { titleItalic } from "@/app/fonts/title-italic";
import { MarketingHeader } from "@/components/marketing/MarketingHeader";
import { Footer } from "@/components/marketing/Footer";
import "@/app/docs/docs.css";
import "./explore.css";

export const metadata: Metadata = {
  title: "Public skill explorer",
  description: "Browse skills from GitHub, inspect their source, and compare published findings by commit.",
  openGraph: { title: "NIMOROS public skill explorer", description: "Browse public skills and review published inspections." },
};

export default function ExplorerLayout({ children }: { children: React.ReactNode }) {
  return <div className={`doc-site xp-site ${marketingFontClassName} ${titleItalic.variable}`}><MarketingHeader activeHref="/explore"/>
    <main className="xp-main" id="main-content" tabIndex={-1}>{children}</main><Footer activeHref="/explore"/>
  </div>;
}
