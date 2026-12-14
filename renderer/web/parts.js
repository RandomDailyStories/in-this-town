// Parts: everything in a place is built from simple blocky parts (boxes, balls, cylinders, wedges,
// cones, rings, discs, text), like building blocks. A part is plain JSON, so prefabs (a bed, a house)
// and whole places can be written as data: renderer/prefabs.json, renderer/places.json, or an episode.
//   {"s": "box", "size": [w, h, d], "at": [x, y, z], "rot": [x, y, z] (degrees), "color": "#rrggbb",
//    "mat": "plastic", "glow": 0, "r": 0.15 (rounded box corners), "solid": true}
//   {"s": "ball", "r": 1} or {"s": "ball", "size": [w, h, d]}   {"s": "cyl", "r": 1, "h": 2, "r2": 0.5}
//   {"s": "cone", "r": 1, "h": 2}   {"s": "wedge", "size": [w, h, d]} (a ramp rising towards -z)
//   {"s": "torus", "r": 1, "tube": 0.2, "arc": 360}   {"s": "disc", "r": 1}   {"s": "plane", "size": [w, h]}
//   {"s": "text", "text": "HELLO", "h": 1, "color": "#ffffff", "bg": "#000000" (optional board)}
//   {"s": "light", "color": "#ffd9a0", "power": 20, "range": 18}
//   {"p": "<prefab>", "at": [...], "face": 90, "scale": 1}   (a prefab inside a prefab or a place)
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { rng, fitText } from './kit.js';

const D2R = Math.PI / 180;

