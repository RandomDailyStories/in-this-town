// The page side of the town renderer. Node calls setup(episode) once, then frame(t) for every
// video frame; each call poses the actors, moves the camera, renders the 3D scene with depth of
// field and glow, draws the captions on top and returns the frame as a JPEG data URL.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SETS } from './sets.js';
import { makeActor, poseActor, makeProp, clamp, lerp, smooth } from './kit.js';
import { makeGiant, poseGiant, aimGiant } from './giant.js';

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const EASE = { linear: (t) => t, inout: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2), out: (t) => 1 - Math.pow(1 - t, 3), in: (t) => t * t * t, smooth };
const Y = new THREE.Vector3(0, 1, 0);
const S = {};

window.setup = async (ep, opt) => {
  S.ep = ep; S.W = opt.width; S.H = opt.height; S.k = opt.width / 1080;
  // camera presets (renderer/catalog.json): the shot's own fields win; @SELF is the actor the camera is tied to
  for (const sh of ep.shots) {
    const c = sh.camera ?? {};
    if (!c.preset) continue;
    const p = opt.presets?.[c.preset];
    if (!p) throw new Error(`unknown camera preset "${c.preset}"`);
    const giant = c.giant ?? Object.keys(ep.cast ?? {}).find((k) => ep.cast[k].kind === 'giant') ?? '';
    const self = (c.rel ?? '').split('.')[0];
    const merged = { ...p, ...c };
    if (p.rel && /SELF|GIANT/.test(p.rel)) merged.rel = p.rel; // the preset says which part to film
    sh.camera = JSON.parse(JSON.stringify(merged).replaceAll('SELF', self).replaceAll('GIANT', giant));
  }
  await Promise.all(['CapFont', 'CapSans', 'Hand'].map((f) => document.fonts.load(`64px ${f}`)));
  const r = S.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  r.setPixelRatio(1);
  r.setSize(S.W, S.H);
  r.toneMapping = THREE.NeutralToneMapping;
  r.toneMappingExposure = ep.exposure ?? 1.0;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  document.body.appendChild(r.domElement);
  S.camera = new THREE.PerspectiveCamera(50, S.W / S.H, 0.1, 4000);
  S.composer = new EffectComposer(r);
  S.renderPass = new RenderPass(new THREE.Scene(), S.camera);
  S.bokeh = new BokehPass(new THREE.Scene(), S.camera, { focus: 10, aperture: 0.0005, maxblur: 0.01 });
  S.bloom = new UnrealBloomPass(new THREE.Vector2(Math.round(S.W / 2), Math.round(S.H / 2)), 0.35, 0.45, 0.82);
  S.composer.addPass(S.renderPass);
  S.composer.addPass(S.bokeh);
  S.composer.addPass(S.bloom);
  S.composer.addPass(new OutputPass());

  S.sets = {};
  for (const name of new Set(ep.shots.map((s) => s.set))) {
    if (!SETS[name]) throw new Error(`unknown set "${name}"`);
    S.sets[name] = SETS[name]({ seed: ep.seed ?? 7 });
  }
  // one copy of each cast member in each set they appear in
  S.cast = {};
  for (const sh of ep.shots) for (const spec of sh.actors ?? []) {
    const key = `${sh.set}:${spec.who}`;
    if (S.cast[key]) continue;
    const look = ep.cast?.[spec.who];
    if (!look) throw new Error(`no look for cast member "${spec.who}"`);
    const a = look.kind === 'giant' ? makeGiant({ seed: Object.keys(ep.cast).indexOf(spec.who), ...look }) : makeActor(look);
    a.root.visible = false;
    S.sets[sh.set].scene.add(a.root);
    S.cast[key] = a;
  }
  // loose props (a falling leaf...) per shot
  S.props = {};
  ep.shots.forEach((sh, i) => (sh.props ?? []).forEach((p, j) => {
    const m = makeProp(p.kind);
    m.visible = false;
    m.scale.setScalar(p.scale ?? 1);
    S.sets[sh.set].scene.add(m);
    S.props[`${i}:${j}`] = m;
  }));
  S.out = document.createElement('canvas');
  S.out.width = S.W; S.out.height = S.H;
  S.ctx = S.out.getContext('2d');
  for (const set of Object.values(S.sets)) {
    set.fillLight = new THREE.DirectionalLight('#b8c6e6', 0);
    set.scene.add(set.fillLight, set.fillLight.target);
    r.compile(set.scene, S.camera);
  }
  const gl = r.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  return { renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) };
};

