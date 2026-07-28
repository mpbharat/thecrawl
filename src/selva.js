import * as pc from '../lib/playcanvas.min.mjs';
import { toonMaterial, toonifyEntity } from './style.js';

// ---------------------------------------------------------------------------
// The Selva — Floor 6 "Hunting Grounds" jungle arena.
// Built from the Quaternius Nature MegaKit (CC0): a dense tree ring around a
// clear fight arena, undergrowth at the treeline, grass + pebbles inside, and
// the hut diorama (jungle_scene.glb) as a hunter's-cabin landmark outside the
// bounds. Dusk-but-readable light rig: warm sun key, cool canopy fill, raised
// ambient, distance fog. Scatter is seeded — identical layout every load.
// ---------------------------------------------------------------------------

const SKY  = new pc.Color(0.09, 0.14, 0.15); // deep dusk teal (also camera clear color)
const FOG  = new pc.Color(0.07, 0.12, 0.11);
const MOSS = new pc.Color(0.21, 0.27, 0.14);

// Native mesh heights baked from the glTF POSITION accessors (see pipeline notes) —
// lets us normalize each piece to a target world height without runtime AABB waits.
const NATIVE_H = {
  TwistedTree_1: 16.73, TwistedTree_2: 18.95, TwistedTree_3: 16.07,
  TwistedTree_4: 18.74, TwistedTree_5: 15.66,
  CommonTree_1: 7.26, CommonTree_2: 7.64, CommonTree_3: 9.43,
  CommonTree_4: 9.44, CommonTree_5: 7.01,
  DeadTree_1: 9.5,
  Plant_1: 1.01, Plant_1_Big: 3.76, Plant_7: 0.25,
  Rock_Medium_1: 2.26, Rock_Medium_2: 1.9, Rock_Medium_3: 2.32,
  Bush_Common_Flowers: 1.58, Grass_Wispy_Tall: 1.67,
};

// Deterministic RNG so the Selva looks the same every session
function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {pc.Application} app
 * @param {{ bounds?: number }} [opts]  arena clamp (±bounds) — treeline sits outside it
 */
export function buildSelva(app, { bounds = 14 } = {}) {
  const root = app.root;
  const rand = mulberry32(20260707);

  // -- Ground: big moss plane
  const ground = new pc.Entity('ground');
  ground.addComponent('render', { type: 'plane' });
  ground.setLocalScale(90, 1, 90);
  ground.render.meshInstances[0].material = toonMaterial({ color: MOSS });
  root.addChild(ground);

  // -- Light rig: dusk mood, readable
  app.scene.ambientLight = new pc.Color(0.42, 0.44, 0.40);

  const sun = new pc.Entity('sun');
  sun.addComponent('light', {
    type: 'directional',
    color: new pc.Color(1.0, 0.86, 0.60),
    intensity: 1.9,
    castShadows: true,
    shadowBias: 0.05,
    normalOffsetBias: 0.04,
    shadowDistance: 70,
  });
  sun.setEulerAngles(52, 155, 0); // yaw 155: sun comes over the camera's shoulder, lights what the player sees
  root.addChild(sun);

  const fill = new pc.Entity('canopyFill');
  fill.addComponent('light', {
    type: 'directional',
    color: new pc.Color(0.35, 0.55, 0.50),
    intensity: 0.6,
    castShadows: false,
  });
  fill.setEulerAngles(-40, 140, 0);
  root.addChild(fill);

  try {
    app.scene.fog.type  = pc.FOG_LINEAR;
    app.scene.fog.color = FOG;
    app.scene.fog.start = 45;
    app.scene.fog.end   = 120;
  } catch (_) { /* cosmetic */ }

  // -------------------------------------------------------------------------
  // Scatter plan. ang/dist in a ring OUTSIDE the arena bounds so the fight
  // floor stays clear; grass + pebbles sparsely INSIDE for texture.
  // Each entry: { pool, count, rMin, rMax, h: [minH, maxH] target world height }
  // -------------------------------------------------------------------------
  const TWISTED = ['TwistedTree_1', 'TwistedTree_2', 'TwistedTree_3', 'TwistedTree_4', 'TwistedTree_5'];
  const COMMON  = ['CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'CommonTree_4', 'CommonTree_5'];
  const PLAN = [
    { pool: TWISTED,                 count: 26, rMin: bounds + 3, rMax: bounds + 13, h: [7.0, 10.0] }, // canopy wall
    { pool: COMMON,                  count: 20, rMin: bounds + 1.5, rMax: bounds + 9, h: [4.5, 6.5] },
    { pool: ['DeadTree_1'],          count: 3,  rMin: bounds + 1, rMax: bounds + 6,  h: [5.0, 6.0] },
    { pool: ['Bush_Common_Flowers',
             'Plant_1_Big'],         count: 22, rMin: bounds + 0.5, rMax: bounds + 6, h: [1.0, 1.9] }, // treeline undergrowth
    { pool: ['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'],
                                     count: 9,  rMin: bounds + 0.5, rMax: bounds + 7, h: [1.0, 2.2] },
    { pool: ['Grass_Wispy_Tall',
             'Plant_1', 'Plant_7'],  count: 34, rMin: 2, rMax: bounds - 0.5, h: [0.35, 0.7] }, // arena floor tufts
  ];

  // Load each unique model container once, then clone per placement.
  const need = new Set();
  PLAN.forEach((p) => p.pool.forEach((m) => need.add(m)));

  const containers = {};
  let pending = need.size;
  need.forEach((name) => {
    app.assets.loadFromUrl(`assets/nature/${name}.gltf`, 'container', (err, asset) => {
      if (err) { console.error(`[selva] ${name} load failed:`, err); }
      else containers[name] = asset.resource;
      if (--pending === 0) scatter();
    });
  });

  function scatter() {
    let placed = 0;
    for (const p of PLAN) {
      for (let i = 0; i < p.count; i++) {
        const name = p.pool[Math.floor(rand() * p.pool.length)];
        const res  = containers[name];
        if (!res) continue;
        const e = res.instantiateRenderEntity();
        const ang  = rand() * Math.PI * 2;
        const dist = p.rMin + rand() * (p.rMax - p.rMin);
        const targetH = p.h[0] + rand() * (p.h[1] - p.h[0]);
        const s = targetH / (NATIVE_H[name] || 1);
        e.setLocalScale(s, s, s);
        e.setPosition(Math.sin(ang) * dist, 0, Math.cos(ang) * dist);
        e.setEulerAngles(0, rand() * 360, 0);
        root.addChild(e);
        toonifyEntity(e);
        placed++;
      }
    }
    console.log(`SELVA: scattered ${placed} nature pieces (${need.size} unique models)`);
  }

  // -- Hunter's cabin landmark (the hut diorama), NE outside the treeline.
  app.assets.loadFromUrl('assets/jungle_scene.glb', 'container', (err, asset) => {
    if (err) { console.error('[selva] cabin load failed:', err); return; }
    const cabin = asset.resource.instantiateRenderEntity();
    cabin.name = 'cabin';
    root.addChild(cabin);
    // Diorama is ~20 units wide natively (hut on a rock). Make it ~12 wide,
    // sit it beyond the NE treeline, face the arena.
    const s = 12 / 20.2;
    cabin.setLocalScale(s, s, s);
    cabin.setPosition(bounds + 9, 0, -(bounds + 9));
    cabin.setEulerAngles(0, 135, 0);
    toonifyEntity(cabin);
    console.log('SELVA: cabin landmark placed');
  });

  return { ground };
}

export { SKY };
