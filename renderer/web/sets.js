// The town's sets, built from code (no downloaded models). Each set returns
// { scene, update(t, shot, u), mood(name), path(spec, u), anchors }.
// Units: a character is 5.1 tall, so a door is about 7 and a floor about 10.
import * as THREE from 'three';
import {
  TAU, clamp, lerp, rng, pick, mat, glow, box, rbox, cyl, sphere, plane, mesh, instances, tex, sign, fitText,
  makeActor, poseActor, randomLook,
} from './kit.js';

export const SETS = {};

function lights(scene, { hemi = ['#fff3dd', '#6b5640', 1.4], amb = 0, sun = null, points = [] } = {}) {
  const out = {};
  out.hemi = new THREE.HemisphereLight(hemi[0], hemi[1], hemi[2]);
  scene.add(out.hemi);
  if (amb) { out.amb = new THREE.AmbientLight('#ffffff', amb); scene.add(out.amb); }
  if (sun) {
    const d = new THREE.DirectionalLight(sun.color ?? '#fff1dc', sun.int ?? 1.5);
    d.position.set(...sun.pos);
    d.target.position.set(...(sun.target ?? [0, 0, 0]));
    scene.add(d, d.target);
    if (sun.shadow) {
      d.castShadow = true;
      d.shadow.mapSize.set(2048, 2048);
      const c = d.shadow.camera, b = sun.shadow;
      c.left = -b; c.right = b; c.top = b; c.bottom = -b; c.near = 1; c.far = sun.far ?? 300;
      d.shadow.bias = -0.0005; d.shadow.normalBias = 0.04;
    }
    out.sun = d;
  }
  out.points = points.map(([x, y, z, color, int, dist, decay = 1.5]) => {
    const p = new THREE.PointLight(color, int, dist, decay);
    p.position.set(x, y, z);
    scene.add(p);
    return p;
  });
  return out;
}

// background people: built once, posed every frame
function crowd(scene, r) {
  const list = [];
  const add = (at, yawDeg, anim, opts = {}) => {
    const a = makeActor({ ...randomLook(r), ...opts.look });
    scene.add(a.root);
    a.setExpr(opts.expr ?? pick(r, ['smile', 'smile', 'neutral', 'happy', 'grin']));
    if (opts.hold) a.setHeld(opts.hold);
    const e = { a, at, yaw: yawDeg * Math.PI / 180, anim, phase: r() * 20, opts, walk: opts.walk };
    list.push(e);
    return e;
  };
  const update = (t) => {
    for (const e of list) {
      if (e.walk) {
        const p = e.walk(t + e.phase);
        e.a.root.position.copy(p.pos); e.a.root.rotation.set(0, p.yaw, 0);
      } else { e.a.root.position.set(...e.at); e.a.root.rotation.set(0, e.yaw, 0); }
      poseActor(e.a, e.anim, t + e.phase, e.opts);
    }
  };
  return { add, update, list };
}

const skyTex = (top, mid, bottom) => tex(16, 512, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, top); gr.addColorStop(0.48, mid); gr.addColorStop(0.52, bottom); gr.addColorStop(1, bottom);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});
function skyDome(scene, t, r = 1500) {
  const m = new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false, depthWrite: false });
  const s = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16), m);
  scene.add(s);
  return s;
}

function noiseTex(base, spots, { size = 256, n = 1400, rmin = 2, rmax = 7, repeat = [1, 1], seed = 3 } = {}) {
  const r = rng(seed);
  return tex(size, size, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < n; i++) { g.fillStyle = pick(r, spots); g.globalAlpha = 0.35 + r() * 0.5; g.fillRect(r() * w, r() * h, rmin + r() * (rmax - rmin), rmin + r() * (rmax - rmin)); }
    g.globalAlpha = 1;
  }, { repeat });
}

function tiles(a, b, n, repeat) {
  return tex(256, 256, (g, w, h) => {
    const s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { g.fillStyle = (i + j) % 2 ? a : b; g.fillRect(i * s, j * s, s, s); }
    g.strokeStyle = 'rgba(0,0,0,0.08)'; g.lineWidth = 2;
    for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke(); }
  }, { repeat });
}

function bunting(scene, from, to, n, r, sag = 1.2) {
  const items = [];
  const A = new THREE.Vector3(...from), B = new THREE.Vector3(...to);
  const colors = ['#e74c3c', '#f1c40f', '#3498db', '#2ecc71', '#9b59b6', '#e67e22', '#ff7eb6'];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, p = A.clone().lerp(B, t);
    p.y -= Math.sin(t * Math.PI) * sag;
    items.push({ p: [p.x, p.y - 0.55, p.z], r: [0, Math.atan2(B.x - A.x, B.z - A.z) + Math.PI / 2, Math.PI], c: colors[i % colors.length] });
  }
  const tri = new THREE.ConeGeometry(0.55, 1.1, 3);
  tri.scale(1, 1, 0.12);
  const im = instances(scene, tri, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7, side: THREE.DoubleSide }), items, { cast: false });
  const line = new THREE.CatmullRomCurve3([A, A.clone().lerp(B, 0.5).add(new THREE.Vector3(0, -sag, 0)), B]);
  mesh(scene, new THREE.TubeGeometry(line, 20, 0.04, 4), mat('#eeeeee'), [0, 0, 0], [0, 0, 0], { cast: false });
  return im;
}

function chair(parent, p, yaw, color = '#c0392b') {
  const g = new THREE.Group(); g.position.set(...p); g.rotation.y = yaw; parent.add(g);
  mesh(g, box(2.2, 0.35, 2.2), mat(color), [0, 1.6, 0]);
  mesh(g, box(2.2, 2.6, 0.3), mat(color), [0, 3.0, -1.0]);
  for (const [x, z] of [[-0.95, -0.95], [0.95, -0.95], [-0.95, 0.95], [0.95, 0.95]]) mesh(g, box(0.2, 1.5, 0.2), mat('#555555', { metal: 0.5 }), [x, 0.75, z]);
  return g;
}

