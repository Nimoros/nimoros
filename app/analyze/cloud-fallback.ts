const spriteWidth = 224;
const spriteHeight = 144;

function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function makeCloud(seed: number) {
  const sprite = document.createElement("canvas");
  sprite.width = spriteWidth;
  sprite.height = spriteHeight;
  const ctx = sprite.getContext("2d");
  if (!ctx) return null;

  const random = seededRandom(seed);
  const lattice = Float32Array.from({ length: 1024 }, () => random() - .5);
  function noise(x: number, y: number) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    let fx = x - ix;
    let fy = y - iy;
    fx *= fx * (3 - 2 * fx);
    fy *= fy * (3 - 2 * fy);
    const top = (iy & 31) * 32;
    const bottom = ((iy + 1) & 31) * 32;
    const left = ix & 31;
    const right = (ix + 1) & 31;
    const a = lattice[top + left] * (1 - fx) + lattice[top + right] * fx;
    const b = lattice[bottom + left] * (1 - fx) + lattice[bottom + right] * fx;
    return a * (1 - fy) + b * fy;
  }

  const surface = new Float32Array(spriteWidth * spriteHeight).fill(-32);
  function lobe(cx: number, cy: number, rx: number, ry: number) {
    cx = spriteWidth * .5 + (cx - spriteWidth * .5) * .86;
    rx *= .86;
    const x0 = Math.max(0, Math.floor(cx - rx - 12));
    const x1 = Math.min(spriteWidth, Math.ceil(cx + rx + 12));
    const y0 = Math.max(0, Math.floor(cy - ry - 12));
    const y1 = Math.min(spriteHeight, Math.ceil(cy + ry + 12));
    for (let y = y0; y < y1; y++) {
      const dy = (y - cy) / ry;
      for (let x = x0; x < x1; x++) {
        const dx = (x - cx) / rx;
        const depth = (1 - dx * dx - dy * dy) * ry;
        const i = y * spriteWidth + x;
        surface[i] = Math.max(surface[i], depth);
      }
    }
  }

  // Broad billows share a base. Smaller lobes along their rims break up the silhouette.
  const crown = .30 + random() * .38;
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const rise = Math.exp(-Math.pow((t - crown) * 3, 2));
    const x = 29 + 165 * t;
    const y = 93 - rise * 28 + 6 * random();
    const rx = 23 + rise * 19 + random() * 4;
    const ry = 14 + rise * 21 + random() * 4;
    lobe(x, y, rx, ry);
    for (let j = 0; j < 4; j++) {
      const angle = random() * Math.PI * 2;
      const size = 5 + random() * 10;
      lobe(x + Math.cos(angle) * rx * .82, y + Math.sin(angle) * ry * .89, size * 1.22, size);
    }
  }

  for (let y = 0; y < spriteHeight; y++) {
    for (let x = 0; x < spriteWidth; x++) {
      surface[y * spriteWidth + x] +=
        23 * noise(x * .046, y * .046) + 11 * noise(x * .089, y * .089)
        + 5 * noise(x * .175, y * .175) + 2 * noise(x * .36, y * .36);
    }
  }

  const image = ctx.createImageData(spriteWidth, spriteHeight);
  for (let y = 2; y < spriteHeight - 2; y++) {
    for (let x = 2; x < spriteWidth - 2; x++) {
      const i = y * spriteWidth + x;
      const depth = surface[i];
      if (depth <= -4) continue;
      const dx = (surface[i + 2] - surface[i - 2]) * .21;
      const dy = (surface[i + 2 * spriteWidth] - surface[i - 2 * spriteWidth]) * .21;
      const diffuse = (.45 * dx + .82 * dy + .5) / Math.sqrt(1 + dx * dx + dy * dy);
      const light = Math.min(1, Math.max(0, .50 + .43 * diffuse + (77 - y) * .004));
      const edge = Math.min(1, (depth + 4) / 12);
      const margin = Math.min(1, (Math.min(x, spriteWidth - x, y, spriteHeight - y) - 2) / 18);
      const offset = i * 4;
      image.data[offset] = 126 + 127 * light;
      image.data[offset + 1] = 156 + 92 * light;
      image.data[offset + 2] = 178 + 55 * light;
      image.data[offset + 3] = 255 * edge * edge * (3 - 2 * edge) * margin * margin * (3 - 2 * margin);
    }
  }
  ctx.putImageData(image, 0, 0);
  return sprite;
}

// Positions are relative to the viewport. Width and height share a scale so portrait
// screens show a closer crop of the banks without stretching the billows vertically.
const banks = [
  { x: .31, y: .14, w: .32, h: .15, opacity: .55 },
  { x: .78, y: .19, w: .39, h: .17, opacity: .65 },
  { x: .48, y: .71, w: .45, h: .13, opacity: .47 },
  { x: .77, y: .80, w: .71, h: .23, opacity: .69 },
  { x: .11, y: .64, w: .52, h: .21, opacity: .78 },
  { x: .19, y: .02, w: .55, h: .33, opacity: .88 },
  { x: -.03, y: .10, w: .55, h: .37, opacity: .94 },
  { x: .98, y: .48, w: .72, h: .48, opacity: .96 },
  { x: .96, y: .62, w: .65, h: .36, opacity: .91 },
  { x: .20, y: .89, w: .73, h: .43, opacity: .97 },
  { x: -.06, y: .77, w: .69, h: .49, opacity: .96 },
  { x: .56, y: 1.02, w: .74, h: .39, opacity: .97 },
  { x: .95, y: .94, w: .84, h: .45, opacity: .96 },
] as const;

export function createCloudFallback(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return null;
  const sprites = [93, 614, 1317, 2524].map(makeCloud);
  let sky: CanvasGradient | undefined;
  let skyHeight = 0;

  return {
    draw(time: number, pointerX: number, pointerY: number, windX: number, windY: number, gust: number) {
      const { width, height } = canvas;
      if (!width || !height) return;
      if (!sky || skyHeight !== height) {
        skyHeight = height;
        sky = ctx.createLinearGradient(0, 0, 0, height);
        sky.addColorStop(0, "#226699");
        sky.addColorStop(.53, "#4c91ba");
        sky.addColorStop(1, "#aac7d2");
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);
      const scale = Math.max(height * .74, Math.min(width, height * 1.75));
      for (const [i, bank] of banks.entries()) {
        const sprite = sprites[i % sprites.length];
        if (!sprite) continue;
        const phase = i * 2.39;
        const drift = time * (.063 + .002 * i) + phase;
        const cx = width * bank.x + Math.sin(drift) * scale * .042;
        const cy = height * bank.y + Math.cos(drift * .70) * scale * .014;
        const px = (cx - pointerX * width) / scale;
        const py = (cy - (1 - pointerY) * height) / scale;
        const breeze = gust * Math.exp(-(px * px + py * py) * 5);
        const w = scale * bank.w * (1 + .021 * Math.sin(time * .13 + phase) + breeze * .065);
        const h = scale * bank.h * (1 + .027 * Math.cos(time * .16 + phase) - breeze * .04);
        ctx.globalAlpha = bank.opacity;
        ctx.drawImage(sprite,
          cx - w * .5 + breeze * windX * scale * .055,
          cy - h * .5 - breeze * windY * scale * .055, w, h);
      }
      ctx.globalAlpha = 1;
    },
    dispose() {
      for (const sprite of sprites) {
        if (sprite) sprite.width = sprite.height = 0;
      }
    },
  };
}
