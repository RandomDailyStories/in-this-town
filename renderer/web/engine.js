// The page side of the town renderer. Node calls setup(episode) once, then frame(t) for every
// video frame; each call poses the actors, moves the camera, renders the 3D scene with depth of
// field and glow, draws the captions on top and returns the frame as a JPEG data URL.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SETS } from './sets.js';
import { makeActor, poseActor, makeProp, clamp, lerp, smooth, rng } from './kit.js';
import { makeGiant, poseGiant, aimGiant } from './giant.js';
import { buildPlace } from './places.js';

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
  // a light grade: a little more colour and contrast, and a soft vignette
  S.grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, sat: { value: ep.grade?.sat ?? 1.14 }, con: { value: ep.grade?.contrast ?? 1.05 }, vig: { value: ep.grade?.vignette ?? 0.22 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D tDiffuse; uniform float sat, con, vig; varying vec2 vUv; void main() { vec4 c = texture2D(tDiffuse, vUv); float l = dot(c.rgb, vec3(0.299, 0.587, 0.114)); vec3 col = mix(vec3(l), c.rgb, sat); col = (col - 0.5) * con + 0.5; vec2 d = vUv - 0.5; col *= 1.0 - vig * smoothstep(0.25, 0.85, length(d * vec2(1.0, 0.75)) * 1.4); gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a); }',
  });
  S.composer.addPass(S.grade);

  S.sets = {};
  // places (renderer/places.json, or the episode's own "places") are built from prefabs and parts
  const prefabs = { ...(opt.prefabs ?? {}), ...(ep.prefabs ?? {}) };
  for (const sh of ep.shots) if (sh.place) sh.set = `place:${sh.place}`;
  for (const name of new Set(ep.shots.map((s) => s.set))) {
    if (name.startsWith('place:')) {
      const pn = name.slice(6), def = ep.places?.[pn] ?? opt.places?.[pn];
      if (!def) throw new Error(`unknown place "${pn}"`);
      S.sets[name] = buildPlace(pn, def, prefabs, { seed: ep.seed ?? 7 });
      continue;
    }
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
    a.root.userData.actor = true;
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
    set.fxPool = makeFxPool(set.scene);
    set.scene.updateMatrixWorld(true); // so the camera checks see everything where it really is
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
  if (spec.cueWord) spec = { ...spec, cue: timeOf({ word: spec.cueWord }, S.cur) };
  else if (spec.cue != null && typeof spec.cue !== 'number') spec = { ...spec, cue: timeOf(spec.cue, S.cur) };
  if (spec.vanish != null && lt >= timeOf(spec.vanish, S.cur)) { a.root.visible = false; return; }
  if (spec.appear != null && lt < timeOf(spec.appear, S.cur)) { a.root.visible = false; return; }
  const spotOf = (v) => { const an = set.anchors?.[v.slice(1)]; if (!an) throw new Error(`unknown spot ${v}`); return an; };
  if (typeof spec.at === 'string') { const an = spotOf(spec.at); spec = { ...spec, at: an.pos, face: spec.face ?? an.yaw ?? 0 }; }
  if (typeof spec.to === 'string') spec = { ...spec, to: spotOf(spec.to).pos };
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
  if (anim === 'sneeze' && !spec.exprs) {
    const cue = spec.cue ?? 1.0, tt = lt + (spec.phase ?? 0);
    e = tt < cue - 0.9 ? (spec.expr ?? 'neutral') : tt < cue ? 'ahh' : tt < cue + 0.7 ? 'sneeze' : (spec.after ?? 'surprised');
  }
  a.setExpr(e);
  a.setHeld(spec.hold ?? null);
}

