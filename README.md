# In this town

Short story videos in a blocky 3D style ("In this town, nobody has ever been outside..."). They are written as JSON, drawn by three.js in headless Chrome, narrated by a free text-to-speech voice, and rendered in the cloud on GitHub Actions. No GPU and no paid video AI are needed.

**Publishing is switched off.** Nothing is scheduled anywhere until the owner turns it on (see the end of this file).

## How it works
| Part | What it does |
|---|---|
| `episodes/*.json` | One episode each: cast, shots (set, narrator line, camera, actors, props, sounds). `status`: `draft`, `ready` or `test` (never published). |
| `renderer/` | `render.mjs` makes the voice (Kokoro) and the word times (Whisper), mixes in the music, then has Chrome draw every frame (`web/engine.js` with the automatic camera, `web/places.js`, `web/parts.js`, `web/kit.js` characters, `web/giant.js`, the older `web/sets.js`), with the sentence on top and the spoken word big and yellow in the middle. |
| `renderer/catalog.json` | Poses, faces, voices, sounds, camera shots, moods, the giant, the older sets and presets. |
| `renderer/places.json`, `renderer/prefabs.json` | 19 ready places (with spots and views) and 89 objects, all built from simple parts. An episode can add its own. |
| `music/` | The music track. Not in the repo, because it is licensed music; without it the renderer plays a generated piano. |
| `ci/validate.mjs` | Checks episodes against the catalog. |
| `ci/plan.mjs`, `.github/workflows/render.yml` | The cloud render. One job makes the voice, then up to 20 machines draw about 8 seconds of video each, then one job glues the pieces. A one-minute video takes about 10–15 minutes. |
| `ci/publish.mjs`, `.github/workflows/factory.yml` | Schedules finished videos on YouTube (and TikTok) through Zernio, one per free slot in `automation.json`, and records them in `ledger.json`. |
| `BRAIN.md` | Instructions for the daily writer (a Claude routine) that adds one episode a day. |

## Run it on a PC
Needs Node 24 and Google Chrome.
```
npm install
node ci/validate.mjs
node renderer/render.mjs episodes/test-the-big-door.json --stills shots   # one picture per shot -> tmp/stills/
node renderer/render.mjs episodes/test-the-big-door.json                  # the whole video -> out/
```

## Render in the cloud
Go to Actions > **render** > Run workflow and give an episode file. The video appears under that run's **Artifacts** for 7 days. This never posts anything.

## Turning publishing on (owner only)
1. Add the Zernio key as a secret: Settings > Secrets and variables > Actions > New repository secret, named `ZERNIO_API_KEY`. **Keys never go in a file in this repo.**
2. In `automation.json`:
   - set `zernio.accountId` (and `tiktok.accountId`, if you use TikTok)
   - set the slots
   - set `"paused": false`
3. From then on, every push that adds a `ready` episode renders it and schedules it.
