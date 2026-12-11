import Link from "next/link";
import { Wordmark } from "@/components/BrandMark";
import { brand } from "@/lib/brand";
import "./marketing.css";

export function Footer() {
  return (
    <footer className="mk-footer">
      <div className="mk-container mk-footer-inner">
        <Link href="/" className="mk-home-link" aria-label={`${brand.name} home`}><Wordmark /></Link>
        <nav aria-label="Footer links">
          <Link href="/#features">How it works</Link>
          <Link href="/docs" aria-current="page">Documentation</Link>
          <Link href="/app">Workspace</Link>
        </nav>
      </div>
    </footer>
  );
}
