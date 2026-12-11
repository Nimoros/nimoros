export type Point = { x: number; y: number };

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export const lerp = (start: number, end: number, amount: number) => start + (end - start) * amount;
export const remSize = () => parseFloat(getComputedStyle(document.documentElement).fontSize);

export function find<T extends Element = HTMLElement>(scope: ParentNode, selector: string) {
  const element = scope.querySelector<T>(selector);
  if (!element) throw new Error(`Missing Flowmead element ${selector}`);
  return element;
}

export function observeResize(element: Element, callback: () => void, signal: AbortSignal) {
  const observer = new ResizeObserver(() => {
    if (!signal.aborted) callback();
  });
  observer.observe(element);
  signal.addEventListener("abort", () => observer.disconnect(), { once: true });
}

export function observeVisibility(element: Element, callback: (visible: boolean) => void, signal: AbortSignal) {
  const observer = new IntersectionObserver(([entry]) => {
    if (!signal.aborted) callback(entry.isIntersecting);
  });
  observer.observe(element);
  signal.addEventListener("abort", () => observer.disconnect(), { once: true });
}
