// Building blocks for the 3D town episodes: materials, canvas textures, signs, and the blocky
// characters (our own design: chunky box body, rounded head, painted face) with their poses.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const TAU = Math.PI * 2;
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);

// Seeded random numbers, so every render of an episode is identical.
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const pick = (r, arr) => arr[Math.floor(r() * arr.length)];

// ---------- materials and geometry (cached) ----------
const MATS = new Map();
export function mat(color, { rough = 0.55, metal = 0, emissive = null, ei = 1, side = null, fog = true, flat = false } = {}) {
  const key = `${color}|${rough}|${metal}|${emissive}|${ei}|${side}|${fog}|${flat}`;
  if (MATS.has(key)) return MATS.get(key);
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, flatShading: flat });
  if (emissive) { m.emissive = new THREE.Color(emissive); m.emissiveIntensity = ei; }
  if (side != null) m.side = side;
  if (!fog) m.fog = false;
  MATS.set(key, m);
  return m;
}
export function glow(color, ei = 1.5) { return mat('#000000', { emissive: color, ei, rough: 1 }); }

const GEO = new Map();
const cached = (key, make) => { if (!GEO.has(key)) GEO.set(key, make()); return GEO.get(key); };
export const box = (w, h, d) => cached(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
export const rbox = (w, h, d, r = 0.15, seg = 3) => cached(`rb${w},${h},${d},${r},${seg}`, () => new RoundedBoxGeometry(w, h, d, seg, r));
export const cyl = (rt, rb, h, seg = 24, open = false) => cached(`c${rt},${rb},${h},${seg},${open}`, () => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open));
export const sphere = (r, ws = 20, hs = 14) => cached(`s${r},${ws},${hs}`, () => new THREE.SphereGeometry(r, ws, hs));
export const plane = (w, h) => cached(`p${w},${h}`, () => new THREE.PlaneGeometry(w, h));

export function mesh(parent, geo, material, p = [0, 0, 0], r = [0, 0, 0], { cast = true, receive = true, s = null } = {}) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(p[0], p[1], p[2]);
  m.rotation.set(r[0], r[1], r[2]);
  if (s) m.scale.set(s[0], s[1], s[2]);
  m.castShadow = cast;
  m.receiveShadow = receive;
  parent.add(m);
  return m;
}

// Many copies of one shape: [{p, r, s, c}] -> one InstancedMesh.
export function instances(parent, geo, material, items, { cast = true, receive = true } = {}) {
  const im = new THREE.InstancedMesh(geo, material, items.length);
  const o = new THREE.Object3D();
  items.forEach((it, i) => {
    o.position.set(...it.p);
    o.rotation.set(...(it.r ?? [0, 0, 0]));
    o.scale.set(...(it.s ?? [1, 1, 1]));
    o.updateMatrix();
    im.setMatrixAt(i, o.matrix);
    if (it.c) im.setColorAt(i, new THREE.Color(it.c));
  });
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
  im.castShadow = cast;
  im.receiveShadow = receive;
  parent.add(im);
  return im;
}

// ---------- canvas textures and signs ----------
export function tex(w, h, draw, { repeat = null, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

export function fitText(g, text, x, y, w, h, { font = 'CapFont', color = '#222', lh = 1.12, align = 'center', max = 400 } = {}) {
  const lines = String(text).split('\n');
  let size = Math.min(max, h / (lines.length * lh));
  for (let i = 0; i < 60; i++) {
    g.font = `${size}px ${font}`;
    if (Math.max(...lines.map((l) => g.measureText(l).width)) <= w) break;
    size *= 0.94;
  }
  g.font = `${size}px ${font}`;
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = 'middle';
  const x0 = align === 'left' ? x : align === 'right' ? x + w : x + w / 2;
  lines.forEach((l, i) => g.fillText(l, x0, y + h / 2 + (i - (lines.length - 1) / 2) * size * lh));
  return size;
}

// A flat sign: text on a coloured board. `glowing` makes it light up.
export function sign(text, { w = 4, h = 1.2, bg = '#ffffff', fg = '#222222', font = 'CapFont', border = null, stripes = false, glowing = 0, px = 128 } = {}) {
  const cw = Math.round(px * w), ch = Math.round(px * h);
  const t = tex(cw, ch, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, cw, ch);
    if (stripes) {
      const s = ch * 0.16;
      for (const yy of [0, ch - s]) {
        g.save(); g.beginPath(); g.rect(0, yy, cw, s); g.clip();
        for (let x = -ch; x < cw + ch; x += s * 2) { g.fillStyle = '#1b1b1b'; g.beginPath(); g.moveTo(x, yy); g.lineTo(x + s, yy); g.lineTo(x + 2 * s, yy + s); g.lineTo(x + s, yy + s); g.fill(); }
        g.restore();
      }
    }
    if (border) { g.strokeStyle = border; g.lineWidth = ch * 0.06; g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, cw - g.lineWidth, ch - g.lineWidth); }
    const pad = stripes ? ch * 0.2 : ch * 0.1;
    fitText(g, text, cw * 0.06, pad, cw * 0.88, ch - pad * 2, { font, color: fg });
  });
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 });
  if (glowing) { m.emissive = new THREE.Color('#ffffff'); m.emissiveMap = t; m.emissiveIntensity = glowing; }
  const g = new THREE.Group();
  mesh(g, box(w + 0.16, h + 0.16, 0.12), mat('#3b3b3b'), [0, 0, -0.07]);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  face.receiveShadow = true;
  g.add(face);
  return g;
}

