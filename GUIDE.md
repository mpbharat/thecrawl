# How this game is built — a field guide

This repo is a complete, working browser ARPG you can read end to end. This
guide names the patterns that made it buildable by a tiny team, and points at
the files where each one lives. It will not walk you through them line by
line — the code is right there, and reading working code is the whole point.

## The one-sentence architecture

A static site — no build step, no bundler — where `index.html` boots a
PlayCanvas scene, `src/` is plain ES modules, and every piece of content
(dialogue, voice lines, encounters) is data keyed by a stable id.

Start reading in this order: `index.html` → `src/carl-player.js` (the
player/director hub) → any `src/sequences/*.js` scene file.

## Patterns worth stealing

**1. Author against ids before assets exist.** Every voice line is wired to a
stable id (`vo_a3_mor_urn`); a missing file plays as silence, a landed file
plays with zero code changes. Scenes get authored weeks before their audio is
recorded, and audio drops in without touching a scene again. The same idea
runs through models and textures (placeholder → real swap under a stable
name). Look at how `src/sequences/act3-guild.js` calls lines it cannot know
exist yet.

**2. One conductor per act, or your audio fights itself.** Early on, three
independent systems all "helpfully" played audio around the same moment —
cards, ambient callouts, scripted VO — and cut each other constantly. The fix
was structural, not volume tweaks: one flow owns every line in an act
(`src/sequences/act1-audio.js`), everything else defers to a single
`stageBusy()` gate, and world events may interrupt the conductor — never race
it. If two systems can speak at once, you have already lost.

**3. Scenes are chained promises with escape hatches.** Each scene exposes a
done-flag and a pickup hook for the next one; a `?sandbox=1` query skips the
whole chain for testing. The biscuit gag in Act 3 shows a useful trick: the
choice menu is real UI, but the world resolves it from outside — presentation
and authority are separate.

**4. Destroyed variants are authored in place.** Every crushed/broken prop
mesh shares its origin and footprint 1:1 with its intact sibling, so gameplay
"destroys" things by swapping meshes at the same transform. No physics, no
repositioning, no per-swap tuning. Watch the dozer plow parked cars in
`src/dozer.js`.

**5. Set pieces are scripted freight trains.** The dozer chase has no
pathfinding and no vehicle physics: fixed waypoints at 1.15× your run speed, a
kill volume in front of the blade, and one survival read at the junction.
Tension is authored, not simulated — and it is verifiable in a headless test
because it is deterministic.

**6. Verify headless or drown in manual testing.** The game exposes debug
handles (`window.__carl`, `window.__dozer`, `window.__act1`) so a scripted
browser can boot the page, run an entire episode, and assert on state — every
push is verified this way before it lands. Two hard-won rules: pace scripted
dialogue-advances to real line durations, not button-mash speed; and when you
replace placeholder audio, grep for your stand-in comments — wired ids upgrade
themselves, explicit stand-in calls do not.

**7. QA audio with a transcription model.** Run speech-to-text over every
sound that plays near dialogue. It catches what tired ears miss — we found a
"hit" sample that was secretly a voice saying "one", and cut ambience takes
whose gibberish transcribed as words.

## What we'd tell past us

- Data-key everything from day one. Renaming ids later is archaeology.
- The 2-minute rule: if verifying a change takes longer than making it,
  build the harness first.
- Cel-shading hides texture sins; silhouette and read matter more than
  detail. Spend art time where the camera actually is.
- A follower companion needs an acting API (`act / release / setVisible`),
  or every cutscene will fight her AI for control.

## Making your own

Fork the shape, not the content: the loop of
*stable ids → placeholder assets → headless verification → swap in real
assets* works for any small team building something too big for itself. The
world, characters, and story here belong to Matt Dinniman — go read the
books, then go build your own thing.
