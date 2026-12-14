// The giants: huge, detailed, uncanny creatures that tower over the small blocky townsfolk.
// Built from code (no downloaded models): a sculpted head (a sphere pushed into eye sockets,
// brow, cheekbones, nose and a mouth), big glossy eyes that follow the camera, a jointed bony
// body with long fingers, and a few outfits. Built 10 units tall, then scaled to look.height.
import * as THREE from 'three';
import { clamp, lerp, smooth, rng } from './kit.js';

const G = (u, s) => Math.exp(-(u * u) / (s * s));
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const norm3 = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const hex = (c) => `#${new THREE.Color(c).getHexString()}`;
const rgba = (c, a) => { const h = new THREE.Color(c).getHexString(); return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`; };
const shade = (c, dl, ds = 0, dh = 0) => hex(new THREE.Color(c).offsetHSL(dh, ds, dl));

// ---------- skin: mottled colour plus cracks, and a matching bump map ----------
function skinMaps(L, seed) {
  const r = rng(seed), S = 1024;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const cm = mk(), cb = mk(), g = cm.getContext('2d'), b = cb.getContext('2d');
  g.fillStyle = L.skin; g.fillRect(0, 0, S, S);
  b.fillStyle = '#7f7f7f'; b.fillRect(0, 0, S, S);
  for (let i = 0; i < 1100; i++) {
    const x = r() * S, y = r() * S, rad = 8 + r() * 70, c = shade(L.skin, (r() - 0.5) * 0.14, (r() - 0.5) * 0.08, (r() - 0.5) * 0.03);
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, rgba(c, 0.35)); gr.addColorStop(1, rgba(c, 0));
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    const v = Math.round(110 + r() * 40);
    const gb = b.createRadialGradient(x, y, 0, x, y, rad);
    gb.addColorStop(0, `rgba(${v},${v},${v},0.25)`); gb.addColorStop(1, `rgba(${v},${v},${v},0)`);
    b.fillStyle = gb; b.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // pores and spots
  for (let i = 0; i < 9000; i++) {
    const x = r() * S, y = r() * S, s = 1 + r() * 2.2;
    g.fillStyle = rgba(shade(L.skin, -0.12 - r() * 0.1), 0.25); g.fillRect(x, y, s, s);
    b.fillStyle = 'rgba(40,40,40,0.35)'; b.fillRect(x, y, s, s);
  }
  // cracks: wandering dark lines (more of them on stone-like giants)
  const n = Math.round(30 * (L.cracks ?? 1));
  for (let i = 0; i < n; i++) {
    let x = r() * S, y = r() * S, a = r() * Math.PI * 2;
    const len = 30 + r() * 110, w = 1 + r() * 2.5;
    g.strokeStyle = rgba(shade(L.skin, -0.3), 0.55); b.strokeStyle = 'rgba(0,0,0,0.85)';
    g.lineWidth = w; b.lineWidth = w + 1;
    g.beginPath(); b.beginPath(); g.moveTo(x, y); b.moveTo(x, y);
    for (let k = 0; k < len / 6; k++) {
      a += (r() - 0.5) * 1.1; x += Math.cos(a) * 6; y += Math.sin(a) * 6;
      g.lineTo(x, y); b.lineTo(x, y);
      if (r() < 0.08) { // a small branch
        const bx = x + Math.cos(a + 1.2) * 14, by = y + Math.sin(a + 1.2) * 14;
        g.moveTo(x, y); g.lineTo(bx, by); g.moveTo(x, y); b.moveTo(x, y); b.lineTo(bx, by); b.moveTo(x, y);
      }
    }
    g.stroke(); b.stroke();
  }
  const map = new THREE.CanvasTexture(cm); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const bump = new THREE.CanvasTexture(cb); bump.anisotropy = 8;
  for (const t of [map, bump]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return { map, bump };
}

function eyeMap(L) {
  const W = 512, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  // the white, a little yellow and veined towards the back
  const gr = g.createRadialGradient(W * 0.25, H * 0.5, 10, W * 0.25, H * 0.5, W * 0.5);
  gr.addColorStop(0, L.eyeWhite ?? '#f4f1e8'); gr.addColorStop(0.6, '#e9dccb'); gr.addColorStop(1, '#c9a99a');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const r = rng(77);
  g.strokeStyle = 'rgba(170,40,40,0.35)'; g.lineWidth = 1.2;
  for (let i = 0; i < 26; i++) {
    let x = W * (0.25 + (r() < 0.5 ? -1 : 1) * (0.18 + r() * 0.2)), y = H * (0.2 + r() * 0.6);
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 8; k++) { x += (W * 0.25 - x) * 0.08 + (r() - 0.5) * 8; y += (r() - 0.5) * 8; g.lineTo(x, y); }
    g.stroke();
  }
  // iris and pupil at u = 0.25 (the +z side of a three.js sphere)
  const cx = W * 0.25, cy = H * 0.5, ri = (L.irisSize ?? 0.42) * H / Math.PI, rp = (L.pupilSize ?? 0.17) * H / Math.PI;
  const ig = g.createRadialGradient(cx, cy, rp * 0.6, cx, cy, ri);
  ig.addColorStop(0, shade(L.eyes ?? '#7a8a6a', 0.12)); ig.addColorStop(0.75, L.eyes ?? '#7a8a6a'); ig.addColorStop(1, shade(L.eyes ?? '#7a8a6a', -0.25));
  g.fillStyle = ig; g.beginPath(); g.arc(cx, cy, ri, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1;
  for (let i = 0; i < 60; i++) { const a = (i / 60) * Math.PI * 2; g.beginPath(); g.moveTo(cx + Math.cos(a) * rp, cy + Math.sin(a) * rp); g.lineTo(cx + Math.cos(a) * ri * 0.95, cy + Math.sin(a) * ri * 0.95); g.stroke(); }
  g.fillStyle = '#0a0a0a'; g.beginPath(); g.arc(cx, cy, rp, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, ri, 0, Math.PI * 2); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// ---------- the head: a sculpted sphere ----------
const MOUTHS = {
  grin: { y: -0.43, k: 0.75, w: 0.58, r: 0.05, teeth: true },
  smile: { y: -0.43, k: 0.55, w: 0.42, r: 0.028, teeth: false },
  flat: { y: -0.45, k: 0.0, w: 0.34, r: 0.025, teeth: false },
  frown: { y: -0.47, k: -0.6, w: 0.36, r: 0.03, teeth: false },
  gape: { y: -0.46, k: 0.15, w: 0.4, r: 0.09, teeth: true },
};

function makeHead(L, skinM) {
  const M = MOUTHS[L.mouth] ?? MOUTHS.grin;
  const eyeY = 0.13, eyeX = L.eyeSpread ?? 0.35;
  const eyeDir = (s) => norm3([s * eyeX, eyeY, 0.92]);
  const browDir = (s) => norm3([s * eyeX * 0.95, eyeY + 0.2, 0.9]);
  const cheekDir = (s) => norm3([s * 0.62, -0.16, 0.74]);
  const mouthYAt = (x) => M.y + M.k * x * x;
  const sx = 0.9 * (L.headWidth ?? 1), sy = 1.22, sz = 0.98;
  const radius = (d) => {
    const [x, y, z] = d;
    let rr = 1;
    for (const s of [-1, 1]) {
      rr -= 0.17 * G(dist3(d, eyeDir(s)), 0.2);
      rr += 0.09 * G(dist3(d, browDir(s)), 0.13);
      rr += 0.06 * G(dist3(d, cheekDir(s)), 0.17);
      rr -= 0.07 * (L.gaunt ?? 1) * G(dist3(d, norm3([s * 0.5, -0.32, 0.8])), 0.17); // hollow cheeks
      rr -= 0.05 * G(dist3(d, norm3([s * 0.9, 0.25, 0.2])), 0.3); // temples
    }
    if (z > 0) {
      const nose = G(x / 0.07, 1) * G((y + 0.08) / 0.17, 1) * Math.pow(z, 6);
      rr += 0.1 * nose * (L.nose ?? 1) + 0.045 * (L.nose ?? 1) * G(x / 0.1, 1) * G((y + 0.2) / 0.06, 1) * Math.pow(z, 6); // ridge and tip
      const edge = smooth(clamp((M.w + 0.06 - Math.abs(x)) / 0.12));
      rr -= 0.045 * G((y - mouthYAt(x)) / 0.05, 1) * edge * Math.pow(z, 3);
      rr += 0.03 * G((y - mouthYAt(x) + 0.09) / 0.05, 1) * edge * Math.pow(z, 3); // lower lip
    }
    return rr;
  };
  const surf = (d) => {
    const rr = radius(d);
    let [x, y, z] = d;
    const jaw = clamp((-y - 0.05) / 0.9);
    x *= 1 - 0.32 * jaw;               // narrow chin
    z += 0.08 * jaw * Math.max(0, z);  // chin forward
    y -= 0.06 * jaw;
    return new THREE.Vector3(x * rr * sx, y * rr * sy, z * rr * sz);
  };
  const geo = new THREE.SphereGeometry(1, 128, 96);
  const pos = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const p = surf([v.x, v.y, v.z]);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  geo.computeVertexNormals();
  const head = new THREE.Group();
  const skull = new THREE.Mesh(geo, skinM);
  skull.castShadow = skull.receiveShadow = true;
  head.add(skull);

  // ears
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), skinM);
    e.scale.set(0.35, 1, 0.7); e.position.set(s * 0.86 * sx, 0.02, -0.05); e.rotation.y = s * 0.3;
    e.castShadow = true; head.add(e);
  }

  // eyes: glossy balls with an eyelid each
  const eyeR = 0.2 * (L.eyeSize ?? 1);
  const eyeM = new THREE.MeshStandardMaterial({ map: eyeMap(L), roughness: 0.12, metalness: 0 });
  if (L.glow) { eyeM.emissive = new THREE.Color(L.glow); eyeM.emissiveMap = eyeM.map; eyeM.emissiveIntensity = 1.4; }
  const lidM = skinM;
  const eyes = [];
  for (const s of [-1, 1]) {
    const d = eyeDir(s), sp = surf(d);
    const holder = new THREE.Group();
    holder.position.copy(sp).add(new THREE.Vector3(...d).multiplyScalar(-eyeR * 0.45));
    head.add(holder);
    const ball = new THREE.Group(); holder.add(ball);
    const m = new THREE.Mesh(new THREE.SphereGeometry(eyeR, 48, 32), eyeM);
    ball.add(m);
    const lid = new THREE.Mesh(new THREE.SphereGeometry(eyeR * 1.08, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.5), lidM);
    lid.castShadow = true;
    const lidPivot = new THREE.Group(); lidPivot.add(lid); holder.add(lidPivot);
    const lidLo = new THREE.Mesh(new THREE.SphereGeometry(eyeR * 1.06, 40, 20, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5), lidM);
    const loPivot = new THREE.Group(); loPivot.add(lidLo); holder.add(loPivot);
    eyes.push({ holder, ball, lidPivot, loPivot });
  }

  // mouth: a dark gap along the groove, with teeth
  const mouth = new THREE.Group(); head.add(mouth);
  const pts = [], N = 24;
  for (let i = 0; i <= N; i++) {
    const x = -M.w + (2 * M.w * i) / N, y = mouthYAt(x);
    pts.push(surf(norm3([x, y, Math.sqrt(Math.max(0.05, 1 - x * x - y * y))])));
  }
  const cen = pts[N / 2].clone();
  mouth.position.copy(cen);
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => p.clone().sub(cen)));
  const gap = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, M.r, 10), new THREE.MeshStandardMaterial({ color: '#1a0707', roughness: 0.9 }));
  const gapG = new THREE.Group(); gapG.add(gap); mouth.add(gapG);
  const teethTop = new THREE.Group(), teethBot = new THREE.Group();
  mouth.add(teethTop, teethBot);
  if (M.teeth && L.teeth !== false) {
    const toothM = new THREE.MeshStandardMaterial({ color: L.teethColor ?? '#e8dcc0', roughness: 0.35 });
    const nT = Math.round(M.w * 30);
    for (let i = 0; i < nT; i++) {
      const u = (i + 0.5) / nT, p = curve.getPointAt(u), tg = curve.getTangentAt(u), nrm = p.clone().add(cen).normalize();
      const fade = Math.sin(Math.PI * u);
      const tw = (2 * M.w / nT) * 0.82, th = (0.05 + 0.035 * fade) * (M.r / 0.05);
      for (const [grp, sgn] of [[teethTop, 1], [teethBot, -1]]) {
        const t = new THREE.Mesh(new THREE.BoxGeometry(tw, th, 0.05), toothM);
        t.position.copy(p).addScaledVector(nrm, M.r * 0.72).add(new THREE.Vector3(0, sgn * (M.r - th * 0.5), 0));
        t.rotation.z = Math.atan2(tg.y, tg.x);
        t.rotation.y = Math.atan2(p.x, 0.8) * 0.9;
        grp.add(t);
      }
    }
  }
  // wisps of hair, or none
  if (L.hair === 'wisps' || L.hair === 'long') {
    const hairM = new THREE.MeshStandardMaterial({ color: L.hairColor ?? '#8c8a84', roughness: 0.9 });
    const r = rng(31), n = L.hair === 'long' ? 70 : 26, len = L.hair === 'long' ? 1.9 : 0.9;
    for (let i = 0; i < n; i++) {
      const a = (r() - 0.5) * 3.6 + Math.PI, el = 0.35 + r() * 0.55;
      const d = norm3([Math.sin(a) * Math.cos(el), Math.sin(el), Math.cos(a) * Math.cos(el)]);
      const p0 = surf(d);
      const c = new THREE.CatmullRomCurve3([p0, p0.clone().add(new THREE.Vector3(d[0] * 0.15, -len * 0.3, d[2] * 0.15)), p0.clone().add(new THREE.Vector3(d[0] * 0.2 + (r() - 0.5) * 0.2, -len * (0.8 + r() * 0.4), d[2] * 0.2))]);
      const m = new THREE.Mesh(new THREE.TubeGeometry(c, 12, 0.025 + r() * 0.02, 5), hairM);
      m.castShadow = true; head.add(m);
    }
  }
  const top = surf([0, 1, 0]).y;
  return { head, eyes, mouth, gapG, teethBot, teethTop, top, chin: surf(norm3([0, -1, 0.35])).y, faceZ: surf([0, 0, 1]).z, M };
}

// ---------- the body ----------
function limb(parent, r1, r2, len, m, knob = 1.25) {
  const prof = [[0, r1 * 0.98], [-0.18, r1 * 1.08], [-0.45, lerp(r1, r2, 0.45) * 1.04], [-0.8, r2 * 0.95], [-1, r2]].map(([y, r]) => new THREE.Vector2(r, y * len));
  const g = new THREE.Mesh(new THREE.LatheGeometry(prof, 18), m);
  g.castShadow = g.receiveShadow = true; parent.add(g);
  knob = 1 + (knob - 1) * 0.6;
  const k = new THREE.Mesh(new THREE.SphereGeometry(r1 * knob, 18, 12), m);
  k.castShadow = true; parent.add(k);
  return g;
}

function lathe(points, m, { zs = 0.62, seg = 36 } = {}) {
  const geo = new THREE.LatheGeometry(points.map(([y, r]) => new THREE.Vector2(r, y)), seg);
  geo.scale(1, 1, zs);
  const me = new THREE.Mesh(geo, m);
  me.castShadow = me.receiveShadow = true;
  return me;
}

function makeHand(wrist, m, side) {
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.13), m);
  palm.position.y = -0.22; palm.castShadow = true; wrist.add(palm);
  const fingers = [];
  const L1 = [0.3, 0.34, 0.32, 0.26], L2 = [0.26, 0.3, 0.28, 0.22];
  for (let i = 0; i < 4; i++) {
    const base = new THREE.Group(); base.position.set(side * (-0.12 + i * 0.08), -0.43, 0); wrist.add(base);
    limb(base, 0.038, 0.034, L1[i], m, 1.15);
    const mid = new THREE.Group(); mid.position.y = -L1[i]; base.add(mid);
    limb(mid, 0.033, 0.024, L2[i], m, 1.15);
    fingers.push({ base, mid });
  }
  const tb = new THREE.Group(); tb.position.set(side * -0.17, -0.18, 0.05); tb.rotation.z = side * -0.6; wrist.add(tb);
  limb(tb, 0.04, 0.03, 0.26, m, 1.1);
  const tm = new THREE.Group(); tm.position.y = -0.26; tb.add(tm);
  limb(tm, 0.03, 0.022, 0.2, m, 1.1);
  return { fingers, thumb: { base: tb, mid: tm } };
}

const BUILDS = {
  thin: { leg: 1.0, arm: 1.0, w: 1.0, limb: 1.0 },
  bony: { leg: 1.05, arm: 1.08, w: 0.85, limb: 0.8 },
  big: { leg: 0.9, arm: 0.95, w: 1.35, limb: 1.45 },
};

export function makeGiant(look = {}) {
  const L = { skin: '#b9b2a6', eyes: '#6f7f63', mouth: 'grin', build: 'thin', clothes: 'none', clothesColor: '#3b3530', hat: 'none', hatColor: '#1d1b1a', hair: 'none', height: 100, cracks: 1, ...look };
  const B = BUILDS[L.build] ?? BUILDS.thin;
  const { map, bump } = skinMaps(L, 101 + (L.seed ?? 0));
  const skinM = new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 2.2, roughness: 0.82 });
  const limbM = new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 2.2, roughness: 0.82 });
  limbM.map = map.clone(); limbM.map.repeat.set(2, 3); limbM.bumpMap = bump.clone(); limbM.bumpMap.repeat.set(2, 3);
  const clothM = new THREE.MeshStandardMaterial({ color: L.clothesColor, roughness: 0.92, bumpMap: bump, bumpScale: 0.8 });
  const dressed = L.clothes !== 'none';
  const sleeveM = dressed ? clothM : limbM;

  const root = new THREE.Group(); root.rotation.order = 'YXZ';
  const body = new THREE.Group(); root.add(body);   // the whole giant, 10 units tall
  const thigh = 2.25 * B.leg, shin = 2.15 * B.leg, footH = 0.22;
  const pelvis = new THREE.Group(); pelvis.position.y = thigh + shin + footH; body.add(pelvis);
  const w = B.w, lw = B.limb;
  // lower torso (pelvis to waist) and upper torso (waist to shoulders), bending at the waist
  pelvis.add(lathe([[-0.2, 0.0], [-0.15, 0.48 * w], [0.2, 0.62 * w], [0.6, 0.5 * w], [0.95, 0.4 * w], [1.05, 0.0]], limbM));
  const chest = new THREE.Group(); chest.position.y = 0.95; pelvis.add(chest);
  chest.add(lathe([[-0.1, 0.0], [0.0, 0.4 * w], [0.55, 0.56 * w], [1.05, 0.68 * w], [1.55, 0.78 * w], [1.85, 0.74 * w], [2.0, 0.42 * w], [2.08, 0.0]], limbM));
  if (L.build === 'bony' || (L.build === 'thin' && !dressed)) {
    // ribs showing through the skin
    for (let i = 0; i < 5; i++) {
      const yy = 0.6 + i * 0.2, cr = yy < 1.05 ? lerp(0.56, 0.68, (yy - 0.55) / 0.5) : lerp(0.68, 0.78, (yy - 1.05) / 0.5);
      const rib = new THREE.Mesh(new THREE.TorusGeometry(cr * w + 0.012, 0.035, 6, 30, Math.PI * 0.9), limbM);
      rib.rotation.set(Math.PI / 2 + 0.2, 0, Math.PI * 0.05);
      rib.scale.set(1, 0.62, 1); rib.position.set(0, yy, 0);
      chest.add(rib);
    }
  }
  const neck = new THREE.Group(); neck.position.y = 2.0; chest.add(neck);
  limb(neck, 0.2 * lw, 0.24 * lw, 0.01, limbM, 1); // a knob at the base
  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.17 * lw, 0.22 * lw, 0.55, 16), limbM);
  neckMesh.position.y = 0.27; neckMesh.castShadow = true; neck.add(neckMesh);
  const headPivot = new THREE.Group(); headPivot.position.y = 0.5; headPivot.rotation.order = 'YXZ'; neck.add(headPivot);
  const H = makeHead(L, skinM);
  const hs = 0.62;
  H.head.scale.setScalar(hs);
  H.head.position.y = -H.chin * hs * 0.82;
  headPivot.add(H.head);

  // hats
  const hatM = new THREE.MeshStandardMaterial({ color: L.hatColor, roughness: 0.7 });
  if (L.hat === 'tophat') {
    const h = new THREE.Group(); h.position.y = H.top * 0.93; h.rotation.set(-0.12, 0, 0.08); H.head.add(h);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.66, 1.3, 32), hatM); crown.position.y = 0.6; crown.castShadow = true; h.add(crown);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.06, 40), hatM); brim.castShadow = true; h.add(brim);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.665, 0.665, 0.18, 32), new THREE.MeshStandardMaterial({ color: L.bandColor ?? '#6b1d1d', roughness: 0.6 })); band.position.y = 0.12; h.add(band);
  } else if (L.hat === 'hood') {
    const hood = new THREE.Mesh(new THREE.SphereGeometry(1.12, 40, 24, Math.PI * 0.75, Math.PI * 1.5, 0, Math.PI * 0.62), new THREE.MeshStandardMaterial({ color: L.hatColor, roughness: 0.95, side: THREE.DoubleSide }));
    hood.scale.set(0.98, 1.22, 1.02); hood.position.y = 0.05; hood.castShadow = true; H.head.add(hood);
  } else if (L.hat === 'crown') {
    const gold = new THREE.MeshStandardMaterial({ color: '#c9a23a', roughness: 0.35, metalness: 0.8 });
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.62, 0.35, 8, 1, true), gold); c.position.y = H.top * 0.92; H.head.add(c);
    for (let i = 0; i < 8; i++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.35, 6), gold); const a = (i / 8) * Math.PI * 2; sp.position.set(Math.sin(a) * 0.6, H.top * 0.92 + 0.32, Math.cos(a) * 0.6); H.head.add(sp); }
  }

  // arms
  const arm = (s) => {
    const sh = new THREE.Group(); sh.position.set(s * 0.82 * w, 1.75, 0); chest.add(sh);
    const up = 2.05 * B.arm, fo = 1.95 * B.arm;
    limb(sh, 0.21 * lw, 0.15 * lw, up, sleeveM, 1.2);
    const el = new THREE.Group(); el.position.y = -up; sh.add(el);
    limb(el, 0.15 * lw, 0.11 * lw, fo, sleeveM, 1.35);
    const wr = new THREE.Group(); wr.position.y = -fo; el.add(wr);
    if (dressed) limb(wr, 0.1 * lw, 0.1 * lw, 0.02, limbM, 1);
    const hand = makeHand(wr, limbM, s);
    return { sh, el, wr, hand };
  };
  const armR = arm(-1), armL = arm(1); // like the townsfolk: right arm on -x, facing +z
  // legs
  const leg = (s) => {
    const hp = new THREE.Group(); hp.position.set(s * 0.36 * w, 0, 0); pelvis.add(hp);
    limb(hp, 0.24 * lw, 0.17 * lw, thigh, dressed && L.clothes !== 'rags' ? clothM : limbM, 1.0);
    const kn = new THREE.Group(); kn.position.y = -thigh; hp.add(kn);
    limb(kn, 0.17 * lw, 0.12 * lw, shin, L.clothes === 'coat' ? clothM : limbM, 1.4);
    const an = new THREE.Group(); an.position.y = -shin; kn.add(an);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.34 * lw, footH, 0.9), L.clothes === 'coat' ? new THREE.MeshStandardMaterial({ color: '#1c1a18', roughness: 0.6 }) : limbM);
    foot.position.set(0, -footH / 2, 0.28); foot.castShadow = true; an.add(foot);
    return { hp, kn, an };
  };
  const legR = leg(-1), legL = leg(1);

  // clothes on top of the body
  if (L.clothes === 'coat') {
    chest.add(lathe([[-0.15, 0.62 * w], [0.6, 0.66 * w], [1.2, 0.76 * w], [1.6, 0.86 * w], [1.86, 0.84 * w], [2.02, 0.5 * w], [2.1, 0.3 * w]], clothM));
    const skirt = lathe([[0.95, 0.5 * w], [0.4, 0.62 * w], [-0.4, 0.78 * w], [-1.4, 0.98 * w], [-2.2, 1.15 * w], [-2.25, 1.12 * w]], new THREE.MeshStandardMaterial({ color: L.clothesColor, roughness: 0.92, side: THREE.DoubleSide, bumpMap: bump, bumpScale: 0.8 }), { zs: 0.8 });
    pelvis.add(skirt);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.42 * w, 0.1, 8, 24), clothM); collar.rotation.x = Math.PI / 2; collar.position.y = 1.98; chest.add(collar);
  } else if (L.clothes === 'rags') {
    const r = rng(5);
    const tun = new THREE.LatheGeometry([[1.95, 0.5], [1.7, 0.82], [1.0, 0.74], [0.2, 0.66], [-0.6, 0.78], [-1.2, 0.9]].map(([y, rr]) => new THREE.Vector2(rr * w, y)), 40);
    tun.scale(1, 1, 0.68);
    const p = tun.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < -1.1) p.setY(i, p.getY(i) + (r() - 0.3) * 0.5);
    tun.computeVertexNormals();
    const m = new THREE.Mesh(tun, new THREE.MeshStandardMaterial({ color: L.clothesColor, roughness: 0.97, side: THREE.DoubleSide, bumpMap: bump, bumpScale: 1 }));
    m.position.y = 0.95; m.castShadow = true; pelvis.add(m);
  }
  if (L.scarf) {
    const sc = new THREE.Mesh(new THREE.TorusGeometry(0.32 * lw, 0.13, 10, 24), new THREE.MeshStandardMaterial({ color: L.scarf, roughness: 0.95 }));
    sc.rotation.x = Math.PI / 2; sc.position.y = 0.12; neck.add(sc);
  }

  const topY = pelvis.position.y + chest.position.y + neck.position.y + headPivot.position.y + H.head.position.y + H.top * hs;
  const k = L.height / topY;
  body.scale.setScalar(k);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  const g = {
    isGiant: true, root, body, pelvis, chest, neck, headPivot, head: H.head, H, L,
    armR, armL, legR, legL, scale: L.height / 100, k,
    legs: { thigh, shin, footH },
    mouthOpen: 0,
    setExpr(e) { this.expr = e; },
    setHeld() {},
    point(part) {
      root.updateMatrixWorld(true);
      const v = new THREE.Vector3();
      if (part === 'hand') armR.wr.localToWorld(v.set(0, -0.45, 0));
      else if (part === 'handL') armL.wr.localToWorld(v.set(0, -0.45, 0));
      else if (part === 'chest') chest.localToWorld(v.set(0, 1.2, 0.6));
      else if (part === 'feet') root.getWorldPosition(v);
      else if (part === 'eye') H.eyes[0].holder.localToWorld(v.set(0, 0, 0.2));
      else if (part === 'face') H.head.localToWorld(v.set(0, -0.05, H.faceZ + 0.05));
      else H.head.localToWorld(v.set(0, 0, 0)); // head
      return v;
    },
  };
  return g;
}

// ---------- poses, all driven by time ----------
const legExtent = (g, h, kn) => g.legs.thigh * Math.cos(h) + g.legs.shin * Math.cos(h + kn) + g.legs.footH;

export function poseGiant(g, anim, t, spec = {}) {
  const { pelvis, chest, neck, headPivot, armL, armR, legL, legR } = g;
  pelvis.rotation.set(0, 0, 0); chest.rotation.set(0, 0, 0); neck.rotation.set(0, 0, 0); headPivot.rotation.set(0, 0, 0);
  for (const a of [armL, armR]) { a.sh.rotation.set(0, 0, 0); a.el.rotation.set(0, 0, 0); a.wr.rotation.set(0, 0, 0); }
  for (const l of [legL, legR]) { l.hp.rotation.set(0, 0, 0); l.hp.rotation.z = 0; l.kn.rotation.set(0, 0, 0); l.an.rotation.set(0, 0, 0); }
  g.root.rotation.x = 0;
  const T = t * (spec.speed ?? 1);
  const br = Math.sin(T * 1.3);
  let hL = 0, kL = 0, hR = 0, kR = 0;
  const hang = (amt = 1) => { // arms hanging a little away from the body, fingers loose
    armL.sh.rotation.z = 0.1 * amt + 0.02 * br; armR.sh.rotation.z = -0.1 * amt - 0.02 * br;
    armL.el.rotation.x = armR.el.rotation.x = -0.15;
  };
  let curl = [0.35, 0.35], point = false;
  switch (anim) {
    case 'walk': case 'stomp': {
      const f = anim === 'stomp' ? 1.6 : 2.2, p = T * f, s = Math.sin(p);
      hL = 0.42 * s; hR = -0.42 * s;
      kL = 0.7 * Math.max(0, Math.sin(p - 1.2)); kR = 0.7 * Math.max(0, Math.sin(p - 1.2 + Math.PI));
      armL.sh.rotation.x = -0.32 * s; armR.sh.rotation.x = 0.32 * s;
      armL.sh.rotation.z = 0.12; armR.sh.rotation.z = -0.12;
      armL.el.rotation.x = armR.el.rotation.x = -0.35;
      chest.rotation.x = 0.12; chest.rotation.y = 0.08 * s; pelvis.rotation.y = -0.06 * s;
      neck.rotation.x = 0.1;
      break;
    }
    case 'freeze': { // stopped dead in the middle of a step
      hL = 0.38; hR = -0.3; kR = 0.45;
      armL.sh.rotation.x = -0.5; armR.sh.rotation.x = 0.25; armL.sh.rotation.z = 0.15; armR.sh.rotation.z = -0.15;
      armL.el.rotation.x = -0.5; chest.rotation.x = 0.15;
      curl = [0.7, 0.2];
      break;
    }
    case 'lean': case 'peek': { // bending down to look at something small
      const a = (spec.lean ?? (anim === 'peek' ? 70 : 40)) * Math.PI / 180;
      const crouch = anim === 'peek' ? 1 : 0.35;
      hL = hR = -0.9 * crouch; kL = kR = 1.5 * crouch;
      pelvis.rotation.x = 0.2 * crouch;
      chest.rotation.x = a + 0.03 * br;
      neck.rotation.x = -a * 0.55;
      headPivot.rotation.x = -a * 0.25;
      armR.sh.rotation.x = -0.9 - a * 0.4; armR.el.rotation.x = -0.4; armR.sh.rotation.z = -0.25;
      armL.sh.rotation.x = -0.5; armL.el.rotation.x = -0.6; armL.sh.rotation.z = 0.25;
      curl = [0.5, 0.5];
      break;
    }
    case 'reach': case 'tap': case 'grab': {
      const down = anim === 'grab' ? 0.55 : 0;
      chest.rotation.x = 0.25 + down;
      neck.rotation.x = -0.15;
      armR.sh.rotation.x = -1.45 + down * 0.6 + 0.03 * br; armR.sh.rotation.z = 0.15;
      armR.el.rotation.x = -0.2;
      armR.wr.rotation.x = anim === 'tap' ? -0.2 : 0.35;
      hang();
      armL.el.rotation.x = -0.3;
      hL = 0.05; hR = -0.15; kR = 0.1;
      if (anim === 'tap') { point = true; curl = [0.9, 0.9]; }
      else if (anim === 'grab') { const c = smooth(clamp((T - (spec.cue ?? 0.6)) / 0.5)); curl = [0.2 + 1.0 * c, 0.35]; }
      else curl = [0.25 + 0.08 * Math.sin(T * 2), 0.35];
      break;
    }
    case 'crouch': {
      hL = hR = -1.6; kL = kR = 2.4;
      chest.rotation.x = 0.45; neck.rotation.x = -0.35;
      armL.sh.rotation.x = armR.sh.rotation.x = -0.9; armL.el.rotation.x = armR.el.rotation.x = -0.9;
      armL.sh.rotation.z = 0.35; armR.sh.rotation.z = -0.35;
      curl = [0.9, 0.9];
      break;
    }
    case 'sit': {
      hL = hR = -2.4; kL = kR = 2.6;
      chest.rotation.x = 0.35 + 0.02 * br; neck.rotation.x = -0.15;
      armL.sh.rotation.x = armR.sh.rotation.x = -1.0; armL.el.rotation.x = armR.el.rotation.x = -0.6;
      armL.sh.rotation.z = 0.3; armR.sh.rotation.z = -0.3;
      curl = [0.8, 0.8];
      break;
    }
    case 'lie': case 'sleep': { // on its back, like a long hill
      g.root.rotation.x = -Math.PI / 2;
      hL = hR = 0; kL = kR = 0.06;
      legL.hp.rotation.z = 0.05; legR.hp.rotation.z = -0.05;
      armL.sh.rotation.z = 0.14; armR.sh.rotation.z = -0.14; armL.el.rotation.x = armR.el.rotation.x = -0.1;
      chest.rotation.x = -0.05 * (1 + br * 0.3);
      neck.rotation.x = -0.2;
      curl = [0.6, 0.6];
      break;
    }
    case 'laugh': {
      const s = Math.sin(T * 14);
      chest.rotation.x = -0.15 + 0.04 * s; neck.rotation.x = -0.25; headPivot.rotation.x = -0.15 + 0.05 * s;
      armL.sh.rotation.x = armR.sh.rotation.x = -0.4; armL.el.rotation.x = armR.el.rotation.x = -1.3;
      armL.sh.rotation.z = 0.35; armR.sh.rotation.z = -0.35;
      curl = [0.6, 0.6];
      g.mouthOpen = 0.6 + 0.4 * Math.abs(s);
      break;
    }
    case 'point': {
      hang(); armR.sh.rotation.x = -1.5; armR.sh.rotation.z = 0.1; armR.el.rotation.x = -0.05;
      point = true; curl = [0.9, 0.35];
      break;
    }
    case 'cover': { // hands over its face, hiding
      chest.rotation.x = 0.3; neck.rotation.x = 0.3;
      armL.sh.rotation.x = armR.sh.rotation.x = -1.2; armL.el.rotation.x = armR.el.rotation.x = -2.0;
      armL.sh.rotation.z = -0.35; armR.sh.rotation.z = 0.35;
      hL = hR = -0.5; kL = kR = 0.9;
      curl = [0.15, 0.15];
      break;
    }
    default: { // idle: breathing, a slow sway
      hang();
      chest.rotation.x = 0.06 + 0.012 * br;
      chest.rotation.z = 0.015 * Math.sin(T * 0.4);
      neck.rotation.x = 0.06;
      curl = [0.35 + 0.08 * Math.sin(T * 0.9), 0.35 + 0.08 * Math.sin(T * 0.7 + 1)];
    }
  }
  legL.hp.rotation.x = hL; legL.kn.rotation.x = kL; legL.an.rotation.x = -(hL + kL);
  legR.hp.rotation.x = hR; legR.kn.rotation.x = kR; legR.an.rotation.x = -(hR + kR);
  const lying = g.root.rotation.x !== 0;
  pelvis.position.y = lying ? legExtent(g, 0, 0) : Math.max(legExtent(g, hL, kL), legExtent(g, hR, kR));
  g.body.position.set(0, 0, lying ? 0.55 * g.k : 0);
  // fingers
  for (const [a, c, pt] of [[armR, curl[0], point], [armL, curl[1], false]]) {
    a.hand.fingers.forEach((f, i) => {
      const cc = pt && i === 1 ? 0.05 : c;
      f.base.rotation.x = -cc * 0.9; f.mid.rotation.x = -cc * 1.1;
      if (pt && i === 1 && anim === 'tap') f.base.rotation.x = -0.15 - 0.5 * Math.max(0, Math.sin(T * 9)) * (Math.sin(T * 1.7) > -0.2 ? 1 : 0);
    });
    a.hand.thumb.mid.rotation.x = -c * 0.6;
  }
  // head turn from the shot, if given
  if (spec.headYaw != null) headPivot.rotation.y = spec.headYaw * Math.PI / 180;
  if (spec.headPitch != null) headPivot.rotation.x = spec.headPitch * Math.PI / 180;
  // mouth: talking or a set opening
  if (anim !== 'laugh') g.mouthOpen = spec.talk ? 0.25 + 0.35 * Math.abs(Math.sin(T * 9)) * (0.6 + 0.4 * Math.sin(T * 3.1)) : (spec.mouthOpen ?? 0);
  const H = g.H;
  H.gapG.scale.y = 1 + g.mouthOpen * 3.2;
  H.teethBot.position.y = -g.mouthOpen * H.M.r * 2.4;
  // eyelids: open, wide, sleepy, closed, plus a blink every few seconds
  const eyes = spec.eyes ?? (anim === 'lie' || anim === 'sleep' ? 'closed' : 'open');
  const blinkPhase = (T + 0.7) % 4.3, blink = blinkPhase < 0.2 ? Math.sin((blinkPhase / 0.2) * Math.PI) : 0;
  const upOpen = { open: -0.55, wide: -0.95, sleepy: -0.12, closed: 1.45, squint: 0.02 }[eyes] ?? -0.55;
  const lid = lerp(upOpen, 1.45, eyes === 'closed' ? 0 : blink);
  for (const e of H.eyes) {
    e.lidPivot.rotation.x = lid;
    e.loPivot.rotation.x = eyes === 'squint' ? 0.25 : eyes === 'closed' ? -0.2 : 0.55;
  }
}

// After the camera is placed: the head turns to its target and the eyes follow theirs.
const _v = new THREE.Vector3(), _q = new THREE.Quaternion();
export function aimGiant(g, headTarget, eyeTarget) {
  if (headTarget) {
    g.root.updateMatrixWorld(true);
    g.neck.worldToLocal(_v.copy(headTarget));
    _v.sub(g.headPivot.position);
    const yaw = clamp(Math.atan2(_v.x, _v.z), -1.2, 1.2);
    const pitch = clamp(-Math.atan2(_v.y, Math.hypot(_v.x, _v.z)), -0.8, 1.1);
    g.headPivot.rotation.set(pitch, yaw, 0);
  }
  if (eyeTarget) {
    g.root.updateMatrixWorld(true);
    for (const e of g.H.eyes) {
      e.holder.worldToLocal(_v.copy(eyeTarget));
      const yaw = clamp(Math.atan2(_v.x, _v.z), -0.6, 0.6);
      const pitch = clamp(-Math.atan2(_v.y, Math.hypot(_v.x, _v.z)), -0.5, 0.5);
      e.ball.rotation.set(pitch, yaw, 0, 'YXZ');
    }
  }
}
