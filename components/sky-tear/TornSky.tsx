"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { OrbitingCircles } from "@/components/magicui/landing-effects";
import { mountPaper } from "./paper-motion";
import type { PaperScene } from "./paper-renderer";

export function TornSky({ scene, children }: { scene: PaperScene; children?: ReactNode }) {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!section.current || !canvas.current) return;
    const effects = new AbortController();
    mountPaper(section.current, canvas.current, scene, effects.signal);
    return () => effects.abort();
  }, [scene]);

  return (
    <section
      className={`sky-surface sky-${scene}`}
      ref={section}
      aria-hidden={scene === "hero" || undefined}
      aria-labelledby={scene === "night" ? "sky-night-title" : undefined}
    >
      <canvas ref={canvas} className="sky-canvas" aria-hidden="true" />
      {children}
      {scene === "hero" && (
        <>
          <div className="sky-hero-overlay">
            <div className="sky-hero-rings" />
            <OrbitingCircles duration={16} />
          </div>
          <span className="sky-tear-hint">
            <span className="sky-hint-pointer">Move to tear the sky</span>
            <span className="sky-hint-touch">Touch to tear the sky</span>
          </span>
        </>
      )}
    </section>
  );
}
