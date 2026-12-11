import { clamp, find, lerp, observeVisibility } from "./dom";

const stillURL = "https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261204_011841_525d6bab-30c3-4351-8bc6-64494d1c6e19.png&w=1600&q=88";
const windURL = "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261204_012027_448324b2-f1f7-48a8-8981-0699adc017d7.mp4";

function createGrassRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", {
    alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
  });
  if (!gl) return null;
  const context = gl;

  function compile(type: number, source: string) {
    const shader = context.createShader(type);
    if (!shader) return null;
    context.shaderSource(shader, source);
    context.compileShader(shader);
    if (context.getShaderParameter(shader, context.COMPILE_STATUS)) return shader;
    context.deleteShader(shader);
    return null;
  }

  const vertex = compile(gl.VERTEX_SHADER, `
    attribute vec2 position;
    varying vec2 uv;
    void main() {
      uv = position * 0.5 + 0.5;
      gl_Position = vec4(position, 0.0, 1.0);
    }
  `);
  const fragment = compile(gl.FRAGMENT_SHADER, `
    precision mediump float;
    uniform sampler2D firstFrame;
    uniform sampler2D nextFrame;
    uniform float blend;
    varying vec2 uv;

    vec4 keyBlue(vec3 rgb) {
      float brightest = max(rgb.r, rgb.g);
      float alpha = 1.0 - smoothstep(0.05, 0.26, rgb.b - brightest);
      rgb.b = min(rgb.b, brightest + 0.02);
      return vec4(rgb * alpha, alpha);
    }

    void main() {
      vec4 first = keyBlue(texture2D(firstFrame, uv).rgb);
      vec4 second = keyBlue(texture2D(nextFrame, uv).rgb);
      gl_FragColor = mix(first, second, blend);
    }
  `);
  const program = vertex && fragment ? gl.createProgram() : null;
  if (!vertex || !fragment || !program) {
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    return null;
  }

  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.useProgram(program);
  const position = gl.getAttribLocation(program, "position");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.uniform1i(gl.getUniformLocation(program, "firstFrame"), 0);
  gl.uniform1i(gl.getUniformLocation(program, "nextFrame"), 1);
  const blend = gl.getUniformLocation(program, "blend");
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.viewport(0, 0, canvas.width, canvas.height);

  return {
    upload(source: TexImageSource) {
      const texture = gl.createTexture();
      if (!texture) return null;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
        if (gl.getError() === gl.NO_ERROR) return texture;
      } catch (error) {
        if (!(error instanceof DOMException) || error.name !== "SecurityError") throw error;
      }
      gl.deleteTexture(texture);
      return null;
    },
    draw(first: WebGLTexture, second: WebGLTexture, amount: number) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, first);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, second);
      gl.uniform1f(blend, amount);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    remove(texture: WebGLTexture) {
      gl.deleteTexture(texture);
    },
    dispose() {
      gl.deleteBuffer(quad);
      gl.deleteProgram(program);
    },
  };
}

type Frame = { time: number; texture: WebGLTexture };

