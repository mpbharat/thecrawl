import * as pc from '../lib/playcanvas.min.mjs';
import { toonifyEntity } from './style.js';

// ---------------------------------------------------------------------------
// Broadcast drone — the watching-show layer made diegetic (WORLD-VISION #8).
// hero_drone_body floats and banks on a slow orbit around Carl; the gimbal
// lens (child at (0,0,+0.20), barrel along +Z, emissive rec dot) tracks him
// independently. The dungeon performs back at the player.
// ---------------------------------------------------------------------------

const ORBIT_R = 4.6, ORBIT_H = 3.1, ORBIT_SPEED = 0.32; // rad/s — lazy circle
const FOLLOW_K = 2.2; // soft chase of the orbit point (it drifts, not rails)

export function createDrone(app, { anchor }) {
  const body = new pc.Entity('drone');
  app.root.addChild(body);
  let lens = null;
  let ready = false;
  let angle = Math.random() * Math.PI * 2;
  let t = 0;
  const _target = new pc.Vec3();

  app.assets.loadFromUrl('assets/env/suburbia/hero_drone_body.glb', 'container', (err, asset) => {
    if (err) { console.warn('[drone] body missing — watching-show layer idle'); return; }
    const model = asset.resource.instantiateRenderEntity();
    body.addChild(model);
    toonifyEntity(model);
    app.assets.loadFromUrl('assets/env/suburbia/hero_drone_lens.glb', 'container', (err2, asset2) => {
      if (err2) { console.warn('[drone] lens missing'); ready = true; return; }
      lens = asset2.resource.instantiateRenderEntity();
      body.addChild(lens);
      lens.setLocalPosition(0, 0, 0.20); // gimbal mount per contract
      toonifyEntity(lens);
      ready = true;
      console.log('DRONE: on station');
    });
    const p = anchor.getPosition();
    body.setPosition(p.x + ORBIT_R, ORBIT_H, p.z);
  });

  function update(dt) {
    if (!ready) return;
    t += dt;
    angle += ORBIT_SPEED * dt;
    const cp = anchor.getPosition();
    _target.set(
      cp.x + Math.cos(angle) * ORBIT_R,
      ORBIT_H + Math.sin(t * 1.7) * 0.22, // idle bob
      cp.z + Math.sin(angle) * ORBIT_R,
    );
    const p = body.getPosition();
    const k = 1 - Math.exp(-FOLLOW_K * dt);
    body.setPosition(p.x + (_target.x - p.x) * k, p.y + (_target.y - p.y) * k, p.z + (_target.z - p.z) * k);
    // body faces its direction of travel (tangent), with a light bank
    body.setEulerAngles(0, (angle * 180 / Math.PI) + 180, Math.sin(t * 0.9) * 4);
    // the lens does the watching: aim at Carl's chest. lookAt points local -Z
    // at the target; the barrel is +Z per contract, so flip after.
    if (lens) {
      lens.lookAt(cp.x, cp.y + 1.2, cp.z);
      lens.rotateLocal(0, 180, 0);
    }
  }

  const api = { update, body, isReady: () => ready };
  if (typeof window !== 'undefined') window.__drone = api;
  return api;
}
