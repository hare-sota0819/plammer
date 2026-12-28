import { COLS, ROWS } from './wave';

// What water looks like. One hidden WebGL canvas draws every vessel in turn and hands each its
// picture; where there is no WebGL a plainer drawing takes its place.

type Lab = [number, number, number];
/** The colours of one water, in OKLab. */
export type Tones = { light: Lab; body: Lab; deep: Lab; top: Lab; line: Lab };
export type Scene = {
  /** The vessel in its own pixels, and in the screen's. */
  W: number;
  H: number;
  w: number;
  h: number;
  /** How round its corners are. */
  round: number;
  /** Where the surface is, from the floor. */
  at: number;
  /** How much of the surface's face shows: the back of it stands this much higher. */
  tilt: number;
  /** Hung from the top instead of standing on the floor. */
  flip: boolean;
  /** A dark block of glass, whose walls show. */
  glass: boolean;
  /** Seconds, for the light on the surface. */
  time: number;
  heights: Float32Array;
  tones: Tones;
  /** Where the time and the small print are written over it: left, right, bottom and top of each. */
  words: number[];
};

const VERTEX = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;
const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
out vec4 o;
uniform vec2 uSize;
uniform float uDpr, uAt, uTilt, uRound, uFlip, uTime, uGlass;
uniform sampler2D uSurf;
uniform vec3 cLight, cBody, cDeep, cTop, cLine;
uniform vec4 uWords[2];
const float N = ${COLS}., M = ${ROWS}.;

float at(float i, float j) {
  return texelFetch(uSurf, ivec2(clamp(i, 0., N - 1.), clamp(j, 0., M - 1.)), 0).r;
}
float cubic(float a, float b, float c, float d, float t) {
  return b + .5 * t * (c - a + t * (2. * a - 5. * b + 4. * c - d + t * (3. * (b - c) + d - a)));
}
float height(float x, float z) {
  float u = clamp(x / uSize.x, 0., 1.) * (N - 1.), v = clamp(z, 0., 1.) * (M - 1.);
  float i = floor(u), j = floor(v), f = u - i;
  return mix(cubic(at(i - 1., j), at(i, j), at(i + 1., j), at(i + 2., j), f),
    cubic(at(i - 1., j + 1.), at(i, j + 1.), at(i + 1., j + 1.), at(i + 2., j + 1.), f), v - j);
}
float box(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r;
}
vec3 rgb(vec3 c) {
  vec3 v = vec3(c.x + .3963377774 * c.y + .2158037573 * c.z,
    c.x - .1055613458 * c.y - .0638541728 * c.z, c.x - .0894841775 * c.y - 1.291485548 * c.z);
  v = v * v * v;
  v = clamp(vec3(dot(v, vec3(4.0767416621, -3.3077115913, .2309699292)),
    dot(v, vec3(-1.2684380046, 2.6097574011, -.3413193965)),
    dot(v, vec3(-.0041960863, -.7034186147, 1.707614701))), 0., 1.);
  return mix(12.92 * v, 1.055 * pow(v, vec3(1. / 2.4)) - .055, step(.0031308, v));
}
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float quiet(vec2 p, vec4 words) {
  vec2 gap = max(max(words.xz - p, p - words.yw), 0.);
  return words.y > words.x
    ? exp(-gap.x * gap.x / 900. - gap.y * gap.y / (24. + uSize.y * .2)) : 0.;
}

