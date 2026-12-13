"use client";

import Link from "next/link";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Wordmark } from "@/components/BrandMark";
import { brand } from "@/lib/brand";
import { marketReaderReportPath } from "@/lib/samples";
import "./marketing.css";

const docsLinks = [
  ["How it works", "/#features"],
  ["Sample report", marketReaderReportPath],
  ["Explorer", "/explore"],
  ["Documentation", "/docs"],
] as const;

const explorerLinks = [
  ["How it works", "/#features"],
  ["Explorer", "/explore"],
  ["Documentation", "/docs"],
  ["Workspace", "/app"],
] as const;

export function MarketingHeader({ activeHref = "/docs" }: { activeHref?: "/docs" | "/explore" }) {
  const explorer = activeHref === "/explore";
  const links = explorer ? explorerLinks : docsLinks;
  const action = explorer ? ["Analyze a skill", "/analyze"] : ["Workspace", "/app"];
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const compact = window.matchMedia("(max-width: 46rem)");
    function closeOnDesktop() {
      if (!compact.matches && dialog.current?.open) dialog.current.close();
    }
    compact.addEventListener("change", closeOnDesktop);
    return () => compact.removeEventListener("change", closeOnDesktop);
  }, []);

  function openMenu() {
    dialog.current?.showModal();
    setOpen(true);
  }

  function returnFocus() {
    setOpen(false);
    opener.current?.focus({ preventScroll: true });
  }

  return (
    <header className="mk-header">
      <div className="mk-container mk-header-inner">
        <Link className="mk-home-link" href="/" aria-label={`${brand.name} home`}><Wordmark /></Link>
        <nav aria-label="Main navigation" className="mk-desktop-links">
          {links.map(([name, href]) => (
            <Link key={href} href={href} aria-current={href === activeHref ? "page" : undefined}>
              {name}
            </Link>
          ))}
        </nav>
        <Link href={action[1]} className="mk-workspace-link">{action[0]} <ArrowUpRight size={15} aria-hidden="true" /></Link>
        <button className="mk-menu" ref={opener} type="button" aria-label="Open navigation" aria-expanded={open}
          aria-haspopup="dialog" aria-controls="mk-mobile-nav" onClick={openMenu}>
          <Menu size={21} aria-hidden="true" />
        </button>
        <dialog className="mk-nav-dialog" id="mk-mobile-nav" aria-label="Site navigation" ref={dialog} onClose={returnFocus}>
          <div className="mk-dialog-heading">
            <Wordmark />
            <button type="button" aria-label="Close navigation" onClick={() => dialog.current?.close()} autoFocus>
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          <nav aria-label="Mobile navigation">
            {[...links, action].map(([name, href]) => (
              <Link key={href} href={href} aria-current={href === activeHref ? "page" : undefined}
                onClick={() => dialog.current?.close()}>
                {name}<ArrowUpRight size={17} aria-hidden="true" />
              </Link>
            ))}
          </nav>
        </dialog>
      </div>
    </header>
  );
}
