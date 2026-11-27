/* a repository's history as a tower of time, in WebGL (three.js r170, vendor/, MIT). made from OWLOS Flight Radar's
 * history window (skills/project-showcase): the floor is a dial cut into the repository's parts (parts.js), the
 * height is time; a file is a thread rising from the commit that brought it to the one that took it away, thicker
 * the more of its lines were changed; a commit is a bead on the axis with curved light to each file it touched,
 * gathered through its part's gate, so what changed together shows; a version is a glass floor with its name.
 *
 * one version is lit at a time, the rest of the tower stands dim: while it plays the version being written, after
 * it the one picked. a part's name on the ground leaves that part alone. all of it lit at once was a white haze
 * where no structure showed (the radar's lesson).
 *
 * the data comes in while it is looked at (data/load.js): setModel() builds the tower again from what is there, on
 * the same floor plan, since the plan comes from the newest tree. a commit whose files are not here yet is a grey
 * bead alone; a version still coarse shows its comparison on its last commit, its light dashed.
 *
 * time can be stepped by hand (step, draw) for the video and the tests: nothing here reads the clock but the loop */

import * as THREE from '../vendor/three.module.js';
import { partsOf, CONTRAST, GONE, heat, WAITING, personColour } from './parts.js';

const R = 100;                                         // the floor's radius
const R0 = 20;                                         // where the files begin, out from the axis
const STEP_MAX = 3.4;                                  // a commit's height, at most
const HEIGHT_MAX = 460;                                // the tower's height, at most: a long history steps finer
const ARC_LIT = 1500;                                  // arcs lit at once at full light; more are fainter
const ARC_PIECES = 3e6;                                // the commits' lights in all, about: straight pieces
const TURN = 0.075;                                    // the tower's own slow turn while it plays, rad/s
const BG = '#03081a';
const LIT = 1;                                         // a thread's brightness in the version lit
const DIM = 0.36;                                      // and out of it: the tower as context, still read
const WHOLE = 0.6;                                     // the whole tower lit: in its colours, under the glow, so the
                                                       // last version alone blooms and the threads stay lines of light
const SPINE_R = 1.5;                                   // the spine's radius: a commit's stretch, coloured by its files
const SPRING = 2.6;                                   // the camera's spring, rad/s, critically damped: no overshoot

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return (h >>> 0) / 4294967296;
}

/* the playing time of each commit: a quiet stretch takes longer than a busy one, but by the log of how long it was,
 * so a year of nothing is a breath, not a minute. the whole film is 12 to 75 s, about 0.6 s a commit */
export function pace(commits) {
  if (!commits.length) {
    return 0;
  }
  const gaps = commits.map((c, i) => (i ? 0.25 + Math.log1p(Math.max(0, c.t - commits[i - 1].t) / 3600) : 0));
  const mean = gaps.reduce((a, b) => a + b, 0) / Math.max(1, commits.length - 1);
  const capped = gaps.map((g) => Math.min(g, mean * 6));   // a long quiet stays a gap one can see, not a minute
  const sum = capped.reduce((a, b) => a + b, 0) || 1;
  const total = clamp(commits.length * 0.6, 12, 75);
  let at = 0.6;
  commits.forEach((c, i) => {
    at += (capped[i] / sum) * total;
    c.at = at;
  });
  return at + 2;
}

/* critically damped: the fastest way to a target that never passes it */
function spring(s, target, dt) {
  const w = SPRING;
  const a = -w * w * (s.x - target) - 2 * w * s.v;
  s.v += a * dt;
  s.x += s.v * dt;
}

/* the files as threads need: each with its lives (from its adding to its taking out) and its touches */
function threadsOf(commits, partOf) {
  const files = new Map();
  commits.forEach((k, ci) => {
    k.touch = [];
    const touch = (path, op) => {
      let f = files.get(path);
      if (!f) {
        f = { path, part: partOf(path), lives: [], touches: [], total: 0 };
        files.set(path, f);
      }
      const life = f.lives[f.lives.length - 1];
      if (op !== 'D' && (!life || life.to !== null)) {
        f.lives.push({ from: ci, to: null });
      }
      if (op === 'D' && life && life.to === null) {
        life.to = ci;
      }
      const ln = k.lines.get(path);
      const n = ln ? ln.n : 0;
      f.total += n;
      const t = { ci, op, n, add: ln ? ln.add : 0, del: ln ? ln.del : 0, file: f, sum: f.total };
      f.touches.push(t);
      k.touch.push(t);
    };
    for (const [op, p, p2] of k.ops) {
      if (op === 'R' && p2) {
        touch(p, 'D');
        touch(p2, 'A');
      } else {
        touch(p, op);
      }
    }
  });
  return files;
}

/* the light from the commits to their files, in one line buffer drawn at once: which commit and part a line belongs
 * to is in the buffer, what is lit is in the uniforms. thousands of commits are one draw call */
const ARC_VS = `
attribute vec3 color;
attribute float aCommit;
attribute float aPart;
attribute float aDash;
uniform float uDone;
uniform float uLitFrom;
uniform float uLitTo;
uniform float uPart;
uniform float uHover;
uniform float uNew;
uniform float uLitK;
varying vec3 vColour;
varying float vAlpha;
varying float vDash;
void main() {
  bool seen = aCommit <= uDone + 0.5 && (uPart < -0.5 || abs(aPart - uPart) < 0.5);
  bool hover = abs(aCommit - uHover) < 0.5;
  bool lit = aCommit >= uLitFrom - 0.5 && aCommit <= uLitTo + 0.5;
  vAlpha = seen && (lit || hover) ? (hover ? 1.0 : abs(aCommit - uNew) < 0.5 ? 0.95 : 0.38 * uLitK) : 0.0;
  vColour = color;
  vDash = aDash;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const ARC_FS = `
