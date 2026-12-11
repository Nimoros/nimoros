import { clamp, find, lerp, observeResize, observeVisibility, remSize, type Point } from "./dom";
import { mountHero } from "./wind";

const directions: Partial<Record<string, [number, number]>> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

type WorkflowNode = Point & {
  element: HTMLButtonElement;
  position: Point | null;
  width: number;
  height: number;
  referenceWidth: number;
  referenceHeight: number;
};

function mountWorkflow(hero: HTMLElement, signal: AbortSignal) {
  const viewport = find(hero, ".workflow-viewport");
  const plane = find(hero, ".workflow-plane");
  const area = find(hero, ".work-area");
  const nodes: WorkflowNode[] = Array.from(plane.querySelectorAll<HTMLButtonElement>(".workflow-node"), (element) => ({
    element, position: null, x: 0, y: 0, width: 0, height: 0, referenceWidth: 1, referenceHeight: 1,
  }));
  const connectors = plane.querySelectorAll<SVGPathElement>(".connections path");
  const zoomLabel = find<HTMLOutputElement>(area, ".zoom output");
  const zoomOut = find<HTMLButtonElement>(area, ".zoom-out");
  const zoomIn = find<HTMLButtonElement>(area, ".zoom-in");
  const redo = find<HTMLButtonElement>(area, ".redo");
  const hint = find(area, ".drag-hint");
  const saveStatus = find(area, ".save-status");
  const statusText = find(saveStatus, "span");
  const publish = find<HTMLButtonElement>(area, ".publish");
  let zoom = 80;
  let savedLayout: { zoom: number; positions: (Point | null)[] } | null = null;
  let planeWidth = 0;
  let planeHeight = 0;
  let saveTimer: number | undefined;
  let drag: { node: WorkflowNode; id: number; offsetX: number; offsetY: number; moved: boolean } | null = null;

  function drawConnectors() {
    const [trigger, ...targets] = nodes;
    const fromX = trigger.x + trigger.width;
    const fromY = trigger.y + trigger.height / 2;
    targets.forEach((target, index) => {
      const toY = target.y + target.height / 2;
      const bend = Math.max(23, Math.abs(target.x - fromX) * .52);
      connectors[index].setAttribute("d", `M${fromX} ${fromY} C${fromX + bend} ${fromY}, ${target.x - bend} ${toY}, ${target.x} ${toY}`);
    });
  }

  function place(node: WorkflowNode, x: number, y: number) {
    node.x = clamp(x, 0, Math.max(0, planeWidth - node.width));
    node.y = clamp(y, 0, Math.max(0, planeHeight - node.height));
    node.element.style.left = `${node.x}px`;
    node.element.style.top = `${node.y}px`;
  }

  function layout() {
    const scale = zoom / 100;
    planeWidth = viewport.clientWidth / scale;
    planeHeight = viewport.clientHeight / scale;
    plane.style.width = `${planeWidth}px`;
    plane.style.height = `${planeHeight}px`;
    plane.style.setProperty("--zoom", String(scale));
    viewport.style.setProperty("--grid-size", `${1.9 * zoom / 80}rem`);
    zoomLabel.value = `${zoom}%`;
    zoomOut.disabled = zoom === 60;
    zoomIn.disabled = zoom === 110;

    const root = remSize();
    for (const node of nodes) {
      const style = getComputedStyle(node.element);
      node.width = node.element.offsetWidth;
      node.height = node.element.offsetHeight;
      node.referenceWidth = Math.max(1, viewport.clientWidth / .8 - node.width);
      node.referenceHeight = Math.max(1, viewport.clientHeight / .8 - node.height);
      const x = node.referenceWidth * (node.position?.x ?? parseFloat(style.getPropertyValue("--rest-x")));
      const y = node.position ? node.referenceHeight * node.position.y : root * parseFloat(style.getPropertyValue("--rest-y"));
      place(node, x, y);
    }
    drawConnectors();
  }

  function finishSaving() {
    saveStatus.classList.remove("is-saving");
    statusText.textContent = "Saved just now";
  }

  function save() {
    clearTimeout(saveTimer);
    saveStatus.classList.add("is-saving");
    statusText.textContent = "Saving…";
    saveTimer = window.setTimeout(finishSaving, 680);
  }

  function moveNode(node: WorkflowNode, x: number, y: number) {
    place(node, x, y);
    node.position = { x: node.x / node.referenceWidth, y: node.y / node.referenceHeight };
    hint.classList.add("is-dismissed");
    savedLayout = null;
    redo.disabled = true;
    drawConnectors();
  }

  function cursorOnPlane(event: PointerEvent) {
    const bounds = viewport.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * planeWidth / bounds.width,
      y: (event.clientY - bounds.top) * planeHeight / bounds.height,
    };
  }

  for (const node of nodes) {
    node.element.addEventListener("pointerdown", (event) => {
      if (drag || event.button !== 0) return;
      const point = cursorOnPlane(event);
      drag = { node, id: event.pointerId, offsetX: point.x - node.x, offsetY: point.y - node.y, moved: false };
      node.element.setPointerCapture(event.pointerId);
      node.element.classList.add("is-dragging");
      hero.classList.add("is-dragging-step");
    }, { signal });
    node.element.addEventListener("pointermove", (event) => {
      if (drag?.id !== event.pointerId) return;
      const point = cursorOnPlane(event);
      const x = point.x - drag.offsetX;
      const y = point.y - drag.offsetY;
      if (!drag.moved && Math.hypot(x - node.x, y - node.y) < 2) return;
      drag.moved = true;
      moveNode(node, x, y);
    }, { signal });

    const finishDrag = (event: PointerEvent) => {
      if (drag?.id !== event.pointerId) return;
      const moved = drag.moved;
      drag = null;
      node.element.classList.remove("is-dragging");
      hero.classList.remove("is-dragging-step");
      if (moved) save();
    };
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
      node.element.addEventListener(event, finishDrag, { signal });
    }

    node.element.addEventListener("keydown", (event) => {
      const direction = directions[event.key];
      if (!direction) return;
      event.preventDefault();
      const distance = remSize() * (event.shiftKey ? 2 : .65);
      moveNode(node, node.x + direction[0] * distance, node.y + direction[1] * distance);
      save();
    }, { signal });
  }

  function adjustZoom(delta: number) {
    zoom = clamp(zoom + delta, 60, 110);
    savedLayout = null;
    redo.disabled = true;
    layout();
  }

  function setPublished(published: boolean) {
    publish.setAttribute("aria-pressed", String(published));
    publish.textContent = published ? "Published ✓" : "Publish";
  }

  zoomOut.addEventListener("click", () => adjustZoom(-10), { signal });
  zoomIn.addEventListener("click", () => adjustZoom(10), { signal });
  find(area, ".undo").addEventListener("click", () => {
    if (zoom === 80 && nodes.every((node) => node.position === null)) return;
    savedLayout = { zoom, positions: nodes.map((node) => node.position) };
    zoom = 80;
    for (const node of nodes) node.position = null;
    redo.disabled = false;
    layout();
    save();
  }, { signal });
  redo.addEventListener("click", () => {
    if (!savedLayout) return;
    zoom = savedLayout.zoom;
    const { positions } = savedLayout;
    nodes.forEach((node, index) => { node.position = positions[index]; });
    savedLayout = null;
    redo.disabled = true;
    layout();
    save();
  }, { signal });
  find(area, ".save-draft").addEventListener("click", save, { signal });
  publish.addEventListener("click", () => setPublished(publish.getAttribute("aria-pressed") !== "true"), { signal });
  signal.addEventListener("abort", () => {
    clearTimeout(saveTimer);
    finishSaving();
    hint.classList.remove("is-dismissed");
    redo.disabled = true;
    setPublished(false);
    if (!drag) return;
    const { element } = drag.node;
    if (element.hasPointerCapture(drag.id)) element.releasePointerCapture(drag.id);
    element.classList.remove("is-dragging");
    hero.classList.remove("is-dragging-step");
  }, { once: true });

  observeResize(viewport, layout, signal);
  layout();
}