// ---------- surface patterns (grey, tinted by the part's colour) ----------
const PAT = {};
function pattern(name) {
  if (PAT[name] !== undefined) return PAT[name];
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), r = rng(name.length * 977 + name.charCodeAt(0));
  const base = (v) => { g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, 0, S, S); };
  const speck = (n, lo, hi, s0 = 1, s1 = 3, a = 0.5) => { for (let i = 0; i < n; i++) { const v = Math.round(lo + r() * (hi - lo)); g.fillStyle = `rgba(${v},${v},${v},${a})`; const s = s0 + r() * (s1 - s0); g.fillRect(r() * S, r() * S, s, s); } };
  switch (name) {
    case 'wood': base(225); for (let y = 0; y < S; y += 32) { g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(0, y + 31, S, 1.5); g.fillRect(r() * S, y, 1.5, 31); for (let k = 0; k < 5; k++) { g.strokeStyle = 'rgba(90,60,30,0.12)'; g.beginPath(); g.moveTo(0, y + 4 + k * 5 + r() * 3); g.bezierCurveTo(80, y + r() * 30, 170, y + r() * 30, S, y + 6 + k * 5); g.stroke(); } } break;
    case 'brick': base(235); g.fillStyle = 'rgba(0,0,0,0.0)'; for (let y = 0; y < 8; y++) for (let x = -1; x < 5; x++) { const v = 200 + r() * 45; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x * 64 + (y % 2) * 32 + 3, y * 32 + 3, 58, 26); } g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, S, S); g.globalCompositeOperation = 'source-over'; break;
    case 'tile': base(240); g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 3; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, S); g.moveTo(0, i * 64); g.lineTo(S, i * 64); g.stroke(); } break;
    case 'grass': base(200); speck(2600, 150, 255, 1, 4, 0.55); break;
    case 'sand': base(232); speck(3000, 190, 255, 1, 2, 0.5); break;
    case 'snow': base(248); speck(800, 215, 255, 2, 6, 0.4); break;
    case 'stone': base(205); for (let i = 0; i < 60; i++) { const v = 170 + r() * 70; g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.ellipse(r() * S, r() * S, 10 + r() * 26, 8 + r() * 18, r() * 3, 0, Math.PI * 2); g.fill(); } speck(900, 120, 200); break;
    case 'concrete': base(225); speck(2500, 170, 245, 1, 3, 0.45); break;
    case 'dirt': base(205); speck(2800, 130, 230, 1, 4, 0.55); break;
    case 'fabric': base(236); g.strokeStyle = 'rgba(0,0,0,0.06)'; for (let i = 0; i < S; i += 4) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, S); g.moveTo(0, i); g.lineTo(S, i); g.stroke(); } break;
    case 'carpet': base(230); speck(5000, 170, 255, 1, 2, 0.35); break;
    case 'leaves': base(210); for (let i = 0; i < 400; i++) { const v = 150 + r() * 105; g.fillStyle = `rgba(${v},${v},${v},0.7)`; g.beginPath(); g.ellipse(r() * S, r() * S, 4 + r() * 6, 2 + r() * 3, r() * 3, 0, Math.PI * 2); g.fill(); } break;
    case 'water': base(230); for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(255,255,255,${0.15 + r() * 0.3})`; g.fillRect(r() * S, r() * S, 10 + r() * 30, 2); } break;
    case 'metal': base(235); for (let i = 0; i < S; i += 2) { g.fillStyle = `rgba(0,0,0,${r() * 0.05})`; g.fillRect(0, i, S, 1); } break;
    case 'paper': base(248); speck(300, 225, 250, 1, 2, 0.4); break;
    default: PAT[name] = null; return null;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  PAT[name] = t;
  return t;
}
const TILE = { wood: 3, brick: 4, tile: 3, grass: 6, sand: 6, snow: 6, stone: 4, concrete: 5, dirt: 6, fabric: 2, carpet: 3, leaves: 3, water: 8, metal: 3, paper: 2 };
const SURF = {
  plastic: { rough: 0.55 }, smooth: { rough: 0.3 }, metal: { rough: 0.32, metal: 0.75, pat: 'metal' }, gold: { rough: 0.25, metal: 0.9 },
  glass: { rough: 0.05, glass: 0.35 }, neon: { rough: 0.6, neon: true }, wood: { rough: 0.7, pat: 'wood' }, brick: { rough: 0.9, pat: 'brick' },
  tile: { rough: 0.35, pat: 'tile' }, grass: { rough: 0.95, pat: 'grass' }, sand: { rough: 1, pat: 'sand' }, snow: { rough: 0.9, pat: 'snow' },
  stone: { rough: 0.9, pat: 'stone' }, concrete: { rough: 0.9, pat: 'concrete' }, dirt: { rough: 1, pat: 'dirt' }, fabric: { rough: 0.95, pat: 'fabric' },
  carpet: { rough: 1, pat: 'carpet' }, leaves: { rough: 0.85, pat: 'leaves' }, water: { rough: 0.15, metal: 0.1, pat: 'water', glass: 0.85 },
  paper: { rough: 0.9, pat: 'paper' }, ice: { rough: 0.1, glass: 0.6 },
};
export const MATERIALS = Object.keys(SURF);

const MCACHE = new Map();
export function surface(matName = 'plastic', color = '#cccccc', glow = 0, rep = [1, 1]) {
  const sf = SURF[matName] ?? SURF.plastic;
  const rx = Math.max(1, Math.round(rep[0] * 2) / 2), ry = Math.max(1, Math.round(rep[1] * 2) / 2);
  const key = `${matName}|${color}|${glow}|${sf.pat ? `${rx}x${ry}` : ''}`;
  if (MCACHE.has(key)) return MCACHE.get(key);
  const m = new THREE.MeshStandardMaterial({ color, roughness: sf.rough, metalness: sf.metal ?? 0 });
  if (sf.pat) { const t = pattern(sf.pat).clone(); t.needsUpdate = true; t.repeat.set(rx, ry); m.map = t; }
  if (sf.glass) { m.transparent = true; m.opacity = sf.glass; m.depthWrite = false; }
  if (sf.neon || glow) { m.emissive = new THREE.Color(color); m.emissiveIntensity = sf.neon ? Math.max(1.4, glow) : glow; }
  m.userData.glass = !!sf.glass;
  MCACHE.set(key, m);
  return m;
}

// ---------- shapes ----------
const GCACHE = new Map();
const geoOf = (key, make) => { if (!GCACHE.has(key)) GCACHE.set(key, make()); return GCACHE.get(key); };
function wedgeGeo() {
  return geoOf('wedge', () => {
    const s = new THREE.Shape(); s.moveTo(-0.5, -0.5); s.lineTo(0.5, -0.5); s.lineTo(-0.5, 0.5); s.lineTo(-0.5, -0.5);
    const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }); g.translate(0, 0, -0.5); g.rotateY(-Math.PI / 2);
    return g;
  });
}

function textMesh(p) {
  const h = p.h ?? 1, txt = String(p.text ?? ''), lines = txt.split('\n');
  const px = 128, longest = Math.max(...lines.map((l) => l.length), 1);
  const w = p.w ?? Math.max(h * 0.62 * longest / lines.length * 1.0, h * 0.8);
  const c = document.createElement('canvas'); c.width = Math.round(px * w); c.height = Math.round(px * h);
  const g = c.getContext('2d');
  if (p.bg) { g.fillStyle = p.bg; g.fillRect(0, 0, c.width, c.height); }
  fitText(g, txt, c.width * 0.04, c.height * 0.06, c.width * 0.92, c.height * 0.88, { font: p.font ?? 'CapFont', color: p.color ?? '#ffffff' });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.MeshStandardMaterial({ map: t, transparent: !p.bg, alphaTest: p.bg ? 0 : 0.05, roughness: 0.7, side: THREE.DoubleSide });
  if (p.glow) { m.emissive = new THREE.Color('#ffffff'); m.emissiveMap = t; m.emissiveIntensity = p.glow; }
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
}

let LIGHTS = 0;
export function resetLightBudget() { LIGHTS = 0; }

// One part -> an Object3D. lib: the prefabs, for {"p": ...} parts.
export function makePart(p, lib, depth = 0) {
  if (p.p) return makePrefab(p.p, lib, p, depth + 1);
  if (p.s === 'group' || p.parts) { const g = new THREE.Group(); for (const q of p.parts ?? []) g.add(makePart(q, lib, depth + 1)); place(g, p); return g; }
  if (p.s === 'light') {
    if (LIGHTS >= 6) return new THREE.Group(); // keep the cloud renders fast
    LIGHTS++;
    const l = new THREE.PointLight(p.color ?? '#ffd9a0', p.power ?? 20, p.range ?? 18, 1.4);
    place(l, p);
    return l;
  }
  if (p.s === 'text') { const m = textMesh(p); place(m, p); m.userData.solid = false; return m; }
  const size = p.size ?? [p.r != null ? p.r * 2 : 1, p.h ?? 1, p.r != null ? p.r * 2 : 1];
  let geo;
  switch (p.s ?? 'box') {
    case 'box': geo = p.r ? geoOf(`rb${size}|${p.r}`, () => new RoundedBoxGeometry(size[0], size[1], size[2], 3, Math.min(p.r, Math.min(...size) / 2 - 0.001))) : geoOf('box', () => new THREE.BoxGeometry(1, 1, 1)); break;
    case 'ball': geo = geoOf('ball', () => new THREE.SphereGeometry(0.5, 32, 20)); break;
    case 'cyl': geo = geoOf(`cyl${p.r2 ?? ''}|${p.r ?? 0.5}|${p.seg ?? 24}`, () => new THREE.CylinderGeometry(p.r2 != null ? p.r2 / (p.r ?? 0.5) * 0.5 : 0.5, 0.5, 1, p.seg ?? 24)); break;
    case 'cone': geo = geoOf(`cone${p.seg ?? 24}`, () => new THREE.ConeGeometry(0.5, 1, p.seg ?? 24)); break;
    case 'wedge': geo = wedgeGeo(); break;
    case 'torus': geo = geoOf(`tor${p.tube ?? 0.2}|${p.r ?? 1}|${p.arc ?? 360}`, () => new THREE.TorusGeometry(p.r ?? 1, p.tube ?? 0.2, 12, 40, (p.arc ?? 360) * D2R)); break;
    case 'disc': geo = geoOf('disc', () => new THREE.CircleGeometry(0.5, 40)); break;
    case 'plane': geo = geoOf('plane', () => new THREE.PlaneGeometry(1, 1)); break;
    default: throw new Error(`unknown part shape "${p.s}"`);
  }
  const sf = SURF[p.mat ?? 'plastic'];
  const tile = TILE[sf?.pat] ?? 1;
  const dims = p.s === 'plane' ? [size[0], size[1]] : [Math.max(size[0], size[2]), size[1]];
  const m = new THREE.Mesh(geo, surface(p.mat, p.color ?? '#cccccc', p.glow ?? 0, [Math.min(dims[0] / tile, 300), Math.min(dims[1] / tile, 300)]));
  if (p.s === 'box' && p.r) m.scale.set(1, 1, 1);
  else if (p.s === 'ball') m.scale.set(...(p.size ?? [p.r * 2, p.r * 2, p.r * 2]));
  else if (p.s === 'cyl' || p.s === 'cone') { const r = p.r ?? 0.5; m.scale.set(r * 2, p.h ?? 1, r * 2); }
  else if (p.s === 'torus') m.scale.set(1, 1, 1);
  else if (p.s === 'disc') m.scale.set(p.r * 2, p.r * 2, 1);
  else if (p.s === 'plane') m.scale.set(size[0], size[1], 1);
  else m.scale.set(...size);
  place(m, p);
  m.castShadow = p.shadow !== false && !(sf?.glass);
  m.receiveShadow = true;
  // big pieces block the camera (walls, houses); small ones and glass do not
  const big = Math.max(...(p.s === 'ball' || p.s === 'cyl' || p.s === 'cone' ? [m.scale.x, m.scale.y] : size)) >= 3.2;
  m.userData.solid = p.solid ?? (big && !(sf?.glass) && p.s !== 'plane' && p.s !== 'disc');
  return m;
}

function place(o, p) {
  if (p.at) o.position.set(...p.at);
  const rot = p.rot ?? (p.face != null ? [0, p.face, 0] : null);
  if (rot) o.rotation.set(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R);
  if (p.scale && !(o.isMesh && !p.p && !p.parts)) o.scale.multiplyScalar(p.scale);
}

export function makePrefab(name, lib, opts = {}, depth = 0) {
  const def = lib?.[name];
  if (!def) throw new Error(`unknown prefab "${name}"`);
  if (depth > 6) throw new Error(`prefab "${name}" nests too deep`);
  const g = new THREE.Group();
  const recolor = opts.colors ?? {}; // {"#oldcolour": "#newcolour"} or {"main": "#..."}
  for (const q of def.parts) {
    const c = q.color && (recolor[q.color] ?? (q.tag && recolor[q.tag]));
    g.add(makePart(c ? { ...q, color: c } : q, lib, depth));
  }
  if (opts.at) g.position.set(...opts.at);
  g.rotation.y = (opts.face ?? 0) * D2R;
  if (opts.rot) g.rotation.set(opts.rot[0] * D2R, opts.rot[1] * D2R, opts.rot[2] * D2R);
  if (opts.scale) g.scale.setScalar(opts.scale);
  g.userData.prefab = name;
  g.userData.spots = def.spots ?? {};
  return g;
}