function applyCamera(c, u, lt, set) {
  const e = (EASE[c.ease ?? (c.shot ? 'smooth' : 'inout')] ?? EASE.inout)(u);
  const fr = frameOf(c.rel, set);
  const k = c.scaled && fr?.scale ? fr.scale : 1;
  const pt = (p) => (typeof p === 'string' ? resolvePoint(p, set) : toWorld(p, fr, k));
  let pos, look;
  if (c.shot) {
    const f = autoCamera(c, set, e);
    pos = f.pos; look = f.look;
    c = { ...c, fov: c.fov ?? f.fov, fovTo: c.fovTo ?? c.fov ?? f.fov, shake: c.shake ?? 0.025, collide: f.fixed ? false : c.collide };
  } else if (c.orbit) {
    const o = c.orbit, ang = lerp(o.a0, o.a1 ?? o.a0, e) * Math.PI / 180, rad = lerp(o.r0, o.r1 ?? o.r0, e), y = lerp(o.y0, o.y1 ?? o.y0, e);
    pos = toWorld([Math.sin(ang) * rad, y, Math.cos(ang) * rad], fr ?? { pos: V(o.center ?? [0, 0, 0]), yaw: 0 }, k);
    if (fr && o.center) pos.add(V(o.center).multiplyScalar(k).applyAxisAngle(Y, fr.yaw));
    look = pt(c.look ?? o.center ?? [0, 0, 0]);
    if (c.lookTo) look.lerp(pt(c.lookTo), e);
  } else {
    pos = toWorld(c.from, fr, k).lerp(toWorld(c.to ?? c.from, fr, k), e);
    look = pt(c.look).lerp(pt(c.lookTo ?? c.look), e);
  }
  if (c.collide !== false) pos = avoidWalls(pos, look, set);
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

// ---------- the automatic camera: say what to show, the engine finds where to stand ----------
// "camera": {"shot": "close" | "medium" | "full" | "wide" | "low" | "high" | "top" | "detail" | "two" | "over" | "pov" | "establish",
//            "on": "hero" | ["hero", "mum"] | "#spot" | "@hero.hand" | "<named item>", "from": "<who>" (over, pov),
//            "side": "front" | "left" | "right" | "back" | degrees, "move": "in" | "out" | "left" | "right" | "up" | "down" | "static"}
const D2R = Math.PI / 180, BOX = new THREE.Box3(), _c = new THREE.Vector3(), _s = new THREE.Vector3();
function headOf(a) {
  a.root.updateMatrixWorld(true);
  return a.isGiant ? a.point('face') : a.neck.localToWorld(new THREE.Vector3(0, 0.66, 0.2));
}
function subject(ref, set) {
  if (typeof ref !== 'string') { const b = V(ref); return { base: b.clone(), center: b.clone(), head: b.clone(), height: 3, width: 3, headSize: 2, yaw: 0 }; }
  if (ref.startsWith('#')) {
    const an = set.anchors?.[ref.slice(1)];
    if (!an) throw new Error(`camera on ${ref}: no such spot`);
    const b = V(an.pos);
    return { base: b, center: b.clone().add(V([0, 2.6, 0])), head: b.clone().add(V([0, 4.4, 0])), height: 5.1, width: 4, headSize: 2.6, yaw: (an.yaw ?? 0) * D2R };
  }
  if (ref.startsWith('@')) {
    const p = resolvePoint(ref, set), a = S.cast[`${S.cur.set}:${ref.slice(1).split('.')[0]}`];
    const k = a?.isGiant ? a.L.height / 5.1 : 1;
    return { base: p.clone(), center: p.clone(), head: p.clone(), height: 1.4 * k, width: 1.4 * k, headSize: 1.4 * k, yaw: a?.root.rotation.y ?? 0, part: true };
  }
  const a = S.cast[`${S.cur.set}:${ref}`], obj = a?.root ?? set.named?.[ref];
  if (!obj) throw new Error(`camera on "${ref}": no actor or named item of that name in this shot`);
  obj.updateMatrixWorld(true);
  BOX.setFromObject(obj); BOX.getCenter(_c); BOX.getSize(_s);
  const lying = !!a && Math.abs(a.root.rotation.x) > 0.5;
  const height = lying ? Math.max(_s.x, _s.z) : _s.y;
  return { base: V([_c.x, BOX.min.y, _c.z]), center: _c.clone(), head: a ? headOf(a) : V([_c.x, BOX.max.y - _s.y * 0.2, _c.z]), height, width: Math.max(_s.x, _s.z),
    headSize: a ? (a.isGiant ? a.L.height * 0.16 : 2.6) : _s.y * 0.6, yaw: obj.rotation.y, lying, actor: a };
}
const SIDE = { front: 0, left: -50, right: 50, back: 180, behind: 180 };
function autoCamera(c, set, e) {
  const aspect = S.W / S.H, first = S.cur.actors?.[0]?.who;
  const fit = (E, Wd, fovDeg) => { const vf = fovDeg * D2R, hf = 2 * Math.atan(Math.tan(vf / 2) * aspect); return Math.max(E / 2 / Math.tan(vf / 2), Wd / 2 / Math.tan(hf / 2)); };
  const push = c.move === 'out' ? lerp(0.94, 1.08, e) : c.move === 'static' || c.move === 'left' || c.move === 'right' || c.move === 'up' || c.move === 'down' ? 1 : lerp(1.08, 0.94, e);
  if (c.shot === 'establish' || (c.shot === 'wide' && c.on == null && !first)) {
    const v = set.views?.[c.view ?? 'wide'];
    if (v) { const p0 = V(v.from), p1 = V(v.to ?? v.from); const look = V(v.look); const pos = p0.lerp(p1, e); if (!v.to) pos.sub(look).multiplyScalar(push).add(look); return { pos, look, fov: v.fov ?? 60, fixed: true }; }
    const b = set.bounds; const ctr = b ? V([(b.min[0] + b.max[0]) / 2, 3, (b.min[2] + b.max[2]) / 2]) : V([0, 3, 0]);
    return { pos: b ? V([b.max[0] - 1, b.max[1] - 1, b.max[2] - 1]) : V([18, 10, 26]), look: ctr, fov: 62 };
  }
  if (c.shot === 'pov' || c.shot === 'over') {
    const A = subject(c.from ?? first, set), B = subject(c.on, set);
    const tgt = B.part ? B.head : B.actor ? B.head : B.center;
    const dir = tgt.clone().sub(A.head).setY(0).normalize();
    if (c.shot === 'pov') return { pos: A.head.clone().addScaledVector(dir, 0.7).add(V([0, 0.1, 0])), look: tgt, fov: c.fov ?? 62 };
    const side = V([dir.z, 0, -dir.x]).multiplyScalar(c.side === 'left' ? -1 : 1);
    const k = A.headSize / 2.6;
    return { pos: A.head.clone().addScaledVector(dir, -4.4 * k * push).addScaledVector(side, 2.1 * k).add(V([0, 0.2 * k, 0])), look: tgt.clone().add(V([0, -0.3, 0])), fov: c.fov ?? 46, own: [A.actor, B.actor] };
  }
  const refs = Array.isArray(c.on) && typeof c.on[0] === 'string' ? c.on : [c.on ?? first];
  let own;
  if (refs[0] == null) return autoCamera({ ...c, shot: 'establish' }, set, e);
  const subs = refs.map((r) => subject(r, set));
  own = subs.map((x) => x.actor).filter(Boolean);
  let tgt, E, Wd, elev, fov, yaw, alt = 0;
  if (subs.length > 1 || c.shot === 'two') {
    const heads = subs.map((s) => (s.actor ? s.head : s.center));
    tgt = heads.reduce((p, q) => p.add(q), V([0, 0, 0])).multiplyScalar(1 / heads.length).add(V([0, -0.8, 0]));
    let spread = 0; for (const p of heads) for (const q of heads) spread = Math.max(spread, Math.hypot(p.x - q.x, p.z - q.z));
    const H = Math.max(...subs.map((s) => s.height));
    E = H * 1.05; Wd = spread + subs[0].width * 1.6; elev = 0.9; fov = 50;
    // look from the side the pair is facing, square to the line between them
    const fx = subs.reduce((t, s) => t + Math.sin(s.yaw), 0), fz = subs.reduce((t, s) => t + Math.cos(s.yaw), 0);
    const a0 = heads[0], a1 = heads[heads.length - 1], ln = Math.atan2(a1.x - a0.x, a1.z - a0.z);
    yaw = ln + Math.PI / 2;
    if (Math.sin(yaw) * fx + Math.cos(yaw) * fz < 0) yaw += Math.PI;
  } else {
    const s = subs[0], H = s.height;
    yaw = s.yaw;
    if (s.lying) { // someone lying down: look down on them from above their chest
      const E2 = c.shot === 'close' ? 3.2 : c.shot === 'full' || c.shot === 'wide' ? H * 1.4 : 5.5;
      const t2 = c.shot === 'close' ? s.head.clone() : s.head.clone().lerp(s.center, 0.5);
      const toFeet = s.center.clone().sub(s.head).setY(0).normalize();
      const d = fit(E2, E2 * 0.8, 42) * push;
      return { pos: t2.clone().add(V([0, d * 0.88, 0])).addScaledVector(toFeet, d * 0.45), look: t2, fov: 42 };
    }
    switch (c.shot ?? 'medium') {
      case 'close': tgt = s.head.clone().add(V([0, -0.15 * s.headSize / 2.6, 0])); E = s.headSize * 1.15; Wd = s.headSize * 1.3; elev = 0.2 * s.headSize / 2.6; fov = 40; alt = 22; break;
      case 'full': tgt = s.base.clone().add(V([0, H * 0.5, 0])); E = H * 1.3; Wd = s.width * 1.6; elev = H * 0.08; fov = 50; alt = 20; break;
      case 'wide': tgt = s.base.clone().add(V([0, H * 0.45, 0])); E = Math.max(H * 3, 16); Wd = E * 0.6; elev = H * 0.45 + 1.5; fov = 58; alt = 15; break;
      case 'low': tgt = s.base.clone().add(V([0, H * 0.62, 0])); E = H * 1.45; Wd = s.width * 1.6; elev = -H * 0.45; fov = 58; alt = 15; break;
      case 'high': tgt = s.base.clone().add(V([0, H * 0.4, 0])); E = H * 1.7; Wd = s.width * 2; elev = H * 1.3; fov = 50; alt = 15; break;
      case 'top': tgt = s.center.clone(); E = Math.max(H, s.width) * 2.4; Wd = E * 0.6; fov = 55; break;
      case 'detail': tgt = (s.part ? s.head : s.center).clone(); E = c.size ?? Math.max(1.2, Math.min(H, 4) * 1.3); Wd = E * 0.8; elev = E * 0.25; fov = 38; alt = 25; break;
      default: tgt = s.actor ? s.head.clone().lerp(s.base, 0.32) : s.center.clone(); E = s.actor ? H * 0.72 : H * 1.2; Wd = Math.max(s.width * 1.3, H * 0.6); elev = H * 0.06; fov = 45; alt = 20;
    }
  }
  const d0 = fit(E, Wd, c.fov ?? fov), d = d0 * push;
  if (c.shot === 'top') return { pos: tgt.clone().add(V([0, d, 0.02 * d])), look: tgt, fov: c.fov ?? fov };
  const side = typeof c.side === 'number' ? c.side : SIDE[c.side] ?? (S.shotIndex % 2 ? alt : -alt);
  let ang = yaw + side * D2R, lift = 0;
  // a clear view: try angles around the subject until nothing stands in between. Tested at the
  // farthest point of the camera's move, so the choice holds for the whole shot.
  if (c.collide !== false) {
    const at = (a, y) => tgt.clone().add(V([Math.sin(a) * d0 * 1.1, elev + y, Math.cos(a) * d0 * 1.1]));
    let found = false;
    // the whole framed area must be in view: its middle, its bottom and both sides, not just one line
    // (for close and medium shots a table or a counter in front of the waist is fine, so only full and wider shots check low)
    const low = ['full', 'wide', 'low', 'high'].includes(c.shot) || subs.length > 1;
    const framed = (a) => { const sd = V([Math.cos(a), 0, -Math.sin(a)]); return [tgt, tgt.clone().add(V([0, E * 0.3, 0])), tgt.clone().addScaledVector(sd, Wd * 0.38), tgt.clone().addScaledVector(sd, -Wd * 0.38), ...(low ? [tgt.clone().add(V([0, -E * 0.42, 0]))] : [])]; };
    let best = null;
    for (const [da, dy] of VIEWS) {
      const a = ang + da * D2R, p = at(a, dy * d0);
      if (!framed(a).every((q) => clearLine(q, p, set, own))) continue;
      const cl = clutterAt(p, tgt, set, c.fov ?? fov, own, true);
      if (cl === 0) { best = [a, dy]; break; }
      if (!best || cl < best[2]) best = [a, dy, cl];
    }
    if (best) { ang = best[0]; lift = best[1] * d0; found = true; }
    if (!found) { // nothing is clear: step in front of whatever is in the way
      const p = at(ang, 0), dir = p.clone().sub(tgt).normalize();
      RC.set(tgt, dir); RC.near = 0.3; RC.far = d0 * 1.1;
      const h = RC.intersectObjects(occludersOf(set), false)[0];
      if (h) { const k = Math.max(0.55, (h.distance - 0.5) / d0); return { pos: tgt.clone().add(V([Math.sin(ang) * d0 * k, elev * k, Math.cos(ang) * d0 * k])), look: tgt, fov: c.fov ?? fov, own }; }
    }
  }
  if (c.move === 'left') ang += lerp(10, -10, e) * D2R; else if (c.move === 'right') ang += lerp(-10, 10, e) * D2R;
  const pos = tgt.clone().add(V([Math.sin(ang) * d, elev + lift, Math.cos(ang) * d]));
  if (c.move === 'up') pos.y += lerp(-0.25, 0.25, e) * E; else if (c.move === 'down') pos.y += lerp(0.25, -0.25, e) * E;
  return { pos, look: tgt, fov: c.fov ?? fov, own };
}
const VIEWS = [[0, 0], [25, 0], [-25, 0], [0, 0.35], [50, 0], [-50, 0], [25, 0.45], [-25, 0.45], [0, 0.7], [70, 0.2], [-70, 0.2], [50, 0.7], [-50, 0.7], [0, 1.1]];
const _hit = new THREE.Vector3();
// something right in front of the lens (a mug, a box, a ball) would fill a corner of the picture
function clutterAt(pos, tgt, set, fovDeg, own = [], count = false) {
  let n = 0;
  const far = Math.max(2.6, pos.distanceTo(tgt) * 0.45);
  const fwd = tgt.clone().sub(pos).normalize(), right = V([-fwd.z, 0, fwd.x]).normalize(), up = right.clone().cross(fwd).normalize();
  const tv = Math.tan(fovDeg * D2R / 2), th = tv * S.W / S.H;
  for (const [x, y] of [[-1, -1], [1, -1], [0, -1], [-1, 0], [1, 0], [-0.5, -0.6], [0.5, -0.6]]) {
    const d = fwd.clone().addScaledVector(right, x * th * 0.9).addScaledVector(up, y * tv * 0.9).normalize();
    RC.set(pos, d); RC.near = 0.05; RC.far = far;
    if (RC.intersectObjects(occludersOf(set), false).length) { if (!count) return true; n++; continue; }
    for (const a of [...(set.extras ?? []), ...Object.entries(S.cast).filter(([k, x]) => k.startsWith(`${S.cur.set}:`) && x.root.visible && !own.includes(x) && !x.isGiant).map(([, x]) => x)]) {
      BOX.setFromObject(a.root);
      if (RC.ray.intersectBox(BOX, _hit) && _hit.distanceTo(pos) < far) { if (!count) return true; n++; break; }
    }
  }
  return count ? n : false;
}
function clearLine(from, to, set, own = []) {
  const dir = to.clone().sub(from), dist = dir.length();
  dir.divideScalar(dist);
  RC.set(from, dir); RC.near = 0.3; RC.far = dist;
  if (RC.intersectObjects(occludersOf(set), false).length) return false;
  if (set.bounds) { const b = set.bounds; if (to.x < b.min[0] || to.x > b.max[0] || to.z < b.min[2] || to.z > b.max[2] || to.y > b.max[1]) return false; }
  for (const a of set.extras ?? []) { // background people in the way
    BOX.setFromObject(a.root);
    if (RC.ray.intersectBox(BOX, _hit) && _hit.distanceTo(from) < dist - 0.5 && _hit.distanceTo(from) > 0.8) return false;
  }
  for (const [key, a] of Object.entries(S.cast)) { // other people in the way
    if (!key.startsWith(`${S.cur.set}:`) || !a.root.visible || own.includes(a) || a.isGiant) continue;
    BOX.setFromObject(a.root);
    if (RC.ray.intersectBox(BOX, _hit) && _hit.distanceTo(from) < dist - 0.5 && _hit.distanceTo(from) > 0.8) return false;
  }
  return true;
}

// The camera never goes inside a wall, a house or the ground: it moves in front of whatever is between
// it and what it looks at, and stays inside a room's walls.
const RC = new THREE.Raycaster();
function solidsOf(set) {
  if (set._solids) return set._solids;
  const out = [];
  const walk = (o) => {
    if (o.userData?.actor || o.isPoints || o.isLight) return;
    if (o.isMesh && (set.solids ? set.solids.includes(o) : (() => {
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!m || m.side === THREE.BackSide || m.transparent) return false;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      if (o.isInstancedMesh) return true;
      const sc = Math.max(Math.abs(o.scale.x), Math.abs(o.scale.y), Math.abs(o.scale.z));
      return o.geometry.boundingSphere.radius * sc >= 2.5;
    })())) out.push(o);
    for (const ch of o.children) walk(ch);
  };
  walk(set.scene);
  set._solids = out;
  return out;
}
// everything bigger than a hand hides what is behind it (for choosing a clear view)
function occludersOf(set) {
  if (set._occ) return set._occ;
  const out = [];
  const walk = (o) => {
    if (o.userData?.actor || o.isPoints || o.isLight) return;
    if (o.isMesh) {
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (m && m.side !== THREE.BackSide && !(m.transparent && m.opacity < 0.6)) {
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        const sc = Math.max(Math.abs(o.scale.x), Math.abs(o.scale.y), Math.abs(o.scale.z));
        if (o.isInstancedMesh || o.geometry.boundingSphere.radius * sc >= 0.45) out.push(o);
      }
    }
    for (const ch of o.children) walk(ch);
  };
  walk(set.scene);
  set._occ = out;
  return out;
}
function avoidWalls(pos, look, set) {
  const dir = pos.clone().sub(look), dist = dir.length();
  if (dist < 0.6) return pos;
  dir.divideScalar(dist);
  RC.set(look, dir); RC.near = 0.25; RC.far = dist;
  const hit = RC.intersectObjects(solidsOf(set), false)[0];
  let p = hit ? look.clone().addScaledVector(dir, Math.max(0.9, hit.distance - 0.6)) : pos;
  const b = set.bounds;
  if (b) p = V([clamp(p.x, b.min[0], b.max[0]), clamp(p.y, b.min[1], b.max[1]), clamp(p.z, b.min[2], b.max[2])]);
  return p;
}

