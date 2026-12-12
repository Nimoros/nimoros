import Link from "next/link";
import localFont from "next/font/local";
import { marketingFontClassName } from "@/app/fonts/marketing";
import { BrandMark } from "@/components/BrandMark";
import { brand } from "@/lib/brand";
import { AnalyzeSession } from "./AnalyzeSession";
import { CloudSky } from "./CloudSky";
import styles from "./analyze.module.css";

const titleItalic = localFont({
  src: "../fonts/instrument-serif-italic.woff2",
  style: "italic",
  weight: "400",
  variable: "--analyze-title-italic",
  display: "swap",
});

export const metadata = {
  title: "Analyze a skill",
  description: "Analyze an AI skill from a public GitHub repository or a ZIP archive.",
};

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