function mountCards(root: HTMLElement, reducedMotion: MediaQueryList, signal: AbortSignal) {
  const cards = root.querySelectorAll<HTMLElement>(".use-card");
  const reveal = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.remove("is-waiting");
      reveal.unobserve(entry.target);
    }
  }, { threshold: .12 });

  for (const card of cards) {
    if (card.getBoundingClientRect().top >= innerHeight) card.classList.add("is-waiting");
    reveal.observe(card);
    card.addEventListener("focusin", () => card.classList.remove("is-waiting"), { signal });
    card.addEventListener("pointermove", (event) => {
      if (reducedMotion.matches) return;
      const bounds = card.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / bounds.width * 2 - 1;
      const y = (event.clientY - bounds.top) / bounds.height * 2 - 1;
      const magnitude = Math.max(1, Math.hypot(x, y));
      card.style.setProperty("--grass-x", `${-1.6 * x / magnitude}rem`);
      card.style.setProperty("--grass-y", `${-1.6 * y / magnitude}rem`);
    }, { signal });
    const resetGrass = () => {
      card.style.removeProperty("--grass-x");
      card.style.removeProperty("--grass-y");
    };
    card.addEventListener("pointerleave", resetGrass, { signal });
    reducedMotion.addEventListener("change", resetGrass, { signal });
    signal.addEventListener("abort", () => {
      resetGrass();
      card.classList.remove("is-waiting");
    }, { once: true });
  }
  signal.addEventListener("abort", () => reveal.disconnect(), { once: true });
}