// ======================= the shaft: a hundred floors around one spiral staircase =======================
SETS.shaft = ({ seed }) => {
  const r = rng(seed + 11);
  const scene = new THREE.Scene();
  const FH = 10, FLOORS = 20, TOP = FH * FLOORS, RW = 30, RB = 20, RISE = 0.7, PER = 28, TURN = RISE * PER;
  scene.background = new THREE.Color('#140e0a');
  scene.fog = new THREE.Fog('#2b1d12', 50, 250);
  const L = lights(scene, { hemi: ['#ffe6c0', '#3a281a', 1.1], amb: 0.35 });
  const pl = [];
  for (let k = 0; k < 8; k++) {
    const a = k * 2.4, p = new THREE.PointLight('#ffc27a', 260, 70, 1.6);
    p.position.set(Math.cos(a) * 15, 8 + k * 25, Math.sin(a) * 15);
    scene.add(p); pl.push(p);
  }
  // wall: doors and lit windows, one band per floor
  const PX = 52, TW = 1024, TH = FH * PX;
  const band = (lit) => (g, w, h) => {
    g.fillStyle = lit ? '#000000' : '#d4b892'; g.fillRect(0, 0, w, h);
    if (!lit) { g.fillStyle = '#ad906d'; g.fillRect(0, h - 22, w, 22); g.fillStyle = '#e8d6b8'; g.fillRect(0, 0, w, 14); }
    const doorC = ['#8a5a3b', '#4f79a8', '#a8474a', '#5c8f4a', '#c4893a', '#7a5aa8'];
    for (let i = 0; i < 4; i++) {
      const x0 = i * (w / 4);
      if (!lit) {
        g.fillStyle = doorC[(i + Math.floor(x0)) % doorC.length]; g.fillRect(x0 + 24, h - 22 - 7 * PX, 3.4 * PX, 7 * PX);
        g.fillStyle = '#f5d76e'; g.beginPath(); g.arc(x0 + 24 + 2.9 * PX, h - 22 - 3.4 * PX, 6, 0, TAU); g.fill();
        g.fillStyle = '#2b2b2b'; fitText(g, String(100 + i * 3), x0 + 24 + 0.7 * PX, h - 22 - 6.6 * PX, 2 * PX, 0.8 * PX, { color: '#f4e7cf' });
      }
      g.fillStyle = lit ? '#ffc766' : '#ffe0a0';
      g.fillRect(x0 + 24 + 4.4 * PX, h - 22 - 6.2 * PX, 2.6 * PX, 2.6 * PX);
      if (!lit) {
        g.strokeStyle = '#6b5236'; g.lineWidth = 7; g.strokeRect(x0 + 24 + 4.4 * PX, h - 22 - 6.2 * PX, 2.6 * PX, 2.6 * PX);
        g.beginPath(); g.moveTo(x0 + 24 + 5.7 * PX, h - 22 - 6.2 * PX); g.lineTo(x0 + 24 + 5.7 * PX, h - 22 - 3.6 * PX); g.stroke();
      }
    }
  };
  const rep = Math.round((TAU * RW) / (TW / PX));
  const wallMat = new THREE.MeshStandardMaterial({
    map: tex(TW, TH, band(false), { repeat: [rep, FLOORS] }), emissiveMap: tex(TW, TH, band(true), { repeat: [rep, FLOORS] }),
    emissive: '#ffffff', emissiveIntensity: 1.1, roughness: 0.85, side: THREE.BackSide,
  });
  wallMat.map.repeat.x = wallMat.emissiveMap.repeat.x = -rep; // seen from inside, so mirror it back
  mesh(scene, new THREE.CylinderGeometry(RW, RW, TOP, 128, 1, true), wallMat, [0, TOP / 2, 0], [0, 0, 0], { cast: false });
  // balconies, rails, lamps
  const slabM = mat('#c9b08c', { rough: 0.8 }), edgeM = mat('#9c7f5c', { rough: 0.8 });
  const posts = [], lamps = [], crates = [];
  for (let k = 1; k < FLOORS; k++) {
    const y = k * FH;
    mesh(scene, new THREE.RingGeometry(RB, RW, 96), slabM, [0, y, 0], [-Math.PI / 2, 0, 0], { cast: false });
    mesh(scene, new THREE.RingGeometry(RB, RW, 96), edgeM, [0, y - 0.8, 0], [Math.PI / 2, 0, 0], { cast: false });
    mesh(scene, new THREE.CylinderGeometry(RB, RB, 0.8, 96, 1, true), edgeM, [0, y - 0.4, 0], [0, 0, 0], { cast: false });
    mesh(scene, new THREE.TorusGeometry(RB + 0.3, 0.14, 6, 128), mat('#6b4a2b'), [0, y + 3, 0], [Math.PI / 2, 0, 0], { cast: false });
    for (let i = 0; i < 64; i++) { const a = (i / 64) * TAU; posts.push({ p: [Math.cos(a) * (RB + 0.3), y + 1.5, Math.sin(a) * (RB + 0.3)] }); }
    for (let i = 0; i < 28; i++) { const a = ((i + 0.5) / 28) * TAU; lamps.push({ p: [Math.cos(a) * (RB + 0.7), y - 1.4, Math.sin(a) * (RB + 0.7)], c: pick(r, ['#ffd27a', '#ffb347', '#fff0b3', '#ff9f80']) }); }
    for (let i = 0; i < 10; i++) {
      const a = r() * TAU, rr = RW - 2 - r() * 4, s = 1 + r() * 1.4;
      crates.push({ p: [Math.cos(a) * rr, y + s / 2, Math.sin(a) * rr], r: [0, r() * 3, 0], s: [s, s, s], c: pick(r, ['#c0392b', '#2980b9', '#27ae60', '#f39c12', '#8e44ad', '#d35400', '#7f8c8d']) });
    }
  }
  instances(scene, box(0.22, 3, 0.22), mat('#6b4a2b'), posts, { cast: false });
  instances(scene, sphere(0.45, 10, 8), new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveIntensity: 2.2 }), lamps, { cast: false });
  instances(scene, box(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 }), crates);
  // ground floor and ceiling
  mesh(scene, new THREE.CircleGeometry(RW, 96), new THREE.MeshStandardMaterial({
    map: tex(1024, 1024, (g, w, h) => {
      g.fillStyle = '#5b3a24'; g.fillRect(0, 0, w, h);
      for (let i = 9; i >= 0; i--) { g.fillStyle = i % 2 ? '#7a1f1f' : '#c9a36b'; g.beginPath(); g.arc(w / 2, h / 2, (i + 1) * 46, 0, TAU); g.fill(); }
    }), roughness: 0.8,
  }), [0, 0, 0], [-Math.PI / 2, 0, 0], { cast: false });
  mesh(scene, new THREE.CircleGeometry(RW, 96), mat('#2a2018'), [0, TOP, 0], [Math.PI / 2, 0, 0], { cast: false });
  // the staircase: a central pillar, steps winding round it, a rail, and a bridge to every floor
  mesh(scene, cyl(2, 2, TOP, 32), new THREE.MeshStandardMaterial({
    map: tex(64, 256, (g, w, h) => { g.fillStyle = '#b7a58a'; g.fillRect(0, 0, w, h); g.fillStyle = '#8f7c62'; for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 6); }, { repeat: [4, FLOORS] }), roughness: 0.8,
  }), [0, TOP / 2, 0]);
  const steps = [];
  for (let i = 0; i * RISE < TOP - 11; i++) {
    const y = i * RISE, a = (y / TURN) * TAU;
    steps.push({ p: [Math.cos(a) * 6, y, Math.sin(a) * 6], r: [0, -a, 0], c: i % 2 ? '#b9aa96' : '#c7b8a2' });
  }
  instances(scene, box(8.2, 0.5, 1.75), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 }), steps);
  class Helix extends THREE.Curve {
    constructor(rad, y0) { super(); this.rad = rad; this.y0 = y0; }
    getPoint(t, v = new THREE.Vector3()) { const y = t * (TOP - 11), a = (y / TURN) * TAU; return v.set(Math.cos(a) * this.rad, y + this.y0, Math.sin(a) * this.rad); }
  }
  mesh(scene, new THREE.TubeGeometry(new Helix(9.9, 3.2), 2400, 0.16, 6), mat('#5a3b22'), [0, 0, 0], [0, 0, 0], { cast: false });
  const balus = [];
  for (let i = 0; i * RISE < TOP - 11; i += 2) { const y = i * RISE, a = (y / TURN) * TAU; balus.push({ p: [Math.cos(a) * 9.9, y + 1.6, Math.sin(a) * 9.9] }); }
  instances(scene, box(0.16, 3.2, 0.16), mat('#5a3b22'), balus, { cast: false });
  const stairAngle = (y) => (y / TURN) * TAU;
  for (let k = 1; k < FLOORS; k++) {
    const y = k * FH, a = stairAngle(y) + 0.18;
    const g = new THREE.Group(); g.position.set(0, y - 0.25, 0); g.rotation.y = -a; scene.add(g);
    mesh(g, box(11, 0.5, 3.6), mat('#9a6b45'), [15, 0, 0]);
    for (const s of [-1, 1]) mesh(g, box(11, 0.18, 0.18), mat('#5a3b22'), [15, 3, s * 1.75], [0, 0, 0], { cast: false });
  }
  // the top floor: a warning sign and an empty guard chair
  const topY = (FLOORS - 1) * FH, aTop = stairAngle(topY) + 0.18;
  const topG = new THREE.Group(); topG.position.set(0, topY, 0); topG.rotation.y = -aTop; scene.add(topG);
  const warn = sign('RESTRICTED\nDO NOT GO UP', { w: 6, h: 3.4, bg: '#f7d23e', fg: '#1b1b1b', stripes: true });
  warn.position.set(23, 4.6, -4.6); warn.rotation.y = -Math.PI / 2 + 0.3; topG.add(warn);
  mesh(topG, box(0.3, 4, 0.3), mat('#444444'), [23.3, 2, -4.6]);
  chair(topG, [24, 0, 4.2], -Math.PI / 2 - 0.4, '#5a6b7c');
  mesh(topG, cyl(0.45, 0.4, 0.8), mat('#e8e8e8'), [24.6, 1.95, 3.4]);
  const beacon = mesh(topG, sphere(0.6), new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#ff2a2a', emissiveIntensity: 0 }), [23, 7.2, -4.6], [0, 0, 0], { cast: false });
  const beaconL = new THREE.PointLight('#ff3030', 0, 40, 1.5); beaconL.position.set(23, 7.2, -4.6); topG.add(beaconL);

  // people: on balconies looking in, and climbing the stairs
  const C = crowd(scene, r);
  for (let i = 0; i < 34; i++) {
    const k = 1 + Math.floor(r() * (FLOORS - 1)), a = r() * TAU, rr = RB + 1.6 + r() * 2;
    const yaw = Math.atan2(-Math.cos(a), -Math.sin(a)) * 180 / Math.PI;
    C.add([Math.cos(a) * rr, k * FH, Math.sin(a) * rr], yaw, pick(r, ['idle', 'idle', 'talk', 'lean']));
  }
  const stairWalk = (y0, span, up, rad) => (t) => {
    const y = y0 + ((t * 1.1) % span) * (up ? 1 : -1), a = stairAngle(y);
    return { pos: new THREE.Vector3(Math.cos(a) * rad, Math.floor(y / RISE) * RISE + 0.25, Math.sin(a) * rad), yaw: -a + (up ? 0 : Math.PI) };
  };
  for (let i = 0; i < 10; i++) {
    const y0 = 8 + r() * (TOP - 40);
    C.add([0, 0, 0], 0, 'walk', { walk: stairWalk(y0, 22, r() < 0.5, 4.2 + r() * 3.2) });
  }

  let moodNow = null;
  return {
    scene, bloom: 0.55, bloomThreshold: 0.75,
    anchors: { top: { pos: [0, topY, 0], yaw: -aTop * 180 / Math.PI } },
    path(spec, u) {
      const [y0, y1] = spec.stairs, rad = spec.r ?? 6;
      const y = lerp(y0, y1, u), a = stairAngle(y);
      return { pos: new THREE.Vector3(Math.cos(a) * rad, Math.floor(y / RISE) * RISE + 0.25, Math.sin(a) * rad), yaw: -a + (y1 < y0 ? Math.PI : 0) };
    },
    // where a point on the stairs is, for placing cameras by hand
    stairPoint: (y, rad = 6) => { const a = stairAngle(y); return [Math.cos(a) * rad, y, Math.sin(a) * rad]; },
    mood(m) {
      if (m === moodNow) return;
      moodNow = m;
      const night = m === 'night';
      L.hemi.intensity = night ? 0.32 : 1.1;
      L.amb.intensity = night ? 0.06 : 0.35;
      for (const p of pl) p.intensity = night ? 40 : 260;
      wallMat.emissiveIntensity = night ? 0.35 : 1.1;
      scene.fog.color.set(night ? '#0d0a10' : '#2b1d12');
    },
    update(t, sh) {
      C.update(t);
      const night = sh.mood === 'night';
      const b = night ? Math.max(0, Math.sin(t * 5)) : 0;
      beacon.material.emissiveIntensity = night ? 3 * b : 0;
      beaconL.intensity = night ? 35 * b : 0;
    },
  };
};

