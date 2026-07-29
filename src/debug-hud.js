import * as pc from '../lib/playcanvas.min.mjs';

// ---------------------------------------------------------------------------
// Debug HUD — live on-screen telemetry (Minecraft-F3 / Unreal-`stat` style).
// Renders a text overlay (FPS, dt, position, velocity, state) plus world-space
// gizmos (bounds box, facing ray, velocity ray) via immediate-mode drawLine.
// The game reports its own state so we read it on screen instead of polling.
//
// Toggle with the backtick key (`). On by default in the standalone test page.
// ---------------------------------------------------------------------------

const _prev = new pc.Vec3();
const _cur  = new pc.Vec3();

/**
 * @param {pc.Application} app
 * @param {object} opts
 * @param {pc.Entity} opts.target   entity to report (Carl's anchor)
 * @param {pc.Entity} opts.camera   camera entity (for distance / centering readout)
 * @param {number}    opts.bounds   ±bounds clamp, for the gizmo box
 * @param {() => string} [opts.getState]  returns the current anim state string
 */
export function startDebugHud(app, { target, camera, bounds = 14, getState } = {}) {
  // --- text overlay ---
  const el = document.createElement('div');
  el.style.cssText = [
    'position:fixed', 'top:8px', 'left:8px', 'z-index:9999',
    'font:12px/1.45 ui-monospace,Menlo,Consolas,monospace',
    'color:#8fffa8', 'background:rgba(0,0,0,0.55)', 'padding:8px 10px',
    'border:1px solid #2a6', 'border-radius:5px', 'white-space:pre',
    'pointer-events:none', 'text-shadow:0 1px 2px #000',
  ].join(';');
  document.body.appendChild(el);

  let visible = false; // hidden by default — backtick (`) brings it back for dev
  el.style.display = 'none';
  window.addEventListener('keydown', (e) => {
    if (e.key === '`') { visible = !visible; el.style.display = visible ? 'block' : 'none'; }
  });

  // --- telemetry stream to local collector (pipeline/telemetry_server.py on :8301) ---
  // The game POSTs movement samples to a file on disk so it can be read directly,
  // no screenshots. Batched every ~250ms; silently skips if the server isn't up.
  const TELEMETRY_URL = 'http://localhost:8301/t';
  let tbatch = [], tStart = performance.now(), tFlush = 0;

  // --- rolling stats ---
  _prev.copy(target.getPosition());
  let fps = 60, maxDt = 0, maxStep = 0, jumpCount = 0;
  const RED = pc.Color.RED, GREEN = pc.Color.GREEN, YELLOW = pc.Color.YELLOW, CYAN = pc.Color.CYAN;

  app.on('update', (dt) => {
    _cur.copy(target.getPosition());
    const step  = Math.hypot(_cur.x - _prev.x, _cur.z - _prev.z); // world units this frame
    const speed = dt > 0 ? step / dt : 0;                          // units/sec
    fps = fps * 0.9 + (1 / Math.max(dt, 1e-4)) * 0.1;              // smoothed
    maxDt = Math.max(maxDt, dt);
    // a per-frame step far beyond run speed*dt signals a teleport/jump
    const expected = 4 * dt; // ~run speed ceiling
    if (step > expected * 2.5 && step > 0.1) { jumpCount++; maxStep = Math.max(maxStep, step); }

    // --- world gizmos (DEV ONLY — gated by the backtick toggle like the text
    //     panel; these were drawing unconditionally, so the yellow velocity ray
    //     showed in normal play — RectoR 2026-07-29) ---
    if (visible) {
      const y = 0.03;
      // bounds box on the ground
      const b = bounds;
      const corners = [[-b,-b],[b,-b],[b,b],[-b,b]];
      for (let i = 0; i < 4; i++) {
        const a = corners[i], c = corners[(i + 1) % 4];
        app.drawLine(new pc.Vec3(a[0], y, a[1]), new pc.Vec3(c[0], y, c[1]), CYAN);
      }
      // facing ray (green) — where his body points
      const yaw = target.getEulerAngles().y * Math.PI / 180;
      app.drawLine(
        new pc.Vec3(_cur.x, y, _cur.z),
        new pc.Vec3(_cur.x + Math.sin(yaw) * 2, y, _cur.z + Math.cos(yaw) * 2),
        GREEN,
      );
      // velocity ray (yellow) — actual movement this frame, scaled up to see it
      if (step > 1e-4) {
        const inv = 1 / step;
        app.drawLine(
          new pc.Vec3(_cur.x, y + 0.05, _cur.z),
          new pc.Vec3(_cur.x + (_cur.x - _prev.x) * inv * 2, y + 0.05, _cur.z + (_cur.z - _prev.z) * inv * 2),
          YELLOW,
        );
      }
      // origin cross
      app.drawLine(new pc.Vec3(-0.5, y, 0), new pc.Vec3(0.5, y, 0), RED);
      app.drawLine(new pc.Vec3(0, y, -0.5), new pc.Vec3(0, y, 0.5), RED);
    }

    // --- stream a compact sample to the telemetry collector ---
    tbatch.push({
      t: Math.round(performance.now() - tStart),
      x: +_cur.x.toFixed(3), z: +_cur.z.toFixed(3),
      vel: +speed.toFixed(2), step: +step.toFixed(3),
      dt: +(dt * 1000).toFixed(1), fps: +fps.toFixed(0),
      st: getState ? getState() : '?', yaw: +target.getEulerAngles().y.toFixed(0),
      jumps: jumpCount,
    });
    tFlush += dt;
    if (tFlush > 0.25 && tbatch.length) {
      tFlush = 0;
      const payload = JSON.stringify(tbatch); tbatch = [];
      fetch(TELEMETRY_URL, { method: 'POST', body: payload,
        headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(() => {});
    }

    if (!visible) { _prev.copy(_cur); return; }

    // --- camera readout ---
    let camDist = 0, offX = 0, offY = 0;
    if (camera) {
      const cp = camera.getPosition();
      camDist = Math.hypot(cp.x - _cur.x, cp.y - _cur.y, cp.z - _cur.z);
      const w = app.graphicsDevice.width, h = app.graphicsDevice.height;
      const s = camera.camera.worldToScreen(_cur);
      offX = (s.x - w / 2) / w; offY = (s.y - h / 2) / h;
    }

    el.textContent =
      `FPS ${fps.toFixed(0)}   dt ${(dt * 1000).toFixed(1)}ms  (max ${(maxDt * 1000).toFixed(0)})\n` +
      `pos   x ${_cur.x.toFixed(2)}   z ${_cur.z.toFixed(2)}\n` +
      `vel   ${speed.toFixed(2)} u/s   step ${step.toFixed(3)}\n` +
      `state ${getState ? getState() : '?'}   yaw ${target.getEulerAngles().y.toFixed(0)}°\n` +
      `cam   dist ${camDist.toFixed(1)}   screenOff x${offX.toFixed(2)} y${offY.toFixed(2)}\n` +
      `bounds ±${bounds}   JUMPS ${jumpCount}${jumpCount ? ' (max step ' + maxStep.toFixed(2) + ')' : ''}`;

    _prev.copy(_cur);
  });

  // MiniStats perf overlay (draw calls / frame time), if present in this build.
  try { if (pc.MiniStats) new pc.MiniStats(app); } catch (_) { /* optional */ }

  return el;
}
