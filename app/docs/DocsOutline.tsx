"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Section = readonly [id: string, label: string];

export function DocsOutline({ sections }: { sections: readonly Section[] }) {
  const [current, setCurrent] = useState(sections[0][0]);
  const mobile = useRef<HTMLDetailsElement>(null);
  const currentLabel = sections.find(([id]) => id === current)?.[1];

  useEffect(() => {
    const targets = sections
      .map(([id]) => document.getElementById(id))
      .filter((section): section is HTMLElement => section !== null);
    let frame = 0;

    function updateCurrent() {
      frame = 0;
      const viewportTop = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) + 1;
      let section = targets.at(0);
      for (const candidate of targets) {
        if (candidate.getBoundingClientRect().top > viewportTop) break;
        section = candidate;
      }
      const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      if (atBottom) section = targets.at(-1);
      if (section) setCurrent(section.id);
    }

    function scheduleUpdate() {
      if (!frame) frame = requestAnimationFrame(updateCurrent);
    }

    function closeOutside(event: PointerEvent) {
      if (mobile.current?.open && event.target instanceof Node && !mobile.current.contains(event.target)) {
        mobile.current.open = false;
      }
    }

    scheduleUpdate();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);
    window.addEventListener("hashchange", scheduleUpdate);
    document.addEventListener("pointerdown", closeOutside);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("hashchange", scheduleUpdate);
      document.removeEventListener("pointerdown", closeOutside);
    };
  }, [sections]);

  const links = sections.map(([id, label]) => (
    <li key={id}>
      <a
        href={`#${id}`}
        aria-current={current === id ? "location" : undefined}
        onClick={() => {
          if (mobile.current?.open) mobile.current.open = false;
        }}
      >
        {label}
      </a>
    </li>
  ));

  return (
    <aside className="doc-sidebar">
      <nav className="doc-outline-desktop" aria-label="On this page">
        <h2>On this page</h2>
        <ul className="doc-outline-links">{links}</ul>
      </nav>
      <details className="doc-outline-mobile" ref={mobile}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }}
        onKeyDown={event => {
          if (event.key === "Escape" && event.currentTarget.open) {
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus({ preventScroll: true });
          }
        }}
        onToggle={event => {
          const menu = event.currentTarget;
          if (!menu.open) return;
          const nav = menu.querySelector("nav");
          if (!nav) return;
          const overflow = nav.getBoundingClientRect().bottom + 8 - window.innerHeight;
          if (overflow > 0) window.scrollBy(0, overflow);
        }}
      >
        <summary>On this page <span className="doc-outline-current">{currentLabel}</span><ChevronDown size={16} aria-hidden="true" /></summary>
        <nav aria-label="On this page">
          <ul className="doc-outline-links">{links}</ul>
        </nav>
      </details>
    </aside>
  );
}
