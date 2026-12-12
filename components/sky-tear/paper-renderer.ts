export type PaperScene = "hero" | "night";
export const tearLimit = 18;

const vertexSource = `
attribute vec2 a_position;
varying vec2 v_uv;

void main() {
  v_uv = a_position * .5 + .5;
  gl_Position = vec4(a_position, 0., 1.);
}
`;

const fragmentSource = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 v_uv;
uniform sampler2D u_sky;
uniform sampler2D u_under;
uniform sampler2D u_hand;
uniform vec2 u_imageAspects;
uniform float u_aspect;
uniform float u_pixel;
uniform float u_time;
uniform float u_open;
uniform vec2 u_parallax;
uniform bool u_night;
uniform vec3 u_cursor;
uniform vec3 u_tears[${tearLimit}];

float hash(vec2 point) {
  vec2 cell = fract(point * vec2(.1031, .11369));
  cell += dot(cell, cell.yx + 19.19);
  return fract((cell.x + cell.y) * cell.x);
}

float noise(vec2 point) {
  vec2 cell = floor(point);
  vec2 f = fract(point);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(cell), hash(cell + vec2(1., 0.)), f.x),
             mix(hash(cell + vec2(0., 1.)), hash(cell + 1.), f.x), f.y);
}

float signedNoise(vec2 point) {
  return noise(point) * 2. - 1.;
}

vec3 monochrome(vec3 color) {
  return vec3(dot(color, vec3(.2126, .7152, .0722)));
}

float smoothUnion(float a, float b) {
  float blend = max(.045 - abs(a - b), 0.) / .045;
  return max(a, b) + blend * blend * .01125;
}

vec2 coverUv(float imageAspect, float zoom) {
  vec2 cover = min(vec2(u_aspect / imageAspect, imageAspect / u_aspect), 1.);
  return (v_uv - .5) * cover / zoom + .5;
}

float tornField(vec2 point) {
  float field = -2.;
  if (u_night) {
    float seam = mix(.5 * u_aspect + .36, .1 * u_aspect, u_open);
    seam += .12 * point.y + .17 * signedNoise(vec2(17. + point.y * 3.4, 4.8));
    seam += .045 * sin(u_time * .65 + point.y * 2.) + u_parallax.x * .045;
    field = point.x - seam;
  } else if (u_open > 0.) {
    vec2 fromCenter = (point - vec2(0., -.02) - u_parallax * .028) / vec2(.94, 1.);
    float shape = .57 * signedNoise(point * 4.1 + 5.2)
                + .29 * signedNoise(point * 8.2 + 1.7)
                + .14 * signedNoise(point * 16.4 + 8.1);
    float ripple = .016 * sin(u_time * 1.2 + point.x * 7. + point.y * 4.);
    field = (.235 + ripple) * u_open - length(fromCenter) + .08 * shape * min(u_open, 1.);
  }

  for (int index = 0; index < ${tearLimit}; index++) {
    vec3 tear = u_tears[index];
    if (tear.z > 0.) field = smoothUnion(field, tear.z - distance(point, tear.xy));
  }
  if (u_cursor.z > 0.) {
    field = smoothUnion(field, u_cursor.z - distance(point, u_cursor.xy));
  }

  if (field < -.18) return field;
  return field + .05 * signedNoise(point * 13.)
               + .022 * signedNoise(point * 42. + 2.8)
               + .006 * signedNoise(point * 120. + 6.1);
}

vec4 handAt(vec2 uv) {
  vec2 bounds = step(vec2(0.), uv) * step(uv, vec2(1.));
  vec4 hand = texture2D(u_hand, uv);
  float wrist = (uv.x - .5) * .83 + (uv.y - .5);
  hand.a *= bounds.x * bounds.y * (1. - smoothstep(.14, .62, wrist));
  return hand;
}

