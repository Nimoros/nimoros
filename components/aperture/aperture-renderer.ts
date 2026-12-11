// A swept torus whose cross-section rises gradually across each vane and
// rounds over at the trailing edge. All blades share one indexed mesh.
const bladeCount = 32;
const tubeSteps = 44;
const tau = Math.PI * 2;
const vaneProfile = [
  // Fraction of one blade, height above the tube, slope at this point.
  [0, 0, 0], [0.05, 0.015, 0.48], [0.2, 0.12, 0.85],
  [0.4, 0.32, 1.15], [0.6, 0.58, 1.4], [0.8, 0.88, 1.45],
  [0.87, 0.972, 1], [0.9, 1, 0], [0.922, 0.975, -3.5],
  [0.96, 0.46, -18], [0.984, 0.07, -9], [1, 0, 0],
];

function makeApertureMesh() {
  const rowLength = tubeSteps + 1;
  const vertices = new Float32Array(bladeCount * vaneProfile.length * rowLength * 6);
  const indices = new Uint16Array(bladeCount * (vaneProfile.length - 1) * tubeSteps * 6);
  let vertex = 0;
  let index = 0;

  for (let blade = 0; blade < bladeCount; blade++) {
    for (const [step, height, slope] of vaneProfile) {
      const angle = (blade + step) * tau / bladeCount;
      for (let ring = 0; ring <= tubeSteps; ring++) {
        const tubeAngle = ring * tau / tubeSteps;
        const current = vertex / 6;
        vertices[vertex++] = Math.cos(angle);
        vertices[vertex++] = Math.sin(angle);
        vertices[vertex++] = height;
        vertices[vertex++] = slope * bladeCount / tau;
        vertices[vertex++] = Math.cos(tubeAngle);
        vertices[vertex++] = Math.sin(tubeAngle);
        if (step === 1 || ring === tubeSteps) continue;
        indices[index++] = current;
        indices[index++] = current + rowLength;
        indices[index++] = current + 1;
        indices[index++] = current + 1;
        indices[index++] = current + rowLength;
        indices[index++] = current + rowLength + 1;
      }
    }
  }
  return { vertices, indices };
}

const vertexSource = `
attribute vec4 aBlade;
attribute vec2 aTube;
uniform vec2 uFit;
uniform vec2 uIris;
uniform mat3 uPose;
varying mediump vec3 vNormal;
varying mediump vec3 vPosition;
varying mediump float vHeight;

void main() {
  float centerRadius = 0.65 + 0.033 * uIris.x;
  // The milled grooves taper as they meet the inner and outer rims.
  float fluting = 0.038 + 0.047 * aTube.y * aTube.y;
  float thickness = 0.301 - 0.033 * uIris.x + fluting * (aBlade.z - 0.5);
  float thicknessSlope = 0.094 * aTube.y * aTube.x * (aBlade.z - 0.5);
  float radius = centerRadius + thickness * aTube.x;
  float sweep = 0.56 + 0.15 * uIris.x;
  float sweepAngle = sweep * aTube.x + 0.28 * aTube.y + uIris.y;
  float sweepSlope = -sweep * aTube.y + 0.28 * aTube.x;

  vec2 cs = vec2(cos(sweepAngle), sin(sweepAngle));
  vec3 radial = vec3(aBlade.x * cs.x - aBlade.y * cs.y,
                     aBlade.y * cs.x + aBlade.x * cs.y, 0.0);
  vec3 tangent = vec3(-radial.y, radial.x, 0.0);
  vec3 section = aTube.x * radial + vec3(0.0, 0.0, 0.85 * aTube.y);
  vec3 position = centerRadius * radial + thickness * section;
  vec3 alongVane = thicknessSlope * section - thickness * aTube.y * radial
                 + radius * sweepSlope * tangent
                 + vec3(0.0, 0.0, 0.85 * thickness * aTube.x);
  vec3 acrossVane = radius * tangent + fluting * aBlade.w * section;
  vNormal = uPose * normalize(cross(acrossVane, alongVane));
  vPosition = uPose * position;
  vHeight = aBlade.z;

  // A long lens keeps the circular silhouette, with just enough perspective
  // to see the depth of the interior when the opening turns toward the viewer.
  float w = 1.0 - vPosition.z / 5.2;
  gl_Position = vec4(vPosition.xy * uFit, -vPosition.z * 0.5, w);
}
`;

