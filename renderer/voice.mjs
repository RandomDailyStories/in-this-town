// Voice: Kokoro TTS (free, local) + optional pitch shift + exact word timings
// from a local Whisper model. Everything is cached in tmp/tts-cache.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { FFMPEG as ffmpegPath, useModelCache } from './platform.mjs';
import { SR } from './audio.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, 'tmp', 'tts-cache');
fs.mkdirSync(CACHE, { recursive: true });

const readF32 = (f) => { const b = fs.readFileSync(f); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
const writeF32 = (f, a) => fs.writeFileSync(f, Buffer.from(a.buffer, a.byteOffset, a.byteLength));

// Pitch up/down by semitones without changing speed (ffmpeg rubberband).
export function pitchShift(data, semitones) {
  const tmpIn = path.join(ROOT, 'tmp', `pitch-${process.pid}.f32`);
  writeF32(tmpIn, data);
  const r = spawnSync(ffmpegPath, [
    '-loglevel', 'error', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', tmpIn,
    '-af', `rubberband=pitch=${Math.pow(2, semitones / 12).toFixed(5)}:pitchq=quality`,
    '-f', 'f32le', '-ar', String(SR), '-ac', '1', 'pipe:1',
  ], { maxBuffer: 1 << 28 });
  fs.unlinkSync(tmpIn);
  if (r.status !== 0) throw new Error(`pitch shift failed: ${r.stderr}`);
  const b = r.stdout;
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

let tts = null;
export async function speak(str, voice, speed, pitch = 0) {
  const key = crypto.createHash('sha1').update(`${voice}|${speed}|${pitch}|${str}`).digest('hex').slice(0, 16);
  const f = path.join(CACHE, `${key}.f32`);
  if (fs.existsSync(f)) return readF32(f);
  if (!tts) {
    await useModelCache();
    const { KokoroTTS } = await import('kokoro-js');
    tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });
  }
  const a = await tts.generate(str, { voice, speed });
  if (a.sampling_rate !== SR) throw new Error(`unexpected sample rate ${a.sampling_rate}`);
  let data = Float32Array.from(a.audio);
  if (pitch) data = pitchShift(data, pitch);
  writeF32(f, data);
  return data;
}

// ---------- exact word timings with Whisper ----------
let asr = null;
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9']/g, '');

function to16k(a) {
  const ratio = SR / 16000, n = Math.floor(a.length / ratio), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i * ratio, i0 = Math.floor(x), t = x - i0;
    out[i] = (a[i0] ?? 0) * (1 - t) + (a[i0 + 1] ?? a[i0] ?? 0) * t;
  }
  return out;
}

// Returns [{text, start, end}] in seconds from the start of `audio`.
export async function transcribeWords(audio) {
  const key = crypto.createHash('sha1').update(Buffer.from(audio.buffer, audio.byteOffset, Math.min(audio.byteLength, 400000))).update(String(audio.length)).digest('hex').slice(0, 16);
  const f = path.join(CACHE, `${key}.words.json`);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!asr) {
    await useModelCache();
    const { pipeline } = await import('@huggingface/transformers');
    asr = await pipeline('automatic-speech-recognition', 'Xenova/whisper-base.en', { dtype: 'q8' });
  }
  const out = await asr(to16k(audio), { return_timestamps: 'word', chunk_length_s: 30 });
  const words = (out.chunks ?? []).map((c) => ({ text: c.text.trim(), start: c.timestamp[0], end: c.timestamp[1] ?? c.timestamp[0] + 0.2 }));
  fs.writeFileSync(f, JSON.stringify(words));
  return words;
}

// Align the script's words to the recognised words (edit-distance alignment), so
// captions and "on: word" triggers use real timings. Unmatched words are interpolated.
export function alignWords(scriptWords, heard, dur) {
  const A = scriptWords.map((w) => w.norm), B = heard.map((h) => norm(h.text));
  const n = A.length, m = B.length;
  const same = (a, b) => a === b || (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a)));
  const D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let i = 0; i <= n; i++) D[i][0] = i;
  for (let j = 0; j <= m; j++) D[0][j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (same(A[i - 1], B[j - 1]) ? 0 : 1));
  }
  const map = new Array(n).fill(-1);
  let i = n, j = m;
  while (i > 0 && j > 0) {
    const c = same(A[i - 1], B[j - 1]) ? 0 : 1;
    if (D[i][j] === D[i - 1][j - 1] + c) { map[i - 1] = j - 1; i--; j--; }
    else if (D[i][j] === D[i - 1][j] + 1) i--;
    else j--;
  }
  scriptWords.forEach((w, k) => { if (map[k] >= 0) { w.start = heard[map[k]].start; w.end = heard[map[k]].end; } });
  // interpolate the gaps
  const known = scriptWords.map((w, k) => (w.start != null ? k : -1)).filter((k) => k >= 0);
  if (!known.length) return false;
  for (let k = 0; k < scriptWords.length; k++) {
    if (scriptWords[k].start != null) continue;
    const prev = [...known].reverse().find((q) => q < k), next = known.find((q) => q > k);
    const t0 = prev != null ? scriptWords[prev].end : 0.02;
    const t1 = next != null ? scriptWords[next].start : dur;
    const lo = prev ?? -1, hi = next ?? scriptWords.length;
    const f0 = (k - lo) / (hi - lo), f1 = (k + 1 - lo) / (hi - lo);
    scriptWords[k].start = t0 + (t1 - t0) * f0;
    scriptWords[k].end = t0 + (t1 - t0) * f1;
  }
  return true;
}
