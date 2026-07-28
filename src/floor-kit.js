import * as pc from '../lib/playcanvas.min.mjs';
import { toonify } from './style.js';

// ---------------------------------------------------------------------------
// Shared floor-builder machinery, extracted verbatim from floor1.js so the
// procedural sandbox (floor1.js) and the authored slice map (floor1-slice.js)
// place pieces through one code path: container loading with optional pieces,
// toonified materials, and static batching.
// ---------------------------------------------------------------------------

/**
 * Load a set of GLB/GLTF containers.
 * @param {pc.Application} app
 * @param {Array<[string, string, boolean?]>} entries  [name, url, optional]
 *   optional=true suppresses the per-piece error log (missing is expected —
 *   e.g. suburbia pack pieces that haven't landed yet).
 * @returns {Promise<Object<string, object|null>>} name -> container resource
 */
export function loadSet(app, entries) {
  return Promise.all(entries.map(([name, url, optional]) => new Promise((resolve) => {
    app.assets.loadFromUrl(url, 'container', (err, asset) => {
      if (err) { if (!optional) console.error(`[floor-kit] ${name} failed:`, err); resolve([name, null]); }
      else resolve([name, asset.resource]);
    });
  }))).then((pairs) => Object.fromEntries(pairs));
}

/**
 * Create a placer bound to a container map: instantiates pieces, toonifies
 * each material once, assigns everything to one static batch group.
 * Call finish() after all placement to generate the batches.
 * @param {pc.Application} app
 * @param {Object<string, object|null>} containers
 * @param {string} groupName  batch group name (unique per floor build)
 */
export function createPlacer(app, containers, groupName = 'floor') {
  const root = app.root;
  const seenMats = new Set();
  let bgId = null;
  try { bgId = app.batcher.addGroup(groupName, false, 400).id; } catch (_) { /* batcher absent */ }

  const place = (name, x, y, z, ry = 0, batch = true) => {
    const res = containers[name];
    if (!res) return null;
    const e = res.instantiateRenderEntity();
    e.setPosition(x, y, z);
    e.setEulerAngles(0, ry, 0);
    root.addChild(e);
    e.findComponents('render').forEach((r) => {
      r.meshInstances.forEach((mi) => {
        if (mi.material && !seenMats.has(mi.material)) { seenMats.add(mi.material); toonify(mi.material); }
      });
      if (bgId !== null && batch) r.batchGroupId = bgId; // static-batch (doors opt out — they animate)
    });
    return e;
  };

  const finish = () => {
    try { if (bgId !== null) app.batcher.generate(); } catch (e) { console.warn(`[floor-kit] batch failed:`, e); }
  };

  return { place, finish };
}

// ── Fire: GPU particle flames ────────────────────────────────────────────────
// The standard stylized-game recipe: additive-blended soft billboard sprites
// rising with a yellow→orange→ember fade, one ParticleSystemComponent per
// flame point (single draw call each), paired with a flickering point light.
// The soft sprite is generated at runtime — no texture pack needed.
let _flameTex = null;
function flameTexture(app) {
  if (_flameTex) return _flameTex;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,235,180,0.85)');
  grad.addColorStop(1, 'rgba(255,160,40,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  _flameTex = new pc.Texture(app.graphicsDevice, { width: 64, height: 64, format: pc.PIXELFORMAT_R8_G8_B8_A8, mipmaps: true });
  _flameTex.setSource(c);
  return _flameTex;
}

/**
 * Combined world AABB of an entity's render meshes (e.g. to find a torch
 * bowl: the flame goes at the AABB's top center, whatever the rotation).
 * @param {pc.Entity} e
 * @returns {pc.BoundingBox|null}
 */
export function worldAABB(e) {
  const bb = new pc.BoundingBox();
  let first = true;
  e.findComponents('render').forEach((r) => r.meshInstances.forEach((mi) => {
    if (first) { bb.copy(mi.aabb); first = false; } else bb.add(mi.aabb);
  }));
  return first ? null : bb;
}

/**
 * Spawn a looping flame at a world position (tip of a torch, brazier bowl,
 * hearth). scale ~0.5 = torch, ~1 = brazier, ~1.6 = hearth fire.
 * @param {pc.Application} app
 * @param {number} x @param {number} y @param {number} z
 * @param {number} scale
 */
export function addFlame(app, x, y, z, scale = 1) {
  const e = new pc.Entity('flame');
  e.addComponent('particlesystem', {
    numParticles: 16,
    lifetime: 0.55 * (0.8 + scale * 0.35),
    rate: 0.028, rate2: 0.05,
    loop: true, preWarm: true,
    colorMap: flameTexture(app),
    emitterShape: pc.EMITTERSHAPE_BOX,
    emitterExtents: new pc.Vec3(0.16 * scale, 0.05, 0.16 * scale),
    localVelocityGraph: new pc.CurveSet([
      [0, 0, 1, 0], // x
      [0, 1.1 * scale, 1, 1.7 * scale], // y — rises, accelerates as it thins
      [0, 0, 1, 0], // z
    ]),
    localVelocityGraph2: new pc.CurveSet([
      [0, -0.25 * scale, 1, 0.25 * scale],
      [0, 0.9 * scale, 1, 1.3 * scale],
      [0, -0.25 * scale, 1, 0.25 * scale],
    ]),
    colorGraph: new pc.CurveSet([
      [0, 1.0, 0.45, 1.0, 1, 0.75], // r
      [0, 0.85, 0.45, 0.45, 1, 0.18], // g — white-yellow → orange → ember
      [0, 0.45, 0.45, 0.08, 1, 0.02], // b
    ]),
    scaleGraph: new pc.Curve([0, 0.30 * scale, 0.25, 0.24 * scale, 1, 0.04]),
    alphaGraph: new pc.Curve([0, 0.0, 0.12, 0.85, 1, 0.0]),
    blendType: pc.BLEND_ADDITIVE,
    intensity: 1.6,
    depthWrite: false,
  });
  e.setPosition(x, y, z);
  app.root.addChild(e);
  return e;
}