void main() {
  vec2 point = (v_uv - .5) * vec2(u_aspect, 1.);
  float field = tornField(point);
  float edgeWidth = mix(.007, .023, noise(point * 47. + 3.));
  float inside = smoothstep(-u_pixel, u_pixel, field);

  vec2 flowOffset = vec2(u_time * .085, u_time * -.045);
  vec2 flow = vec2(signedNoise(point * 2.2 + flowOffset + 5.),
                   signedNoise(point * 2.2 + flowOffset + 11.)) * .006;
  vec2 drift = vec2(.037 * sin(u_time * .38), .012 * sin(u_time * .53));
  vec2 skyUv = coverUv(u_imageAspects.x, 1.14) + drift + flow + u_parallax * .016;
  vec3 color = texture2D(u_sky, skyUv).rgb;

  float lip = smoothstep(-edgeWidth - .05, -edgeWidth, field);
  float shine = 1. - smoothstep(0., .007, abs(field + edgeWidth + .004));
  color = color * (1. - .13 * lip) + .065 * shine;

  if (field > -edgeWidth - u_pixel) {
    float fibers = signedNoise(point * vec2(990., 320.));
    vec3 paper = vec3(.980 + fibers * .045);
    paper -= .12 * smoothstep(-edgeWidth, 0., field);
    color = mix(color, paper, smoothstep(-edgeWidth - u_pixel, -edgeWidth + u_pixel, field));
  }

  if (inside > 0.) {
    vec2 underUv = coverUv(u_imageAspects.y, u_night ? 1.06 : 1.10) - u_parallax * .022 - drift * .15;
    vec3 under = monochrome(texture2D(u_under, underUv).rgb);
    float light = mix(.42, 1., smoothstep(0., .075, field));
    color = mix(color, under * light, inside);
  }

  if (!u_night && u_open > .5) {
    float revealed = smoothstep(.5, .96, u_open);
    vec2 center = vec2(.045, -.195 + .05 * (1. - revealed)) + u_parallax * .04;
    center.y += .014 * sin(u_time * 1.2 + .8);
    vec2 handUv = (point - center) / .50 + .5;
    if (handUv.x > -.05 && handUv.x < 1.08 && handUv.y > -.08 && handUv.y < 1.06) {
      vec4 hand = handAt(handUv);
      vec2 shadowUv = handUv - vec2(.026, -.036);
      float shadow = handAt(shadowUv).a * .32
                   + handAt(shadowUv + vec2(.019, .013)).a * .17
                   + handAt(shadowUv + vec2(-.014, -.017)).a * .17
                   + handAt(shadowUv + vec2(.012, -.019)).a * .17
                   + handAt(shadowUv + vec2(-.017, .014)).a * .17;
      color *= 1. - .42 * shadow * revealed * (1. - inside);
      color = mix(color, monochrome(hand.rgb) * mix(1., .62, inside), hand.a * revealed);
    }
  }

  float grain = hash(gl_FragCoord.xy + floor(u_time * 24.) * vec2(3., 11.));
  gl_FragColor = vec4(color + (grain - .5) * .018, 1.);
}
`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Unable to allocate a paper shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  const message = gl.getShaderInfoLog(shader);
  gl.deleteShader(shader);
  throw new Error(message || "Unable to compile the paper shader");
}

function linkProgram(gl: WebGLRenderingContext) {
  const program = gl.createProgram();
  if (!program) throw new Error("Unable to allocate the paper program");
  const shaders: WebGLShader[] = [];
  try {
    shaders.push(compile(gl, gl.VERTEX_SHADER, vertexSource));
    shaders.push(compile(gl, gl.FRAGMENT_SHADER, fragmentSource));
    for (const shader of shaders) gl.attachShader(program, shader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || "Unable to link the paper program");
    }
    return program;
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  } finally {
    for (const shader of shaders) gl.deleteShader(shader);
  }
}

function loadImage(name: string) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = `/images/sky-tear/${name}.webp`;
  return image.decode().then(() => image);
}

export function loadPaperImages(scene: PaperScene) {
  return Promise.all([
    loadImage("sky"),
    loadImage(scene === "night" ? "night" : "painting"),
    scene === "hero" ? loadImage("hand") : null,
  ]);
}

type PaperFrame = {
  open: number;
  time: number;
  parallaxX: number;
  parallaxY: number;
  cursorX: number;
  cursorY: number;
  cursorRadius: number;
  tears: Float32Array;
};

export function createPaperRenderer(
  gl: WebGLRenderingContext,
  scene: PaperScene,
  images: Awaited<ReturnType<typeof loadPaperImages>>,
) {
  const [sky, under] = images;
  const program = linkProgram(gl);
  const buffer = gl.createBuffer();
  const textures: WebGLTexture[] = [];
  const dispose = () => {
    for (const texture of textures) gl.deleteTexture(texture);
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
  };

  try {
    if (!buffer) throw new Error("Unable to allocate the paper geometry");
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "a_position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    const uniform = (name: string) => gl.getUniformLocation(program, name);
    const samplers = ["u_sky", "u_under", "u_hand"];
    images.forEach((image, index) => {
      const texture = gl.createTexture();
      if (!texture) throw new Error("Unable to allocate a paper texture");
      textures.push(texture);
      gl.activeTexture(gl.TEXTURE0 + index);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (image) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      }
      gl.uniform1i(uniform(samplers[index]), index);
    });
    if (gl.getError() !== gl.NO_ERROR) throw new Error("Unable to upload the paper textures");

    gl.uniform2f(uniform("u_imageAspects"), sky.naturalWidth / sky.naturalHeight, under.naturalWidth / under.naturalHeight);
    gl.uniform1i(uniform("u_night"), Number(scene === "night"));
    const aspect = uniform("u_aspect");
    const pixel = uniform("u_pixel");
    const time = uniform("u_time");
    const open = uniform("u_open");
    const parallax = uniform("u_parallax");
    const cursor = uniform("u_cursor");
    const tears = uniform("u_tears[0]");

    return {
      resize(width: number, height: number) {
        gl.viewport(0, 0, width, height);
        gl.uniform1f(aspect, width / height);
        gl.uniform1f(pixel, 1.1 / height);
      },
      draw(frame: PaperFrame) {
        gl.uniform1f(time, frame.time);
        gl.uniform1f(open, frame.open);
        gl.uniform2f(parallax, frame.parallaxX, frame.parallaxY);
        gl.uniform3f(cursor, frame.cursorX, frame.cursorY, frame.cursorRadius);
        gl.uniform3fv(tears, frame.tears);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
