import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { marketingFontClassName } from "@/app/fonts/marketing";
import AppShell from "@/components/workspace/AppShell";
import { brand } from "@/lib/brand";

export const metadata: Metadata = { robots: { index: false, follow: false } };
export const viewport: Viewport = { colorScheme: "light", themeColor: brand.ink };

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <AppShell fontClassName={marketingFontClassName}>{children}</AppShell>;
}
