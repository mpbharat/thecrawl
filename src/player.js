import * as pc from '../lib/playcanvas.min.mjs';
import { dashBurst, dashDust, shake } from './fx.js';

// ---------------------------------------------------------------------------
// Player controller — velocity-based movement + dash.
// Camera yaw is fixed at 45°: W moves "up-left" in the iso view.
// ---------------------------------------------------------------------------

const SPEED         = 6;    // units/s normal
const DASH_SPEED    = 18;   // units/s during dash
const DASH_DURATION = 0.15; // seconds dash lasts
const DASH_COOLDOWN = 0.5;  // seconds before dash is usable again
const BOUNDS        = 11;   // keep anchor within ±BOUNDS on X and Z
const TILT_DEG      = -4;   // lean forward when moving (degrees, pitch on model child)
const TURN_RATE     = 12;   // higher = snappier facing rotation

// Camera yaw = 45° — constants for rotating screen-space input into world space
const _SIN45 = Math.sin(45 * Math.PI / 180); // ≈ 0.7071
const _COS45 = Math.cos(45 * Math.PI / 180); // ≈ 0.7071

// Module-level scratch Vec3 (allocation-free in update loop)
const _pos = new pc.Vec3();

// Emissive color for dash flash (warm orange)
const _DASH_EMISSIVE = new pc.Color(0.8, 0.4, 0.0);

/**
 * Create the player controller.
 * @param {pc.Application} app
 * @param {pc.Entity}      anchor  The player anchor entity (GLB model is parented here)
 * @returns {{ move(dx:number, dz:number): void, dash(): void }}
 */
export function createPlayer(app, anchor) {
  // Raw input (set by input.js every frame or from touch events)
  let rawX = 0;
  let rawZ = 0;

  // Dash state
  let isDashing    = false;
  let dashTimer    = 0; // counts down while dashing
  let dashCooldown = 0; // counts down after dash ends

  // Smooth facing angle (degrees, world-Y rotation)
  let currentYaw = 0;

  // Model child — populated async when the GLB finishes loading
  let modelEntity   = null;
  let playerMats    = null; // deduplicated material list
  let savedEmissive = null; // per-material saved Color values

  // ---------------------------------------------------------------------------
  // Discover model child + collect materials (runs every frame until found)
  // ---------------------------------------------------------------------------
  function tryFindModel() {
    if (modelEntity) return;
    if (!anchor.children || anchor.children.length === 0) return;

    modelEntity = anchor.children[0];
    playerMats    = [];
    savedEmissive = [];

    const seen = new Set();
    for (const render of modelEntity.findComponents('render')) {
      for (const mi of render.meshInstances) {
        if (!mi.material || seen.has(mi.material)) continue;
        // Skip outline materials (front-face culled, shared with pillar outlines)
        if (mi.material.cull === pc.CULLFACE_FRONT) continue;
        seen.add(mi.material);
        playerMats.push(mi.material);
        savedEmissive.push(new pc.Color(
          mi.material.emissive.r,
          mi.material.emissive.g,
          mi.material.emissive.b,
        ));
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Emissive flash helpers
  // ---------------------------------------------------------------------------
  function flashOn() {
    if (!playerMats) return;
    for (const mat of playerMats) {
      mat.emissive.copy(_DASH_EMISSIVE);
      mat.update();
    }
  }

  function flashOff() {
    if (!playerMats) return;
    for (let i = 0; i < playerMats.length; i++) {
      playerMats[i].emissive.copy(savedEmissive[i]);
      playerMats[i].update();
    }
  }

  // ---------------------------------------------------------------------------
  // Per-frame update
  // ---------------------------------------------------------------------------
  app.on('update', (dt) => {
    tryFindModel();

    // Tick dash timers
    if (dashTimer > 0) {
      dashTimer -= dt;
      if (dashTimer <= 0) {
        dashTimer = 0;
        isDashing = false;
        flashOff();
        dashDust(anchor.getPosition());
      }
    }
    if (dashCooldown > 0) {
      dashCooldown -= dt;
      if (dashCooldown < 0) dashCooldown = 0;
    }

    // Rotate raw (screen-space) input by camera yaw=45° → world-space direction
    // rawX = right  (+1=D/strafe-right),  rawZ = forward (+1=S/backward)
    const worldX =  rawX * _COS45 + rawZ * _SIN45;
    const worldZ = -rawX * _SIN45 + rawZ * _COS45;

    const len = Math.sqrt(worldX * worldX + worldZ * worldZ);
    const moving = len > 0.01;

    // Move
    const p = anchor.getPosition();
    _pos.set(p.x, p.y, p.z);

    // Determine movement direction vector (nx, nz normalised)
    let nx = 0, nz = 0;
    if (moving) {
      nx = worldX / len;
      nz = worldZ / len;
    } else if (isDashing) {
      // Stationary dash: move toward current facing direction
      const rad = currentYaw * Math.PI / 180;
      nx = Math.sin(rad);
      nz = Math.cos(rad);
    }

    if (moving || isDashing) {
      const speed = isDashing ? DASH_SPEED : SPEED;

      _pos.x += nx * speed * dt;
      _pos.z += nz * speed * dt;

      // Clamp to room bounds
      _pos.x = Math.max(-BOUNDS, Math.min(BOUNDS, _pos.x));
      _pos.z = Math.max(-BOUNDS, Math.min(BOUNDS, _pos.z));
    }

    // Only update facing yaw when moving (not during stationary dash)
    if (moving) {
      const targetYaw = Math.atan2(nx, nz) * (180 / Math.PI);
      let diff = targetYaw - currentYaw;
      // Shortest-path angle
      while (diff >  180) diff -= 360;
      while (diff < -180) diff += 360;
      currentYaw += diff * (1 - Math.exp(-TURN_RATE * dt));
      // Keep currentYaw in bounds to avoid drift
      while (currentYaw >  180) currentYaw -= 360;
      while (currentYaw < -180) currentYaw += 360;

      anchor.setEulerAngles(0, currentYaw, 0);
    }

    anchor.setPosition(_pos);

    // Model tilt: lean into movement, return upright when still
    if (modelEntity) {
      const euler = modelEntity.getLocalEulerAngles();
      const targetTilt = moving ? TILT_DEG : 0;
      const alpha = Math.min(TURN_RATE * dt, 1);
      const newTilt = euler.x + (targetTilt - euler.x) * alpha;
      modelEntity.setLocalEulerAngles(newTilt, 0, 0);
    }
  });

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------
  return {
    /** Set movement direction from raw input (screen-space). dx=right, dz=forward. */
    move(dx, dz) {
      rawX = dx;
      rawZ = dz;
    },
    /** Trigger a dash (ignored if on cooldown or already dashing). */
    dash() {
      if (isDashing || dashCooldown > 0) return;
      isDashing    = true;
      dashTimer    = DASH_DURATION;
      dashCooldown = DASH_COOLDOWN;
      flashOn();
      dashBurst(anchor.getPosition());
      shake(0.06, 0.18);
    },
  };
}
