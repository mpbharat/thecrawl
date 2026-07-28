import * as pc from '../lib/playcanvas.min.mjs';

// ── FX: dash burst particles, camera micro-shake, landing dust ───────────────
//
// Camera shake approach:
//   This module maintains a shake state (amplitude + remaining time). On each
//   app.on('update') tick registered by initFx(), it decays the offset with a
//   dampened random walk. camera.js imports getShakeOffset() and adds it to
//   the camera world position AFTER its lerp step — so shake rides on top of
//   smooth follow without fighting it. The returned Vec3 is a module-level
//   scratch; callers MUST NOT hold a reference across frames (read and apply
//   immediately). Zero per-frame allocations.
//
// Particles (manual pool — not pc.ParticleSystemComponent):
//   Two pools of tiny emissive sphere entities:
//     • BURST pool (16): ember-orange, fired on dash start.
//     • DUST  pool  (8): sandy-tan, fired on dash end (landing puff).
//   All entities live permanently in app.root at scale 0 when idle.
//   Activation sets position + velocity; the update tick advances position,
//   scales the sphere up quickly then shrinks it to 0 over its lifetime.
//   No material updates per frame — brightness fades naturally as the emissive
//   sphere shrinks, and bloom amplifies it at peak size.
//   Emissive + additive blend keeps particles feeding the bloom pass.
// ─────────────────────────────────────────────────────────────────────────────

// ── Shake state ──────────────────────────────────────────────────────────────
let _shakeAmp  = 0;
let _shakeDur  = 1; // avoid division by zero on first call
let _shakeTime = 0;
let _shakeScale = 1; // accessibility knob (research: shake MUST be scalable/off)
const _shakeOffset = new pc.Vec3(); // read-only to callers
// directional camera kick: a fast-decaying offset opposite the attack
// direction — distinct from random shake (Vlambeer camera-kick)
let _kickX = 0, _kickZ = 0;

// ── Particle pool constants ───────────────────────────────────────────────────
const BURST_POOL  = 16;
const DUST_POOL   = 8;
const BURST_LIFE  = 0.4;  // seconds
const DUST_LIFE   = 0.55; // seconds

// ── Pool state (initialized in initFx) ──────────────────────────────────────
let _burstEnt   = /** @type {pc.Entity[]} */ ([]);
let _burstState = /** @type {Array<{active:boolean,timer:number,lt:number,vx:number,vy:number,vz:number}>} */ ([]);
let _dustEnt    = /** @type {pc.Entity[]} */ ([]);
let _dustState  = /** @type {Array<{active:boolean,timer:number,lt:number,vx:number,vy:number,vz:number}>} */ ([]);

// ── Helpers ──────────────────────────────────────────────────────────────────
function _particleMat(r, g, b, intensity) {
  const m = new pc.StandardMaterial();
  m.diffuse   = new pc.Color(0, 0, 0);
  m.emissive  = new pc.Color(r, g, b);
  m.emissiveIntensity = intensity;
  m.useLighting = false;
  m.blendType  = pc.BLEND_ADDITIVE;
  m.depthWrite = false;
  m.update();
  return m;
}

