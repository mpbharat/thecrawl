import * as pc from '../lib/playcanvas.min.mjs';
import { toonify } from './style.js';
import { collideWalls } from './floor1.js';
import { hitStop } from './fx.js';

// ---------------------------------------------------------------------------
// Combat — animated goblin mobs + the Chieftain boss (RON-mob-roster handoff).
// Mobs are rigged single-glb-multi-clip characters (same pattern as Donut):
// state machine idle/patrol → aggro (radius + line of sight) → chase → attack
// (damage lands at the swipe's contact frame) → hit-react/knockback → death
// clip → despawn. The Chieftain adds a roar intro, a jump-attack gap-closer,
// and a room leash (canon: bosses can't leave their chamber).
// ---------------------------------------------------------------------------

const GOBLIN_URL = 'assets/models/goblin_rigged.glb';
const CHIEF_URL  = 'assets/models/chieftain_rigged.glb';

// generic state → clip-name preference lists (first present wins)
const CLIPS = {
  idle:   ['mutant_breathing_idle', 'mutant_idle'],
  patrol: ['mutant_walking'],
  chase:  ['mutant_run'],
  attack: ['mutant_swiping'],
  attack2:['mutant_punch', 'mutant_swiping'],
  death:  ['mutant_dying'],
  taunt:  ['mutant_flexing_muscles'],
  roar:   ['mutant_roaring'],
  jump:   ['jump_attack', 'mutant_jump_attack'],
};

