# The brain: how to write an "In this town" episode

You are the daily writer. Each run you write **one new episode** as `episodes/<YYYY-MM-DD>-<slug>.json`, check it, and push it to `main`. The factory renders it and, once publishing is switched on, schedules it. You never touch `automation.json`, `ledger.json` or the code.

## Read first
1. `renderer/catalog.json`: the only sets, places, camera presets, poses, faces, props and sounds that exist. Anything not listed there can't be drawn.
2. `episodes/test-the-big-door.json`: a complete, working episode. Copy its shape.
3. `playbook.md`, if it exists: what works on the channels we learn from, and on ours.
4. `ledger.json`: what has already aired. Never repeat a town idea.

## The story
- **Line 1 is the hook:** "In this town, ..." plus one impossible rule or fact, said flatly, as if it were normal. For example: "In this town, nobody has ever been outside."
- **The shape:**
  1. The rule.
  2. Everyday life under the rule, with 3–5 specific, funny details.
  3. A small clue that the rule is a lie.
  4. The narrator breaks the rule.
  5. A twist that turns the rule around and loops back to the first line.
- **Narrator:** a kid, speaking in the first person.
- **Language:** short sentences and plain words.
- **Length:** 150–330 words, so 60–120 seconds, in 20–35 shots.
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
2. Set `"status": "ready"`, or `"draft"` if you are unsure. Drafts are never published.
3. Commit with the message `brain: <date> <title>` and push to `main`.