// ---------- the characters ----------
const SKINS = ['#F6D2B0', '#F1C27D', '#E0AC69', '#C68642', '#8D5524', '#FFDBAC'];
const HAIRS = ['#2B1B10', '#3B2416', '#6B3E1F', '#C9A25A', '#1E1E1E', '#8A4B2A', '#D8C28A'];
const SHIRTS = ['#E74C3C', '#3498DB', '#2ECC71', '#F1C40F', '#9B59B6', '#E67E22', '#1ABC9C', '#EC87C0', '#34495E', '#ffffff', '#F39C12', '#5DADE2'];
const PANTS = ['#2E3A59', '#3D3D3D', '#5B4636', '#1F4E79', '#6C7A89', '#2C3E50'];
const LOGOS = [null, null, 'stripe', 'star', 'circle', 'pocket', 'heart', 'number'];
export function randomLook(r) {
  return {
    skin: pick(r, SKINS), hair: pick(r, ['short', 'short', 'messy', 'long', 'bun', 'cap', 'spiky', 'bald']),
    hairColor: pick(r, HAIRS), shirt: pick(r, SHIRTS), pants: pick(r, PANTS), shoes: pick(r, ['#222222', '#eeeeee', '#7a4a2a', '#c0392b']),
    logo: pick(r, LOGOS), logoColor: pick(r, ['#ffffff', '#FFD93D', '#222222']), num: String(1 + Math.floor(r() * 99)),
    glasses: r() < 0.15, moustache: r() < 0.08,
  };
}

function mixHex(a, b, t) {
  const ca = new THREE.Color(a), cb = new THREE.Color(b);
  return '#' + ca.lerp(cb, t).getHexString();
}

function star(g, cx, cy, ro, ri) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? ri : ro; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  g.closePath(); g.fill();
}

function shirtTex(L) {
  return tex(256, 256, (g, w, h) => {
    g.fillStyle = L.shirt; g.fillRect(0, 0, w, h);
    g.fillStyle = L.logoColor;
    switch (L.logo) {
      case 'stripe': g.fillRect(0, 96, w, 46); break;
      case 'star': star(g, 128, 120, 62, 26); break;
      case 'circle': g.beginPath(); g.arc(128, 118, 48, 0, TAU); g.fill(); break;
      case 'heart': g.beginPath(); g.moveTo(128, 170); g.bezierCurveTo(40, 110, 80, 40, 128, 88); g.bezierCurveTo(176, 40, 216, 110, 128, 170); g.fill(); break;
      case 'pocket': g.fillStyle = mixHex(L.shirt, '#000000', 0.18); g.fillRect(150, 60, 56, 56); g.fillRect(124, 0, 8, h); break;
      case 'number': fitText(g, L.num ?? '7', 40, 50, 176, 140, { color: L.logoColor }); break;
      case 'hoodie': g.fillStyle = mixHex(L.shirt, '#000000', 0.2); g.fillRect(124, 0, 8, h); g.fillRect(60, 170, 136, 60);
        g.fillStyle = '#f4f4f4'; g.fillRect(100, 0, 8, 70); g.fillRect(148, 0, 8, 70); break;
      case 'tie': g.fillStyle = L.logoColor; g.beginPath(); g.moveTo(116, 0); g.lineTo(140, 0); g.lineTo(146, 170); g.lineTo(128, 200); g.lineTo(110, 170); g.closePath(); g.fill(); break;
      case 'vest': g.fillStyle = L.logoColor; g.fillRect(0, 0, 70, h); g.fillRect(w - 70, 0, 70, h); break;
      default: break;
    }
  });
}

