import type { Metadata } from "next";
import { marketingFontClassName } from "@/app/fonts/marketing";
import { MarketingHeader } from "@/components/marketing/MarketingHeader";
import { Footer } from "@/components/marketing/Footer";
import "@/app/docs/docs.css";
import "./explore.css";

export const metadata: Metadata = {
  title: "Public skill explorer",
  description: "Review published source inspections by repository, permission, and commit.",
  openGraph: { title: "NIMOROS public skill explorer", description: "Public static inspection snapshots." },
};

export default function ExplorerLayout({ children }: { children: React.ReactNode }) {
  return <div className={`doc-site ${marketingFontClassName}`}><MarketingHeader activeHref="/explore"/>
    <main className="xp-main" id="main-content" tabIndex={-1}>{children}</main><Footer activeHref="/explore"/>
  </div>;
}