function shotAt(t) {
  const shots = S.ep.shots;
  for (let i = 0; i < shots.length; i++) if (t < shots[i].end) return i;
  return shots.length - 1;
}

// A camera or prop position can be absolute, relative to an actor (local frame: x right, y up,
// z forward) or to a set anchor: "rel": "hero" / "rel": "#door".
function frameOf(rel, set) {
  if (!rel) return null;
  if (rel.startsWith('#')) {
    const an = set.anchors?.[rel.slice(1)];
    if (!an) throw new Error(`unknown anchor ${rel}`);
    return { pos: V(an.pos), yaw: (an.yaw ?? 0) * Math.PI / 180 };
  }
  const [who, part] = rel.split('.');
  const a = S.cast[`${S.cur.set}:${who}`];
  if (!a) throw new Error(`camera rel: no actor ${who} in this shot`);
  if (part) return { pos: resolvePoint(`@${rel}`, set), yaw: a.root.rotation.y, scale: a.scale ?? 1 };
  return { pos: a.root.position.clone().setY(S.cur._ground?.[rel] ?? a.root.position.y), yaw: a.root.rotation.y, scale: a.scale ?? 1 };
}
const toWorld = (off, fr, k = 1) => (fr ? V(off).multiplyScalar(k).applyAxisAngle(Y, fr.yaw).add(fr.pos) : V(off));

function resolvePoint(p, set) {
  if (typeof p === 'string' && p.startsWith('@')) {
    const [who, part] = p.slice(1).split('.');
    const a = S.cast[`${S.cur.set}:${who}`];
    if (!a) throw new Error(`no actor ${who} in this shot`);
    if (a.point) return a.point(part);
    a.root.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    (part === 'hand' ? a.handR : part === 'head' ? a.neck : a.root).getWorldPosition(v);
    if (part === 'head') v.y += 0.7;
    if (part === 'hand') v.add(new THREE.Vector3(0, 0.15, 0));
    return v;
  }
  return V(p);
}

function placeActor(a, spec, set, lt, u) {
  a.root.visible = true;
  const m0 = spec.move?.[0] ?? 0, m1 = spec.move?.[1] ?? 1;
  const mu = (spec.easeMove ? EASE.inout : EASE.linear)(clamp((u - m0) / Math.max(1e-6, m1 - m0)));
  let pos, yaw = (spec.face ?? 0) * Math.PI / 180;
  const relFrame = spec.rel ? frameOf(spec.rel, set) : null;
  if (spec.rel) {
    const fr = frameOf(spec.rel, set);
    spec = { ...spec, rel: null, at: toWorld(spec.at ?? [0, 0, 0], fr).toArray(), to: spec.to && toWorld(spec.to, fr).toArray(), face: spec.face != null ? spec.face + fr.yaw * 180 / Math.PI : null };
    yaw = (spec.face ?? 0) * Math.PI / 180;
  }
  if (spec.path && set.path) { const p = set.path(spec.path, mu); pos = p.pos; if (spec.face == null) yaw = p.yaw; }
  else if (spec.to) {
    pos = V(spec.at).lerp(V(spec.to), mu);
    if (spec.face == null) { const d = V(spec.to).sub(V(spec.at)); yaw = Math.atan2(d.x, d.z); }
  } else pos = V(spec.at ?? [0, 0, 0]);
  a.root.position.copy(pos);
  a.root.rotation.set(0, yaw, 0);
  const moving = (spec.to || spec.path) && u > m0 && u < m1;
  const anim = moving ? (spec.anim ?? 'walk') : (spec.still ?? (spec.to || spec.path ? 'idle' : spec.anim ?? 'idle'));
  S.cur._ground[spec.who] = pos.y;
  if (a.isGiant) {
    poseGiant(a, anim, lt + (spec.phase ?? 0), { ...spec, talk: spec.talk ?? (S.cur.speaker === spec.who) });
    if (spec.headAt) { // put the giant where its face lands on this spot (a window, a roof...)
      const fr = relFrame;
      a.root.updateMatrixWorld(true);
      const h = spec.headTo ? spec.headAt.map((x, i) => lerp(x, spec.headTo[i], mu)) : spec.headAt;
      a.root.position.add(toWorld(h, fr).sub(a.point('face')));
    }
    a._spec = spec;
    return;
  }
  poseActor(a, anim, lt + (spec.phase ?? 0), spec);
  let e = spec.expr ?? 'smile';
  for (const [at, ex] of spec.exprs ?? []) if (u >= at) e = ex;
  a.setExpr(e);
  a.setHeld(spec.hold ?? null);
}

