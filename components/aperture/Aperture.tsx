"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createApertureRenderer } from "./aperture-renderer";
import { createApertureFallback } from "./aperture-fallback";
import styles from "./Aperture.module.css";

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
const prefersReducedMotion = () => window.matchMedia(reducedMotionQuery).matches;
const serverPrefersReducedMotion = () => true;

function subscribeToMotionPreference(notify: () => void) {
  const media = window.matchMedia(reducedMotionQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

export function Aperture({ className }: { className?: string }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const webglRef = useRef<HTMLCanvasElement>(null);
  const fallbackRef = useRef<HTMLCanvasElement>(null);
  const playbackRef = useRef<((playing: boolean) => void) | null>(null);
  const reduced = useSyncExternalStore(subscribeToMotionPreference, prefersReducedMotion, serverPrefersReducedMotion);
  const [manualPlayback, setManualPlayback] = useState<boolean | null>(null);
  const playing = manualPlayback ?? !reduced;

  useEffect(() => {
    const stage = stageRef.current!;
    const canvas = webglRef.current!;
    const fallbackCanvas = fallbackRef.current!;
    let gpu: ReturnType<typeof createApertureRenderer> = null;
    let fallback: ReturnType<typeof createApertureFallback> = null;
    let inView = false;
    let requested = false;
    let frame: number | null = null;
    let lastPaint: number | null = null;
    let elapsed = 0;

    function paint() {
      (gpu ?? fallback)?.draw(elapsed);
    }

    function drawFrame(now: number) {
      if (lastPaint === null) lastPaint = now;
      const delta = now - lastPaint;
      if (delta >= 1000 / 30 - 1) {
        elapsed += Math.min(delta, 100) / 1000;
        lastPaint = now;
        paint();
      }
      frame = requestAnimationFrame(drawFrame);
    }

    function updateLoop() {
      if (requested && inView && !document.hidden && (gpu || fallback)) {
        if (frame === null) frame = requestAnimationFrame(drawFrame);
      } else {
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
        lastPaint = null;
      }
    }

    function sizeCanvas() {
      const activeCanvas = gpu ? canvas : fallbackCanvas;
      const { width, height } = stage.getBoundingClientRect();
      if (!width || !height) return;
      const scale = Math.min(window.devicePixelRatio || 1, 1.75, 1200 / Math.max(width, height));
      const pixelsWide = Math.max(1, Math.round(width * scale));
      const pixelsHigh = Math.max(1, Math.round(height * scale));
      if (activeCanvas.width !== pixelsWide) activeCanvas.width = pixelsWide;
      if (activeCanvas.height !== pixelsHigh) activeCanvas.height = pixelsHigh;
      paint();
    }

    function selectSurface() {
      if (!gpu && !fallback) fallback = createApertureFallback(fallbackCanvas);
      stage.dataset.surface = gpu ? "webgl" : fallback ? "canvas" : "unavailable";
      sizeCanvas();
      updateLoop();
    }

    function startWebGL() {
      gpu = createApertureRenderer(canvas);
      selectSurface();
    }

    function onContextLost(event: Event) {
      event.preventDefault();
      gpu = null;
      selectSurface();
    }

    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", startWebGL);
    startWebGL();
    const resize = new ResizeObserver(sizeCanvas);
    resize.observe(stage);
    const visibility = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      updateLoop();
    });
    visibility.observe(stage);
    document.addEventListener("visibilitychange", updateLoop);
    playbackRef.current = next => {
      requested = next;
      updateLoop();
    };

    return () => {
      playbackRef.current = null;
      if (frame !== null) cancelAnimationFrame(frame);
      visibility.disconnect();
      resize.disconnect();
      document.removeEventListener("visibilitychange", updateLoop);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", startWebGL);
      gpu?.dispose();
    };
  }, []);

  useEffect(() => { playbackRef.current?.(playing); }, [playing]);

  const label = playing ? "Pause animation" : "Play animation";
  return (
    <div className={`${styles.aperture} ${className ?? ""}`} data-aperture="" role="group" aria-label="Aperture animation">
      <div ref={stageRef} className={styles.stage} aria-hidden="true">
        <canvas className={styles.webgl} ref={webglRef} />
        <canvas className={styles.fallback} ref={fallbackRef} />
      </div>
      <button type="button" className={styles.playback} onClick={() => setManualPlayback(!playing)} aria-label={label} title={label}>
        {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
      </button>
    </div>
  );
}