function mountWind(hero: HTMLElement, reducedMotion: MediaQueryList, signal: AbortSignal) {
  const canvas = find<HTMLCanvasElement>(hero, ".grass-landscape");
  const video = find<HTMLVideoElement>(hero, ".wind-clip");
  const still = new Image();
  still.crossOrigin = "anonymous";
  const buffer = document.createElement("canvas");
  buffer.width = canvas.width;
  buffer.height = canvas.height;
  const context = buffer.getContext("2d", { alpha: false });
  const frames: Frame[] = [];
  const videoCallbacks = typeof video.requestVideoFrameCallback === "function";
  let renderer: ReturnType<typeof createGrassRenderer> = null;
  let stillTexture: WebGLTexture | null = null;
  let cached = false;
  let failed = false;
  let lastSlot = -1;
  let sampleRequest: number | null = null;
  let progress = .5;
  let lastDraw: [WebGLTexture, WebGLTexture, number] | null = null;

  function draw(position: number) {
    progress = position;
    if (!renderer) return;
    let first = stillTexture;
    let second = stillTexture;
    let blend = 0;

    if (cached && !reducedMotion.matches) {
      const time = lerp(frames[0].time, frames[frames.length - 1].time, progress);
      let next = 1;
      while (next < frames.length - 1 && frames[next].time < time) next++;
      const before = frames[next - 1];
      const after = frames[next];
      first = before.texture;
      second = after.texture;
      blend = clamp((time - before.time) / (after.time - before.time), 0, 1);
    }

    if (!first || !second) {
      if (lastDraw) {
        lastDraw = null;
        hero.classList.remove("has-grass");
      }
      return;
    }
    if (lastDraw && first === lastDraw[0] && second === lastDraw[1] && Math.abs(blend - lastDraw[2]) < .001) return;
    renderer.draw(first, second, blend);
    lastDraw = [first, second, blend];
    hero.classList.add("has-grass");
  }

  function stopSampling() {
    if (sampleRequest === null) return;
    if (videoCallbacks) video.cancelVideoFrameCallback(sampleRequest);
    else cancelAnimationFrame(sampleRequest);
    sampleRequest = null;
  }

  function discardFrames() {
    for (const { texture } of frames) renderer?.remove(texture);
    frames.length = 0;
    lastSlot = -1;
    cached = false;
  }

  function failVideo() {
    failed = true;
    stopSampling();
    video.pause();
    discardFrames();
    draw(progress);
  }

  function storeFrame(time: number) {
    if (!renderer || !context) return;
    context.drawImage(video, 0, 0, buffer.width, buffer.height);
    const texture = renderer.upload(buffer);
    if (texture) frames.push({ time, texture });
    else failVideo();
  }

  function sampleFrame(_now: number, metadata?: VideoFrameCallbackMetadata) {
    sampleRequest = null;
    if (!renderer || failed || reducedMotion.matches || video.paused) return;
    const time = metadata?.mediaTime ?? video.currentTime;
    const slot = Math.floor((time + .001) / .12);
    if (slot > lastSlot && video.readyState >= 2) {
      lastSlot = slot;
      storeFrame(time);
    }
    scheduleSample();
  }

  function scheduleSample() {
    if (signal.aborted || sampleRequest !== null || failed || cached || video.paused || reducedMotion.matches) return;
    sampleRequest = videoCallbacks ? video.requestVideoFrameCallback(sampleFrame) : requestAnimationFrame(sampleFrame);
  }

  function playWind() {
    if (signal.aborted || !renderer || !context || cached || failed || reducedMotion.matches || document.hidden) return;
    if (!video.hasAttribute("src")) video.src = windURL;
    video.muted = true;
    video.play().then(scheduleSample).catch((error: DOMException) => {
      if (signal.aborted) return;
      if (error.name === "NotAllowedError") document.addEventListener("pointerdown", playWind, { once: true, signal });
      else if (error.name !== "AbortError") failVideo();
    });
  }

  function drawStill() {
    if (!renderer || !still.naturalWidth) return;
    stillTexture = renderer.upload(still);
    draw(progress);
  }

  function openRenderer() {
    renderer = createGrassRenderer(canvas);
    if (!renderer) return;
    if (still.complete && still.naturalWidth) drawStill();
    else if (!still.hasAttribute("src")) still.src = stillURL;
    playWind();
  }

  function disposeRenderer() {
    stopSampling();
    video.pause();
    discardFrames();
    if (stillTexture) renderer?.remove(stillTexture);
    renderer?.dispose();
    renderer = null;
    stillTexture = null;
    lastDraw = null;
    hero.classList.remove("has-grass");
  }

  still.addEventListener("load", drawStill, { signal });
  video.addEventListener("error", failVideo, { signal });
  video.addEventListener("ended", () => {
    stopSampling();
    if (!renderer || failed) return;
    if (video.readyState >= 2 && video.currentTime - (frames[frames.length - 1]?.time ?? 0) > .045) {
      storeFrame(video.currentTime);
    }
    cached = frames.length > 1;
    draw(progress);
  }, { signal });

  reducedMotion.addEventListener("change", () => {
    if (reducedMotion.matches) {
      stopSampling();
      video.pause();
      draw(progress);
    } else playWind();
  }, { signal });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) playWind();
    else if (!cached) {
      stopSampling();
      video.pause();
    }
  }, { signal });
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    disposeRenderer();
  }, { signal });
  canvas.addEventListener("webglcontextrestored", () => {
    failed = false;
    if (video.readyState >= 1) video.currentTime = 0;
    openRenderer();
  }, { signal });
  signal.addEventListener("abort", () => {
    disposeRenderer();
    if (video.hasAttribute("src")) {
      video.removeAttribute("src");
      video.load();
    }
  }, { once: true });

  openRenderer();
  return draw;
}

