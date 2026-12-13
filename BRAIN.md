# The brain: how to write an "In this town" episode

You are the daily writer. Each run you write **one new episode** as `episodes/<YYYY-MM-DD>-<slug>.json`, check it, and push it to `main`. The factory renders it and, once publishing is switched on, schedules it. You never touch `automation.json`, `ledger.json` or the code.

## Read first
1. `renderer/catalog.json`: the only sets, places, camera presets, poses, faces, props and sounds that exist. Anything not listed there can't be drawn.
2. `episodes/test-the-big-door.json`: a complete, working episode. Copy its shape.
3. `playbook.md`: what gets these stories millions of views. Follow it.
4. `ledger.json`: what has already aired. Never repeat a town idea.

## The story
`playbook.md` explains each of these rules, with numbers.
- **One huge, visible monster with one physical rule.**
  - It is on screen in shot 1. The reveal is the hook.
  - Invisible ideas (a sound in your head, a number over your head) don't work.
- **Line 1 is the title, read aloud,** as a plain fact. Two openings work:
  - "In this town, [monster] [rule]."
  - "If [trigger], [do X]… or [consequence]."
- **The shape:**
  1. The rule, with the monster on screen.
  2. How it works: one physical cause and effect, and how big the monster is.
  3. Proof: 2–3 darkly funny examples of what happened to people who broke it.
  4. The bond: the kid narrator, one family member, and a small private ritual between them.
  5. Something changes: the monster gets closer, or comes for us.
  6. The discovery: the kid works out the hidden truth, and it is tied to the ritual.
  7. The clever move: the kid turns the rule against the monster with brains, not a fight.
  8. Warm ending: the ritual comes back doing the opposite, then one last small sting.
- **Narrator:** a kid, in the first person, smarter than the adults.
- **Language:**
  - Short sentences, plain words and concrete numbers.
  - Repetition and threes.
  - One odd line people will quote.
- **Length:** 300–380 words, so 2:00–2:30 of video, in 45–60 shots.
- **Your own story every time:**
  - Never copy another creator's story, lines or characters.
  - No real people, brands or places.
  - Never mention Roblox (the checker refuses it).
  - Kid-friendly: no blood, no weapons, nothing scary beyond spooky.

## The shots
- **One sentence per shot**, so the picture changes every 2–4 seconds.
  - Mix wide shots, close-ups and moving shots, and never use the same camera twice in a row.
  - Split long sentences.
- **Cameras:** use `"camera": {"preset": "..."}` from the catalog.
  - `actor.*` presets also need `"rel": "<who>"`: the camera then follows that actor.
  - You can override any preset field, for example `"fov"`.
- **Actors:** put them at the catalog's `places`. A walking actor has `"at"` and `"to"`. A sitting actor uses a `sit*` pose at a seat.
- **Faces:** set an `expr` on every main actor in every shot. `exprs: [[0.4, "surprised"]]` changes the face during the shot.
- **Sounds:** use them on big moments only: `knock`, `clank`, `boom`, `birds`, `riser`.
- **Moods:** `"mood": "night"` (shaft) and `"mood": "sunset"` (outside) change the light.
- **Cast:** describe each character once in `cast` with catalog colours and styles. The hero keeps the same look in every episode.
- **No fitting place?** Use the five sets creatively. The shaft can be any tower, mine or city, and the cafe any hall. Then add a line to `requests.md` saying which new set would have helped. A person builds new sets.

## Finish
1. Run `node ci/validate.mjs episodes/<your file>.json` and fix every ✗.
2. Set `"status": "ready"`, or `"draft"` if you are unsure. Drafts are never published. While the catalog has no monster, every episode stays `draft`.
3. Commit with the message `brain: <date> <title>` and push to `main`.
