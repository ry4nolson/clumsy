# Demo Video Style Guide

How we make product demo videos. Written from the Clumsy feature demo. Hand this file to whoever (or whatever) is making the next one.

The reference cut and the recording pipeline are not in this repo yet. They live in `~/Developer/clumsy-demo/` (`clumsy-feature-demo.mp4` and `demo/`).

## 1. What this is

A software demo. Real app, real clicks, real output. A dry narrator who knows the trade.

It is not:

- An infomercial. No "but wait", no problem-actor flailing, no testimonial.
- A pitch. No pricing, no "free", no seat or license talk, no cost comparisons.
- A comparison. Never name or show another company's product.
- A tutorial. We show that a feature exists and works. We don't teach every option.

## 2. Format

| Setting | Value |
|---|---|
| Length | 2:00 hard cap (119.9s). Shorter is fine. |
| Output | 1920x1080, 30fps, H.264 (crf 17), AAC 160k, loudness -16 LUFS |
| Capture | 1440x810 viewport at 2x device scale, downscaled to 1080p |
| Pace | 8 to 13 features. Roughly 5 to 15 seconds each. |
| Deliverables | Narrated cut, plus a captions-only silent cut |

The video must work with the sound off. Captions carry it alone.

## 3. Structure

1. **Intro card** (4 to 7s). App icon, name, one-line descriptor, one dry line, feature chips.
2. **Numbered scenes.** One feature per scene. Caption pill shows the number.
3. **Outro card** (4 to 5s). One dry sign-off, one true technical fact, where to get it.

Order scenes the way the work actually happens. For Clumsy: open, set scale, measure, mark up, count, list and export, then the revision shows up and you compare. Each scene should leave something on screen the next one uses.

## 4. Voice and tone

Deadpan. Sarcastic about the industry and the paperwork, never about the user. The product is treated as competent and unremarkable. The joke is always the job, not the software.

Rules for a line:

- Lead with the feature name. Then what it does. Then, optionally, one dry aside.
- Short sentences. Fragments are fine. "Length. Forty-four feet. The drawing agrees."
- One joke per scene at most. Some scenes get none.
- Use real numbers that appear on screen. If the narrator says 560 square feet, the screen says 560.
- Use the trade's own words: conduit, change order, takeoff, cubic yards.
- No hype words. No "powerful", "seamless", "effortless", "game-changing", "simply", "just".
- No exclamation marks. No questions to the viewer.
- No claims we can't show in the same scene.

Lines that set the register:

- "Note one says: do not scale drawings. We're about to."
- "Calibrate off a dimension you trust. If there is one."
- "No protractors were harmed."
- "The takeoff, minus the spreadsheet archaeology."
- "Seats twelve, allegedly."

Running gags are allowed if they pay off. The Clumsy cut admits up front that the narrator is a computer, returns to it once mid-video, and closes on it.

## 5. Narration

- **Voice:** ElevenLabs "The Modern Atlanta Professional" (`v83Ges5io4UZLSWuJvyj`), model `eleven_multilingual_v2`, slowed to 0.9x in post. It reads fast out of the box.
- **Budget:** about 2.5 words per second at that tempo. Total narration must leave at least 0.6s of air per scene. For a 2:00 cut with 15 clips that means 110s of voice at most. Aim for 95 to 100.
- **One clip per scene.** Never one long take. Scenes get retimed individually.
- **Voice starts 0.3s after the scene starts.** The picture leads, the voice follows.
- **Write for the ear.** Spell out numbers ("one hundred thirty-five degrees"). Write URLs the way they're said ("get clumsy, dot app"). Check acronyms after rendering.
- **Captions are not the transcript.** The caption is the short version of the line. Same joke, fewer words.
- **The key** lives in the macOS Keychain (service `elevenlabs-api-key`). Scripts read it at run time. It never goes in a file, a log, or a chat. A full render is about 1,700 characters. Raw clips are cached, so re-timing costs nothing.
- **Library voices** must be added to the key owner's account before the API will accept the voice ID.

## 6. On-screen graphics

Everything is an overlay injected over the real app. Nothing is composited later.

**Caption pill.** Bottom center, 30px up. Dark (`rgba(18,18,22,.9)`), 16px radius, one line, never wraps.

