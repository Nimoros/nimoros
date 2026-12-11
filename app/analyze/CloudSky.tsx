"use client";

import { useEffect, useRef } from "react";
import { clamp, lerp, observeResize, observeVisibility } from "@/components/flowmead/dom";
import { createCloudRenderer } from "./cloud-renderer";
import { createCloudFallback } from "./cloud-fallback";
import styles from "./analyze.module.css";

export function CloudSky() {
  const gpuRef = useRef<HTMLCanvasElement>(null);
  const fallbackRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const gpuCanvas = gpuRef.current!;
    const fallbackCanvas = fallbackRef.current!;
    const layer = gpuCanvas.parentElement!;
    const scene = gpuCanvas.closest("main")!;
    const events = new AbortController();
    const options = { signal: events.signal, passive: true };
    const motion = matchMedia("(prefers-reduced-motion: reduce)");

    let renderer: ReturnType<typeof createCloudRenderer> = null;
    let canvas = gpuCanvas;
    let visible = false;
    let initialized = false;
    let frame = 0;
    let lastPaint = 0;
    let nextPaint = 0;
    let seconds = 0;
    let pointerInside = false;
    let targetX = .5, targetY = .5, x = .5, y = .5;
    let targetWindX = 0, targetWindY = 0, windX = 0, windY = 0;
    let impulse = 0, strength = 0;

    function paint(now: number) {
      frame = 0;
      if (!renderer || !visible || document.hidden) return;
      if (now >= nextPaint) {
        const dt = lastPaint ? Math.min((now - lastPaint) / 1000, .15) : 0;
        lastPaint = now;
        nextPaint = Math.max(now, nextPaint + 1000 / 24);
        if (!motion.matches) {
          seconds += dt;
          const ease = 1 - Math.exp(-9 * dt);
          x = lerp(x, targetX, ease);
          y = lerp(y, targetY, ease);
          windX = lerp(windX, targetWindX, ease);
          windY = lerp(windY, targetWindY, ease);
          strength = lerp(strength, impulse, ease);
          impulse *= Math.exp(-1.2 * dt);
        }
        renderer.draw(seconds, x, y, windX, windY, motion.matches ? 0 : strength);
        if (!canvas.dataset.ready) canvas.dataset.ready = "true";
      }
      if (!motion.matches) frame = requestAnimationFrame(paint);
    }

    function synchronize() {
      cancelAnimationFrame(frame);
      frame = lastPaint = nextPaint = 0;
      if (renderer && visible && !document.hidden) frame = requestAnimationFrame(paint);
    }

    function resize() {
      const width = layer.clientWidth;
      const height = layer.clientHeight;
      const budget = width <= 700 ? 210000 : 430000;
      const scale = Math.min(1, Math.sqrt(budget / Math.max(1, width * height)));
      const w = Math.max(1, Math.round(width * scale));
      const h = Math.max(1, Math.round(height * scale));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      synchronize();
    }

    function selectRenderer(useGPU: boolean) {
      delete canvas.dataset.ready;
      renderer?.dispose();
      renderer = useGPU ? createCloudRenderer(gpuCanvas) : null;
      canvas = renderer ? gpuCanvas : fallbackCanvas;
      renderer ??= createCloudFallback(fallbackCanvas);
      initialized = true;
      resize();
    }

    function stir(event: PointerEvent) {
      if (!event.isPrimary || motion.matches || !visible) return;
      const bounds = layer.getBoundingClientRect();
      const nextX = clamp((event.clientX - bounds.left) / bounds.width, 0, 1);
      const nextY = clamp(1 - (event.clientY - bounds.top) / bounds.height, 0, 1);
      const dx = (nextX - targetX) * bounds.width / bounds.height;
      const dy = nextY - targetY;
      const distance = Math.hypot(dx, dy);
      const press = event.type === "pointerdown";
      if (!pointerInside || press) {
        x = nextX;
        y = nextY;
        targetWindX = .55;
        targetWindY = .2;
      } else if (distance > .0001) {
        targetWindX = dx / distance;
        targetWindY = dy / distance;
      }
      targetX = nextX;
      targetY = nextY;
      impulse = Math.max(impulse, press ? 1 : Math.min(1, .6 + distance * 3));
      pointerInside = true;
    }

    function leave() { pointerInside = false; }
    scene.addEventListener("pointermove", stir, options);
    scene.addEventListener("pointerdown", stir, options);
    scene.addEventListener("pointerleave", leave, options);
    scene.addEventListener("pointercancel", leave, options);
    gpuCanvas.addEventListener("webglcontextlost", event => {
      event.preventDefault();
      selectRenderer(false);
    }, { signal: events.signal });
    gpuCanvas.addEventListener("webglcontextrestored", () => selectRenderer(true), options);
    observeResize(layer, resize, events.signal);
    observeVisibility(scene, inView => {
      visible = inView;
      if (visible && !initialized) selectRenderer(true);
      else synchronize();
    }, events.signal);
    document.addEventListener("visibilitychange", synchronize, options);
    motion.addEventListener("change", () => {
      leave();
      strength = impulse = 0;
      synchronize();
    }, options);

    return () => {
      events.abort();
      cancelAnimationFrame(frame);
      renderer?.dispose();
      delete canvas.dataset.ready;
    };
  }, []);

  return (
    <div className={styles.clouds} aria-hidden="true">
      <canvas ref={gpuRef} />
      <canvas ref={fallbackRef} />
    </div>
  );
}