function applyCamera(c, u, lt, set) {
  const e = (EASE[c.ease ?? 'inout'] ?? EASE.inout)(u);
  const fr = frameOf(c.rel, set);
  const k = c.scaled && fr?.scale ? fr.scale : 1;
  const pt = (p) => (typeof p === 'string' ? resolvePoint(p, set) : toWorld(p, fr, k));
  let pos, look;
  if (c.orbit) {
    const o = c.orbit, ang = lerp(o.a0, o.a1 ?? o.a0, e) * Math.PI / 180, rad = lerp(o.r0, o.r1 ?? o.r0, e), y = lerp(o.y0, o.y1 ?? o.y0, e);
    pos = toWorld([Math.sin(ang) * rad, y, Math.cos(ang) * rad], fr ?? { pos: V(o.center ?? [0, 0, 0]), yaw: 0 }, k);
    if (fr && o.center) pos.add(V(o.center).multiplyScalar(k).applyAxisAngle(Y, fr.yaw));
    look = pt(c.look ?? o.center ?? [0, 0, 0]);
    if (c.lookTo) look.lerp(pt(c.lookTo), e);
  } else {
    pos = toWorld(c.from, fr, k).lerp(toWorld(c.to ?? c.from, fr, k), e);
    look = pt(c.look).lerp(pt(c.lookTo ?? c.look), e);
  }
  const amp = (c.shake ?? 0.04) * (c.scaled ? Math.max(1, k * 3) : 1);
  pos.x += amp * (Math.sin(lt * 1.3) * 0.6 + Math.sin(lt * 2.9 + 1) * 0.4);
  pos.y += amp * (Math.sin(lt * 1.1 + 2) * 0.6 + Math.sin(lt * 3.7) * 0.3);
  S.camera.position.copy(pos);
  S.camera.up.set(...(c.up ?? [0, 1, 0]));
  S.camera.lookAt(look);
  if (c.roll) S.camera.rotateZ(lerp(c.roll[0], c.roll[1] ?? c.roll[0], e) * Math.PI / 180);
  S.camera.fov = lerp(c.fov ?? 50, c.fovTo ?? c.fov ?? 50, e);
  S.camera.updateProjectionMatrix();
  S.look = look;
}

function placeProps(i, sh, set, lt, u) {
  for (const [key, m] of Object.entries(S.props)) if (!key.startsWith(`${i}:`)) m.visible = false;
  (sh.props ?? []).forEach((p, j) => {
    const m = S.props[`${i}:${j}`];
    const m0 = p.move?.[0] ?? 0, m1 = p.move?.[1] ?? 1, k = clamp((u - m0) / Math.max(1e-6, m1 - m0));
    m.visible = u >= (p.show ?? 0);
    const fr = frameOf(p.rel, set);
    const a = typeof p.at === 'string' ? resolvePoint(p.at, set) : toWorld(p.at, fr);
    const b = p.to ? (typeof p.to === 'string' ? resolvePoint(p.to, set) : toWorld(p.to, fr)) : a.clone();
    const q = (p.ease ? EASE[p.ease] : EASE.out)(k);
    m.position.copy(a).lerp(b, q);
    if (p.flutter) {
      const f = (1 - q) * p.flutter;
      m.position.x += Math.sin(lt * 3.1) * f;
      m.position.z += Math.cos(lt * 2.3) * f * 0.6;
      m.rotation.set(Math.sin(lt * 2.7) * 0.9 * (1 - q) - 0.6 * q, lt * 1.5 * (1 - q), Math.cos(lt * 3.3) * 0.7 * (1 - q));
    } else if (p.rot) m.rotation.set(...p.rot.map((d) => d * Math.PI / 180));
  });
}