- Number badge: 12px bold, dark text on an orange-to-pink gradient (`#ffa94d` to `#ff5f7a`).
- Title: 22px, weight 700. The feature's real name as it appears in the app.
- Subtitle: 16.5px, 80% white. One sentence.

**Cursor.** A drawn cursor, 26px, with a soft shadow. Always visible in scenes, hidden on cards. It moves on eased paths, never teleports.

**Click ring.** 44px orange ring (`rgba(255,122,26,.95)`) that pulses on every click. If an interaction has no real click (a native select, a keyboard shortcut), fake the ring so the viewer still sees where the action is.

**Cards.** Full-frame dark radial gradient (`#26262d` to `#0c0c0f`). App icon 132px, name 68px weight 800, gradient subtitle 28px, body 20px at 72% white. Intro adds a row of feature chips. Half-second fade in and out.

**Type.** System font stack. No custom fonts.

Don't add: zooms, pans, arrows, callout boxes, lower thirds, transitions between scenes, background music, or sound effects.

## 7. The sample file

Build a purpose-made file for the demo. Don't use a customer's.

- It should look like the real thing the audience works with every day.
- Fictional names only. A little humor in them is good (the Clumsy plan is for the Texas Beard Company and was checked by "Nobody Yet").
- Plant the punchlines in the file. If the narrator jokes about note 1, note 1 has to be there and legible.
- Design it so the numbers come out clean: 44 feet, 560 square feet, 135 degrees.
- If a feature compares versions, build both versions and make the differences few and obvious.
- Generate it from a script so it can be rebuilt.

## 8. Recording rules

- **Everything on screen is real.** No mocked UI, no edited frames. If the app does something awkward, route around it or fix the app. Log the awkward thing as a bug.
- **Scripted, not performed.** A browser automation drives the app so every take is identical and re-recordable.
- **Legibility first.** If the text that matters isn't readable at 1080p, zoom the app, not the video.
- **Let results land.** Hold on the result of each action before moving on. The hold is where the narration finishes.
- **Start clean.** Fresh state every take. No leftover panels, selections, or unsaved markers unless the scene needs them.
- **One idea per scene.** If a scene needs two captions, it's two scenes.

## 9. Timing method

The voice sets the clock. The picture is fitted to it.

1. Write the lines. Render the clips. Measure each one.
2. Each scene's final length is the larger of (voice + 0.6s) and its natural action length, scaled so the total hits the cap.
3. Record with per-scene tempo and end-of-scene holds so each scene lands near its target.
4. Retime each scene's frames to hit its target exactly. Keep the retime under about 1.25x so cursor motion still looks natural.
5. Place each clip at scene start + 0.3s. Mix, then normalize loudness.

If a scene needs more than 1.25x to fit, cut words. Don't speed it up.

## 10. Checklist before sending

- [ ] Total length at or under the cap
- [ ] Every clip ends before its scene does
- [ ] Every number spoken matches the number on screen
- [ ] Captions read correctly with the sound off
- [ ] No pricing, no competitor names, no hype words
- [ ] No real customer data or real people's names
- [ ] Intro and outro cards hold long enough to read
- [ ] Someone has actually listened to it start to finish
- [ ] Dev server stopped, scratch frames deleted

## 11. Making the next one

Files in `~/Developer/clumsy-demo/demo/`:

| File | Job |
|---|---|
| `plan.mjs` | Generates the sample PDFs |
| `vo.mjs` | Narration lines, ElevenLabs render, clip measurement |
| `rec.mjs` | Overlay, cursor driver, frame capture, retime, encode |
| `demo.mjs` | The scene script and timing plan |
| `lib.mjs` | Shared paths and browser launch |

Steps:

1. Write the scene list and lines in `vo.mjs`. Run `node vo.mjs` and check the total.
2. Write the scenes in `demo.mjs`. Iterate with `FAST=1 node demo.mjs` (no holds, no narration).
3. Serve the app on port 1437, then run `node demo.mjs` for the real take.
4. Check sync and frames. Copy `take.mp4` out. Delete the scratch frames.

To change a single line, edit it and run `node vo.mjs atlanta 0.9 <scene>`. Only that clip is re-rendered. Then re-record.
