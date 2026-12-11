// The density field is sampled front-to-back. A second sample in the direction
// of the sun darkens folds that are sheltered by the cloud in front of them.
export const cloudFragmentShader = `
precision highp float;

uniform vec2 uResolution;
uniform sampler2D uNoise;
uniform float uTime;
uniform vec2 uPointer;
uniform vec2 uWind;
uniform float uGust;

float noise3(vec3 p) {
  vec3 cell = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  // Each slice has a different offset in the same seamless 2D noise table.
  vec2 origin = cell.xy + vec2(37.0, 17.0) * cell.z + f.xy + 0.5;
  float a = texture2D(uNoise, origin / 256.0).r;
  float b = texture2D(uNoise, (origin + vec2(37.0, 17.0)) / 256.0).r;
  return mix(a, b, f.z);
}

float lobe(vec2 p, float span, vec2 center, vec2 radius) {
  float dx = (fract(p.x / span - center.x + 0.5) - 0.5) * span;
  vec2 q = vec2(dx, p.y - center.y) / radius;
  return 1.0 - dot(q, q);
}

float silhouette(vec2 p, float span) {
  // A low bank with rising towers; the thinner high bank travels faster.
  float scale = clamp(span * 0.68, 0.6, 1.16);
  p.x -= uTime * mix(0.005, 0.011, smoothstep(0.32, 0.72, p.y));
  float bank = lobe(p, span, vec2(-0.43, 0.09), vec2(0.35 * scale, 0.16));
  bank = max(bank, lobe(p, span, vec2(-0.37, 0.21), vec2(0.23 * scale, 0.20)));
  bank = max(bank, lobe(p, span, vec2(-0.23, 0.16), vec2(0.22 * scale, 0.11)));
  bank = max(bank, lobe(p, span, vec2(0.29, 0.14), vec2(0.34 * scale, 0.14)));
  bank = max(bank, lobe(p, span, vec2(0.33, 0.26), vec2(0.20 * scale, 0.16)));
  bank = max(bank, lobe(p, span, vec2(-0.31, 0.91), vec2(0.36 * scale, 0.16)));
  bank = max(bank, lobe(p, span, vec2(-0.45, 1.015), vec2(0.35 * scale, 0.20)));
  bank = max(bank, lobe(p, span, vec2(0.27, 0.88), vec2(0.22 * scale, 0.085)));
  return bank;
}

float billows(vec3 p) {
  float large = noise3(p);
  vec3 curls = p * 2.09 + vec3(8.7, large * 0.85, 21.3);
  float medium = noise3(curls);
  float small = noise3(curls * 2.13 + medium * 0.7);
  float fine = noise3(curls * 4.31 + vec3(4.2, 7.1, 3.5));
  return (large - 0.5) * 1.65 + (medium - 0.5) * 0.88
    + (small - 0.5) * 0.44 + (fine - 0.5) * 0.20;
}

float distantBank(vec2 p, float span) {
  p.x -= uTime * 0.0026;
  float scale = clamp(span * 0.68, 0.6, 1.16);
  float edge = lobe(p, span, vec2(0.44, 0.44), vec2(0.19 * scale, 0.035));
  edge = max(edge, lobe(p, span, vec2(0.48, 0.465), vec2(0.09 * scale, 0.047)));
  edge = max(edge, lobe(p, span, vec2(-0.43, 0.435), vec2(0.10 * scale, 0.027)));
  return edge;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  float aspect = uResolution.x / uResolution.y;
  float span = clamp(aspect, 0.78, 2.8);
  // Crop the sky on a narrow screen while keeping the billows round.
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y);
  vec2 offset = (uv - uPointer) * vec2(aspect, 1.0);
  float wake = exp(-dot(offset, offset) * 34.0) * uGust;
  vec2 curl = vec2(-offset.y, offset.x);
  p -= wake * (0.07 * uWind + 0.38 * offset + 0.43 * curl);

  vec3 sky = mix(vec3(0.42, 0.69, 0.81), vec3(0.055, 0.36, 0.55), pow(uv.y, 0.64));
  sky += vec3(0.038, 0.027, 0.012) * (1.0 - uv.x);

  // A distant shelf of clouds gives the foreground towers a sense of depth.
  vec2 distancePoint = vec2(p.x * 3.8 - uTime * 0.009, 29.0);
  float shelf = 0.06 + noise3(vec3(distancePoint, 1.3)) * 0.075
    + noise3(vec3(distancePoint * 3.5, 4.1)) * 0.024;
  float distantCloud = 1.0 - smoothstep(shelf - 0.042, shelf + 0.003, p.y);
  sky = mix(sky, vec3(0.69, 0.77, 0.81), distantCloud * 0.72);

  vec2 middle = p + wake * offset * 0.3;
  float bank = distantBank(middle, span);
  if (bank > -1.2) {
    vec3 detail = vec3(middle.x - uTime * 0.003, middle.y, 2.3 + uTime * 0.0004) * 27.0;
    float mass = bank + billows(detail);
    vec2 litSide = vec2(-0.008, 0.014);
    float ahead = distantBank(middle + litSide, span) + billows(detail + vec3(litSide * 27.0, 0.10));
    float light = smoothstep(-0.65, 0.95, mass - ahead);
    vec3 tint = mix(vec3(0.53, 0.65, 0.72), vec3(0.89, 0.90, 0.86), light);
    sky = mix(sky, tint, smoothstep(-0.10, 0.58, mass) * 0.82);
  }

  const vec3 sunOffset = vec3(-0.037, 0.055, 0.014);
  float shape = silhouette(p, span);
  float sunShape = silhouette(p + sunOffset.xy, span);
  vec4 cloud = vec4(0.0);
  if (shape > -1.2) {
    vec3 flow = vec3(-0.007, -0.0017, 0.0013) * uTime;
    vec3 frequency = vec3(8.2, 9.0, 7.7);
    // Offset the ray starts slightly to diffuse discrete slice contours.
    float jitter = texture2D(uNoise, (gl_FragCoord.xy + 0.5) / 256.0).g;
    for (int i = 0; i < 21; i++) {
      float z = 0.335 - (float(i) + jitter) * 0.032;
      float core = shape - z * z * 19.0;
      if (core > -1.2) {
        vec3 samplePoint = (vec3(p, z) + flow) * frequency + vec3(11.2, 42.4, 8.7);
        float density = core + billows(samplePoint) - 0.22 - wake * 0.35;
        if (density > 0.0) {
          vec3 sunPoint = samplePoint + sunOffset * frequency;
          float ahead = sunShape - (z + sunOffset.z) * (z + sunOffset.z) * 19.0 + billows(sunPoint) - 0.22;
          float light = smoothstep(-0.65, 0.95, density - ahead);
          vec3 shade = mix(vec3(0.35, 0.44, 0.55), vec3(0.55, 0.65, 0.74), clamp(z * 2.0 + 0.35, 0.0, 1.0));
          vec3 tint = mix(shade, vec3(1.00, 0.977, 0.92), light);
          float alpha = 1.0 - exp(-density * 2.2);
          cloud += (1.0 - cloud.a) * vec4(tint * alpha, alpha);
          if (cloud.a > 0.985) break;
        }
      }
    }
  }
  gl_FragColor = vec4(cloud.rgb + (1.0 - cloud.a) * sky, 1.0);
}
`;