void main() {
  vec2 p = gl_FragCoord.xy / uDpr;
  if (uFlip > .5) p.y = uSize.y - p.y;
  float e = 1. / uDpr, wall = max(0., -box(p - uSize * .5, uSize * .5, uRound));
  // Water climbs a little up its walls.
  float room = smoothstep(0., 8., uAt) * smoothstep(0., 6., uSize.y - uAt),
    creep = min(1.6, uSize.y * .03) * exp(-wall / 2.6) * room, tilt = uTilt * room;
  float h0 = height(p.x, 0.), front = uAt + h0 + creep,
    back = uAt + height(p.x, 1.) * .8 + tilt + creep;
  float slope = (height(p.x + 1.5, 0.) - height(p.x - 1.5, 0.)) / 3.;
  // The light on the surface is never quite even along it.
  float sheen = .5 + .3 * sin(p.x * 9.4 / uSize.x + 1. + uTime * .21)
    + .2 * sin(p.x * 21. / uSize.x - uTime * .13);

  // Where the time is written the light on the surface is turned down, and comes up again slowly
  // beside it. Large numerals need less of that than small ones.
  float hush = max(
    quiet(p, uWords[0]) * mix(.72, .36, smoothstep(30., 62., uWords[0].w - uWords[0].z)),
    quiet(p, uWords[1]) * .95);

  // Under the surface, through the front glass: light goes into it only so far.
  // Full to the brim there is no surface for it to come in by.
  float d = max(front - p.y, 0.) + uSize.y * smoothstep(1.5, 0., uSize.y - uAt),
    round_ = min(uRound, uSize.y * .5),
    thick = wall < round_ ? sqrt(max(0., 1. - pow(1. - wall / round_, 2.))) : 1.,
    // Shallow water has as little light in it as it has depth.
    dark = 1. - exp(-d / min(uSize.y * .055 + 3.2, .8 + uAt * .3));
  thick = mix(1., thick, uGlass);
  vec3 body = mix(mix(cLight, cBody, max(hush, .26 * uGlass)), cBody, smoothstep(0., .75, dark));
  body = mix(body, cDeep, smoothstep(0., uSize.y * .8, d) * mix(.6, 1., smoothstep(0., 1., thick)));
  // A crest gathers light under it, and a hollow spreads it, for as far as the light goes.
  float reach = min(uSize.y * .3, 26.), in_ = reach * (1. - exp(-d / reach)), bx = p.x - in_ * .2,
    wide = 5. + reach * .45 + d * .35;
  float bend = -(height(bx + wide, .3) - 2. * height(bx, .3) + height(bx - wide, .3))
    / (wide * wide) * in_ * 5.;
  bend = bend / (1. + abs(bend)) * exp(-d / reach);
  body = mix(body, cLight, smoothstep(0., 1., bend) * .24);
  body = mix(body, cDeep, smoothstep(0., 1., -bend) * .24);

  // The surface's own face, from the front glass to the back one.
  vec3 top = cTop;
  float face = 0., crown = max(back, front);
  if (p.y > front - e && p.y < crown + 2. * e) {
    float z = 1., last = front;
    for (int i = 1; i <= 12; i++) {
      float zi = float(i) / 12., y = uAt + height(p.x, zi) * mix(1., .8, zi) + zi * tilt + creep;
      if (y >= p.y) { z = clamp(zi - (y - p.y) / max(y - last, 1e-3) / 12., 0., 1.); break; }
      last = y;
    }
    face = smoothstep(e, -e, p.y - crown);
    // It turns towards the light behind, or away from it.
    float turn = (height(p.x, min(z + .15, 1.)) - height(p.x, max(z - .15, 0.))) / .3 * .1
      + (height(p.x + 2., z) - height(p.x - 2., z)) / 4. * .5;
    float lit = .04 * sheen + turn / (1. + abs(turn)) * .8;
    top = mix(cTop, mix(cLine, cLight, uGlass), clamp(lit, 0., .5) * (1. - .6 * z) * (1. - hush));
    top = mix(top, cDeep, clamp(-lit, 0., .5));
    // The further back in dark glass, the less light comes from it; only its far edge has some.
    top.x *= 1. - mix(.07, .3, uGlass) * z;
    top = mix(top, cLine, .2 * (1. - hush) * smoothstep(1.6, .4, abs(crown - p.y)) * step(1., crown - front));
  }

  float under = smoothstep(-e, e, front - p.y), cover = max(face, under);
  vec3 c = mix(top, body, under);
  float edged = smoothstep(.4, 1.6, uAt) * smoothstep(.4, 1.6, uSize.y - uAt);
  // Its near edge is a fine line, faint where it lies flat and bright where it turns to the light.
  float lean = clamp(abs(slope) * 7., 0., 1.),
    near = (1. - smoothstep(.3, 1., abs(p.y - front + .3))) * edged;
  c = mix(c, cLine, near * mix(mix(.42, .24 + .14 * sheen, uGlass), .85, lean) * (1. - hush)
    * mix(1., smoothstep(-6., 14., uAt), uGlass));

  // Where it meets the glass.
  c = mix(c, cDeep, (1. - smoothstep(0., 2.2, wall)) * under * .4 * uGlass);
  c.x += (grain(gl_FragCoord.xy) - .5) / 200.;
  o = vec4(rgb(c) * cover, cover);
}`;

type Kit = {
  /** Safari before 17 has no WebGL off the page, so there it is a canvas never put on one. */
  canvas: OffscreenCanvas | HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  spots: Record<string, WebGLUniformLocation | null>;
};
/** Null once it is known that there is none to be had. */
let kit: Kit | null | undefined;
let lost = () => {};
/** Says what to do when every picture has to be drawn again. */
export const whenLost = (redraw: () => void) => (lost = redraw);

function build(): Kit | null {
  const how: WebGLContextAttributes = {
    alpha: true,
    antialias: false,
    depth: false,
    powerPreference: 'low-power',
    // Without a graphics chip the plainer drawing is the lighter one.
    failIfMajorPerformanceCaveat: true,
  };
  let canvas: Kit['canvas'] =
    typeof OffscreenCanvas === 'undefined'
      ? document.createElement('canvas')
      : new OffscreenCanvas(1, 1);
  let gl = canvas.getContext('webgl2', how) as WebGL2RenderingContext | null;
  if (!gl && !(canvas instanceof HTMLCanvasElement)) {
    canvas = document.createElement('canvas');
    gl = canvas.getContext('webgl2', how);
  }
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const spots: Kit['spots'] = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < count; i++) {
    const { name } = gl.getActiveUniform(program, i)!;
    spots[name] = gl.getUniformLocation(program, name);
  }
  // A graphics card that was reset, or asleep: the next picture starts over.
  canvas.addEventListener('webglcontextlost', () => {
    kit = undefined;
    setTimeout(() => lost(), 500);
  });
  return { canvas, gl, spots };
}

function shade({ canvas, gl, spots }: Kit, s: Scene) {
  if (canvas.width !== s.w) canvas.width = s.w;
  if (canvas.height !== s.h) canvas.height = s.h;
  gl.viewport(0, 0, s.w, s.h);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, COLS, ROWS, 0, gl.RED, gl.FLOAT, s.heights);
  gl.uniform2f(spots.uSize, s.W, s.H);
  gl.uniform1f(spots.uDpr, s.w / s.W);
  gl.uniform1f(spots.uAt, s.at);
  gl.uniform1f(spots.uTilt, s.tilt);
  gl.uniform1f(spots.uRound, s.round);
  gl.uniform1f(spots.uFlip, s.flip ? 1 : 0);
  gl.uniform1f(spots.uGlass, s.glass ? 1 : 0);
  gl.uniform1f(spots.uTime, s.time);
  gl.uniform3fv(spots.cLight, s.tones.light);
  gl.uniform3fv(spots.cBody, s.tones.body);
  gl.uniform3fv(spots.cDeep, s.tones.deep);
  gl.uniform3fv(spots.cTop, s.tones.top);
  gl.uniform3fv(spots.cLine, s.tones.line);
  gl.uniform4fv(spots['uWords[0]'], s.words);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

const css = ([l, a, b]: Lab) => `oklab(${l} ${a} ${b})`;
/** Without WebGL: the same surface and colours, without the light in it. */
function plain(ink: CanvasRenderingContext2D, s: Scene) {
  const { W, H } = s;
  ink.setTransform(s.w / W, 0, 0, s.h / H, 0, 0);
  ink.clearRect(0, 0, W, H);
  if (!s.flip) ink.transform(1, 0, 0, -1, 0, H);
  const surface = (row: number, up: number) => {
    ink.beginPath();
    for (let i = 0; i < COLS; i++)
      ink.lineTo((i / (COLS - 1)) * W, s.at + s.heights[row * COLS + i] + up);
  };
  const fill = (row: number, up: number, colour: string | CanvasGradient) => {
    surface(row, up);
    ink.lineTo(W, 0);
    ink.lineTo(0, 0);
    ink.fillStyle = colour;
    ink.fill();
  };
  if (s.at < H - 0.5) fill(ROWS - 1, s.tilt, css(s.tones.top));
  const into = ink.createLinearGradient(0, s.at, 0, 0);
  into.addColorStop(0, css(s.tones.light));
  into.addColorStop(0.35, css(s.tones.body));
  into.addColorStop(1, css(s.tones.deep));
  fill(0, 0, into);
  if (s.at < H - 0.5) {
    surface(0, -0.4);
    ink.strokeStyle = css(s.tones.line);
    ink.lineWidth = 0.9;
    ink.stroke();
  }
}

/** Draws a vessel on its canvas. */
export function paint(canvas: HTMLCanvasElement, scene: Scene) {
  if (kit === undefined) kit = build();
  const from = kit?.canvas;
  if (canvas.width !== scene.w) canvas.width = scene.w;
  if (canvas.height !== scene.h) canvas.height = scene.h;
  if (kit) shade(kit, scene);
  // Handed over where that can be, copied elsewhere. A canvas keeps the kind it began with.
  if (from && 'transferToImageBitmap' in from) {
    const shown = canvas.getContext('bitmaprenderer');
    if (shown) return shown.transferFromImageBitmap(from.transferToImageBitmap());
  }
  const ink = canvas.getContext('2d');
  if (ink && from) {
    ink.setTransform(1, 0, 0, 1, 0, 0);
    ink.clearRect(0, 0, scene.w, scene.h);
    ink.drawImage(from, 0, 0);
  } else if (ink) plain(ink, scene);
  else {
    // It began with a graphics card that is gone for good.
    const sheet = new OffscreenCanvas(scene.w, scene.h);
    plain(sheet.getContext('2d') as unknown as CanvasRenderingContext2D, scene);
    canvas.getContext('bitmaprenderer')?.transferFromImageBitmap(sheet.transferToImageBitmap());
  }
}