type Disc = Point & {
  element: HTMLButtonElement;
  radius: number;
  homeX: number;
  homeY: number;
  previousX: number;
  previousY: number;
  vx: number;
  vy: number;
};

type Grab = Point & {
  disc: Disc;
  id: number;
  offsetX: number;
  offsetY: number;
  vx: number;
  vy: number;
  lastMove: number;
};

function mountOperations(card: HTMLElement, reducedMotion: MediaQueryList, signal: AbortSignal) {
  const scene = find(card, ".operations-scene");
  const rod = find(scene, ".ops-rod");
  const discs: Disc[] = Array.from(scene.querySelectorAll<HTMLButtonElement>(".ops-disc"), (element) => ({
    element, x: 0, y: 0, radius: 0, homeX: 0, homeY: 0, previousX: 0, previousY: 0, vx: 0, vy: 0,
  }));
  let length = 0;
  let root = 10;
  let width = 0;
  let height = 0;
  let pointer: Point | null = null;
  let grab: Grab | null = null;
  let frame: number | null = null;
  let previousTime = 0;

  function render() {
    const [first, second] = discs;
    for (const { element, x, y } of discs) {
      element.style.left = `${x}px`;
      element.style.top = `${y}px`;
    }
    rod.style.left = `${first.x}px`;
    rod.style.top = `${first.y}px`;
    rod.style.transform = `translateY(-50%) rotate(${Math.atan2(second.y - first.y, second.x - first.x)}rad)`;
  }

  function layout() {
    root = remSize();
    length = 12.3 * root;
    width = scene.clientWidth;
    height = scene.clientHeight;
    discs.forEach((disc, index) => {
      const side = index === 0 ? -.5 : .5;
      disc.radius = disc.element.offsetWidth / 2;
      disc.homeX = width * .5 + side * length * Math.cos(.62);
      disc.homeY = height * .55 + side * length * Math.sin(.62);
      disc.x = disc.homeX;
      disc.y = disc.homeY;
      disc.vx = 0;
      disc.vy = 0;
    });
    render();
  }

  function keepBarRigid() {
    const [first, second] = discs;
    let x = second.x - first.x;
    let y = second.y - first.y;
    let distance = Math.hypot(x, y);
    if (distance < .001) {
      x = 1;
      y = 0;
      distance = 1;
    }
    const correction = (distance - length) / distance;
    const firstShare = grab ? Number(grab.disc === second) : .5;
    first.x += x * correction * firstShare;
    first.y += y * correction * firstShare;
    second.x -= x * correction * (1 - firstShare);
    second.y -= y * correction * (1 - firstShare);

    const left = Math.min(first.x - first.radius, second.x - second.radius);
    const right = Math.max(first.x + first.radius, second.x + second.radius);
    const top = Math.min(first.y - first.radius, second.y - second.radius);
    const bottom = Math.max(first.y + first.radius, second.y + second.radius);
    const shiftX = clamp(0, root * .4 - left, width - root * .4 - right);
    const shiftY = clamp(0, root * .4 - top, height - root * .4 - bottom);
    for (const disc of discs) {
      disc.x += shiftX;
      disc.y += shiftY;
    }
  }

  function animate(time: number) {
    const dt = previousTime ? clamp((time - previousTime) / (1000 / 60), .25, 1.6) : 1;
    previousTime = time;
    const motionAllowed = !reducedMotion.matches;
    const damping = Math.pow(.86, dt);

    for (const disc of discs) {
      disc.previousX = disc.x;
      disc.previousY = disc.y;
      if (grab?.disc === disc) {
        disc.x = grab.x;
        disc.y = grab.y;
        continue;
      }
      if (!motionAllowed && !grab) {
        disc.x = disc.homeX;
        disc.y = disc.homeY;
        continue;
      }
      let pullX = (disc.homeX - disc.x) * .028;
      let pullY = (disc.homeY - disc.y) * .028;
      if (pointer && !grab && motionAllowed) {
        const dx = pointer.x - disc.x;
        const dy = pointer.y - disc.y;
        const pull = Math.max(0, 1 - Math.hypot(dx, dy) / (20 * root)) * .043;
        pullX += dx * pull;
        pullY += dy * pull;
      }
      disc.x += (disc.vx + pullX * dt) * damping * dt;
      disc.y += (disc.vy + pullY * dt) * damping * dt;
    }
    keepBarRigid();

    for (const disc of discs) {
      disc.vx = clamp((disc.x - disc.previousX) / dt, -1.65 * root, 1.65 * root);
      disc.vy = clamp((disc.y - disc.previousY) / dt, -1.65 * root, 1.65 * root);
    }
    render();
    frame = requestAnimationFrame(animate);
  }

  function stopAnimation() {
    if (frame === null) return;
    cancelAnimationFrame(frame);
    frame = null;
    previousTime = 0;
  }

  function pointerInScene(event: PointerEvent) {
    const bounds = scene.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  for (const disc of discs) {
    disc.element.addEventListener("pointerdown", (event) => {
      if (grab || event.button !== 0) return;
      const point = pointerInScene(event);
      grab = {
        disc, id: event.pointerId, x: disc.x, y: disc.y,
        offsetX: point.x - disc.x, offsetY: point.y - disc.y,
        vx: 0, vy: 0, lastMove: performance.now(),
      };
      disc.element.setPointerCapture(event.pointerId);
    }, { signal });
    disc.element.addEventListener("keydown", (event) => {
      const direction = directions[event.key];
      if (!direction) return;
      event.preventDefault();
      disc.vx += direction[0] * root * .72;
      disc.vy += direction[1] * root * .72;
    }, { signal });
    const release = (event: PointerEvent) => {
      if (grab?.id !== event.pointerId) return;
      if (event.type === "pointerup") {
        disc.x = grab.x;
        disc.y = grab.y;
        keepBarRigid();
        const momentum = clamp(1 - (performance.now() - grab.lastMove) / 110, 0, 1);
        disc.vx = clamp(grab.vx * momentum, -1.65 * root, 1.65 * root);
        disc.vy = clamp(grab.vy * momentum, -1.65 * root, 1.65 * root);
        render();
      }
      grab = null;
    };
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
      disc.element.addEventListener(event, release, { signal });
    }
  }

  card.addEventListener("pointermove", (event) => {
    pointer = pointerInScene(event);
    if (grab?.id !== event.pointerId) return;
    const x = pointer.x - grab.offsetX;
    const y = pointer.y - grab.offsetY;
    const now = performance.now();
    const dt = clamp((now - grab.lastMove) / (1000 / 60), .35, 3);
    grab.vx = lerp(grab.vx, (x - grab.x) / dt, .7);
    grab.vy = lerp(grab.vy, (y - grab.y) / dt, .7);
    grab.x = x;
    grab.y = y;
    grab.lastMove = now;
  }, { signal });
  card.addEventListener("pointerleave", () => { pointer = null; }, { signal });

  observeResize(scene, layout, signal);
  observeVisibility(card, (visible) => {
    if (visible && frame === null) frame = requestAnimationFrame(animate);
    if (!visible) stopAnimation();
  }, signal);
  signal.addEventListener("abort", () => {
    stopAnimation();
    if (grab?.disc.element.hasPointerCapture(grab.id)) grab.disc.element.releasePointerCapture(grab.id);
  }, { once: true });
  layout();
}

