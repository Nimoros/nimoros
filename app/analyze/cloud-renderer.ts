import { cloudFragmentShader } from "./cloud-shader";

const vertexSource = `
attribute vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;

export function createCloudRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, powerPreference: "low-power" });
  if (!gl) return null;

  const program = gl.createProgram();
  const vertex = gl.createShader(gl.VERTEX_SHADER);
  const fragment = gl.createShader(gl.FRAGMENT_SHADER);
  const triangle = gl.createBuffer();
  const noise = gl.createTexture();

  function dispose() {
    if (!gl) return;
    gl.deleteBuffer(triangle);
    gl.deleteTexture(noise);
    gl.deleteProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
  }

  if (!program || !vertex || !fragment || !triangle || !noise) {
    dispose();
    return null;
  }
  gl.shaderSource(vertex, vertexSource);
  gl.shaderSource(fragment, cloudFragmentShader);
  gl.compileShader(vertex);
  gl.compileShader(fragment);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    dispose();
    return null;
  }

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "position");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  // A repeatable field of random samples lets the shader shape and light the clouds each frame.
  const texels = new Uint8Array(256 * 256 * 4);
  let seed = 0x531f87a9;
  for (let i = 0; i < texels.length; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    texels[i] = seed >>> 24;
  }
  gl.bindTexture(gl.TEXTURE_2D, noise);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, texels);
  gl.uniform1i(gl.getUniformLocation(program, "uNoise"), 0);

  const resolution = gl.getUniformLocation(program, "uResolution");
  const time = gl.getUniformLocation(program, "uTime");
  const pointer = gl.getUniformLocation(program, "uPointer");
  const wind = gl.getUniformLocation(program, "uWind");
  const gust = gl.getUniformLocation(program, "uGust");

  return {
    draw(seconds: number, x: number, y: number, dx: number, dy: number, strength: number) {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.uniform2f(resolution, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.uniform1f(time, seconds);
      gl.uniform2f(pointer, x, y);
      gl.uniform2f(wind, dx, dy);
      gl.uniform1f(gust, strength);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose,
  };
}
