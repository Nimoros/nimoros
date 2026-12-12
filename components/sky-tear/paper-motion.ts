import { clamp, lerp, observeResize, observeVisibility, type Point } from "../flowmead/dom";
import { createPaperRenderer, loadPaperImages, tearLimit, type PaperScene } from "./paper-renderer";

type Tear = Point & { radius: number; started: number; duration: number };
const tearSpacing = .055;

function smoothstep(value: number) {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

export function mountPaper(
  section: HTMLElement,
  canvas: HTMLCanvasElement,
  scene: PaperScene,
  signal: AbortSignal,
) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const tears: Tear[] = [];
  const packedTears = new Float32Array(tearLimit * 3);
  const pointer = { x: 0, y: 0, inside: false };
  const target = { x: 0, y: 0 };
  const parallax = { x: 0, y: 0 };
  let lastTear: Point | null = null;
  let visible = false;
  let renderer: ReturnType<typeof createPaperRenderer> | null = null;
  let images: ReturnType<typeof loadPaperImages> | undefined;
  let initialized = false;
  let frame: number | null = null;
  let previousTime: number | undefined;
  let elapsed = 0;
  let paused = false;

  function addTear(point: Point, radius: number, duration: number) {
    if (tears.length >= tearLimit) tears.shift();
    tears.push({ ...point, radius, duration, started: elapsed });
  }

  function packTears() {
    for (let index = tears.length - 1; index >= 0; index--) {
      if (elapsed - tears[index].started >= tears[index].duration) tears.splice(index, 1);
    }
    packedTears.fill(0);
    tears.forEach((tear, index) => {
      const age = (elapsed - tear.started) / tear.duration;
      const grow = smoothstep(age / .07);
      const heal = 1 - smoothstep((age - .07) / .93);
      const offset = index * 3;
      packedTears[offset] = tear.x;
      packedTears[offset + 1] = tear.y;
      packedTears[offset + 2] = tear.radius * grow * heal;
    });
  }

  function draw(now: number) {
    frame = null;
    if (!renderer || !visible || document.hidden) return;

    const still = motion.matches;
    if (!still && !paused) {
      const delta = now - (previousTime ?? now);
      // Spend fewer frames on ambient drift than on the opening and pointer input.
      const fps = pointer.inside || elapsed < 1850 ? 60 : 30;
      if (previousTime !== undefined && delta < 1000 / fps - 1) {
        synchronize();
        return;
      }
      elapsed += Math.min(delta, 100);
      previousTime = now;
      const ease = 1 - Math.exp(-delta / 170);
      parallax.x = lerp(parallax.x, target.x, ease);
      parallax.y = lerp(parallax.y, target.y, ease);
      packTears();
    }
    const progress = clamp((elapsed - 350) / 1500, 0, 1);
    const opening = 1 - (1 - progress) ** 4 + .047 * Math.sin(Math.PI * progress) ** 3;
    renderer.draw({
      open: still || paused ? 1 : opening,
      time: still ? 0 : elapsed / 1000,
      parallaxX: still ? 0 : parallax.x,
      parallaxY: still ? 0 : parallax.y,
      cursorX: pointer.x,
      cursorY: pointer.y,
      cursorRadius: !still && pointer.inside ? .075 : 0,
      tears: packedTears,
    });
    if (section.dataset.paper !== "ready") section.dataset.paper = "ready";
    if (!still && !paused) synchronize();
  }

  function synchronize() {
    if (renderer && visible && !document.hidden) {
      frame ??= requestAnimationFrame(draw);
    } else {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      previousTime = undefined;
    }
  }

  function fitCanvas() {
    if (!renderer) return;
    const pixels = Math.max(1, canvas.clientWidth * canvas.clientHeight);
    const ratio = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(900000 / pixels));
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    renderer.resize(width, height);
    synchronize();
  }

  async function initialize() {
    initialized = true;
    const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, powerPreference: "low-power" });
    if (!gl) {
      section.dataset.paper = "fallback";
      return;
    }
    try {
      images ??= loadPaperImages(scene);
      const loaded = await images;
      if (signal.aborted || gl.isContextLost()) return;
      renderer = createPaperRenderer(gl, scene, loaded);
      fitCanvas();
    } catch {
      if (!signal.aborted) section.dataset.paper = "fallback";
    }
  }

  function canvasPoint(event: MouseEvent) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left - rect.width / 2) / rect.height,
      y: .5 - (event.clientY - rect.top) / rect.height,
      aspect: rect.width / rect.height,
    };
  }

  function leave() {
    pointer.inside = false;
    target.x = 0;
    target.y = 0;
    lastTear = null;
  }

  function move(event: PointerEvent) {
    if (motion.matches || paused || !event.isPrimary) return;
    const { x, y, aspect } = canvasPoint(event);
    if (Math.abs(x) > aspect / 2 || Math.abs(y) > .5) {
      leave();
      return;
    }
    pointer.x = x;
    pointer.y = y;
    pointer.inside = true;
    target.x = clamp(x * 2 / aspect, -1, 1);
    target.y = clamp(y * 2, -1, 1);
    section.dataset.hintDismissed = "";

    const duration = scene === "night" ? 3600 : 2800;
    if (lastTear === null) {
      lastTear = { x, y };
      addTear(lastTear, .1, duration);
      return;
    }
    const dx = x - lastTear.x;
    const dy = y - lastTear.y;
    const distance = Math.hypot(dx, dy);
    const steps = Math.floor(distance / tearSpacing);
    if (steps === 0) return;
    for (let step = Math.max(1, steps - tearLimit + 1); step <= steps; step++) {
      const part = step * tearSpacing / distance;
      addTear({ x: lastTear.x + dx * part, y: lastTear.y + dy * part }, .085 + Math.random() * .03, duration);
    }
    const part = steps * tearSpacing / distance;
    lastTear = { x: lastTear.x + dx * part, y: lastTear.y + dy * part };
  }

  section.dataset.observed = "";
  observeVisibility(section, (isVisible) => {
    visible = isVisible;
    section.dataset.visible = String(isVisible);
    if (visible) {
      section.dataset.entered = "";
      if (!initialized) void initialize();
    } else {
      leave();
    }
    synchronize();
  }, signal);
  observeResize(section, fitCanvas, signal);
  window.addEventListener("resize", fitCanvas, { signal });
  document.addEventListener("visibilitychange", synchronize, { signal });
  motion.addEventListener("change", () => {
    leave();
    tears.length = 0;
    packedTears.fill(0);
    previousTime = undefined;
    elapsed = Math.max(elapsed, 1850);
    synchronize();
  }, { signal });
  canvas.addEventListener("pointermove", move, { signal });
  canvas.addEventListener("pointerleave", leave, { signal });
  canvas.addEventListener("pointercancel", leave, { signal });
  canvas.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch") move(event);
  }, { signal });
  canvas.addEventListener("pointerup", (event) => {
    if (event.pointerType === "touch") leave();
  }, { signal });
  canvas.addEventListener("click", (event) => {
    if (motion.matches || paused) return;
    const { x, y } = canvasPoint(event);
    addTear({ x, y }, .17, scene === "night" ? 3600 : 4200);
  }, { signal });
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    renderer = null;
    section.dataset.paper = "fallback";
    synchronize();
  }, { signal });
  canvas.addEventListener("webglcontextrestored", () => void initialize(), { signal });
  signal.addEventListener("abort", () => {
    renderer?.dispose();
    renderer = null;
    synchronize();
    delete section.dataset.paper;
    delete section.dataset.entered;
    delete section.dataset.observed;
    delete section.dataset.visible;
    delete section.dataset.hintDismissed;
  }, { once: true });

  return (pause: boolean) => {
    paused = pause;
    leave();
    previousTime = undefined;
    elapsed = Math.max(elapsed, 1850);
    synchronize();
  };
}