// The face is a decal in front of the head: eyes, brows, mouth, optional glasses and moustache.
const FACES = new Map();
function faceMat(L, expr) {
  const key = `${expr}|${L.skin}|${L.glasses}|${L.moustache}|${L.hairColor}|${L.lashes}`;
  if (FACES.has(key)) return FACES.get(key);
  const ink = '#1c1c1c';
  const t = tex(256, 256, (g) => {
    g.clearRect(0, 0, 256, 256);
    const ey = 112, exL = 80, exR = 176;
    const closed = expr === 'happy' || expr === 'bliss';
    if (expr === 'sneeze' || expr === 'ahh') {
      g.fillStyle = mixHex(L.skin, '#ff6f7d', 0.45);
      for (const x of [52, 204]) { g.beginPath(); g.ellipse(x, 158, 22, 13, 0, 0, TAU); g.fill(); }
      g.strokeStyle = ink; g.lineWidth = 10; g.lineCap = 'round'; g.lineJoin = 'round';
      if (expr === 'sneeze') { // >  <
        g.beginPath(); g.moveTo(exL - 16, ey - 14); g.lineTo(exL + 12, ey); g.lineTo(exL - 16, ey + 14); g.stroke();
        g.beginPath(); g.moveTo(exR + 16, ey - 14); g.lineTo(exR - 12, ey); g.lineTo(exR + 16, ey + 14); g.stroke();
        g.fillStyle = '#5a1f1f'; g.beginPath(); g.ellipse(128, 186, 30, 26, 0, 0, TAU); g.fill();
        g.fillStyle = '#ff8a8a'; g.beginPath(); g.ellipse(128, 198, 16, 9, 0, 0, TAU); g.fill();
      } else { // eyes half shut looking up, nostrils flaring, mouth open
        for (const x of [exL, exR]) { g.fillStyle = ink; g.beginPath(); g.ellipse(x, ey - 4, 13, 9, 0, Math.PI, TAU); g.fill(); g.beginPath(); g.moveTo(x - 16, ey - 2); g.lineTo(x + 16, ey - 2); g.stroke(); }
        g.fillStyle = '#5a1f1f'; g.beginPath(); g.ellipse(128, 188, 14, 18, 0, 0, TAU); g.fill();
      }
      g.strokeStyle = mixHex(L.hairColor ?? '#2b1b10', '#000000', 0.25); g.lineWidth = 9;
      for (const [x, d] of [[exL, -1], [exR, 1]]) { g.beginPath(); g.moveTo(x - 18, expr === 'sneeze' ? 70 : 60 + (d < 0 ? 4 : 0)); g.lineTo(x + 18, expr === 'sneeze' ? 70 : 60 + (d > 0 ? 4 : 0)); g.stroke(); }
      if (L.moustache) { g.fillStyle = mixHex(L.hairColor ?? '#3b2416', '#000000', 0.1); g.beginPath(); g.ellipse(110, 160, 22, 9, 0.15, 0, TAU); g.ellipse(146, 160, 22, 9, -0.15, 0, TAU); g.fill(); }
      if (L.glasses) { g.strokeStyle = '#2a2a2a'; g.lineWidth = 6; for (const x of [exL, exR]) { g.beginPath(); g.arc(x, ey, 28, 0, TAU); g.stroke(); } g.beginPath(); g.moveTo(exL + 28, ey); g.lineTo(exR - 28, ey); g.stroke(); }
      return;
    }
    // cheeks
    if (expr === 'smile' || expr === 'happy' || expr === 'bliss' || expr === 'grin') {
      g.fillStyle = mixHex(L.skin, '#ff6f7d', 0.35);
      for (const x of [56, 200]) { g.beginPath(); g.ellipse(x, 160, 20, 12, 0, 0, TAU); g.fill(); }
    }
    // eyes
    for (const x of [exL, exR]) {
      if (closed) {
        g.strokeStyle = ink; g.lineWidth = 9; g.lineCap = 'round';
        g.beginPath(); g.arc(x, ey + 8, 15, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
      } else {
        const ry = expr === 'surprised' ? 25 : expr === 'sleepy' ? 8 : 20;
        g.fillStyle = ink; g.beginPath(); g.ellipse(x, ey, 13, ry, 0, 0, TAU); g.fill();
        g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x + 4, ey - ry * 0.42, 5, 0, TAU); g.fill();
      }
    }
    // brows
    g.strokeStyle = mixHex(L.hairColor ?? '#2b1b10', '#000000', 0.25); g.lineWidth = 9; g.lineCap = 'round';
    const brow = (x, dir) => {
      let y0 = 76, y1 = 76;
      if (expr === 'worried' || expr === 'sad') { y0 = 72 + dir * 0; y1 = 80; [y0, y1] = dir < 0 ? [82, 70] : [70, 82]; }
      if (expr === 'determined' || expr === 'angry') [y0, y1] = dir < 0 ? [72, 84] : [84, 72];
      if (expr === 'surprised') { y0 = y1 = 62; }
      g.beginPath(); g.moveTo(x - 18, y0); g.lineTo(x + 18, y1); g.stroke();
    };
    brow(exL, -1); brow(exR, 1);
    // mouth
    g.lineWidth = 9; g.strokeStyle = ink;
    const mouth = () => {
      switch (expr) {
        case 'neutral': case 'sleepy': g.beginPath(); g.moveTo(108, 186); g.lineTo(148, 186); g.stroke(); break;
        case 'worried': g.beginPath(); g.moveTo(106, 190); g.quadraticCurveTo(117, 180, 128, 188); g.quadraticCurveTo(139, 196, 150, 186); g.stroke(); break;
        case 'sad': g.beginPath(); g.arc(128, 206, 24, Math.PI * 1.2, Math.PI * 1.8); g.stroke(); break;
        case 'surprised': g.fillStyle = ink; g.beginPath(); g.ellipse(128, 188, 13, 17, 0, 0, TAU); g.fill(); break;
        case 'determined': case 'angry': g.beginPath(); g.moveTo(106, 188); g.lineTo(150, 184); g.stroke(); break;
        case 'grin': case 'happy': case 'bliss':
          g.fillStyle = '#5a1f1f'; g.beginPath(); g.moveTo(96, 172); g.quadraticCurveTo(128, 222, 160, 172); g.closePath(); g.fill();
          g.fillStyle = '#ffffff'; g.fillRect(104, 172, 48, 9); break;
        default: g.beginPath(); g.arc(128, 160, 34, Math.PI * 0.2, Math.PI * 0.8); g.stroke();
      }
    };
    mouth();
    if (L.moustache) {
      g.fillStyle = mixHex(L.hairColor ?? '#3b2416', '#000000', 0.1);
      g.beginPath(); g.ellipse(110, 160, 22, 9, 0.15, 0, TAU); g.ellipse(146, 160, 22, 9, -0.15, 0, TAU); g.fill();
    }
    if (L.glasses) {
      g.strokeStyle = '#2a2a2a'; g.lineWidth = 6;
      for (const x of [exL, exR]) { g.beginPath(); g.arc(x, ey, 28, 0, TAU); g.stroke(); }
      g.beginPath(); g.moveTo(exL + 28, ey); g.lineTo(exR - 28, ey); g.stroke();
    }
  });
  const m = new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
  FACES.set(key, m);
  return m;
}