varying vec3 vColour;
varying float vAlpha;
varying float vDash;
void main() {
  if (vAlpha <= 0.0 || (vDash > 0.0 && mod(vDash, 1.0) > 0.5)) {
    discard;
  }
  gl_FragColor = vec4(vColour * vAlpha, 1.0);
}`;

/* box: where the picture goes. hooks: onVersion(vi) when the version shown changes, onFocus({ v, part, moved }) when
 * what is lit or the camera changes, onParts(parts) when the floor's parts are known */
export function createTower(box, hooks = {}) {
  const canvas = document.createElement('canvas');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: Boolean(hooks.keepBuffer) });
  } catch {
    return null;                                       // no WebGL: the page says so
  }
  THREE.ColorManagement.enabled = false;               // the colours as written, the same in every pass
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'The repository\'s history as a tower: the floor cut into its parts, time rising, each file a thread, each commit a bead with light to the files it changed');
  const stage = document.createElement('div');           // the picture and the words over it; the views beside it
  stage.className = 'towerstage';
  box.appendChild(stage);
  stage.appendChild(canvas);
  const labels = document.createElement('div');
  labels.className = 'towerlabels';
  stage.appendChild(labels);
  const caption = document.createElement('div');
  caption.className = 'towercaption';
  stage.appendChild(caption);
  const tip = document.createElement('div');
  tip.className = 'growtip';
  tip.hidden = true;
  stage.appendChild(tip);
  const bar = document.createElement('div');
  bar.className = 'growbar';
  bar.innerHTML = '<button class="growplay" type="button">PLAY</button><input type="range" min="0" step="1" value="0" aria-label="Commits played">' +
    '<span class="growwhen"></span>';
  box.appendChild(bar);
  const hint = document.createElement('p');
  hint.className = 'growhint';
  box.appendChild(hint);
  /* the ways of looking at it, a button each on the left of the picture, keys 1 to 5: someone new to the tower gets
   * a good place to stand with one press, and a line under the picture says what the mouse does there */
  const VIEWS = [
    { id: 'side', name: 'SIDE', title: 'The whole tower from the side',
      hint: 'From the side: drag to turn it, the wheel to come closer, shift or the right button to go up and down. A click on a commit or a file holds it: its light, its files on the right, and the camera close round it; a second click lets it go.' },
    { id: 'along', name: 'ALONG', title: 'Beside the spine, one commit at a time',
      hint: 'Beside the spine: the wheel or the arrows go from commit to commit, and the light runs from it to the files it changed. Drag to look round it. A click goes to a commit.' },
    { id: 'slice', name: 'SLICE', title: 'Down onto a slice of time',
      hint: 'Down onto a slice of time: the wheel or the arrows move the slice through the history; each point is a file living then, in its part\'s colour, and the light goes to the files the commit of that moment changed. Drag to turn it.' },
    { id: 'follow', name: 'FOLLOW', title: 'The camera follows the top as it grows',
      hint: 'The camera follows the top as it grows and goes round it by itself. A drag holds it for a few seconds.' },
    { id: 'reset', name: 'RESET', title: 'Back to the whole tower from the side', hint: '' },
  ];
  const views = document.createElement('div');
  views.className = 'towerviews';
  views.setAttribute('role', 'toolbar');
  views.setAttribute('aria-label', 'Ways of looking at the tower');
  views.innerHTML = VIEWS.map((v, i) => `<button type="button" data-view="${v.id}" title="${v.title} (key ${i + 1})"><b>${i + 1}</b>${v.name}</button>`).join('') +
    '<button type="button" class="towerlight" data-light="1" aria-pressed="false" title="The whole tower lit, or only what is active: the version being written, a floor, a person, a held commit (key L)"><b>L</b>ALL LIT</button>';
  const lightBtn = views.querySelector('[data-light]');
  box.insertBefore(views, stage);
  const playBtn = bar.querySelector('button');
  const range = bar.querySelector('input');
  const when = bar.querySelector('.growwhen');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const full = () => Boolean(box.closest('.win.maxed'));
  const fills = () => box.classList.contains('fill');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG);
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 6000);
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const col = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);
  const lineMat = (hex, o) => new THREE.LineBasicMaterial({ color: col(hex), opacity: o, ...additive });

  // the dial on the ground, the same for every repository: rings and the ring of degrees
  for (const r of [R0, 40, 60, 80, R]) {
    const pts = [];
    for (let i = 0; i <= 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat('#2a6aa5', r === R ? 0.8 : 0.35)));
  }
  {
    const pts = [];
    for (let d = 0; d < 360; d += 5) {
      const a = (d * Math.PI) / 180;
      const r2 = R + (d % 30 ? 9 : 13);
      pts.push(new THREE.Vector3(Math.cos(a) * (R + 6), 0, Math.sin(a) * (R + 6)), new THREE.Vector3(Math.cos(a) * r2, 0, Math.sin(a) * r2));
    }
    scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), lineMat('#1d4a78', 0.9)));
  }

  // the top: the glass of now, rising, and the beam turning on it
  const nowRim = new THREE.Line(new THREE.BufferGeometry().setFromPoints(
    Array.from({ length: 161 }, (v, k) => new THREE.Vector3(Math.cos((k / 160) * Math.PI * 2) * R, 0, Math.sin((k / 160) * Math.PI * 2) * R))),
  lineMat('#bff3ff', 0.7));
  scene.add(nowRim);
  const beam = (() => {
    const n = 40;
    const width = 0.9;
    const p = [0, 0, 0];
    const cl = [0.36, 0.88, 1, 0];
    for (let k = 0; k <= n; k++) {
      const a = -width + (k / n) * width;
      p.push(Math.cos(a) * R, 0, Math.sin(a) * R);
      const e = Math.pow(k / n, 3);
      cl.push(0.36 + 0.4 * e, 0.88 + 0.08 * e, 1, 0.24 * e);
    }
    const idx = [];
    for (let k = 1; k <= n; k++) {
      idx.push(0, k, k + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 4));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, ...additive }));
    scene.add(m);
    return m;
  })();

  // the sparks running out along the newest commit's light
  const dot = document.createElement('canvas');
  dot.width = 64;
  dot.height = 64;
  {
    const d = dot.getContext('2d');
    const gr = d.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.25, 'rgba(255,255,255,.5)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    d.fillStyle = gr;
    d.fillRect(0, 0, 64, 64);
  }
  const dotTex = new THREE.CanvasTexture(dot);
  const SPARKS = 200;
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(SPARKS * 3), 3));
  sparkGeo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(SPARKS * 3), 3));
  const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ size: 7, map: dotTex, vertexColors: true, sizeAttenuation: true, ...additive }));
  sparks.frustumCulled = false;
  scene.add(sparks);

  const arcMat = new THREE.ShaderMaterial({
    vertexShader: ARC_VS, fragmentShader: ARC_FS, ...additive,
    uniforms: { uDone: { value: -1 }, uLitFrom: { value: 0 }, uLitTo: { value: -1 }, uPart: { value: -1 }, uHover: { value: -9 }, uNew: { value: -9 }, uLitK: { value: 1 } },
  });

  /* ---- the bloom: the picture drawn to a texture, its bright light blurred small twice, laid over it. only what
   * is lit is bright enough to bloom: the dim tower stays sharp ---- */
  const vs = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const quadMat = (fs, uniforms) => new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false });
  const bright = quadMat('uniform sampler2D tex; uniform float uFrom; varying vec2 vUv; void main() { vec3 c = texture2D(tex, vUv).rgb;' +
    ' gl_FragColor = vec4(max(c - vec3(uFrom), vec3(0.0)), 1.0); }', { tex: { value: null }, uFrom: { value: 0.38 } });
  const blur = quadMat('uniform sampler2D tex; uniform vec2 dir; varying vec2 vUv; void main() {' +
    ' vec3 c = texture2D(tex, vUv).rgb * 0.2270;' +
    ' c += (texture2D(tex, vUv + dir * 1.3846).rgb + texture2D(tex, vUv - dir * 1.3846).rgb) * 0.3162;' +
    ' c += (texture2D(tex, vUv + dir * 3.2308).rgb + texture2D(tex, vUv - dir * 3.2308).rgb) * 0.0703;' +
    ' gl_FragColor = vec4(c, 1.0); }', { tex: { value: null }, dir: { value: new THREE.Vector2() } });
  const mix = quadMat('uniform sampler2D tex; uniform sampler2D glow; uniform sampler2D glow2; uniform float uGlow; varying vec2 vUv; void main() {' +
    ' vec3 c = texture2D(tex, vUv).rgb + (texture2D(glow, vUv).rgb * 0.8 + texture2D(glow2, vUv).rgb * 0.7) * uGlow;' +
    ' gl_FragColor = vec4(c, 1.0); }', { tex: { value: null }, glow: { value: null }, glow2: { value: null }, uGlow: { value: 1 } });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bright);
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const rtOpt = { type: THREE.HalfFloatType, depthBuffer: false };
  const rtScene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const rtA = new THREE.WebGLRenderTarget(4, 4, rtOpt);
  const rtB = new THREE.WebGLRenderTarget(4, 4, rtOpt);
  const rtC = new THREE.WebGLRenderTarget(4, 4, rtOpt);
  const rtD = new THREE.WebGLRenderTarget(4, 4, rtOpt);
  function pass(mat, target) {
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  }
  function blurInto(src, tmp, w, h, spread) {
    blur.uniforms.tex.value = src.texture;
    blur.uniforms.dir.value.set(spread / w, 0);
    pass(blur, tmp);
    blur.uniforms.tex.value = tmp.texture;
    blur.uniforms.dir.value.set(0, spread / h);
    pass(blur, src);
  }

  /* ---- what is drawn of the data, built again by setModel ---- */
  let world = null;                                    // the three.js group of this model's things
  let commits = [];
  let versions = [];
  let parts = [];
  const partsNow = () => parts;
  let sectors = [];
  let files = new Map();
  let segs = [];
  let touches = [];
  let segsFrom = [];                                   // per commit, the threads' stretches that begin there
  let segsTo = [];                                     // and those that end there
  // what the instances were last placed for: the same again, and only what moves is set (placeAll())
  let placed = { segs: '', beads: '', hubs: '', done: -1, yNow: NaN, slice: false, v: -2 };
  let openSegs = new Set();                            // stretches shown whose top is the glass of now
  let floors = [];
  let partLabels = [];
  let threads = null;
  let beads = null;
  let hubs = null;
  let alive = null;                                    // a dot for each file, seen in the slice of time
  let fileList = [];
  let glass = [];
  let STEP = STEP_MAX;
  let END = 0;
  let title = '';
  let width = 'birth';                                 // the files' distance from the axis: 'birth' or 'even'
  let skin = true;                                     // the outline of the tower's width
  let skinLines = null;
  let skinSteps = [];
  let reach = new Float32Array(0);                     // how far out the files come by each commit
  let arcsTo = new Float64Array(1);                    // the arcs of the commits before each: how many are lit at once
  let lastModel = null;
  /* how it looks, changed by options(): the page's SETTINGS, kept and shared as a file */
  const look = { glow: 1, glowFrom: 0.38, dim: DIM, background: BG, turn: 1, beam: true, sparks: true, names: true, labels: true,
    spine: 'heat', partColours: {}, contrast: false, calmWheel: false, grow: 'version', atEnd: 'all' };
  let people = [];                                     // [{ who, n, colour }], the most commits first
  let colourOf = new Map();                            // a person's name: their colour
  const shown2 = [];                                   // the names in the air: { who, ci, at, el }
  const rimK = { x: 1, v: 0 };                         // the glass of now as wide as the files so far, on a spring

  let W = 0;
  let H = 0;
  let fixed = null;                                    // { w, h } when the video sets the size
  let now = 0;                                         // seconds of playing
  let done = -1;                                       // the last commit come
  let yNow = 0;                                        // the top, eased up to it
  let verShown = -1;
  let playing = false;
  let turning = 0;
  const focus = { v: -1, part: -1, who: '' };
  const litV = () => (focus.v >= 0 ? focus.v : verShown);
  /* one version lit, or the whole tower: a switch the person sees (ALL LIT, among the views) and the tower moves by
   * itself. studying a layer wants it alone; looking at the whole, and a film, want it all. so it goes off when the
   * tower starts growing (look.grow 'all': on), on when it has grown (look.atEnd 'version': stays off), off when a
   * commit is held, a floor or a person picked; and the person turns it on or off by hand whenever they like */
  const whole = { x: 0 };
  let wholeOn = false;
  const wholeWanted = () => wholeOn;
  const wholeK = () => Math.round(whole.x * 20) / 20;
  const cam = { az: -2.2, el: 0.42, userAt: -1e9 };
  const camE = { x: 0.42, v: 0 };                      // the elevation, on its spring: a change of view glides
  let mode = 'side';
  const EL = { side: 0.42, along: 0.62, slice: 1.48, follow: 0.5 };
  const camY = { x: 40, v: 0 };
  const camD = { x: 430, v: 0 };
  const view = { zoom: 1, lift: 0 };
  let clock = 0;                                       // the tower's own time: the loop's or the video's
  let hoverCommit = -1;
  let pinned = -1;                                     // a commit clicked from the side: its light stays on
  let toldCommit = -1;                                 // the commit in focus the page was last told of
  /* a commit as the page shows it: its words, who, when, and its files by part */
  function commitInfo(c) {
    const byPart = parts.map((p) => ({ name: p.name, colour: p.colour, add: 0, del: 0, n: 0 }));
    for (const t of c.touch) {
      const b = byPart[t.file.part];
      b.add += t.add;
      b.del += t.del;
      b.n++;
    }
    return { sha: c.sha, t: c.t, who: c.who, subject: c.subject, detail: c.detail, coarse: c.coarse, coarseOf: c.coarseOf,
      heat: heat(c.touch.length), byPart: byPart.filter((b) => b.n),
      files: c.touch.map((t) => ({ path: t.file.path, op: t.op, add: t.add, del: t.del, colour: t.op === 'D' ? GONE : parts[t.file.part].colour })) };
  }
  let dragging = false;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v3 = new THREE.Vector3();
  const s3 = new THREE.Vector3();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);

  function dispose(obj) {
    obj.traverse((o) => {
      if (o.geometry) {
        o.geometry.dispose();
      }
      if (o.material && o.material !== arcMat) {
        o.material.dispose();
      }
    });
  }

  // a commit's light to one of its files: from the axis through its part's gate. made when it is wanted, not kept for
  // each of a big history's million touches
  function arcOf(c, t) {
    const f = t.file;
    const s = sectors[f.part];
    const lift = Math.max(0.6, STEP * 0.5);
    return new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, c.y, 0),
      new THREE.Vector3(Math.cos(s.mid) * R0 * 0.8, c.y + lift * 0.47, Math.sin(s.mid) * R0 * 0.8),
      new THREE.Vector3(Math.cos(f.a) * f.r * 0.55, c.y + lift * 0.65, Math.sin(f.a) * f.r * 0.55),
      new THREE.Vector3(f.x, c.y, f.z),
    ]);
  }

  function setModel(model) {
    lastModel = model;
    const wasEnd = done >= commits.length - 1;
    const wasDone = done;
    if (world) {
      scene.remove(world);
      dispose(world);
    }
    clearNames();
    labels.textContent = '';
    world = new THREE.Group();
    scene.add(world);
    title = model.title || '';
    commits = model.commits;
    versions = model.versions;
    const n = commits.length;
    // the height is the playing time: a busy stretch rises by its commits, a quiet year by the log of how long it was
    // (pace), so the floors stand where the years and versions are, and the camera rises evenly while it plays
    END = pace(commits);
    const tall = Math.min(HEIGHT_MAX, Math.max(1, n - 1) * STEP_MAX);
    STEP = tall / Math.max(1, n - 1);
    const t0 = n ? commits[0].at : 0;
    const span = n > 1 ? commits[n - 1].at - t0 : 1;
    commits.forEach((c) => {
      c.y = ((c.at - t0) / (span || 1)) * tall;
    });
    // a commit's bead as big as the room between it and its neighbours: where commits come thick the beads are small,
    // and the axis stays a string of beads, not one bar
    commits.forEach((c, i) => {
      const below = i ? c.y - commits[i - 1].y : Infinity;
      const above = i < n - 1 ? commits[i + 1].y - c.y : Infinity;
      const gap = Math.min(below, above);
      c.room = clamp(Number.isFinite(gap) ? gap * 0.42 : 1, 0.12, 1.6);
    });
    // a commit's stretch of the spine: halfway to its neighbours, a step at the ends
    commits.forEach((c, i) => {
      c.y0 = i ? (commits[i - 1].y + c.y) / 2 : Math.max(0, c.y - STEP / 2);
      c.y1 = i < n - 1 ? (c.y + commits[i + 1].y) / 2 : c.y + STEP / 2;
    });
    // a version a span of commits, each commit knows its own
    let vi = 0;
    commits.forEach((c, i) => {
      while (vi < versions.length - 1 && versions[vi].ci < i) {
        vi++;
      }
      c.vi = versions.length ? vi : -1;
    });

    // the floor plan, from the newest tree when there is one: it does not move as the commits come in
    const treeFiles = model.tree ? model.tree.files : [];
    // with no tree, the files living at the end: the repository as it is now, not every file it ever had. by all of them
    // rust-lang/rust was src/ and tests/ only, its old home, and compiler/ and library/ were lost in "the rest"
    const living = () => {
      const now = new Set();
      for (const c of commits) {
        for (const [op, a, b] of c.ops) {
          if (op === 'D' || op === 'R') {
            now.delete(a);
          }
          if (op !== 'D') {
            now.add(op === 'R' && b ? b : a);
          }
        }
      }
      return now.size ? now : new Set(commits.flatMap((c) => c.ops.map((o) => o[2] || o[1])));
    };
    const p = partsOf(treeFiles.length ? treeFiles : [...living()].map((path) => ({ path, size: 1 })));
    p.parts = p.parts.map((pt, i) => (look.contrast && !pt.rest && CONTRAST[i] ? { ...pt, colour: CONTRAST[i] } : pt));
    parts = p.parts.map((pt) => (look.partColours[pt.name] ? { ...pt, colour: look.partColours[pt.name] } : pt));
    // the people: by how many commits, each a colour of their own
    {
      const n2 = new Map();
      for (const c of commits) {
        n2.set(c.who, (n2.get(c.who) || 0) + 1);
      }
      people = [...n2].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([who, k], i) => ({ who, n: k, colour: personColour(i) }));
      colourOf = new Map(people.map((pp) => [pp.who, pp.colour]));
      if (focus.who && !colourOf.has(focus.who)) {
        focus.who = '';
      }
      if (hooks.onPeople) {
        hooks.onPeople(people);
      }
    }
    files = threadsOf(commits, p.of);
    for (const f of files.values()) {
      f.vers = new Set(f.touches.map((t) => commits[t.ci].vi));
    }
    // the width: a file's distance from the axis by when it came, the first files near the spine and the newest at
    // the edge, so the tower widens as the repository grows and its outline is the count of files over time. the
    // files spread over the floor's area evenly (the square root), and reach[i] is how far out the files come by
    // commit i. spread evenly instead, the files are where their names put them and the tower is a cylinder
    // a file first seen taken out (its adding not read yet, while the history comes in) has no life: its first touch
    const bornAt = (fl) => (fl.lives.length ? fl.lives[0].from : fl.touches.length ? fl.touches[0].ci : 0);
    const born = [...files.values()].sort((a, b) => bornAt(a) - bornAt(b) || a.path.localeCompare(b.path));
    const outAt = (k) => R0 + (R - R0) * (0.06 + 0.94 * Math.sqrt(k / Math.max(1, born.length)));
    const rOf = new Map();
    born.forEach((fl, k) => {
      rOf.set(fl.path, outAt(k + 0.5));
    });
    reach = new Float32Array(n);
    arcsTo = new Float64Array(n + 1);
    commits.forEach((c, i) => {
      arcsTo[i + 1] = arcsTo[i] + c.touch.length;
    });
    {
      let k = 0;
      for (let i = 0; i < n; i++) {
        while (k < born.length && bornAt(born[k]) <= i) {
          k++;
        }
        reach[i] = width === 'birth' ? Math.min(R, outAt(k) + 3) : R;
      }
    }
    const count = parts.map(() => 0);
    const laid = new Map();                            // the tree's files, a place each, in path order round their part
    for (const f of treeFiles) {
      count[p.of(f.path)]++;
    }
    for (const f of files.values()) {
      if (!treeFiles.length) {
        count[f.part]++;
      }
    }
    const GAP = 0.07;
    const weights = count.map((k) => (k ? Math.sqrt(k) + 1.5 : 0));
    const wsum = weights.reduce((a, b) => a + b, 0) || 1;
    const used = count.filter(Boolean).length;
    let a0 = -Math.PI / 2;
    sectors = parts.map((pt, i) => {
      const width = count[i] ? ((Math.PI * 2 - GAP * used) * weights[i]) / wsum : 0;
      const s = { start: a0, width, mid: a0 + width / 2 };
      a0 += width + (count[i] ? GAP : 0);
      return s;
    });
    const place = (path, i, k, of) => {
      const s = sectors[i];
      const a = s.start + ((k + 0.5) / of) * s.width;
      const r = width !== 'birth' ? R0 + (R - R0) * (0.12 + 0.88 * ((k * 0.6180339 + hash(path) * 0.2) % 1))
        : rOf.get(path) || R0 + (R - R0) * (0.94 + 0.06 * hash(path));   // in the tree, not yet in the history read: outside
      return { a, r, x: Math.cos(a) * r, z: Math.sin(a) * r };
    };
    const source = treeFiles.length ? treeFiles.map((f) => f.path) : [...files.keys()];
    for (let i = 0; i < parts.length; i++) {
      const mine = source.filter((path) => p.of(path) === i).sort((a, b) => a.localeCompare(b));
      mine.forEach((path, k) => {
        laid.set(path, place(path, i, k, mine.length));
      });
    }
    for (const f of files.values()) {                  // a file the tree no longer has: a place by its own number
      const at = laid.get(f.path) || (() => {
        const s = sectors[f.part];
        const a = s.start + (0.04 + 0.92 * hash(f.path)) * s.width;
        const r = width === 'birth' ? rOf.get(f.path) : R0 + (R - R0) * (0.12 + 0.88 * hash(`${f.path}#r`));
        return { a, r, x: Math.cos(a) * r, z: Math.sin(a) * r };
      })();
      Object.assign(f, at);
    }
    let maxSum = 1;                                    // not Math.max(...all): 187 thousand files overflow the stack
    for (const f of files.values()) {
      maxSum = Math.max(maxSum, f.total);
    }

    // the newest tree's whole shape on the ground, faint: every file a point in its part's colour
    if (treeFiles.length) {
      const pos = [];
      const cl = [];
      for (const f of treeFiles) {
        const at = laid.get(f.path);
        const c = col(parts[p.of(f.path)].colour, 0.32);
        pos.push(at.x, 0.05, at.z);
        cl.push(c.r, c.g, c.b);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
      world.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 2.2, map: dotTex, vertexColors: true, sizeAttenuation: true, ...additive })));
    }

    // the sectors' edges and a faint glass under each, in its part's colour
    const edges = [];
    sectors.forEach((s, i) => {
      if (count[i]) {
        for (const a of [s.start, s.start + s.width]) {
          edges.push(new THREE.Vector3(Math.cos(a) * R0, 0, Math.sin(a) * R0), new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R));
        }
      }
    });
    world.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(edges), lineMat('#1d4a78', 0.7)));
    glass = sectors.map((s, i) => {
      if (!count[i]) {
        return null;
      }
      const g = new THREE.RingGeometry(R0, R, 48, 1, s.start, s.width);
      g.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: col(parts[i].colour), opacity: 0.045, side: THREE.DoubleSide, ...additive }));
      world.add(m);
      return m;
    });

    // the threads, cut where each version begins, so a version lights only its own stretch of a file
    const starts = versions.map((v, i) => (i ? versions[i - 1].ci + 1 : 0)).filter((x) => x > 0);
    segs = [];
    for (const f of files.values()) {
      for (const life of f.lives) {
        const mine = f.touches.filter((t) => t.ci >= life.from && (life.to === null || t.ci <= life.to));
        mine.forEach((t, k) => {
          const next = mine[k + 1];
          const end = next ? next.ci : life.to;
          if (end !== null && end <= t.ci) {
            return;
          }
          const r = (0.22 + 1.3 * Math.sqrt(t.sum / maxSum)) * Math.min(1, 0.4 + STEP / STEP_MAX);
          let from = t.ci;
          for (const b of [...starts.filter((x) => x > t.ci && (end === null || x < end)), end]) {
            segs.push({ f, from, to: b, r });
            from = b;
          }
        });
      }
    }
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
    cyl.translate(0, 0.5, 0);
    threads = new THREE.InstancedMesh(cyl, new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, segs.length));
    threads.count = segs.length;
    threads.frustumCulled = false;
    world.add(threads);
    segsFrom = Array.from({ length: n }, () => []);
    segsTo = Array.from({ length: n }, () => []);
    segs.forEach((sg, i) => {
      segsFrom[sg.from].push(i);
      if (sg.to !== null) {
        segsTo[sg.to].push(i);
      }
    });
    placed = { segs: '', beads: '', hubs: '', done: -1, yNow: NaN, slice: false, v: -2 };

    // the beads: each touch on its thread, as big as how many lines it changed; the commits' beads on the axis
    touches = [];
    for (const f of files.values()) {
      for (const t of f.touches) {
        t.bi = touches.length;
        touches.push(t);
      }
    }
    const ball = new THREE.IcosahedronGeometry(1, 1);
    const fine = Math.min(1, 0.35 + STEP / STEP_MAX);
    beads = new THREE.InstancedMesh(ball, new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, touches.length));
    beads.count = touches.length;
    beads.frustumCulled = false;
    touches.forEach((t, i) => {
      t.size = Math.min(2.2, 0.35 + 0.2 * Math.log2(1 + t.n)) * fine;
      beads.setColorAt(i, t.op === 'D' ? col(GONE) : col(parts[t.file.part].colour).lerp(new THREE.Color('#ffffff'), 0.15));
    });
    world.add(beads);
    // the slice of time from above: a thread seen end on is nothing, so each living file is a dot on the glass of now
    fileList = [...files.values()];
    alive = new THREE.InstancedMesh(ball, new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, fileList.length));
    alive.count = fileList.length;
    alive.frustumCulled = false;
    fileList.forEach((fl, i) => {
      alive.setColorAt(i, col(parts[fl.part].colour, 0.8));
      alive.setMatrixAt(i, zero);
    });
    world.add(alive);
    const rod = new THREE.CylinderGeometry(1, 1, 1, 12, 1, false);
    rod.translate(0, 0.5, 0);
    hubs = new THREE.InstancedMesh(rod, new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, n));
    hubs.count = n;
    hubs.frustumCulled = false;
    world.add(hubs);

    // the light from each commit to its files, curved through its part's gate, in one buffer
    // a long history gets fewer pieces an arc, so the buffer stays near ARC_PIECES pieces in all: rust-lang/rust has
    // 1.4 million arcs, and 18 pieces each was 25 million, more than the tab's memory [measured]
    {
      let arcsN = 0;
      for (const c of commits) {
        arcsN += c.touch.length;
      }
      const pieces = clamp(Math.floor(ARC_PIECES / Math.max(1, arcsN)), 2, 18);
      const segN = arcsN * pieces;
      const pos = new Float32Array(segN * 6);
      const cl = new Float32Array(segN * 6);
      const ci = new Float32Array(segN * 2);
      const pa = new Float32Array(segN * 2);
      const dash = new Float32Array(segN * 2);
      const from = new THREE.Color();
      const c1 = new THREE.Color();
      let w = 0;
      commits.forEach((c, k) => {
        for (const t of c.touch) {
          const f = t.file;
          const pts = arcOf(c, t).getPoints(pieces);
          const to = col(t.op === 'D' ? GONE : parts[f.part].colour);
          from.copy(to).multiplyScalar(0.2);
          let along = 0;
          for (let j = 0; j < pts.length - 1; j++) {
            pos.set([pts[j].x, pts[j].y, pts[j].z, pts[j + 1].x, pts[j + 1].y, pts[j + 1].z], w * 6);
            c1.copy(from).lerp(to, j / (pts.length - 1));
            cl.set([c1.r, c1.g, c1.b], w * 6);
            c1.copy(from).lerp(to, (j + 1) / (pts.length - 1));
            cl.set([c1.r, c1.g, c1.b], w * 6 + 3);
            ci[w * 2] = k;
            ci[w * 2 + 1] = k;
            pa[w * 2] = f.part;
            pa[w * 2 + 1] = f.part;
            const d = pts[j].distanceTo(pts[j + 1]) / 3;
            dash[w * 2] = c.coarse ? along + 0.001 : 0;
            dash[w * 2 + 1] = c.coarse ? along + d : 0;
            along += d;
            w++;
          }
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(cl, 3));
      g.setAttribute('aCommit', new THREE.BufferAttribute(ci, 1));
      g.setAttribute('aPart', new THREE.BufferAttribute(pa, 1));
      g.setAttribute('aDash', new THREE.BufferAttribute(dash, 1));
      const arcs = new THREE.LineSegments(g, arcMat);
      arcs.frustumCulled = false;
      world.add(arcs);
    }

    // the versions: a glass floor each, where its first commit is; its name picks it
    floors = [];
    versions.forEach((v, i) => {
      const from = i ? versions[i - 1].ci + 1 : 0;
      if (from >= n) {
        return;
      }
      const y = commits[from].y;
      const wide = reach[Math.min(n - 1, v.ci)] + 4;     // the version's own width: its files by its last commit
      const disc = new THREE.Mesh(new THREE.CircleGeometry(wide, 96).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: col('#5ce1ff'), opacity: 0, side: THREE.DoubleSide, ...additive }));
      disc.position.y = y;
      const pts = [];
      for (let k = 0; k <= 160; k++) {
        const a = (k / 160) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * wide, y, Math.sin(a) * wide));
      }
      const rim = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat('#5ce1ff', 0));
      world.add(disc, rim);
      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'towerfloor';
      label.textContent = v.name;
      label.addEventListener('click', () => {
        pickVersion(focus.v === i ? -1 : i);
      });
      labels.appendChild(label);
      floors.push({ ci: from, vi: i, disc, rim, label, flash: undefined });
    });

    // the skin: the outline of the files' reach, a few faint lines up the tower, so its widening reads from afar
    if (width === 'birth' && n > 1 && skin) {
      // in time order, a step of all the lines after another, so drawing a part of it draws the tower so far
      const pts = [];
      const every = Math.max(1, Math.ceil(n / 300));
      const MER = 24;
      skinSteps = [];
      for (let i = every; i < n + every - 1; i += every) {
        const j = Math.min(i, n - 1);
        const h = i - every;
        for (let m = 0; m < MER; m++) {
          const a = (m / MER) * Math.PI * 2;
          pts.push(new THREE.Vector3(Math.cos(a) * reach[h], commits[h].y, Math.sin(a) * reach[h]),
            new THREE.Vector3(Math.cos(a) * reach[j], commits[j].y, Math.sin(a) * reach[j]));
        }
        skinSteps.push(j);
      }
      skinLines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), lineMat('#5ce1ff', 0.16));
      skinLines.userData.per = MER * 2;
      world.add(skinLines);
    } else {
      skinLines = null;
    }

    // the parts' names on the ground: a click leaves that part alone, again brings them all back
    partLabels = sectors.map((s, i) => {
      if (!count[i]) {
        return null;
      }
      const d = document.createElement('button');
      d.type = 'button';
      d.className = 'towerpart';
      d.innerHTML = `<i style="background:${parts[i].colour}"></i>${esc(parts[i].name)}<small>${esc(parts[i].where)}</small>`;
      d.addEventListener('click', () => {
        setPart(focus.part === i ? -1 : i);
      });
      labels.appendChild(d);
      return { d, p: new THREE.Vector3(Math.cos(s.mid) * (R + 22), 0, Math.sin(s.mid) * (R + 22)) };
    });

    range.max = String(n);
    painted = '';
    if (focus.part >= parts.length) {
      focus.part = -1;
    }
    if (focus.v >= versions.length) {
      focus.v = -1;
    }
    // where it was: at the end it stays at the end; while playing, at the same commit
    const k = playing || !wasEnd ? clamp(wasDone + 1, 0, n) : n;
    seek(k, true);
    if (hooks.onParts) {
      hooks.onParts(parts.map((pt, i) => ({ name: pt.name, where: pt.where, colour: pt.colour, own: p.parts[i].colour, here: count[i] > 0 })));
    }
    wake();
  }

  /* what is lit and how the camera stands, told to the menu after each change */
  const told = () => {
    if (hooks.onFocus) {
      hooks.onFocus({ v: focus.v, part: focus.part, who: focus.who, moved: view.zoom !== 1 || view.lift !== 0 || cam.el !== 0.42 });
    }
  };
  function setPart(i) {
    focus.part = i;
    told();
    wake();
  }
  function showAll() {
    view.zoom = 1;
    view.lift = 0;
    mode = 'side';
    cam.el = EL.side;
    shown();
    pinned = -1;
    focus.v = -1;
    focus.part = -1;
    focus.who = '';
    setWhole(true);
    if (done >= 0) {
      say(commits[done]);
    }
    if (hooks.onVersion) {
      hooks.onVersion(verShown);
    }
    told();
    wake();
  }
  /* the view's buttons pressed as the mode is, the line under the picture saying what the mouse does in it */
  function shown() {
    for (const b of views.querySelectorAll('button[data-view]')) {
      b.setAttribute('aria-pressed', String(b.dataset.view === mode));
    }
    fitHint();
  }
  function setView(id) {
    if (id === 'reset') {
      showAll();
    } else if (VIEWS.some((v) => v.id === id)) {
      mode = id;
      view.zoom = 1;
      view.lift = 0;
      cam.el = EL[id];
      cam.userAt = -1e9;
      if (id === 'follow' && !playing && done >= commits.length - 1) {
        play(true);
      }
      shown();
    }
    if (hooks.onView) {
      hooks.onView(mode);
    }
    told();
    wake();
  }
  views.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (b && b.dataset.light) {
      lightAll(!wholeOn);
    } else if (b) {
      setView(b.dataset.view);
    }
  });
  /* the switch: on lights the whole tower, and lets go of a floor or a person picked (a held commit stays held, its
   * camera too, but all is lit round it); off leaves only what is active lit */
  function setWhole(on) {
    wholeOn = on;
    lightBtn.setAttribute('aria-pressed', String(on));
    wake();
  }
  function lightAll(on) {
    if (on) {
      focus.who = '';
      if (focus.v >= 0) {
        focus.v = -1;
        view.lift = 0;
        view.zoom = pinned >= 0 ? view.zoom : 1;
        if (hooks.onVersion) {
          hooks.onVersion(verShown);
        }
      }
      painted = '';
      told();
    }
    setWhole(on);
  }
  /* a commit held: its light to its files and its words stay on, and the camera comes close to its stretch of the
   * spine, so a drag turns round it. -1 lets it go and the camera goes back to the whole tower */
  function pin(i) {
    pinned = i;
    if (i >= 0) {
      setWhole(false);                                 // a commit held: only its light, until the switch is turned on
      view.lift = commits[i].y - Math.max(yNow, 30) * 0.44;
      view.zoom = 0.38;
      say(commits[i]);
    } else {
      view.lift = 0;
      view.zoom = 1;
      if (done >= 0) {
        say(commits[done]);
      }
    }
    cam.userAt = clock;
    told();
    wake();
  }
  /* one commit later or sooner, by the wheel or the arrows */
  function stepCommit(k) {
    if (!commits.length) {
      return;
    }
    playing = false;
    playBtn.textContent = 'PLAY';
    seek(clamp(done + 1 + k, 1, commits.length));
    wake();
  }
  /* where the threads, beads and the spine's stretches stand. a big history has a million and more (rust-lang/rust
   * 1.4 million), and setting each one every step was 0.6 s a step [measured]. so all of them are set only when what
   * decides them changes (the version, a part, the mode, a commit held, a person, going back in time); going on in
   * time sets the commits that came, and every step only what moves: the open threads' tops, the newest beads'
   * flash, the top of the spine */
  function placeSeg(i) {
    const s = segs[i];
    if (s.from > done || (focus.part >= 0 && s.f.part !== focus.part) || (mode === 'slice' && s.to !== null && s.to <= done)) {
      threads.setMatrixAt(i, zero);
      return false;
    }
    const closed = s.to !== null && s.to <= done;
    const y0 = commits[s.from].y;
    const y1 = closed ? commits[s.to].y : yNow;
    if (y1 <= y0 + 0.01) {
      threads.setMatrixAt(i, zero);
    } else {
      m4.compose(v3.set(s.f.x, y0, s.f.z), q.identity(), s3.set(s.r, y1 - y0, s.r));
      threads.setMatrixAt(i, m4);
    }
    return !closed;
  }
  const POP_S = 1.2;
  function placeBead(t, v) {
    const c = commits[t.ci];
    if (t.ci > done || (pinned >= 0 ? t.ci !== pinned : focus.who ? c.who !== focus.who : c.vi !== v && whole.x < 0.5) || (focus.part >= 0 && t.file.part !== focus.part)) {
      beads.setMatrixAt(t.bi, zero);
      return;
    }
    const age = now - c.at;
    const pop = playing && age < POP_S && age >= 0 ? 1 + 1.6 * Math.exp(-age * 3) : 1;   // a flash that decays
    const k = t.size * pop;
    m4.compose(v3.set(t.file.x, c.y, t.file.z), q.identity(), s3.set(k, k, k));
    beads.setMatrixAt(t.bi, m4);
  }
  // the spine: each commit its own stretch of the rod, from halfway to the one before to halfway to the one after,
  // a little gap at each end so commits far apart read as separate; where they come thick they make one coloured
  // stretch. the top one grows up to the glass of now
  function placeHub(i, v) {
    const c = commits[i];
    if (i > done) {
      hubs.setMatrixAt(i, zero);
      return;
    }
    const y1 = i === done ? Math.max(c.y1, yNow) : c.y1;
    const h = Math.max(0.05, y1 - c.y0);
    const r = i === pinned ? SPINE_R * 2 : i === done && playing ? SPINE_R * 1.6 : c.vi === v ? SPINE_R : SPINE_R * (0.75 + 0.25 * whole.x);
    m4.compose(v3.set(0, c.y0 + h * 0.06, 0), q.identity(), s3.set(r, h * 0.88, r));
    hubs.setMatrixAt(i, m4);
  }
  // the commits of version vi, first and last; none for -1
  function spanOf(vi) {
    if (vi < 0 || !versions[vi]) {
      return [0, -1];
    }
    return [vi ? versions[vi - 1].ci + 1 : 0, versions[vi].ci];
  }
  // each commit of the versions in list, once
  function eachOf(list, fn) {
    const seen = new Set();
    for (const vi of list) {
      if (seen.has(vi)) {
        continue;
      }
      seen.add(vi);
      const [a, b] = spanOf(vi);
      for (let i = a; i <= b && i < commits.length; i++) {
        fn(i);
      }
    }
  }
  function placeAll(v) {
    const d0 = placed.done;
    const vWas = placed.v;
    placed.v = v;
    const back = done < d0;
    const moved = Number.isNaN(placed.yNow) || Math.abs(yNow - placed.yNow) > 1e-4;
    // the threads
    const segKey = `${focus.part}:${mode}`;
    let segsChanged = false;
    if (segKey !== placed.segs || back) {
      placed.segs = segKey;
      openSegs = new Set();
      for (let i = 0; i < segs.length; i++) {
        if (placeSeg(i)) {
          openSegs.add(i);
        }
      }
      segsChanged = true;
    } else {
      for (let i = d0 + 1; i <= done; i++) {
        for (const k of segsFrom[i]) {
          if (placeSeg(k)) {
            openSegs.add(k);
          }
          segsChanged = true;
        }
        for (const k of segsTo[i]) {
          placeSeg(k);
          openSegs.delete(k);
          segsChanged = true;
        }
      }
      if (moved && openSegs.size) {
        for (const k of openSegs) {
          placeSeg(k);
        }
        segsChanged = true;
      }
    }
    if (segsChanged) {
      threads.instanceMatrix.needsUpdate = true;
    }
    // the beads
    const beadKey = `${pinned}:${focus.who}:${whole.x >= 0.5}:${focus.part}:${playing}`;
    let beadsChanged = false;
    if (beadKey !== placed.beads || back) {
      placed.beads = beadKey;
      for (const t of touches) {
        placeBead(t, v);
      }
      beadsChanged = true;
    } else {
      if (vWas !== v && pinned < 0 && !focus.who && whole.x < 0.5) {   // another version: its beads and the last one's
        eachOf([vWas, v], (i) => {
          if (i <= done) {
            for (const t of commits[i].touch) {
              placeBead(t, v);
              beadsChanged = true;
            }
          }
        });
      }
      for (let i = d0 + 1; i <= done; i++) {
        for (const t of commits[i].touch) {
          placeBead(t, v);
          beadsChanged = true;
        }
      }
      if (playing) {                                   // the newest beads flash, and settle a little after
        for (let i = done; i >= 0 && now - commits[i].at < POP_S + 0.3; i--) {
          for (const t of commits[i].touch) {
            placeBead(t, v);
            beadsChanged = true;
          }
        }
      }
    }
    if (beadsChanged) {
      beads.instanceMatrix.needsUpdate = true;
    }
    // the spine
    const hubKey = `${pinned}:${whole.x}:${playing}`;
    if (hubKey !== placed.hubs || back) {
      placed.hubs = hubKey;
      for (let i = 0; i < commits.length; i++) {
        placeHub(i, v);
      }
      hubs.instanceMatrix.needsUpdate = true;
    } else {
      if (vWas !== v) {
        eachOf([vWas, v], (i) => placeHub(i, v));
        hubs.instanceMatrix.needsUpdate = true;
      }
      if (done !== d0 || moved) {
        for (let i = Math.max(0, d0); i <= done; i++) {
          placeHub(i, v);
        }
        hubs.instanceMatrix.needsUpdate = true;
      }
    }
    placed.done = done;
    placed.yNow = yNow;
    // the slice of time from above: each living file a dot on the glass of now, only in that mode
    if (alive && (mode === 'slice' || placed.slice)) {
      placed.slice = mode === 'slice';
      const now1 = done >= 0 ? commits[done] : null;
      const touched = new Set(now1 ? now1.touch.map((t) => t.file) : []);
      fileList.forEach((fl, i) => {
        const living = mode === 'slice' && fl.lives.some((l) => l.from <= done && (l.to === null || l.to > done)) &&
          (focus.part < 0 || fl.part === focus.part);
        if (!living) {
          alive.setMatrixAt(i, zero);
          return;
        }
        const k = touched.has(fl) ? 2.4 : 1.1;
        m4.compose(v3.set(fl.x, yNow, fl.z), q.identity(), s3.set(k, k * 0.4, k));
        alive.setMatrixAt(i, m4);
      });
      alive.instanceMatrix.needsUpdate = true;
    }
  }

  let painted = '';
  let paintedV = -2;
  const tones = new Map();                             // a colour made once for each tone and brightness
  const toneOf = (hex, k) => {
    const key = `${hex}|${k}`;
    let c = tones.get(key);
    if (!c) {
      c = col(hex, k);
      tones.set(key, c);
    }
    return c;
  };
  /* the threads' and the spine's colours. a big history has a million and more, so a change of version (every few
   * steps while rust-lang/rust grows) recolours only that version's commits and the last one's, and a whole pass
   * writes the colours' array itself with a colour made once a part */
  function paint() {
    const v = litV();
    const w = wholeK();
    const base = `${focus.part}:${pinned}:${focus.who}:${look.dim}:${look.spine}:${w}`;
    if ((base === painted && v === paintedV) || !threads) {
      return;
    }
    const only = base === painted && pinned < 0 && !focus.who;
    const vWas = paintedV;
    painted = base;
    paintedV = v;
    const held = pinned >= 0 && commits[pinned] ? new Set(commits[pinned].touch.map((t) => t.file)) : null;
    const litC = parts.map((pt) => col(pt.colour, LIT));
    const dimC = parts.map((pt) => col(pt.colour, look.dim + (WHOLE - look.dim) * w));
    if (!threads.instanceColor && segs.length) {
      threads.setColorAt(0, litC[segs[0].f.part]);
    }
    const ta = threads.instanceColor ? threads.instanceColor.array : null;
    const setSeg = (i) => {
      const sg = segs[i];
      // a commit held: only its files' threads lit, the rest of the tower stands dim round it
      // a person picked: the stretches of files their commits began lit, whatever the version
      const lit = held ? held.has(sg.f) : focus.who ? commits[sg.from].who === focus.who : commits[sg.from].vi === v && sg.f.vers.has(v);
      const c = lit ? litC[sg.f.part] : dimC[sg.f.part];
      ta[i * 3] = c.r;
      ta[i * 3 + 1] = c.g;
      ta[i * 3 + 2] = c.b;
    };
    const setHub = (i) => {
      const c = commits[i];
      const loaded = c.detail === 'full' || c.coarse;
      const tone = look.spine === 'who' ? colourOf.get(c.who) || WAITING : loaded ? heat(c.touch.length) : WAITING;
      const on = focus.who ? c.who === focus.who : c.vi === v;
      hubs.setColorAt(i, toneOf(tone, on || i === pinned ? 1.45 : focus.who ? 0.3 : 0.85 + 0.6 * w));   // above 1 the bloom takes it: the spine glows in its heat
    };
    if (only) {
      eachOf([vWas, v], (i) => {
        if (ta) {
          for (const k of segsFrom[i]) {
            setSeg(k);
          }
        }
        setHub(i);
      });
    } else {
      if (ta) {
        for (let i = 0; i < segs.length; i++) {
          setSeg(i);
        }
      }
      for (let i = 0; i < commits.length; i++) {
        setHub(i);
      }
    }
    if (threads.instanceColor) {
      threads.instanceColor.needsUpdate = true;
    }
    if (hubs.instanceColor) {
      hubs.instanceColor.needsUpdate = true;
    }
    if (only) {
      return;
    }
    glass.forEach((g, i) => {
      if (g) {
        g.material.opacity = focus.part < 0 || focus.part === i ? 0.045 : 0.012;
      }
    });
    for (const l of partLabels) {
      if (l) {
        l.d.classList.toggle('off', focus.part >= 0 && l !== partLabels[focus.part]);
      }
    }
  }

  function arrive(i, quiet, wordsLater = false) {
    done = i;
    range.value = String(i + 1);
    const c = commits[i];
    if (c.vi !== verShown) {
      verShown = c.vi;
      if (!quiet && hooks.onVersion) {
        hooks.onVersion(c.vi);
      }
      for (const f of floors) {
        if (f.ci === i && !quiet) {
          f.flash = now;
        }
      }
    }
    if (!quiet) {
      if (!wordsLater) {
        say(c);
      }
      if (playing && look.names) {
        nameUp(c, i);
      }
    }
  }
  /* a name in the air: the one who wrote the commit that just came, beside the spine at its height, in their colour;
   * the same person again moves their name up, so a run of one person's commits is one name rising with the tower */
  const NAMES = 5;
  function nameUp(c, i) {
    let n = shown2.find((x) => x.who === c.who);
    if (!n) {
      if (shown2.length >= NAMES) {
        const old = shown2.shift();
        old.el.remove();
      }
      const el = document.createElement('div');
      el.className = 'towername';
      el.textContent = c.who;
      el.style.color = colourOf.get(c.who) || '#eaf7ff';
      labels.appendChild(el);
      n = { who: c.who, el, colour: colourOf.get(c.who) || '#eaf7ff' };
      shown2.push(n);
    } else {
      shown2.splice(shown2.indexOf(n), 1);
      shown2.push(n);
    }
    n.ci = i;
    n.at = clock;
  }
  const NAME_S = 3.2;                                  // a name stays this long after its last commit
  const nameA = (n) => {
    const age = clock - n.at;
    return age < 0.25 ? age / 0.25 : age > NAME_S ? Math.max(0, 1 - (age - NAME_S) / 0.8) : 1;
  };
  /* where the names are on the picture: to the right of the spine, each at its commit's height, pushed apart so two
   * never sit on each other */
  function namesAt() {
    const out = [];
    const p = new THREE.Vector3();
    const list = shown2.filter((n) => n.ci <= done && commits[n.ci] && nameA(n) > 0).sort((a, b) => commits[b.ci].y - commits[a.ci].y);
    let lastY = -Infinity;
    for (const n of list) {
      p.set(0, commits[n.ci].y, 0);
      const s = toScreen(p);
      let y = s.y;
      if (y < lastY + 18) {
        y = lastY + 18;
      }
      lastY = y;
      out.push({ n, who: n.who, colour: n.colour, x: s.x + 22, y, a: nameA(n), behind: s.behind });
    }
    return out;
  }
  function clearNames() {
    for (const n of shown2) {
      n.el.remove();
    }
    shown2.length = 0;
  }
  function say(c) {
    const date = new Date(c.t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const byPart = parts.map(() => ({ add: 0, del: 0, n: 0 }));
    for (const t of c.touch) {
      const b = byPart[t.file.part];
      b.add += t.add;
      b.del += t.del;
      b.n++;
    }
    const list = byPart.map((b, i) => (b.n ? `<span><i style="background:${parts[i].colour}"></i>${esc(parts[i].name)} ` +
      `${b.add || b.del ? `+${b.add} &minus;${b.del}` : `${b.n} ${b.n === 1 ? 'file' : 'files'}`}</span>` : '')).join('');
    const words = c.subject.length > 150 ? `${c.subject.slice(0, 147)}...` : c.subject;
    const ver = c.vi >= 0 && versions[c.vi] ? ` &middot; ${esc(versions[c.vi].name)}` : '';
    const state = c.detail === 'full' ? '' : c.coarse ? `<span class="tcdoubt">the changes of ${c.coarseOf} commits together, each one's own still coming</span>`
      : '<span class="tcdoubt">its files still coming</span>';
    caption.innerHTML = `<div class="tcwhen">${esc(date)} &middot; ${esc(c.who)}${ver}</div><div class="tcwords">${esc(words)}</div>` +
      `<div class="tcparts">${list}${state}</div>`;
  }
  function pickVersion(vi) {
    focus.v = vi;
    if (vi >= 0) {
      setWhole(false);
    }
    if (vi >= 0) {
      const from = vi ? versions[vi - 1].ci + 1 : 0;
      const to = versions[vi].ci;
      const yMid = (commits[from].y + commits[to].y) / 2;
      view.lift = yMid - Math.max(yNow, 30) * 0.44;
      view.zoom = Math.min(view.zoom, 0.72);
      say(commits[Math.min(to, Math.max(done, 0))]);
    } else {
      view.lift = 0;
      view.zoom = 1;
    }
    cam.userAt = clock;
    if (hooks.onVersion) {
      hooks.onVersion(vi >= 0 ? vi : verShown);
    }
    told();
    wake();
  }

  /* what the commits from a to b brought, for the sounds: how many files, how many taken out, a new floor among them,
   * and the height reached */
  function beatOf(a, b) {
    let files = 0;
    let gone = 0;
    let floor = false;
    for (let i = Math.max(0, a); i <= b; i++) {
      const c = commits[i];
      for (const o of c.ops || []) {
        files++;
        if (o[0] === 'D') {
          gone++;
        }
      }
      if (i > 0 && c.vi !== commits[i - 1].vi) {
        floor = true;
      }
    }
    return { n: b - a + 1, files, gone, floor, v: commits[b].vi, h: commits.length > 1 ? b / (commits.length - 1) : 1 };
  }

  function update(dt) {
    clock += dt;
    if (playing) {
      now += dt;
      const was = done;
      while (done + 1 < commits.length && commits[done + 1].at <= now) {
        arrive(done + 1, false, true);
      }
      if (done !== was) {
        say(commits[done]);                            // the words of the last that came: a big history brings hundreds a step
        if (hooks.onBeat) {
          hooks.onBeat(beatOf(was + 1, done));
        }
      }
      if (now >= END) {
        if (hooks.onBeat) {
          hooks.onBeat({ end: true });
        }
        playing = false;
        playBtn.textContent = 'PLAY AGAIN';
        turning = 20;
        setWhole(look.atEnd === 'all');                // grown: the whole tower lit
      }
    }
    if (!threads) {
      return;
    }
    {
      const want = wholeWanted() ? 1 : 0;
      whole.x = want > whole.x ? Math.min(want, whole.x + dt / 1.2) : Math.max(want, whole.x - dt / 0.5);
    }
    paint();
    const v = litV();
    const top = done < 0 ? 0 : commits[done].y;
    yNow += (top - yNow) * (1 - Math.exp(-dt * 4));
    placeAll(v);
    const fc = mode === 'side' ? (pinned <= done ? pinned : -1) : mode === 'along' || mode === 'slice' ? done : -1;
    if (fc !== toldCommit) {
      toldCommit = fc;
      if (hooks.onCommit) {
        hooks.onCommit(fc >= 0 ? commitInfo(commits[fc]) : null);
      }
    }
    // the light: the lit version's commits, the newest brightest, a commit under the pointer whatever its version
    const u = arcMat.uniforms;
    u.uDone.value = done;
    // the light of one commit only: the one held, or beside the spine and in the slice the one of the moment
    const one = pinned >= 0 && pinned <= done ? pinned : mode === 'along' || mode === 'slice' ? done : -1;
    const calm = whole.x > 0.5 && one < 0;
    u.uLitFrom.value = one >= 0 ? one : focus.who ? 1 : calm ? (playing ? done : 1) : v >= 0 ? (v ? versions[v - 1].ci + 1 : 0) : 0;
    u.uLitTo.value = one >= 0 ? one : focus.who ? 0 : calm ? (playing ? done : 0) : v >= 0 ? versions[v].ci : commits.length;
    u.uPart.value = focus.part;
    u.uHover.value = hoverCommit >= 0 ? hoverCommit : pinned <= done ? pinned : -9;
    u.uNew.value = one >= 0 ? one : playing ? done : -9;
    {
      // many arcs lit at once are each fainter: tens of thousands added up were a white blot over a big tower
      const a = clamp(Math.round(u.uLitFrom.value), 0, commits.length);
      const b = clamp(Math.min(Math.round(u.uLitTo.value), done) + 1, a, commits.length);
      u.uLitK.value = clamp(ARC_LIT / Math.max(1, arcsTo[b] - arcsTo[a]), 0.015, 1);
    }
    // sparks out along the newest commit's light, the first second after it came
    const sp = sparkGeo.attributes.position.array;
    const sc = sparkGeo.attributes.color.array;
    sp.fill(0);
    sc.fill(0);
    if (done >= 0 && playing) {
      const c = commits[done];
      const run = clamp((now - c.at) / 0.9, 0, 1);
      if (run < 1) {
        c.touch.slice(0, SPARKS).forEach((t, k) => {
          if (focus.part >= 0 && t.file.part !== focus.part) {
            return;
          }
          const p = arcOf(c, t).getPoint(run);
          sp[k * 3] = p.x;
          sp[k * 3 + 1] = p.y;
          sp[k * 3 + 2] = p.z;
          const cc = col(t.op === 'D' ? GONE : parts[t.file.part].colour, 1 - run * 0.6);
          sc[k * 3] = cc.r;
          sc[k * 3 + 1] = cc.g;
          sc[k * 3 + 2] = cc.b;
        });
      }
    }
    sparkGeo.attributes.position.needsUpdate = true;
    sparkGeo.attributes.color.needsUpdate = true;
    for (const f of floors) {
      const shown = f.ci <= done;
      const fl = f.flash !== undefined ? Math.exp(-(now - f.flash) * 1.5) : 0;
      const lit = f.vi === v;
      f.disc.material.opacity = shown ? (lit ? 0.05 : 0.01) + 0.12 * fl : 0;
      f.rim.material.opacity = shown ? (lit ? 0.9 : 0.28) + 0.5 * fl : 0;
      f.label.style.opacity = shown ? String(lit ? 1 : 0.7) : '0';
      f.label.classList.toggle('now', shown && lit);
    }
    nowRim.position.y = yNow;
    {
      const want = (done >= 0 && reach.length ? reach[Math.min(done, reach.length - 1)] : R0 + 6) / R;
      spring(rimK, want, dt);
      nowRim.scale.set(rimK.x, 1, rimK.x);
      beam.scale.set(rimK.x, 1, rimK.x);
      if (skinLines) {                                 // the outline only as high as the tower has grown
        let k = 0;
        while (k < skinSteps.length && skinSteps[k] <= done) {
          k++;
        }
        skinLines.geometry.setDrawRange(0, k * skinLines.userData.per);
      }
    }
    beam.position.y = yNow + 0.05;
    beam.rotation.y -= dt * 1.05;
    beam.visible = look.beam;
    sparks.visible = look.sparks;
    // the camera on a critically damped spring: the whole tower so far in view, turning slowly while it plays
    const height = Math.max(yNow, 30);
    const aspect = W / Math.max(1, H);
    const tallK = aspect < 0.8 ? 1.25 / Math.max(0.5, aspect) : 1;   // a tall picture stands further back
    let wantY;
    let wantD;
    if (mode === 'along') {                            // above the commit of the moment, close: its light seen from above
      wantY = (done >= 0 ? commits[done].y : 0) + view.lift;
      wantD = R * 2.5 * tallK * view.zoom;
    } else if (mode === 'slice') {                     // above the glass of now, looking down
      wantY = yNow + view.lift;
      wantD = R * 3.4 * tallK * view.zoom;
    } else if (mode === 'follow') {                    // the top and a little of what is under it
      wantY = Math.max(height * 0.44, yNow - R * 0.45) + view.lift;
      wantD = R * 3.3 * tallK * view.zoom;
    } else {
      wantY = height * 0.44 + view.lift;
      wantD = Math.max(R * 3.6, height * 1.75 + R * 2.1) * tallK * view.zoom;
    }
    if (dragging) {
      camY.x += (wantY - camY.x) * (1 - Math.exp(-dt * 8));
      camD.x += (wantD - camD.x) * (1 - Math.exp(-dt * 8));
      camE.x += (cam.el - camE.x) * (1 - Math.exp(-dt * 12));
      camY.v = 0;
      camD.v = 0;
      camE.v = 0;
    } else {
      spring(camY, wantY, dt);
      spring(camD, wantD, dt);
      spring(camE, cam.el, dt);
    }
    if ((playing || turning > 0 || mode === 'follow') && !still && clock - cam.userAt > 6) {
      cam.az += TURN * look.turn * dt;
    }
    turning = Math.max(0, turning - dt);
    camera.position.set(Math.cos(cam.az) * Math.cos(camE.x) * camD.x, camY.x + Math.sin(camE.x) * camD.x, Math.sin(cam.az) * Math.cos(camE.x) * camD.x);
    camera.lookAt(0, camY.x, 0);
    when.textContent = `${done + 1} of ${commits.length} commits`;
    moving = playing || turning > 0 || Math.abs(yNow - top) > 0.01 || Math.abs(camD.v) > 0.05 || Math.abs(camY.v) > 0.02 ||
      Math.abs(wantD - camD.x) > 0.5 || Math.abs(wantY - camY.x) > 0.2 || Math.abs(cam.el - camE.x) > 0.002 || dragging ||
      (mode === 'follow' && !still) || whole.x !== (wholeWanted() ? 1 : 0) || (look.names && shown2.some((n) => nameA(n) > 0 && clock - n.at < NAME_S + 1));
  }
  let moving = false;

  const toScreen = (p) => {
    v3.copy(p).project(camera);
    return { x: (v3.x * 0.5 + 0.5) * W, y: (-v3.y * 0.5 + 0.5) * H, behind: v3.z > 1 };
  };
  function place() {
    labels.classList.toggle('nolabels', !look.labels);
    const at = look.names ? namesAt() : [];
    const seen = new Set(at.map((x) => x.n));
    for (const x of at) {
      x.n.el.style.transform = `translate(${x.x.toFixed(1)}px, ${x.y.toFixed(1)}px) translate(0, -50%)`;
      x.n.el.style.opacity = String(x.a);
      x.n.el.style.visibility = x.behind ? 'hidden' : '';
    }
    for (const n of shown2) {
      if (!seen.has(n)) {
        n.el.style.visibility = 'hidden';
      }
    }
    for (const l of partLabels) {
      if (!l) {
        continue;
      }
      const s = toScreen(l.p);
      l.d.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -50%)`;
      l.d.style.visibility = s.behind || s.x < 0 || s.x > W || s.y < 0 || s.y > H ? 'hidden' : '';
    }
    const side = cam.az + Math.PI / 2;
    let lastY = Infinity;
    const p = new THREE.Vector3();
    for (const f of [...floors].reverse()) {
      p.set(Math.cos(side) * (R + 8), commits[f.ci].y, Math.sin(side) * (R + 8));
      const s = toScreen(p);
      f.label.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-100%, -50%)`;
      const room = (Math.abs(s.y - lastY) > 15 || f.vi === litV()) && s.y > 0 && s.y < H && !s.behind;
      f.label.style.visibility = room && f.ci <= done ? '' : 'hidden';
      if (room && f.ci <= done) {
        lastY = s.y;
      }
    }
  }

  function draw() {
    const pw = rtScene.width;
    const ph = rtScene.height;
    renderer.setRenderTarget(rtScene);
    renderer.render(scene, camera);
    bright.uniforms.tex.value = rtScene.texture;
    pass(bright, rtA);
    blurInto(rtA, rtB, pw >> 1, ph >> 1, 1.2);
    bright.uniforms.tex.value = rtA.texture;
    pass(bright, rtC);
    blurInto(rtC, rtD, pw >> 2, ph >> 2, 1.6);
    blurInto(rtC, rtD, pw >> 2, ph >> 2, 2.4);
    mix.uniforms.tex.value = rtScene.texture;
    mix.uniforms.glow.value = rtA.texture;
    mix.uniforms.glow2.value = rtC.texture;
    pass(mix, null);
    place();
  }

  function fit() {
    let dpr = Math.min(2, window.devicePixelRatio || 1);
    if (fixed) {
      W = fixed.w;
      H = fixed.h;
      dpr = fixed.dpr || 1;
    } else {
      W = Math.max(200, stage.clientWidth);
      if (fills()) {                                   // the page gives it the whole box: as tall as the box
        H = Math.max(200, stage.clientHeight);
      } else if (full()) {
        const body = box.closest('.winbody');
        const bottom = body ? body.getBoundingClientRect().bottom - 14 : window.innerHeight - 12;
        H = Math.round(Math.max(240, bottom - stage.getBoundingClientRect().top - bar.offsetHeight - hint.offsetHeight - 22 - (views.offsetTop > stage.offsetTop ? views.offsetHeight + 8 : 0)));
      } else {
        H = Math.round(W < 520 ? clamp(W * 1.25, 380, 620) : clamp(W * 0.62, 320, 680));
      }
    }
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    if (!fixed) {                                      // the video's size is its own: the page keeps its layout
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
    }
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    const pw = Math.round(W * dpr);
    const ph = Math.round(H * dpr);
    const samples = fixed ? 0 : 4;                     // the video draws twice as big and makes it smaller: that is its
    if (rtScene.samples !== samples) {                 // smoothing, and four samples a pixel on top cost a weak card
      rtScene.samples = samples;                       // most of a second a frame [measured, GT 710]
      rtScene.dispose();
    }
    rtScene.setSize(pw, ph);
    rtA.setSize(pw >> 1, ph >> 1);
    rtB.setSize(pw >> 1, ph >> 1);
    rtC.setSize(pw >> 2, ph >> 2);
    rtD.setSize(pw >> 2, ph >> 2);
    fitHint();
  }
  function fitHint() {
    const v = VIEWS.find((x) => x.id === mode);
    hint.textContent = `${v.hint}${mode === 'side' ? ' A floor\'s name or a part\'s name lights it alone.' : ''} Double click: back to the whole tower.`;
  }

  /* ---- the loop: only while seen, and while something moves ---- */
  let active = false;
  let raf = 0;
  let last = 0;
  let dirty = true;
  let manual = false;                                  // the video steps the time itself
  function frame(ms) {
    const dt = Math.max(0, Math.min(0.05, (ms - last) / 1000 || 0.016));   // a frame stamped before the loop woke: no step back
    last = ms;
    update(dt);
    draw();
    dirty = false;
    raf = active && !manual && (moving || dirty) ? requestAnimationFrame(frame) : 0;
  }
  function wake() {
    dirty = true;
    if (active && !manual && !raf) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }
  function seek(k, quiet) {
    k = clamp(k, 0, commits.length);
    pinned = -1;
    done = -1;
    verShown = -1;
    for (let i = 0; i < k; i++) {
      arrive(i, true);
    }
    if (k === 0) {
      caption.innerHTML = '';
      range.value = '0';
    } else if (!quiet || !playing) {
      say(commits[k - 1]);
    }
    if (hooks.onVersion && !quiet) {
      hooks.onVersion(verShown);
    }
    now = k ? commits[k - 1].at + 0.001 : 0;
    yNow = done < 0 ? 0 : commits[done].y;
  }
  function play(fromStart) {
    if (fromStart || now >= END) {
      seek(0);
    }
    focus.v = -1;
    view.lift = 0;
    playing = !still;
    playBtn.textContent = playing ? 'PAUSE' : 'PLAY';
    setWhole(playing ? look.grow === 'all' : look.atEnd === 'all');   // growing: the version being written
    wake();
  }
  playBtn.addEventListener('click', () => {
    if (playing) {
      playing = false;
      playBtn.textContent = 'PLAY';
    } else {
      play(now >= END);
    }
    wake();
  });
  range.addEventListener('input', () => {
    seek(Number(range.value));
    playing = false;
    playBtn.textContent = 'PLAY';
    wake();
  });

  /* turning it by hand, as on the radar's site */
  let dragFrom = null;
  let pressAt = null;                                  // where a press began: a press that did not move is a click
  let pinch = null;
  const fingers = new Map();
  canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
  canvas.addEventListener('pointerdown', (ev) => {
    fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    canvas.setPointerCapture(ev.pointerId);
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, my: (a.y + b.y) / 2, zoom: view.zoom, lift: view.lift };
      dragFrom = null;
    } else if (fingers.size === 1) {
      pressAt = { x: ev.clientX, y: ev.clientY };
      dragFrom = { x: ev.clientX, y: ev.clientY, az: cam.az, el: cam.el, lift: view.lift, up: ev.shiftKey || ev.button === 2, touch: ev.pointerType === 'touch' };
    }
    dragging = true;
    tip.hidden = true;
    wake();
  });
  const liftK = () => camD.x * 0.0016;
  canvas.addEventListener('pointermove', (ev) => {
    if (fingers.has(ev.pointerId)) {
      fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    }
    if (pinch && fingers.size === 2) {
      const [a, b] = [...fingers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      view.zoom = clamp((pinch.zoom * pinch.d) / d, 0.05, 2.5);
      view.lift = pinch.lift + ((a.y + b.y) / 2 - pinch.my) * liftK();
      cam.userAt = clock;
      wake();
      return;
    }
    if (dragging && dragFrom) {
      if (dragFrom.up) {
        view.lift = dragFrom.lift + (ev.clientY - dragFrom.y) * liftK();
      } else {
        cam.az = dragFrom.az + (ev.clientX - dragFrom.x) * 0.008;
        if (!dragFrom.touch || full()) {
          cam.el = clamp(dragFrom.el + (ev.clientY - dragFrom.y) * 0.006, -0.2, 1.5);
        }
      }
      cam.userAt = clock;
      wake();
      return;
    }
    pick(ev);
  });
  const lifted = (ev) => {
    if (ev.type === 'pointerup' && pressAt && fingers.size === 1 && Math.hypot(ev.clientX - pressAt.x, ev.clientY - pressAt.y) < 5) {
      pick(ev);
      if (hoverCommit >= 0 && mode === 'side') {       // from the side a click keeps a commit's light and words on
        pin(pinned === hoverCommit ? -1 : hoverCommit);
      } else if (hoverCommit >= 0) {                   // beside the spine and in the slice it goes to that commit
        const i = hoverCommit;
        playing = false;
        playBtn.textContent = 'PLAY';
        seek(i + 1);
        cam.userAt = clock;
        wake();
      } else if (pinned >= 0) {                        // a click on nothing lets it go
        pin(-1);
      }
    }
    pressAt = null;
    fingers.delete(ev.pointerId);
    if (fingers.size < 2) {
      pinch = null;
    }
    if (!fingers.size) {
      dragging = false;
      dragFrom = null;
      told();
    }
  };
  canvas.addEventListener('pointerup', lifted);
  canvas.addEventListener('pointercancel', lifted);
  canvas.addEventListener('wheel', (ev) => {
    if (look.calmWheel && !ev.ctrlKey && !engaged) {   // in a frame the page round it scrolls, until the tower is clicked
      if (hooks.onWheelLeft) {
        hooks.onWheelLeft();
      }
      return;
    }
    ev.preventDefault();                               // the tower is the page: the wheel over it comes closer
    if ((mode === 'along' || mode === 'slice') && !ev.ctrlKey) {
      wheelSum += ev.deltaY;                           // a notch of a wheel is one commit; a touchpad's small steps add up
      const k = Math.trunc(wheelSum / 50);
      if (k) {
        wheelSum -= k * 50;
        stepCommit(-k);                                // the wheel away from one: on in time, up the tower
      }
      return;
    }
    view.zoom = clamp(view.zoom * Math.exp(ev.deltaY * 0.0015), 0.05, 2.5);
    cam.userAt = clock;
    told();
    wake();
  }, { passive: false });
  let wheelSum = 0;
  let engaged = false;                                 // the tower clicked: in a frame the wheel is its own until the pointer leaves
  canvas.addEventListener('pointerdown', () => {
    engaged = true;
  });
  box.addEventListener('pointerleave', () => {
    engaged = false;
  });
  canvas.addEventListener('dblclick', showAll);
  /* the views' keys, 1 to 5, and the arrows a commit, while the pointer is over the tower or it has the focus */
  let over = false;
  box.addEventListener('pointerenter', () => {
    over = true;
  });
  box.addEventListener('pointerleave', () => {
    over = false;
  });
  window.addEventListener('keydown', (ev) => {
    const t = ev.target;
    if (!active || ev.ctrlKey || ev.altKey || ev.metaKey || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) || !(over || box.contains(t))) {
      return;
    }
    const n = Number(ev.key);
    if (n >= 1 && n <= VIEWS.length) {
      setView(VIEWS[n - 1].id);
      ev.preventDefault();
    } else if (ev.key === 'l' || ev.key === 'L') {
      lightAll(!wholeOn);
      ev.preventDefault();
    } else if (ev.key === 'ArrowUp' || ev.key === 'ArrowRight') {
      stepCommit(1);
      ev.preventDefault();
    } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowLeft') {
      stepCommit(-1);
      ev.preventDefault();
    }
  });
  canvas.addEventListener('pointerleave', () => {
    tip.hidden = true;
    if (hoverCommit !== -1) {
      hoverCommit = -1;
      wake();
    }
  });
  function pick(ev) {
    const r = canvas.getBoundingClientRect();
    const mx = ev.clientX - r.left;
    const my = ev.clientY - r.top;
    let best = null;
    let bestD = 10 * 10;
    const look = (p, item) => {
      const s = toScreen(p);
      const d2 = (s.x - mx) ** 2 + (s.y - my) ** 2;
      if (!s.behind && d2 < bestD) {
        bestD = d2;
        best = item;
      }
    };
    const v = litV();
    const p = new THREE.Vector3();
    for (const t of touches) {
      if (t.ci <= done && (commits[t.ci].vi === v || whole.x >= 0.5) && (focus.part < 0 || t.file.part === focus.part)) {
        look(p.set(t.file.x, commits[t.ci].y, t.file.z), { t });
      }
    }
    commits.forEach((c, i) => {
      if (i <= done) {
        look(p.set(0, c.y, 0), { c, i });
      }
    });
    let hc = -1;
    if (best) {
      const c = best.t ? commits[best.t.ci] : best.c;
      hc = best.t ? best.t.ci : best.i;
      const date = new Date(c.t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
      const head = best.t
        ? `<b>${esc(best.t.file.path)}</b> ${best.t.op === 'D' ? 'taken out' : best.t.op === 'A' ? 'new' : 'changed'}` +
          `${best.t.add || best.t.del ? `, +${best.t.add} &minus;${best.t.del}` : ''}<br>`
        : `<b>${c.detail === 'full' ? `${c.touch.length} ${c.touch.length === 1 ? 'file' : 'files'}` : 'files still coming'}</b><br>`;
      const words = c.subject.length > 110 ? `${c.subject.slice(0, 107)}...` : c.subject;
      tip.innerHTML = `${head}${esc(words)}<br><small>${esc(date)}, ${esc(c.who)}</small>`;
      tip.style.left = `${clamp(mx + 14, 0, W - 260)}px`;
      tip.style.top = `${clamp(my + 14, 0, H - 70)}px`;
      tip.hidden = false;
    } else {
      tip.hidden = true;
    }
    if (hc !== hoverCommit) {
      hoverCommit = hc;
      wake();
    }
  }

  let lastSize = '';
  const refit = () => {
    const size = `${stage.clientWidth}x${fills() ? stage.clientHeight : window.innerHeight}:${full()}`;
    if (!fixed && stage.clientWidth && size !== lastSize) {
      lastSize = size;
      fit();
      wake();
    }
  };
  new ResizeObserver(refit).observe(box);
  window.addEventListener('resize', refit);
  fit();
  shown();

  let started = false;
  return {
    canvas,
    setModel,
    /* how it is drawn: { width: 'birth' | 'even', skin: true | false }; the tower is built again from what it has */
    options(o = {}) {
      const before = JSON.stringify([width, skin, look.partColours, look.contrast]);
      if (o.width === 'birth' || o.width === 'even') {
        width = o.width;
      }
      if (typeof o.skin === 'boolean') {
        skin = o.skin;
      }
      const num = (k, a, b) => {
        if (typeof o[k] === 'number' && Number.isFinite(o[k])) {
          look[k] = clamp(o[k], a, b);
        }
      };
      num('glow', 0, 3);
      num('glowFrom', 0.05, 0.9);
      num('dim', 0.05, 1);
      num('turn', 0, 4);
      for (const k of ['beam', 'sparks', 'names', 'labels', 'calmWheel', 'contrast']) {
        if (typeof o[k] === 'boolean') {
          look[k] = o[k];
        }
      }
      if (o.spine === 'heat' || o.spine === 'who') {
        look.spine = o.spine;
      }
      if (o.grow === 'version' || o.grow === 'all') {
        look.grow = o.grow;
      }
      if (o.atEnd === 'version' || o.atEnd === 'all') {
        look.atEnd = o.atEnd;
      }
      if (typeof o.background === 'string' && /^#[0-9a-f]{6}$/i.test(o.background)) {
        look.background = o.background;
      }
      if (o.partColours && typeof o.partColours === 'object') {
        look.partColours = Object.fromEntries(Object.entries(o.partColours).filter(([, c]) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)));
      }
      scene.background = new THREE.Color(look.background);
      bright.uniforms.uFrom.value = look.glowFrom;
      mix.uniforms.uGlow.value = look.glow;
      if (!look.names) {
        clearNames();
      }
      painted = '';
      if (lastModel && JSON.stringify([width, skin, look.partColours, look.contrast]) !== before) {
        setModel(lastModel);
      }
      wake();
      return { width, skin, ...look, partColours: { ...look.partColours } };
    },
    /* one person's commits lit alone, '' for all again */
    setWho(who) {
      focus.who = who || '';
      if (focus.who) {
        setWhole(false);
      }
      painted = '';
      if (hooks.onFocus) {
        told();
      }
      wake();
    },
    get who() {
      return focus.who;
    },
    get background() {
      return look.background;
    },
    setActive(on) {
      active = on;
      if (!on) {
        if (raf) {
          cancelAnimationFrame(raf);
          raf = 0;
        }
        return;
      }
      refit();
      wake();
    },
    /* the first time there is something to show: play it from its first commit */
    start() {
      if (started || !commits.length) {
        return;
      }
      started = true;
      if (still) {
        seek(commits.length);
        setWhole(look.atEnd === 'all');
        wake();
        return;
      }
      play(true);
    },
    /* play on, from the start if it has ended: the sound's first click, so there is something to hear */
    playOn() {
      if (!playing) {
        play(now >= END);
      }
    },
    /* nothing drawn: another repository is being opened, and the last one must not stand under its name */
    clear() {
      if (world) {
        scene.remove(world);
        dispose(world);
        world = null;
      }
      clearNames();
      labels.textContent = '';
      caption.innerHTML = '';
      tip.hidden = true;
      title = '';
      commits = [];
      versions = [];
      parts = [];
      files = new Map();
      fileList = [];
      segs = [];
      touches = [];
      segsFrom = [];
      segsTo = [];
      openSegs = new Set();
      placed = { segs: '', beads: '', hubs: '', done: -1, yNow: NaN, slice: false, v: -2 };
      floors = [];
      partLabels = [];
      glass = [];
      reach = new Float32Array(0);
      arcsTo = new Float64Array(1);
      skinLines = null;
      skinSteps = [];
      lastModel = null;
      threads = null;
      beads = null;
      hubs = null;
      alive = null;
      done = -1;
      now = 0;
      yNow = 0;
      verShown = -1;
      pinned = -1;
      focus.v = -1;
      focus.part = -1;
      playing = false;
      started = false;
      toldCommit = -1;
      if (hooks.onCommit) {
        hooks.onCommit(null);
      }
      painted = '';
      playBtn.textContent = 'PLAY';
      range.value = '0';
      range.max = '0';
      when.textContent = '';
      wake();
    },
    get title() {
      return title;
    },
    setPart,
    showAll,
    /* side, along, slice, follow, or reset */
    view: setView,
    get mode() {
      return mode;
    },
    pickVersion,
    /* the time stepped by hand, for the video and the tests: manual(true) stops the loop, step(dt) moves time, draw()
     * draws one frame; size(w, h) fixes the picture's size (null gives it back to the page) */
    manual(on) {
      manual = on;
      if (on && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      if (!on) {
        wake();
      }
    },
    step(dt) {
      update(dt);
    },
    draw,
    size(w, h, dpr = 1) {
      fixed = w ? { w, h, dpr } : null;
      lastSize = '';
      fit();
      refit();
    },
    play,
    seek(k) {
      seek(k);
      playing = false;
      playBtn.textContent = 'PLAY';
      wake();
    },
    /* the words of the picture as the video draws them itself: the parts' and floors' names where they stand on the
     * picture, in its pixels, and the commit and version now. gap: how far apart two floors' names must be */
    marks(gap = 15) {
      const parts = [];
      partLabels.forEach((l, i) => {
        if (l) {
          const s = toScreen(l.p);
          if (!s.behind && s.x >= 0 && s.x <= W && s.y >= 0 && s.y <= H) {
            parts.push({ name: partsNow()[i].name, where: partsNow()[i].where, colour: partsNow()[i].colour, x: s.x, y: s.y, off: focus.part >= 0 && focus.part !== i });
          }
        }
      });
      const fl = [];
      const side = cam.az + Math.PI / 2;
      let lastY = Infinity;
      const p = new THREE.Vector3();
      for (const f of [...floors].reverse()) {
        p.set(Math.cos(side) * (R + 8), commits[f.ci].y, Math.sin(side) * (R + 8));
        const s = toScreen(p);
        const lit = f.vi === litV();
        if (f.ci <= done && !s.behind && s.y > 0 && s.y < H && (Math.abs(s.y - lastY) > gap || lit)) {
          fl.push({ name: versions[f.vi].name, x: s.x, y: s.y, lit });
          lastY = s.y;
        }
      }
      const c = done >= 0 ? commits[done] : null;
      let byPart = [];
      if (c) {
        byPart = partsNow().map((pt) => ({ name: pt.name, colour: pt.colour, add: 0, del: 0, n: 0 }));
        for (const t of c.touch) {
          const b = byPart[t.file.part];
          b.add += t.add;
          b.del += t.del;
          b.n++;
        }
        byPart = byPart.filter((b) => b.n);
      }
      const names = look.names ? namesAt().filter((x) => !x.behind).map((x) => ({ who: x.who, colour: x.colour, x: x.x, y: x.y, a: x.a })) : [];
      return { parts: look.labels ? parts : [], floors: look.labels ? fl : [], names, commit: c && { t: c.t, who: c.who, subject: c.subject, detail: c.detail, coarse: c.coarse, byPart },
        version: litV() >= 0 && versions[litV()] ? versions[litV()].name : '', done, commits: commits.length, files: files.size };
    },
    state() {
      return { now, end: END, done, commits: commits.length, playing, version: litV(), part: focus.part, mode, allLit: wholeOn, cam: { y: camY.x, d: camD.x, az: cam.az, el: camE.x } };
    },
  };
}
