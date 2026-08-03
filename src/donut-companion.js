import * as pc from '../lib/playcanvas.min.mjs';
import { collideWalls } from './floor1.js';
import { toonifyEntity } from './style.js';

// ---------------------------------------------------------------------------
// Donut companion — she heels Carl through the dungeon.
// Asset: assets/models/donut_rigged.glb (self-contained, 12 named clips).
// Follow numbers tuned by RectoR in world-review.html; gait election is cat
// physics — a small cat cannot stride-match a human, so she TROTS beside his
// walk and GALLOPS at his run (the gallop's flight phase covers ground with
// zero foot-slide).
// ---------------------------------------------------------------------------

const HEEL_BACK   = 1.2;   // heel point: units behind Carl's anchor
const HEEL_LEFT   = 0.6;   // ...and to his left
const FOLLOW_K    = 5;     // critically-damped lerp rate toward the heel point
const MAX_V       = 7;     // hard speed cap (a hair over Carl's RUN 5.7) — keeps
                           // big catch-up gaps from tunneling her through walls
const TURN_RATE   = 18;    // yaw smoothing (same feel as Carl's TURN_RATE)
const RADIUS      = 0.35;  // wall-collision circle
const HEIGHT_FRAC = 0.62 / 1.8; // body height per unit of Carl's world height
const SIT_AFTER   = 4;     // s stationary before she sits
const STUCK_AFTER = 1.5;   // s of blocked movement before teleport is allowed
const STUCK_DIST  = 8;     // ...but only if Carl is at least this far away
// Gait election by travel speed v (RectoR-tuned in world-review.html):
const V_IDLE  = 0.3;       // below this she stands (or sits)
const V_TROT  = 2.2;       // up to this: run clip @2.0 (trot beside his walk)
const RATE_TROT   = 2.0;
const RATE_GALLOP = 3.0;

/**
 * @param {pc.Application} app
 * @param {{ anchor: pc.Entity, getFloor: () => object|null, getCarl: () => pc.Entity|null }} refs
 */
