// A sticker made of separate pieces (one per character or doodle), with the
// sticker paper computed live around them.
//
// Each piece is a small soft body: a textured mesh whose vertices are pulled
// towards a shape-matched pose (area kept, so a squash bulges sideways), towards
// their own node on the page (held hardest at the bottom, like a sticker stuck
// down at its base) and towards their neighbours. Pieces are tied to the pieces
// next to them, so when one lands or hops the others feel it.
//
// The paper is not part of the pieces. Every frame the pieces' coverage is
// blurred and cut at a low level, which grows a rounded rim around the ink;
// where two pieces come close their blurs add up and the rim bridges between
// them like something sticky, then necks and lets go as they part. The grey
// shadow is the same rim, offset.

export type Piece = {
  id: string;
  /** Image of this piece's ink alone, no white rim. SVG (URL or data URI) stays sharp at any size. */
  src: string;
  /** Glyphs are the main bodies; doodles are lighter and hang on a glyph. Default: glyph. */
  kind?: "glyph" | "doodle";
  /** Box in the drawing's own units. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Paint order. Default: order in the list. */
  z?: number;
  /** For a doodle: id of the glyph it hangs on. Default: the nearest. */
  attach?: string;
};

export type Sticker = {
  alt: string;
  width: number;
  height: number;
  /** The finished sticker as one flat image: layout box, fallback, and what screen readers get. */
  src: string;
  pieces: Piece[];
};

export type Tuning = {
  /** How hard pieces are pulled home and to each other. */
  spring: number;
  /** How quickly the wobble dies down, 1/s. */
  damping: number;
  /** Rim width, as a share of the tallest glyph. */
  paper: number;
  /** Stickiness of the rim: higher bridges sooner and stretches longer. */
  goo: number;
};
export const defaults: Tuning = { spring: 0.5, damping: 8, paper: 0.075, goo: 1 };

const STEP = 1 / 120;
const SHAPE = 560;
const HOME = 120;
const LOCAL = 1300;
const TIE = 150; // between neighbouring glyphs
const HOLD = 420; // a doodle to its glyph
const DRAG = 700;
const LINEAR = 0.45;
const PAD = 0.9; // canvas overhang, as a share of the wordmark height
const PAPER = [0.98, 0.973, 0.957]; // #FAF8F4
const SHADOW = 0.604; // #9A9A9A

const vertex = `attribute vec2 p;attribute vec2 t;uniform vec2 s;varying vec2 u;
void main(){u=t;gl_Position=vec4(p.x/s.x*2.-1.,1.-p.y/s.y*2.,0.,1.);}`;
const fragment = `precision highp float;varying vec2 u;uniform sampler2D i;
void main(){gl_FragColor=texture2D(i,u);}`;
const quad = `attribute vec2 a;varying vec2 u;void main(){u=a*.5+.5;gl_Position=vec4(a,0.,1.);}`;
// 25 taps spread over ±3 sigma; d is one tap step in texture space.
const blur = `precision highp float;varying vec2 u;uniform sampler2D i;uniform vec2 d;
void main(){float v=0.,w=0.;for(int k=-12;k<=12;k++){float x=float(k)/4.;float g=exp(-x*x*.5);
v+=g*texture2D(i,u+d*float(k)).a;w+=g;}gl_FragColor=vec4(v/w);}`;
const finish = `precision highp float;varying vec2 u;uniform sampler2D c;uniform sampler2D f;
uniform vec2 o;uniform float t;uniform float e;uniform vec3 pc;uniform float sc;
void main(){vec4 ink=texture2D(c,u);float p=smoothstep(t-e,t+e,texture2D(f,u).a);
float s=smoothstep(t-e,t+e,texture2D(f,u-o).a)*(1.-p);
gl_FragColor=ink+(1.-ink.a)*vec4(pc*p+vec3(sc)*s,p+s);}`;

// erfc, Abramowitz and Stegun 7.1.26.
function erfc(x: number) {
  const t = 1 / (1 + 0.3275911 * x);
  return t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-x * x);
}