function addHair(neck, L) {
  const style = L.hair;
  if (!style || style === 'bald') return;
  const hm = mat(L.hairColor, { rough: 0.7 });
  const top = 0.66;
  if (style === 'cap') {
    const cm = mat(L.capColor ?? mixHex(L.shirt === '#ffffff' ? '#c0392b' : L.shirt, '#000000', 0.2), { rough: 0.6 });
    mesh(neck, rbox(1.42, 0.5, 1.34, 0.2), cm, [0, top + 0.5, -0.02]);
    mesh(neck, box(1.2, 0.08, 0.6), cm, [0, top + 0.3, 0.86]);
    return;
  }
  mesh(neck, rbox(1.42, 0.46, 1.36, 0.2), hm, [0, top + 0.5, -0.03]);
  mesh(neck, rbox(1.42, 0.85, 0.34, 0.12), hm, [0, top + 0.12, -0.52]);
  if (style === 'messy' || style === 'spiky') {
    const r = rng(7);
    for (let i = 0; i < 5; i++) {
      const g = style === 'spiky' ? new THREE.ConeGeometry(0.2, 0.55, 4) : box(0.36, 0.3, 0.36);
      mesh(neck, g, hm, [-0.5 + i * 0.25, top + 0.78 + r() * 0.08, 0.15 - r() * 0.5], [0.3 * (r() - 0.5), r(), 0.4 * (r() - 0.5)]);
    }
    mesh(neck, box(1.0, 0.22, 0.2), hm, [0.12, top + 0.3, 0.6], [0, 0, -0.18]);
  }
  if (style === 'short') mesh(neck, box(1.1, 0.16, 0.16), hm, [0, top + 0.32, 0.6]);
  if (style === 'bun') mesh(neck, sphere(0.36), hm, [0, top + 0.72, -0.5]);
  if (style === 'long') {
    mesh(neck, rbox(1.46, 1.9, 0.42, 0.14), hm, [0, top - 0.35, -0.5]);
    for (const s of [-1, 1]) mesh(neck, rbox(0.22, 1.3, 0.9, 0.08), hm, [s * 0.72, top - 0.05, -0.1]);
  }
}

