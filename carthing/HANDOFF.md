# Handover: put the fox and coffee buddy into the app

## Decided
- Buddy: **fox with coffee** (`who: "both"`), "for now". Assume both devices.
- Look: the second, cleaner redraw in `avatar-lab/`. The first eight mock-ups are dropped.

## What exists
- `avatar-lab/studio.js`: all the art, drawn in code, no build step.
  `Studio.draw(canvas, { who: "both", scene, t })`, grid 267x160, shown at 3x
  (CSS width 100.125%, `image-rendering: pixelated`). 16-frame loop, about one
  tick per 130 ms. `Studio.split(scene)` says if the right half holds information.
- `avatar-lab/index.html`: preview page, and the reference for the text laid over
  the art (all values on it are made up).
- Scenes: work, needs, done, commute, match, music, focus, break, sleep.

## Status (update)

**Done (on a PC, in Chrome):** the buddy is built into every screen.
- `avatar-lab/studio.js` has a `calm` option plus `idle` and `hello` scenes;
  `Studio.sheets` lists the 22 sheets. `tools/render-buddy.js` writes them to
  `app/buddy/`.
- `app/js/buddy.js` (`CT.buddy`) plays them on one canvas behind the screens.
  Each screen has `scene()`; `main.js` applies it. Umbrella rule is
  `CT.umbrellaDue`; the scarf/headphones follow live match / playing music.
- All screens re-laid out around the fox; focus gained the coffee-break flow;
  timers hold the screen (`busy()`).
- `hub/hub.py` now filters Notification types and catches AskUserQuestion /
  ExitPlanMode.
- `tools/screenshots.js` checks scenes, layout, flows; `docs/screens/` is fresh.

**Remains:** nothing has run on a real Car Thing. Still unknown: its speed
with the sheets, key codes, Bluetooth. Spotify live hookup (phase 2) and cloud
sessions (phase 3) are not started. The hooks snippet in
`hub/claude-hooks.json` is unchanged and still correct.

(The list below is the original brief, kept for reference.)

## To build
1. A shared buddy layer in `app/` that draws behind or beside each screen's real data.
2. Scene mapping: Claude working/needs_you/done -> work/needs/done; commute screen
   -> commute; chelsea -> match; spotify -> music; focus -> focus; night -> sleep.
   `break` has no screen yet. Idle also has no scene yet.
3. Show the umbrella only when rain is due, and the scarf only when a match is on.
   studio.js draws both unconditionally for those scenes.
4. Keep the real screens' dial and button behaviour.

## Check, not yet verified
- The preview sizes text in `cqw` units. The device's browser version is unknown;
  the screen is a fixed 800x480, so plain px (1cqw = 8px) is safer.
- Drawing a new frame took about 15 ms in the build container; cached frames are
  near free. The device is much weaker: measure, and pre-render if needed.
- The frame cache holds up to 200 frames (roughly 34 MB). Lower it on the device.
- Nothing has run on a real Car Thing.

## Also outstanding
- `hub/hub.py` maps every `Notification` hook to `needs_you`, including ones such
  as `auth_success`. Filter on `notification_type` (check current hook docs).

## Rules
- The repo is public. Home dock, station, phone address and hub token stay in the
  git-ignored files only.
- Original art only: do not copy itsrillo's character, layout or assets.
- Work on branch `claude/hopeful-sagan-xv2er2`. No pull request unless asked.
- The user is not a developer: plain language, numbered steps.

## Fun extras (29 Dec 2026)
- `app/js/fx.js`: effects drawn over the fox, under the text (streamers, confetti,
  snow, hearts, fireworks). `app/js/eggs.js`: when they happen, hats, boops, quips.
- Goal detection is `CT.chelseaScored` in `sources.js`. Tested with made-up matches
  only: it has not yet been seen working on a real goal.