// ======================= the cafeteria, with the one window =======================
SETS.cafe = ({ seed }) => {
  const r = rng(seed + 22);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#888c90');
  scene.fog = new THREE.Fog('#8c9196', 70, 330);
  const X = 24, Z = 16, HGT = 14;
  const L = lights(scene, {
    hemi: ['#fff1dc', '#7a5c40', 1.0], amb: 0.15,
    sun: { pos: [10, 40, 20], target: [0, 0, -2], int: 1.0, shadow: 34, color: '#fff2e0' },
    points: [[-12, 12, -6, '#ffd59a', 45, 40], [12, 12, -6, '#ffd59a', 45, 40], [-12, 12, 8, '#ffd59a', 45, 40], [12, 12, 8, '#ffd59a', 45, 40]],
  });
  // floor, carpet, walls, ceiling
  mesh(scene, plane(2 * X, 2 * Z), new THREE.MeshStandardMaterial({ map: tiles('#e9dcc4', '#c96f4a', 8, [6, 4]), roughness: 0.6 }), [0, 0, 0], [-Math.PI / 2, 0, 0], { cast: false });
  mesh(scene, box(3.4, 0.06, 2 * Z - 2), mat('#b3242b', { rough: 0.9 }), [0, 0.03, 0], [0, 0, 0], { cast: false });
  const wallTex = tex(512, 512, (g, w, h) => { g.fillStyle = '#f3e3b8'; g.fillRect(0, 0, w, h); g.fillStyle = '#a8724a'; g.fillRect(0, h * 0.72, w, h * 0.28); g.fillStyle = '#8a5a38'; g.fillRect(0, h * 0.71, w, 10); }, { repeat: [4, 1] });
  const wallM = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.85 });
  mesh(scene, plane(2 * Z, HGT), wallM, [-X, HGT / 2, 0], [0, Math.PI / 2, 0], { cast: false });
  mesh(scene, plane(2 * Z, HGT), wallM, [X, HGT / 2, 0], [0, -Math.PI / 2, 0], { cast: false });
  mesh(scene, plane(2 * X, HGT), wallM, [0, HGT / 2, Z], [0, Math.PI, 0], { cast: false });
  mesh(scene, plane(2 * X, 2 * Z), mat('#efe6d6', { rough: 0.9 }), [0, HGT, 0], [Math.PI / 2, 0, 0], { cast: false });
  // the window wall (z = -Z): frame around a big opening
  const WX = 19, WY0 = 2.6, WY1 = 12.2;
  const fm = mat('#5b4636', { rough: 0.6 });
  mesh(scene, box(2 * X, WY0, 1), wallM, [0, WY0 / 2, -Z], [0, 0, 0], { cast: false });
  mesh(scene, box(2 * X, HGT - WY1, 1), mat('#f3e3b8', { rough: 0.85 }), [0, (HGT + WY1) / 2, -Z]);
  for (const s of [-1, 1]) mesh(scene, box(X - WX, HGT, 1), mat('#f3e3b8', { rough: 0.85 }), [s * (X + WX) / 2, HGT / 2, -Z]);
  for (let i = 0; i <= 6; i++) mesh(scene, box(0.5, WY1 - WY0, 0.7), fm, [-WX + (i * 2 * WX) / 6, (WY0 + WY1) / 2, -Z]);
  for (const y of [WY0, (WY0 + WY1) / 2 + 1.2, WY1]) mesh(scene, box(2 * WX + 0.5, 0.5, 0.7), fm, [0, y, -Z]);
  mesh(scene, plane(2 * WX, WY1 - WY0), new THREE.MeshStandardMaterial({ color: '#cfe0ea', transparent: true, opacity: 0.08, roughness: 0.05, metalness: 0.2 }), [0, (WY0 + WY1) / 2, -Z + 0.05], [0, 0, 0], { cast: false, receive: false });
  // outside: grey ground, ruins, dead trees, grey sky
  skyDome(scene, skyTex('#6f7479', '#9a9fa3', '#7d7f80'));
  mesh(scene, plane(900, 600), mat('#6c6a66', { rough: 1 }), [0, -0.2, -Z - 300], [-Math.PI / 2, 0, 0], { cast: false });
  const ruins = [];
  for (let i = 0; i < 40; i++) {
    const w = 6 + r() * 14, h = 10 + r() * 45, d = 6 + r() * 10, x = (r() - 0.5) * 420, z = -Z - 70 - r() * 220;
    ruins.push({ p: [x, h / 2 - 1, z], s: [w, h, d], r: [0, r() * 0.6, (r() - 0.5) * 0.12], c: pick(r, ['#5d5f62', '#696b6e', '#4f5154', '#77736c']) });
  }
  instances(scene, box(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 }), ruins, { cast: false });
  const trunkM = mat('#3b2f26', { rough: 1 });
  for (let i = 0; i < 26; i++) {
    const x = (r() - 0.5) * 140, z = -Z - 14 - r() * 70, h = 6 + r() * 8;
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = r() * TAU; scene.add(g);
    mesh(g, cyl(0.25, 0.45, h, 6), trunkM, [0, h / 2, 0], [0, 0, (r() - 0.5) * 0.15], { cast: false });
    for (let b = 0; b < 4; b++) {
      const bh = h * (0.5 + r() * 0.45), len = 2 + r() * 3, a = r() * TAU;
      mesh(g, cyl(0.08, 0.16, len, 5), trunkM, [Math.cos(a) * len * 0.35, bh + len * 0.3, Math.sin(a) * len * 0.35], [Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9], { cast: false });
    }
  }
  // tables and benches (long axis along z)
  const tableXs = [-15, -6.5, 6.5, 15];
  const woodM = mat('#a8774f', { rough: 0.6 }), benchM = mat('#7d5236', { rough: 0.7 });
  for (const tx of tableXs) {
    mesh(scene, box(3.4, 0.3, 21), woodM, [tx, 3.0, -2]);
    for (const z of [-11.5, 7.5]) for (const s of [-1, 1]) mesh(scene, box(0.3, 2.85, 0.3), mat('#555555', { metal: 0.4 }), [tx + s * 1.3, 1.42, z]);
    for (const s of [-1, 1]) {
      mesh(scene, box(1.7, 0.3, 21), benchM, [tx + s * 2.7, 1.45, -2]);
      for (const z of [-11, 7]) mesh(scene, box(0.25, 1.4, 0.25), mat('#555555', { metal: 0.4 }), [tx + s * 2.7, 0.7, z]);
    }
    for (let i = 0; i < 4; i++) mesh(scene, box(1.4, 0.08, 1.0), mat(pick(r, ['#d35400', '#2980b9', '#27ae60', '#c0392b'])), [tx + (r() - 0.5) * 1.6, 3.19, -11 + i * 5 + r()], [0, (r() - 0.5) * 0.5, 0]);
  }
  // lamps, bunting, signs
  for (const [x, z] of [[-12, -6], [12, -6], [-12, 8], [12, 8], [0, 1]]) {
    mesh(scene, cyl(0.06, 0.06, 2.4, 4), mat('#333333'), [x, HGT - 1.2, z], [0, 0, 0], { cast: false });
    mesh(scene, cyl(0.6, 1.6, 1.1, 20, true), mat('#2f6b5a', { side: THREE.DoubleSide }), [x, HGT - 2.6, z], [0, 0, 0], { cast: false });
    mesh(scene, sphere(0.6), glow('#fff2c4', 3), [x, HGT - 3, z], [0, 0, 0], { cast: false });
  }
  for (const z of [-9, -1, 7]) bunting(scene, [-X, HGT - 1.5, z], [X, HGT - 1.5, z], 34, r, 1.6);
  const s1 = sign('CAFETERIA\nFLOOR 60', { w: 8, h: 3, bg: '#2f6b5a', fg: '#fff3c4' }); s1.position.set(0, 11.2, Z - 0.15); s1.rotation.y = Math.PI; scene.add(s1);
  const s2 = sign("TODAY'S SOUP:\nMUSHROOM\n(AGAIN)", { w: 5.4, h: 4, bg: '#262626', fg: '#ffffff', font: 'Hand' }); s2.position.set(-X + 0.15, 8, 6); s2.rotation.y = Math.PI / 2; scene.add(s2);
  const s3 = sign('SMILE!\nYOU ARE SAFE\nINSIDE', { w: 5, h: 3.6, bg: '#f7d23e', fg: '#1b1b1b' }); s3.position.set(-X + 0.15, 8.4, -6); s3.rotation.y = Math.PI / 2; scene.add(s3);
  const clock = new THREE.Group(); clock.position.set(X - 0.2, 10, 8); clock.rotation.y = -Math.PI / 2; scene.add(clock);
  mesh(clock, cyl(1.3, 1.3, 0.3, 32), mat('#ffffff'), [0, 0, 0], [Math.PI / 2, 0, 0]);
  const hand1 = mesh(clock, box(0.12, 0.9, 0.06), mat('#222222'), [0, 0.4, 0.2]);
  // the air vent on the right wall, with a turning fan
  const vent = new THREE.Group(); vent.position.set(X - 0.3, 10.8, -6); vent.rotation.y = -Math.PI / 2; scene.add(vent);
  mesh(vent, box(4, 4, 0.5), mat('#9aa3a8', { metal: 0.5, rough: 0.4 }), [0, 0, 0]);
  mesh(vent, box(3.4, 3.4, 0.3), mat('#151515'), [0, 0, 0.15], [0, 0, 0], { cast: false });
  for (let i = 0; i < 6; i++) mesh(vent, box(3.4, 0.14, 0.12), mat('#c2c9cc', { metal: 0.6, rough: 0.3 }), [0, -1.45 + i * 0.58, 0.36]);
  const fan = new THREE.Group(); fan.position.set(0, 0, 0.05); vent.add(fan);
  for (let i = 0; i < 4; i++) mesh(fan, box(0.5, 1.5, 0.05), mat('#6c7478', { metal: 0.5 }), [Math.cos(i * Math.PI / 2) * 0.75, Math.sin(i * Math.PI / 2) * 0.75, 0], [0, 0.4, i * Math.PI / 2], { cast: false });

  // people eating, chatting, walking down the aisle
  const C = crowd(scene, r);
  for (const tx of tableXs) for (let i = 0; i < 6; i++) {
    const side = r() < 0.5 ? -1 : 1, z = -11 + r() * 18;
    if (tx === -6.5 && side === 1 && z < -4) continue; // the hero's spot stays free
    C.add([tx + side * 2.7, 0, z], side < 0 ? 90 : -90, pick(r, ['sitEat', 'sitEat', 'sitTalk', 'sit']));
  }
  C.add([0, 0, 0], 0, 'walk', { walk: (t) => ({ pos: new THREE.Vector3(0.8, 0, 13 - ((t * 2.2) % 30)), yaw: Math.PI }), hold: 'tray' });
  C.add([0, 0, 0], 0, 'walk', { walk: (t) => ({ pos: new THREE.Vector3(-0.8, 0, -14 + ((t * 2) % 30)), yaw: 0 }) });

  return {
    scene, bloom: 0.3,
    anchors: { window: { pos: [0, 0, -Z] }, vent: { pos: [X - 0.3, 10.8, -6], yaw: -90 }, seat: { pos: [-3.8, 0, -8], yaw: -90 } },
    update(t) {
      C.update(t);
      fan.rotation.z = t * 6;
      hand1.rotation.z = -t * 0.2;
    },
  };
};

