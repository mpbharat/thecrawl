// ---------------------------------------------------------------------------
// ACT 1 — The Descent: audio flow (RON-act1-audio-wiring handoff).
// Runs once on the slice map, kicked by the first user gesture (the Web
// Audio unlock). Lines are SERIALIZED through audio.voice() so nothing
// talks over anything — comic spacing per ACT1-SPEC §4.
//
// PLACEHOLDER AUDIO, STABLE IDS (RectoR performance pipeline will re-render
// under the same names — wire timing loosely, do not polish to the ms):
//   vo_a1_sys_interface, vo_a1_sys_ach_stairs, vo_a1_sys_ach_pet,
//   vo_a1_sys_ach_pants
// Everything else in this flow is RectoR-passed FINAL audio.
// Subtitle wording = RectoR's redlines (the audio matches these exactly).
// ---------------------------------------------------------------------------

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function startAct1Audio({ system, audio, anchor, dialogue, combat, achievements }) {
  let started = false;
  let aborted = false;   // interrupt(): world events (first-goblin parley) outrank the broadcast

  // THE ONE CONDUCTOR (RectoR 2026-07-29). Every Act-1 card and voice line is
  // in THIS chain, each step awaited — nothing plays in parallel. intro.js no
  // longer emits its own Act-1 cards/barrage, and ambient room/zone narration
  // in carl-player defers until window.__act1.flowDone flips true.
  async function flow() {
    await wait(1400); // let arrival breathe (title/entrance beat)

    // 1. ANNOUNCER debut boom — her first line before Donut ever speaks
    system.notify({ type: 'announcer', title: 'CRAWL DAY ONE, CRAWLERS!', body: 'The floor is OPEN! Ohhh, I have a GOOD feeling about this batch!', ttl: 9500 });
    await audio.voice('ann_flooropen');
    await wait(700);

    if (aborted) return;
    // 2. The System's greeting + Carl's inner voice (moved from intro.js so
    //    they can't overlap the announcer)
    system.notify({ type: 'system', title: 'Welcome, Crawler!', body: 'Say hello to Floor One. It has been SO looking forward to meeting you.' });
    await wait(2600);
    system.carl('Warm. Bright. Deep underground. Every single part of that math was wrong.');
    await wait(2400);

    if (aborted) return;
    // 3. Movement legalese (FINAL take)
    system.message('Moving is simple: pick a destination and go. Borant is not liable for destinations picked poorly.', 'Interface: Movement');
    await audio.voice('vo_a1_sys_movement');
    await wait(1000);

    if (aborted) return;
    // Legacy Act-1 unlocks: STATE ONLY (silent) — their jokes are retold by
    // the VO barrage below; playing both sets was a duplicate cacophony.
    if (achievements) {
      ['crazy_cat_lady', 'no_pants', 'unarmed', 'empty_pockets', 'loner']
        .forEach((id) => achievements.unlock(id, { silent: true }));
    }

    if (aborted) return;
    // Achievement barrage — 1.25s comic spacing between card+line pairs.
    // (System achievement register; PLACEHOLDER audio, stable ids.)
    const barrage = [
      ['Took The Stairs', "Most take the stairs. The ones who didn't are more interesting.", 'vo_a1_sys_ach_stairs'],
      ['Pet Parent', 'You brought a dependent into a death dungeon. Bold.', 'vo_a1_sys_ach_pet'],
      ['No Pants, No Problem', 'Reward: our respect. Redeemable nowhere.', 'vo_a1_sys_ach_pants'],
    ];
    for (const [title, body, vo] of barrage) {
      if (aborted) return;
      system.achievement(title, body);
      await audio.voice(vo);
      await wait(1250);
    }

    if (aborted) return;
    // Interface active (PLACEHOLDER audio, stable id)
    system.message('Your interface is now active. Most crawlers figure out the menus in a day. The others make wonderful television.', 'Interface Active');
    await audio.voice('vo_a1_sys_interface');
    await wait(1500);

    if (aborted) return;
    // Carl reacts to the collapse timer (FINAL take) — ambient portrait chip
    if (dialogue) {
      dialogue.chip('carl', 'Five days?! The whole floor eats itself in five days. ...Fantastic.',
        { expr: 'shocked', vo: 'vo_a1_carl_fivedays', audio });
      await wait(6000); // let the chip's VO land before the closing cards
    } else {
      system.carl('Five days?! The whole floor eats itself in five days. ...Fantastic.');
      await audio.voice('vo_a1_carl_fivedays');
    }

    if (aborted) return;
    // Closing cards (moved from intro.js — same conductor, same chain)
    system.warning('Survival Forecast', 'Our analysts give you three days. The optimists give you four. The audience is betting on two.');
    await wait(3000);
    system.quest('Find the Stairs Down', 'Descend before this floor collapses. The floor is very much going to collapse.');
    await wait(1200);
    system.carl('Okay, Carl. Pants first. Then the apocalypse.');

    // Conductor done — ambient room/zone narration may speak now.
    if (typeof window !== 'undefined' && window.__act1) window.__act1.flowDone = true;
  }

  // distant goblin ambience: quiet one-shots, pre-muffled files, sfx bus
  // (NOT the VO bus — these must never duck or cut a spoken line).
  // Starts as soon as Carl steps onto the walkway (through the gateway arch):
  // first bark lands within a few seconds of arrival, then random 20–45s.
  const WALKWAY_Z = -56; // world z: the thoroughfare mouth (arch) onward
  let onWalkway = false, nextBarkAt = 0;
  // amb2 CUT from rotation (RectoR 2026-08-02): its gibberish syllables read
  // as a voice saying "one one" during the fight — whisper QA confirms
  // word-like content ("what what?"). Needs a wordless re-roll before rejoin.
  const AMB_POOL = ['gob_amb1', 'gob_amb3'];
  const playAmb = () => audio.play(AMB_POOL[Math.floor(Math.random() * AMB_POOL.length)], { vol: 0.35 });
  function startAmbience() {
    setInterval(() => {
      const near = anchor.getPosition().z > WALKWAY_Z;
      const now = performance.now();
      if (near && !onWalkway) {
        onWalkway = true;
        nextBarkAt = now + 1500 + Math.random() * 2500; // welcome bark, seconds after arrival
      }
      if (!near) { onWalkway = false; return; }
      if (now >= nextBarkAt) {
        // only chatter while goblins are actually alive to make it — a dead
        // arena is silent (RectoR 2026-07-24)
        const goblinsAlive = !combat || combat.enemies.some((e) => e.alive && !e.boss);
        if (goblinsAlive) playAmb();
        nextBarkAt = now + 20000 + Math.random() * 25000;
      }
    }, 1000);
  }

  // Triggered EXPLICITLY when the player enters the dungeon (after the fan-game
  // screen + Enter), NOT on the first user gesture — otherwise the BEGIN click
  // that starts the Act-0 comic kicks this whole flow off UNDER the comic
  // (RectoR 2026-07-28). Idempotent.
  function begin() {
    if (started) return;
    started = true;
    if (typeof window !== 'undefined') window.__act1 = Object.assign(window.__act1 || {}, { started: true, flowDone: false });
    flow().catch((e) => {
      console.warn('[act1] audio flow error:', e);
      if (typeof window !== 'undefined' && window.__act1) window.__act1.flowDone = true; // never leave narration gated
    });
    startAmbience();
  }
  return {
    begin,
    /** World preemption: stop the remaining flow now (current VO line cut),
     *  free the ambient-narration gate. Idempotent. */
    interrupt() {
      if (aborted) return;
      aborted = true;
      if (audio && audio.stopVoice) audio.stopVoice();
      if (typeof window !== 'undefined' && window.__act1) window.__act1.flowDone = true;
    },
  };
}
