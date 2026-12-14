#!/usr/bin/env node
// Checks episode files before anything is rendered: every set, camera preset, pose, face, prop and
// sound must exist in renderer/catalog.json, and the story must fit a Short.
//   node ci/validate.mjs                  every file in episodes/
//   node ci/validate.mjs episodes/x.json  just these
// Built-in Node only, so it runs anywhere without npm install.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CAT = JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer', 'catalog.json'), 'utf8'));
const HEX = /^#[0-9a-fA-F]{6}$/;
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const isVec = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));

export function validateEpisode(file) {
  const errors = [], warnings = [];
  let ep;
  try { ep = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return { errors: [`not valid JSON: ${e.message}`], warnings, ep: null }; }
  const name = path.basename(file, '.json');
  if (!ID.test(ep.id ?? '')) errors.push('id must be lowercase words joined by dashes');
  else if (ep.id !== name) errors.push(`id "${ep.id}" must match the file name "${name}"`);
  if (!['draft', 'ready', 'test'].includes(ep.status)) errors.push('status must be "draft", "ready" (to be published) or "test" (never published)');
  if (typeof ep.title !== 'string' || !ep.title.trim()) errors.push('title is missing');
  else if (ep.title.length > 95) errors.push(`title is ${ep.title.length} characters (YouTube allows 100; keep it under 95)`);
  const text = [ep.title, ep.description, ep.hashtags, ...(ep.tags ?? [])].join(' ');
  if (/roblox/i.test(text)) errors.push('never mention Roblox: these videos are not made in Roblox');

  // the cast
  const cast = ep.cast ?? {};
  const GI = CAT.giant;
  const giants = new Set(Object.keys(cast).filter((k) => cast[k].kind === 'giant'));
  for (const [who, L] of Object.entries(cast)) {
    if (L.kind === 'giant') {
      for (const k of ['skin', 'eyes', 'clothesColor', 'hatColor', 'hairColor', 'scarf', 'glow', 'bandColor', 'teethColor']) if (L[k] != null && !HEX.test(L[k])) errors.push(`cast.${who}.${k} must be a colour like "#a1b2c3"`);
      for (const [k, list] of Object.entries(GI.options)) if (L[k] != null && !list.includes(L[k])) errors.push(`cast.${who}.${k} "${L[k]}" is not one of ${list.join(', ')}`);
      for (const [k, lo, hi] of [['height', 20, 220], ['eyeSize', 0.6, 1.6], ['nose', 0, 2], ['headWidth', 0.8, 1.3], ['gaunt', 0, 2], ['cracks', 0, 3]]) if (L[k] != null && !(typeof L[k] === 'number' && L[k] >= lo && L[k] <= hi)) errors.push(`cast.${who}.${k} must be a number from ${lo} to ${hi}`);
      if (L.voice != null && !CAT.defaults.speakers[L.voice]) errors.push(`cast.${who}.voice "${L.voice}" is not a speaker`);
      continue;
    }
    if (L.voice != null && !CAT.defaults.speakers[L.voice]) errors.push(`cast.${who}.voice "${L.voice}" is not a speaker`);
    for (const k of ['skin', 'hairColor', 'shirt', 'pants', 'shoes', 'logoColor', 'capColor']) if (L[k] != null && !HEX.test(L[k])) errors.push(`cast.${who}.${k} must be a colour like "#a1b2c3"`);
    if (L.hair != null && !CAT.look.hair.includes(L.hair)) errors.push(`cast.${who}.hair "${L.hair}" is not one of ${CAT.look.hair.join(', ')}`);
    if (L.logo != null && !CAT.look.logo.includes(L.logo)) errors.push(`cast.${who}.logo "${L.logo}" is not one of ${CAT.look.logo.join(', ')}`);
  }

  // the shots
  const shots = ep.shots ?? [];
  if (!Array.isArray(shots) || shots.length < 6) errors.push('needs at least 6 shots');
  let words = 0, secs = 0;
  shots.forEach((sh, i) => {
    const at = `shot ${i + 1}`;
    const set = CAT.sets[sh.set];
    if (!set) { errors.push(`${at}: unknown set "${sh.set}" (sets: ${Object.keys(CAT.sets).join(', ')})`); return; }
    if (sh.mood && !set.moods.includes(sh.mood)) errors.push(`${at}: set ${sh.set} has no mood "${sh.mood}" (${set.moods.join(', ')})`);
    if (sh.say != null) {
      if (typeof sh.say !== 'string' || !sh.say.trim()) errors.push(`${at}: say must be text`);
      else {
        const n = sh.say.split(/\s+/).filter(Boolean).length;
        words += n; secs += n / 3.3 + (sh.pause ?? ep.pause ?? CAT.defaults.pause ?? 0.12);
        if (n > 22) warnings.push(`${at}: ${n} words in one shot; split it so the picture changes every 2-4 seconds`);
      }
    } else if (typeof sh.hold !== 'number') errors.push(`${at}: needs "say" (the narrator's line) or "hold" (seconds without words)`);
    else secs += sh.hold;
    // actors
    const here = new Set();
    for (const a of sh.actors ?? []) {
      here.add(a.who);
      if (!cast[a.who]) errors.push(`${at}: actor "${a.who}" is not in cast`);
      const isG = giants.has(a.who), anims = isG ? GI.anims : CAT.anims;
      for (const k of ['anim', 'still']) if (a[k] && !anims.includes(a[k])) errors.push(`${at}: ${a.who}.${k} "${a[k]}" is not a ${isG ? 'giant ' : ''}pose (${anims.join(', ')})`);
      if (isG) {
        if (a.eyes && !GI.eyes.includes(a.eyes)) errors.push(`${at}: ${a.who}.eyes "${a.eyes}" is not one of ${GI.eyes.join(', ')}`);
        for (const k of ['headAt', 'headTo']) if (a[k] != null && !isVec(a[k])) errors.push(`${at}: ${a.who}.${k} must be [x, y, z]`);
        for (const k of ['lookAt', 'gaze']) { const v = a[k]; if (v != null && v !== 'camera' && !isVec(v) && !(typeof v === 'string' && v.startsWith('@'))) errors.push(`${at}: ${a.who}.${k} must be "camera", "@who", "@who.part" or [x, y, z]`); }
        if (a.at == null && a.headAt == null) errors.push(`${at}: giant ${a.who} needs "at" (its feet) or "headAt" (its face)`);
      }
      if (!isG) for (const e of [a.expr, ...(a.exprs ?? []).map((x) => x?.[1])]) if (e && !CAT.expressions.includes(e)) errors.push(`${at}: ${a.who} face "${e}" is not one of ${CAT.expressions.join(', ')}`);
      if (a.hold && !CAT.props.includes(a.hold)) errors.push(`${at}: ${a.who} holds "${a.hold}", not a prop (${CAT.props.join(', ')})`);
      if (a.path && !(sh.set === 'shaft' && Array.isArray(a.path.stairs) && a.path.stairs.length === 2)) errors.push(`${at}: ${a.who}.path only works in the shaft, as {"stairs": [y0, y1]}`);
      if (!a.path && !a.rel && a.at != null && !isVec(a.at)) errors.push(`${at}: ${a.who}.at must be [x, y, z]`);
      if (a.to != null && !isVec(a.to)) errors.push(`${at}: ${a.who}.to must be [x, y, z]`);
      if (a.rel && !(a.rel.startsWith('#') && set.anchors?.[a.rel.slice(1)])) errors.push(`${at}: ${a.who}.rel "${a.rel}" is not an anchor of ${sh.set}`);
    }
    // camera
    const c = sh.camera;
    if (!c) errors.push(`${at}: camera is missing`);
    else {
      if (c.preset && !CAT.presets[c.preset]) errors.push(`${at}: unknown camera preset "${c.preset}"`);
      const full = { ...(c.preset ? CAT.presets[c.preset] : {}), ...c };
      if (!full.orbit && (!isVec(full.from) || !(isVec(full.look) || typeof full.look === 'string'))) errors.push(`${at}: camera needs a preset, or "from" and "look" ([x, y, z] or "@who.part")`);
      for (const k of ['to', 'up']) if (full[k] != null && !isVec(full[k])) errors.push(`${at}: camera.${k} must be [x, y, z]`);
      if (full.lookTo != null && !isVec(full.lookTo) && typeof full.lookTo !== 'string') errors.push(`${at}: camera.lookTo must be [x, y, z] or "@who.part"`);
      const giantHere = [...here].find((w) => giants.has(w));
      if (JSON.stringify(full).includes('GIANT') && !giantHere) errors.push(`${at}: preset ${c.preset} films a giant, but no giant is in this shot`);
      const relWho = full.rel && !full.rel.startsWith('#') ? full.rel.replace('GIANT', giantHere ?? 'GIANT').replace('SELF', c.rel ?? 'SELF').split('.')[0] : null;
      if (relWho && !here.has(relWho)) errors.push(`${at}: camera is tied to "${relWho}", who is not in this shot`);
      for (const k of ['look', 'lookTo']) { const v = full[k]; if (typeof v === 'string') { const w = v.slice(1).split('.')[0].replace('GIANT', giantHere ?? 'GIANT').replace('SELF', c.rel ?? ''); if (!v.startsWith('@') || !here.has(w)) errors.push(`${at}: camera.${k} "${v}" must point at someone in this shot`); } }
      if (full.rel?.startsWith('#') && !set.anchors?.[full.rel.slice(1)]) errors.push(`${at}: camera anchor "${full.rel}" is not in ${sh.set}`);
      if (c.preset?.startsWith('actor.') && !c.rel) errors.push(`${at}: preset ${c.preset} needs "rel": the actor it films`);
    }
    for (const p of sh.props ?? []) if (!CAT.props.includes(p.kind)) errors.push(`${at}: loose prop "${p.kind}" is not a prop`);
    for (const s of sh.sfx ?? []) if (!CAT.sfx.includes(s.name)) errors.push(`${at}: sound "${s.name}" is not one of ${CAT.sfx.join(', ')}`);
    if (sh.door && !['vault', 'outside'].includes(sh.set)) errors.push(`${at}: "door" only works in the vault and outside`);
    if (sh.speaker != null && !cast[sh.speaker] && !CAT.defaults.speakers[sh.speaker]) errors.push(`${at}: speaker "${sh.speaker}" is not in cast or a catalog voice`);
    if (sh.speaker != null && sh.say == null) errors.push(`${at}: a speaker needs a "say" line`);
  });
  if (!giants.size) warnings.push('no giant in cast: the playbook says every episode has one, on screen in shot 1');
  else if (!(shots[0]?.actors ?? []).some((a) => giants.has(a.who))) warnings.push('the giant is not in shot 1: show it in the first second');
  if (shots[0]?.say && !/^(in this (town|world)|if )/i.test(shots[0].say)) warnings.push('the first line should be the title read aloud: "In this town, ..." or "If ..., ... or ..."');
  if (secs < 25 || secs > 170) errors.push(`about ${Math.round(secs)} s of narration (${words} words): keep it between 25 and 170 s`);
  else if (secs > 150) warnings.push(`about ${Math.round(secs)} s: Shorts over 2.5 minutes lose viewers`);
  return { errors, warnings, ep, seconds: secs };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.join(ROOT, 'episodes');
  const files = process.argv.length > 2 ? process.argv.slice(2) : fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => path.join(dir, f));
  let bad = 0;
  for (const f of files) {
    const { errors, warnings, ep, seconds } = validateEpisode(f);
    console.log(`${errors.length ? '✗' : '✓'} ${path.relative(ROOT, f)}${ep ? `  [${ep.status}] ~${Math.round(seconds ?? 0)} s, ${ep.shots?.length ?? 0} shots` : ''}`);
    warnings.forEach((w) => console.log(`   warning: ${w}`));
    errors.forEach((e) => console.log(`   ✗ ${e}`));
    if (errors.length) bad++;
  }
  process.exit(bad ? 1 : 0);
}
