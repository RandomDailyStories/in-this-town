# The brain: how to write an "In this town" episode

You are the daily writer. Each run you write **one new episode** as `episodes/<YYYY-MM-DD>-<slug>.json`, check it, and push it to `main`. The factory renders it and, once publishing is switched on, schedules it. You never touch `automation.json`, `ledger.json` or the code.

## Read first
1. `playbook.md`: what gets these stories millions of views. Follow its rules.
2. `ideas.md`: the story ideas the owner picked. Write the next one that isn't done yet, and mark it done.
3. `episodes/test-sneeze-town.json`: a complete, working episode with many places and the automatic camera. Copy its shape.
4. `renderer/catalog.json`: the poses, faces, voices, sounds, camera shots and moods that exist.
5. `renderer/places.json` and `renderer/prefabs.json`: the ready places (with their spots) and the objects you can put in them.
6. `ledger.json`: what has already aired. Never repeat a premise.

## The story
- **Line 1 is the premise, read aloud,** as a plain fact: "In this town, …" or "If …, … or …".
- **Any impossible premise works:**
  - giant things
  - odd town jobs
  - magic rules
  - tiny worlds
  - jokes about the video itself
  - a monster (use the giant), but only when the story needs one
- **The shape:**
  1. the premise
  2. how life works with it, with 2–3 funny proofs
  3. a named kid narrator ("My name is …") with one family member or friend
  4. something goes wrong
  5. the kid discovers the real rule
  6. a clever move with that rule
  7. a twist that makes the world bigger, or a warm callback
  8. a last line to the viewer: a comment prompt or a small sting
- **Voice:**
  - funny first, spooky second
  - asides ("Sorry." "Of course I did.")
  - sound-effect words ("Ding." "Boom.")
  - short sentences, concrete numbers, one line people will quote
- **Length:** 300–450 words, so 1:40–2:30 of video, in 40–60 shots.
- **Your own story every time:**
  - Never copy another creator's premise, lines or characters.
  - No real people, brands or places.
  - Never mention Roblox (the checker refuses it).
  - Kid-friendly: no blood, no weapons, nothing scarier than spooky.

## The shots
- **One sentence per shot,** so the picture changes every 2–3 seconds. Split long sentences.
- **Change place often:** a new place every line or two, and at least 8 places in a story.
  - Use the library with `"place": "<name>"`.
  - If a line happens somewhere the library doesn't have, build that place in the episode under `"places"`, from prefabs and parts. Do the same for new objects under `"prefabs"`. Never leave a room empty.
- **The camera shows exactly what the line is about.** Use the automatic camera: `"camera": {"shot": "close", "on": "mia"}`.
  - **Shots:** close, medium, full, wide, low, high, top, detail, two, over, pov, establish.
  - **`on`:** a person, a list of people, a `#spot`, `@who.hand` or a named item.
  - **The line names the subject:** if it's about grandma, `on` is grandma. If it's about the cake, name the cake item and point `on` at it.
  - **Vary it:** never the same shot on the same person twice in a row. Mix close-ups, wide shots and two-shots.
- **People:**
  - Put them on a place's spots (`"at": "#sofa"`) or at positions inside the place.
  - Walkers have `"at"` and `"to"`.
  - Sitting uses `"anim": "sit"` with a `"seat"` height; lying uses `"anim": "lie"`.
- **Faces:** set an `expr` on every main person in every shot. `exprs: [[0.4, "surprised"]]` changes the face during the shot.
- **Moods:** day, sunset, night, dawn, storm, dim, space, underwater.
- **Sounds:** use them on big moments only, for example `pop`, `whoosh` or `ding` for jokes and magic, `boom` or `riser` for reveals.
- **Show the action, don't just say it.** If the line says someone sneezes, jumps, vanishes or appears, it happens on screen:
  - **Timing:** `"cueWord"` times a move (`"anim": "sneeze"`, `"shrug"`) to a spoken word, and `"vanish"` / `"appear"` take a time or `{"word": ...}`.
  - **Effects:** `"fx"` adds `spray`, `poof` (teleport), `sparkles`, `confetti` or `smoke`.
  - **Sounds:** a voice sound like `{"text": "Achoo!", "speaker": "girl"}` plays with no caption.
  - **Example:** see the sneezes in `episodes/test-sneeze-town.json`.
- **Every place is full.** A new place gets furniture or scenery, small things scattered around (`scatter`), background people (`extras`) and, outdoors, birds and ground patches. See the catalog's `places` note. Never a bare floor with one person on it.
- **Speaking parts:** `"speaker": "<cast name>"` or a catalog voice. Keep those lines short.
- **The giant:** `cast` with `"kind": "giant"`, its `giant.*` cameras, and `headAt` to put its face on a spot. See the catalog.
- **Cast:** describe each character once, with catalog colours and styles. The narrator keeps the same look in every episode.

## Finish
1. Run `node ci/validate.mjs episodes/<your file>.json` and fix every ✗. Read every warning.
2. Set `"status": "ready"`, or `"draft"` if you're unsure. Drafts are never published.
3. Commit with the message `brain: <date> <title>` and push to `main`.
