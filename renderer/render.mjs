#!/usr/bin/env node
// Renders an "In this town" episode: a real 3D town (three.js, drawn by headless Chrome) under the
// narrator, with the sentence on top and the spoken word big and yellow in the middle.
//
// Whole video in one go (a PC with a GPU does a minute of video in about 1.5 minutes):
//   node renderer/render.mjs episodes/x.json [--out out/x.mp4] [--scale 1] [--fps 30]
// Check the look: a JPEG from the middle of every shot (or at given seconds), into tmp/stills/<id>/
//   node renderer/render.mjs episodes/x.json --stills shots [--shots 3-6]     (or --stills 1.5,8,20)
// In the cloud the work is split so many machines draw at once (see .github/workflows/render.yml):
//   node renderer/render.mjs episodes/x.json --prepare work/x     voice, word times, sound -> timeline.json + audio.wav
//   node renderer/render.mjs --timeline work/x/timeline.json --frames 0-299 --out work/x/seg-000.mp4
//   node renderer/render.mjs --join work/x --out out/x.mp4        glue the pieces and add the sound
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import * as A from './audio.mjs';
import { speak, transcribeWords, alignWords } from './voice.mjs';
import { ROOT, FFMPEG, CHROME, FONT_FILES } from './platform.mjs';
import { spawnSync } from 'node:child_process';

const HERE = path.join(ROOT, 'renderer');
const CATALOG = JSON.parse(fs.readFileSync(path.join(HERE, 'catalog.json'), 'utf8'));
const DEFAULTS = CATALOG.defaults;
const PREFABS = JSON.parse(fs.readFileSync(path.join(HERE, 'prefabs.json'), 'utf8'));
const PLACES = JSON.parse(fs.readFileSync(path.join(HERE, 'places.json'), 'utf8'));