// Things a character can hold in the right hand.
export function makeProp(kind) {
  const g = new THREE.Group();
  switch (kind) {
    case 'clipboard':
      mesh(g, box(0.9, 1.25, 0.06), mat('#8a5a32'), [0, 0, 0]);
      mesh(g, box(0.78, 1.0, 0.02), mat('#fafafa'), [0, -0.06, 0.04]);
      for (let i = 0; i < 5; i++) mesh(g, box(0.6, 0.04, 0.01), mat('#7a8aa8'), [0, 0.25 - i * 0.16, 0.055]);
      mesh(g, box(0.36, 0.14, 0.1), mat('#b8b8b8', { metal: 0.6, rough: 0.3 }), [0, 0.6, 0.04]);
      break;
    case 'leaf': {
      const s = new THREE.Shape();
      s.moveTo(0, -0.42); s.quadraticCurveTo(0.34, -0.05, 0, 0.42); s.quadraticCurveTo(-0.34, -0.05, 0, -0.42);
      const m = new THREE.MeshStandardMaterial({ color: '#3fbf3a', roughness: 0.5, side: THREE.DoubleSide, emissive: '#1f6f12', emissiveIntensity: 0.35 });
      mesh(g, new THREE.ShapeGeometry(s, 12), m, [0, 0, 0]);
      mesh(g, box(0.025, 0.8, 0.02), mat('#2a8a26'), [0, -0.02, 0.012]);
      mesh(g, box(0.03, 0.22, 0.03), mat('#2a8a26'), [0, -0.52, 0]);
      break;
    }
    case 'tray':
      mesh(g, box(1.4, 0.08, 1.0), mat('#d35400'), [0, 0, 0]);
      mesh(g, cyl(0.28, 0.24, 0.2), mat('#f5e6c8'), [-0.3, 0.12, 0]);
      mesh(g, box(0.4, 0.14, 0.3), mat('#a0522d'), [0.32, 0.1, 0.1]);
      break;
    case 'bowl':
      mesh(g, cyl(0.5, 0.32, 0.36), mat('#f4f4f4'), [0, 0, 0]);
      mesh(g, cyl(0.44, 0.44, 0.04), mat('#c8a06a'), [0, 0.16, 0]);
      break;
    case 'pencil':
      mesh(g, cyl(0.05, 0.05, 0.8, 6), mat('#f1c40f'), [0, 0, 0]);
      break;
    case 'key':
      mesh(g, new THREE.TorusGeometry(0.16, 0.05, 8, 16), mat('#f4c430', { metal: 0.8, rough: 0.25 }), [0, 0.3, 0]);
      mesh(g, box(0.07, 0.55, 0.05), mat('#f4c430', { metal: 0.8, rough: 0.25 }), [0, -0.1, 0]);
      break;
    case 'flashlight':
      mesh(g, cyl(0.12, 0.12, 0.8, 12), mat('#333333', { metal: 0.4 }), [0, 0, 0], [Math.PI / 2, 0, 0]);
      mesh(g, cyl(0.17, 0.12, 0.2, 12), glow('#fff4c2', 2), [0, 0, 0.45], [Math.PI / 2, 0, 0]);
      { const l = new THREE.PointLight('#ffe9b0', 7, 16, 1.6); l.position.set(0, 0.6, 1.6); g.add(l); }
      break;
    default: break;
  }
  return g;
}

