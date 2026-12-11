// Canvas 2D projects curved metal leaves onto the same inclined plane as
// the WebGL object. The aperture radius and the sweep of each leaf vary together.
export function createApertureFallback(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  if (!context) return null;

  const blades = Array.from({ length: 32 }, (_, index) => ({ index, angle: 0, depth: 0 }));
  const step = Math.PI * 2 / blades.length;

  const fillLeaf = (edgeA: number[], edgeB: number[]) => {
    context.beginPath();
    context.moveTo(edgeA[0], edgeA[1]);
    context.bezierCurveTo(edgeA[2], edgeA[3], edgeA[4], edgeA[5], edgeA[6], edgeA[7]);
    context.lineTo(edgeB[6], edgeB[7]);
    context.bezierCurveTo(edgeB[4], edgeB[5], edgeB[2], edgeB[3], edgeB[0], edgeB[1]);
    context.closePath();
    context.fill();
  };

  return {
    draw(timeSeconds: number) {
      const { width, height } = canvas;
      const radius = Math.min(width, height) * 0.448;
      if (radius <= 0) return;
      const breath = Math.sin(timeSeconds * 0.52);
      const opening = 0.33 + 0.066 * breath;
      const sweep = 0.98 + 0.21 * breath;
      const tilt = 0.68 + 0.085 * Math.sin(timeSeconds * 0.34);
      const lean = -0.42 + 0.09 * Math.sin(timeSeconds * 0.21);
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, width, height);
      context.translate(width / 2, height / 2);
      context.scale(radius, -radius);
      context.rotate(lean);
      context.scale(Math.cos(tilt), 1);

      for (const blade of blades) {
        blade.angle = blade.index * step + timeSeconds * 0.115;
        blade.depth = Math.cos(blade.angle);
      }
      blades.sort((a, b) => b.depth - a.depth);

      // The cubic controls project forward at the crown, giving each
      // blade a domed surface between the outer rim and the opening.
      const relief = 0.30 * Math.tan(tilt);
      function rail(angle: number) {
        const inner = angle - sweep * 0.62;
        const outer = angle + sweep * 0.38;
        return [
          opening * Math.cos(inner), opening * Math.sin(inner),
          relief + 0.53 * Math.cos(inner - 0.14), 0.53 * Math.sin(inner - 0.14),
          relief + 0.88 * Math.cos(angle - 0.16), 0.88 * Math.sin(angle - 0.16),
          Math.cos(outer), Math.sin(outer),
        ];
      }

      for (const blade of blades) {
        const a = blade.angle;
        const left = rail(a);
        const right = rail(a + step * 1.035);
        const silver = Math.pow(Math.max(0, Math.cos(a - 2.9)), 2);
        const copper = Math.pow(Math.max(0, Math.cos(a - 1.2)), 2);
        const bounce = Math.max(0, Math.cos(a + 1.6));
        const strength = 0.25 + 0.78 * silver + 0.85 * copper + 0.2 * bounce;
        const tint = (value: number) => {
          const luma = value * strength;
          return `rgb(${19 + luma * (1 + 0.34 * copper)}, ${18 + luma * (0.97 - 0.06 * copper)}, ${16 + luma * (0.92 - 0.27 * copper)})`;
        };

        // A dark exposed edge gives the tilted silhouette its thickness.
        context.beginPath();
        context.moveTo(left[6], left[7]);
        context.lineTo(right[6], right[7]);
        context.lineTo(right[6] - 0.055, right[7]);
        context.lineTo(left[6] - 0.055, left[7]);
        context.closePath();
        context.fillStyle = tint(22);
        context.fill();

        // Curved ribbons carry the bronze and silver highlights around the
        // bend. Painting toward the common far edge avoids hairline seams.
        const ribbons = 14;
        for (let band = 0; band < ribbons; band++) {
          const fraction = band / ribbons;
          const light = fraction < 0.89 ? 14 + 169 * fraction * fraction : 65;
          context.fillStyle = tint(light);
          fillLeaf(band === 0 ? left : rail(a + step * fraction), right);
        }
        const shade = context.createLinearGradient(left[0], left[1], right[6], right[7]);
        shade.addColorStop(0, "rgba(16,15,13,0.63)");
        shade.addColorStop(0.52, "rgba(16,15,13,0)");
        shade.addColorStop(1, "rgba(16,15,13,0.22)");
        context.fillStyle = shade;
        fillLeaf(left, right);
      }
    },
  };
}
