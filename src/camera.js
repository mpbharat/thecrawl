import * as pc from '../lib/playcanvas.min.mjs';
import { getShakeOffset } from './fx.js';

// Iso camera offset: pitch ≈ -35°, yaw = 45°
// Camera sits at (target + OFFSET) and looks toward target.
// In PlayCanvas, camera forward is its -Z axis.
// At yaw 45°, pitch -35°: forward ≈ (-0.579, -0.574, -0.579).
// To look AT the target, offset = -forward * distance along (+1,+1,+1).
// Larger magnitude = more zoomed out. 13 ≈ 22.5 units back, tuned for mobile +
// PC readability per feedback 2026-07-07 (was 8.5).
const OFFSET = new pc.Vec3(13, 13, 13);

// Reused scratch vectors (avoid allocation every frame)
const _desired = new pc.Vec3();
const _tmp     = new pc.Vec3();

/**
 * Create an isometric-feel camera that smoothly follows `target`.
 * Pitch ≈ -35°, yaw = 45°, FOV = 25° (long-lens ortho feel).
 *
 * @param {pc.Application} app
 * @param {pc.Entity}      target  Entity to follow (player or anchor)
 * @returns {pc.Entity}            Camera entity. Caller adds the returned entity to the scene.
 */
export function makeIsoCamera(app, target) {
  const camera = new pc.Entity('isoCamera');
  camera.addComponent('camera', {
    fov: 25,
    nearClip: 0.1,
    farClip: 200,
    clearColor: new pc.Color(0.04, 0.04, 0.06), // cave-dark void, matches dungeon fog — geometry fades into darkness (Hades-style abyss)
  });

  // Snap camera to initial position before first frame
  const startPos = target.getPosition();
  camera.setPosition(
    startPos.x + OFFSET.x,
    startPos.y + OFFSET.y,
    startPos.z + OFFSET.z
  );
  // Fixed iso angle: pitch -35°, yaw 45°
  camera.setLocalEulerAngles(-35, 45, 0);

  // Cutscene overrides: the director can retarget the follow (an entity or a
  // fixed {x,y,z} point) and ease a zoom multiplier on the iso offset.
  let followTarget = target;
  let zoomCur = 1, zoomFrom = 1, zoomTo = 1, zoomT = 1, zoomDur = 0;

  // Smooth lerp-follow every frame
  app.on('update', (dt) => {
    if (zoomT < 1) {
      zoomT = Math.min(1, zoomT + dt / Math.max(zoomDur, 0.0001));
      const e = zoomT < 0.5 ? 2 * zoomT * zoomT : 1 - Math.pow(-2 * zoomT + 2, 2) / 2; // easeInOutQuad
      zoomCur = zoomFrom + (zoomTo - zoomFrom) * e;
    }
    const tPos = followTarget.getPosition ? followTarget.getPosition() : followTarget;
    _desired.set(tPos.x + OFFSET.x * zoomCur, tPos.y + OFFSET.y * zoomCur, tPos.z + OFFSET.z * zoomCur);
    // lerp(current, desired, alpha) — clamped so dt spikes don't teleport.
    // Factor 14 keeps the target near-centered while running (was 5, which let
    // Carl outrun the camera and drift to the frame edge).
    const alpha = 1 - Math.exp(-14 * dt);
    _tmp.lerp(camera.getPosition(), _desired, alpha);
    // Add micro-shake offset on top of smooth follow (read-only reference)
    const _off = getShakeOffset();
    _tmp.x += _off.x;
    _tmp.y += _off.y;
    _tmp.z += _off.z;
    camera.setPosition(_tmp);
  });

  /** Retarget the follow. Pass an entity, a {x,y,z} point, or null to restore the player. */
  camera.follow = (t) => { followTarget = t || target; };
  /** Ease the iso-offset zoom multiplier (1 = default, <1 closer, >1 wider). */
  camera.setZoom = (mult, seconds = 0.8) => {
    zoomFrom = zoomCur; zoomTo = mult; zoomDur = seconds; zoomT = seconds <= 0 ? 1 : 0;
    if (seconds <= 0) zoomCur = mult;
  };

  return camera;
}
