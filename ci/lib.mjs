// Shared helpers for the cloud scripts. Built-in Node only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const P = {
  automation: path.join(ROOT, 'automation.json'),
  ledger: path.join(ROOT, 'ledger.json'),
  episodes: path.join(ROOT, 'episodes'),
  out: path.join(ROOT, 'out'),
  work: path.join(ROOT, 'work'),
};

export const readJson = (f, fallback) => {
  if (!fs.existsSync(f)) { if (fallback !== undefined) return fallback; throw new Error(`missing ${f}`); }
  return JSON.parse(fs.readFileSync(f, 'utf8'));
};
export const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2) + '\n'); };

// Episodes waiting to air: status "ready", not in the ledger yet, oldest file name first.
export function readyEpisodes() {
  const done = new Set(readJson(P.ledger, { posts: [] }).posts.map((p) => p.id));
  return fs.readdirSync(P.episodes).filter((f) => f.endsWith('.json')).sort()
    .map((f) => path.join(P.episodes, f))
    .filter((f) => { const ep = readJson(f); return ep.status === 'ready' && !done.has(ep.id); });
}

// A stable UUID from a name, so a retried upload of the same episode never makes a second post.
export function stableUuid(name) {
  const h = crypto.createHash('sha1').update(`in-this-town:${name}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// ---------- time zones (no libraries) ----------
function tzOffsetMs(ts, tz) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ts));
  const g = (t) => Number(parts.find((p) => p.type === t).value);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - ts;
}
// "2026-12-04" + "18:00" in "America/New_York" -> Date
export function zonedTime(day, hhmm, tz) {
  const [y, m, d] = day.split('-').map(Number), [hh, mm] = hhmm.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  let t = wall;
  for (let i = 0; i < 3; i++) t = wall - tzOffsetMs(t, tz);
  return new Date(t);
}
export const localDay = (date, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
export const addDays = (day, n) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// ---------- Zernio REST API (the key comes only from the ZERNIO_API_KEY secret) ----------
const BASE = 'https://zernio.com/api/v1';
export async function zernio(method, route, { body, headers = {} } = {}) {
  const key = process.env.ZERNIO_API_KEY;
  if (!key) throw new Error('ZERNIO_API_KEY is not set (add it as a GitHub Actions secret)');
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(BASE + route, {
      method,
      headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (res.ok) { try { return text ? JSON.parse(text) : null; } catch { return { raw: text }; } }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, Number(res.headers.get('retry-after')) * 1000 || 4000 * attempt));
      continue;
    }
    throw new Error(`Zernio ${method} ${route} -> ${res.status}: ${text.slice(0, 300)}`);
  }
}
