// Life and detail for places: hundreds of small things scattered cheaply (one instanced mesh per part),
// clouds and a sun, animated waves with foam, flying birds, and background people walking about.
// Everything here is ignored by the camera checks (userData.actor), so it never pushes the camera around.
import * as THREE from 'three';
import { rng, pick, makeActor, poseActor, randomLook } from './kit.js';
import { makePrefab } from './parts.js';

const D2R = Math.PI / 180;
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);

// many copies of one prefab: [{at, face, scale}] -> one InstancedMesh per part of the prefab
export function scatterPrefab(scene, prefabs, name, placements, { colors, shadow = true } = {}) {
  if (!placements.length) return [];
  const proto = makePrefab(name, prefabs, { colors });
  proto.updateMatrixWorld(true);
  const parts = [];
  proto.traverse((o) => { if (o.isMesh) parts.push(o); });
  const out = [], M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3();
  for (const m of parts) {
    const im = new THREE.InstancedMesh(m.geometry, m.material, placements.length);
    placements.forEach((p, i) => {
      M.compose(V(p.at), q.setFromEuler(e.set(0, (p.face ?? 0) * D2R, 0)), s.setScalar(p.scale ?? 1));
      im.setMatrixAt(i, M.multiply(m.matrixWorld));
    });
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = shadow && m.castShadow && placements.length <= 160;
    im.receiveShadow = true;
    im.userData.actor = true;
    scene.add(im);
    out.push(im);
  }
  return out;
}

// spread placements over an area, keeping clear of the place's spots and of given circles
function spread(r, n, { area, ring, clear = [], keep = 3, scale = [0.8, 1.25], y = 0 }) {
  const out = [];
  for (let k = 0; k < n * 6 && out.length < n; k++) {
    let x, z;
    if (ring) { const a = r() * Math.PI * 2, d = ring[0] + Math.sqrt(r()) * (ring[1] - ring[0]); x = Math.cos(a) * d; z = Math.sin(a) * d; }
    else { x = area[0] + r() * (area[2] - area[0]); z = area[1] + r() * (area[3] - area[1]); }
    if (clear.some(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) < (cr ?? keep))) continue;
    out.push({ at: [x, y, z], face: r() * 360, scale: scale[0] + r() * (scale[1] - scale[0]) });
  }
  return out;
}