function mountFinance(card: HTMLElement, reducedMotion: MediaQueryList, signal: AbortSignal) {
  const steps = Array.from(card.querySelectorAll<HTMLElement>(".finance-step"));
  const sparks = Array.from(card.querySelectorAll<HTMLElement>(".finance-spark"));
  const cursor = find(card, ".finance-pointer");
  const comment = find(cursor, ".pointer-comment");
  let target: Point;
  let current: Point | null = null;
  let frame: number | null = null;
  let activeStep = -1;
  let idleTimer: number | undefined;
  let idleLine = 0;

  function animateCursor() {
    if (!current) return;
    const ease = reducedMotion.matches ? 1 : .17;
    current.x = lerp(current.x, target.x, ease);
    current.y = lerp(current.y, target.y, ease);
    cursor.style.setProperty("--pointer-x", `${current.x}px`);
    cursor.style.setProperty("--pointer-y", `${current.y}px`);
    frame = Math.hypot(current.x - target.x, current.y - target.y) > .25 ? requestAnimationFrame(animateCursor) : null;
  }

  function aimCursor(x: number, y: number) {
    const root = remSize();
    target = {
      x: clamp(x, root * .55, card.clientWidth - cursor.offsetWidth - root * .55),
      y: clamp(y, root * .55, card.clientHeight - cursor.offsetHeight - root * .55),
    };
    if (!current) current = { ...target };
    if (frame === null) frame = requestAnimationFrame(animateCursor);
  }

  function pulse(line: number, reverse = false) {
    if (reducedMotion.matches) return;
    const spark = sparks[line];
    const width = spark.parentElement?.clientWidth ?? 0;
    const start = -spark.offsetWidth;
    for (const animation of spark.getAnimations()) animation.cancel();
    spark.animate([
      { transform: `translateX(${reverse ? width : start}px)`, opacity: 0 },
      { opacity: 1, offset: .23 },
      { opacity: 1, offset: .77 },
      { transform: `translateX(${reverse ? start : width}px)`, opacity: 0 },
    ], { duration: 670, easing: "ease-in-out" });
  }

  function highlightStep(index: number) {
    if (activeStep === index) return;
    activeStep = index;
    if (index === -1) return;
    if (index > 0) pulse(index - 1);
    if (index < steps.length - 1) pulse(index, true);
  }

  function restCursor() {
    activeStep = -1;
    comment.textContent = steps[1].dataset.comment ?? "";
    const bounds = card.getBoundingClientRect();
    const step = steps[1].getBoundingClientRect();
    aimCursor(step.left - bounds.left + step.width * .72, step.bottom - bounds.top + .25 * remSize());
  }

  card.addEventListener("pointermove", (event) => {
    const bounds = card.getBoundingClientRect();
    let nearest = 0;
    let distance = Infinity;
    steps.forEach((step, index) => {
      const rect = step.getBoundingClientRect();
      const offset = Math.abs(event.clientX - rect.left - rect.width / 2);
      if (offset < distance) {
        nearest = index;
        distance = offset;
      }
    });
    const hoveredStep = event.target instanceof Element ? event.target.closest<HTMLElement>(".finance-step") : null;
    const hovered = hoveredStep ? steps.indexOf(hoveredStep) : -1;
    comment.textContent = steps[hovered === -1 ? nearest : hovered].dataset.comment ?? "";
    highlightStep(hovered);
    aimCursor(event.clientX - bounds.left, event.clientY - bounds.top);
  }, { signal });
  card.addEventListener("pointerleave", restCursor, { signal });
  card.addEventListener("focusout", restCursor, { signal });
  steps.forEach((step, index) => {
    step.addEventListener("focus", () => {
      const bounds = card.getBoundingClientRect();
      const rect = step.getBoundingClientRect();
      comment.textContent = step.dataset.comment ?? "";
      highlightStep(index);
      aimCursor(rect.left - bounds.left + rect.width * .72, rect.bottom - bounds.top);
    }, { signal });
  });

  observeVisibility(card, (visible) => {
    clearInterval(idleTimer);
    if (!visible) return;
    idleTimer = window.setInterval(() => {
      if (activeStep !== -1 || document.hidden) return;
      pulse(idleLine);
      idleLine = (idleLine + 1) % sparks.length;
    }, 1400);
  }, signal);
  observeResize(card, restCursor, signal);
  signal.addEventListener("abort", () => {
    clearInterval(idleTimer);
    if (frame !== null) cancelAnimationFrame(frame);
    for (const spark of sparks) {
      for (const animation of spark.getAnimations()) animation.cancel();
    }
  }, { once: true });
  restCursor();
}

