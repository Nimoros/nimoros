import type { CSSProperties } from "react";

// Adapted from https://magicui.design/r/orbiting-circles.json.
// A percentage-based track follows the existing responsive hero rings.
export function OrbitingCircles({ duration = 16 }: { duration?: number } = {}) {
  return (
    <span
      className="magicui-orbit"
      aria-hidden="true"
      style={{ "--orbit-duration": `${duration}s` } as CSSProperties}
    >
      <span className="magicui-orbit-marker" />
    </span>
  );
}

// Adapted from https://magicui.design/r/glare-hover.json.
// Keeping the glare in a decorative layer lets the parent stay a native link.
export function GlareHover() {
  return <span className="magicui-glare" aria-hidden="true" />;
}
