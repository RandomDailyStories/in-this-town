#!/usr/bin/env node
// First job of a cloud render: checks the episodes, makes each one's voice, word times and sound
// once (work/<id>/timeline.json + audio.wav), and splits its frames into pieces that many machines
// draw at the same time. Writes the list of pieces for the GitHub Actions matrix.
//   node ci/plan.mjs episodes/a.json episodes/b.json    these episodes
//   node ci/plan.mjs --ready                            every "ready" episode not published yet
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, P, readyEpisodes } from './lib.mjs';
import { validateEpisode } from './validate.mjs';

const args = process.argv.slice(2);
const files = args.includes('--ready') ? readyEpisodes() : args.filter((a) => !a.startsWith('--')).map((f) => path.resolve(ROOT, f));
const out = (k, v) => { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); console.log(`${k}=${v}`); };

const pieces = [], ids = [];
let bad = 0;
for (const f of files) {
  const { errors, ep } = validateEpisode(f);
  if (errors.length) { console.log(`✗ ${path.relative(ROOT, f)}`); errors.forEach((e) => console.log(`   ✗ ${e}`)); bad++; continue; }
  const work = path.join(P.work, ep.id);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'renderer', 'render.mjs'), f, '--prepare', work], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) { console.log(`✗ ${ep.id}: preparing the voice failed`); bad++; continue; }
  const tl = JSON.parse(fs.readFileSync(path.join(work, 'timeline.json'), 'utf8'));
  for (const c of tl.chunks) pieces.push({ id: ep.id, idx: String(c.idx).padStart(3, '0'), from: c.from, to: c.to });
  ids.push(ep.id);
}
out('ids', JSON.stringify(ids));
out('pieces', JSON.stringify(pieces));
out('count', String(pieces.length));
if (pieces.length > 256) { console.log('✗ more than 256 pieces: render fewer episodes at once'); process.exit(1); }
process.exit(bad ? 1 : 0);
