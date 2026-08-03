import * as pc from '../lib/playcanvas.min.mjs';
import { toonifyEntity } from './style.js';
import { shake, hitStop, dashDust } from './fx.js';

// ---------------------------------------------------------------------------
// THE MURDER DOZER — Act 2 chase set piece (RON-dozer-chase handoff,
// ACT2-SPEC). A scripted freight train, not an AI: it reveals at the
// thoroughfare mouth once the scout fight is done, then barrels down a fixed
// waypoint chain at 1.15× Carl's run speed. It cannot brake, it never paths.
// The blade's kill volume is the whole argument: hesitate = faint; commit to
// the run (or the guild recess) = live. It ends the only way the book allows:
// flattening its own goblin and SLAMMING into the wall past the guild door.
// ---------------------------------------------------------------------------

const CELL = 4, OX = -56, OZ = -100; // slice-map frame (matches floor1-slice)
const wx = (gx) => gx * CELL + OX, wz = (gz) => gz * CELL + OZ;

const BASE_SPEED = 5.7 * 1.15; // 1.15× Carl's RUN_SPEED: outrunnable, barely
const TURN_RATE = 3.2;         // freight trains corner like freight trains
// [gx, gz, speedMul] — thoroughfare → arena → leg A → junction → leg B (STD:
// scraping through, slowed per spec) → final straight → crash wall.
const WAYPOINTS = [
  [11, 16, 1.0], [11, 33.2, 1.0],
  [11.2, 34.6, 0.9],
  [13.5, 34.6, 0.9], [18.6, 34.7, 0.85],
  [18.6, 41.5, 0.85],
  [18.5, 45.0, 1.0],
  [18.5, 47.35, 1.0],
];
const START = { x: wx(11), z: wz(12.6) };
const ROADKILL_Z = wz(44.3); // passing the guild recess: flattens its own scout
const KILL_AHEAD = 2.5, KILL_HALFW = 1.7; // blade volume (world units)

