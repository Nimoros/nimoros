"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useEffect, useRef } from "react";
import { BrandMark } from "@/components/BrandMark";
import { brand } from "@/lib/brand";

export function LandingNav() {
  const menu = useRef<HTMLDetailsElement>(null);
  const menuButton = useRef<HTMLElement>(null);
  const closeMenu = () => {
    if (menu.current) menu.current.open = false;
  };

  useEffect(() => {
    function dismissOutside(event: PointerEvent) {
      const disclosure = menu.current;
      if (disclosure?.open && event.target instanceof Node && !disclosure.contains(event.target)) {
        disclosure.open = false;
      }
    }
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, []);

  return (
    <header className="sky-nav">
      <a href="#main-content" className="sky-brand" aria-label={`${brand.name} home`}>
        <BrandMark />
        {brand.name}
      </a>
      <nav className="sky-nav-links" aria-label="Main navigation">
        <a href="#features">How it works</a>
        <Link href="/explore">Explorer</Link>
        <Link href="/docs">Documentation</Link>
      </nav>
      <div className="sky-nav-actions">
        <Link className="sky-workspace-link" href="/app">Workspace</Link>
        <Link className="sky-nav-inspect" href="/analyze">
          Analyze a skill <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
        <details
          className="sky-menu"
          ref={menu}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) closeMenu();
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || !event.currentTarget.open) return;
            closeMenu();
            menuButton.current?.focus();
          }}
        >
          <summary className="sky-menu-button" ref={menuButton} aria-label="Menu">
            <span aria-hidden="true" />
            <span aria-hidden="true" />
          </summary>
          <nav className="sky-menu-items" aria-label="Main navigation">
            <a href="#features" onClick={closeMenu}>How it works</a>
            <Link href="/explore" onClick={closeMenu}>Explorer</Link>
            <Link href="/docs" onClick={closeMenu}>Documentation</Link>
            <Link href="/app" onClick={closeMenu}>Workspace</Link>
            <Link href="/analyze" className="sky-menu-inspect" onClick={closeMenu}>
              Analyze a skill <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </nav>
        </details>
      </div>
    </header>
  );
}