type Part = Required<Omit<Piece, "attach">> & Pick<Piece, "attach">;
type Body = {
  piece: Part;
  tex: WebGLTexture;
  idx: WebGLBuffer;
  uv: WebGLBuffer;
  count: number;
  cols: number;
  rows: number;
  n: number;
  rest: Float32Array;
  pos: Float32Array;
  vel: Float32Array;
  mass: Float32Array;
  hold: Float32Array; // per-vertex home stiffness
  q: Float32Array;
  lap: Float32Array;
  total: number;
  inv: [number, number, number, number];
  rx: number; // rest centre of mass
  ry: number;
  mx: number; // current centre of mass
  my: number;
  delay: number; // seconds before it appears
  shown: boolean;
};

function program(gl: WebGLRenderingContext, vs: string, fs: string) {
  const prog = gl.createProgram()!;
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    gl.attachShader(prog, shader);
  }
  gl.linkProgram(prog);
  return gl.getProgramParameter(prog, gl.LINK_STATUS) ? prog : null;
}

function load(src: string) {
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  return img.decode().then(() => img);
}

type Target = { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number };
export type Engine = {
  play: () => void;
  tune: (next: Partial<Tuning>) => void;
  destroy: () => void;
};
export type EngineOptions = {
  tuning?: Partial<Tuning>;
  interactive?: boolean;
  /** The entrance waits for this as well as for the sticker to scroll into view. */
  ready?: Promise<unknown>;
};

