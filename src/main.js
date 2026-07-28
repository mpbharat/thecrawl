import * as pc from '../lib/playcanvas.min.mjs';
import { buildRoom } from './scene.js';
import { makeIsoCamera } from './camera.js';
import { toonifyEntity, addOutline, enableBloom } from './style.js';
import { createPlayer } from './player.js';
import { bindInput } from './input.js';
import { initFx } from './fx.js';

/**
 * Bootstrap the PlayCanvas application.
 * @param {HTMLCanvasElement} canvas
 * @returns {{ app: pc.Application, camera: pc.Entity, root: pc.Entity, player: { move(dx: number, dz: number): void, dash(): void } }}
 */
export function startGame(canvas) {
  const app = new pc.Application(canvas, {
    graphicsDeviceOptions: { antialias: true },
    mouse: new pc.Mouse(canvas),
    touch: new pc.TouchDevice(canvas),
    keyboard: new pc.Keyboard(window),
  });
  app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
  app.setCanvasResolution(pc.RESOLUTION_AUTO);
  window.addEventListener('resize', () => app.resizeCanvas());

  const root = app.root;

  // 1. Build Floor-6 room (ground, walls, props, lighting)
  buildRoom(app);

  // 2. Player anchor at room center — camera follows this entity.
  //    The GLB model is parented here once loaded.
  const playerAnchor = new pc.Entity('playerAnchor');
  playerAnchor.setPosition(0, 0, 0);
  root.addChild(playerAnchor);

  // 3. Load player model (donut_mongo.glb) and place at room center
  app.assets.loadFromUrl('assets/donut_mongo.glb', 'container', (err, asset) => {
    if (err) {
      console.error('[DCC] GLB load error:', err);
      return;
    }
    const model = asset.resource.instantiateRenderEntity();
    model.setLocalPosition(0, 0, 0);
    playerAnchor.addChild(model);

    // Style pass: toon-band the statue's materials + subtle emissive rim tint,
    // then wrap it in an inverted-hull ink outline.
    toonifyEntity(model);
    const seenMats = new Set();
    for (const render of model.findComponents('render')) {
      for (const mi of render.meshInstances) {
        if (seenMats.has(mi.material)) continue;
        seenMats.add(mi.material);
        mi.material.emissive = new pc.Color(0.05, 0.09, 0.05);
        mi.material.update();
      }
    }
    addOutline(model, 0.025);
  });

  // 4. Player controller (movement + dash) and input binding
  const player = createPlayer(app, playerAnchor);
  bindInput(app, player);

  // 5. Iso camera rig (pitch ≈ -35°, yaw 45°, FOV 25°, lerp-follow)
  const camera = makeIsoCamera(app, playerAnchor);
  root.addChild(camera);

  // 6. Post: soft bloom so torch glows + embers bleed light
  enableBloom(camera);

  // 7. Init juice FX (particle pools + shake state) — must be after app creation
  initFx(app);

  app.start();

  // Expose for headless testing (juice-test / dash-pos-test harnesses)
  if (typeof window !== 'undefined') window.__dcc = { app, camera, root, player };

  return { app, camera, root, player };
}

startGame(document.getElementById('app-canvas'));