export function makeActor(look = {}) {
  const L = { skin: '#F1C27D', hair: 'short', hairColor: '#3B2416', shirt: '#2F80ED', pants: '#2E3A59', shoes: '#eeeeee', logo: null, logoColor: '#ffffff', ...look };
  const root = new THREE.Group(); root.rotation.order = 'YXZ';
  const hips = new THREE.Group(); hips.position.y = 1.9; root.add(hips);
  const shirtM = mat(L.shirt, { rough: 0.65 });
  const frontM = L.logo ? new THREE.MeshStandardMaterial({ map: shirtTex(L), roughness: 0.65 }) : shirtM;
  mesh(hips, box(2, 1.9, 1), [shirtM, shirtM, shirtM, shirtM, frontM, shirtM], [0, 0.95, 0]);
  const neck = new THREE.Group(); neck.position.y = 1.9; hips.add(neck);
  const skinM = mat(L.skin, { rough: 0.5 });
  mesh(neck, rbox(1.3, 1.25, 1.2, 0.3, 4), skinM, [0, 0.66, 0]);
  const face = new THREE.Mesh(plane(1.1, 1.05), faceMat(L, L.face ?? 'smile'));
  face.position.set(0, 0.66, 0.606);
  neck.add(face);
  addHair(neck, L);
  if (L.helmet) {
    const hm = new THREE.MeshStandardMaterial({ color: '#dff3ff', transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.1, depthWrite: false });
    const bubble = new THREE.Mesh(new THREE.SphereGeometry(1.25, 32, 20), hm); bubble.position.set(0, 0.7, 0); neck.add(bubble);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.14, 10, 28), mat('#d9d9d9', { metal: 0.4, rough: 0.4 })); ring.rotation.x = Math.PI / 2; ring.position.y = -0.2; neck.add(ring);
  }
  const arm = (side) => {
    const sh = new THREE.Group(); sh.position.set(side * 1.475, 1.78, 0); hips.add(sh);
    mesh(sh, box(0.95, 0.72, 0.95), shirtM, [0, -0.24, 0]);
    mesh(sh, box(0.9, 1.18, 0.9), skinM, [0, -1.19, 0]);
    const hand = new THREE.Group(); hand.position.set(0, -1.85, 0.1); sh.add(hand);
    return { sh, hand };
  };
  const R = arm(-1), Lf = arm(1); // the character's right arm is on -x (it faces +z)
  const leg = (side) => {
    const hp = new THREE.Group(); hp.position.set(side * 0.5, 1.9, 0); root.add(hp);
    mesh(hp, box(0.98, 1.6, 0.98), mat(L.pants, { rough: 0.75 }), [0, -0.8, 0]);
    mesh(hp, box(1.0, 0.32, 1.14), mat(L.shoes, { rough: 0.5 }), [0, -1.74, 0.07]);
    return hp;
  };
  const a = {
    root, hips, neck, face, L, armR: R.sh, armL: Lf.sh, handR: R.hand, handL: Lf.hand, legR: leg(-1), legL: leg(1),
    held: {}, expr: null,
    setExpr(e) { if (e !== this.expr) { this.expr = e; this.face.material = faceMat(L, e); } },
    setHeld(kind, hand = 'R') {
      for (const [k, p] of Object.entries(this.held)) p.visible = k === `${hand}:${kind}`;
      if (!kind) return;
      const key = `${hand}:${kind}`;
      if (!this.held[key]) {
        const p = makeProp(kind);
        const h = hand === 'R' ? this.handR : this.handL;
        // props sit in the palm, facing forward
        if (kind === 'clipboard') { p.position.set(0, 0.25, 0.45); p.rotation.set(-Math.PI / 2 + 0.25, 0, 0); }
        else if (kind === 'leaf') { p.position.set(0, 0.1, 0.55); p.rotation.set(1.2, 0, 0.3); p.scale.setScalar(1.15); }
        else if (kind === 'bowl' || kind === 'tray') { p.position.set(0, 0.1, 0.5); p.rotation.set(Math.PI / 2, 0, 0); }
        else p.position.set(0, 0, 0.35);
        h.add(p);
        this.held[key] = p;
      }
      this.held[key].visible = true;
    },
  };
  a.setExpr(L.face ?? 'smile');
  return a;
}

