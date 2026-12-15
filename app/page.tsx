import type { Viewport } from "next";
import { marketingFontClassName } from "@/app/fonts/marketing";
import { SkyTearLanding } from "@/components/sky-tear/landing";
import { brand } from "@/lib/brand";
import { publicMetadata } from "@/lib/server/site-metadata";
import "@/components/sky-tear/sky-tear.css";

export const metadata = publicMetadata("/");
export const viewport: Viewport = { colorScheme: "light", themeColor: brand.ink };

export default function Home() {
  return <SkyTearLanding fontClassName={marketingFontClassName} />;
}