function mountChart(card: HTMLElement, reducedMotion: MediaQueryList, signal: AbortSignal) {
  const plot = find(card, ".chart-plot");
  const path = find<SVGPathElement>(plot, ".curve");
  const tooltip = find(plot, ".chart-tooltip");
  const conversion = find(card, "#conversion");
  const pathLength = path.getTotalLength();
  const start = path.getPointAtLength(0).x;
  const end = path.getPointAtLength(pathLength).x;
  const viewBox = find<SVGSVGElement>(plot, "svg").viewBox.baseVal;
  const rest = .52;
  let target = rest;
  let position = rest;
  let frame: number | null = null;

  find<SVGPathElement>(plot, "#curve-fill").setAttribute("d", `${path.getAttribute("d")}V210H${start}Z`);

  function pointOnCurve(fraction: number) {
    const x = lerp(start, end, fraction);
    let low = 0;
    let high = pathLength;
    for (let i = 0; i < 14; i++) {
      const mid = (low + high) / 2;
      if (path.getPointAtLength(mid).x < x) low = mid;
      else high = mid;
    }
    return path.getPointAtLength((low + high) / 2);
  }

  function interpolate(min: number, middle: number, max: number) {
    if (position <= rest) return Math.round(lerp(min, middle, position / rest));
    return Math.round(lerp(middle, max, (position - rest) / (1 - rest)));
  }

  function render() {
    const point = pointOnCurve(position);
    const leads = interpolate(38, 124, 260);
    const increase = interpolate(4, 18, 27);
    plot.style.setProperty("--trend-x", `${point.x / viewBox.width * 100}%`);
    plot.style.setProperty("--trend-y", `${point.y / viewBox.height * 100}%`);
    tooltip.classList.toggle("is-flipped", position > .78);
    tooltip.textContent = `${leads} leads`;
    conversion.textContent = `+${increase}%`;
    plot.setAttribute("aria-valuenow", String(leads));
    plot.setAttribute("aria-valuetext", `${leads} leads, ${increase}% conversion increase`);
  }

  function animate() {
    position = reducedMotion.matches || Math.abs(target - position) < .0007 ? target : lerp(position, target, .2);
    render();
    frame = position !== target ? requestAnimationFrame(animate) : null;
  }

  function aim(fraction: number) {
    target = clamp(fraction, 0, 1);
    if (frame === null) frame = requestAnimationFrame(animate);
  }

  card.addEventListener("pointermove", (event) => {
    const bounds = plot.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width * viewBox.width;
    aim((x - start) / (end - start));
  }, { signal });
  card.addEventListener("pointerleave", () => aim(rest), { signal });
  plot.addEventListener("blur", () => aim(rest), { signal });
  plot.addEventListener("keydown", (event) => {
    const direction = directions[event.key];
    if (direction) aim(target + (direction[0] - direction[1]) * .04);
    else if (event.key === "Home") aim(0);
    else if (event.key === "End") aim(1);
    else return;
    event.preventDefault();
  }, { signal });
  signal.addEventListener("abort", () => {
    if (frame !== null) cancelAnimationFrame(frame);
  }, { once: true });
  render();
}

export function mountFlowmead(root: HTMLElement, signal: AbortSignal) {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  const hero = find(root, ".hero");
  mountWorkflow(hero, signal);
  mountHero(hero, reducedMotion, signal);
  mountCards(root, reducedMotion, signal);
  mountOperations(find(root, ".operations-card"), reducedMotion, signal);
  mountFinance(find(root, ".finance-card"), reducedMotion, signal);
  mountChart(find(root, ".sales-card"), reducedMotion, signal);
}