// ---------- timing on a spoken word: {"word": "teleport", "offset": -0.2} or seconds ----------
function timeOf(t, sh) {
  if (typeof t === 'number') return t;
  if (t === 'end') return sh.end - sh.start - 0.35;
  if (t && t.word) {
    const want = String(t.word).toLowerCase().replace(/[^a-z0-9']/g, '');
    const w = (sh.words ?? []).find((x) => x.text.toLowerCase().replace(/[^a-z0-9']/g, '') === want);
    return (w ? w.start - sh.start : (sh.end - sh.start) * 0.5) + (t.offset ?? 0);
  }
  return t?.t ?? 0;
}

// ---------- effects: sneeze spray, teleport poof, sparkles, confetti, smoke ----------
// "fx": [{"kind": "spray" | "poof" | "sparkles" | "confetti" | "smoke", "who": "leo" (or "at": [x, y, z]),
//         "t": seconds or {"word": "..."}, "dur": 0.8, "size": 1}]
function makeFxPool(scene) {
  const ball = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false }), 260);
  const chip = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.15, 0.6), new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide, fog: false }), 140);
  for (const m of [ball, chip]) {
    m.userData.actor = true; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false;
    for (let i = 0; i < m.count; i++) m.setColorAt(i, new THREE.Color('#ffffff'));
    scene.add(m);
  }
  return { ball, chip };
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _sc = new THREE.Vector3(), _col = new THREE.Color();
function runFx(sh, set, lt) {
  const pool = set.fxPool;
  if (!pool) return;
  let nb = 0, nc = 0;
  const ball = (p, r, color) => { if (nb >= pool.ball.count) return; _m.compose(p, _q.identity(), _sc.set(r, r, r)); pool.ball.setMatrixAt(nb, _m); pool.ball.setColorAt(nb, _col.set(color)); nb++; };
  const chip = (p, rot, s, color) => { if (nc >= pool.chip.count) return; _m.compose(p, _q.setFromEuler(_e.set(rot[0], rot[1], rot[2])), _sc.set(s, s, s)); pool.chip.setMatrixAt(nc, _m); pool.chip.setColorAt(nc, _col.set(color)); nc++; };
  (sh.fx ?? []).forEach((fx, k) => {
    const t0 = timeOf(fx.t ?? 0, sh), dur = fx.dur ?? ({ spray: 0.8, poof: 0.9, sparkles: 1.4, confetti: 2.5, smoke: 2 }[fx.kind] ?? 1), age = lt - t0;
    if (age < 0 || age > dur) return;
    const a = fx.who ? S.cast[`${sh.set}:${fx.who}`] : null;
    const r = rng(1000 + k * 97 + (fx.seed ?? 0)), size = fx.size ?? (a?.isGiant ? a.L.height / 5.1 : 1), q = age / dur;
    let origin = fx.at ? V(fx.at) : null;
    if (fx.kind === 'spray') {
      const mouth = a ? a.neck.localToWorld(V([0, 0.42, 0.75])) : origin;
      const fwd = a ? a.neck.localToWorld(V([0, 0.3, 2.0])).sub(mouth).normalize() : V([0, 0, 1]);
      const side = V([fwd.z, 0, -fwd.x]).normalize(), up = side.clone().cross(fwd).normalize();
      for (let i = 0; i < 46; i++) {
        const sp = (5 + r() * 9) * size, ang = r() * Math.PI * 2, spread = Math.sqrt(r()) * 0.6;
        const d = fwd.clone().addScaledVector(side, Math.cos(ang) * spread).addScaledVector(up, Math.sin(ang) * spread + 0.1).normalize();
        const p = mouth.clone().addScaledVector(d, sp * age * (1 - 0.45 * age)).add(V([0, -4 * age * age * size, 0]));
        ball(p, (0.05 + r() * 0.07) * size * (1 - q * 0.8), r() < 0.5 ? '#ffffff' : '#cdeeff');
      }
      if (age < 0.3) for (let i = 0; i < 4; i++) ball(mouth.clone().addScaledVector(fwd, (0.9 + i * 0.5) * size * Math.min(1, age * 6)), (0.1 + 0.06 * i) * size * (1 - age / 0.3), '#eef8ff');
    } else if (fx.kind === 'poof' || fx.kind === 'smoke') {
      const c = origin ?? (a ? a.root.position.clone().add(V([0, 2.6 * size, 0])) : V([0, 2.6, 0]));
      const n = fx.kind === 'poof' ? 30 : 22;
      for (let i = 0; i < n; i++) {
        const ang = r() * Math.PI * 2, el = (r() - 0.35) * 1.4, sp = (fx.kind === 'poof' ? 1.4 + r() * 1.8 : 0.6 + r()) * size;
        const out = 1 - Math.pow(1 - Math.min(1, q * 1.4), 3);
        const p = c.clone().add(V([Math.cos(ang) * Math.cos(el) * sp * out, (fx.kind === 'smoke' ? 3 * q * size : Math.sin(el) * sp * out) + (r() - 0.5) * size, Math.sin(ang) * Math.cos(el) * sp * out]));
        const grow = fx.kind === 'poof' ? Math.sin(Math.PI * Math.min(1, q * 1.15)) : Math.sin(Math.PI * q);
        ball(p, (fx.kind === 'poof' ? 0.32 + r() * 0.5 : 0.6 + r() * 0.9) * size * grow, fx.kind === 'poof' ? (r() < 0.7 ? '#ffffff' : '#e9e4ff') : (r() < 0.5 ? '#9a9a9a' : '#bdbdbd'));
      }
      if (fx.kind === 'poof') for (let i = 0; i < 26; i++) {
        const ang = r() * Math.PI * 2, el = (r() - 0.3) * 1.6, sp = (4 + r() * 5) * size;
        const p = c.clone().add(V([Math.cos(ang) * Math.cos(el) * sp * q, Math.sin(el) * sp * q, Math.sin(ang) * Math.cos(el) * sp * q]));
        ball(p, 0.12 * size * (1 - q), r() < 0.5 ? '#fff6a8' : '#ffffff');
      }
    } else if (fx.kind === 'sparkles') {
      const c = origin ?? (a ? a.root.position.clone().add(V([0, 3 * size, 0])) : V([0, 3, 0]));
      for (let i = 0; i < 40; i++) {
        const ph = r() * Math.PI * 2, rad = (1 + r() * 2.5) * size, tw = Math.max(0, Math.sin(age * 9 + ph));
        ball(c.clone().add(V([Math.cos(ph + age * 1.5) * rad, (r() - 0.5) * 4 * size + age * 0.8, Math.sin(ph + age * 1.5) * rad])), 0.1 * size * tw * (1 - q * 0.6), r() < 0.5 ? '#fff6a8' : '#ffffff');
      }
    } else if (fx.kind === 'confetti') {
      const c = origin ?? (a ? a.root.position.clone() : V([0, 0, 0]));
      const cols = ['#e74c3c', '#f1c40f', '#3498db', '#2ecc71', '#9b59b6', '#ff7eb6'];
      for (let i = 0; i < 120; i++) {
        const x = (r() - 0.5) * 16 * size, z = (r() - 0.5) * 16 * size, y0 = (9 + r() * 6) * size, fall = (2.5 + r() * 2) * age * size;
        chip(c.clone().add(V([x + Math.sin(age * 3 + i) * 0.6, Math.max(0.05, y0 - fall), z])), [age * 5 + i, age * 3 + i * 0.7, age * 4], 0.35 * size, cols[i % cols.length]);
      }
    }
  });
  for (let i = nb; i < pool.ball.count; i++) { _m.makeScale(0, 0, 0); pool.ball.setMatrixAt(i, _m); }
  for (let i = nc; i < pool.chip.count; i++) { _m.makeScale(0, 0, 0); pool.chip.setMatrixAt(i, _m); }
  for (const m of [pool.ball, pool.chip]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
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
  runFx(sh, set, lt);
  S.shotIndex = i;
  applyCamera(sh.camera ?? (sh.actors?.length ? { shot: 'medium', on: sh.actors[0].who } : { shot: 'establish' }), u, lt, set);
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
  const dof = sh.camera?.dof;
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