// ---------- arguments ----------
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def; };
const has = (name) => argv.includes(`--${name}`);
const file = argv.find((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
const log = (...a) => console.log(...a);

// ---------- sound effects made by code ----------
const SR = A.SR;
const noise = (seed) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s / 2147483647) * 2 - 1; }; };
const SFX = {
  knock() { // three knocks on a heavy door
    const o = new Float32Array(Math.round(1.1 * SR)), n = noise(9);
    for (const at of [0, 0.32, 0.64]) for (let i = 0; i < 0.25 * SR; i++) {
      const t = i / SR, j = Math.round(at * SR) + i;
      o[j] += (Math.sin(2 * Math.PI * 95 * t) * 0.9 + Math.sin(2 * Math.PI * 190 * t) * 0.3 + n() * 0.35 * Math.exp(-t * 90)) * Math.exp(-t * 26);
    }
    return o;
  },
  clank() { // a metal wheel turning
    const o = new Float32Array(Math.round(1.6 * SR)), n = noise(5);
    for (let k = 0; k < 6; k++) for (let i = 0; i < 0.2 * SR; i++) {
      const t = i / SR, j = Math.round(k * 0.24 * SR) + i;
      o[j] += (Math.sin(2 * Math.PI * 820 * t) * 0.25 + Math.sin(2 * Math.PI * 1310 * t) * 0.15 + n() * 0.3) * Math.exp(-t * 30) * 0.6;
    }
    return o;
  },
  boom() { // a big low thud
    const o = new Float32Array(Math.round(2.2 * SR)), n = noise(3);
    let lp = 0;
    for (let i = 0; i < o.length; i++) {
      const t = i / SR;
      lp += 0.03 * (n() - lp);
      o[i] = (Math.sin(2 * Math.PI * (48 + 20 * Math.exp(-t * 3)) * t) * 0.9 + lp * 3) * Math.exp(-t * 1.6) * Math.min(1, t * 60);
    }
    return o;
  },
  birds() { // a few chirps
    const o = new Float32Array(Math.round(2.5 * SR)), n = noise(12);
    for (let k = 0; k < 7; k++) {
      const at = Math.abs(n()) * 2.2, f0 = 2600 + Math.abs(n()) * 1800, len = 0.08 + Math.abs(n()) * 0.06;
      for (let i = 0; i < len * SR; i++) {
        const t = i / SR, j = Math.round(at * SR) + i;
        if (j < o.length) o[j] += Math.sin(2 * Math.PI * (f0 + 900 * Math.sin(t * 60)) * t) * Math.sin(Math.PI * t / len) * 0.25;
      }
    }
    return o;
  },
  riser() { // tension building up
    const o = new Float32Array(Math.round(2.0 * SR)), n = noise(21);
    let lp = 0;
    for (let i = 0; i < o.length; i++) { const t = i / SR, k = t / 2; lp += (0.02 + 0.2 * k) * (n() - lp); o[i] = (lp * 1.4 + Math.sin(2 * Math.PI * (200 + 500 * k * k) * t) * 0.12) * k * k; }
    return o;
  },
  stomp() { // a giant's footstep: a deep thump and a rumble
    const o = new Float32Array(Math.round(2.6 * SR)), n = noise(17);
    let lp = 0;
    for (let i = 0; i < o.length; i++) {
      const t = i / SR;
      lp += 0.012 * (n() - lp);
      o[i] = (Math.sin(2 * Math.PI * (34 + 30 * Math.exp(-t * 6)) * t) * Math.exp(-t * 3.2) * 1.1 + lp * 4 * Math.exp(-t * 1.4)) * Math.min(1, t * 200);
    }
    return o;
  },
  tap() { // three taps on window glass
    const o = new Float32Array(Math.round(1.2 * SR)), n = noise(23);
    for (const at of [0, 0.3, 0.6]) for (let i = 0; i < 0.12 * SR; i++) {
      const t = i / SR, j = Math.round(at * SR) + i;
      o[j] += (Math.sin(2 * Math.PI * 1850 * t) * 0.35 + Math.sin(2 * Math.PI * 3120 * t) * 0.2 + n() * 0.25 * Math.exp(-t * 160)) * Math.exp(-t * 45);
    }
    return o;
  },
  rumble() { // a long low rumble
    const o = new Float32Array(Math.round(3.5 * SR)), n = noise(29);
    let lp = 0;
    for (let i = 0; i < o.length; i++) { const t = i / SR, env = Math.sin(Math.PI * t / 3.5); lp += 0.006 * (n() - lp); o[i] = (lp * 7 + Math.sin(2 * Math.PI * 41 * t) * 0.25) * env; }
    return o;
  },
  creak() { // a slow wooden creak
    const o = new Float32Array(Math.round(1.4 * SR)), n = noise(31);
    let ph = 0;
    for (let i = 0; i < o.length; i++) {
      const t = i / SR, f0 = 140 + 60 * Math.sin(t * 2.2);
      ph += (2 * Math.PI * f0) / SR;
      const pulse = Math.pow(Math.max(0, Math.sin(ph)), 12);
      o[i] = (pulse * 0.6 + n() * 0.05) * Math.sin(Math.PI * t / 1.4);
    }
    return o;
  },
  ...A.SFX,
};

// ---------- a music file (mp3/wav...) looped to the video's length ----------
// Licensed tracks live in music/, which is kept out of the public repo. Missing file: the piano instead.
function musicFromFile(cfg, sec) {
  const file = path.resolve(ROOT, cfg.file);
  if (!fs.existsSync(file)) { log(`   ! music file ${cfg.file} not found: using the piano`); return null; }
  const r = spawnSync(FFMPEG, ['-loglevel', 'error', '-i', file, '-ac', '1', '-ar', String(SR), '-f', 'f32le', 'pipe:1'], { maxBuffer: 1 << 29 });
  if (r.status !== 0) throw new Error(`could not read ${cfg.file}: ${r.stderr}`);
  const b = r.stdout, src = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const start = Math.round((cfg.start ?? 0) * SR), n = Math.ceil(sec * SR), out = new Float32Array(n), xf = Math.round(1.5 * SR);
  const loopEnd = src.length - xf, loopLen = loopEnd - start;
  for (let i = 0; i < n; i++) {
    const k = i % loopLen, j = start + k;
    let v = src[j];
    if (i >= loopLen && k < xf) { const t = k / xf; v = v * t + src[loopEnd + k] * (1 - t); } // crossfade at each loop
    out[i] = v;
  }
  const fi = Math.round(0.4 * SR), fo = Math.round(1.8 * SR);
  for (let i = 0; i < fi && i < n; i++) out[i] *= i / fi;
  for (let i = 0; i < fo && i < n; i++) out[n - 1 - i] *= i / fo;
  return out;
}

