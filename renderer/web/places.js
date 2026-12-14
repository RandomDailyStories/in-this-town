// Places built from data: a room (floor, four walls with windows and doors, ceiling, a view outside)
// or an outdoor spot (ground, sky, far scenery), filled with prefabs and parts. The library is
// renderer/places.json; an episode can add its own under "places" in the same shape.
import * as THREE from 'three';
import { rng } from './kit.js';
import { makePart, makePrefab, surface, resetLightBudget } from './parts.js';
import { addDetail } from './detail.js';

const SKIES = {
  day: ['#3f8fe8', '#a9d8ff', '#d8ecff'], sunset: ['#3e3a78', '#ff9a6b', '#ffd3a0'], night: ['#050914', '#142445', '#1c2d4d'],
  dawn: ['#6d83c9', '#f6b8c8', '#ffe6c9'], storm: ['#3b4350', '#6b7480', '#8a929c'], space: ['#000000', '#05030f', '#0b0820'],
  underwater: ['#0a3a5c', '#1d6f96', '#2f8fb8'], snow: ['#9fb3c8', '#d7e1ea', '#e8eef3'],
};
function skyTexture([top, mid, bottom]) {
  const c = document.createElement('canvas'); c.width = 16; c.height = 512;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, top); gr.addColorStop(0.48, mid); gr.addColorStop(0.52, bottom); gr.addColorStop(1, bottom);
  g.fillStyle = gr; g.fillRect(0, 0, 16, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function stars(scene, r, n = 1200, d = 1300) {
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const a = r() * Math.PI * 2, el = (r() - 0.15) * 1.6; pos.set([Math.cos(a) * Math.cos(el) * d, Math.sin(el) * d, Math.sin(a) * Math.cos(el) * d], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffffff', size: 2.2, sizeAttenuation: false, fog: false }));
  scene.add(p); return p;
}
function weather(scene, r, kind, center = [0, 0, 0]) {
  const n = kind === 'rain' ? 3000 : 2400, box = [140, 70, 140];
  const base = new Float32Array(n * 4), pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) base.set([(r() - 0.5) * box[0] + center[0], r() * box[1], (r() - 0.5) * box[2] + center[2], r() * 6.28], i * 4);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ color: kind === 'rain' ? '#bcd3ee' : '#ffffff', size: kind === 'rain' ? 0.25 : 0.6, transparent: true, opacity: 0.85, depthWrite: false }));
  scene.add(p);
  const speed = kind === 'rain' ? 40 : 3.2;
  p.update = (t) => {
    for (let i = 0; i < n; i++) {
      const j = i * 4;
      pos[i * 3] = base[j] + (kind === 'rain' ? 0 : Math.sin(t * 0.6 + base[j + 3]) * 1.5);
      pos[i * 3 + 1] = ((base[j + 1] - t * speed) % box[1] + box[1]) % box[1];
      pos[i * 3 + 2] = base[j + 2] + (kind === 'rain' ? 0 : Math.cos(t * 0.5 + base[j + 3]) * 1.2);
    }
    g.attributes.position.needsUpdate = true;
  };
  return p;
}

const LIGHT = { // hemisphere sky/ground colour and strength, sun colour and strength, how bright lamps glow
  day: { hemi: ['#dbeaff', '#8a7a62', 1.25], sun: ['#fff2dc', 2.2], lamps: 0.25, sky: 'day' },
  sunset: { hemi: ['#ffc8a8', '#6a4a3a', 0.95], sun: ['#ffae78', 1.8], lamps: 0.6, sky: 'sunset' },
  night: { hemi: ['#5b6f9a', '#202838', 0.5], sun: ['#9db4ff', 0.5], lamps: 1, sky: 'night' },
  dawn: { hemi: ['#f0d6e8', '#6a5a62', 1.0], sun: ['#ffd2b0', 1.6], lamps: 0.5, sky: 'dawn' },
  storm: { hemi: ['#9aa4b2', '#3a3f48', 0.8], sun: ['#c8d2e0', 0.9], lamps: 0.7, sky: 'storm' },
  space: { hemi: ['#6a6f9a', '#101018', 0.55], sun: ['#ffffff', 2.4], lamps: 1, sky: 'space' },
  underwater: { hemi: ['#7fd0ff', '#0b3048', 0.9], sun: ['#bfe9ff', 1.2], lamps: 0.8, sky: 'underwater' },
  dim: { hemi: ['#c9b89a', '#3a3028', 0.45], sun: ['#ffe1b0', 0.6], lamps: 1, sky: 'night' },
};