// Poses, all driven by time t (seconds), so any frame can be rendered on its own.
export function poseActor(a, anim, t, spec = {}) {
  a.hips.position.set(0, 1.9, 0);
  a.hips.rotation.set(0, 0, 0);
  a.neck.rotation.set(0, 0, 0);
  for (const p of [a.armL, a.armR, a.legL, a.legR]) p.rotation.set(0, 0, 0);
  const T = t * (spec.speed ?? 1);
  const br = Math.sin(T * 2.2) * 0.025;
  const relaxed = () => { a.armL.rotation.z = 0.05 + br; a.armR.rotation.z = -0.05 - br; a.hips.position.y += br; };
  const look = () => {
    if (spec.headYaw != null) a.neck.rotation.y = spec.headYaw * Math.PI / 180;
    if (spec.headPitch != null) a.neck.rotation.x = spec.headPitch * Math.PI / 180;
  };
  const sitBase = (seat = spec.seat ?? 1.6) => {
    a.root.position.y += seat - 1.9;
    a.legL.rotation.x = a.legR.rotation.x = -Math.PI / 2;
  };
  switch (anim) {
    case 'walk': case 'run': case 'climb': {
      const run = anim === 'run', f = run ? 12 : 7.5, s = Math.sin(T * f);
      const A = run ? 0.95 : 0.6;
      a.legL.rotation.x = A * s; a.legR.rotation.x = -A * s;
      a.armL.rotation.x = -A * 0.85 * s; a.armR.rotation.x = A * 0.85 * s;
      a.hips.position.y += Math.abs(Math.cos(T * f)) * (run ? 0.16 : 0.08);
      a.hips.rotation.x = run ? 0.18 : anim === 'climb' ? 0.12 : 0;
      a.hips.rotation.y = Math.sin(T * f) * 0.05;
      a.neck.rotation.y = spec.lookAround ? Math.sin(T * 0.9) * 0.6 : 0;
      break;
    }
    case 'sit': sitBase(); relaxed(); a.armL.rotation.x = a.armR.rotation.x = -0.35; a.neck.rotation.y = Math.sin(T * 0.6) * 0.15; break;
    case 'sitEat': {
      sitBase();
      const c = Math.max(0, Math.sin(T * 1.6));
      a.armR.rotation.x = -0.45 - c * 1.2; a.armR.rotation.z = 0.25 * c; a.armL.rotation.x = -0.45;
      a.neck.rotation.x = 0.12 - c * 0.12;
      break;
    }
    case 'sitTalk': sitBase(); a.armL.rotation.x = -0.4; a.armR.rotation.x = -0.6 - 0.25 * Math.max(0, Math.sin(T * 3)); a.neck.rotation.x = Math.sin(T * 5) * 0.06; a.neck.rotation.y = 0.3 * Math.sin(T * 0.7); break;
    case 'sitShrug': {
      sitBase();
      const p = smooth(clamp((T - (spec.cue ?? 0.2)) / 0.35)) * (1 - smooth(clamp((T - (spec.cue ?? 0.2) - 1.3) / 0.4)));
      a.armL.rotation.x = a.armR.rotation.x = -0.35 - 0.5 * p;
      a.armL.rotation.z = 0.7 * p; a.armR.rotation.z = -0.7 * p;
      a.hips.position.y += 0.08 * p; a.neck.rotation.z = 0.2 * p;
      break;
    }
    case 'sitCatch': { sitBase(); const p = smooth(clamp(T / 0.5)); a.armL.rotation.x = -0.4; a.armR.rotation.x = -0.4 - 0.85 * p; a.armR.rotation.z = 0.25 * p; a.neck.rotation.x = -0.4 + 0.75 * p; break; }
    case 'sitHold': sitBase(); a.armR.rotation.x = -1.25; a.armR.rotation.z = 0.25; a.armL.rotation.x = -0.4; a.neck.rotation.x = 0.35; break;
    case 'sitSad': sitBase(spec.seat ?? 0.55); a.legL.rotation.x = a.legR.rotation.x = -1.15; a.armL.rotation.x = a.armR.rotation.x = -1.0; a.armL.rotation.z = -0.25; a.armR.rotation.z = 0.25; a.neck.rotation.x = 0.35 + br; break;
    case 'talk': relaxed(); a.neck.rotation.x = Math.sin(T * 5) * 0.06; a.armR.rotation.x = -0.45 - 0.2 * Math.max(0, Math.sin(T * 2.5)); a.armR.rotation.z = -0.15; break;
    case 'shrug': {
      const p = smooth(clamp((T - (spec.cue ?? 0.2)) / 0.35));
      a.armL.rotation.x = a.armR.rotation.x = -0.5 * p; a.armL.rotation.z = 0.75 * p; a.armR.rotation.z = -0.75 * p;
      a.hips.position.y += 0.1 * p; a.neck.rotation.z = 0.2 * p;
      break;
    }
    case 'hold': relaxed(); a.armR.rotation.x = -1.2; a.armR.rotation.z = 0.2; a.neck.rotation.x = 0.4; break;
    case 'catch': { const p = smooth(clamp(T / 0.5)); relaxed(); a.armR.rotation.x = -1.2 * p; a.armR.rotation.z = 0.2 * p; a.neck.rotation.x = -0.35 + 0.75 * p; break; }
    case 'clipboard':
      relaxed();
      a.armL.rotation.x = -1.25; a.armL.rotation.z = -0.45;
      a.armR.rotation.x = -1.0 + 0.07 * Math.sin(T * 11); a.armR.rotation.z = 0.35;
      a.neck.rotation.x = 0.35; a.neck.rotation.y = 0.15 * Math.sin(T * 0.8);
      break;
    case 'point': relaxed(); a.armR.rotation.x = -1.55; a.armR.rotation.z = -0.1 + 0.05 * Math.sin(T * 3); a.neck.rotation.y = spec.headYaw != null ? 0 : -0.3; break;
    case 'lookUp': relaxed(); a.neck.rotation.x = -0.5; break;
    case 'knock': {
      relaxed();
      const on = Math.sin(T * 1.4) > -0.3 ? 1 : 0;
      a.armR.rotation.x = -1.7 + 0.28 * on * Math.max(0, Math.sin(T * 10));
      a.armR.rotation.z = 0.15;
      a.neck.rotation.x = -0.05;
      break;
    }
    case 'wheel': {
      const s = Math.sin(T * 4);
      a.armL.rotation.x = -2.0 + 0.16 * s; a.armR.rotation.x = -2.0 - 0.16 * s;
      a.armL.rotation.z = -0.25; a.armR.rotation.z = 0.25;
      a.hips.rotation.x = 0.1; a.hips.rotation.z = 0.04 * s;
      break;
    }
    case 'breathe': {
      const p = smooth(clamp(T / 0.8));
      a.armL.rotation.z = 1.15 * p + br; a.armR.rotation.z = -1.15 * p - br;
      a.neck.rotation.x = -0.35 * p; a.hips.position.y += 0.06 * Math.sin(T * 1.5) * p;
      break;
    }
    case 'wave': relaxed(); a.armR.rotation.z = -2.6 + 0.3 * Math.sin(T * 8); break;
    case 'cheer': a.armL.rotation.z = 2.7 + 0.2 * Math.sin(T * 9); a.armR.rotation.z = -2.7 - 0.2 * Math.sin(T * 9); a.hips.position.y += Math.abs(Math.sin(T * 6)) * 0.3; break;
    case 'lean': relaxed(); a.hips.rotation.z = 0.06; a.armL.rotation.z = 0.15; break;
    case 'sneeze': {
      const cue = spec.cue ?? 1.0, w = smooth(clamp((T - (cue - 0.9)) / 0.85)), after = T - cue;
      const snap = after < 0 ? 0 : Math.exp(-after * 5) * (1 - Math.exp(-after * 40));
      relaxed();
      a.neck.rotation.x = -0.45 * w * (after < 0 ? 1 : Math.exp(-after * 9)) + 0.55 * snap;
      a.hips.rotation.x = -0.12 * w * (after < 0 ? 1 : 0) + 0.3 * snap;
      a.hips.position.y += 0.15 * w * (after < 0 ? 1 : 0) - 0.12 * snap;
      a.armL.rotation.x = a.armR.rotation.x = -0.25 * w * (after < 0 ? 1 : 0) - 0.9 * snap;
      a.armL.rotation.z = 0.25 * w * (after < 0 ? 1 : 0) + 0.05; a.armR.rotation.z = -0.25 * w * (after < 0 ? 1 : 0) - 0.05;
      a.armR.rotation.x -= after > 0 && after < 0.9 ? 0.9 * Math.exp(-after * 3) : 0;
      break;
    }
    case 'lie': // on the back, as in bed (the feet at 'at', the head towards -z of the facing)
      a.root.rotation.x = -Math.PI / 2;
      a.armL.rotation.z = 0.08; a.armR.rotation.z = -0.08;
      a.hips.position.y += 0.02 * Math.sin(T * 1.4);
      a.neck.rotation.x = -0.15 + (spec.headPitch != null ? 0 : 0);
      break;
    case 'hide': { // crouched small, arms around the knees
      a.root.position.y -= 1.0;
      a.legL.rotation.x = a.legR.rotation.x = -1.2;
      a.hips.position.y -= 0.0; a.hips.rotation.x = 0.5;
      a.armL.rotation.x = a.armR.rotation.x = -1.1; a.armL.rotation.z = -0.3; a.armR.rotation.z = 0.3;
      a.neck.rotation.x = 0.2 + 0.03 * Math.sin(T * 6);
      break;
    }
    default: relaxed(); a.neck.rotation.y = Math.sin(T * 0.7) * 0.12;
  }
  look();
}