/** Draws the live sticker over `box`, an image inside the positioned element `host`. */
export async function start(
  host: HTMLElement,
  box: HTMLImageElement,
  sticker: Sticker,
  { tuning, interactive = true, ready }: EngineOptions = {},
): Promise<Engine | null> {
  const tune: Tuning = { ...defaults, ...tuning };
  const plain = sticker.pieces.every((p) => p.kind === "doodle");
  const layers = {
    width: sticker.width,
    pieces: sticker.pieces.map((p, i): Part => ({ ...p, z: p.z ?? i, kind: plain ? "glyph" : (p.kind ?? "glyph") })),
  };
  if (!layers.pieces.length) return null;
  const images = await Promise.all(layers.pieces.map((p) => load(p.src)));
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, { position: "absolute", pointerEvents: "none", maxWidth: "none" });
  const gl = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: true });
  const prog = gl && program(gl, vertex, fragment);
  const blurProg = gl && program(gl, quad, blur);
  const finishProg = gl && program(gl, quad, finish);
  if (!gl || !prog || !blurProg || !finishProg) return null;
  host.append(canvas);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const posBuf = gl.createBuffer();
  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, "p");
  const aUv = gl.getAttribLocation(prog, "t");
  const uSize = gl.getUniformLocation(prog, "s");
  const aBlur = gl.getAttribLocation(blurProg, "a");
  const uStep = gl.getUniformLocation(blurProg, "d");
  const aFinish = gl.getAttribLocation(finishProg, "a");
  const u = (name: string) => gl.getUniformLocation(finishProg, name);
  const [uInk, uField, uOff, uCut, uEdge, uPaper, uShadow] = ["c", "f", "o", "t", "e", "pc", "sc"].map(u);

  function texture(w: number, h: number) {
    const tex = gl!.createTexture()!;
    gl!.bindTexture(gl!.TEXTURE_2D, tex);
    for (const [k, v] of [
      [gl!.TEXTURE_MIN_FILTER, gl!.LINEAR],
      [gl!.TEXTURE_MAG_FILTER, gl!.LINEAR],
      [gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE],
      [gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE],
    ])
      gl!.texParameteri(gl!.TEXTURE_2D, k, v);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, w, h, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, null);
    return tex;
  }
  function target(w: number, h: number): Target {
    const tex = texture(w, h);
    const fb = gl!.createFramebuffer()!;
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, fb);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, tex, 0);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    return { tex, fb, w, h };
  }
  let ink: Target | null = null, fieldA: Target | null = null, fieldB: Target | null = null;
  let tallest = 0, dpr = 1;

  let bodies: Body[] = [];
  let entered = false;
  // A grabbed piece: the vertices near the grab point follow the pointer.
  let grab: { b: Body; w: Float32Array; at: Float32Array; x: number; y: number; tx: number; ty: number } | null = null;
  let ties: [Body, Body, number][] = [];
  let W = 0, H = 0, cw = 0, ch = 0, padL = 0, padR = 0, padY = 0, padB = 0, scale = 1;
  let spring = tune.spring;

  function build() {
    for (const b of bodies) {
      gl!.deleteTexture(b.tex);
      gl!.deleteBuffer(b.idx);
      gl!.deleteBuffer(b.uv);
    }
    W = box.clientWidth;
    H = box.clientHeight;
    if (!W || !H) return false;
    scale = W / layers.width;
    dpr = Math.min(devicePixelRatio || 1, 3);
    const rect = host.getBoundingClientRect();
    const page = document.documentElement.clientWidth;
    // Room for the wobble and for pulling pieces out, but never past the
    // sides or the top of the page (padY is the room above).
    const reach = H * PAD;
    // The canvas starts and ends on whole device pixels; anywhere in between
    // the browser would resample it and the ink would go soft.
    const top = rect.top + scrollY;
    const up = (v: number) => Math.ceil(v * dpr - 0.01) / dpr, down = (v: number) => Math.floor(v * dpr + 0.01) / dpr;
    padY = top - up(Math.max(0, top - reach));
    padB = down(top + H + reach) - top - H;
    padL = rect.left - up(Math.max(0, rect.left - reach));
    padR = down(Math.min(page, rect.left + W + reach)) - rect.left - W;
    cw = W + padL + padR;
    ch = H + padY + padB;
    Object.assign(canvas.style, { left: `${-padL}px`, top: `${-padY}px`, width: `${cw}px`, height: `${ch}px` });
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    for (const t of [ink, fieldA, fieldB])
      if (t) {
        gl!.deleteTexture(t.tex);
        gl!.deleteFramebuffer(t.fb);
      }
    ink = target(canvas.width, canvas.height);
    fieldA = fieldB = null;
    gl!.useProgram(prog);
    gl!.uniform2f(uSize, cw, ch);
    tallest = Math.max(...layers.pieces.filter((p) => p.kind === "glyph").map((p) => p.h)) * scale;

    const order = layers.pieces
      .map((piece, i) => ({ piece, img: images[i] }))
      .sort((a, b) => a.piece.z - b.piece.z);
    // Glyphs appear left to right, row by row; a doodle comes with its glyph.
    const glyphs = layers.pieces.filter((p) => p.kind === "glyph").sort((a, b) => a.y + a.h * 0.5 > b.y + b.h * 1.1 ? 1 : b.y + b.h * 0.5 > a.y + a.h * 1.1 ? -1 : a.x - b.x);
    const turn = (p: Part) => {
      const at = glyphs.indexOf(p.kind === "glyph" ? p : glyphs.find((g) => g.id === p.attach) ?? glyphs[glyphs.length - 1]);
      return at * 0.11 + (p.kind === "doodle" ? 0.16 : 0);
    };

    bodies = order.map(({ piece, img }) => {
      // Whole device pixels again, so a resting piece is drawn texel for pixel.
      const snap = (v: number) => Math.round(v * dpr) / dpr;
      const pw = Math.max(1 / dpr, snap(piece.w * scale)), ph = Math.max(1 / dpr, snap(piece.h * scale));
      const tex = gl!.createTexture()!;
      gl!.bindTexture(gl!.TEXTURE_2D, tex);
      for (const [k, v] of [
        [gl!.TEXTURE_MIN_FILTER, gl!.LINEAR],
        [gl!.TEXTURE_MAG_FILTER, gl!.LINEAR],
        [gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE],
        [gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE],
      ])
        gl!.texParameteri(gl!.TEXTURE_2D, k, v);
      const c = document.createElement("canvas");
      c.width = Math.round(pw * dpr);
      c.height = Math.round(ph * dpr);
      const c2 = c.getContext("2d")!;
      c2.imageSmoothingQuality = "high";
      c2.drawImage(img, 0, 0, c.width, c.height);
      gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, c);

      const cols = Math.max(5, Math.min(12, Math.round(pw / 12)));
      const rows = Math.max(5, Math.min(12, Math.round(ph / 12)));
      const n = cols * rows;
      const probe = document.createElement("canvas");
      probe.width = cols;
      probe.height = rows;
      const pc = probe.getContext("2d", { willReadFrequently: true })!;
      pc.drawImage(img, 0, 0, cols, rows);
      const alpha = pc.getImageData(0, 0, cols, rows).data;

      const rest = new Float32Array(n * 2), uv = new Float32Array(n * 2);
      const mass = new Float32Array(n), hold = new Float32Array(n);
      let total = 0, rx = 0, ry = 0;
      const ox = snap(padL + piece.x * scale), oy = snap(padY + piece.y * scale);
      const loose = piece.kind === "doodle" ? 0.35 : 1;
      const lift = (v: number) => HOME * loose * (0.35 + 1.3 * v * v);
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const k = j * cols + i;
          uv[k * 2] = i / (cols - 1);
          uv[k * 2 + 1] = j / (rows - 1);
          rest[k * 2] = ox + uv[k * 2] * pw;
          rest[k * 2 + 1] = oy + uv[k * 2 + 1] * ph;
          mass[k] = 0.05 + alpha[k * 4 + 3] / 255;
          hold[k] = lift(uv[k * 2 + 1]);
          total += mass[k];
          rx += mass[k] * rest[k * 2];
          ry += mass[k] * rest[k * 2 + 1];
        }
      rx /= total;
      ry /= total;
      const q = new Float32Array(n * 2);
      let a = 0, b = 0, d = 0;
      for (let k = 0; k < n; k++) {
        const qx = (q[k * 2] = rest[k * 2] - rx), qy = (q[k * 2 + 1] = rest[k * 2 + 1] - ry);
        a += mass[k] * qx * qx;
        b += mass[k] * qx * qy;
        d += mass[k] * qy * qy;
      }
      const det = a * d - b * b;
      const idx = new Uint16Array((cols - 1) * (rows - 1) * 6);
      let o = 0;
      for (let j = 0; j < rows - 1; j++)
        for (let i = 0; i < cols - 1; i++) {
          const k = j * cols + i;
          idx.set([k, k + 1, k + cols, k + 1, k + cols + 1, k + cols], o);
          o += 6;
        }
      const ib = gl!.createBuffer()!;
      gl!.bindBuffer(gl!.ELEMENT_ARRAY_BUFFER, ib);
      gl!.bufferData(gl!.ELEMENT_ARRAY_BUFFER, idx, gl!.STATIC_DRAW);
      const ub = gl!.createBuffer()!;
      gl!.bindBuffer(gl!.ARRAY_BUFFER, ub);
      gl!.bufferData(gl!.ARRAY_BUFFER, uv, gl!.STATIC_DRAW);
      return {
        piece, tex, idx: ib, uv: ub, count: idx.length, cols, rows, n,
        rest, pos: rest.slice(), vel: new Float32Array(n * 2), mass, hold, q,
        lap: new Float32Array(n * 2), total,
        inv: [d / det, -b / det, -b / det, a / det] as [number, number, number, number],
        rx, ry, mx: rx, my: ry, delay: turn(piece), shown: entered && !entering,
      };
    });

    // Glyphs whose boxes touch are tied together; doodles hang on their glyph.
    ties = [];
    const byId = new Map(bodies.map((b) => [b.piece.id, b]));
    const glyphBodies = bodies.filter((b) => b.piece.kind === "glyph");
    const near = 0.35 * Math.max(...glyphBodies.map((b) => b.piece.h));
    for (const [i, a] of glyphBodies.entries())
      for (const b of glyphBodies.slice(i + 1)) {
        const A = a.piece, B = b.piece;
        const gap = Math.max(A.x - (B.x + B.w), B.x - (A.x + A.w), A.y - (B.y + B.h), B.y - (A.y + A.h));
        if (gap < near) ties.push([a, b, 1]);
      }
    for (const b of bodies)
      if (b.piece.kind === "doodle") {
        const to = byId.get(b.piece.attach ?? "") ?? glyphBodies.reduce((m, g) => (Math.hypot(g.rx - b.rx, g.ry - b.ry) < Math.hypot(m.rx - b.rx, m.ry - b.ry) ? g : m));
        ties.push([b, to, HOLD / TIE]);
      }
    return true;
  }

  function centre(b: Body) {
    let mx = 0, my = 0;
    for (let k = 0; k < b.n; k++) {
      mx += b.mass[k] * b.pos[k * 2];
      my += b.mass[k] * b.pos[k * 2 + 1];
    }
    b.mx = mx / b.total;
    b.my = my / b.total;
  }

  function step(dt: number) {
    for (const b of bodies) centre(b);
    // Ties: each piece is pushed towards keeping its rest offset to its neighbours.
    const pull = new Map<Body, [number, number]>();
    for (const b of bodies) pull.set(b, [0, 0]);
    for (const [a, b, share] of ties) {
      if (!a.shown || !b.shown) continue;
      const k = TIE * share * spring;
      const ex = b.mx - a.mx - (b.rx - a.rx), ey = b.my - a.my - (b.ry - a.ry);
      const fa = pull.get(a)!, fb = pull.get(b)!;
      fa[0] += k * ex;
      fa[1] += k * ey;
      fb[0] -= k * ex;
      fb[1] -= k * ey;
    }
    const damp = Math.exp(-tune.damping * dt);
    const shape = SHAPE * (0.5 + 0.5 * spring);
    let move = 0;
    for (const b of bodies) {
      if (!b.shown) continue;
      const { n, cols, rows, pos, vel, rest, q, mass, lap, hold } = b;
      let a00 = 0, a01 = 0, a10 = 0, a11 = 0;
      for (let k = 0; k < n; k++) {
        const m = mass[k], ex = pos[k * 2] - b.mx, ey = pos[k * 2 + 1] - b.my;
        a00 += m * ex * q[k * 2];
        a01 += m * ex * q[k * 2 + 1];
        a10 += m * ey * q[k * 2];
        a11 += m * ey * q[k * 2 + 1];
      }
      const th = Math.atan2(a10 - a01, a00 + a11), cs = Math.cos(th), sn = Math.sin(th);
      const [i0, i1, i2, i3] = b.inv;
      let t00 = a00 * i0 + a01 * i2, t01 = a00 * i1 + a01 * i3, t10 = a10 * i0 + a11 * i2, t11 = a10 * i1 + a11 * i3;
      const det = t00 * t11 - t01 * t10;
      const s = det > 1e-4 ? 1 / Math.sqrt(det) : 0;
      t00 = LINEAR * t00 * s + (1 - LINEAR) * cs;
      t01 = LINEAR * t01 * s - (1 - LINEAR) * sn;
      t10 = LINEAR * t10 * s + (1 - LINEAR) * sn;
      t11 = LINEAR * t11 * s + (1 - LINEAR) * cs;
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const k = j * cols + i;
          let sx = 0, sy = 0, c = 0;
          for (const o of [i > 0 ? -1 : 0, i < cols - 1 ? 1 : 0, j > 0 ? -cols : 0, j < rows - 1 ? cols : 0]) {
            if (!o) continue;
            sx += pos[(k + o) * 2] - rest[(k + o) * 2];
            sy += pos[(k + o) * 2 + 1] - rest[(k + o) * 2 + 1];
            c++;
          }
          lap[k * 2] = sx / c - (pos[k * 2] - rest[k * 2]);
          lap[k * 2 + 1] = sy / c - (pos[k * 2 + 1] - rest[k * 2 + 1]);
        }
      const [px, py] = pull.get(b)!;
      const held = grab?.b === b ? grab : null;
      for (let k = 0; k < n; k++) {
        const x = pos[k * 2], y = pos[k * 2 + 1];
        const gx = t00 * q[k * 2] + t01 * q[k * 2 + 1] + b.mx;
        const gy = t10 * q[k * 2] + t11 * q[k * 2 + 1] + b.my;
        let fx = shape * (gx - x) + spring * hold[k] * (rest[k * 2] - x) + LOCAL * lap[k * 2] + px;
        let fy = shape * (gy - y) + spring * hold[k] * (rest[k * 2 + 1] - y) + LOCAL * lap[k * 2 + 1] + py;
        if (held) {
          fx += DRAG * held.w[k] * (held.at[k * 2] + held.tx - held.x - x);
          fy += DRAG * held.w[k] * (held.at[k * 2 + 1] + held.ty - held.y - y);
        }
        vel[k * 2] = (vel[k * 2] + fx * dt) * damp;
        vel[k * 2 + 1] = (vel[k * 2 + 1] + fy * dt) * damp;
      }
      for (let k = 0; k < n * 2; k++) {
        pos[k] += vel[k] * dt;
        move = Math.max(move, Math.abs(vel[k]), Math.abs(pos[k] - rest[k]) * 40);
      }
    }
    return move;
  }

  function draw() {
    const g = gl!;
    if (!ink) return;
    // The blur runs at a size where it spans a few texels, so wide rims stay smooth.
    const rim = Math.max(1, tune.paper * tallest * dpr); // device px
    const spread = rim * tune.goo; // blur sigma, device px
    const shrink = Math.min(8, Math.max(2, Math.round(spread / 3)));
    const fw = Math.max(1, Math.ceil(canvas.width / shrink)), fh = Math.max(1, Math.ceil(canvas.height / shrink));
    if (!fieldA || !fieldB || fieldA.w !== fw || fieldA.h !== fh) {
      for (const t of [fieldA, fieldB])
        if (t) {
          g.deleteTexture(t.tex);
          g.deleteFramebuffer(t.fb);
        }
      fieldA = target(fw, fh);
      fieldB = target(fw, fh);
    }
    // 1. The ink of every piece, into its own texture.
    g.bindFramebuffer(g.FRAMEBUFFER, ink.fb);
    g.viewport(0, 0, ink.w, ink.h);
    g.clearColor(0, 0, 0, 0);
    g.clear(g.COLOR_BUFFER_BIT);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    g.useProgram(prog);
    g.disableVertexAttribArray(aBlur);
    g.enableVertexAttribArray(aPos);
    g.enableVertexAttribArray(aUv);
    for (const b of bodies) {
      if (!b.shown) continue;
      g.bindBuffer(g.ARRAY_BUFFER, b.uv);
      g.vertexAttribPointer(aUv, 2, g.FLOAT, false, 0, 0);
      g.bindBuffer(g.ARRAY_BUFFER, posBuf);
      g.bufferData(g.ARRAY_BUFFER, b.pos, g.STREAM_DRAW);
      g.vertexAttribPointer(aPos, 2, g.FLOAT, false, 0, 0);
      g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, b.idx);
      g.bindTexture(g.TEXTURE_2D, b.tex);
      g.drawElements(g.TRIANGLES, b.count, g.UNSIGNED_SHORT, 0);
    }
    g.disable(g.BLEND);
    g.disableVertexAttribArray(aPos);
    g.disableVertexAttribArray(aUv);

    // 2. Its coverage, blurred sideways then down.
    const tap = (3 * (spread / shrink)) / 12; // field px between taps
    g.useProgram(blurProg);
    g.bindBuffer(g.ARRAY_BUFFER, quadBuf);
    g.enableVertexAttribArray(aBlur);
    g.vertexAttribPointer(aBlur, 2, g.FLOAT, false, 0, 0);
    g.viewport(0, 0, fieldA.w, fieldA.h);
    g.bindFramebuffer(g.FRAMEBUFFER, fieldA.fb);
    g.bindTexture(g.TEXTURE_2D, ink.tex);
    g.uniform2f(uStep, tap / fieldA.w, 0);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    g.bindFramebuffer(g.FRAMEBUFFER, fieldB.fb);
    g.bindTexture(g.TEXTURE_2D, fieldA.tex);
    g.uniform2f(uStep, 0, tap / fieldA.h);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);

    // 3. Cut the blur where a straight edge would sit one rim away, lay paper and
    //    shadow under the ink.
    const x = 1 / tune.goo;
    const cut = 0.5 * erfc(x / Math.SQRT2);
    const edge = (0.8 * Math.exp((-x * x) / 2)) / (spread * Math.sqrt(2 * Math.PI));
    g.useProgram(finishProg);
    g.enableVertexAttribArray(aFinish);
    g.vertexAttribPointer(aFinish, 2, g.FLOAT, false, 0, 0);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.viewport(0, 0, canvas.width, canvas.height);
    g.activeTexture(g.TEXTURE1);
    g.bindTexture(g.TEXTURE_2D, fieldB.tex);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, ink.tex);
    g.uniform1i(uInk, 0);
    g.uniform1i(uField, 1);
    const shadow = Math.max(1.5, rim * 0.45);
    g.uniform2f(uOff, (shadow * 0.8) / canvas.width, -shadow / canvas.height);
    g.uniform1f(uCut, cut);
    g.uniform1f(uEdge, Math.max(edge, 0.004));
    g.uniform3f(uPaper, PAPER[0], PAPER[1], PAPER[2]);
    g.uniform1f(uShadow, SHADOW);
    g.clearColor(0, 0, 0, 0);
    g.clear(g.COLOR_BUFFER_BIT);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    g.disableVertexAttribArray(aFinish);
  }

  // Throw a piece off its node: lifted, stretched tall and thin, falling back.
  function launch(b: Body) {
    const lift = b.piece.h * scale * (b.piece.kind === "doodle" ? 0.5 : 0.75);
    for (let k = 0; k < b.n; k++) {
      const qx = b.rest[k * 2] - b.rx, qy = b.rest[k * 2 + 1] - b.ry;
      b.pos[k * 2] = b.rx + qx * 0.72;
      b.pos[k * 2 + 1] = b.ry + qy * 1.38 - lift;
      b.vel[k * 2] = 0;
      b.vel[k * 2 + 1] = lift * 4;
    }
    b.shown = true;
  }
  // A hop on the spot: squash down first, then spring up; neighbours feel it.
  function hop(b: Body, power = 1) {
    const ph = b.piece.h * scale;
    for (let k = 0; k < b.n; k++) {
      const qx = b.rest[k * 2] - b.rx, qy = b.rest[k * 2 + 1] - b.ry;
      b.vel[k * 2] += qx * 5 * power;
      b.vel[k * 2 + 1] += (-qy * 6 - ph * 3.2) * power;
    }
  }

  let frame = 0, last = 0, spare = 0, quiet = 0, clock = 0, entering = false;
  function tick(now: number) {
    frame = 0;
    const dt = last ? Math.min((now - last) / 1000, 0.1) : STEP;
    last = now;
    if (entering) {
      clock += dt;
      entering = false;
      for (const b of bodies)
        if (!b.shown) {
          if (clock >= b.delay) launch(b);
          else entering = true;
        }
    }
    spare = Math.min(spare + dt, STEP * 8);
    let move = 0;
    while (spare >= STEP) {
      move = step(STEP);
      spare -= STEP;
    }
    draw();
    quiet = move < 1.5 && !entering && !grab ? quiet + 1 : 0;
    if (quiet > 30) {
      for (const b of bodies) {
        b.pos.set(b.rest);
        b.vel.fill(0);
      }
      draw();
      last = 0;
      return;
    }
    frame = requestAnimationFrame(tick);
  }
  const wake = () => {
    quiet = 0;
    if (!frame) frame = requestAnimationFrame(tick);
  };

  function enter() {
    clock = 0;
    entering = true;
    for (const b of bodies) b.shown = false;
    wake();
  }

  const local = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) * cw) / r.width, ((e.clientY - r.top) * ch) / r.height];
  };
  const hit = (x: number, y: number) => {
    for (const b of [...bodies].reverse()) {
      const p = b.piece, l = padL + p.x * scale, t = padY + p.y * scale;
      if (b.shown && x >= l && x <= l + p.w * scale && y >= t && y <= t + p.h * scale) return b;
    }
    return null;
  };
  let hovered: Body | null = null;
  let moved = false;
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const [x, y] = local(e);
    const b = hit(x, y);
    if (!b) return;
    host.setPointerCapture(e.pointerId);
    const radius = Math.max(b.piece.w, b.piece.h) * scale * 0.55;
    const w = new Float32Array(b.n);
    for (let k = 0; k < b.n; k++) {
      const dx = b.pos[k * 2] - x, dy = b.pos[k * 2 + 1] - y;
      w[k] = Math.exp(-(dx * dx + dy * dy) / (radius * radius));
    }
    grab = { b, w, at: b.pos.slice(), x, y, tx: x, ty: y };
    moved = false;
    host.style.cursor = "grabbing";
    wake();
  };
  const onMove = (e: PointerEvent) => {
    const [x, y] = local(e);
    if (grab) {
      // Rubber band: the further it is pulled, the harder it resists.
      if (!e.buttons) return release();
      const dx = x - grab.x, dy = y - grab.y;
      if (Math.hypot(dx, dy) > 6) moved = true;
      // Rubber band that stiffens towards the canvas edge, so a piece and its
      // rim can be pulled right up to it but never cut off.
      const p = grab.b.piece, margin = tune.paper * tallest * 1.6 + 6;
      const room = (span: number) => Math.max(0, span - margin);
      const left = room(padL + p.x * scale), right = room(cw - padL - (p.x + p.w) * scale);
      const up = room(padY + p.y * scale), down = room(ch - padY - (p.y + p.h) * scale);
      const band = (d: number, lo: number, hi: number) =>
        d >= 0 ? hi * Math.tanh(d / (hi || 1)) : -lo * Math.tanh(-d / (lo || 1));
      grab.tx = grab.x + band(dx, left, right);
      grab.ty = grab.y + band(dy, up, down);
      wake();
      return;
    }
    if (e.pointerType !== "mouse") return;
    const b = hit(x, y);
    if (b && b !== hovered) {
      hop(b, 0.35);
      wake();
    }
    hovered = b;
  };
  const onLeave = () => (hovered = null);
  // Let go on any sign that the button is up: pointerup, a lost capture, or a
  // move with no button held (some trackpads drop the pointerup).
  function release(tap = false) {
    if (!grab) return;
    const b = grab.b;
    grab = null;
    host.style.cursor = "grab";
    if (tap && !moved) hop(b);
    wake();
  }
  const onUp = () => release(true);
  const onLost = () => release();
  const noDrag = (e: Event) => e.preventDefault();

  // Enter on first sight, once the page says it is ready.
  let visible = false, held = !!ready, gone = false;
  const tryEnter = () => {
    if (entered || !visible || held || gone) return;
    entered = true;
    enter();
  };
  const go = () => {
    held = false;
    tryEnter();
  };
  ready?.then(go, go);
  const seen = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    tryEnter();
  });
  const where = () => {
    const r = host.getBoundingClientRect();
    return [box.clientWidth, box.clientHeight, r.left.toFixed(1), (r.top + scrollY).toFixed(1), document.documentElement.clientWidth, devicePixelRatio].join(" ");
  };
  let edges = where();
  const refit = () => {
    const now = where();
    if (now === edges) return;
    edges = now;
    if (build()) {
      draw();
      wake();
    }
  };
  const resize = new ResizeObserver(refit);
  const lost = (e: Event) => {
    e.preventDefault();
    box.style.opacity = "";
    canvas.style.visibility = "hidden";
  };

  if (build()) {
    draw();
    box.style.opacity = "0";
  }
  const { cursor, touchAction } = host.style;
  if (interactive) {
    host.style.cursor = "grab";
    host.style.touchAction = "none";
    host.addEventListener("pointerdown", onDown);
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointercancel", onLost);
    host.addEventListener("lostpointercapture", onLost);
    window.addEventListener("pointerup", onLost);
    window.addEventListener("blur", onLost);
    host.addEventListener("pointerleave", onLeave);
    host.addEventListener("pointerup", onUp);
  }
  host.addEventListener("dragstart", noDrag);
  canvas.addEventListener("webglcontextlost", lost);
  seen.observe(host);
  resize.observe(box);
  resize.observe(document.documentElement);
  window.addEventListener("resize", refit); // also fires when moved to a screen of another density

  return {
    play: () => {
      entered = true;
      enter();
    },
    tune(next) {
      Object.assign(tune, next);
      spring = tune.spring;
      draw();
      wake();
    },
    destroy() {
      gone = true;
      cancelAnimationFrame(frame);
      seen.disconnect();
      resize.disconnect();
      window.removeEventListener("resize", refit);
      host.removeEventListener("pointerdown", onDown);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointercancel", onLost);
      host.removeEventListener("lostpointercapture", onLost);
      window.removeEventListener("pointerup", onLost);
      window.removeEventListener("blur", onLost);
      host.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("pointerup", onUp);
      host.removeEventListener("dragstart", noDrag);
      Object.assign(host.style, { cursor, touchAction });
      box.style.opacity = "";
      canvas.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