// ---------- 1. voice, exact word times, shot times, the sound track ----------
async function prepare(ep, wavFile) {
  const SPK = DEFAULTS.speakers ?? {};
  const narrator = { ...(SPK.narrator ?? {}), voice: ep.voice ?? SPK.narrator?.voice ?? DEFAULTS.voice, speed: ep.speed ?? SPK.narrator?.speed ?? DEFAULTS.speed, pitch: ep.pitch ?? SPK.narrator?.pitch ?? DEFAULTS.pitch };
  // who speaks a shot: the narrator, a cast member (a giant speaks as "giant") or a voice from the catalog
  const voiceOf = (sh) => {
    if (!sh.speaker) return narrator;
    const c = ep.cast?.[sh.speaker];
    const key = c ? (c.voice ?? (c.kind === 'giant' ? 'giant' : 'narrator')) : sh.speaker;
    if (key === 'narrator') return narrator;
    if (!SPK[key]) throw new Error(`unknown speaker "${sh.speaker}"`);
    return { ...SPK[key] };
  };
  let t = ep.lead ?? 0.15;
  const parts = [];
  for (const [i, sh] of ep.shots.entries()) {
    sh.start = i === 0 ? 0 : t;
    if (sh.say) {
      const v = voiceOf(sh);
      const audio = A.trimSilence(await speak(sh.say, v.voice, v.speed, v.pitch));
      const dur = audio.length / SR;
      const words = sh.say.split(/\s+/).filter(Boolean).map((w) => ({ text: w, norm: w.toLowerCase().replace(/[^a-z0-9']/g, '') }));
      let ok = false;
      try { ok = alignWords(words, await transcribeWords(audio), dur); } catch (e) { console.warn('   ! whisper failed:', e.message); }
      // made-up words (achoo, hmm) can confuse the recogniser: times that go backwards are thrown away
      if (ok && words.some((w, k) => k > 0 && w.start < words[k - 1].start + 0.03)) ok = false;
      if (!ok) { // spread the words by their length instead
        const lens = words.map((w) => Math.max(2, w.text.replace(/[^\p{L}\p{N}]/gu, '').length + 1)), tot = lens.reduce((a, b) => a + b, 0);
        let acc = 0; words.forEach((w, k) => { w.start = (acc / tot) * dur; acc += lens[k]; w.end = (acc / tot) * dur; });
      }
      sh.words = words.map((w) => ({ text: w.text, start: w.start + t, end: w.end + t }));
      parts.push([audio, t]);
      t += Math.max(dur + (sh.pause ?? ep.pause ?? DEFAULTS.pause ?? 0.12), sh.min ?? 0);
    } else {
      sh.words = [];
      t += sh.hold ?? 1.2;
    }
    sh.end = t;
  }
  const total = t + (ep.tail ?? 0.5);
  ep.shots.at(-1).end = total;
  ep.total = total;
  const n = Math.ceil(total * SR), vo = new Float32Array(n), fx = new Float32Array(n);
  for (const [a, at] of parts) A.addAt(vo, a, at);
  // sound effects, at a time in the shot or on a spoken word; {"text": "Achoo!", "speaker": "leo"} is a voice sound with no caption
  const wordTime = (sh, e) => {
    if (!e.word) return e.at ?? 0;
    const want = String(e.word).toLowerCase().replace(/[^a-z0-9']/g, '');
    const w = sh.words.find((x) => x.text.toLowerCase().replace(/[^a-z0-9']/g, '') === want);
    return (w ? w.start - sh.start : 0) + (e.offset ?? 0);
  };
  for (const sh of ep.shots) for (const e of sh.sfx ?? []) {
    const at = sh.start + wordTime(sh, e);
    if (e.text) { const v = voiceOf({ speaker: e.speaker }); A.addAt(fx, A.trimSilence(await speak(e.text, v.voice, v.speed, v.pitch)), at, e.gain ?? 0.9); continue; }
    if (!SFX[e.name]) throw new Error(`unknown sound effect "${e.name}"`);
    A.addAt(fx, SFX[e.name](), at, e.gain ?? 0.6);
  }
  let musCfg = ep.music ?? DEFAULTS.music;
  let mus = musCfg.file ? musicFromFile(musCfg, total) : null;
  if (!mus) { musCfg = musCfg.file ? (musCfg.fallback ?? DEFAULTS.pianoMusic) : musCfg; mus = A.music(total, musCfg); }
  for (let i = 0; i < mus.length; i++) mus[i] *= musCfg.gain ?? 0.8;
  A.writeWav(wavFile, A.mix(vo, fx, mus, musCfg.duck ?? 0.65));
  return ep;
}

// ---------- 2. a tiny web server for the page, three.js and the fonts ----------
async function startServer() {
  const DIRS = { '/web/': path.join(HERE, 'web'), '/three/': path.join(ROOT, 'node_modules', 'three') };
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.json': 'application/json' };
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let f = null;
    if (p === '/') f = path.join(HERE, 'web', 'index.html');
    else if (p.startsWith('/fonts/')) f = FONT_FILES[p.slice(7)];
    else for (const [pre, dir] of Object.entries(DIRS)) if (p.startsWith(pre)) { const c = path.resolve(dir, p.slice(pre.length)); if (c.startsWith(dir)) f = c; }
    if (!f || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] ?? 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

// ---------- 3. Chrome draws the frames ----------
async function openPage(ep, W, H) {
  const server = await startServer();
  const args = ['--ignore-gpu-blocklist', '--enable-webgl', '--hide-scrollbars', '--mute-audio', '--disable-background-timer-throttling'];
  if (process.platform === 'win32') args.push('--enable-gpu', '--use-angle=d3d11');
  else args.push('--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args, defaultViewport: { width: W, height: H }, protocolTimeout: 0 });
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) log(`   [page error] ${m.text()}`); });
  page.on('pageerror', (e) => log('   [page error]', e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.ready || window.loadError, { timeout: 60000 });
  const err = await page.evaluate(() => window.loadError);
  if (err) throw new Error(err);
  const info = await page.evaluate((e, o) => window.setup(e, o), ep, { width: W, height: H, presets: CATALOG.presets, prefabs: PREFABS, places: PLACES });
  log(`   graphics: ${info.renderer}`);
  return {
    async grab(time) {
      const url = await page.evaluate((x) => window.frame(x), time);
      return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
    },
    async close() { await browser.close(); server.close(); },
  };
}

const sizeOf = (scale) => ({ W: Math.round((1080 * scale) / 2) * 2, H: Math.round((1920 * scale) / 2) * 2 });

// Frames [from, to] -> an H.264 file at 1080x1920 (with the sound when wav is given).
async function encode(ep, { from, to, fps, scale, out, wav = null }) {
  const { W, H } = sizeOf(scale);
  const page = await openPage(ep, W, H);
  try {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    const sound = wav ? ['-i', wav] : [];
    const audioOut = wav ? ['-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-shortest'] : ['-an'];
    const ff = spawn(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', ...sound,
      '-vf', 'scale=1080:1920:flags=lanczos,setsar=1', '-c:v', 'libx264', '-preset', process.env.X264_PRESET || 'medium', '-crf', '19', '-pix_fmt', 'yuv420p',
      ...audioOut, '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
    const n = to - from + 1, t0 = Date.now();
    for (let f = from; f <= to; f++) {
      if (!ff.stdin.write(await page.grab(f / fps))) await once(ff.stdin, 'drain');
      const k = f - from + 1;
      if (k % 150 === 0 || f === to) {
        const el = (Date.now() - t0) / 1000;
        log(`   frame ${k}/${n}  ${((el / k) * 1000).toFixed(0)} ms/frame  ~${(((n - k) * el) / k / 60).toFixed(1)} min left`);
      }
    }
    ff.stdin.end();
    const [c] = await once(ff, 'exit');
    if (c !== 0) throw new Error(`ffmpeg exited with ${c}`);
  } finally {
    await page.close();
  }
}

function join(dir, out) {
  const segs = fs.readdirSync(dir).filter((f) => /^seg-\d+\.mp4$/.test(f)).sort();
  if (!segs.length) throw new Error(`no seg-*.mp4 in ${dir}`);
  const tl = JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json'), 'utf8'));
  if (segs.length !== tl.chunks.length) throw new Error(`${segs.length} pieces, expected ${tl.chunks.length}`);
  const list = path.join(dir, 'list.txt');
  fs.writeFileSync(list, segs.map((s) => `file '${s}'`).join('\n'));
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  return new Promise((res, rej) => {
    const ff = spawn(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-i', path.join(dir, 'audio.wav'),
      '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000',
      '-shortest', '-movflags', '+faststart', out], { stdio: 'inherit' });
    ff.on('exit', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg join exited with ${c}`))));
  });
}

// ---------- main ----------
const fps = Number(opt('fps', DEFAULTS.fps));
const scale = Number(opt('scale', process.env.TOWN_SCALE ?? 1));

if (has('join')) {
  const dir = opt('join');
  const out = opt('out', path.join(ROOT, 'out', `${path.basename(dir)}.mp4`));
  await join(dir, out);
  log(`joined -> ${out}`);
} else if (has('timeline')) {
  const tl = JSON.parse(fs.readFileSync(opt('timeline'), 'utf8'));
  const [from, to] = opt('frames').split('-').map(Number);
  log(`${tl.ep.id}: frames ${from}-${to} of ${tl.frames}`);
  await encode(tl.ep, { from, to: Math.min(to, tl.frames - 1), fps: tl.fps, scale: Number(opt('scale', tl.scale)), out: opt('out') });
  log(`   -> ${opt('out')}`);
} else {
  if (!file) { console.error('usage: node renderer/render.mjs <episode.json> [--out x.mp4] [--stills shots] [--prepare dir] | --timeline t.json --frames a-b --out seg.mp4 | --join dir --out x.mp4'); process.exit(1); }
  const ep = JSON.parse(fs.readFileSync(file, 'utf8'));
  log(`town: ${ep.id} - ${ep.shots.length} shots`);
  const work = opt('prepare', path.join(ROOT, 'tmp', 'work', ep.id));
  fs.mkdirSync(work, { recursive: true });
  const wav = path.join(work, 'audio.wav');
  await prepare(ep, wav);
  const frames = Math.ceil(ep.total * fps);
  log(`   ${ep.total.toFixed(1)} s, ${frames} frames`);
  if (has('prepare')) {
    // pieces of about CHUNK_SECONDS each, for parallel machines
    const per = Math.round(Number(process.env.CHUNK_SECONDS ?? 8) * fps), chunks = [];
    for (let a = 0, i = 0; a < frames; a += per, i++) chunks.push({ idx: i, from: a, to: Math.min(frames - 1, a + per - 1) });
    fs.writeFileSync(path.join(work, 'timeline.json'), JSON.stringify({ ep, fps, scale, frames, chunks }));
    log(`   prepared ${chunks.length} pieces -> ${work}`);
  } else if (has('stills')) {
    const stills = opt('stills'), range = opt('shots', null)?.split('-').map(Number);
    const dir = path.join(ROOT, 'tmp', 'stills', ep.id);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    let times = [];
    if (stills.startsWith('shots')) {
      const fr = stills.includes(':') ? stills.split(':')[1].split(',').map(Number) : [0.5];
      ep.shots.forEach((sh, i) => {
        if (range && (i + 1 < range[0] || i + 1 > (range[1] ?? range[0]))) return;
        for (const f of fr) times.push([`s${String(i + 1).padStart(2, '0')}-${Math.round(f * 100)}`, sh.start + (sh.end - sh.start) * f]);
      });
    } else times = stills.split(',').map((x) => [`t${x}`, Number(x)]);
    const { W, H } = sizeOf(Number(opt('scale', 0.5)));
    const page = await openPage(ep, W, H);
    try { for (const [name, time] of times) fs.writeFileSync(path.join(dir, `${name}.jpg`), await page.grab(time)); } finally { await page.close(); }
    log(`   ${times.length} stills -> ${dir}`);
  } else {
    const out = opt('out', path.join(ROOT, 'out', `${ep.id}.mp4`));
    await encode(ep, { from: 0, to: frames - 1, fps, scale, out, wav });
    log(`   -> ${out}`);
  }
}
process.exit(0);
