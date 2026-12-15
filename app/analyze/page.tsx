import Link from "next/link";
import { marketingFontClassName } from "@/app/fonts/marketing";
import { titleItalic } from "@/app/fonts/title-italic";
import { BrandMark } from "@/components/BrandMark";
import { brand } from "@/lib/brand";
import { publicMetadata } from "@/lib/server/site-metadata";
import { AnalyzeSession } from "./AnalyzeSession";
import { CloudSky } from "./CloudSky";
import styles from "./analyze.module.css";

export const metadata = publicMetadata("/analyze", "Analyze a skill",
  "Analyze an AI agent skill from a public GitHub repository or a ZIP archive.");

export default function AnalyzePage() {
  return (
    <main className={`${marketingFontClassName} ${titleItalic.variable} ${styles.sky}`} id="main-content" tabIndex={-1}>
      <CloudSky />
      <AnalyzeSession brand={
        <Link className={styles.brand} href="/" aria-label={`${brand.name} home`}>
          <BrandMark />{brand.name}
        </Link>
      } />
    </main>
  );
}