export function mountHero(hero: HTMLElement, reducedMotion: MediaQueryList, signal: AbortSignal) {
  const dashboard = find(hero, ".dashboard");
  const drawGrass = mountWind(hero, reducedMotion, signal);
  const pointer = { x: .5, y: .5 };
  const smoothed = { x: .5, y: .5, tiltX: 0, tiltY: 0, lift: 0, idle: 0 };
  let pointerTime = performance.now();
  let visible = true;
  let frame: number | null = null;

  hero.addEventListener("pointermove", (event) => {
    const bounds = hero.getBoundingClientRect();
    pointer.x = clamp((event.clientX - bounds.left) / bounds.width, 0, 1);
    pointer.y = clamp((event.clientY - bounds.top) / bounds.height, 0, 1);
    pointerTime = performance.now();
  }, { signal });
  hero.addEventListener("pointerleave", () => {
    pointer.x = pointer.y = .5;
  }, { signal });

  function animate(now: number) {
    smoothed.x = lerp(smoothed.x, pointer.x, .08);
    smoothed.y = lerp(smoothed.y, pointer.y, .08);
    smoothed.idle = lerp(smoothed.idle, clamp((now - pointerTime - 240) / 1050, 0, 1), .05);
    const sway = Math.sin(now * .00075) * .061 + Math.sin(now * .00132 + .7) * .028;
    drawGrass(clamp(smoothed.x + sway * smoothed.idle, 0, 1));
    hero.style.setProperty("--wind-x", `${(.5 - smoothed.x) * 2.4}rem`);
    hero.style.setProperty("--wind-y", `${.5 - smoothed.y}rem`);

    if (!hero.classList.contains("is-dragging-step")) {
      smoothed.tiltX = lerp(smoothed.tiltX, (pointer.y - .5) * 8, .08);
      smoothed.tiltY = lerp(smoothed.tiltY, (.5 - pointer.x) * 9, .08);
      smoothed.lift = lerp(smoothed.lift, Math.min(0, (pointer.y - .5) * 1.3), .08);
      dashboard.style.setProperty("--tilt-x", `${smoothed.tiltX}deg`);
      dashboard.style.setProperty("--tilt-y", `${smoothed.tiltY}deg`);
      dashboard.style.setProperty("--lift", `${smoothed.lift}rem`);
    }
    frame = requestAnimationFrame(animate);
  }

  function resetTilt() {
    hero.style.removeProperty("--wind-x");
    hero.style.removeProperty("--wind-y");
    dashboard.style.removeProperty("--tilt-x");
    dashboard.style.removeProperty("--tilt-y");
    dashboard.style.removeProperty("--lift");
  }

  function syncAnimation() {
    const animating = !signal.aborted && visible && !document.hidden && !reducedMotion.matches;
    if (animating && frame === null) frame = requestAnimationFrame(animate);
    if (!animating && frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
    if (reducedMotion.matches || signal.aborted) resetTilt();
  }

  observeVisibility(hero, (inView) => {
    visible = inView;
    syncAnimation();
  }, signal);
  reducedMotion.addEventListener("change", syncAnimation, { signal });
  document.addEventListener("visibilitychange", syncAnimation, { signal });
  signal.addEventListener("abort", syncAnimation, { once: true });
  syncAnimation();
}