window.frame = (t, quality = 0.92) => {
  const i = shotAt(t), sh = S.ep.shots[i], set = S.sets[sh.set];
  S.cur = sh; sh._ground = sh._ground ?? {};
  const dur = sh.end - sh.start, lt = t - sh.start, u = clamp(lt / dur);
  set.mood?.(sh.mood ?? 'day');
  set.update?.(t, sh, u, lt);
  for (const [key, a] of Object.entries(S.cast)) if (key.startsWith(`${sh.set}:`)) a.root.visible = false;
  for (const spec of sh.actors ?? []) placeActor(S.cast[`${sh.set}:${spec.who}`], spec, set, lt, u);
  placeProps(i, sh, set, lt, u);
  applyCamera(sh.camera, u, lt, set);
  set.fillLight.position.copy(S.camera.position);
  set.fillLight.target.position.copy(S.look);
  set.fillLight.intensity = sh.fill ?? set.fill?.(sh.mood ?? 'day') ?? 0;
  for (const spec of sh.actors ?? []) {
    const a = S.cast[`${sh.set}:${spec.who}`];
    if (!a.isGiant) continue;
    const target = (x) => (x == null || x === false ? null : x === 'camera' ? S.camera.position : typeof x === 'string' ? resolvePoint(x, set) : V(x));
    aimGiant(a, target(spec.lookAt), target(spec.gaze ?? spec.lookAt ?? 'camera'));
  }

  S.renderPass.scene = set.scene;
  S.bokeh.scene = set.scene;
  const dof = sh.camera.dof;
  S.bokeh.enabled = !!dof;
  if (dof) {
    const focusOn = dof.on ? resolvePoint(dof.on, set) : S.look;
    S.bokeh.uniforms.focus.value = dof.focus ?? S.camera.position.distanceTo(focusOn);
    S.bokeh.uniforms.aperture.value = dof.aperture ?? 0.0012;
    S.bokeh.uniforms.maxblur.value = dof.maxblur ?? 0.012;
  }
  S.bloom.strength = sh.bloom ?? set.bloom ?? 0.35;
  S.bloom.threshold = set.bloomThreshold ?? 0.82;
  S.composer.render();

  const g = S.ctx;
  g.globalAlpha = 1;
  g.drawImage(S.renderer.domElement, 0, 0);
  // fades: flash to/from white or black at the shot edges
  for (const [kind, edge] of [[sh.fadeIn, 'in'], [sh.fadeOut, 'out']]) {
    if (!kind) continue;
    const [color, len] = Array.isArray(kind) ? kind : [kind, 0.35];
    const a = edge === 'in' ? 1 - clamp(lt / len) : clamp((lt - (dur - len)) / len);
    if (a > 0) { g.globalAlpha = smooth(a); g.fillStyle = color; g.fillRect(0, 0, S.W, S.H); g.globalAlpha = 1; }
  }
  drawCaptions(g, sh, t);
  return S.out.toDataURL('image/jpeg', quality);
};

// ---------- captions: the sentence on top, the spoken word big and yellow in the middle ----------
function wrap(g, text, maxW) {
  const words = text.split(/\s+/), lines = [];
  let cur = '';
  for (const w of words) {
    const tryL = cur ? `${cur} ${w}` : w;
    if (g.measureText(tryL).width > maxW && cur) { lines.push(cur); cur = w; } else cur = tryL;
  }
  if (cur) lines.push(cur);
  return lines;
}

function drawCaptions(g, sh, t) {
  const k = S.k, cap = S.ep.captions ?? {};
  if (sh.say && cap.top !== false) {
    const size = Math.round((cap.topSize ?? 38) * k), pad = Math.round(16 * k);
    g.font = `${size}px CapSans`;
    const lines = wrap(g, sh.say, S.W * 0.74);
    const lh = size * 1.2, bw = Math.max(...lines.map((l) => g.measureText(l).width)) + pad * 2, bh = lines.length * lh + pad * 1.1;
    const x = (S.W - bw) / 2, y = S.H * (cap.topY ?? 0.105);
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.beginPath(); g.roundRect(x, y, bw, bh, 10 * k); g.fill();
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((l, i) => g.fillText(l, S.W / 2, y + pad * 0.55 + lh * (i + 0.5)));
  }
  const words = sh.words ?? [];
  let w = null;
  for (let i = 0; i < words.length; i++) {
    const next = words[i + 1];
    if (t >= words[i].start && t < (next ? next.start : Math.min(sh.end, words[i].end + 0.35))) { w = words[i]; break; }
  }
  if (!w) return;
  const word = w.text.replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, '');
  if (!word) return;
  const pop = 1 + 0.22 * (1 - smooth(clamp((t - w.start) / 0.1)));
  const size = Math.round((cap.wordSize ?? 104) * k * pop);
  g.font = `${size}px CapFont`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const x = S.W / 2, y = S.H * (cap.wordY ?? 0.67);
  g.lineJoin = 'round';
  g.lineWidth = size * 0.2;
  g.strokeStyle = '#000000';
  g.strokeText(word, x, y);
  g.fillStyle = cap.wordColor ?? '#FFE52E';
  g.fillText(word, x, y);
}
