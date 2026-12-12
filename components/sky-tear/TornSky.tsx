"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { OrbitingCircles } from "@/components/magicui/landing-effects";
import { mountPaper } from "./paper-motion";
import type { PaperScene } from "./paper-renderer";

export function TornSky({ scene, children }: { scene: PaperScene; children?: ReactNode }) {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const playback = useRef<ReturnType<typeof mountPaper>>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!section.current || !canvas.current) return;
    const effects = new AbortController();
    playback.current = mountPaper(section.current, canvas.current, scene, effects.signal);
    return () => effects.abort();
  }, [scene]);

  return (
    <section
      className={`sky-surface sky-${scene}`}
      ref={section}
      data-paused={paused || undefined}
      aria-labelledby={scene === "night" ? "sky-night-title" : undefined}
    >
      <canvas ref={canvas} className="sky-canvas" aria-hidden="true" />
      {children}
      {scene === "hero" && (
        <>
          <div className="sky-cutout" aria-hidden="true" />
          <div className="sky-hero-overlay" aria-hidden="true">
            <div className="sky-hero-rings" />
            <OrbitingCircles duration={11} />
          </div>
          <div className="sky-orbit" aria-hidden="true" />
          <span className="sky-tear-hint" aria-hidden="true">
            <span className="sky-hint-pointer">Move to tear the sky</span>
            <span className="sky-hint-touch">Touch to tear the sky</span>
          </span>
          <button
            className="sky-playback"
            type="button"
            aria-label={paused ? "Play sky animation" : "Pause sky animation"}
            onClick={() => {
              playback.current?.(!paused);
              setPaused(!paused);
            }}
          >
            {paused ? <Play size={15} /> : <Pause size={15} />}
          </button>
        </>
      )}
    </section>
  );
}
