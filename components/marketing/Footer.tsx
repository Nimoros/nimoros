import Link from "next/link";
import { Wordmark } from "@/components/BrandMark";
import { brand } from "@/lib/brand";
import "./marketing.css";

export function Footer({ activeHref = "/docs" }: { activeHref?: "/docs" | "/explore" }) {
  return (
    <footer className="mk-footer">
      <div className="mk-container mk-footer-inner">
        <Link href="/" className="mk-home-link" aria-label={`${brand.name} home`}><Wordmark /></Link>
        <nav aria-label="Footer links">
          <Link href="/#features">How it works</Link>
          <Link href="/explore" aria-current={activeHref === "/explore" ? "page" : undefined}>Explorer</Link>
          <Link href="/docs" aria-current={activeHref === "/docs" ? "page" : undefined}>Documentation</Link>
          <Link href="/app">Workspace</Link>
        </nav>
      </div>
    </footer>
  );
}