// ======================= the classroom =======================
SETS.classroom = ({ seed }) => {
  const r = rng(seed + 33);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#dfe8ee');
  const X = 18, Z = 14, HGT = 13;
  lights(scene, {
    hemi: ['#ffffff', '#8a6a4a', 0.95], amb: 0.12,
    sun: { pos: [8, 30, 18], target: [0, 0, -4], int: 1.0, shadow: 26 },
    points: [[0, 11, -6, '#fff1d6', 40, 40], [0, 11, 8, '#fff1d6', 35, 40]],
  });
  mesh(scene, plane(2 * X, 2 * Z), new THREE.MeshStandardMaterial({
    map: tex(256, 256, (g, w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#c4935f' : '#b8854f'; g.fillRect(0, i * 32, w, 32); } g.fillStyle = 'rgba(0,0,0,0.1)'; for (let i = 0; i < 8; i++) g.fillRect((i * 97) % w, i * 32, 3, 32); }, { repeat: [5, 4] }),
    roughness: 0.6,
  }), [0, 0, 0], [-Math.PI / 2, 0, 0], { cast: false });
  const wallM = new THREE.MeshStandardMaterial({ map: tex(512, 512, (g, w, h) => { g.fillStyle = '#a9d3e8'; g.fillRect(0, 0, w, h); g.fillStyle = '#f4f1e6'; g.fillRect(0, h * 0.74, w, h * 0.26); g.fillStyle = '#e07b39'; g.fillRect(0, h * 0.73, w, 9); }, { repeat: [3, 1] }), roughness: 0.9 });
  mesh(scene, plane(2 * X, HGT), wallM, [0, HGT / 2, -Z], [0, 0, 0], { cast: false });
  mesh(scene, plane(2 * X, HGT), wallM, [0, HGT / 2, Z], [0, Math.PI, 0], { cast: false });
  mesh(scene, plane(2 * Z, HGT), wallM, [-X, HGT / 2, 0], [0, Math.PI / 2, 0], { cast: false });
  mesh(scene, plane(2 * Z, HGT), wallM, [X, HGT / 2, 0], [0, -Math.PI / 2, 0], { cast: false });
  mesh(scene, plane(2 * X, 2 * Z), mat('#f2efe6'), [0, HGT, 0], [Math.PI / 2, 0, 0], { cast: false });
  for (const x of [-9, 0, 9]) mesh(scene, box(1.2, 0.3, 8), glow('#ffffff', 2.2), [x, HGT - 0.2, 0], [0, 0, 0], { cast: false });
  // the chalkboard with the town's three rules
  const board = tex(1400, 900, (g, w, h) => {
    g.fillStyle = '#2f4a3a'; g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.06; g.fillStyle = '#ffffff';
    for (let i = 0; i < 30; i++) g.fillRect(r() * w, r() * h, 150 + r() * 250, 16 + r() * 26);
    g.globalAlpha = 1;
    const ink = { font: 'Hand', color: '#f6f2e2', align: 'left' };
    fitText(g, 'RULES OF THE TOWN', 90, 40, 820, 120, { ...ink, align: 'center' });
    fitText(g, '1. READING', 110, 200, 600, 110, ink);
    fitText(g, '2. COUNTING', 110, 330, 600, 110, ink);
    fitText(g, '3. NEVER, EVER OPEN\n    THE BIG DOOR', 110, 470, 760, 260, { ...ink, color: '#ffe36e' });
    g.strokeStyle = '#ffe36e'; g.lineWidth = 8; g.beginPath(); g.moveTo(130, 760); g.lineTo(840, 750); g.stroke();
    // a round door, crossed out
    const cx = 1120, cy = 420;
    g.strokeStyle = '#f6f2e2'; g.lineWidth = 12;
    g.beginPath(); g.arc(cx, cy, 170, 0, TAU); g.stroke();
    g.beginPath(); g.arc(cx, cy, 55, 0, TAU); g.stroke();
    for (let i = 0; i < 4; i++) { const an = i * Math.PI / 2 + 0.4; g.beginPath(); g.moveTo(cx + Math.cos(an) * 55, cy + Math.sin(an) * 55); g.lineTo(cx + Math.cos(an) * 110, cy + Math.sin(an) * 110); g.stroke(); }
    g.strokeStyle = '#ff6b6b'; g.lineWidth = 24;
    g.beginPath(); g.moveTo(cx - 200, cy - 200); g.lineTo(cx + 200, cy + 200); g.moveTo(cx + 200, cy - 200); g.lineTo(cx - 200, cy + 200); g.stroke();
  });
  mesh(scene, box(15, 10, 0.4), mat('#8a5a32'), [0, 6.8, -Z + 0.2]);
  mesh(scene, plane(14, 9), new THREE.MeshStandardMaterial({ map: board, roughness: 0.9 }), [0, 6.8, -Z + 0.42], [0, 0, 0], { cast: false });
  mesh(scene, box(14, 0.3, 0.8), mat('#8a5a32'), [0, 2.2, -Z + 0.6]);
  // letters banner
  const letters = 'ABCDEFGHIJ';
  for (let i = 0; i < letters.length; i++) {
    const s = sign(letters[i], { w: 1.6, h: 1.6, bg: ['#e74c3c', '#f1c40f', '#3498db', '#2ecc71', '#9b59b6'][i % 5], fg: '#ffffff' });
    s.position.set(-11.7 + i * 2.6, 12.4, -Z + 0.15); scene.add(s);
  }
  const s1 = sign('FLOOR 88\nSCHOOL', { w: 4.4, h: 2.6, bg: '#ffffff', fg: '#2f4a3a', border: '#2f4a3a' }); s1.position.set(X - 0.15, 8.5, -6); s1.rotation.y = -Math.PI / 2; scene.add(s1);
  const s2 = sign('WE LOVE STAIRS', { w: 5.4, h: 2, bg: '#ff8fb8', fg: '#ffffff' }); s2.position.set(-X + 0.15, 8.5, 2); s2.rotation.y = Math.PI / 2; scene.add(s2);
  // desks with pupils facing the board
  const C = crowd(scene, r);
  for (const x of [-8, 0, 8]) for (const z of [-4, 2.5, 9]) {
    mesh(scene, box(4.2, 0.3, 2.6), mat('#d9a66b'), [x, 3.0, z - 1.6]);
    for (const [dx, dz] of [[-1.8, -1], [1.8, -1], [-1.8, 1], [1.8, 1]]) mesh(scene, box(0.2, 2.9, 0.2), mat('#3d6e9c', { metal: 0.3 }), [x + dx, 1.45, z - 1.6 + dz]);
    chair(scene, [x, 0, z + 0.35], Math.PI, '#3d6e9c');
    C.add([x, 0, z + 0.4], 180, pick(r, ['sit', 'sit', 'sitTalk']), { seat: 1.95 });
  }
  return {
    scene, bloom: 0.25,
    anchors: { board: { pos: [0, 6.6, -Z + 0.5] } },
    update(t) { C.update(t); },
  };
};

// ======================= the vault corridor and the big door =======================
function roundDoor(parent, { R = 6, center = [0, 6.5, 0], hinge = -1 } = {}) {
  const frame = mesh(parent, new THREE.TorusGeometry(R + 0.4, 0.75, 16, 64), mat('#7b8389', { metal: 0.6, rough: 0.35 }), center);
  const pivot = new THREE.Group(); pivot.position.set(center[0] + hinge * R, center[1], center[2]); parent.add(pivot);
  const door = new THREE.Group(); door.position.set(-hinge * R, 0, 0); pivot.add(door);
  mesh(door, cyl(R, R, 1.2, 64), mat('#8f989e', { metal: 0.65, rough: 0.35 }), [0, 0, 0], [Math.PI / 2, 0, 0]);
  mesh(door, new THREE.TorusGeometry(R * 0.82, 0.18, 8, 64), mat('#6d757a', { metal: 0.7, rough: 0.3 }), [0, 0, 0.62]);
  const bolts = [];
  for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; bolts.push({ p: [Math.cos(a) * R * 0.92, Math.sin(a) * R * 0.92, 0.62] }); }
  instances(door, sphere(0.2, 8, 6), mat('#b9c1c6', { metal: 0.8, rough: 0.25 }), bolts);
  const wheel = new THREE.Group(); wheel.position.set(0, 0, 1.1); door.add(wheel);
  const red = mat('#c0262d', { metal: 0.3, rough: 0.35 });
  mesh(wheel, new THREE.TorusGeometry(2.1, 0.24, 12, 48), red, [0, 0, 0]);
  for (let i = 0; i < 4; i++) mesh(wheel, box(4.2, 0.28, 0.28), red, [0, 0, 0], [0, 0, (i * Math.PI) / 4]);
  mesh(wheel, cyl(0.55, 0.55, 0.6, 24), red, [0, 0, 0], [Math.PI / 2, 0, 0]);
  mesh(door, cyl(0.25, 0.25, 0.8, 12), mat('#555555', { metal: 0.6 }), [0, 0, 0.8], [Math.PI / 2, 0, 0]);
  return { pivot, wheel, frame, setOpen(o) { pivot.rotation.y = hinge * o * 1.75; } };
}

SETS.vault = ({ seed }) => {
  const r = rng(seed + 44);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0d0f12');
  scene.fog = new THREE.Fog('#0f1216', 30, 110);
  const X = 9, HGT = 14, Z0 = 12, ZD = -60;
  const L = lights(scene, { hemi: ['#cfe3ff', '#2a2a2a', 0.55], amb: 0.12 });
  const ceilLights = [];
  for (let z = 4; z > ZD + 4; z -= 12) {
    const p = new THREE.PointLight('#cfe0ff', 90, 30, 1.6); p.position.set(0, HGT - 1.5, z); scene.add(p); ceilLights.push(p);
    mesh(scene, box(1.4, 0.3, 4), glow('#e9f2ff', 2.5), [0, HGT - 0.2, z], [0, 0, 0], { cast: false });
  }
  const panel = tex(512, 512, (g, w, h) => {
    g.fillStyle = '#5e666c'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#3e4448'; g.lineWidth = 8;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) g.strokeRect(i * 256 + 6, j * 256 + 6, 244, 244);
    g.fillStyle = '#8a9297';
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) for (const [dx, dy] of [[20, 20], [230, 20], [20, 230], [230, 230]]) { g.beginPath(); g.arc(i * 256 + dx, j * 256 + dy, 7, 0, TAU); g.fill(); }
  }, { repeat: [12, 3] });
  const wallM = new THREE.MeshStandardMaterial({ map: panel, roughness: 0.45, metalness: 0.5 });
  for (const s of [-1, 1]) mesh(scene, plane(Z0 - ZD, HGT), wallM, [s * X, HGT / 2, (Z0 + ZD) / 2], [0, -s * Math.PI / 2, 0], { cast: false });
  mesh(scene, plane(2 * X, Z0 - ZD), mat('#3a3f44', { metal: 0.4, rough: 0.5 }), [0, HGT, (Z0 + ZD) / 2], [Math.PI / 2, 0, 0], { cast: false });
  // floor: grate, then hazard stripes before the door
  mesh(scene, plane(2 * X, Z0 - ZD), new THREE.MeshStandardMaterial({
    map: tex(256, 256, (g, w, h) => { g.fillStyle = '#41474c'; g.fillRect(0, 0, w, h); g.fillStyle = '#2b3034'; for (let i = 0; i < 8; i++) g.fillRect(0, i * 32, w, 6); }, { repeat: [3, 12] }), metalness: 0.5, roughness: 0.5,
  }), [0, 0, (Z0 + ZD) / 2], [-Math.PI / 2, 0, 0], { cast: false });
  mesh(scene, plane(2 * X, 12), new THREE.MeshStandardMaterial({
    map: tex(512, 256, (g, w, h) => { g.fillStyle = '#f2c230'; g.fillRect(0, 0, w, h); g.fillStyle = '#161616'; for (let x = -h; x < w + h; x += 90) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 45, 0); g.lineTo(x + 45 + h, h); g.lineTo(x + h, h); g.fill(); } }), roughness: 0.6,
  }), [0, 0.02, ZD + 6], [-Math.PI / 2, 0, 0], { cast: false });
  // pipes along the ceiling, warning lamps on the walls
  for (const [x, y, c] of [[-6, 12.6, '#8a5a3b'], [-4.4, 12.9, '#5b7d99'], [5.5, 12.4, '#9a3b3b']]) mesh(scene, cyl(0.45, 0.45, Z0 - ZD, 12), mat(c, { metal: 0.5, rough: 0.4 }), [x, y, (Z0 + ZD) / 2], [Math.PI / 2, 0, 0], { cast: false });
  const warnLamps = [];
  for (let z = -8; z > ZD; z -= 14) for (const s of [-1, 1]) {
    const m = mesh(scene, cyl(0.45, 0.45, 0.6, 16), new THREE.MeshStandardMaterial({ color: '#330000', emissive: '#ff2020', emissiveIntensity: 2 }), [s * (X - 0.35), 10, z], [0, 0, Math.PI / 2], { cast: false });
    warnLamps.push(m);
  }
  // the end wall and the door
  mesh(scene, plane(2 * X, HGT), wallM, [0, HGT / 2, ZD - 0.01], [0, 0, 0], { cast: false });
  const D = roundDoor(scene, { R: 4.6, center: [0, 5.0, ZD + 0.7], hinge: -1 });
  const top = sign('DO NOT OPEN.\nEVER.', { w: 10, h: 2.4, bg: '#f7d23e', fg: '#161616', stripes: true });
  top.position.set(0, 11.6, ZD + 0.2); top.scale.setScalar(0.9); scene.add(top);
  // daylight behind the door
  const light = mesh(scene, new THREE.CircleGeometry(4.6, 48), new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false }), [0, 5.0, ZD + 0.05], [0, 0, 0], { cast: false, receive: false });
  const day = new THREE.PointLight('#fff6e0', 0, 120, 1.2); day.position.set(0, 5.0, ZD + 3); scene.add(day);
  const beam = mesh(scene, new THREE.CylinderGeometry(4.6, 11, 50, 48, 1, true), new THREE.MeshBasicMaterial({ color: '#fff7df', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }), [0, 5.0, ZD + 25], [Math.PI / 2, 0, 0], { cast: false, receive: false });
  // dust in the air
  const n = 260, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pos[i * 3] = (r() - 0.5) * 2 * X; pos[i * 3 + 1] = r() * HGT; pos[i * 3 + 2] = ZD + r() * (Z0 - ZD); }
  const dustG = new THREE.BufferGeometry(); dustG.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dot = tex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
  const dust = new THREE.Points(dustG, new THREE.PointsMaterial({ size: 0.35, map: dot, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: '#e8f0ff' }));
  scene.add(dust);
  return {
    scene, bloom: 0.6, bloomThreshold: 0.7,
    anchors: { door: { pos: [0, 0, ZD + 1.5], yaw: 0 } },
    update(t, sh, u) {
      const o = sh.door?.open ? clamp((u - sh.door.open[0]) / (sh.door.open[1] - sh.door.open[0])) : 0;
      const w = sh.door?.wheel ? clamp((u - sh.door.wheel[0]) / (sh.door.wheel[1] - sh.door.wheel[0])) : 0;
      const oo = o * o * (3 - 2 * o);
      D.setOpen(oo * 1.0);
      D.wheel.rotation.z = -w * TAU * 1.25;
      light.visible = oo > 0;
      light.material.color.setScalar(0.25 + 0.75 * oo);
      day.intensity = oo * oo * 110;
      beam.material.opacity = oo * 0.22;
      for (const m of warnLamps) m.material.emissiveIntensity = 1 + 2 * Math.max(0, Math.sin(t * 6));
      dust.rotation.y = Math.sin(t * 0.1) * 0.02;
      dust.position.y = Math.sin(t * 0.4) * 0.3;
    },
  };
};