export function createDozer(app, { anchor, audio, system, dialogue, getFloor, onCatch }) {
  const root = new pc.Entity('dozer');
  root.setPosition(START.x, 0, START.z);
  root.enabled = false;
  app.root.addChild(root);

  let model = null;
  let ready = false;
  let state = 'armed'; // armed -> reveal -> chase -> wedged
  let wpIndex = 0;
  let yaw = 0;
  let revealT = 0;
  let roadkillDone = false;
  let shakeT = 0;
  let engine = null; // looping diesel bed (audio.playCine handle)

  app.assets.loadFromUrl('assets/models/dozer_game.glb', 'container', (err, asset) => {
    if (err) { console.error('[dozer] load failed:', err); return; }
    model = asset.resource.instantiateRenderEntity();
    root.addChild(model);
    toonifyEntity(model);
    // measure: Hermione ships real-world scale; normalize only if it's insane
    const mis = [];
    model.findComponents('render').forEach((r) => r.meshInstances.forEach((m) => mis.push(m)));
    if (mis.length) {
      const bb = mis[0].aabb.clone();
      for (let i = 1; i < mis.length; i++) bb.add(mis[i].aabb);
      const w = bb.halfExtents.x * 2, h = bb.halfExtents.y * 2;
      if (w < 1.5 || w > 5) {
        const s = 3.1 / Math.max(w, 0.001);
        model.setLocalScale(s, s, s);
        console.log(`DOZER: normalized width ${w.toFixed(2)} -> 3.1`);
      }
      // ground-stick
      const bb2 = mis[0].aabb.clone();
      for (let i = 1; i < mis.length; i++) bb2.add(mis[i].aabb);
      const lp = model.getLocalPosition();
      model.setLocalPosition(lp.x, lp.y - (bb2.center.y - bb2.halfExtents.y), lp.z);
      console.log(`DOZER: ready (w=${w.toFixed(2)} h=${h.toFixed(2)})`);
    }
    // headlight cone — its presence precedes it around every corner (spec)
    const head = new pc.Entity('dozer_headlight');
    head.addComponent('light', { type: 'spot', color: new pc.Color(1.0, 0.9, 0.7), intensity: 2.4, range: 16, innerConeAngle: 18, outerConeAngle: 34, castShadows: false });
    head.setLocalPosition(0, 1.6, 1.2);
    head.setLocalEulerAngles(-8, 0, 0);
    root.addChild(head);
    const glow = new pc.Entity('dozer_glow'); // furnace-red underglow
    glow.addComponent('light', { type: 'point', color: new pc.Color(1.0, 0.25, 0.08), intensity: 1.3, range: 6, castShadows: false });
    glow.setLocalPosition(0, 0.8, -0.6);
    root.addChild(glow);
    ready = true;
  });

  function faceToward(tx, tz, dt) {
    const dx = tx - root.getPosition().x, dz = tz - root.getPosition().z;
    if (Math.abs(dx) + Math.abs(dz) < 0.001) return;
    const target = Math.atan2(dx, dz) * (180 / Math.PI);
    let diff = target - yaw;
    while (diff > 180) diff -= 360;
    while (diff < -180) diff += 360;
    yaw += diff * (1 - Math.exp(-TURN_RATE * dt));
    root.setEulerAngles(0, yaw, 0);
  }

  function trigger() {
    if (state !== 'armed' || !ready) return false;
    state = 'reveal';
    revealT = 0;
    root.enabled = true;
    root.setPosition(START.x, 0, START.z);
    yaw = 0; root.setEulerAngles(0, 0, 0);
    wpIndex = 0;
    // the show introduces its star: threat card + RectoR's System read + sting
    system.notify({ type: 'warning', title: 'GOBLIN MURDER DOZER', body: 'Level 15 · City Boss. You are Level 1. We suggest cardio.', ttl: 6000 });
    audio.voice('rector_a2_sys_dozer_inspect_fx'); // RectoR-performed take (base id pending Harry)
    audio.play('stinger_boss', { vol: 0.9 });
    audio.play('dozer_horn', { vol: 0.95, rate: 1 }); // it announces itself
    if (engine) engine.stop(0.2);
    engine = audio.playCine('dozer_engine', { vol: 0.55, loopStart: 0.1, loopEnd: 5.9 }); // diesel bed under the whole chase
    dialogue.chip('carl', 'Is that a bulldozer. Why do they have a bulldozer. WHO GAVE THE GOBLINS A BULLDOZER?', { expr: 'shocked', vo: 'vo_a2_carl_dozer_see', audio });
    shake(0.2, 0.5);
    console.log('DOZER: reveal');
    return true;
  }

  function reset() {
    state = 'armed';
    if (engine) { engine.stop(0.6); engine = null; }
    root.enabled = false;
    root.setPosition(START.x, 0, START.z);
    wpIndex = 0;
    roadkillDone = false;
    console.log('DOZER: reset (armed)');
  }

  function wedge() {
    state = 'wedged';
    // the SLAM: it cannot brake — the wall brakes for it
    shake(0.4, 0.55);
    hitStop(app, 200, 0.05);
    audio.play('dozer_crush', { vol: 0.95, rate: 0.9 }); // the wall wins
    if (engine) engine.setVol(0.16, 1.4); // wedged: diesel idles low forever (spec ending state)
    const p = root.getPosition();
    dashDust(new pc.Vec3(p.x, 0.4, p.z + 1.2));
    dashDust(new pc.Vec3(p.x - 0.8, 0.6, p.z + 0.8));
    dashDust(new pc.Vec3(p.x + 0.8, 0.6, p.z + 0.8));
    // wedged hulk blocks the corridor for good — give it collision
    const floor = getFloor();
    if (floor) floor.wallAABBs.push({ x0: p.x - 1.7, x1: p.x + 1.7, z0: p.z - 2.2, z1: p.z + 2.2 });
    console.log('DOZER: SLAM — wedged at the wall');
  }

  function killCheck() {
    // blade volume in the dozer's local frame: ahead of the nose, inside the width
    const p = root.getPosition();
    const cp = anchor.getPosition();
    const rad = yaw * Math.PI / 180;
    const fx = Math.sin(rad), fz = Math.cos(rad);
    const dx = cp.x - p.x, dz = cp.z - p.z;
    const ahead = dx * fx + dz * fz;
    const lateral = Math.abs(dx * fz - dz * fx);
    if (ahead > 0.2 && ahead < KILL_AHEAD && lateral < KILL_HALFW) {
      console.log('DOZER: caught Carl');
      if (onCatch) onCatch();
      reset();
    }
  }

  function update(dt) {
    if (state === 'armed' || state === 'wedged' || !ready) return;
    if (state === 'reveal') {
      revealT += dt;
      faceToward(wx(WAYPOINTS[0][0]), wz(WAYPOINTS[0][1]), dt);
      if (revealT > 2.2) {
        state = 'chase';
        console.log('DOZER: chase');
        // riders scream over the engine (sfx bus — never cuts a VO line)
        setTimeout(() => audio.play('gob_ride1', { vol: 0.85 }), 2500);
        setTimeout(() => audio.play('gob_ride2', { vol: 0.85 }), 11000);
      }
      return;
    }
    // --- chase: barrel down the chain -------------------------------------
    const [gx, gz, mul] = WAYPOINTS[wpIndex];
    const tx = wx(gx), tz = wz(gz);
    const p = root.getPosition();
    const dx = tx - p.x, dz = tz - p.z;
    const d = Math.hypot(dx, dz);
    const step = BASE_SPEED * mul * dt;
    if (d <= step) {
      root.setPosition(tx, 0, tz);
      wpIndex++;
      if (wpIndex >= WAYPOINTS.length) { wedge(); return; }
    } else {
      root.setPosition(p.x + (dx / d) * step, 0, p.z + (dz / d) * step);
      faceToward(tx, tz, dt);
    }
    // scars: anything plowable in the blade's path gets its crushed sibling
    const floor = getFloor();
    if (floor && floor.swappables && floor.plow) {
      const p2 = root.getPosition();
      const rad2 = yaw * Math.PI / 180;
      const fx2 = Math.sin(rad2), fz2 = Math.cos(rad2);
      for (const sw of floor.swappables) {
        if (sw.plowed) continue;
        const dxs = sw.x - p2.x, dzs = sw.z - p2.z;
        const ahead = dxs * fx2 + dzs * fz2;
        const lat = Math.abs(dxs * fz2 - dzs * fx2);
        if (ahead > -0.5 && ahead < 3.0 && lat < 2.1) {
          floor.plow(sw);
          audio.play('dozer_crush', { vol: 0.7, rate: 1.25, throttle: 150 });
          dashDust(new pc.Vec3(sw.x, 0.5, sw.z));
          shake(0.1, 0.18);
        }
      }
    }
    // roadkill beat: it flattens its own escort passing the guild recess
    if (!roadkillDone && root.getPosition().z > ROADKILL_Z && root.getPosition().x > wx(16)) {
      roadkillDone = true;
      audio.voice('vo_a2_gob_roadkill'); // landed 08-01 — plays for real now
      audio.play('dozer_crush', { vol: 0.8, rate: 1.15 });
      shake(0.22, 0.3);
      console.log('DOZER: roadkill beat');
    }
    killCheck();
    // proximity dread: the closer it is, the more the ground argues
    shakeT += dt;
    if (shakeT > 0.28) {
      shakeT = 0;
      const dist = Math.hypot(anchor.getPosition().x - root.getPosition().x, anchor.getPosition().z - root.getPosition().z);
      if (dist < 16) shake(0.015 + (1 - dist / 16) * 0.06, 0.22);
    }
  }

  const api = {
    update, trigger, reset, root,
    isArmed: () => state === 'armed', getState: () => state, isReady: () => ready,
    /** Act 3 calls this: the guild swallows the sound — diesel fades out. */
    quietEngine: (fade = 1.6) => { if (engine) { engine.stop(fade); engine = null; } },
  };
  if (typeof window !== 'undefined') window.__dozer = api;
  return api;
}