export function initCombat(app, camera, { onKill, onHitCarl } = {}) {
  const root = app.root;
  const enemies = [];
  let aggroHeld = false; // parley hold (see setAggroHeld)
  let walls = [];              // wall AABBs for enemy pathing + line of sight
  let carlPosFn = null;        // () => Carl's world position
  const projectiles = []; // thrown Jug O'Booms in flight
  const flashes = [];      // explosion VFX
  let lastCarlHitAt = -99; // for the in-combat heuristic (notification gating)
  let nowT = 0;

  const jugMat = new pc.StandardMaterial();
  jugMat.diffuse = new pc.Color(0.35, 0.22, 0.08); jugMat.emissive = new pc.Color(0.9, 0.5, 0.15); jugMat.emissiveIntensity = 2; jugMat.update();
  const boomMat = new pc.StandardMaterial();
  boomMat.blendType = pc.BLEND_ADDITIVE; boomMat.emissive = new pc.Color(1.0, 0.55, 0.15); boomMat.useLighting = false; boomMat.update();

  // --- mob containers: goblin (the mob) + chieftain (the boss) --------------
  const containers = { goblin: null, chief: null };
  const queued = [];
  function loadMob(key, url) {
    app.assets.loadFromUrl(url, 'container', (err, asset) => {
      if (err) { console.error(`[combat] ${key} load failed:`, err); return; }
      containers[key] = asset.resource;
      for (let i = queued.length - 1; i >= 0; i--) {
        if (queued[i].kind === key) { reallySpawn(queued[i]); queued.splice(i, 1); }
      }
      console.log(`COMBAT: ${key} ready (${(asset.resource.animations || []).length} clips)`);
    });
  }
  loadMob('goblin', GOBLIN_URL);
  loadMob('chief', CHIEF_URL);

  // floating damage-number overlay
  const dmgLayer = document.createElement('div');
  dmgLayer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:930;overflow:hidden;font-family:Oswald,Arial,sans-serif;font-weight:700;';
  document.body.appendChild(dmgLayer);
  if (!document.getElementById('dcc-dmg-css')) {
    const st = document.createElement('style'); st.id = 'dcc-dmg-css';
    st.textContent = `@keyframes dccDmg{0%{opacity:0;transform:translate(-50%,0) scale(0.7)}15%{opacity:1;transform:translate(-50%,-14px) scale(1.15)}100%{opacity:0;transform:translate(-50%,-46px) scale(1)}}
    .dcc-dmg{position:absolute;color:#ffe14a;font-size:22px;text-shadow:0 2px 3px #000,0 0 6px #000;animation:dccDmg 0.85s ease-out forwards}
    .dcc-hpbar{position:absolute;width:44px;height:5px;transform:translate(-50%,-50%);background:#200;border:1px solid #000;border-radius:2px;overflow:hidden}
    .dcc-hpbar>i{display:block;height:100%;background:linear-gradient(180deg,#ff6a5a,#c0281c);transition:width .1s}`;
    document.head.appendChild(st);
  }

  function floatDamage(x, y, z, amount) {
    const s = camera.camera.worldToScreen(new pc.Vec3(x, y + 2.2, z));
    if (s.z < 0) return;
    const el = document.createElement('div');
    el.className = 'dcc-dmg'; el.textContent = typeof amount === 'number' ? Math.round(amount) : amount;
    el.style.left = s.x + 'px'; el.style.top = s.y + 'px';
    dmgLayer.appendChild(el);
    setTimeout(() => el.remove(), 900);
  }

  // straight-line sight check: sample the segment against the wall AABBs
  function hasLOS(x0, z0, x1, z1) {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(2, Math.ceil(dist / 1.2));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      for (const w of walls) {
        if (x > w.x0 - 0.2 && x < w.x1 + 0.2 && z > w.z0 - 0.2 && z < w.z1 + 0.2) return false;
      }
    }
    return true;
  }

  function resolveClips(resource) {
    const have = {};
    for (const a of resource.animations || []) have[a.resource.name] = a.resource;
    const map = {};
    for (const [key, prefs] of Object.entries(CLIPS)) {
      for (const n of prefs) { if (have[n]) { map[key] = have[n]; break; } }
    }
    return map;
  }

  function setClip(en, key, rate = 1, loop = true) {
    if (!en.anims[key] || en.clip === key) { if (en.clip === key) en.model.anim.speed = rate; return; }
    en.model.anim.assignAnimation('P', en.anims[key], undefined, 1, loop);
    en.model.anim.baseLayer.play('P');
    en.model.anim.speed = rate;
    en.clip = key;
  }
  const clipDone = (en) => en.model.anim.baseLayer.activeStateProgress >= 0.98;
  const clipProg = (en) => en.model.anim.baseLayer.activeStateProgress;

  function reallySpawn(spec) {
    const res = containers[spec.kind];
    const wrapper = new pc.Entity(spec.kind);
    wrapper.setPosition(spec.x, 0, spec.z);
    wrapper.setEulerAngles(0, Math.random() * 360, 0);
    root.addChild(wrapper);
    const model = res.instantiateRenderEntity();
    wrapper.addChild(model);
    model.addComponent('anim', { activate: true });
    const mats = new Set();
    model.findComponents('render').forEach((r) => r.meshInstances.forEach((mi) => {
      if (mi.material && !mats.has(mi.material)) { mats.add(mi.material); toonify(mi.material); }
    }));
    // HP bar
    const bar = document.createElement('div'); bar.className = 'dcc-hpbar';
    const barFill = document.createElement('i'); barFill.style.width = '100%'; bar.appendChild(barFill);
    bar.style.display = 'none';
    dmgLayer.appendChild(bar);
    const en = {
      entity: wrapper, model, anims: resolveClips(res), clip: null,
      x: spec.x, z: spec.z, hp: spec.hp, maxHp: spec.hp, alive: true,
      flash: 0, atkCd: 0, kbx: 0, kbz: 0, downed: 0, finished: false,
      mats: [...mats], bar, barFill,
      // profile
      boss: !!spec.boss, height: spec.height, speed: spec.speed, dmg: spec.dmg,
      reach: spec.reach, aggroR: spec.aggroR, leash: spec.leash || 0,
      home: { x: spec.x, z: spec.z },
      // state
      state: 'idle', aggroed: false, introDone: false, hitDone: false,
      losT: Math.random() * 0.25, patrolT: 1 + Math.random() * 2, tgt: null,
      jumpCd: 3, ready: false, groundAt: -1, age: 0,
      yaw: Math.random() * 360, px: spec.x, pz: spec.z, // yaw smoothing + gait speedometer
    };
    enemies.push(en);
  }

  /** Spawn a goblin scout. */
  function spawn(x, z, hp = 40) {
    const spec = { kind: 'goblin', x, z, hp, height: 1.2, speed: 3.4, dmg: 8, reach: 1.6, aggroR: 9 };
    if (containers.goblin) reallySpawn(spec); else queued.push(spec);
  }

  /** Spawn the Goblin Chieftain boss — roar intro, jump gap-closer, room leash. */
  function spawnBoss(x, z, hp = 300) {
    const spec = { kind: 'chief', x, z, hp, boss: true, height: 2.0, speed: 3.0, dmg: 18, reach: 2.4, aggroR: 11, leash: 10 };
    if (containers.chief) reallySpawn(spec); else queued.push(spec);
  }

  function damageAt(x, z, radius, amount, opts = {}) {
    const kb = opts.kb ?? 5;
    let hits = 0, kills = 0;
    for (const en of enemies) {
      if (!en.alive) continue;
      const dx = en.x - x, dz = en.z - z;
      const dist = Math.hypot(dx, dz);
      if (dist > radius) continue;
      hits++;
      en.hp -= amount;
      en.flash = 0.15;
      en.aggroed = true; // getting hit wakes anything
      hitStop(app, 20, 0.05); // Vlambeer micro-stop: every hit registers
      floatDamage(en.x, 0, en.z, amount);
      if (kb > 0 && dist > 0.001 && !en.boss) { en.kbx = (dx / dist) * kb; en.kbz = (dz / dist) * kb; }
      if (en.hp <= 0) { die(en); kills++; continue; }
      // Downed: heavy blows floor a weakened mob — the finisher window. Bosses don't go down.
      if (!en.boss && !en.downed && ((opts.heavy && en.hp <= en.maxHp * 0.6) || en.hp <= en.maxHp * 0.25)) {
        en.downed = 2.6;
        en.entity.setLocalEulerAngles(-65, en.entity.getLocalEulerAngles().y, 0);
        if (en.model.anim) en.model.anim.speed = 0; // frozen mid-pose reads floored
      }
    }
    return { hits, kills };
  }

  /** Nearest downed (finishable) enemy within `range` of (x,z), or null. */
  function finishableAt(x, z, range = 2.2) {
    let best = null, bd = range;
    for (const en of enemies) {
      if (!en.alive || !en.downed) continue;
      const d = Math.hypot(en.x - x, en.z - z);
      if (d < bd) { bd = d; best = en; }
    }
    return best;
  }

  /** Execute a downed enemy (the stomp). Marks en.finished for the kill hook. */
  function finish(en) {
    if (!en.alive) return false;
    en.finished = true;
    floatDamage(en.x, 0, en.z, '✖');
    die(en);
    return true;
  }

  /** Throw a Jug O'Boom from (fromX,fromZ) to (toX,toZ): it arcs, lands, and booms (AoE). */
  function throwBomb(fromX, fromZ, toX, toZ, dmg = 45, radius = 4.5) {
    const e = new pc.Entity('jug');
    e.addComponent('render', { type: 'sphere' });
    e.render.meshInstances[0].material = jugMat;
    e.setLocalScale(0.45, 0.6, 0.45);
    e.setPosition(fromX, 1.4, fromZ);
    root.addChild(e);
    projectiles.push({ e, t: 0, dur: 0.55, fromX, fromZ, toX, toZ, dmg, radius });
  }

  function explode(toX, toZ, dmg, radius) {
    if (window.__audio) window.__audio.play('explode', { vol: 0.9 });
    damageAt(toX, toZ, radius, dmg);
    const f = new pc.Entity('boom');
    f.addComponent('render', { type: 'sphere' });
    f.render.meshInstances[0].material = boomMat;
    f.setPosition(toX, 1.0, toZ);
    f.setLocalScale(0.5, 0.5, 0.5);
    root.addChild(f);
    flashes.push({ e: f, t: 0, dur: 0.35, max: radius * 1.6 });
  }

  function die(en) {
    en.alive = false;
    hitStop(app, 20, 0.05); // kill micro-stop (boss-stop layers on top in carl-player)
    en.bar.style.display = 'none';
    en.entity.setLocalEulerAngles(0, en.entity.getLocalEulerAngles().y, 0);
    if (en.model.anim) en.model.anim.speed = 1;
    setClip(en, 'death', 1, false);
    setTimeout(() => { try { en.entity.destroy(); } catch (_) {} }, 1800);
    if (onKill) onKill(en);
  }

  // scale to profile height + plant feet at y=0 (meters-scale models, but
  // measure — never trust an exporter). Re-ground once after the first clip
  // shifts the pose (the Donut lesson).
  function trySetup(en) {
    const mis = [];
    en.model.findComponents('render').forEach((r) => r.meshInstances.forEach((m) => mis.push(m)));
    if (!mis.length) return;
    const bb = mis[0].aabb.clone();
    for (let i = 1; i < mis.length; i++) bb.add(mis[i].aabb);
    const h = bb.halfExtents.y * 2;
    if (h < 0.001) return;
    const s = en.height / h;
    en.model.setLocalScale(s, s, s);
    en.ready = true;
    en.groundAt = en.age + 0.5;
    ground(en);
    setClip(en, 'idle');
  }
  function ground(en) {
    const mis = [];
    en.model.findComponents('render').forEach((r) => r.meshInstances.forEach((m) => mis.push(m)));
    if (!mis.length) return;
    const bb = mis[0].aabb.clone();
    for (let i = 1; i < mis.length; i++) bb.add(mis[i].aabb);
    const lp = en.model.getLocalPosition();
    en.model.setLocalPosition(lp.x, lp.y + (0 - (bb.center.y - bb.halfExtents.y)), lp.z);
  }

  // Smoothed facing — snapping lookAt every frame reads as teleport-turns.
  // Same exponential yaw chase as Carl/Donut (facing dir = (sin yaw, cos yaw)).
  const TURN_RATE = 12;
  function face(en, tx, tz, dt = 1 / 60) {
    const dx = tx - en.x, dz = tz - en.z;
    if (Math.abs(dx) + Math.abs(dz) < 0.001) return;
    const target = Math.atan2(dx, dz) * (180 / Math.PI);
    let diff = target - en.yaw;
    while (diff > 180) diff -= 360;
    while (diff < -180) diff += 360;
    en.yaw += diff * (1 - Math.exp(-TURN_RATE * dt));
    en.entity.setEulerAngles(0, en.yaw, 0);
  }
  // separation steering: mobs are individuals, not a fusion reactor — each
  // pushes away from packmates closer than SEP_R (inverse-square falloff)
  const SEP_R = 1.3;
  function sepVec(en) {
    let sx = 0, sz = 0;
    for (const o of enemies) {
      if (o === en || !o.alive) continue;
      const dx = en.x - o.x, dz = en.z - o.z;
      const d = Math.hypot(dx, dz);
      if (d > SEP_R || d < 0.001) continue;
      const push = (SEP_R - d) / (d * d + 0.1);
      sx += dx / d * push; sz += dz / d * push;
    }
    return { sx, sz };
  }
  function walk(en, tx, tz, speed, dt) {
    const dx = tx - en.x, dz = tz - en.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return true;
    const s = sepVec(en);
    let mx = dx / d + s.sx * 1.3, mz = dz / d + s.sz * 1.3;
    const ml = Math.hypot(mx, mz) || 1;
    const nx = en.x + (mx / ml) * speed * dt, nz = en.z + (mz / ml) * speed * dt;
    const r = collideWalls(en.x, en.z, nx, nz, walls, 0.6);
    en.x = r.x; en.z = r.z;
    en.entity.setPosition(en.x, 0, en.z);
    face(en, tx, tz, dt);
    return d < 0.3;
  }
  // Gait speedometer: scale locomotion clip rate to ACTUAL travel speed so
  // feet grip the ground even when walls/separation slow a mob (the same
  // no-ice-skating rule as Carl and Donut). Naturals = clip stride speed at
  // profile scale; tuned by eye at game zoom, RectoR gates.
  const NATURAL = { chase: 3.2, patrol: 0.8 };
  function gaitRate(en, key, v) {
    const nat = NATURAL[key] * (en.height / 1.2); // stride scales with body size
    return Math.max(0.5, Math.min(1.9, v / Math.max(nat, 0.1)));
  }
  // gentle shove for stationary states (holding ground in reach) — keeps a
  // ring of attackers instead of a stack
  function separate(en, dt) {
    const s = sepVec(en);
    if (!s.sx && !s.sz) return;
    const r = collideWalls(en.x, en.z, en.x + s.sx * 1.6 * dt, en.z + s.sz * 1.6 * dt, walls, 0.6);
    en.x = r.x; en.z = r.z;
    en.entity.setPosition(en.x, 0, en.z);
  }

  function update(dt) {
    // hitch guard: one huge dt (tab switch, GC) must not teleport every mob —
    // the same fixed-ceiling clamp Carl's loop uses
    dt = Math.min(dt, 0.05);
    nowT += dt;
    // projectiles: parabolic arc → land → boom
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i]; p.t += dt;
      const u = Math.min(1, p.t / p.dur);
      const x = p.fromX + (p.toX - p.fromX) * u, z = p.fromZ + (p.toZ - p.fromZ) * u;
      p.e.setPosition(x, 1.2 + 7 * u * (1 - u), z);
      p.e.rotateLocal(600 * dt, 300 * dt, 0);
      if (u >= 1) { explode(p.toX, p.toZ, p.dmg, p.radius); p.e.destroy(); projectiles.splice(i, 1); }
    }
    // explosion flashes: grow + fade
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i]; f.t += dt;
      const u = f.t / f.dur;
      const sc = f.max * u; f.e.setLocalScale(sc, sc, sc);
      boomMat.opacity = Math.max(0, 1 - u); boomMat.update();
      if (u >= 1) { f.e.destroy(); flashes.splice(i, 1); }
    }

    const cp = carlPosFn ? carlPosFn() : null;
    for (const en of enemies) {
      if (!en.alive) continue;
      en.age += dt;
      if (!en.ready) { trySetup(en); continue; }
      if (en.groundAt > 0 && en.age >= en.groundAt) { ground(en); en.groundAt = -1; }

      // --- knockback: impulse decays exponentially, wall-aware ---
      if (en.kbx || en.kbz) {
        const nx = en.x + en.kbx * dt, nz = en.z + en.kbz * dt;
        const r = collideWalls(en.x, en.z, nx, nz, walls, 0.6);
        en.x = r.x; en.z = r.z; en.entity.setPosition(en.x, 0, en.z);
        const decay = Math.exp(-7 * dt);
        en.kbx *= decay; en.kbz *= decay;
        if (Math.hypot(en.kbx, en.kbz) < 0.15) { en.kbx = 0; en.kbz = 0; }
      }
      // --- downed: frozen tilt, no AI until it scrambles back up ---
      if (en.downed) {
        en.downed -= dt;
        if (en.downed <= 0) {
          en.downed = 0;
          en.entity.setLocalEulerAngles(0, en.entity.getLocalEulerAngles().y, 0);
          if (en.model.anim) en.model.anim.speed = 1;
          en.clip = null; // force clip refresh
        }
      }

      const staggered = Math.hypot(en.kbx, en.kbz) >= 1;
      if (!cp || en.downed || staggered) {
        // still tick cooldowns while helpless
        if (en.atkCd > 0) en.atkCd -= dt;
        if (en.jumpCd > 0) en.jumpCd -= dt;
      } else {
        const dx = cp.x - en.x, dz = cp.z - en.z;
        const dist = Math.hypot(dx, dz);
        if (en.atkCd > 0) en.atkCd -= dt;
        if (en.jumpCd > 0) en.jumpCd -= dt;

        // aggro check (throttled LOS). While a parley holds the stage (first
        // goblin conversation beat), regular mobs stay unaggroed — being hit
        // still wakes them via the damage path (RectoR 2026-07-29).
        if (!en.aggroed && !(aggroHeld && !en.boss)) {
          en.losT -= dt;
          if (dist < en.aggroR && en.losT <= 0) {
            en.losT = 0.25;
            if (hasLOS(en.x, en.z, cp.x, cp.z)) {
              en.aggroed = true;
              if (en.boss && en.anims.roar && !en.introDone) {
                en.state = 'intro';
                setClip(en, 'roar', 1, false);
                face(en, cp.x, cp.z);
                if (window.__audio) window.__audio.play('stinger_boss', { vol: 0.8, throttle: 3000 });
              }
            }
          }
        }

        if (en.state === 'intro') {
          if (clipDone(en)) { en.introDone = true; en.state = 'chase'; }
        } else if (en.state === 'attack') {
          face(en, cp.x, cp.z, dt);
          // contact frame: the swipe lands mid-clip, only if Carl is still in range
          if (!en.hitDone && clipProg(en) > 0.38) {
            en.hitDone = true;
            if (dist < en.reach + 0.6 && onHitCarl) { lastCarlHitAt = nowT; onHitCarl(en.dmg, en); }
          }
          if (clipDone(en)) { en.state = 'chase'; en.atkCd = en.boss ? 1.6 : 1.2; }
        } else if (en.state === 'jump') {
          // chieftain gap-closer: lunge along the clip, damage on landing
          const d2 = Math.max(dist, 0.001);
          const r = collideWalls(en.x, en.z, en.x + (dx / d2) * 6.5 * dt, en.z + (dz / d2) * 6.5 * dt, walls, 0.6);
          en.x = r.x; en.z = r.z; en.entity.setPosition(en.x, 0, en.z);
          face(en, cp.x, cp.z, dt);
          if (!en.hitDone && clipProg(en) > 0.62) {
            en.hitDone = true;
            if (dist < 2.6 && onHitCarl) { lastCarlHitAt = nowT; onHitCarl(Math.round(en.dmg * 1.4), en); }
          }
          if (clipDone(en)) { en.state = 'chase'; en.jumpCd = 6; }
        } else if (en.aggroed) {
          // boss leash: past the chamber edge he breaks off and stalks home
          if (en.boss && Math.hypot(en.x - en.home.x, en.z - en.home.z) > en.leash) {
            en.aggroed = false; en.state = 'return';
            setClip(en, 'patrol', 1.2);
          } else if (dist <= en.reach && en.atkCd <= 0) {
            en.state = 'attack'; en.hitDone = false;
            setClip(en, en.boss && Math.random() < 0.5 ? 'attack2' : 'attack', 1.5, false);
            face(en, cp.x, cp.z, dt);
          } else if (en.boss && en.jumpCd <= 0 && en.anims.jump && dist > 3.5 && dist < 8) {
            en.state = 'jump'; en.hitDone = false;
            setClip(en, 'jump', 1.2, false);
          } else if (dist > en.reach) {
            en.state = 'chase';
            setClip(en, 'chase');
            walk(en, cp.x, cp.z, en.speed, dt);
          } else {
            // in reach but attack on cooldown: hold ground, stay faced, breathe
            setClip(en, 'idle');
            face(en, cp.x, cp.z, dt);
            separate(en, dt);
          }
        } else if (en.state === 'return') {
          setClip(en, 'patrol', 1.2);
          if (walk(en, en.home.x, en.home.z, en.speed * 0.6, dt)) { en.state = 'idle'; setClip(en, 'idle'); }
        } else {
          // unaggroed: lazy patrol around home
          en.patrolT -= dt;
          if (en.tgt) {
            setClip(en, 'patrol');
            if (walk(en, en.tgt.x, en.tgt.z, 0.9, dt)) { en.tgt = null; en.patrolT = 2 + Math.random() * 3; setClip(en, 'idle'); }
          } else {
            setClip(en, 'idle');
            if (en.patrolT <= 0 && !en.boss) {
              const a = Math.random() * Math.PI * 2, rr = 1.5 + Math.random() * 2.5;
              en.tgt = { x: en.home.x + Math.cos(a) * rr, z: en.home.z + Math.sin(a) * rr };
            } else if (en.patrolT <= 0) {
              en.patrolT = 3 + Math.random() * 3; // boss holds his ground
            }
          }
        }
      }

      // gait speedometer: locomotion clip rate follows ACTUAL travel speed
      const v = Math.hypot(en.x - en.px, en.z - en.pz) / dt;
      en.px = en.x; en.pz = en.z;
      if (en.clip === 'chase' || en.clip === 'patrol') {
        en.model.anim.speed = gaitRate(en, en.clip, v);
      }

      // damage flash (tint materials red briefly)
      if (en.flash > 0) {
        en.flash -= dt;
        const on = en.flash > 0;
        // WHITE hit-flash (research-verified standard) — red is reserved for
        // the player-damage screen flash
        en.mats.forEach((m) => { m.emissive = on ? new pc.Color(0.85, 0.85, 0.8) : new pc.Color(0, 0, 0); m.update(); });
      }
      // HP bar billboard (show once damaged)
      if (en.hp < en.maxHp) {
        const s = camera.camera.worldToScreen(new pc.Vec3(en.x, en.height + 0.7, en.z));
        if (s.z > 0) {
          en.bar.style.display = ''; en.bar.style.left = s.x + 'px'; en.bar.style.top = s.y + 'px';
          en.barFill.style.width = Math.max(0, (en.hp / en.maxHp) * 100) + '%';
        } else en.bar.style.display = 'none';
      }
    }
  }

  return {
    spawn, spawnBoss, damageAt, throwBomb, update, enemies, finishableAt, finish,
    /** Parley hold: while true, regular mobs never self-aggro (boss + damage
     *  paths unaffected). Used for the first-goblin conversation beat. */
    setAggroHeld: (v) => { aggroHeld = !!v; },
    setWalls: (w) => { walls = w || []; },
    setCarl: (fn) => { carlPosFn = fn; },
    liveCount: () => enemies.filter((e) => e.alive).length,
    /** True while a fight is actually happening: an aggroed mob is near Carl
     *  or Carl was hit in the last 4s. Drives notification deferral. */
    inCombat: () => {
      if (nowT - lastCarlHitAt < 4) return true;
      const cp = carlPosFn ? carlPosFn() : null;
      if (!cp) return false;
      return enemies.some((e) => e.alive && e.aggroed && Math.hypot(e.x - cp.x, e.z - cp.z) < 14);
    },
  };
}