// ======================= outside: grass, sky, birds, and the door in the hill =======================
SETS.outside = ({ seed }) => {
  const r = rng(seed + 55);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#cfe8ff', 90, 520);
  const L = lights(scene, {
    hemi: ['#bfe3ff', '#5e8f3a', 1.3], amb: 0.15,
    sun: { pos: [60, 90, 70], target: [0, 0, 12], int: 2.6, shadow: 40, color: '#fff4dc', far: 320 },
  });
  const skyDay = skyTex('#3f8fe8', '#a9d8ff', '#cfe8ff'), skySet = skyTex('#4b3f7a', '#ff9a6b', '#ffcf9a');
  const dome = skyDome(scene, skyDay);
  const sunDisc = mesh(scene, sphere(18, 24, 16), new THREE.MeshBasicMaterial({ color: '#fff6d6', fog: false }), [420, 600, 480], [0, 0, 0], { cast: false, receive: false });
  // grass and hills
  const grassT = noiseTex('#5cb848', ['#4ea83c', '#6cc958', '#58b044', '#79d164'], { n: 2600, rmin: 2, rmax: 6, repeat: [120, 120] });
  mesh(scene, plane(2000, 2000), new THREE.MeshStandardMaterial({ map: grassT, roughness: 0.95 }), [0, 0, 0], [-Math.PI / 2, 0, 0], { cast: false });
  const hillM = new THREE.MeshStandardMaterial({ map: noiseTex('#5cb848', ['#4ea83c', '#6cc958'], { n: 900, repeat: [8, 8], seed: 9 }), roughness: 0.95 });
  for (let i = 0; i < 14; i++) {
    const a = r() * TAU, d = 120 + r() * 260, s = 40 + r() * 70;
    mesh(scene, sphere(1, 32, 16), hillM, [Math.cos(a) * d, -s * 0.55, Math.sin(a) * d - 60], [0, 0, 0], { cast: false, s: [s, s * 0.75, s] });
  }
  // the bunker in the hill, with the round door
  mesh(scene, sphere(1, 48, 24), hillM, [0, 0, 0], [0, 0, 0], { s: [19, 12, 19] });
  const bunker = new THREE.Group(); bunker.position.set(0, 0, 13.5); scene.add(bunker);
  const conc = new THREE.MeshStandardMaterial({ map: noiseTex('#9a9a92', ['#8a8a82', '#a8a89f', '#7c7c74'], { n: 600, repeat: [2, 2], seed: 4 }), roughness: 0.9 });
  mesh(bunker, box(16, 15, 9), conc, [0, 7.5, 0]);
  mesh(bunker, box(17.5, 1.2, 10), conc, [0, 15.4, 0.4]);
  const D = roundDoor(bunker, { R: 5.4, center: [0, 6.6, 4.7], hinge: -1 });
  const hole = mesh(bunker, new THREE.CircleGeometry(5.4, 48), mat('#0b0b0b'), [0, 6.6, 4.55], [0, 0, 0], { cast: false });
  for (let i = 0; i < 20; i++) { const a = r() * TAU, d = 9 + r() * 4, s = 0.8 + r() * 1.6; mesh(scene, rbox(s * 1.4, s, s * 1.2, 0.2), mat(pick(r, ['#8d8d86', '#9e9e96', '#7f7f78'])), [Math.cos(a) * d * 1.6, s * 0.3, Math.sin(a) * d + 22], [0, r() * 3, 0]); }
  // flowers and trees
  const flowers = [];
  for (let i = 0; i < 2600; i++) {
    const a = r() * TAU, d = 6 + Math.sqrt(r()) * 120, x = Math.cos(a) * d, z = Math.sin(a) * d + 30;
    if (Math.hypot(x, z - 13) < 17) continue;
    flowers.push({ p: [x, 0.25, z], r: [0, r() * 3, 0], c: pick(r, ['#ff7eb6', '#ffffff', '#ffd93d', '#c38bff', '#ff6b6b', '#ffffff']) });
  }
  instances(scene, box(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 }), flowers, { cast: false });
  const trunks = [], leaves = [];
  for (let i = 0; i < 46; i++) {
    const a = r() * TAU, d = 38 + r() * 150, x = Math.cos(a) * d, z = Math.sin(a) * d + 10, h = 7 + r() * 6;
    if (z > 40 && Math.abs(x) < 25) continue;
    trunks.push({ p: [x, h / 2, z], s: [1.2, h, 1.2] });
    const s = 6 + r() * 4;
    leaves.push({ p: [x, h + s * 0.35, z], s: [s, s * 0.85, s], r: [0, r() * 3, 0], c: pick(r, ['#3f9b3a', '#4caf50', '#2e8b3a', '#66bb44']) });
    leaves.push({ p: [x + 1, h + s * 0.85, z - 0.5], s: [s * 0.65, s * 0.6, s * 0.65], r: [0, r() * 3, 0], c: pick(r, ['#4caf50', '#5cc24a']) });
  }
  instances(scene, box(1, 1, 1), mat('#7a5232'), trunks);
  instances(scene, rbox(1, 1, 1, 0.18, 2), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 }), leaves);
  // clouds
  const clouds = new THREE.Group(); scene.add(clouds);
  const cm = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, emissive: '#ffffff', emissiveIntensity: 0.25, fog: false });
  for (let i = 0; i < 16; i++) {
    const g = new THREE.Group(), a = r() * TAU, d = 160 + r() * 260;
    g.position.set(Math.cos(a) * d, 70 + r() * 60, Math.sin(a) * d - 80);
    for (let j = 0; j < 6; j++) mesh(g, sphere(1, 14, 10), cm, [(r() - 0.5) * 30, (r() - 0.3) * 6, (r() - 0.5) * 12], [0, 0, 0], { cast: false, s: [9 + r() * 7, 7 + r() * 5, 9 + r() * 6] });
    clouds.add(g);
  }
  // birds
  const birds = [];
  for (let i = 0; i < 9; i++) {
    const b = new THREE.Group(); scene.add(b);
    const bm = mat('#2b2b2b');
    mesh(b, box(0.35, 0.3, 1.0), bm, [0, 0, 0], [0, 0, 0], { cast: false });
    const wl = new THREE.Group(), wr = new THREE.Group(); b.add(wl, wr);
    mesh(wl, box(1.4, 0.06, 0.6), bm, [0.7, 0, 0], [0, 0, 0], { cast: false });
    mesh(wr, box(1.4, 0.06, 0.6), bm, [-0.7, 0, 0], [0, 0, 0], { cast: false });
    birds.push({ b, wl, wr, rad: 14 + r() * 22, h: 16 + r() * 12, sp: (0.25 + r() * 0.2) * (r() < 0.5 ? 1 : -1), ph: r() * TAU, cx: (r() - 0.5) * 20, cz: 18 + r() * 14 });
  }
  let moodNow = null;
  return {
    scene, bloom: 0.25, bloomThreshold: 0.9,
    anchors: { door: { pos: [0, 0, 18.8], yaw: 0 } },
    mood(m) {
      if (m === moodNow) return;
      moodNow = m;
      const sunset = m === 'sunset';
      dome.material.map = sunset ? skySet : skyDay; dome.material.needsUpdate = true;
      L.sun.color.set(sunset ? '#ffb07a' : '#fff4dc');
      L.sun.intensity = sunset ? 2.0 : 2.6;
      L.sun.position.set(sunset ? -120 : 60, sunset ? 30 : 90, sunset ? 40 : 70);
      L.hemi.color.set(sunset ? '#ffc8a8' : '#bfe3ff');
      L.hemi.intensity = sunset ? 1.0 : 1.3;
      scene.fog.color.set(sunset ? '#ffc9a0' : '#cfe8ff');
      sunDisc.position.set(sunset ? -700 : 420, sunset ? 120 : 600, sunset ? 250 : 480);
      sunDisc.material.color.set(sunset ? '#ffb27a' : '#fff6d6');
    },
    update(t, sh, u) {
      const o = sh.door?.open != null ? (Array.isArray(sh.door.open) ? clamp((u - sh.door.open[0]) / (sh.door.open[1] - sh.door.open[0])) : sh.door.open) : 0;
      const oc = sh.door?.close ? 1 - clamp((u - sh.door.close[0]) / (sh.door.close[1] - sh.door.close[0])) : 1;
      D.setOpen(o * oc * 0.95);
      hole.visible = o * oc > 0.01;
      clouds.position.x = t * 1.5;
      for (const bd of birds) {
        const a = bd.ph + t * bd.sp;
        bd.b.position.set(bd.cx + Math.cos(a) * bd.rad, bd.h + Math.sin(t * 0.7 + bd.ph) * 1.5, bd.cz + Math.sin(a) * bd.rad);
        bd.b.rotation.y = -a + (bd.sp > 0 ? 0 : Math.PI);
        const f = Math.sin(t * 14 + bd.ph) * 0.7;
        bd.wl.rotation.z = f; bd.wr.rotation.z = -f;
      }
    },
  };
};
