import * as pc from '../../lib/playcanvas.min.mjs';
import { shake, hitStop, dashDust, dashBurst } from '../fx.js';
import { toonMaterial } from '../style.js';

// ---------------------------------------------------------------------------
// ACT 3 — The Guild (ACT3-SPEC + RON-act3-vo-ids). Runs once, when the dozer
// is wedged and Carl is inside the chamber. Beats: boiler breach (heard from
// inside) → kill-credit achievement → Mordecai debut (voiced 1-on-1) → crash
// course (unvoiced text, ids pending) → loot-box ceremony (spotlight, lid
// flip, three key pulls) → the biscuit (the choice the player never gets to
// make) → blob → "Now we wait."
//
// Voiced ids from Harry: vo_a3_mor_door (chase door beat, fired by
// carl-player), vo_a3_mor_landlord, vo_a3_carl_estatesale, vo_a3_mor_urn,
// vo_a3_sys_ach_dozer, vo_a3_sys_lootboxes, vo_a3_sys_cudgel. Unvoiced beats
// carry text only — ids can be slotted later with zero restructuring.
// Ceremony note: spec calls for TEN descending boxes; the descent-beam VFX
// is still on the asset manifest, so v1 stages the whole ceremony on the ONE
// hero box (three highlighted pulls). Upgrade path marked below.
// ---------------------------------------------------------------------------

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runAct3Guild({ app, system, audio, dialogue, achievements, mordecai, donut, anchor }) {
  const M = (window.__mordecai) || mordecai; // gesture rig
  const g = (mood) => { try { if (M) M.gesture(mood); } catch (_) {} };

  // The guild swallows the outside: the dozer's diesel fades as the scene
  // takes the stage (RectoR 2026-08-02 — no engine bed under Mordecai)
  if (window.__dozer && window.__dozer.quietEngine) window.__dozer.quietEngine(1.6);

  // --- 1-2. The BOOM: boiler breach, heard from inside -----------------------
  await wait(1800); // one breath of safety
  audio.play('slam_boom', { vol: 1.0, rate: 0.72 }); // muffled through the door
  shake(0.5, 0.7);
  hitStop(app, 140, 0.1);
  const doorPos = new pc.Vec3(24, 0.6, 84); // the guild door, from inside
  dashDust(doorPos); dashDust(new pc.Vec3(26, 1.2, 84)); dashDust(new pc.Vec3(28, 0.4, 85));
  if (donut) donut.act('hit_l'); // she does NOT like that
  await wait(1400);
  system.notify({ type: 'achievement', title: 'It Was Like That When I Got Here', body: 'A city boss died because you ran away well. Kill credit is kill credit.', ttl: 6500 });
  audio.voice('vo_a3_sys_ach_dozer');
  if (achievements) { try { achievements.unlock('dozer_kill', { silent: true }); } catch (_) {} }
  await wait(3000);

  // --- 3. Mordecai debut (voiced 1-on-1) -------------------------------------
  g('angry');
  await dialogue.say('mordecai', "A human. The floor's barely open and you've already found the one door with a landlord.", { expr: 'lecture', vo: 'vo_a3_mor_landlord', audio });
  await dialogue.say('carl', 'Nice place. Very... estate sale.', { expr: 'smirk', vo: 'vo_a3_carl_estatesale', audio });
  g('annoyed');
  await dialogue.say('mordecai', 'Touch nothing. Especially the urn.', { expr: 'annoyed', vo: 'vo_a3_mor_urn', audio });

  // --- 4. Crash course (compressed; unvoiced text until ids land) ------------
  g('talk');
  await dialogue.say('mordecai', 'Boiler breach. Shaman-rigged, so the blast hunts the nearest non-goblin. That door is the only reason you are a person and not a coat of paint.', { expr: 'weary' });
  g('lecture');
  await dialogue.say('mordecai', 'Eighteen floors. Each one worse, each one on a timer. Borant runs it, the universe watches it, and you are the entertainment.', { expr: 'lecture' });
  await dialogue.say('mordecai', "Questions? Good. Nobody useful has questions on day one.", { expr: 'sly' });

  // --- 5. Inventory + the ceremony -------------------------------------------
  g('dismiss');
  await dialogue.say('mordecai', "Inventory's live. Boxes first. Borant's trying something 'different' this season, which in my experience means cheaper.", { expr: 'weary' });
  dialogue.hide();
  system.notify({ type: 'system', title: 'Inventory Activated', body: 'Press H. He loots everything. Everything.', ttl: 4200 });
  await wait(1200);

  const box = app.root.findByName('loot_box');
  const lid = app.root.findByName('loot_box_lid');
  // ceremony spotlight — the show loves this part
  const spot = new pc.Entity('ceremony_spot');
  spot.addComponent('light', { type: 'spot', color: new pc.Color(1.0, 0.92, 0.7), intensity: 3.2, range: 14, innerConeAngle: 12, outerConeAngle: 26, castShadows: false });
  if (box) { const bp = box.getPosition(); spot.setPosition(bp.x, 6.5, bp.z); spot.setEulerAngles(-90, 0, 0); }
  app.root.addChild(spot);

  system.notify({ type: 'announcer', title: 'TEN bronze boxes for our newest crawler!', body: "Let's see what the dungeon gods and a fixed loot table have chosen!", ttl: 6000 });
  await audio.voice('vo_a3_sys_lootboxes');

  // v1 ceremony: the hero box performs each pull (descent-beam x10 comes with
  // the VFX asset — upgrade point). Lid flips on its back hinge per contract.
  const pulls = [
    { title: 'Common Fingerless Gloves', body: 'They have seen things.', vo: null },
    { title: 'Toad Cudgel', body: 'It is a stick. A previous owner believed in it very much.', vo: 'vo_a3_sys_cudgel' },
    { title: 'Enhanced Pet Biscuit ×10', body: 'Not for human consumption. Mostly.', vo: null },
  ];
  for (const pull of pulls) {
    if (lid) { // flip open on the back hinge (-X), burst, close for the next
      for (let a = 0; a <= 100; a += 10) { lid.setLocalEulerAngles(-a, 0, 0); await wait(16); }
    }
    if (box) { const bp = box.getPosition(); dashBurst(new pc.Vec3(bp.x, 0.6, bp.z)); }
    audio.play('coin', { vol: 0.8 });
    system.notify({ type: 'loot', title: pull.title, body: pull.body, ttl: 4600 });
    if (pull.vo) await audio.voice(pull.vo); else await wait(2100);
    if (lid) {
      for (let a = 100; a >= 0; a -= 12) { lid.setLocalEulerAngles(-a, 0, 0); await wait(14); }
      lid.setLocalEulerAngles(0, 0, 0); // seat it exactly
    }
    await wait(500);
  }
  spot.light.intensity = 0.0;

  // --- 6. THE BISCUIT ----------------------------------------------------------
  g('doubt');
  await dialogue.say('mordecai', "Kid. Listen. Pets don't finish floors. That biscuit might change what she is. Might. Or you keep a cat and lose a cat. Your call, and make it quick.", { expr: 'stern' });
  await dialogue.say('carl', "Hey, your highness. I need you to eat one more weird thing for me. Then I swear we're done.", { expr: 'worried' });

  // The choice UI appears... and while the player hovers, Donut decides.
  const choiceP = dialogue.choice('system', 'Enhanced Pet Biscuit', ['Feed it to Donut', 'Sell it (2,000g)']);
  await wait(2600); // exactly long enough to start weighing the gold
  if (donut) {
    donut.act('eat'); // she was never going to wait
    audio.play('coin', { vol: 0.35, rate: 0.6, throttle: 0 });
  }
  await wait(1400);
  dialogue.stealChoice(-1);
  dialogue.hide();
  system.notify({ type: 'achievement', title: 'The Illusion of Choice', body: 'The menu was decorative. She had already decided.', ttl: 6000 });
  await wait(2200);

  // --- the blob ---------------------------------------------------------------
  let blob = null;
  if (donut) {
    const dp = donut.root.getPosition();
    donut.setVisible(false);
    blob = new pc.Entity('donut_blob');
    blob.addComponent('render', { type: 'sphere' });
    const bm = toonMaterial({ color: new pc.Color(0.82, 0.74, 0.9), emissive: new pc.Color(0.35, 0.22, 0.45), emissiveIntensity: 1.2 });
    bm.blendType = pc.BLEND_NORMAL; bm.opacity = 0.92; bm.update();
    blob.render.meshInstances[0].material = bm;
    blob.setPosition(dp.x, 0.28, dp.z);
    blob.setLocalScale(0.8, 0.5, 0.8);
    app.root.addChild(blob);
    let bt = 0;
    const pulse = app.on('update', (dt2) => { // iridescent breathing
      bt += dt2;
      const s = 1 + Math.sin(bt * 2.2) * 0.06;
      blob.setLocalScale(0.8 * s, 0.5 * (2 - s), 0.8 * s);
      bm.emissive.set(0.3 + Math.sin(bt * 1.3) * 0.12, 0.2 + Math.sin(bt * 1.7 + 2) * 0.1, 0.42 + Math.sin(bt * 0.9 + 4) * 0.14);
      bm.update();
    });
    blob._pulse = pulse;
  }
  dialogue.chip('carl', 'Donut? DONUT. What did it do — what is she — is she supposed to be SOUP?', { expr: 'shocked' });
  await wait(3600);
  g('sigh');
  await dialogue.say('mordecai', "She's cooking. Sit down, kid. Now we wait.", { expr: 'soft' });
  dialogue.hide();
  system.notify({ type: 'system', title: 'ACT 3 — complete', body: 'Something iridescent is thinking it over.', ttl: 5000 });

  if (typeof window !== 'undefined') {
    window.__act3 = {
      done: true, blob,
      // Act 4 pickup: dissolve the blob, bring her back changed
      restoreDonut: () => {
        if (blob) { try { if (blob._pulse) blob._pulse.off(); } catch (_) {} try { blob.destroy(); } catch (_) {} }
        if (donut) { donut.setVisible(true); donut.release(); }
      },
    };
  }
  console.log('ACT3: complete — now we wait');
}