const fragmentSource = `
precision mediump float;
varying vec3 vNormal;
varying vec3 vPosition;
varying float vHeight;

// Soft boxes are fixed in camera space, so a blade catches or loses a
// reflection as its actual surface normal turns under the light.
float softBox(vec3 ray, vec3 direction, vec3 side, float width, float length) {
  vec3 up = cross(direction, side);
  float x = dot(ray, side) / width;
  float y = dot(ray, up) / length;
  return exp(-x*x - y*y) * smoothstep(0.18, 0.75, dot(ray, direction));
}

void main() {
  vec3 normal = normalize(vNormal);
  vec3 eye = normalize(vec3(0.0, 0.0, 5.2) - vPosition);
  vec3 reflection = reflect(-eye, normal);
  vec3 silverDir = normalize(vec3(-0.77, 0.55, 0.34));
  vec3 silverSide = normalize(vec3(0.34, 0.0, 0.77));
  vec3 warmDir = normalize(vec3(0.73, 0.58, 0.36));
  vec3 warmSide = normalize(vec3(0.36, 0.0, -0.73));
  float silver = softBox(reflection, silverDir, silverSide, 0.27, 0.86);
  float copper = softBox(reflection, warmDir, warmSide, 0.34, 0.78);
  float warmFace = pow(max(0.0, dot(normal, normalize(vec3(0.60, 0.42, 0.68)))), 3.0)
                 * smoothstep(-0.24, 0.75, vPosition.x * 0.76 + vPosition.y * 0.62);
  float bounce = pow(max(0.0, dot(reflection, normalize(vec3(-0.43, -0.73, 0.52)))), 4.0);
  float sky = max(0.0, normal.y * 0.65 + normal.z * 0.35);
  float rim = pow(1.0 - max(0.0, dot(eye, normal)), 2.4);
  float crest = smoothstep(0.80, 1.0, vHeight);
  vec3 metal = vec3(0.082, 0.078, 0.072) + vec3(0.105, 0.100, 0.090) * sky;
  metal += vec3(0.10, 0.095, 0.087) * bounce + 0.10 * rim;
  metal += vec3(0.80, 0.81, 0.80) * silver;
  metal += vec3(0.67, 0.48, 0.32) * copper;
  metal += vec3(0.42, 0.24, 0.11) * warmFace;
  metal *= 0.64 + 0.36 * smoothstep(0.0, 0.46, vHeight);
  metal += crest * (vec3(0.065) + vec3(0.13, 0.09, 0.05) * sky);
  gl_FragColor = vec4(metal, 1.0);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

export function createApertureRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", {
    alpha: true, antialias: true, depth: true, stencil: false,
    powerPreference: "low-power", preserveDrawingBuffer: false,
  });
  if (!gl) return null;

  const vertexShader = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (program && vertexShader && fragmentShader) {
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
  }
  gl.deleteShader(vertexShader);
  gl.deleteShader(fragmentShader);

  if (!program || !gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const vertexBuffer = gl.createBuffer();
  const indexBuffer = gl.createBuffer();
  const dispose = () => {
    gl.deleteBuffer(vertexBuffer);
    gl.deleteBuffer(indexBuffer);
    gl.useProgram(null);
    gl.deleteProgram(program);
  };
  if (!vertexBuffer || !indexBuffer) {
    dispose();
    return null;
  }

  const mesh = makeApertureMesh();
  const count = mesh.indices.length;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
  const blade = gl.getAttribLocation(program, "aBlade");
  const tube = gl.getAttribLocation(program, "aTube");
  gl.enableVertexAttribArray(blade);
  gl.vertexAttribPointer(blade, 4, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(tube);
  gl.vertexAttribPointer(tube, 2, gl.FLOAT, false, 24, 16);
  const fit = gl.getUniformLocation(program, "uFit");
  const iris = gl.getUniformLocation(program, "uIris");
  const pose = gl.getUniformLocation(program, "uPose");
  const matrix = new Float32Array(9);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.clearColor(0, 0, 0, 0);

  return {
    draw(timeSeconds: number) {
      const tilt = 0.68 + 0.085 * Math.sin(timeSeconds * 0.34);
      const lean = -0.42 + 0.09 * Math.sin(timeSeconds * 0.21);
      const ct = Math.cos(tilt), st = Math.sin(tilt);
      const cl = Math.cos(lean), sl = Math.sin(lean);
      // Rotate about Y, then incline the assembly diagonally in the frame.
      matrix[0] = cl * ct; matrix[1] = sl * ct; matrix[2] = -st;
      matrix[3] = -sl;     matrix[4] = cl;      matrix[5] = 0;
      matrix[6] = cl * st; matrix[7] = sl * st; matrix[8] = ct;
      const scale = 0.92 * Math.min(canvas.width, canvas.height);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform2f(fit, scale / canvas.width, scale / canvas.height);
      gl.uniform2f(iris, Math.sin(timeSeconds * 0.52), timeSeconds * 0.115);
      gl.uniformMatrix3fv(pose, false, matrix);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
    },
    dispose,
  };
}
