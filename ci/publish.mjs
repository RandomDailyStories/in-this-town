#!/usr/bin/env node
// Schedules rendered episodes (out/<id>.mp4) on YouTube, and TikTok when set, through Zernio:
// one episode per free slot in automation.json, oldest file first, then records it in ledger.json.
// Nothing happens while automation.json says "paused": true or has no zernio.accountId.
//   node ci/publish.mjs            schedule
//   node ci/publish.mjs --dry-run  only show which slot each episode would get
import fs from 'node:fs';
import path from 'node:path';
import { P, readJson, writeJson, readyEpisodes, stableUuid, zonedTime, localDay, addDays, zernio } from './lib.mjs';

const DRY = process.argv.includes('--dry-run');
const cfg = readJson(P.automation);
const lines = [];
const say = (l) => { console.log(l); lines.push(l); };
const finish = (code) => {
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.map((l) => `${l}\n`).join(''));
  process.exit(code);
};

if (cfg.paused) { say('⏸ Paused (automation.json "paused": true): nothing was scheduled.'); finish(0); }
if (!cfg.zernio?.accountId) { say('⏸ No channel yet (automation.json zernio.accountId is empty): nothing was scheduled.'); finish(0); }

const ledger = readJson(P.ledger, { posts: [] });
const tz = cfg.timezone;
const taken = new Set(ledger.posts.map((p) => p.scheduledFor));
const perDay = {};
for (const p of ledger.posts) { const d = localDay(new Date(p.scheduledFor), tz); perDay[d] = (perDay[d] ?? 0) + 1; }
function nextSlot() {
  const today = localDay(new Date(), tz);
  for (let i = 0; i < 14; i++) {
    const day = addDays(today, i);
    if ((perDay[day] ?? 0) >= cfg.maxPerDay) continue;
    for (const hhmm of cfg.slots) {
      const t = zonedTime(day, hhmm, tz);
      if (t.getTime() >= Date.now() + cfg.minLeadMinutes * 60000 && !taken.has(t.toISOString())) return { iso: t.toISOString(), day };
    }
  }
  return null;
}

function postBody(ep, videoUrl, scheduledFor) {
  const description = ep.description ? `${ep.description}\n\n${ep.hashtags ?? cfg.hashtags}` : `${ep.title}\n\n${ep.hashtags ?? cfg.hashtags}`;
  const platforms = [{ platform: 'youtube', accountId: cfg.zernio.accountId, platformSpecificData: { title: ep.title, visibility: cfg.youtube.visibility, categoryId: cfg.youtube.categoryId, madeForKids: false } }];
  if (cfg.tiktok?.accountId) platforms.push({ platform: 'tiktok', accountId: cfg.tiktok.accountId, customContent: `${ep.title}\n\n${(ep.hashtags ?? cfg.hashtags).replace(/#shorts\b\s*/gi, '').trim()}` });
  return {
    content: description, mediaItems: [{ type: 'video', url: videoUrl }], scheduledFor, tags: ep.tags ?? cfg.youtube.tags, platforms,
    ...(cfg.tiktok?.accountId ? { tiktokSettings: cfg.tiktok.settings } : {}),
  };
}

let ok = 0, failed = 0;
for (const f of readyEpisodes()) {
  const ep = readJson(f);
  const mp4 = path.join(P.out, `${ep.id}.mp4`);
  if (!fs.existsSync(mp4)) { say(`- ${ep.id}: not rendered in this run, waits`); continue; }
  const slot = nextSlot();
  if (!slot) { say('✗ no free slot in the next 14 days'); break; }
  say(`■ ${ep.id} → ${slot.iso} ("${ep.title}")`);
  if (DRY) { taken.add(slot.iso); perDay[slot.day] = (perDay[slot.day] ?? 0) + 1; ok++; continue; }
  try {
    const size = fs.statSync(mp4).size;
    const pre = await zernio('POST', '/media/presign', { body: { filename: `${ep.id}.mp4`, contentType: 'video/mp4', size } });
    const put = await fetch(pre.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: fs.readFileSync(mp4) });
    if (!put.ok) throw new Error(`upload PUT -> ${put.status}`);
    const json = await zernio('POST', '/posts', { headers: { 'Idempotency-Key': stableUuid(ep.id) }, body: postBody(ep, pre.publicUrl, slot.iso) });
    const postId = json?.post?._id ?? json?._id;
    if (!postId) throw new Error(`no post id in the answer: ${JSON.stringify(json).slice(0, 200)}`);
    ledger.posts.push({ id: ep.id, title: ep.title, scheduledFor: slot.iso, postId, createdAt: new Date().toISOString() });
    writeJson(P.ledger, ledger);
    taken.add(slot.iso); perDay[slot.day] = (perDay[slot.day] ?? 0) + 1; ok++;
    say(`   ✓ scheduled (post ${postId})`);
  } catch (e) { say(`   ✗ ${e.message}`); failed++; break; }
}
say(`${DRY ? 'Dry run: ' : ''}${ok} scheduled${failed ? `, ${failed} failed` : ''}.`);
finish(failed ? 1 : 0);