export function buildPlace(name, def, prefabs, { seed = 7 } = {}) {
  resetLightBudget();
  const r = rng(seed + name.length * 131);
  const scene = new THREE.Scene();
  const room = def.kind !== 'outdoor' && def.kind !== 'space' && def.kind !== 'sky';
  const solids = [], named = {};
  const add = (o, solid) => { scene.add(o); o.traverse((m) => { if (m.isMesh && (solid ?? m.userData.solid)) solids.push(m); }); return o; };
  const skyName = def.sky ?? (room ? 'day' : 'day');
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), new THREE.MeshBasicMaterial({ map: skyTexture(SKIES[skyName] ?? SKIES.day), side: THREE.BackSide, fog: false, depthWrite: false }));
  scene.add(dome);
  const starPts = stars(scene, r); starPts.visible = false;
  const moon = new THREE.Mesh(new THREE.SphereGeometry(34, 32, 20), new THREE.MeshBasicMaterial({ color: '#f4f1de', fog: false }));
  moon.position.set(180, 300, -900); moon.visible = false; scene.add(moon);
  scene.fog = new THREE.Fog('#d8ecff', room ? 300 : 140, room ? 1400 : (def.fog ?? 700));
  const hemi = new THREE.HemisphereLight('#ffffff', '#666666', 1); scene.add(hemi);
  const amb = new THREE.AmbientLight('#ffffff', room ? 0.18 : 0.08); scene.add(amb);
  const sun = new THREE.DirectionalLight('#ffffff', 2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  const W = def.size?.[0] ?? 24, H = def.size?.[1] ?? 10, Dd = def.size?.[2] ?? 20;
  const sb = room ? Math.max(W, Dd) * 0.75 : Math.min(90, (def.size?.[0] ?? 160) * 0.5);
  Object.assign(sun.shadow.camera, { left: -sb, right: sb, top: sb, bottom: -sb, near: 1, far: 600 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  const sunDir = def.sunDir ?? (room ? [0.35, 0.8, -0.6] : [0.45, 0.8, 0.35]);
  sun.position.set(sunDir[0] * 200, sunDir[1] * 200, sunDir[2] * 200); scene.add(sun, sun.target);
  const lampMats = [];
  let bounds = null, weatherFx = null;

  if (room) {
    // ---------- a room: x -W/2..W/2, z -D/2..D/2, y 0..H ----------
    const fl = def.floor ?? { mat: 'wood', color: '#b07a4a' }, wl = def.walls ?? { mat: 'plastic', color: '#e9e2d0' };
    const flm = add(makePart({ s: 'box', size: [W + 1, 0.4, Dd + 1], at: [0, -0.2, 0], color: fl.color, mat: fl.mat, solid: true }), true);
    flm.receiveShadow = true;
    if (def.ceiling !== false) add(makePart({ s: 'box', size: [W + 1, 0.4, Dd + 1], at: [0, H + 0.2, 0], color: def.ceiling?.color ?? '#f2eee4', mat: def.ceiling?.mat ?? 'plastic', solid: true, shadow: false }), true);
    const T = 0.5;
    const walls = { back: { axis: 'x', len: W, pos: [0, -Dd / 2 - T / 2] }, front: { axis: 'x', len: W, pos: [0, Dd / 2 + T / 2] }, left: { axis: 'z', len: Dd, pos: [-W / 2 - T / 2, 0] }, right: { axis: 'z', len: Dd, pos: [W / 2 + T / 2, 0] } };
    for (const [side, w] of Object.entries(walls)) {
      const spec = { ...wl, ...(def.wallSides?.[side] ?? {}) };
      if (def.open?.includes(side)) continue;
      const holes = (def.openings ?? []).filter((o) => o.wall === side).map((o) => ({ ...o, a: (o.x ?? 0) - (o.w ?? 4) / 2, b: (o.x ?? 0) + (o.w ?? 4) / 2, y0: o.y ?? (o.type === 'door' ? 0 : 3), y1: (o.y ?? (o.type === 'door' ? 0 : 3)) + (o.h ?? (o.type === 'door' ? 7.4 : 4.5)) })).sort((p, q) => p.a - q.a);
      // wall pieces between and around the holes, along the wall's own axis u (-len/2..len/2)
      const pieces = [];
      let u = -w.len / 2;
      for (const h of holes) {
        if (h.a > u) pieces.push([u, h.a, 0, H]);
        if (h.y0 > 0) pieces.push([h.a, h.b, 0, h.y0]);
        if (h.y1 < H) pieces.push([h.a, h.b, h.y1, H]);
        u = h.b;
      }
      if (u < w.len / 2) pieces.push([u, w.len / 2, 0, H]);
      for (const [a, b, y0, y1] of pieces) {
        const len = b - a, mid = (a + b) / 2;
        const size = w.axis === 'x' ? [len, y1 - y0, T] : [T, y1 - y0, len];
        const at = w.axis === 'x' ? [mid, (y0 + y1) / 2, w.pos[1]] : [w.pos[0], (y0 + y1) / 2, mid];
        add(makePart({ s: 'box', size, at, color: spec.color, mat: spec.mat, solid: true }), true);
      }
      for (const h of holes) { // frames, glass, a door leaf
        const mid = (h.a + h.b) / 2, cy = (h.y0 + h.y1) / 2, hw = h.b - h.a, hh = h.y1 - h.y0;
        const P = (x, y, z) => (w.axis === 'x' ? [x, y, w.pos[1] + z * Math.sign(w.pos[1] || 1) * -1] : [w.pos[0] + z * Math.sign(w.pos[0] || 1) * -1, y, x]);
        const S = (a, b, c) => (w.axis === 'x' ? [a, b, c] : [c, b, a]);
        const frame = h.frameColor ?? '#f5f5f5';
        add(makePart({ s: 'box', size: S(hw + 0.5, 0.35, T + 0.3), at: P(mid, h.y1 + 0.1, 0), color: frame, solid: false }));
        if (h.type !== 'door' && h.type !== 'arch') {
          add(makePart({ s: 'box', size: S(hw + 0.6, 0.35, T + 0.6), at: P(mid, h.y0 - 0.1, 0.1), color: frame, solid: false }));
          add(makePart({ s: 'box', size: S(0.18, hh, 0.25), at: P(mid, cy, 0), color: frame, solid: false }));
          add(makePart({ s: 'box', size: S(hw, 0.18, 0.25), at: P(mid, cy, 0), color: frame, solid: false }));
          if (h.curtains !== false) for (const s of [-1, 1]) add(makePart({ s: 'box', size: S(1.3, hh + 1.2, 0.45), at: P(mid + s * (hw / 2 + 0.8), cy + 0.3, 0.6), color: h.curtains ?? '#d9534f', mat: 'fabric', r: 0.2, solid: false }));
        } else if (h.type === 'door') {
          add(makePart({ s: 'box', size: S(0.3, hh, T + 0.3), at: P(h.a, cy, 0), color: frame, solid: false }));
          add(makePart({ s: 'box', size: S(0.3, hh, T + 0.3), at: P(h.b, cy, 0), color: frame, solid: false }));
          if (!h.open) {
            add(makePart({ s: 'box', size: S(hw - 0.3, hh - 0.2, 0.25), at: P(mid, cy - 0.05, 0), color: h.color ?? '#8a5a35', mat: 'wood', solid: true }), true);
            add(makePart({ s: 'ball', r: 0.17, at: P(mid + hw * 0.32, 3.4, 0.25), color: '#c9a23a', mat: 'gold' }));
          }
        }
      }
    }
    // a skirting board and a ceiling light
    if (def.lamp !== false) {
      const lm = makePart({ s: 'cyl', r: 1.2, h: 0.3, at: [0, H - 0.15, 0], color: '#fff6dc', glow: 0.8 }); add(lm); lampMats.push(lm.material);
      add(makePart({ s: 'light', at: [0, H - 1.2, 0], color: def.lampColor ?? '#ffe2b8', power: def.lampPower ?? 26, range: Math.max(W, Dd) * 1.4 }));
    }
    // the view outside the windows
    const below = def.storey === 'up' ? -10 : 0;
    add(makePart({ s: 'box', size: [900, 0.2, 900], at: [0, below - 0.15, 0], color: def.outside?.ground ?? '#5aa845', mat: 'grass', solid: false }), false);
    if ((def.outside?.view ?? 'houses') === 'houses') {
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2, d = Math.max(W, Dd) / 2 + 26 + r() * 14;
        const o = makePrefab('house', prefabs, { at: [Math.cos(a) * d, below, Math.sin(a) * d], face: (-a * 180) / Math.PI - 90, colors: { walls: ['#f4e1c1', '#f6c9b4', '#cfe3f2', '#d9ecd0', '#f5d6e6'][i % 5], roof: ['#8e3b2e', '#4a5a6d', '#3f5a43'][i % 3] } });
        add(o, false);
        const tr = makePrefab('tree', prefabs, { at: [Math.cos(a + 0.3) * (d - 6), below, Math.sin(a + 0.3) * (d - 6)] }); add(tr, false);
      }
    }
    bounds = { min: [-W / 2 + 0.45, 0.4, -Dd / 2 + 0.45], max: [W / 2 - 0.45, H - 0.35, Dd / 2 - 0.45] };
  } else {
    // ---------- outdoors: ground, far hills or nothing ----------
    const g = def.ground ?? { mat: 'grass', color: '#5aa845' };
    if (g !== false) add(makePart({ s: 'box', size: [3000, 0.4, 3000], at: [0, -0.2, 0], color: g.color, mat: g.mat, solid: true }), true);
    if (def.water) add(makePart({ s: 'box', size: [3000, 0.3, 3000], at: [0, 0.1, def.waves === false ? -1500 - (def.water.from ?? 40) : -2200 - (def.water.from ?? 40)], color: def.water.color ?? '#2f6f9f', mat: 'smooth', solid: false }));
    if (def.hills !== false && def.kind === 'outdoor') {
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + r() * 0.2, d = 420 + r() * 300, s = 90 + r() * 120;
        add(makePart({ s: 'ball', size: [s * 2, s * 1.2, s * 2], at: [Math.cos(a) * d, -s * 0.45, Math.sin(a) * d], color: def.hillColor ?? '#4f9a3e', mat: def.hillMat ?? 'grass', solid: false, shadow: false }));
      }
    }
  }
  // ---------- the items ----------
  for (const it of def.items ?? []) {
    const reps = it.repeat ? Array.from({ length: it.repeat.n }, (_, k) => k) : [0];
    for (const k of reps) {
      const at = (it.at ?? [0, 0, 0]).map((v, i) => v + (it.repeat?.step?.[i] ?? 0) * k);
      const o = it.p ? makePrefab(it.p, prefabs, { ...it, at }) : makePart({ ...it, at });
      add(o);
      if (it.name) named[it.name] = o;
      o.traverse((m) => { if (m.isMesh && m.material?.emissiveIntensity > 0 && it.p && /lamp/i.test(it.p)) lampMats.push(m.material); });
    }
  }
  if (def.weather) weatherFx = weather(scene, r, def.weather);
  const life = addDetail(scene, def, prefabs, seed + name.length, { room, spots: def.spots ?? {}, skyName, sunDir });
  const spots = {};
  for (const [k, v] of Object.entries(def.spots ?? {})) spots[k] = { pos: v.at, yaw: v.face ?? 0 };

  let moodNow = null;
  const self = {
    scene, bloom: def.bloom ?? 0.3, bloomThreshold: 0.86, anchors: spots, bounds, solids, named, views: def.views ?? {}, extras: life.extras,
    fill: (m) => ((m ?? def.light) === 'night' || (m ?? def.light) === 'dim' || def.sky === 'night' ? 0.7 : 0.15),
    mood(m) {
      const key = m && m !== 'default' ? m : (def.light ?? skyName);
      if (key === moodNow) return;
      moodNow = key;
      const L = LIGHT[key] ?? LIGHT.day;
      const sk = SKIES[m && m !== 'default' ? (LIGHT[m]?.sky ?? m) : skyName] ?? SKIES.day;
      dome.material.map = skyTexture(sk); dome.material.needsUpdate = true;
      hemi.color.set(L.hemi[0]); hemi.groundColor.set(L.hemi[1]); hemi.intensity = L.hemi[2] * (room ? 0.9 : 1);
      sun.color.set(L.sun[0]); sun.intensity = L.sun[1] * (room ? 0.8 : 1);
      const dark = ['night', 'space', 'dim'].includes(key) || ['night', 'space'].includes(skyName) && !m;
      starPts.visible = dark && key !== 'dim';
      moon.visible = (key === 'night' || (skyName === 'night' && !m)) && skyName !== 'space';
      scene.fog.color.set(sk[2]);
      for (const lm of lampMats) lm.emissiveIntensity = (L.lamps ?? 0.5) * 1.6;
    },
    update(t) { if (weatherFx) weatherFx.update(t); life.update(t); },
  };
  return self;
}