export function addDetail(scene, def, prefabs, seed, { room, spots = {}, skyName, sunDir }) {
  const r = rng(seed * 31 + 7);
  const keepOut = [...Object.values(spots).map((s) => [s.at[0], s.at[2], 3.2]), ...(def.keepClear ?? [])];
  const updates = [], extras = [];

  // scattered small things
  for (const sc of def.scatter ?? []) {
    const pl = sc.at ? sc.at.map((a) => ({ at: a, face: r() * 360, scale: 1 })) : spread(r, sc.n ?? 50, { area: sc.area, ring: sc.ring, clear: [...keepOut, ...(sc.clear ?? [])], keep: sc.keep, scale: sc.scale, y: sc.y ?? 0 });
    scatterPrefab(scene, prefabs, sc.p, pl, { colors: sc.colors, shadow: sc.shadow !== false });
  }

  // flat colour patches on the ground (darker and lighter grass, wet sand, dust)
  if (def.patches) {
    const pt = def.patches, n = pt.n ?? 40;
    const im = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 24), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1 }), n);
    const M = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = (pt.ring?.[0] ?? 0) + Math.sqrt(r()) * ((pt.ring?.[1] ?? 80) - (pt.ring?.[0] ?? 0)), rad = (pt.r?.[0] ?? 3) + r() * ((pt.r?.[1] ?? 10) - (pt.r?.[0] ?? 3));
      M.compose(V([Math.cos(a) * d, 0.02 + i * 0.0005, Math.sin(a) * d]), q, new THREE.Vector3(rad, rad * (0.6 + r() * 0.4), 1));
      im.setMatrixAt(i, M); im.setColorAt(i, new THREE.Color(pick(r, pt.colors)));
    }
    im.receiveShadow = true; im.userData.actor = true; scene.add(im);
  }

  // clouds and a sun in the sky
  const outdoors = !room && def.kind !== 'space';
  if (outdoors && def.clouds !== false && ['day', 'sunset', 'dawn', 'snow'].includes(skyName)) {
    const pl = Array.from({ length: def.clouds?.n ?? 16 }, () => { const a = r() * Math.PI * 2, d = 160 + r() * 260; return { at: [Math.cos(a) * d, 60 + r() * 90, Math.sin(a) * d], face: r() * 360, scale: 1.6 + r() * 2.4 }; });
    scatterPrefab(scene, prefabs, 'cloud', pl, { shadow: false });
  }
  if (outdoors && ['day', 'sunset', 'dawn'].includes(skyName)) {
    const sunBall = new THREE.Mesh(new THREE.SphereGeometry(32, 24, 16), new THREE.MeshBasicMaterial({ color: skyName === 'day' ? '#fff6d6' : '#ffb27a', fog: false }));
    const d = V(sunDir).normalize();
    sunBall.position.copy(d.multiplyScalar(1100)); sunBall.position.y = Math.max(140, sunBall.position.y * 0.5);
    sunBall.userData.actor = true; scene.add(sunBall);
  }

  // animated sea: rolling waves and a foam line that washes in and out
  if (def.water && def.waves !== false) {
    const from = def.water.from ?? 40;
    const geo = new THREE.PlaneGeometry(1400, 700, 140, 70);
    geo.rotateX(-Math.PI / 2); geo.translate(0, 0, -from - 350);
    const base = geo.attributes.position.array.slice();
    const sea = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: def.water.color ?? '#2f7fb0', roughness: 0.18, metalness: 0.2 }));
    sea.receiveShadow = true; sea.userData.actor = true; scene.add(sea);
    const foamGeo = new THREE.PlaneGeometry(1400, 2.2, 280, 1); foamGeo.rotateX(-Math.PI / 2);
    const foamBase = foamGeo.attributes.position.array.slice();
    const foam = new THREE.Mesh(foamGeo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0.15 }));
    foam.userData.actor = true; scene.add(foam);
    const wet = new THREE.Mesh(new THREE.PlaneGeometry(1400, 8), new THREE.MeshStandardMaterial({ color: def.water.wet ?? '#c9b27e', roughness: 0.4 }));
    wet.rotation.x = -Math.PI / 2; wet.position.set(0, 0.04, -from + 3); wet.userData.actor = true; wet.receiveShadow = true; scene.add(wet);
    updates.push((t) => {
      const p = geo.attributes.position.array;
      for (let i = 0; i < p.length; i += 3) {
        const x = base[i], z = base[i + 2];
        p[i + 1] = 0.18 + Math.sin(x * 0.08 + t * 1.3) * 0.18 + Math.sin(z * 0.11 - t * 1.7) * 0.25 + Math.sin((x + z) * 0.05 + t * 0.6) * 0.15;
      }
      geo.attributes.position.needsUpdate = true; geo.computeVertexNormals();
      const wash = Math.sin(t * 0.9) * 1.6;
      const f = foamGeo.attributes.position.array;
      for (let i = 0; i < f.length; i += 3) { const x = foamBase[i]; f[i + 2] = foamBase[i + 2] - from + 1.5 + wash + Math.sin(x * 0.3 + t * 2) * 0.5; f[i + 1] = 0.25; }
      foamGeo.attributes.position.needsUpdate = true;
    });
  }

  // flying birds (gulls on a beach)
  for (const bd of def.birds ? [].concat(def.birds) : []) {
    const flock = [];
    for (let i = 0; i < (bd.n ?? 6); i++) {
      const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: bd.color ?? '#f5f5f5', roughness: 0.7 });
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), m); body.scale.set(0.6, 0.5, 1.4); g.add(body);
      const wl = new THREE.Group(), wr = new THREE.Group(); g.add(wl, wr);
      const wing = new THREE.BoxGeometry(1.8, 0.08, 0.7);
      const a = new THREE.Mesh(wing, m); a.position.x = 0.9; wl.add(a);
      const b = new THREE.Mesh(wing, m); b.position.x = -0.9; wr.add(b);
      g.userData.actor = true; scene.add(g);
      flock.push({ g, wl, wr, rad: 14 + r() * 24, h: (bd.y ?? 22) + r() * 10, sp: (0.25 + r() * 0.2) * (r() < 0.5 ? 1 : -1), ph: r() * 6.28, c: bd.center ?? [0, 0, 0] });
    }
    updates.push((t) => {
      for (const f of flock) {
        const a = f.ph + t * f.sp;
        f.g.position.set(f.c[0] + Math.cos(a) * f.rad, f.h + Math.sin(t * 0.7 + f.ph) * 1.5, f.c[2] + Math.sin(a) * f.rad);
        f.g.rotation.y = -a + (f.sp > 0 ? 0 : Math.PI);
        const fl = Math.sin(t * 10 + f.ph) * 0.7; f.wl.rotation.z = fl; f.wr.rotation.z = -fl;
      }
    });
  }

  // background people: walkers on loops and people standing around
  for (const ex of def.extras ?? []) {
    const area = ex.area ?? [-30, -30, 30, 30];
    const fixed = ex.at ?? null;
    for (let i = 0; i < (fixed ? fixed.length : ex.n ?? 4); i++) {
      const a = makeActor({ ...randomLook(r), ...(ex.look ?? {}) });
      a.root.userData.actor = true;
      a.root.traverse((o) => { o.userData.actor = true; });
      a.setExpr(pick(r, ['smile', 'smile', 'neutral', 'happy', 'grin']));
      scene.add(a.root); extras.push(a);
      const anim = ex.anim ?? 'walk', ph = r() * 40, speed = 2.2 + r() * 1.4;
      if (fixed) {
        const [x, z, face = 0, y = 0] = fixed[i];
        updates.push((t) => { a.root.position.set(x, y, z); a.root.rotation.set(0, face * D2R, 0); poseActor(a, anim, t + ph, { seat: ex.seat }); });
      } else if (anim === 'walk') {
        const x0 = area[0] + r() * (area[2] - area[0]) * 0.3, x1 = area[2] - r() * (area[2] - area[0]) * 0.3;
        const z0 = area[1] + r() * (area[3] - area[1]) * 0.3, z1 = area[3] - r() * (area[3] - area[1]) * 0.3;
        const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], lens = pts.map((p, k) => Math.hypot(pts[(k + 1) % 4][0] - p[0], pts[(k + 1) % 4][1] - p[1])), total = lens.reduce((s, l) => s + l, 0);
        const dir = r() < 0.5 ? 1 : -1;
        updates.push((t) => {
          let d = (((t * speed * dir + ph * speed) % total) + total) % total, k = 0;
          while (d > lens[k]) { d -= lens[k]; k = (k + 1) % 4; }
          const p = pts[k], q = pts[(k + 1) % 4], u = d / lens[k];
          a.root.position.set(p[0] + (q[0] - p[0]) * u, 0, p[1] + (q[1] - p[1]) * u);
          a.root.rotation.set(0, Math.atan2(q[0] - p[0], q[1] - p[1]) + (dir < 0 ? Math.PI : 0), 0);
          poseActor(a, 'walk', t + ph, {});
        });
      } else {
        const [pos] = spread(r, 1, { area, clear: keepOut, keep: 4 });
        const at = pos?.at ?? [area[0], 0, area[1]], face = ex.face ?? r() * 360;
        updates.push((t) => { a.root.position.set(at[0], at[1], at[2]); a.root.rotation.set(0, face * D2R, 0); poseActor(a, anim, t + ph, {}); });
      }
    }
  }
  return { extras, update: (t) => { for (const u of updates) u(t); } };
}