function _tickPool(ents, states, count, maxScale, expandFrac, gravity, dt) {
  for (let i = 0; i < count; i++) {
    const s = states[i];
    if (!s.active) continue;
    s.timer += dt;
    const t = s.timer / s.lt;
    if (t >= 1) {
      s.active = false;
      ents[i].setLocalScale(0, 0, 0);
      continue;
    }
    const e = ents[i];
    const p = e.getPosition();
    e.setPosition(p.x + s.vx * dt, p.y + s.vy * dt, p.z + s.vz * dt);
    s.vy -= gravity * dt;

    // Expand quickly (0 → maxScale) then shrink back to 0
    let sc;
    if (t < expandFrac) {
      sc = (t / expandFrac) * maxScale;
    } else {
      sc = maxScale * (1 - (t - expandFrac) / (1 - expandFrac));
    }
    e.setLocalScale(sc, sc, sc);
  }
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Initialise the FX system. Must be called once before dash/shake are used.
 * @param {pc.Application} app
 */
export function initFx(app) {
  const root = app.root;

  // Burst pool — ember orange, tight spheres
  const burstMat = _particleMat(0.95, 0.38, 0.06, 6);
  for (let i = 0; i < BURST_POOL; i++) {
    const e = new pc.Entity('fx_burst_' + i);
    e.addComponent('render', { type: 'sphere', castShadows: false });
    e.render.meshInstances[0].material = burstMat;
    e.setLocalScale(0, 0, 0);
    root.addChild(e);
    _burstEnt.push(e);
    _burstState.push({ active: false, timer: 0, lt: BURST_LIFE, vx: 0, vy: 0, vz: 0 });
  }

  // Dust pool — sandy tan, larger spheres
  const dustMat = _particleMat(0.80, 0.68, 0.48, 2.8);
  for (let i = 0; i < DUST_POOL; i++) {
    const e = new pc.Entity('fx_dust_' + i);
    e.addComponent('render', { type: 'sphere', castShadows: false });
    e.render.meshInstances[0].material = dustMat;
    e.setLocalScale(0, 0, 0);
    root.addChild(e);
    _dustEnt.push(e);
    _dustState.push({ active: false, timer: 0, lt: DUST_LIFE, vx: 0, vy: 0, vz: 0 });
  }

  app.on('update', (dt) => {
    // Shake decay
    if (_shakeTime > 0) {
      _shakeTime -= dt;
      if (_shakeTime <= 0) {
        _shakeTime = 0;
        _shakeOffset.set(0, 0, 0);
      } else {
        const decay = _shakeTime / _shakeDur;
        const amp   = _shakeAmp * decay * _shakeScale;
        _shakeOffset.set(
          (Math.random() * 2 - 1) * amp,
          (Math.random() * 2 - 1) * amp * 0.25,
          (Math.random() * 2 - 1) * amp,
        );
      }
    }
    // camera kick decays fast and rides on the shake offset
    if (_kickX || _kickZ) {
      _shakeOffset.x += _kickX * _shakeScale;
      _shakeOffset.z += _kickZ * _shakeScale;
      const kd = Math.exp(-14 * dt);
      _kickX *= kd; _kickZ *= kd;
      if (Math.abs(_kickX) + Math.abs(_kickZ) < 0.002) { _kickX = 0; _kickZ = 0; }
    }

    // Tick pools: (ents, states, count, maxScale, expandFrac, gravity, dt)
    _tickPool(_burstEnt, _burstState, BURST_POOL, 0.13, 0.12, 5.0, dt);
    _tickPool(_dustEnt,  _dustState,  DUST_POOL,  0.28, 0.08, 1.2, dt);
  });
}

/**
 * Ember burst at position — call at dash start.
 * @param {pc.Vec3} pos  World position (player anchor)
 */
export function dashBurst(pos) {
  const count = 12 + Math.floor(Math.random() * 5); // 12–16
  let spawned = 0;
  for (let i = 0; i < BURST_POOL && spawned < count; i++) {
    const s = _burstState[i];
    if (s.active) continue;
    const angle = Math.random() * Math.PI * 2;
    const speed = 2.8 + Math.random() * 3.5;
    s.active = true;
    s.timer  = 0;
    s.lt     = BURST_LIFE * (0.75 + Math.random() * 0.5);
    s.vx     = Math.cos(angle) * speed;
    s.vz     = Math.sin(angle) * speed;
    s.vy     = 1.2 + Math.random() * 2.8;
    _burstEnt[i].setPosition(
      pos.x + (Math.random() - 0.5) * 0.35,
      pos.y + 0.25 + Math.random() * 0.25,
      pos.z + (Math.random() - 0.5) * 0.35,
    );
    _burstEnt[i].setLocalScale(0, 0, 0);
    spawned++;
  }
}

/**
 * Dust puff at position — call when dash ends (landing).
 * @param {pc.Vec3} pos  World position (player anchor)
 */
export function dashDust(pos) {
  const count = 5 + Math.floor(Math.random() * 3); // 5–7
  let spawned = 0;
  for (let i = 0; i < DUST_POOL && spawned < count; i++) {
    const s = _dustState[i];
    if (s.active) continue;
    const angle = Math.random() * Math.PI * 2;
    const speed = 0.7 + Math.random() * 1.5;
    s.active = true;
    s.timer  = 0;
    s.lt     = DUST_LIFE * (0.7 + Math.random() * 0.6);
    s.vx     = Math.cos(angle) * speed;
    s.vz     = Math.sin(angle) * speed;
    s.vy     = 0.25 + Math.random() * 0.55;
    _dustEnt[i].setPosition(
      pos.x + (Math.random() - 0.5) * 0.4,
      pos.y + 0.08,
      pos.z + (Math.random() - 0.5) * 0.4,
    );
    _dustEnt[i].setLocalScale(0, 0, 0);
    spawned++;
  }
}

/**
 * Trigger a camera micro-shake.
 * @param {number} amp  Peak world-space offset (units), e.g. 0.06
 * @param {number} dur  Duration in seconds, e.g. 0.18
 */
export function shake(amp, dur) {
  _shakeAmp  = amp;
  _shakeDur  = dur > 0 ? dur : 0.001;
  _shakeTime = dur;
}

/**
 * Directional camera kick — displace the camera OPPOSITE the attack
 * direction for one sharp beat (decays exponentially).
 * @param {number} dirX @param {number} dirZ  attack direction (normalized-ish)
 * @param {number} amp  kick magnitude in world units, e.g. 0.12
 */
export function kick(dirX, dirZ, amp = 0.12) {
  _kickX = -dirX * amp;
  _kickZ = -dirZ * amp;
}

/**
 * Scale all screenshake/kick (accessibility). 0 disables, 1 default.
 */
export function setShakeScale(s) { _shakeScale = Math.max(0, s); }

/**
 * Get the current shake offset. Callers apply this to camera position.
 * The returned Vec3 is a module-level scratch — read immediately, do not store.
 * @returns {pc.Vec3}
 */
export function getShakeOffset() {
  return _shakeOffset;
}

// ── Hit-stop ─────────────────────────────────────────────────────────────────
// The classic action-game impact freeze: drop app.timeScale for a few dozen
// REAL milliseconds on a solid hit, then snap back. setTimeout is wall-clock,
// so the freeze length is unaffected by the timeScale it creates. Re-entrant:
// a new hit-stop replaces the pending restore instead of stacking.
let _hsTimer = null;
export function hitStop(app, ms = 70, scale = 0.05) {
  if (_hsTimer) clearTimeout(_hsTimer);
  app.timeScale = scale;
  _hsTimer = setTimeout(() => { app.timeScale = 1; _hsTimer = null; }, ms);
}