export function createDonutCompanion(app, { anchor, getFloor, getCarl }) {
  // root carries logical position/yaw at floor level; model hangs under it
  // with a ground-stick offset (same anchor/mesh split as Carl).
  const root = new pc.Entity('donutAnchor');
  app.root.addChild(root);

  let model  = null;   // instantiated render entity
  const anims = {};    // clip name -> AnimTrack
  let ready   = false; // scaled + grounded + first clip playing
  let curClip = null;
  let curRate = 1;
  let yaw = 0;
  let stillTime = 0, stuckTime = 0, regroundAt = -1, age = 0;
  let sitting = false; // sit_down played, holding sit_idle
  const _target = new pc.Vec3();

  app.assets.loadFromUrl('assets/models/donut_rigged.glb', 'container', (err, asset) => {
    if (err) { console.error('[donut] load failed:', err); return; }
    model = asset.resource.instantiateRenderEntity();
    root.addChild(model);
    model.addComponent('anim', { activate: true });
    for (const a of asset.resource.animations || []) anims[a.resource.name] = a.resource;
    console.log('DONUT: loaded, clips=' + Object.keys(anims).join(','));
  });

  function measure(e) {
    const bb = new pc.BoundingBox();
    let first = true;
    e.findComponents('render').forEach((r) => r.meshInstances.forEach((mi) => {
      if (first) { bb.copy(mi.aabb); first = false; } else bb.add(mi.aabb);
    }));
    return first ? null : bb;
  }

  function setClip(name, rate = 1, loop = true) {
    if (!model || !anims[name]) return;
    if (curClip === name) {
      if (curRate !== rate) { model.anim.speed = rate; curRate = rate; }
      return;
    }
    model.anim.assignAnimation('P', anims[name], undefined, 1, loop);
    model.anim.baseLayer.play('P');
    model.anim.speed = rate;
    curClip = name; curRate = rate;
  }

  // Ground-stick: shift the model down/up so its world AABB min sits at root Y.
  function ground() {
    const bb = measure(model);
    if (!bb) return;
    const gap = root.getPosition().y - (bb.center.y - bb.halfExtents.y);
    const lp = model.getLocalPosition();
    model.setLocalPosition(lp.x, lp.y + gap, lp.z);
  }

  function heelTarget(out) {
    const p = anchor.getPosition();
    // Carl faces his local +Z = -entity.forward; left of that is (fz, 0, -fx).
    const f = anchor.forward;
    const fx = -f.x, fz = -f.z;
    out.set(p.x - fx * HEEL_BACK + fz * HEEL_LEFT, 0, p.z - fz * HEEL_BACK - fx * HEEL_LEFT);
    return out;
  }

  function trySetup() {
    const carl = getCarl();
    if (!model || !carl || !Object.keys(anims).length) return;
    const cb = measure(carl);
    if (!cb || cb.halfExtents.y * 2 < 1) return; // Carl not scaled to world size yet
    const db = measure(model);
    if (!db) return;
    const targetH = HEIGHT_FRAC * cb.halfExtents.y * 2; // 0.62u when Carl is 1.8u
    const s = targetH / Math.max(db.halfExtents.y * 2, 1e-6);
    model.setLocalScale(s, s, s);
    // spawn at Carl's feet, not the heel point — the heel can land inside a
    // wall band (authored maps spawn near walls) and the per-axis collider
    // never releases a body that starts inside. She lerps out to heel naturally.
    const sp = anchor.getPosition();
    root.setPosition(sp.x, 0, sp.z);
    toonifyEntity(model);
    setClip('idle', 1);
    ground();
    regroundAt = age + 0.5; // pose shifts the AABB once the clip starts
    ready = true;
    console.log(`DONUT: spawned at heel, height=${targetH.toFixed(2)}u (scale ${s.toFixed(3)})`);
  }

  function update(dt) {
    age += dt;
    if (!ready) { trySetup(); return; }
    if (regroundAt > 0 && age >= regroundAt) { ground(); regroundAt = -1; }
    // scripted acting: hold the pose/clip, no follow. One-shots hand control
    // back when they finish; held loops wait for release().
    if (acting) {
      if (acting !== Infinity && model.anim.baseLayer.activeStateProgress >= 0.98) {
        acting = 0; curClip = null; setClip('idle', 1);
      }
      return;
    }
    const mdt = Math.min(dt, 0.05);

    heelTarget(_target);
    const p = root.getPosition();
    const a = 1 - Math.exp(-FOLLOW_K * mdt);
    let sx = (_target.x - p.x) * a;
    let sz = (_target.z - p.z) * a;
    const sl = Math.hypot(sx, sz), cap = MAX_V * mdt;
    if (sl > cap) { sx *= cap / sl; sz *= cap / sl; }
    let nx = p.x + sx;
    let nz = p.z + sz;

    const floor = getFloor();
    if (floor) {
      // closed doors (not yet sunk) block her the same as Carl
      const closed = floor.doors ? floor.doors.filter((d) => d.y > -2).map((d) => d.aabb) : [];
      const walls = closed.length ? floor.wallAABBs.concat(closed) : floor.wallAABBs;
      const r = collideWalls(p.x, p.z, nx, nz, walls, RADIUS);
      nx = r.x; nz = r.z;
    }

    const vx = (nx - p.x) / mdt, vz = (nz - p.z) / mdt;
    const v = Math.hypot(vx, vz);
    root.setPosition(nx, 0, nz);

    // Stuck? Wants to close a real gap but isn't moving → companion-standard
    // teleport to the heel point once Carl is far enough not to see the pop.
    const cp = anchor.getPosition();
    const wantDist = Math.hypot(_target.x - nx, _target.z - nz);
    if (wantDist > 1 && v < 0.15) stuckTime += mdt; else stuckTime = 0;
    if (stuckTime > STUCK_AFTER && Math.hypot(cp.x - nx, cp.z - nz) > STUCK_DIST) {
      root.setPosition(_target.x, 0, _target.z);
      stuckTime = 0;
      console.log('DONUT: teleported to heel (stuck)');
    } else if (stuckTime > STUCK_AFTER * 2.5) {
      // wedged with Carl nearby (e.g. squeezed into a wall band in a tight
      // corridor): pop to his feet — guaranteed walkable, reads as a hop.
      root.setPosition(cp.x, 0, cp.z);
      stuckTime = 0;
      console.log('DONUT: popped to Carl (wedged)');
    }

    // Face travel direction (smoothed like Carl's turn)
    if (v > V_IDLE) {
      const targetYaw = Math.atan2(vx, vz) * (180 / Math.PI);
      let diff = targetYaw - yaw;
      while (diff > 180) diff -= 360;
      while (diff < -180) diff += 360;
      yaw += diff * (1 - Math.exp(-TURN_RATE * mdt));
      root.setEulerAngles(0, yaw, 0);
    }

    // Gait election
    if (v < V_IDLE) {
      stillTime += mdt;
      if (sitting) {
        // sit_down one-shot finished? settle into the sit_idle loop
        if (curClip === 'sit_down' && model.anim.baseLayer.activeStateProgress >= 0.99) {
          setClip('sit_idle', 1);
        }
      } else if (stillTime > SIT_AFTER) {
        setClip('sit_down', 1, false);
        sitting = true;
      } else {
        setClip('idle', 1);
      }
    } else {
      stillTime = 0;
      if (sitting) { sitting = false; curClip = null; } // force clip reassign out of the sit
      setClip('run', v <= V_TROT ? RATE_TROT : RATE_GALLOP);
    }
  }

  // --- scripted acting (scenes drive her): clip overrides follow ------------
  let acting = 0; // 0 = free; 1 = one-shot playing; Infinity = held loop
  function act(name, { loop = false, rate = 1 } = {}) {
    if (!ready || !anims[name]) return false;
    curClip = null; // force reassign even if same clip
    setClip(name, rate, loop);
    acting = loop ? Infinity : 1;
    return true;
  }
  const api = {
    update, root, getEntity: () => model, isReady: () => ready, getClip: () => curClip,
    act,                                     // play a clip, follow suspended
    release: () => { acting = 0; curClip = null; }, // back to follow AI
    setVisible: (v) => { root.enabled = !!v; },
  };
  if (typeof window !== 'undefined') window.__donut = api;
  return api;
}
